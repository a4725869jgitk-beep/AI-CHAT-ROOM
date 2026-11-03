// User-added models. The owner adds every model connection themselves; nothing is preset.
// Two kinds:
//   api — any OpenAI-compatible /chat/completions endpoint (DeepSeek, Gemini, OpenRouter, a local Ollama /
//         LM Studio / vLLM server …). The API key, when the endpoint needs one, is typed only in
//         Setup-Providers.cmd and kept DPAPI-encrypted; a model may reuse another model's key.
//   cli — an official command-line client the owner is signed in to (Claude Code, Grok CLI, Codex CLI).
// Usage limits are an owner choice per model: none, a monthly USD budget (needs prices; can be topped up)
// or a call count per day / per month (can be topped up). Nothing here is ever deleted: models are
// archived, and every change is appended to model_history.
import {randomBytes} from 'node:crypto';
import {now} from '../store.mjs';
const fail=(code,status=400)=>Object.assign(Error(code),{code,statusCode:status});

export const MODEL_LIMIT=50;
export const MODEL_ID=/^[a-z0-9][a-z0-9-]{1,40}$/;
const LABEL_BAD=/[\x00-\x1f<>]/;
const API_MODEL=/^[A-Za-z0-9._:/@+-]{1,120}$/;
const CLI_MODEL=/^[A-Za-z0-9._:-]{1,80}$/;
export const CLIS=Object.freeze(['claude','grok','codex']);
// 0.1.5 思考強度 and 網路搜尋, per model row. null = the service's own default. Only options the service really has are offered.
export const EFFORTS=Object.freeze({api:['none','minimal','low','medium','high','xhigh'],claude:['low','medium','high','xhigh','max'],codex:['none','minimal','low','medium','high','xhigh','max'],grok:['low','medium','high','xhigh']});
// Web search: Claude Code (WebSearch/WebFetch tools), Codex (live search) and OpenRouter (its web plugin, billed per request).
export const searchSupported=(kind,cli,baseUrl)=>kind==='cli'?cli==='claude'||cli==='codex':(()=>{try{return new URL(baseUrl).hostname==='openrouter.ai'}catch{return false}})();
const LOOPBACK=new Set(['localhost','127.0.0.1','[::1]','::1']);

// Form fill-ins only (no prices: they change; the owner copies them from the provider's page).
export const MODEL_EXAMPLES=Object.freeze([
 {example:'deepseek',label:'DeepSeek',kind:'api',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',keyMode:'required',note:'platform.deepseek.com 建立 API key；模型 ID 以官方文件為準'},
 {example:'gemini',label:'Gemini',kind:'api',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',model:'gemini-3.8-flash',keyMode:'required',note:'Google AI Studio 建立 API key；免費層的內容可能被用於改進產品'},
 {example:'openrouter',label:'OpenRouter',kind:'api',baseUrl:'https://openrouter.ai/api/v1',model:'qwen/qwen-plus',keyMode:'required',note:'openrouter.ai 建立 key；一把 key 可用幾百種模型（含 Qwen、Llama 等開源模型）'},
 {example:'ollama',label:'Ollama（本機）',kind:'api',baseUrl:'http://127.0.0.1:11434/v1',model:'qwen2.5:7b',keyMode:'none',note:'先安裝 Ollama 並 ollama pull 模型；完全在自己電腦上執行，不需要 key'},
 {example:'lmstudio',label:'LM Studio（本機）',kind:'api',baseUrl:'http://127.0.0.1:1234/v1',model:'local-model',keyMode:'none',note:'在 LM Studio 載入模型並開啟 Local Server；模型 ID 看它的 Server 頁'},
 {example:'claude',label:'Claude（訂閱）',kind:'cli',cli:'claude',model:'sonnet',note:'安裝官方 Claude Code 並以訂閱帳號登入；Setup-Providers.cmd 選 3 登記'},
 {example:'grok',label:'Grok（訂閱，實驗性）',kind:'cli',cli:'grok',model:'default',note:'安裝官方 Grok CLI 並 grok login；Setup-Providers.cmd 選 3 登記'},
 {example:'codex',label:'ChatGPT（Codex CLI，訂閱）',kind:'cli',cli:'codex',model:'default',note:'用 ChatGPT 方案：Setup-Providers.cmd 選 3 → codex（找不到可直接下載官方版）並用 ChatGPT 登入；模型 ID 填 default 由 Codex 決定，或填方案可用的模型 ID'}
]);

// Old builds had a fixed list; a connection the owner had ENABLED there becomes a model with the same id
// (so its saved key and member assignments keep working). Nothing else is carried over.
const LEGACY={
 deepseek:{label:'DeepSeek',kind:'api',base_url:'https://api.deepseek.com',prices:{'deepseek-flash':[0.3,1.2,0.006],'deepseek-v4-pro':[1.32,3.96,0.044]}},
 gemini:{label:'Gemini',kind:'api',base_url:'https://generativelanguage.googleapis.com/v1beta/openai',prices:{'gemini-3.8-flash':[0.75,3.75],'gemini-3.5-flash-lite':[0.3,2.5]}},
 qwen:{label:'Qwen（OpenRouter）',kind:'api',base_url:'https://openrouter.ai/api/v1',prices:{'qwen/qwen-plus':[0.65,1.56],'qwen/qwen3-max':[5,12]}},
 anthropic:{label:'Claude（訂閱）',kind:'cli',cli:'claude',calls:120},
 grok:{label:'Grok（訂閱，實驗性）',kind:'cli',cli:'grok',calls:60}
};

const num=(v,{min=0,max=1000,places=6,code='MODEL_PRICE_INVALID'}={})=>{if(v===undefined||v===null||v==='')return null;const n=typeof v==='string'?Number(v):v;if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max||Math.round(n*10**places)!==n*10**places)throw fail(code);return n};

export function normalizeBaseUrl(raw){
 if(typeof raw!=='string'||raw.length>300)throw fail('MODEL_URL_INVALID');
 let u;try{u=new URL(raw.trim())}catch{throw fail('MODEL_URL_INVALID')}
 if(u.username||u.password||u.search||u.hash)throw fail('MODEL_URL_INVALID');
 const loop=LOOPBACK.has(u.hostname);
 if(u.protocol!=='https:'&&!(u.protocol==='http:'&&loop))throw fail('MODEL_URL_NOT_HTTPS');
 let path=u.pathname.replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
 return u.origin+path;
}

function limitFrom(b,kind,prices){
 const mode=b.limitMode??'none';
 if(!['none','usd','calls'].includes(mode))throw fail('MODEL_LIMIT_INVALID');
 if(mode==='usd'){
  if(kind!=='api')throw fail('MODEL_LIMIT_USD_NEEDS_API');
  if(prices.in===null||prices.out===null)throw fail('MODEL_LIMIT_USD_NEEDS_PRICES');
  const usd=num(b.limitUsd,{min:0.5,max:10000,places:2,code:'MODEL_LIMIT_INVALID'});if(usd===null)throw fail('MODEL_LIMIT_INVALID');
  return {limit_mode:'usd',limit_usd:usd,limit_calls:null,limit_period:'month'};
 }
 if(mode==='calls'){
  const calls=Number(b.limitCalls),period=b.limitPeriod??'day';
  if(!Number.isInteger(calls)||calls<1||calls>100000||!['day','month'].includes(period))throw fail('MODEL_LIMIT_INVALID');
  return {limit_mode:'calls',limit_usd:null,limit_calls:calls,limit_period:period};
 }
 return {limit_mode:'none',limit_usd:null,limit_calls:null,limit_period:null};
}

export class ModelStore{
 constructor(store){
  this.s=store;
  store.db.exec(`CREATE TABLE IF NOT EXISTS models(id TEXT PRIMARY KEY,label TEXT NOT NULL,kind TEXT NOT NULL,base_url TEXT,model TEXT NOT NULL,cli TEXT,key_mode TEXT NOT NULL,key_ref TEXT,price_in REAL,price_out REAL,price_cached REAL,max_output INTEGER NOT NULL,limit_mode TEXT NOT NULL,limit_usd REAL,limit_calls INTEGER,limit_period TEXT,allow_phones INTEGER NOT NULL DEFAULT 0,paused INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS model_history(sequence INTEGER PRIMARY KEY AUTOINCREMENT,model_id TEXT NOT NULL,action TEXT NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS model_history_no_update BEFORE UPDATE ON model_history BEGIN SELECT RAISE(ABORT,'model history is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS model_history_no_delete BEFORE DELETE ON model_history BEGIN SELECT RAISE(ABORT,'model history is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS models_no_delete BEFORE DELETE ON models BEGIN SELECT RAISE(ABORT,'models are archived, never deleted'); END;
  CREATE TABLE IF NOT EXISTS model_topups(id TEXT PRIMARY KEY,model_id TEXT NOT NULL,period TEXT NOT NULL,unit TEXT NOT NULL,amount REAL NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS model_topups_no_update BEFORE UPDATE ON model_topups BEGIN SELECT RAISE(ABORT,'top-ups are append-only'); END;
  CREATE TRIGGER IF NOT EXISTS model_topups_no_delete BEFORE DELETE ON model_topups BEGIN SELECT RAISE(ABORT,'top-ups are append-only'); END;`);
  const cols=store.all('PRAGMA table_info(models)').map(c=>c.name);
  if(!cols.includes('effort'))store.db.exec('ALTER TABLE models ADD COLUMN effort TEXT');
  if(!cols.includes('web_search'))store.db.exec('ALTER TABLE models ADD COLUMN web_search INTEGER NOT NULL DEFAULT 0');
  this.migrateLegacy();
 }
 log(id,action,body,actor){this.s.run('INSERT INTO model_history(model_id,action,body,actor,at) VALUES(?,?,?,?,?)',id,action,JSON.stringify(body),actor,now())}
 get(id){return typeof id==='string'?this.s.one('SELECT * FROM models WHERE id=?',id)||null:null}
 list({includeArchived=true}={}){return this.s.all(`SELECT * FROM models ${includeArchived?'':'WHERE archived=0'} ORDER BY archived,created_at`)}
 require(id){const m=this.get(id);if(!m)throw fail('MODEL_NOT_FOUND',404);return m}
 newId(label){const base=String(label).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,28)||'model';let id;do id=(/^[a-z0-9]/.test(base)?base:'model')+'-'+randomBytes(2).toString('hex');while(this.get(id));return id}
 // Validates a full add/update body into column values. `prev` is the stored row on update.
 columns(b,prev=null){
  if(!b||typeof b!=='object')throw fail('MODEL_INVALID');
  const kind=prev?prev.kind:b.kind;if(!['api','cli'].includes(kind))throw fail('MODEL_KIND_INVALID');
  if(prev&&b.kind!==undefined&&b.kind!==prev.kind)throw fail('MODEL_KIND_FIXED');
  const pick=(k,col)=>b[k]!==undefined?b[k]:prev?prev[col]:undefined;
  const label=pick('label','label');if(typeof label!=='string'||!label.trim()||label.trim().length>40||LABEL_BAD.test(label))throw fail('MODEL_LABEL_INVALID');
  const model=pick('model','model');
  const out={label:label.trim(),kind};
  if(kind==='api'){
   out.base_url=normalizeBaseUrl(pick('baseUrl','base_url'));
   if(typeof model!=='string'||!API_MODEL.test(model.trim()))throw fail('MODEL_ID_INVALID');out.model=model.trim();out.cli=null;
   const keyMode=pick('keyMode','key_mode')??'required';if(!['required','none'].includes(keyMode))throw fail('MODEL_KEY_MODE_INVALID');out.key_mode=keyMode;
   let ref=b.keyFrom!==undefined?b.keyFrom:prev?.key_ref??null;if(ref===''||keyMode==='none')ref=null;
   if(ref!==null){const r=this.get(ref);if(!r||r.kind!=='api'||r.key_mode!=='required'||r.key_ref||r.id===prev?.id)throw fail('MODEL_KEY_REF_INVALID')}
   out.key_ref=ref;
  }else{
   const cli=pick('cli','cli');if(!CLIS.includes(cli))throw fail('MODEL_CLI_INVALID');
   if(typeof model!=='string'||!CLI_MODEL.test(model.trim()))throw fail('MODEL_ID_INVALID');
   Object.assign(out,{base_url:null,model:model.trim(),cli,key_mode:'none',key_ref:null});
  }
  const prices={in:num(pick('priceIn','price_in')),out:num(pick('priceOut','price_out')),cached:num(pick('priceCached','price_cached'))};
  if(kind==='cli'&&(prices.in!==null||prices.out!==null||prices.cached!==null))throw fail('MODEL_PRICE_INVALID');
  if((prices.in===null)!==(prices.out===null))throw fail('MODEL_PRICE_INCOMPLETE');
  Object.assign(out,{price_in:prices.in,price_out:prices.out,price_cached:prices.cached});
  const maxOut=pick('maxOutputTokens','max_output')??4096;if(!Number.isInteger(maxOut)||maxOut<64||maxOut>65536)throw fail('MODEL_MAX_OUTPUT_INVALID');out.max_output=maxOut;
  const limitBody=!prev?b:{limitMode:b.limitMode??prev.limit_mode,limitUsd:b.limitUsd!==undefined?b.limitUsd:prev.limit_usd,limitCalls:b.limitCalls!==undefined?b.limitCalls:prev.limit_calls,limitPeriod:b.limitPeriod??prev.limit_period??undefined};
  Object.assign(out,limitFrom(limitBody,kind,prices));
  const phones=b.allowPhones!==undefined?b.allowPhones:prev?!!prev.allow_phones:false;if(typeof phones!=='boolean')throw fail('MODEL_INVALID');out.allow_phones=phones?1:0;
  const effort=b.effort!==undefined?(b.effort===''?null:b.effort):prev?prev.effort??null:null;
  if(effort!==null&&!(EFFORTS[kind==='api'?'api':out.cli]||[]).includes(effort))throw fail('MODEL_EFFORT_INVALID');out.effort=effort;
  const search=b.webSearch!==undefined?b.webSearch:prev?!!prev.web_search:false;if(typeof search!=='boolean')throw fail('MODEL_INVALID');
  if(search&&!searchSupported(kind,out.cli,out.base_url))throw fail('MODEL_SEARCH_UNSUPPORTED');
  // 0.1.5-r2: search fees and result length have no enforced upper bound, so a USD budget could not be kept.
  if(search&&out.limit_mode==='usd')throw fail('MODEL_SEARCH_USD_LIMIT');out.web_search=search?1:0;
  return out;
 }
 add(b,actor){
  if(Number(this.s.one('SELECT COUNT(*) AS n FROM models').n)>=MODEL_LIMIT)throw fail('MODEL_LIMIT_REACHED',409);
  const c=this.columns(b);
  if(this.s.one('SELECT id FROM models WHERE label=? AND archived=0',c.label))throw fail('MODEL_LABEL_TAKEN',409);
  const id=this.newId(c.label),at=now();
  this.s.transaction(()=>{this.s.run('INSERT INTO models(id,label,kind,base_url,model,cli,key_mode,key_ref,price_in,price_out,price_cached,max_output,limit_mode,limit_usd,limit_calls,limit_period,allow_phones,paused,archived,created_at,updated_at,effort,web_search) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?,?,?)',id,c.label,c.kind,c.base_url,c.model,c.cli,c.key_mode,c.key_ref,c.price_in,c.price_out,c.price_cached,c.max_output,c.limit_mode,c.limit_usd,c.limit_calls,c.limit_period,c.allow_phones,at,at,c.effort,c.web_search);this.log(id,'add',c,actor)});
  return this.get(id);
 }
 update(id,b,actor){
  const prev=this.require(id),c=this.columns(b,prev);
  if(c.label!==prev.label&&this.s.one('SELECT id FROM models WHERE label=? AND archived=0 AND id<>?',c.label,id))throw fail('MODEL_LABEL_TAKEN',409);
  if(prev.key_mode==='required'&&c.key_mode==='none'&&this.s.one('SELECT id FROM models WHERE key_ref=? AND archived=0',id))throw fail('MODEL_KEY_SHARED',409);
  this.s.transaction(()=>{this.s.run('UPDATE models SET label=?,base_url=?,model=?,cli=?,key_mode=?,key_ref=?,price_in=?,price_out=?,price_cached=?,max_output=?,limit_mode=?,limit_usd=?,limit_calls=?,limit_period=?,allow_phones=?,effort=?,web_search=?,updated_at=? WHERE id=?',c.label,c.base_url,c.model,c.cli,c.key_mode,c.key_ref,c.price_in,c.price_out,c.price_cached,c.max_output,c.limit_mode,c.limit_usd,c.limit_calls,c.limit_period,c.allow_phones,c.effort,c.web_search,now(),id);this.log(id,'update',c,actor)});
  return this.get(id);
 }
 setPaused(id,paused,actor){const m=this.require(id);if(typeof paused!=='boolean')throw fail('MODEL_INVALID');this.s.transaction(()=>{this.s.run('UPDATE models SET paused=?,updated_at=? WHERE id=?',paused?1:0,now(),m.id);this.log(m.id,paused?'pause':'resume',{},actor)});return this.get(id)}
 archive(id,actor){
  const m=this.require(id);
  const users=this.s.all("SELECT name FROM characters WHERE archived=0 AND json_extract(config,'$.provider')=?",id).map(r=>r.name);
  if(users.length)throw Object.assign(fail('MODEL_IN_USE',409),{members:users});
  if(this.s.one('SELECT id FROM models WHERE key_ref=? AND archived=0',id))throw fail('MODEL_KEY_SHARED',409);
  this.s.transaction(()=>{this.s.run('UPDATE models SET archived=1,updated_at=? WHERE id=?',now(),m.id);this.log(m.id,'archive',{},actor)});return this.get(id);
 }
 restore(id,actor){const m=this.require(id);if(this.s.one('SELECT id FROM models WHERE label=? AND archived=0 AND id<>?',m.label,id))throw fail('MODEL_LABEL_TAKEN',409);this.s.transaction(()=>{this.s.run('UPDATE models SET archived=0,updated_at=? WHERE id=?',now(),m.id);this.log(m.id,'restore',{},actor)});return this.get(id)}
 markFirstSend(id){if(!this.firstSendDone(id))this.log(id,'first-send',{},'system')}
 firstSendDone(id){return !!this.s.one("SELECT 1 FROM model_history WHERE model_id=? AND action='first-send'",id)}
 // The key a model actually uses (its own, or the model it borrows from).
 keyOwner(m){return m.key_mode==='required'?(m.key_ref||m.id):null}
 users(id){return this.s.all("SELECT id,name,marker FROM characters WHERE archived=0 AND json_extract(config,'$.provider')=?",id)}
 billingMode(m){return m.kind==='cli'?'subscription':m.key_mode==='none'?'free':'paid_api'}
 migrateLegacy(){
  if(this.s.one("SELECT 1 FROM model_history WHERE model_id='*' AND action='legacy-migration'"))return;
  const hasGrants=this.s.one("SELECT name FROM sqlite_master WHERE type='table' AND name='provider_grants'");
  const moved=[];
  if(hasGrants)for(const [id,l] of Object.entries(LEGACY)){
   const g=this.s.one("SELECT * FROM provider_grants WHERE provider=? AND action IN ('enable','disable') ORDER BY sequence DESC LIMIT 1",id);
   if(!g||g.action!=='enable'||this.get(id))continue;const body=JSON.parse(g.body),at=now();
   let row;if(l.kind==='api'){const model=typeof body.model==='string'&&l.prices[body.model]?body.model:Object.keys(l.prices)[0],[pin,pout,pcached]=l.prices[model];const cap=typeof body.capUsd==='number'?body.capUsd:5;
    row=[id,l.label,'api',l.base_url,model,null,'required',null,pin,pout,pcached??null,4096,'usd',cap,null,'month',body.allowPairedDevices?1:0]}
   else row=[id,l.label,'cli',null,typeof body.model==='string'?body.model:(l.cli==='claude'?'sonnet':'default'),l.cli,'none',null,null,null,null,4096,'calls',null,l.calls,'day',body.allowPairedDevices?1:0];
   this.s.run('INSERT INTO models(id,label,kind,base_url,model,cli,key_mode,key_ref,price_in,price_out,price_cached,max_output,limit_mode,limit_usd,limit_calls,limit_period,allow_phones,paused,archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)',...row,at,at);
   this.log(id,'migrated',{from:'legacy-connection'},'system');moved.push(id);
  }
  this.log('*','legacy-migration',{moved},'system');
 }
}
