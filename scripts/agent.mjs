// Agent.cmd — command-line control of AI聊天室 for AI agents (and scripts).
// Every command prints ONE line of JSON on stdout: {"ok":true,...} or {"ok":false,"error":"CODE","hint":"..."}.
// It talks to the running host on 127.0.0.1 with the per-run token the host writes to <data>/agent-token.txt.
// Things it deliberately cannot do: enter API keys (Setup-Providers.cmd only, typed by the user),
// or enable a paid connection without the exact confirmation word and a monthly cap.
import {readFileSync,existsSync,mkdirSync,openSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {maybeOpenAppWindow} from '../server/app-window.mjs';

const appRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class AgentError extends Error{constructor(code,hint=''){super(code);this.code=code;this.hint=hint}}
const fail=(code,hint)=>{throw new AgentError(code,hint)};

export function parseArgs(argv){
 const pos=[],opt={};
 for(let i=0;i<argv.length;i++){const a=argv[i];if(a.startsWith('--')){const k=a.slice(2);const v=argv[i+1];if(v===undefined||v.startsWith('--'))opt[k]=true;else{opt[k]=v;i++}}else pos.push(a)}
 return {pos,opt};
}
export function dataDir(env=process.env){return env.CHATROOM_DATA||(env.LOCALAPPDATA?join(env.LOCALAPPDATA,'AIChatroom','data'):resolve(appRoot,'data'))}
function readToken(env){const f=join(dataDir(env),'agent-token.txt');if(!existsSync(f))return null;try{return JSON.parse(readFileSync(f,'utf8'))}catch{return null}}
function portOf(env){const t=readToken(env);return Number(env.CHATROOM_PORT||t?.port||4327)}

export function client(env=process.env,fetchImpl=globalThis.fetch){
 const port=portOf(env),base=`http://127.0.0.1:${port}`;
 async function call(method,path,body){
  const t=readToken(env);
  if(!t)fail('HOST_NOT_STARTED','先執行 Agent.cmd start（或請使用者雙擊 Start.cmd）。');
  if(t.disabled)fail('AGENT_ACCESS_DISABLED','主機以 CHATROOM_AGENT_ACCESS=0 啟動，命令列控制已關閉。');
  let r;try{r=await fetchImpl(base+'/api'+path,{method,headers:{'x-agent-token':t.token,'x-chatroom-action':'1',origin:base,...(body!==undefined?{'content-type':'application/json'}:{})},body:body!==undefined?JSON.stringify(body):undefined})}
  catch{fail('HOST_UNREACHABLE',`連不到 ${base}。主機可能沒在執行：Agent.cmd start`)}
  const text=await r.text();let v;try{v=text?JSON.parse(text):null}catch{v=text}
  if(!r.ok){const msg=(v&&v.message)||String(r.status);if(r.status===401&&/^請先配對/.test(msg))fail('HOST_WITHOUT_AGENT_SUPPORT','執行中的主機不支援 Agent.cmd（舊版本）。請使用者關掉它的黑色視窗，再執行 Agent.cmd start。');fail(String(msg).split(/[：:]/)[0].trim(),hintFor(String(msg)))}
  return v;
 }
 return {port,base,get:p=>call('GET',p),post:(p,b={})=>call('POST',p,b)};
}
function hintFor(code){
 const h={AGENT_TOKEN_INVALID:'主機重新啟動過，代理金鑰已更換；重新讀取即可（再執行一次指令）。若仍失敗，主機可能是別的資料夾啟動的。',AGENT_ACCESS_REVOKED:'使用者在「裝置管理」撤銷了本機 AI 代理。請使用者在主機的「裝置管理」按「重新允許本機 AI 代理」。',
 MODEL_LIMIT_USD_NEEDS_PRICES:'金額上限要先給 --price-in 和 --price-out（每百萬 token 美元，照服務商官網）。',MODEL_URL_NOT_HTTPS:'外部服務的網址必須是 https；只有本機服務可以用 http://127.0.0.1。',
  MODEL_NOT_FOUND:'models list 看看有哪些模型。',MODEL_IN_USE:'先用 models assign <成員> mock 讓使用中的成員改回模擬。',MODEL_BUDGET_EXCEEDED:'本月金額上限已用完：問使用者要不要 models topup。',MODEL_CALL_LIMIT:'次數上限已用完：問使用者要不要 models topup。',PROVIDER_KEY_MISSING:'請使用者本人執行 Setup-Providers.cmd 選 1 輸入這個模型的 key。',MEMBER_NAME_TAKEN:'已有同名成員。',MEMBER_ARCHIVED:'成員已封存：members restore。'};
 return h[code.split(/[：:]/)[0].trim()]||'';
}
async function health(env,fetchImpl=globalThis.fetch){try{const r=await fetchImpl(`http://127.0.0.1:${portOf(env)}/api/health`);return r.ok?await r.json():null}catch{return null}}

async function resolveMember(c,ref){
 if(!ref)fail('MEMBER_REQUIRED','請指定成員 id 或名字。');
 const list=await c.get('/characters');
 const hit=list.find(m=>m.id===ref)||list.find(m=>m.name===ref&&!m.archived)||list.find(m=>m.name===ref);
 if(!hit)fail('MEMBER_NOT_FOUND',`找不到「${ref}」。members list 可以看到所有成員。`);
 return hit;
}
async function resolveRoom(c,ref){
 const list=await c.get('/rooms');const hit=list.find(r=>r.id===ref)||list.find(r=>r.title===ref);
 if(!hit)fail('ROOM_NOT_FOUND',`找不到房間「${ref}」。rooms list 看看。`);return hit;
}
const memberOut=m=>({id:m.id,name:m.name,marker:m.marker,archived:!!m.archived,uses:m.config.provider,model:m.config.model,personaVersion:m.persona_version});

const HELP={commands:{
 'doctor':'Check the install and the host (works without a running host)',
 'docs [--search <keywords>] [--doc <name>]':'Read the bundled user docs (works offline, no host needed). Without --search: the list of documents and section titles. With --search: the matching sections in full (ranked). Use it to answer the user\'s "how do I…" questions and relay the steps in your own words',
 'start [--wait 30]':'Start the host in the background, no window; reports if already running',
 'stop [--force]':'Stop a host that Agent.cmd started (--force only with the user\'s OK)',
 'status':'Host, members, rooms and models at a glance',
 'open':'Open the App window on this PC and pair it automatically (Windows)',
 'app-name [<name>|--reset]':'Read or set the app name',
 'members list':'List members',
 'members add --name <name> [--marker <emoji>] [--persona <text>|--persona-file <path>]':'Add a member',
 'members update <member> [--name <name>] [--marker <emoji>]':'Rename / change icon',
 'members persona <member> (--persona <text>|--persona-file <path>)':'Replace the persona (saved as a new version)',
 'members archive <member> --yes':'Archive (restorable). Ask the user first',
 'members restore <member>':'Restore an archived member',
 'models examples':'Fill-in examples (DeepSeek, Gemini, OpenRouter, Ollama, LM Studio, Claude/Grok CLI)',
 'models list':'Models the user added, with readiness, key status (never the key), limit and usage',
 'models add --label <name> (--url <baseUrl> --model <id> [--no-key|--key-from <model>] | --cli claude|grok|codex --model <id>) [--price-in <usd> --price-out <usd> [--price-cached <usd>]] [--limit none|usd|calls] [--usd <n>] [--calls <n> --per day|month] [--allow-phones] [--max-output <n>] [--effort <level>|--effort default] [--search|--no-search]':'Add a model. Ask the user first: which service, and which limit. --effort: api none|minimal|low|medium|high|xhigh, claude low|medium|high|xhigh|max, codex none|minimal|low|medium|high|xhigh|max, grok low|medium|high|xhigh (grok defaults to high, which can take 1-2 minutes per reply; suggest low or medium for chat). --search (web search, off by default) works for OpenRouter (billed per request by OpenRouter), claude and codex; ask the user first',
 'models update <model> [same options as add, except the type]':'Change a model',
 'models topup <model> --amount <n>':'Add USD (usd limit) or calls (calls limit) for the current period. Ask the user first',
 'models pause <model> | models resume <model>':'Pause / resume a model',
 'models archive <model> --yes | models restore <model>':'Archive (restorable) / restore',
 'models assign <member> <model|mock>':'Make a member use a model (mock = simulated replies)',
 'rooms list':'List rooms','rooms create <title>':'Create a room',
 'send <room> --text <message> [--members <a,b>|all] [--mode group|independent|single] [--wait 90]':'Send a message and wait for the replies',
 'phone-setup [--yes]':'Give phones a private HTTPS address via Tailscale (ask the user first; restart the host afterwards)',
 'phone-code':'One-time phone pairing code + pairing link (10 min). Show it to the user only'},
 notes:['<member> and <room> accept an id or the exact name.','Output is one JSON line; non-ASCII text is \\u-escaped (add --utf8 for raw UTF-8). Error hints are in Traditional Chinese.',
  'API keys are entered only by the user in Setup-Providers.cmd. This tool cannot and must not handle them.','When the user asks how a feature works or what an error code means, run docs --search <keywords or the code> first and answer from that text.','Before enabling a paid connection ask the user: whether, which model, and the monthly cap in USD.']};

export async function run(argv,{env=process.env,fetchImpl=globalThis.fetch,platform=process.platform,spawnImpl=spawn}={}){
 const {pos,opt}=parseArgs(argv),[cmd,sub]=pos;
 if(!cmd||cmd==='help'||opt.help)return {ok:true,usage:'Agent.cmd <command> [...]',...HELP};
 if(cmd==='docs'){
  // Offline: reads the docs shipped next to this script; the same sections the in-app help shows.
  const {splitSections,searchDocs,excerpt,DOC_TITLES}=await import('../app/doc-search.ts');
  const names=Object.keys(DOC_TITLES).filter(n=>existsSync(join(appRoot,'docs',n+'.md')));
  if(typeof opt.doc==='string'&&!names.includes(opt.doc))fail('DOC_NOT_FOUND',`沒有「${opt.doc}」這份文件。可用：${names.join('、')}`);
  const pick=typeof opt.doc==='string'?[opt.doc]:names,all=pick.flatMap(n=>splitSections(n,readFileSync(join(appRoot,'docs',n+'.md'),'utf8')));
  if(opt.search===true)fail('OPTION_VALUE_REQUIRED','--search 需要關鍵字，例如 docs --search 網路搜尋');
  if(typeof opt.search!=='string')return {ok:true,docs:pick.map(n=>({doc:n,title:DOC_TITLES[n],file:'docs/'+n+'.md',sections:all.filter(s=>s.doc===n).map(s=>s.path.join(' > ')||s.heading)})),hint:'docs --search <關鍵字或錯誤代碼> 會回傳相符段落的全文'};
  const hits=searchDocs(all,opt.search,{limit:6});
  return {ok:true,query:opt.search,results:hits.map(s=>({doc:s.doc,file:'docs/'+s.doc+'.md',section:s.path.join(' > ')||s.heading,text:excerpt(s,opt.search)})),...(hits.length?{}:{hint:'沒有相符段落：換個說法、拆成較短的關鍵字，或先用 docs 看章節列表'})};
 }
 if(cmd==='doctor'){
  const v=process.versions.node.split('.').map(Number),pkg=JSON.parse(readFileSync(join(appRoot,'package.json'),'utf8'));
  const checks=[
   {check:'node',ok:v[0]===24&&v[1]>=19,detail:process.version,hint:'需要 Node 24.19 以上、25 以下（免安裝版的 runtime\\node.exe 即可）'},
   {check:'files',ok:!existsSync(join(appRoot,'runtime','MANIFEST-SHA256.txt'))||existsSync(join(appRoot,'runtime','.files-verified')),hint:'先執行一次 Start.cmd 或 Agent.cmd start，讓它核對檔案'},
   {check:'packages',ok:existsSync(join(appRoot,'node_modules','fastify','package.json')),hint:'免安裝版：執行 Start.cmd 或 Agent.cmd 會自動解開；原始碼版：npm ci'},
   {check:'built',ok:existsSync(join(appRoot,'dist','index.html')),hint:'原始碼版：npm run build'},
   {check:'dataDir',ok:existsSync(dataDir(env)),detail:dataDir(env),hint:'第一次啟動主機時會自動建立'}];
  const h=await health(env,fetchImpl);checks.push({check:'host',ok:!!h,detail:h?`v${h.version} on 127.0.0.1:${portOf(env)}`:`127.0.0.1:${portOf(env)} 沒有回應`,hint:'Agent.cmd start'});
  if(h&&h.version!==pkg.version)checks.push({check:'hostVersion',ok:false,detail:`主機 v${h.version}，這個資料夾 v${pkg.version}`,hint:'執行中的主機是另一個版本（另一個資料夾）。要用這個版本：先停止舊主機，再在這個資料夾 Agent.cmd start'});
  if(h){let me=null;try{me=await client(env,fetchImpl).get('/me')}catch(e){checks.push({check:'agentAccess',ok:false,detail:e.code,hint:e.hint})}if(me)checks.push({check:'agentAccess',ok:true,detail:me.label})}
  return {ok:checks.every(c=>c.ok),appVersion:pkg.version,platform,checks};
 }
 if(cmd==='start'){
  const h0=await health(env,fetchImpl);if(h0)return {ok:true,alreadyRunning:true,url:`http://127.0.0.1:${portOf(env)}`,version:h0.version};
  const data=dataDir(env),port=Number(env.CHATROOM_PORT||4327);mkdirSync(data,{recursive:true});
  try{execFileSync(process.execPath,[join(appRoot,'scripts','sqlite-spike.mjs')],{stdio:'ignore'})}catch{fail('SQLITE_CHECK_FAILED','Node 內建 SQLite／FTS5 檢查失敗：需要 Node 24.19 以上、25 以下（免安裝版請用 Agent.cmd 執行，它會用 runtime\\node.exe）。')}
  const log=openSync(join(data,'agent-host.log'),'a');
  const child=spawnImpl(process.execPath,[join(appRoot,'server','start.mjs')],{cwd:appRoot,detached:true,windowsHide:true,stdio:['ignore',log,log],env:{...env,CHATROOM_DATA:data,CHATROOM_PORT:String(port),CHATROOM_OPEN_APP:'0',CHATROOM_LAUNCHED_BY:'agent'}});child.unref?.();
  const until=Date.now()+Number(opt.wait||30)*1000;
  while(Date.now()<until){await sleep(500);const h=await health({...env,CHATROOM_PORT:String(port)},fetchImpl);if(h)return {ok:true,started:true,pid:child.pid,url:`http://127.0.0.1:${port}`,version:h.version,log:join(data,'agent-host.log'),next:'Agent.cmd status；要給使用者看畫面：Agent.cmd open'}}
  let tail='';try{tail=readFileSync(join(data,'agent-host.log'),'utf8').split(/\r?\n/).slice(-8).join('\n')}catch{}
  fail('HOST_START_TIMEOUT','主機沒有在時限內啟動。紀錄檔最後幾行：\n'+tail);
 }
 if(cmd==='stop'){
  const t=readToken(env),h=await health(env,fetchImpl);if(!h)return {ok:true,alreadyStopped:true};
  if(!t?.pid)fail('HOST_PID_UNKNOWN','不知道主機的程序編號；請使用者關掉主機的黑色視窗。');
  if(t.launchedBy!=='agent'&&!opt.force)fail('HOST_STARTED_BY_USER','主機是使用者用 Start.cmd 開的。請使用者自己關掉黑色視窗；若使用者同意由你停止，再加 --force。');
  try{process.kill(t.pid)}catch{fail('HOST_STOP_FAILED','無法停止；請使用者關掉主機的黑色視窗。')}
  for(let i=0;i<20;i++){await sleep(300);if(!await health(env,fetchImpl))return {ok:true,stopped:true,pid:t.pid}}
  fail('HOST_STOP_TIMEOUT','送出停止後主機仍在回應。');
 }
 if(cmd==='phone-setup'){
  const {apply,inspect}=await import('./phone-setup.mjs');
  if(platform!=='win32')fail('WINDOWS_ONLY','手機設定只能在 Windows 主機上執行。');
  if(!opt.yes){const info=await inspect({env});return {ok:false,error:info.ready?'CONFIRMATION_REQUIRED':'PHONE_NOT_READY',...info,hint:info.ready?`會執行 tailscale serve --bg ${portOf(env)}（只有使用者自己 tailnet 裡的裝置連得到），並把 ${info.phoneUrl} 加進允許清單。先問使用者，同意後加 --yes。`:info.hint}}
  const r=await apply({data:dataDir(env),port:portOf(env),confirm:true,env});return {ok:!!r.done,...r};
 }
 const c=client(env,fetchImpl);
 if(cmd==='status'){
  const h=await health(env,fetchImpl);if(!h)fail(readToken(env)?'HOST_UNREACHABLE':'HOST_NOT_STARTED','主機沒有在執行：Agent.cmd start');
  const [members,rooms,models]=await Promise.all([c.get('/characters'),c.get('/rooms'),c.get('/models')]);
  return {ok:true,url:c.base,appName:h.appName,version:h.version,members:members.filter(m=>!m.archived).map(memberOut),archivedMembers:members.filter(m=>m.archived).length,rooms:rooms.map(r=>({id:r.id,title:r.title,status:r.status})),models:models.models.filter(x=>!x.archived).map(x=>({id:x.id,label:x.label,ready:x.ready,paused:x.paused,limit:x.usage.limit,users:x.users.map(u=>u.name)}))};
 }
 if(cmd==='open'){
  const {code}=await c.post('/devices/owner-code',{}),url=`${c.base}/#pair=${code}`;
  const r=maybeOpenAppWindow(url,{env:{...env,CHATROOM_OPEN_APP:'1'},platform});
  return {ok:true,window:r,url:c.base,note:r==='opened'?'App 視窗已開啟，並會自動配對。':'這台電腦沒有開出 App 視窗；請使用者用瀏覽器開網址並照配對頁說明操作。'};
 }
 if(cmd==='app-name'){
  if(opt.reset)return {ok:true,...await c.post('/app-name',{name:''})};
  if(sub)return {ok:true,...await c.post('/app-name',{name:pos.slice(1).join(' ')})};
  return {ok:true,name:(await health(env,fetchImpl))?.appName};
 }
 if(cmd==='members'){
  if(!sub||sub==='list')return {ok:true,members:(await c.get('/characters')).map(memberOut)};
  const persona=()=>{if(typeof opt['persona-file']==='string'){try{return readFileSync(opt['persona-file'],'utf8').replace(/^\uFEFF/,'')}catch{fail('PERSONA_FILE_UNREADABLE','讀不到 --persona-file 指定的檔案（請用 UTF-8 文字檔）。')}}return typeof opt.persona==='string'?opt.persona:undefined};
  if(sub==='add'){if(typeof opt.name!=='string')fail('MEMBER_NAME_REQUIRED','--name <名字>');const p=persona();return {ok:true,member:memberOut(await c.post('/characters',{name:opt.name,...(typeof opt.marker==='string'?{marker:opt.marker}:{}),...(p!==undefined?{persona:p}:{})}))}}
  const m=await resolveMember(c,pos[2]);
  if(sub==='update')return {ok:true,member:memberOut(await c.post(`/characters/${m.id}/profile`,{...(typeof opt.name==='string'?{name:opt.name}:{}),...(typeof opt.marker==='string'?{marker:opt.marker}:{})}))};
  if(sub==='persona'){const p=persona();if(!p)fail('PERSONA_REQUIRED','--persona <文字> 或 --persona-file <路徑>');const pre=await c.post('/system/persona-preview',{kind:'paste',characterId:m.id,text:p});await c.post('/system/persona-save',{ticketId:pre.ticketId,confirmation:'SAVE_PERSONAS'});return {ok:true,member:memberOut(await resolveMember(c,m.id))}}
  if(sub==='archive'){if(!opt.yes)fail('CONFIRMATION_REQUIRED','封存前請先問使用者，同意後加 --yes。');return {ok:true,member:memberOut(await c.post(`/characters/${m.id}/archive`,{confirmation:'ARCHIVE_MEMBER'}))}}
  if(sub==='restore')return {ok:true,member:memberOut(await c.post(`/characters/${m.id}/restore`,{}))};
  fail('UNKNOWN_COMMAND','members list|add|update|persona|archive|restore');
 }
 if(cmd==='models'){
  const view=async()=>(await c.get('/models')).models;
  const out=m=>({id:m.id,label:m.label,kind:m.kind,url:m.baseUrl,model:m.model,cli:m.cli,ready:m.ready,paused:m.paused,archived:m.archived,
   key:m.kind==='cli'?(m.cliPath?'cli-registered':'cli-not-registered'):!m.key.required?'not-needed':m.key.owner!==m.id?(m.key.present?'borrowed':'borrowed-missing'):m.key.present?'set':'missing',
   limit:m.usage.limit,spentUsdThisMonth:m.usage.spentUsd,callsThisMonth:m.usage.calls,users:m.users.map(u=>u.name),allowPhones:m.allowPhones,effort:m.effort,webSearch:m.webSearch,
   todo:m.archived||m.ready?null:m.kind==='cli'?'使用者安裝並登入官方 CLI，再執行 Setup-Providers.cmd 選 3 登記':'使用者本人執行 Setup-Providers.cmd 選 1，輸入「'+(m.key.ownerLabel||m.label)+'」的 API key'});
  const find=async ref=>{if(!ref)fail('MODEL_REQUIRED','請指定模型 id 或名稱。');const all=await view();const hit=all.find(m=>m.id===ref)||all.find(m=>m.label===ref&&!m.archived)||all.find(m=>m.label===ref);if(!hit)fail('MODEL_NOT_FOUND',`找不到「${ref}」。models list 看看。`);return hit};
  const fields=async()=>{const b={};const n=k=>opt[k]===undefined?undefined:opt[k]===true?fail('OPTION_VALUE_REQUIRED','--'+k+' 需要值'):Number(opt[k]);
   if(typeof opt.label==='string')b.label=opt.label;if(typeof opt.model==='string')b.model=opt.model;
   if(typeof opt.url==='string'){b.baseUrl=opt.url;b.keyMode=opt['no-key']?'none':'required'}else if(opt['no-key'])b.keyMode='none';
   if(typeof opt['key-from']==='string')b.keyFrom=(await find(opt['key-from'])).id;
   if(typeof opt.cli==='string')b.cli=opt.cli;
   for(const [k,f] of [['price-in','priceIn'],['price-out','priceOut'],['price-cached','priceCached'],['max-output','maxOutputTokens']])if(opt[k]!==undefined)b[f]=n(k);
   if(typeof opt.limit==='string')b.limitMode=opt.limit;if(opt.usd!==undefined)b.limitUsd=n('usd');if(opt.calls!==undefined)b.limitCalls=n('calls');if(typeof opt.per==='string')b.limitPeriod=opt.per;
   if(opt['allow-phones'])b.allowPhones=true;if(opt['no-phones'])b.allowPhones=false;
   if(opt.effort!==undefined){if(opt.effort===true)fail('OPTION_VALUE_REQUIRED','--effort 需要值');b.effort=opt.effort==='default'?'':opt.effort}
   if(opt.search)b.webSearch=true;if(opt['no-search'])b.webSearch=false;return b};
  if(!sub||sub==='list')return {ok:true,models:(await view()).map(out)};
  if(sub==='examples')return {ok:true,examples:(await c.get('/models')).examples,note:'範例只是填表參考，沒有價格；模型 ID 與價格請以服務商官網為準。'};
  if(sub==='add'){const b=await fields();b.kind=typeof opt.cli==='string'?'cli':'api';if(b.kind==='api'&&!b.keyMode)b.keyMode='required';return {ok:true,model:out(await c.post('/models',b))}}
  if(sub==='assign'){const member=await resolveMember(c,pos[2]),ref=pos[3];if(!ref)fail('MODEL_REQUIRED','models assign <成員> <模型|mock>');
   const provider=ref==='mock'?'mock':(await find(ref)).id;await c.post(`/characters/${member.id}/config`,{provider});return {ok:true,member:memberOut(await resolveMember(c,member.id))}}
  const m=await find(pos[2]);
  if(sub==='update')return {ok:true,model:out(await c.post(`/models/${m.id}`,await fields()))};
  if(sub==='topup'){if(opt.amount===undefined||opt.amount===true)fail('AMOUNT_REQUIRED','--amount <美元或次數>（先問使用者）');return {ok:true,model:out(await c.post(`/models/${m.id}/topup`,{amount:Number(opt.amount)}))}}
  if(sub==='pause'||sub==='resume')return {ok:true,model:out(await c.post(`/models/${m.id}/pause`,{paused:sub==='pause'}))};
  if(sub==='archive'){if(!opt.yes)fail('CONFIRMATION_REQUIRED','封存前請先問使用者，同意後加 --yes。');return {ok:true,model:out(await c.post(`/models/${m.id}/archive`,{confirmation:'ARCHIVE_MODEL'}))}}
  if(sub==='restore')return {ok:true,model:out(await c.post(`/models/${m.id}/restore`,{}))};
  fail('UNKNOWN_COMMAND','models list|examples|add|update|topup|pause|resume|archive|restore|assign');
 }
 if(cmd==='rooms'){
  if(!sub||sub==='list')return {ok:true,rooms:(await c.get('/rooms')).map(r=>({id:r.id,title:r.title,status:r.status}))};
  if(sub==='create'){const title=pos.slice(2).join(' ');if(!title)fail('ROOM_TITLE_REQUIRED','rooms create <名稱>');const r=await c.post('/rooms',{title});return {ok:true,room:{id:r.id,title:r.title}}}
  fail('UNKNOWN_COMMAND','rooms list|create');
 }
 if(cmd==='send'){
  const room=await resolveRoom(c,sub);if(typeof opt.text!=='string')fail('TEXT_REQUIRED','--text <訊息>');
  const all=(await c.get('/characters')).filter(m=>!m.archived);
  const members=!opt.members||opt.members==='all'?all:await Promise.all(String(opt.members).split(',').map(x=>resolveMember(c,x.trim())));
  if(!members.length)fail('NO_MEMBERS','還沒有成員：members add');
  const t=await c.post(`/rooms/${room.id}/messages`,{body:opt.text,clientMsgId:randomUUID(),members:members.slice(0,6).map(m=>m.id),mode:typeof opt.mode==='string'?opt.mode:members.length===1?'single':'group'});
  const until=Date.now()+Number(opt.wait||90)*1000;let status='running';
  while(Date.now()<until){const turns=await c.get(`/rooms/${room.id}/turns`);status=turns.find(x=>x.id===t.turnId)?.status||status;if(status!=='running')break;await sleep(700)}
  const msgs=(await c.get(`/rooms/${room.id}/messages`)).filter(m=>m.turn_id===t.turnId&&m.author_type!=='user');
  const names=Object.fromEntries(all.map(m=>[m.id,m.name]));
  const replies=msgs.map(m=>({member:names[m.character_id]||m.character_id,status:m.status,simulated:m.config?.provider==='mock',text:m.body}));
  if(status==='running')return {ok:false,error:'TURN_STILL_RUNNING',hint:'回合還沒結束；稍後在 App 裡看，或加大 --wait。',turnId:t.turnId,status,replies};
  const failed=replies.filter(r=>r.status!=='complete').length;
  return {ok:failed===0,turnId:t.turnId,status,replies,...(failed?{error:'SOME_REPLIES_FAILED',hint:'部分成員沒有成功回覆；text 是錯誤說明，對照 docs/TROUBLESHOOTING.md。'}:{})};
 }
 if(cmd==='phone-code'){const r=await c.post('/devices/code',{}),{phoneUrls}=await c.get('/devices/phone-info');return {ok:true,code:r.code,expiresInSeconds:r.expiresIn,phoneUrl:phoneUrls[0]||null,pairUrl:phoneUrls[0]?`${phoneUrls[0]}/#pair=${r.code}`:null,note:phoneUrls.length?'請使用者在主機 App「裝置管理」掃 QR code（最簡單），或在手機打開 pairUrl。只給使用者本人，不要貼到聊天或交給其他人。':'還沒有手機網址：先 Agent.cmd phone-setup（要使用者同意）。'}}
 fail('UNKNOWN_COMMAND','Agent.cmd help');
}

// Output is ASCII-only JSON by default (non-ASCII as \uXXXX), so it survives any Windows console code page
// or PowerShell decoding; every JSON parser turns it back into the original text. --utf8 prints raw UTF-8.
export const asciiJson=v=>JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const argv=process.argv.slice(2),utf8=argv.includes('--utf8'),print=v=>process.stdout.write((utf8?JSON.stringify(v):asciiJson(v))+'\n');
 run(argv.filter(a=>a!=='--utf8')).then(out=>{print(out);process.exitCode=out.ok===false?1:0},e=>{print({ok:false,error:e.code||'AGENT_FAILED',hint:e.hint||String(e.message||'')});process.exitCode=1});
}
