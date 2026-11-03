const SIMULATED_PROVIDERS=['mock'];
import {localSession} from './security/local-session.mjs';
import {registerSystemRoutes} from './system/routes.mjs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import serveStatic from '@fastify/static';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {existsSync,readFileSync} from 'node:fs';
import {openStore,id,now,hash,canonical,appName,DEFAULT_APP_NAME} from './store.mjs';
import {MockConnector} from './mock.mjs';
import {lookupQuery} from './system/contexts.mjs';
import {exportTranscript,parseExportQuery,exportFileName} from './system/transcript-export.mjs';
import {ModelRouter} from './connectors/router.mjs';
import {createProviderServices} from './providers/index.mjs';
import {speakingOrder} from './speaking-order.mjs';
const appVersion=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const error=(code,message)=>{const e=new Error(message);e.statusCode=code;return e};
const text=(v,max=8000)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw error(400,'文字為空或超過長度限制');return v.trim()};
const secretPattern=/(?:sk-[a-zA-Z0-9_-]{12,}|Bearer\s+\S+|(?:api[_ -]?key|password|密碼|token)\s*[:=：]\s*\S+)/i;
export async function createApp({random=Math.random,dbFile='data/chatroom.sqlite',pairCode=randomBytes(24).toString('hex'),origins=['http://127.0.0.1:4327','http://localhost:4327'],delayMs=45,dist=resolve('dist'),connectors=[],systemBackupFactory,providerFactory,agentToken=null}={}){
 const app=Fastify({logger:false,bodyLimit:32768}); const s=openStore(dbFile), mock=new MockConnector();
 // User-added models (server/providers). Tests may pass their own factory (fake fetch / vault).
 const providers=(providerFactory||createProviderServices)({store:s,dataDir:dirname(resolve(dbFile))});
 const router=new ModelRouter(mock,connectors,{resolve:id=>providers.connector(id)});
 let systemServices;const session=localSession(s);
 const issuedCodes=new Set([pairCode]); const activeTasks=new Set(); const pairRates=new Map(); const controls=new Map(), subscribers=new Map(), tickets=new Map([[pairCode,{role:'owner',expires:Date.now()+600000}]]), rates=new Map();
 await app.register(cookie);
 const requireOwner=req=>{if(req.device.role!=='owner')throw error(403,'只有主機擁有者可操作')};
 app.addHook('onRequest',async(req,reply)=>{
  reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  const host=req.headers.host;if(host&&!origins.some(o=>new URL(o).host===new URL(new URL(o).protocol+'//'+host).host))throw error(403,'未授權的 Host');
  const origin=req.headers.origin;if(origin&&!origins.includes(origin))throw error(403,'未授權的 Origin');
  if(!req.url.startsWith('/api/'))return;
  const r=rates.get(req.ip)||{at:Date.now(),n:0};if(Date.now()-r.at>60000){r.at=Date.now();r.n=0}r.n++;rates.set(req.ip,r);if(r.n>500){reply.header('Retry-After',String(Math.max(1,Math.ceil((r.at+60000-Date.now())/1000))));throw error(429,'請稍後再試')}
  if(req.url==='/api/health'||req.url==='/api/pair')return;
  // Local AI agent (Agent.cmd): a per-run token file in the data folder, accepted only from this machine's
  // loopback without proxy headers. It acts as an owner device the owner can revoke in 裝置管理.
  const agentHeader=req.headers['x-agent-token'];
  if(agentHeader!==undefined){
   if(!agentToken||typeof agentHeader!=='string'||agentHeader.length!==agentToken.length||!timingSafeEqual(Buffer.from(agentHeader),Buffer.from(agentToken))||!looksLocal(req))throw error(401,'AGENT_TOKEN_INVALID');
   s.run('INSERT OR IGNORE INTO devices VALUES(?,?,?,?,?,?,?)','local-agent','本機 AI 代理（Agent.cmd）',hash('local-agent:'+randomBytes(16).toString('hex')),'owner',new Date(Date.now()+3650*86400000).toISOString(),null,now());
   const d=s.one("SELECT * FROM devices WHERE id='local-agent'");if(d.revoked_at)throw error(403,'AGENT_ACCESS_REVOKED');
   if(!['GET','HEAD'].includes(req.method)&&req.headers['x-chatroom-action']!=='1')throw error(403,'缺少請求驗證');
   req.device=d;s.run('UPDATE devices SET last_seen_at=? WHERE id=?',now(),d.id);return;
  }
  const auth=session.find(req),device=auth?.device;
  if(!device)throw Object.assign(error(401,'請先配對此裝置'),{code:auth.reason});req.device=device;
  if(auth.legacy)reply.setCookie(session.name,auth.token,session.options(req,origins,device.expires_at));
  if(!['GET','HEAD'].includes(req.method)&&req.headers['x-chatroom-action']!=='1')throw error(403,'缺少請求驗證');
  s.run('UPDATE devices SET last_seen_at=? WHERE id=?',now(),device.id);
 });
 function looksLocal(req){try{const h=new URL('http://'+req.headers.host);return ['127.0.0.1','localhost'].includes(h.hostname)&&['127.0.0.1','::1'].includes(req.ip)&&!Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('tailscale-'))}catch{return false}}
 const sensitive=v=>secretPattern.test(v)||/\b[a-f0-9]{24,64}\b/i.test(v)||[...issuedCodes].some(k=>v.includes(k));
 const notify=(room,type,data)=>{const out=s.event(room,type,data);const seq=Number(out.lastInsertRowid);const frame=`id: ${seq}\ndata: ${JSON.stringify({seq,type,data})}\n\n`;for(const client of subscribers.get(room)||[])if(!client.destroyed){if(!client.write(frame))client.destroy()}};
 const room=rid=>{const r=s.one("SELECT * FROM rooms WHERE id=? AND status NOT IN ('deleted','purged')",rid);if(!r)throw error(404,'房間不存在');return r};
 const message=mid=>{const m=s.one("SELECT m.* FROM messages m JOIN rooms r ON r.id=m.room_id WHERE m.id=? AND r.status NOT IN ('deleted','purged')",mid);if(!m)throw error(404,'訊息不存在');return m};
 const sourceProvenance=eid=>s.all('SELECT m.author_type,m.character_id,m.config,m.status FROM memory_sources p JOIN messages m ON m.id=p.message_id WHERE p.event_id=?',eid).map(m=>{const c=m.config?JSON.parse(m.config):null;return {author_type:m.author_type,character_id:m.character_id,provider:c?.provider||null,model:c?.model||null,effort:c?.effort||null,persona_version:c?.personaVersion||null,simulated:c?SIMULATED_PROVIDERS.includes(c.provider):false,status:m.status}});
 const configValid=c=>router.validate(c);
 // history for a turn. Up to 80 messages; past that the window jumps in
 // steps of 40, so the oldest message in the window (and the provider-side
 // prompt cache) stays the same for 40 turns instead of sliding every turn.
 const historyWindow=rid=>{const n=Number(s.one('SELECT COUNT(*) AS n FROM messages WHERE room_id=? AND visible=1 AND deleted=0',rid).n);const keep=n<=80?n:40+(n%40);return s.all('SELECT id,author_type,character_id,body,config FROM messages WHERE room_id=? AND visible=1 AND deleted=0 ORDER BY seq DESC LIMIT ?',rid,keep).reverse().map(({config,...m})=>{let c=null;try{c=config?JSON.parse(config):null}catch{}return m.author_type!=='user'&&c&&SIMULATED_PROVIDERS.includes(c.provider)?{...m,simulated:true}:m})};
 // Pins each member's active context version for the turn, plus the excerpts
 // found for an explicit 「查：…」 request. Mock members get nothing extra.
 const memberContextFor=(chars,query)=>{const ctx=systemServices?.contexts;if(!ctx)return {};const out={};for(const c of chars){const v=ctx.activeVersion(c.id);if(v===null)continue;out[c.id]={version:v,...(query?{query,lookups:ctx.lookup(c.id,v,query)}:{})}}return out};
 app.get('/api/health',()=>({online:true,appName:appName(s),version:appVersion,realModels:providers.models.list({includeArchived:false}).filter(m=>!m.paused).length}));
 app.post('/api/pair',async(req,reply)=>{
  const rate=pairRates.get(req.ip)||{at:Date.now(),n:0};if(Date.now()-rate.at>60000){rate.at=Date.now();rate.n=0}rate.n++;pairRates.set(req.ip,rate);if(rate.n>10)throw error(429,'配對嘗試過多');
  const body=req.body||{};const ticket=tickets.get(body.code);if(!ticket||ticket.expires<Date.now())throw error(401,'配對碼無效或已過期');
  if(ticket.role==='owner'&&(!['127.0.0.1','localhost'].includes(new URL('http://'+req.headers.host).hostname)||req.headers.origin?.startsWith('https://')))throw error(403,'首次主機配對必須在本機完成');
  const label=text(body.label,80); tickets.delete(body.code);const token=randomBytes(32).toString('hex'),did=id();
  s.run('INSERT INTO devices VALUES(?,?,?,?,?,?,?)',did,label,hash(token),ticket.role,new Date(Date.now()+7*86400000).toISOString(),null,now());
  s.audit(did,'pair',did);reply.setCookie(session.name,token,{...session.options(req,origins,new Date(Date.now()+7*86400000).toISOString()),maxAge:7*86400});return {id:did,label,role:ticket.role};
 });
 app.get('/api/me',req=>({id:req.device.id,label:req.device.label,role:req.device.role}));
 app.get('/api/devices',req=>{requireOwner(req);return s.all('SELECT id,label,role,revoked_at,last_seen_at,expires_at FROM devices')});
 // Phone addresses are the HTTPS origins in the allowlist (set up with Setup-Phone.cmd / network.json).
 app.get('/api/devices/phone-info',req=>{requireOwner(req);return {phoneUrls:origins.filter(o=>o.startsWith('https://'))}});
 app.post('/api/devices/code',req=>{requireOwner(req);const code=randomBytes(12).toString('hex');issuedCodes.add(code);tickets.set(code,{role:'companion',expires:Date.now()+600000});return {code,expiresIn:600}});
 app.post('/api/devices/owner-code',req=>{requireLocalOwner(req,'DEVICE');const code=randomBytes(24).toString('hex');issuedCodes.add(code);tickets.set(code,{role:'owner',expires:Date.now()+600000});s.audit(req.device.id,'owner_code',null);return {code,expiresIn:600}});
 app.post('/api/devices/local-agent/allow',req=>{requireLocalOwner(req,'DEVICE');if(req.device.id==='local-agent')throw error(403,'AGENT_CANNOT_REALLOW_ITSELF');s.run("UPDATE devices SET revoked_at=NULL WHERE id='local-agent'");s.audit(req.device.id,'agent_allow','local-agent');return {ok:true}});
 app.post('/api/devices/:id/revoke',req=>{requireOwner(req);s.run('UPDATE devices SET revoked_at=? WHERE id=?',now(),req.params.id);s.audit(req.device.id,'revoke',req.params.id);for(const set of subscribers.values())for(const client of set)if(client.deviceId===req.params.id)client.destroy();return {ok:true}});
 app.get('/api/characters',()=>s.all('SELECT * FROM characters').map(c=>({...c,config:(cfg=>{if(cfg.provider==='mock')return cfg;try{return {...cfg,...configValid(cfg)}}catch{return cfg}})(JSON.parse(c.config)),capabilities:(p=>{try{return router.connector(p).listCapabilities()}catch{return {models:[],modelEfforts:{}}}})(JSON.parse(c.config).provider)})));
 app.post('/api/characters/:id/config',req=>{requireOwner(req);const c=configValid(req.body);if(c.provider!=='mock'){requireLocalOwner(req,'PROVIDER');providerCheck({[req.params.id]:c},req)}if(!s.one('SELECT id FROM characters WHERE id=?',req.params.id))throw error(404,'成員不存在');s.run('UPDATE characters SET config=? WHERE id=?',JSON.stringify(c),req.params.id);s.audit(req.device.id,'config',req.params.id);return c});
 // Members are user-defined: create, rename, archive / restore. Nothing here deletes a member or its history.
 const MEMBER_LIMIT=30;
 const memberView=mid=>{const c=s.one('SELECT * FROM characters WHERE id=?',mid);return {...c,config:JSON.parse(c.config),capabilities:router.connectors.get(JSON.parse(c.config).provider)?.listCapabilities()||{models:[],modelEfforts:{}}}};
 const memberName=v=>{const n=text(v,40);if(/[\x00-\x1f<>]/.test(n))throw error(400,'MEMBER_NAME_INVALID');return n};
 const memberMarker=v=>{if(v===undefined||v===null||v==='')return '💬';if(typeof v!=='string'||[...v.trim()].length<1||[...v.trim()].length>4||/[\x00-\x1f<>]/.test(v))throw error(400,'MEMBER_MARKER_INVALID');return v.trim()};
 const memberRow=mid=>{const c=s.one('SELECT * FROM characters WHERE id=?',mid);if(!c)throw error(404,'成員不存在');return c};
 const memberIdle=mid=>{if(s.one("SELECT i.id FROM model_invocations i WHERE i.character_id=? AND i.status='running'",mid))throw error(409,'MEMBER_BUSY')};
 app.post('/api/characters',req=>{requireOwner(req);const b=req.body||{};const name=memberName(b.name),marker=memberMarker(b.marker);
  const persona=b.persona===undefined||b.persona===''?`你是${name}。只代表自己發言。`:text(b.persona,8000);if(sensitive(persona))throw error(400,'MEMBER_PERSONA_SENSITIVE');
  if(Number(s.one('SELECT COUNT(*) AS n FROM characters').n)>=MEMBER_LIMIT)throw error(409,'MEMBER_LIMIT');if(s.one('SELECT id FROM characters WHERE name=? AND archived=0',name))throw error(409,'MEMBER_NAME_TAKEN');
  const mid='m-'+randomBytes(6).toString('hex');s.transaction(()=>{s.run('INSERT INTO characters(id,marker,name,provider_label,persona,config) VALUES(?,?,?,?,?,?)',mid,marker,name,'',persona,JSON.stringify({provider:'mock',model:'mock-calm',effort:'normal',billingMode:'mock'}));s.run('INSERT INTO persona_versions VALUES(?,?,?,?,?,?,NULL)',mid,1,persona,'created','新增成員',now());s.audit(req.device.id,'member_create',mid)});return memberView(mid)});
 app.post('/api/characters/:id/profile',req=>{requireOwner(req);const c=memberRow(req.params.id),b=req.body||{};const name=b.name===undefined?c.name:memberName(b.name),marker=b.marker===undefined?c.marker:memberMarker(b.marker);if(name!==c.name&&s.one('SELECT id FROM characters WHERE name=? AND archived=0 AND id<>?',name,c.id))throw error(409,'MEMBER_NAME_TAKEN');s.run('UPDATE characters SET name=?,marker=? WHERE id=?',name,marker,c.id);s.audit(req.device.id,'member_profile',c.id);return memberView(c.id)});
 app.post('/api/characters/:id/archive',req=>{requireOwner(req);const c=memberRow(req.params.id);if(req.body?.confirmation!=='ARCHIVE_MEMBER')throw error(400,'MEMBER_CONFIRMATION_REQUIRED');memberIdle(c.id);s.run('UPDATE characters SET archived=1 WHERE id=?',c.id);s.audit(req.device.id,'member_archive',c.id);return memberView(c.id)});
 app.post('/api/characters/:id/restore',req=>{requireOwner(req);const c=memberRow(req.params.id);if(s.one('SELECT id FROM characters WHERE name=? AND archived=0 AND id<>?',c.name,c.id))throw error(409,'MEMBER_NAME_TAKEN');s.run('UPDATE characters SET archived=0 WHERE id=?',c.id);s.audit(req.device.id,'member_restore',c.id);return memberView(c.id)});
 // The app's display name is the owner's choice (default AI聊天室). It is shown in the UI and exports; prompts never include it.
 app.post('/api/app-name',req=>{requireOwner(req);const raw=req.body?.name;const name=raw===''||raw===null?DEFAULT_APP_NAME:memberName(raw);s.run('INSERT INTO app_profile(singleton,name,at) VALUES(1,?,?) ON CONFLICT(singleton) DO UPDATE SET name=excluded.name,at=excluded.at',name,now());s.audit(req.device.id,'app_name',null);return {name}});
 // Choices for a member's chat connection: the simulated replies plus every active model.
 app.get('/api/providers',()=>[...router.describe(),...providers.models.list({includeArchived:false}).map(m=>{const c=providers.connector(m.id);return {id:m.id,...c.status(),capabilities:c.listCapabilities()}})]);
 app.get('/api/rooms/:id/invocations',req=>{room(req.params.id);return s.all('SELECT i.* FROM model_invocations i JOIN turns t ON t.id=i.turn_id WHERE t.room_id=? ORDER BY i.started_at DESC LIMIT 100',req.params.id).map(i=>({...i,config:JSON.parse(i.config),usage:i.usage?JSON.parse(i.usage):null}))});
 app.get('/api/rooms',()=>s.all("SELECT * FROM rooms WHERE status NOT IN ('deleted','purged') ORDER BY created_at DESC"));
 app.post('/api/rooms',req=>{const title=text(req.body?.title,120),type=req.body?.type||'group';if(!['single','group','debate'].includes(type))throw error(400,'房間類型錯誤');const rid=id();s.run('INSERT INTO rooms VALUES(?,?,?,?,?)',rid,title,type,'active',now());return room(rid)});
 app.post('/api/rooms/:id/archive',req=>{room(req.params.id);s.run("UPDATE rooms SET status='archived' WHERE id=?",req.params.id);return {ok:true}});
 app.get('/api/rooms/:id/messages',req=>{room(req.params.id);const before=Number(req.query.before)||Number.MAX_SAFE_INTEGER;return s.all('SELECT * FROM messages WHERE room_id=? AND seq<? AND visible=1 AND deleted=0 ORDER BY seq DESC LIMIT 100',req.params.id,before).reverse().map(m=>({...m,config:m.config?JSON.parse(m.config):null}))});
 app.post('/api/messages/:id/remove',req=>{requireOwner(req);const m=message(req.params.id);if(m.status==='streaming')throw error(409,'請先取消生成');s.run('UPDATE messages SET deleted=1 WHERE id=?',m.id);s.audit(req.device.id,'soft_delete',m.id);notify(m.room_id,'refresh',{removedMessageId:m.id});return {ok:true}});
 app.post('/api/messages/:id/restore',req=>{requireOwner(req);const m=message(req.params.id);s.run('UPDATE messages SET deleted=0,body=body WHERE id=?',m.id);notify(m.room_id,'refresh',{});return {ok:true}});
 app.get('/api/trash',req=>{requireOwner(req);return s.all("SELECT id,room_id,body FROM messages WHERE deleted=1 AND room_id IN(SELECT id FROM rooms WHERE status NOT IN ('deleted','purged')) ORDER BY seq DESC LIMIT 100")});
 app.get('/api/search',req=>{const q=text(req.query.q,100);const indexed=s.all("SELECT m.* FROM message_fts f JOIN messages m ON m.id=f.message_id WHERE message_fts MATCH ? AND m.visible=1 AND m.deleted=0 ORDER BY m.seq DESC LIMIT 40",'"'+q.replaceAll('"','""')+'"');if(indexed.length)return indexed;const literal=q.replaceAll('!','!!').replaceAll('%','!%').replaceAll('_','!_');return s.all("SELECT * FROM messages WHERE body LIKE ? ESCAPE '!' AND visible=1 AND deleted=0 ORDER BY seq DESC LIMIT 40",'%'+literal+'%')});
 app.get('/api/rooms/:id/events',(req,reply)=>{
  const rid=req.params.id;room(rid);const after=Number(req.headers['last-event-id']||req.query.after||0);if(!Number.isSafeInteger(after)||after<0)throw error(400,'事件序號無效');
  if([...subscribers.values()].reduce((n,set)=>n+set.size,0)>=30)throw error(429,'事件連線過多');
  reply.hijack();reply.raw.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
  reply.raw.deviceId=req.device.id;
  for(const e of s.all('SELECT * FROM events WHERE room_id=? AND seq>? ORDER BY seq',rid,after))reply.raw.write(`id: ${e.seq}\ndata: ${JSON.stringify({seq:e.seq,type:e.type,data:JSON.parse(e.data)})}\n\n`);
  if(!subscribers.has(rid))subscribers.set(rid,new Set());subscribers.get(rid).add(reply.raw);
  const heartbeat=setInterval(()=>{if(new Date(req.device.expires_at)<new Date())reply.raw.destroy();else reply.raw.write(': heartbeat\n\n')},15000);
  reply.raw.on('close',()=>{clearInterval(heartbeat);subscribers.get(rid)?.delete(reply.raw)});
 });
 // Group rounds run one member at a time; members still waiting keep the turn open.
 const waiting=new Map();
 function release(tid){if(waiting.get(tid))return;const t=s.one('SELECT * FROM turns WHERE id=?',tid);if(!t||t.status!=='running')return;if(!s.one("SELECT id FROM model_invocations WHERE turn_id=? AND status='running'",tid)){s.run("UPDATE turns SET status='complete' WHERE id=?",tid);s.run('UPDATE messages SET visible=1 WHERE turn_id=?',tid);notify(t.room_id,'refresh',{turnId:tid,status:'complete'})}}
 async function invoke(tid,c,config,fault,context){
  const t0=s.one('SELECT room_id FROM turns WHERE id=?',tid),mc=context.memberContexts?.[c.id];c={...c,persona:config.persona||c.persona,recentContext:mc?systemServices?.contexts.recentText(c.id,mc.version)||'':'',lookups:mc?.lookups||[],lookupQuery:mc?.query||null,sessionKey:hash(t0.room_id+':'+c.id).slice(7,39)};if(mc)config={...config,contextVersion:mc.version,...(mc.query?{contextLookups:(mc.lookups||[]).length}:{})};const t=s.one('SELECT * FROM turns WHERE id=?',tid),mid=id(),attempt=id(),controller=new AbortController();
  s.transaction(()=>{s.run('INSERT INTO messages(id,room_id,turn_id,attempt_id,character_id,author_type,body,status,visible,config,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',mid,t.room_id,tid,attempt,c.id,'assistant','','streaming',t.mode==='independent'?0:1,JSON.stringify(config),now());s.run('INSERT INTO model_invocations(id,turn_id,message_id,character_id,config,billing_mode,status,error_code,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?,?)',attempt,tid,mid,c.id,JSON.stringify(config),config.billingMode,'running',null,now(),null)});
  controls.set(attempt,controller);notify(t.room_id,'refresh',{turnId:tid,attemptId:attempt});
  // 0.1.5-r2: checked by the connector right before the CLI starts or the request leaves (after any queue wait): the sending
  // device must still be valid and the member's model must still allow it (e.g. phone permission withdrawn meanwhile).
  const sender=context.sender,authorize=sender?()=>{const d=s.one('SELECT revoked_at,expires_at FROM devices WHERE id=?',sender.deviceId);let ok=!!d&&!d.revoked_at&&!(Date.parse(d.expires_at)<Date.now());if(ok&&config.provider!=='mock')try{providers.checkTurn({[c.id]:config},{localOwner:sender.localOwner===true})}catch{ok=false}if(!ok)throw Object.assign(Error('SENDER_PERMISSION_CHANGED'),{code:'SENDER_PERMISSION_CHANGED',statusCode:403})}:null;
  try{for await(const chunk of router.send(context,{character:c,config,fault,signal:controller.signal,delayMs,authorize,onUsage:usage=>{s.run('UPDATE model_invocations SET usage=? WHERE id=?',usage?JSON.stringify(usage):null,attempt)}})){if(controller.signal.aborted||s.one('SELECT status FROM messages WHERE id=?',mid).status!=='streaming')break;s.run('UPDATE messages SET body=body||?,revision=revision+1 WHERE id=?',chunk,mid);if(t.mode!=='independent'){const m=s.one('SELECT body,revision FROM messages WHERE id=?',mid);notify(t.room_id,'delta',{messageId:mid,attemptId:attempt,body:m.body,revision:m.revision})}}if(controller.signal.aborted)throw new Error('CANCELLED');s.run("UPDATE messages SET status='complete',revision=revision+1 WHERE id=?",mid);s.run("UPDATE model_invocations SET status='complete',finished_at=? WHERE id=?",now(),attempt)}catch(e){const state=controller.signal.aborted?'cancelled':'error',invState=state==='cancelled'?state:e.code==='PROVIDER_QUEUE_TIMEOUT'?'queue_timeout':e.code==='PROVIDER_QUEUE_FULL'?'queue_full':state;s.run('UPDATE messages SET status=?,revision=revision+1 WHERE id=?',state,mid);s.run('UPDATE model_invocations SET status=?,error_code=?,finished_at=?,usage=NULL WHERE id=?',invState,controller.signal.aborted?'CANCELLED':(e.code||(/^MOCK_|^UNSUPPORTED_/.test(e.message)?e.message:'CONNECTOR_ERROR')),now(),attempt)}finally{controls.delete(attempt);release(tid);notify(t.room_id,'refresh',{turnId:tid})}
 }
 // Who actually spoke, and in what order, in this room's most recent earlier group round with two or more members.
 // (launch also saves the drawn order in turns.participants, which retries use to tell a member its place.)
 function previousGroupOrder(tid){
  const rid=s.one('SELECT room_id FROM turns WHERE id=?',tid)?.room_id;
  // final4-r2 (Codex P2): the round is found in SQL (2+ members, at least one finished reply), not among the latest 20.
  // final5-r2 (Codex P2): the weights follow who actually spoke, in the order their first finished reply arrived, not the
  // planned order: a member a cancel stopped before speaking, or one whose reply failed, did not "go early".
  const t=s.one("SELECT id FROM turns t WHERE room_id=? AND mode='group' AND id<>? AND json_valid(participants) AND json_array_length(participants)>=2 AND EXISTS(SELECT 1 FROM messages m WHERE m.turn_id=t.id AND m.author_type='assistant' AND m.status='complete') ORDER BY created_at DESC,rowid DESC LIMIT 1",rid,tid);
  return t?[...new Set(s.all("SELECT character_id FROM messages WHERE turn_id=? AND author_type='assistant' AND status='complete' AND character_id IS NOT NULL ORDER BY seq",t.id).map(m=>m.character_id))]:[];
 }
 function track(task){activeTasks.add(task);task.finally(()=>activeTasks.delete(task)).catch(()=>{});return task}
 // Replies already finished in this turn, in the same shape as the history window.
 const turnReplies=(tid,except=null)=>s.all("SELECT id,author_type,character_id,body,config FROM messages WHERE turn_id=? AND author_type='assistant' AND status='complete' AND deleted=0 AND character_id IS NOT ? ORDER BY seq",tid,except).map(({config,...m})=>{let c=null;try{c=config?JSON.parse(config):null}catch{}return c&&SIMULATED_PROVIDERS.includes(c.provider)?{...m,simulated:true}:m});
 const running=tid=>s.one('SELECT status FROM turns WHERE id=?',tid)?.status==='running';
 function launch(tid,selected,configs,fault,context){
  const mode=s.one('SELECT mode FROM turns WHERE id=?',tid)?.mode,follow=context.followUp||null;
  // 0.1.5: group rounds draw a weighted random order (see speaking-order.mjs) instead of always following the pick order.
  if(mode==='group'&&selected.length>1){const ids=speakingOrder(selected.map(c=>c.id),previousGroupOrder(tid),random);selected=ids.map(id=>selected.find(c=>c.id===id));s.run('UPDATE turns SET participants=? WHERE id=?',JSON.stringify(ids),tid)}
  const round={mode,order:selected.map(c=>c.id),...(follow?{followUp:{policy:follow.policy,pool:follow.pool}}:{})};
  // Independent rounds: everyone answers the same frozen context at once (revealed together).
  // invoke registers every attempt synchronously before its first await, making the barrier deterministic.
  if(!follow&&(mode!=='group'||selected.length<2)){for(const c of selected)track(invoke(tid,c,configs[c.id],fault,{...context,round}));return}
  // Group round: members answer one after another and each one sees what the earlier ones just said, so they can
  // talk to each other. Afterwards 自動接話 may let members keep answering each other inside the same turn.
  waiting.set(tid,1);
  track((async()=>{try{
   for(const c of selected){
    if(!running(tid))break;
    await invoke(tid,c,configs[c.id],fault,{...context,round,messages:[...context.messages,...turnReplies(tid)]});
   }
   if(follow)await followUps(tid,context,follow);
  }finally{waiting.delete(tid);release(tid)}})());
 }
 // 自動接話: after the owner's round, a member @-mentioned by the last reply answers next ("mention"), or, in free
 // mode without a mention, the member who has spoken least so far in this turn. At most `limit` extra replies; the
 // chain stops on cancel, on a failed reply, or when nobody is left to answer.
 const atName=(body,name)=>{const i=body.indexOf('@'+name);return i>=0?i:body.indexOf('＠'+name)};
 function nextSpeaker(replies,follow){
  const last=replies.at(-1),names=new Map(follow.pool.map(id=>[id,s.one('SELECT name FROM characters WHERE id=?',id)?.name||id]));
  const mentioned=follow.pool.filter(id=>id!==last.character_id).map(id=>({id,at:atName(last.body,names.get(id))})).filter(x=>x.at>=0).sort((a,b)=>a.at-b.at);
  if(mentioned.length)return {id:mentioned[0].id,reason:'mention'};
  if(follow.policy!=='free')return null;
  const i=follow.pool.indexOf(last.character_id),order=[...follow.pool.slice(i+1),...follow.pool.slice(0,i+1)].filter(id=>id!==last.character_id);
  const spoken=id=>replies.filter(r=>r.character_id===id).length;let best=null;
  for(const id of order)if(best===null||spoken(id)<spoken(best))best=id;
  return best?{id:best,reason:'free'}:null;
 }
 async function followUps(tid,context,follow){
  for(let step=1;step<=follow.limit;step++){
   if(!running(tid))return;
   const lastInv=s.one('SELECT i.status FROM model_invocations i JOIN messages m ON m.id=i.message_id WHERE i.turn_id=? ORDER BY m.seq DESC LIMIT 1',tid);
   if(lastInv?.status!=='complete')return;
   const replies=turnReplies(tid).filter(r=>r.body.trim());if(!replies.length)return;
   const next=nextSpeaker(replies,follow);if(!next)return;
   const c=s.one('SELECT * FROM characters WHERE id=?',next.id);if(!c||c.archived)return;
   let config;try{config={...configValid(JSON.parse(c.config)),persona:c.persona,personaVersion:c.persona_version}}catch{return}
   // 0.1.5: every follow-up is checked again with the sender's permissions as they are now: a revoked device, or a model
   // whose phone permission was withdrawn (or that a member was switched to) ends the chain. Nothing is retried.
   if(follow.deviceId){const d=s.one('SELECT revoked_at,expires_at FROM devices WHERE id=?',follow.deviceId);if(!d||d.revoked_at||Date.parse(d.expires_at)<Date.now())return}
   try{providers.checkTurn({[c.id]:config},{localOwner:follow.localOwner===true})}catch{return}
   const t=s.one('SELECT participants FROM turns WHERE id=?',tid),parts=JSON.parse(t.participants);if(!parts.includes(c.id))s.run('UPDATE turns SET participants=? WHERE id=?',JSON.stringify([...parts,c.id]),tid);
   await invoke(tid,c,config,'none',{...context,memberContexts:{...memberContextFor([c],null),...(context.memberContexts||{})},round:{mode:'followup',order:follow.pool,by:replies.at(-1).character_id,reason:next.reason,step,limit:follow.limit,followUp:{policy:follow.policy,pool:follow.pool}},messages:[...context.messages,...turnReplies(tid)]});
  }
 }
 // Validates the composer's 自動接話 choice. Members outside this message join the chain only if they could have been
 // sent to directly from this device (a phone never reaches a model the owner has not allowed for phones).
 function followUpFrom(b,chars,mode,req){
  const f=b.followUp;if(f===undefined||f===null)return null;
  if(typeof f!=='object'||!['off','mention','free'].includes(f.policy))throw error(400,'FOLLOW_UP_INVALID');
  if(f.policy==='off'||mode==='independent')return null;
  if(!Number.isInteger(f.limit)||f.limit<1||f.limit>6)throw error(400,'FOLLOW_UP_INVALID');
  const ids=Array.isArray(f.pool)?f.pool:[];if(ids.length>6||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'))throw error(400,'FOLLOW_UP_INVALID');
  const pool=[],skipped=[];
  for(const mid of [...new Set([...chars.map(c=>c.id),...ids])]){
   const c=s.one('SELECT * FROM characters WHERE id=?',mid);if(!c)throw error(400,'成員不存在');
   if(!chars.some(x=>x.id===mid)){if(c.archived){skipped.push(mid);continue}try{providers.checkTurn({[mid]:configValid(JSON.parse(c.config))},{localOwner:isLocalOwner(req)})}catch{skipped.push(mid);continue}}
   pool.push(mid);
  }
  return pool.length>1?{policy:f.policy,limit:f.limit,pool,skipped,deviceId:req.device.id,localOwner:isLocalOwner(req)}:null;
 }
 app.post('/api/rooms/:id/messages',req=>{
  const rid=req.params.id,r=room(rid);if(r.status!=='active')throw error(409,'房間已封存');const b=req.body||{},body=text(b.body),clientId=text(b.clientMsgId,100);
  const mids=Array.isArray(b.members)?b.members:[];if(!mids.length||mids.length>6||new Set(mids).size!==mids.length)throw error(400,'請指定一到六位不同成員');
  const chars=mids.map(mid=>s.one('SELECT * FROM characters WHERE id=?',mid));if(chars.some(c=>!c))throw error(400,'成員不存在');if(chars.some(c=>c.archived))throw error(409,'MEMBER_ARCHIVED');
  const mode=b.mode||'group';if(!['group','independent','single'].includes(mode)||mode==='single'&&mids.length!==1)throw error(400,'發言模式錯誤');
  const fault=b.fault||'none';if(!['none','error','timeout'].includes(fault))throw error(400,'未知故障模式');
  const configs=Object.fromEntries(chars.map(c=>[c.id,{...configValid(b.overrides?.[c.id]||JSON.parse(c.config)),persona:c.persona,personaVersion:c.persona_version}]));
  const lookup=lookupQuery(body),memberContexts=memberContextFor(chars,lookup);providerCheck(configs,req);if(fault!=='none'&&Object.values(configs).some(c=>c.provider!=='mock'))throw error(400,'故障注入只適用於 Mock');
  const followUp=followUpFrom(b,chars,mode,req);
  const fingerprint=hash({body,mids,mode,fault,overrides:b.overrides||{},...(b.followUp?{followUp:b.followUp}:{})}),existing=s.one('SELECT * FROM turns WHERE room_id=? AND client_msg_id=?',rid,clientId);
  if(existing){if(existing.request_hash!==fingerprint)throw error(409,'相同請求識別碼不能搭配不同內容');return {turnId:existing.id,replayed:true,message:s.one("SELECT id,seq FROM messages WHERE turn_id=? AND author_type='user'",existing.id)}}
  if(s.one("SELECT id FROM turns WHERE room_id=? AND status='running'",rid))throw error(409,'此房間仍有進行中的回合');
  const tid=id(),mid=id();let context;
  s.transaction(()=>{s.run('INSERT INTO messages(id,room_id,turn_id,author_type,body,status,created_at) VALUES(?,?,?,?,?,?,?)',mid,rid,tid,'user',body,'complete',now());
   context={id:id(),contextUptoSeq:s.one('SELECT seq FROM messages WHERE id=?',mid).seq,watermark:mid,messages:historyWindow(rid),memory:s.all("SELECT id,title,detail FROM memory_events WHERE room_id=? AND approval_status='approved' AND model_allowed=1 AND id NOT IN(SELECT supersedes FROM memory_events WHERE supersedes IS NOT NULL AND approval_status='approved') ORDER BY created_at DESC LIMIT 8",rid).map(e=>({...e,source_provenance:sourceProvenance(e.id)})),configs,memberContexts,memberNames:Object.fromEntries(s.all('SELECT id,marker,name FROM characters').map(c=>[c.id,{marker:c.marker,name:c.name}])),...(followUp?{followUp}:{}),sender:{deviceId:req.device.id,localOwner:isLocalOwner(req)}};
   s.run('INSERT INTO turns VALUES(?,?,?,?,?,?,?,?,?)',tid,rid,clientId,fingerprint,JSON.stringify(context),mode,'running',JSON.stringify(mids),now());
  });launch(tid,chars,configs,fault,context);return {turnId:tid,replayed:false,...(followUp?{followUp:{policy:followUp.policy,limit:followUp.limit,skipped:followUp.skipped}}:{})};
 });
 // Room transcript in the common web-exporter format (download).
 app.get('/api/rooms/:id/export',(req,reply)=>{requireOwner(req);const r=room(req.params.id);const q=parseExportQuery(req.query||{});const out=exportTranscript(s,r,q);reply.header('Content-Disposition',"attachment; filename=\"ai-chatroom-export.txt\"; filename*=UTF-8''"+encodeURIComponent(exportFileName(r,q.member,q.from,q.to,out.names))).header('X-Export-Count',String(out.count)).type('text/plain; charset=utf-8');return out.text});
 app.get('/api/rooms/:id/turns',req=>{room(req.params.id);return s.all('SELECT id,status,mode,participants,created_at FROM turns WHERE room_id=? ORDER BY created_at DESC LIMIT 30',req.params.id)});
 app.post('/api/turns/:id/cancel',req=>{const t=s.one('SELECT * FROM turns WHERE id=?',req.params.id);if(!t)throw error(404,'回合不存在');if(t.status==='running'){for(const inv of s.all("SELECT * FROM model_invocations WHERE turn_id=? AND status='running'",t.id))controls.get(inv.id)?.abort();s.run("UPDATE turns SET status='cancelled' WHERE id=?",t.id);s.run("UPDATE messages SET status='cancelled',revision=revision+1 WHERE turn_id=? AND status='streaming'",t.id);s.run('UPDATE messages SET visible=1 WHERE turn_id=?',t.id);notify(t.room_id,'refresh',{turnId:t.id,status:'cancelled'})}return {ok:true}});
 app.post('/api/turns/:id/retry',req=>{
  const t=s.one('SELECT * FROM turns WHERE id=?',req.params.id),mid=req.body?.memberId;if(!t)throw error(404,'回合不存在');if(t.status==='running')throw error(409,'回合尚未結束');const c=s.one('SELECT * FROM characters WHERE id=?',mid);if(c?.archived)throw error(409,'MEMBER_ARCHIVED');const old=c&&s.one('SELECT * FROM model_invocations WHERE turn_id=? AND character_id=? ORDER BY started_at DESC LIMIT 1',t.id,mid);if(!old||!['error','interrupted','cancelled','queue_timeout','queue_full'].includes(old.status))throw error(409,'此成員不可重試');
  if(room(t.room_id).status!=='active'||s.one("SELECT id FROM turns WHERE room_id=? AND status='running'",t.room_id))throw error(409,'房間不可重試');const retryConfig=configValid(JSON.parse(old.config));providerCheck({[mid]:retryConfig},req);s.run("UPDATE turns SET status='running' WHERE id=?",t.id);track(invoke(t.id,c,{...JSON.parse(old.config),...retryConfig},'none',(ctx=>{const round={mode:t.mode,order:JSON.parse(t.participants),...(ctx.followUp?{followUp:{policy:ctx.followUp.policy,pool:ctx.followUp.pool}}:{})};return t.mode==='group'||ctx.followUp?{...ctx,round,memberContexts:{...memberContextFor([c],null),...(ctx.memberContexts||{})},messages:[...ctx.messages,...turnReplies(t.id,c.id)]}:{...ctx,round}})({...JSON.parse(t.context),sender:{deviceId:req.device.id,localOwner:isLocalOwner(req)}})));return {turnId:t.id};
 });
 app.get('/api/memory',()=>s.all('SELECT * FROM memory_events ORDER BY created_at DESC').map(e=>({...e,sources:s.all('SELECT message_id FROM memory_sources WHERE event_id=?',e.id).map(x=>x.message_id),source_provenance:sourceProvenance(e.id)})));
 app.post('/api/memory',req=>{requireOwner(req);const b=req.body||{},rid=b.roomId;room(rid);const title=text(b.title,120),detail=text(b.detail,4000);if(sensitive(title+' '+detail))throw error(400,'請移除疑似憑證，秘密不得加入記憶候選');const sources=Array.isArray(b.sources)?b.sources:[];if(sources.length>20)throw error(400,'來源太多');for(const source of sources){const m=message(source);if(m.room_id!==rid||!m.visible||m.deleted)throw error(400,'來源訊息不可用')}
  const supersedes=b.supersedes||null;if(supersedes&&!s.one("SELECT id FROM memory_events WHERE id=? AND room_id=? AND approval_status='approved'",supersedes,rid))throw error(400,'被更正事件不存在');const eid=id();s.transaction(()=>{s.run('INSERT INTO memory_events VALUES(?,?,?,?,?,?,?,?,?,?,?)',eid,rid,title,detail,'decision','draft',0,0,supersedes,now(),null);for(const source of sources)s.run('INSERT INTO memory_sources VALUES(?,?)',eid,source);s.audit(req.device.id,'memory_candidate',eid)});return {id:eid};
 });
 app.post('/api/memory/:id/review',req=>{requireOwner(req);const b=req.body||{},e=s.one('SELECT * FROM memory_events WHERE id=?',req.params.id);if(!e||e.approval_status!=='draft')throw error(409,'候選不在待審狀態');const title=text(b.title||e.title,120),detail=text(b.detail||e.detail,4000);if(sensitive(title+' '+detail))throw error(400,'疑似憑證');s.run("UPDATE memory_events SET title=?,detail=?,approval_status='reviewed' WHERE id=?",title,detail,e.id);s.audit(req.device.id,'memory_review',e.id);return {ok:true}});
 app.post('/api/memory/:id/approve',req=>{requireOwner(req);const e=s.one("SELECT * FROM memory_events WHERE id=? AND approval_status='reviewed'",req.params.id);if(!e)throw error(409,'請先校對候選');s.run("UPDATE memory_events SET approval_status='approved',export_allowed=?,model_allowed=?,approved_at=? WHERE id=?",req.body?.exportAllowed===true?1:0,req.body?.modelAllowed===true?1:0,now(),e.id);s.audit(req.device.id,'memory_approve',e.id);return {ok:true}});
 app.get('/api/snapshots',()=>s.all('SELECT * FROM snapshots ORDER BY sequence DESC'));
 app.post('/api/snapshots',req=>{requireOwner(req);const ids=req.body?.eventIds;if(!Array.isArray(ids)||!ids.length||ids.length>50||new Set(ids).size!==ids.length)throw error(400,'請選擇已核准事件');
  const chosen=ids.map(eid=>s.one("SELECT * FROM memory_events WHERE id=? AND approval_status='approved' AND export_allowed=1",eid));if(chosen.some(e=>!e))throw error(409,'只能發布已核准且允許匯出的事件');
  for(const e of chosen)if(s.one("SELECT id FROM memory_events WHERE supersedes=? AND approval_status='approved'",e.id))throw error(409,'事件已被更正，請選擇新版');
  if(chosen.some(e=>sensitive(e.title+' '+e.detail)))throw error(400,'發布前檢查發現疑似憑證');
  const sid=id(),date=now();let snapshot;
  s.transaction(()=>{const sequence=Number(s.one('SELECT COALESCE(MAX(sequence),0)+1 AS n FROM snapshots').n);const watermarks=Object.fromEntries([...new Set(chosen.map(e=>e.room_id))].map(rid=>[rid,s.one('SELECT seq FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 1',rid)?.seq||null]));snapshot={schema_version:'1.0.0',snapshot_id:sid,sequence,generated_at:date,approved_at:date,source_watermark:watermarks,scope:'recent_progress_and_important_changes',title:'AI聊天室｜最新脈絡',summary:'經人工批准的摘要；不是完整原文或官方內部記憶。',changes:chosen.map(e=>({event_id:e.id,category:e.category,status:'confirmed',title:e.title,detail:e.detail,occurred_at:e.created_at,supersedes:e.supersedes,source_provenance:sourceProvenance(e.id)})),open_questions:[],next_actions:[],redactions:['source_message_ids_local_only']};snapshot.content_hash=hash(snapshot);s.run('INSERT INTO snapshots VALUES(?,?,?,?,?)',sequence,sid,canonical(snapshot),snapshot.content_hash,date);s.audit(req.device.id,'snapshot_approve',sid)});return snapshot;
 });
 app.get('/api/snapshots/:id/export',req=>{const snap=s.one('SELECT * FROM snapshots WHERE id=?',req.params.id);if(!snap)throw error(404,'快照不存在');const body=JSON.parse(snap.body_json);if(req.query.format==='json')return body;return renderSnapshot(body)});

 const requireLocalOwner=(req,service='SYSTEM')=>{requireOwner(req);const hostUrl=new URL('http://'+req.headers.host);let origin;try{origin=new URL(req.headers.origin)}catch{}const proxy=Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('tailscale-'));if(!['127.0.0.1','localhost'].includes(hostUrl.hostname)||!['127.0.0.1','::1'].includes(req.ip)||!origin||origin.protocol!=='http:'||origin.host!==hostUrl.host||proxy)throw error(403,service+'_LOCAL_OWNER_REQUIRED：請在 Windows 本機視窗操作')};
 const isLocalOwner=req=>{try{requireLocalOwner(req,'PROVIDER');return true}catch{return false}};
 const providerError=e=>error(e.statusCode&&e.statusCode<500?e.statusCode:409,(e.code&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'PROVIDER_ERROR')+(e.detail&&typeof e.detail==='string'?'：'+e.detail.slice(0,600):''));
 const providerCheck=(configs,req)=>{try{providers.checkTurn(configs,{localOwner:isLocalOwner(req)})}catch(e){throw providerError(e)}};
 // Models the owner adds (no presets). Reading is owner-only; every change needs the Windows host itself.
 // Keys are never part of these routes: they are typed only in Setup-Providers.cmd.
 const modelAction=fn=>{try{return fn()}catch(e){const err=providerError(e);if(e.members)err.members=e.members;throw err}};
 const modelOut=async id=>(await providers.view()).models.find(m=>m.id===id);
 app.get('/api/models',async req=>{requireOwner(req);return {localOwner:looksLocal(req),...await providers.view()}});
 app.post('/api/models',async req=>{requireLocalOwner(req,'MODEL');const m=modelAction(()=>providers.models.add(req.body||{},req.device.id));s.audit(req.device.id,'model_add',m.id);return modelOut(m.id)});
 app.post('/api/models/:id',async req=>{requireLocalOwner(req,'MODEL');modelAction(()=>providers.models.update(req.params.id,req.body||{},req.device.id));s.audit(req.device.id,'model_update',req.params.id);return modelOut(req.params.id)});
 app.post('/api/models/:id/pause',async req=>{requireLocalOwner(req,'MODEL');modelAction(()=>providers.models.setPaused(req.params.id,req.body?.paused,req.device.id));s.audit(req.device.id,req.body?.paused?'model_pause':'model_resume',req.params.id);return modelOut(req.params.id)});
 app.post('/api/models/:id/topup',async req=>{requireLocalOwner(req,'MODEL');modelAction(()=>providers.ledger.topup(req.params.id,req.body?.amount,req.device.id));s.audit(req.device.id,'model_topup',req.params.id);return modelOut(req.params.id)});
 app.post('/api/models/:id/archive',async req=>{requireLocalOwner(req,'MODEL');if(req.body?.confirmation!=='ARCHIVE_MODEL')throw error(400,'MODEL_CONFIRMATION_REQUIRED');modelAction(()=>providers.models.archive(req.params.id,req.device.id));s.audit(req.device.id,'model_archive',req.params.id);return modelOut(req.params.id)});
 app.post('/api/models/:id/restore',async req=>{requireLocalOwner(req,'MODEL');modelAction(()=>providers.models.restore(req.params.id,req.device.id));s.audit(req.device.id,'model_restore',req.params.id);return modelOut(req.params.id)});
 systemServices=registerSystemRoutes({app,store:s,dbFile,appVersion,requireLocalOwner,track,backupFactory:systemBackupFactory,sensitive,notify,disconnect:deviceId=>{for(const set of subscribers.values())for(const client of set)if(client.deviceId===deviceId)client.destroy()}});
 if(existsSync(dist))await app.register(serveStatic,{root:dist,maxAge:0});else app.get('/',()=>({message:'請先 npm run build'}));
 app.addHook('preClose',async()=>{for(const c of controls.values())c.abort();for(const set of subscribers.values())for(const client of set)client.destroy();await Promise.allSettled([...activeTasks])});
 app.addHook('onClose',async()=>{s.db.close()});
 return {app,store:s,mock,router,pairCode};
}
