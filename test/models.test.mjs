// AI聊天室 0.1.3: every model connection is added by the owner (no presets), with an optional usage limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {ModelStore,normalizeBaseUrl,MODEL_EXAMPLES} from '../server/providers/models.mjs';
import {ModelLedger,estimateTokens} from '../server/providers/ledger.mjs';
import {ProviderKeyStore} from '../server/providers/keys.mjs';
import {OpenAICompatibleConnector} from '../server/providers/http-connector.mjs';
import {CliConnector,CliRegistry,cleanEnv,cliErrorCode} from '../server/providers/cli-connector.mjs';
import {chatMessages} from '../server/providers/messages.mjs';
import {createProviderServices} from '../server/providers/index.mjs';
import {readModels,describeModel} from '../scripts/provider-setup.mjs';

const tmp=()=>mkdtemp(join(tmpdir(),'chatroom-models-'));
// Reversible stand-in for DPAPI so the suite runs on Linux without secrets (mirrors CredentialVault.load()).
class FakeVault{constructor(){this.files=new Map();this.n=0}async saveNew(payload){const id='00000000-0000-4000-8000-'+String(++this.n).padStart(12,'0');this.files.set(id,JSON.stringify({version:1,provider:'provider-keys',payload}));return id}async load(id){const v=this.files.get(id);if(!v)throw Object.assign(Error('x'),{code:'ENOENT'});return JSON.parse(v).payload}}
const KEY='sk-test-'+'a'.repeat(32);
const enc=s=>new TextEncoder().encode(s);
function sse(events,{status=200,type='text/event-stream'}={}){const body=new ReadableStream({start(c){for(const e of events)c.enqueue(enc(typeof e==='string'?e:'data: '+JSON.stringify(e)+'\n\n'));c.close()}});return new Response(body,{status,headers:{'content-type':type}})}
const delta=t=>({choices:[{delta:{content:t}}]});
const done=(usage={prompt_tokens:100,completion_tokens:10})=>[{choices:[],usage},'data: [DONE]\n\n'];
const ctx=(body='你好')=>({messages:[{id:'1',author_type:'user',body}],memory:[]});
const character={id:'m-a',marker:'🟡',name:'測試黃',persona:'你是測試黃。'};
const API={kind:'api',label:'DeepSeek',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',keyMode:'required',priceIn:0.3,priceOut:1.2,priceCached:0.006,limitMode:'usd',limitUsd:5};
async function setup(t,{clock}={}){const s=openStore(':memory:');t.after(()=>s.db.close());const models=new ModelStore(s),ledger=new ModelLedger(s,models,{clock});const dir=await tmp();const keys=new ProviderKeyStore({directory:dir,vault:new FakeVault()});return {s,models,ledger,keys,dir}}
const drain=async gen=>{let out='';for await(const x of gen)out+=x;return out};

test('models: nothing is preset; add validates URL, id, key mode, prices and limits; edits and archive are logged, never deleted',async t=>{
 const {s,models}=await setup(t);
 assert.equal(models.list().length,0,'a fresh install has no models');
 assert.equal(normalizeBaseUrl('https://api.example.com/v1/chat/completions/'),'https://api.example.com/v1');
 assert.equal(normalizeBaseUrl('http://127.0.0.1:11434/v1'),'http://127.0.0.1:11434/v1','local servers may use http');
 for(const [url,code] of [['http://api.example.com/v1','MODEL_URL_NOT_HTTPS'],['https://u:p@x.com','MODEL_URL_INVALID'],['https://x.com/v1?key=1','MODEL_URL_INVALID'],['ftp://x.com','MODEL_URL_NOT_HTTPS'],['not a url','MODEL_URL_INVALID']])
  assert.throws(()=>models.add({...API,baseUrl:url},'o'),new RegExp(code),url);
 assert.throws(()=>models.add({...API,model:'bad model id'},'o'),/MODEL_ID_INVALID/);
 assert.throws(()=>models.add({...API,label:'<x>'},'o'),/MODEL_LABEL_INVALID/);
 assert.throws(()=>models.add({...API,priceOut:null},'o'),/MODEL_PRICE_INCOMPLETE/);
 assert.throws(()=>models.add({...API,priceIn:null,priceOut:null},'o'),/MODEL_LIMIT_USD_NEEDS_PRICES/);
 assert.throws(()=>models.add({...API,limitUsd:0.1},'o'),/MODEL_LIMIT_INVALID/);
 assert.throws(()=>models.add({...API,limitMode:'calls',limitCalls:0},'o'),/MODEL_LIMIT_INVALID/);
 assert.throws(()=>models.add({kind:'cli',label:'Claude',cli:'claude',model:'sonnet',limitMode:'usd',limitUsd:5},'o'),/MODEL_LIMIT_USD_NEEDS_API/);
 assert.throws(()=>models.add({kind:'cli',label:'X',cli:'bash',model:'x'},'o'),/MODEL_CLI_INVALID/);
 const d=models.add(API,'o');assert.match(d.id,/^deepseek-[0-9a-f]{4}$/);assert.equal(d.base_url,'https://api.deepseek.com');assert.equal(models.billingMode(d),'paid_api');
 assert.throws(()=>models.add(API,'o'),/MODEL_LABEL_TAKEN/);
 const local=models.add({kind:'api',label:'我的 Ollama',baseUrl:'http://localhost:11434/v1',model:'qwen2.5:7b',keyMode:'none'},'o');
 assert.match(local.id,/^model-[0-9a-f]{4}$|^ollama-/);assert.equal(local.limit_mode,'none');assert.equal(models.billingMode(local),'free');assert.equal(models.keyOwner(local),null);
 const shared=models.add({kind:'api',label:'DeepSeek Pro',baseUrl:'https://api.deepseek.com',model:'deepseek-v4-pro',keyMode:'required',keyFrom:d.id,limitMode:'calls',limitCalls:20,limitPeriod:'month'},'o');
 assert.equal(models.keyOwner(shared),d.id,'borrows the other model\'s key');
 assert.throws(()=>models.add({kind:'api',label:'Y',baseUrl:'https://y.com',model:'y',keyFrom:shared.id},'o'),/MODEL_KEY_REF_INVALID/,'no chains');
 assert.throws(()=>models.archive(d.id,'o'),/MODEL_KEY_SHARED/);
 const edited=models.update(shared.id,{limitMode:'calls',limitCalls:50,limitPeriod:'day'},'o');assert.equal(edited.limit_calls,50);assert.equal(edited.model,'deepseek-v4-pro','untouched fields stay');
 assert.throws(()=>models.update(shared.id,{kind:'cli'},'o'),/MODEL_KIND_FIXED/);
 s.run('UPDATE characters SET config=? WHERE id=?',JSON.stringify({provider:local.id,model:local.model,effort:'normal',billingMode:'free'}),'blue');
 assert.throws(()=>models.archive(local.id,'o'),/MODEL_IN_USE/);
 s.run("UPDATE characters SET config=? WHERE id='blue'",JSON.stringify({provider:'mock',model:'mock-calm',effort:'normal',billingMode:'mock'}));
 assert.equal(models.archive(local.id,'o').archived,1);assert.equal(models.restore(local.id,'o').archived,0);
 assert.equal(models.setPaused(local.id,true,'o').paused,1);
 assert.throws(()=>s.run('DELETE FROM models WHERE id=?',local.id),/never deleted/);
 assert.throws(()=>s.run('DELETE FROM model_history'),/append-only/);
 assert.deepEqual(s.all('SELECT action FROM model_history WHERE model_id=? ORDER BY sequence',local.id).map(r=>r.action),['add','archive','restore','pause']);
 assert.ok(MODEL_EXAMPLES.every(e=>!('priceIn' in e)),'examples carry no prices');
});

test('limits: USD budget reserves the worst case and can be topped up; call limits count per day or month; none never refuses',async t=>{
 let now=new Date('2026-11-03T10:00:00Z');const {models,ledger}=await setup(t,{clock:()=>now});
 const d=models.add({...API,limitUsd:0.5},'o');
 const worst=(estimateTokens('x'.repeat(10))*0.3+4096*1.2)/1e6;
 const r=ledger.reserve({id:d.id,inputText:'x'.repeat(10)});assert.ok(Math.abs(r.reservedUsd-worst)<1e-6);
 assert.equal(ledger.summary(d.id).unsettled,1);ledger.settle(r.id,{actualUsd:0.499});assert.ok(Math.abs(ledger.summary(d.id).limit.used-0.499)<1e-9);
 assert.throws(()=>ledger.reserve({id:d.id,inputText:'hi'}),/MODEL_BUDGET_EXCEEDED/);
 assert.throws(()=>ledger.topup(d.id,0.001,'o'),/MODEL_TOPUP_INVALID/);
 const after=ledger.topup(d.id,1,'o');assert.equal(after.cap,1.5);assert.equal(after.topups,1);
 assert.ok(ledger.reserve({id:d.id,inputText:'hi'}).id,'top-up lets this month continue');
 now=new Date('2026-12-01T00:00:00Z');assert.equal(ledger.limit(models.get(d.id)).cap,0.5,'next month is back to the base budget');
 const unknown=ledger.reserve({id:d.id,inputText:'hi'});ledger.settle(unknown.id,{actualUsd:null});assert.equal(ledger.summary(d.id).unsettled,1,'unknown cost stays at worst case');
 const c=models.add({kind:'cli',label:'Claude',cli:'claude',model:'sonnet',limitMode:'calls',limitCalls:2,limitPeriod:'day'},'o');
 ledger.reserve({id:c.id,inputText:''});ledger.reserve({id:c.id,inputText:''});assert.throws(()=>ledger.reserve({id:c.id,inputText:''}),/MODEL_CALL_LIMIT/);
 assert.equal(ledger.topup(c.id,1,'o').remaining,1);ledger.reserve({id:c.id,inputText:''});assert.throws(()=>ledger.reserve({id:c.id,inputText:''}),/MODEL_CALL_LIMIT/);
 assert.throws(()=>ledger.topup(c.id,1.5,'o'),/MODEL_TOPUP_INVALID/,'call top-ups are whole numbers');
 now=new Date('2026-12-02T00:00:00Z');assert.equal(ledger.limit(models.get(c.id)).remaining,2,'a new day starts fresh');
 const m=models.add({kind:'cli',label:'Grok',cli:'grok',model:'default',limitMode:'calls',limitCalls:1,limitPeriod:'month'},'o');ledger.reserve({id:m.id,inputText:''});
 now=new Date('2026-12-30T00:00:00Z');assert.throws(()=>ledger.reserve({id:m.id,inputText:''}),/MODEL_CALL_LIMIT/,'monthly count spans days');
 const free=models.add({kind:'api',label:'Ollama',baseUrl:'http://127.0.0.1:11434/v1',model:'llama3',keyMode:'none'},'o');for(let i=0;i<20;i++)ledger.reserve({id:free.id,inputText:'x'});
 assert.throws(()=>ledger.topup(free.id,5,'o'),/MODEL_TOPUP_NO_LIMIT/);
});

test('keys: one per model id, new encrypted record per save, index holds only a hint, clear keeps the encrypted file',async t=>{
 const vault=new FakeVault(),dir=await tmp(),keys=new ProviderKeyStore({directory:dir,vault});
 await assert.rejects(keys.load('deepseek-ab12'),/PROVIDER_KEY_MISSING/);
 for(const bad of ['short','has space in it 1234567890','x'.repeat(300)])await assert.rejects(keys.save('deepseek-ab12',bad),/PROVIDER_KEY_INVALID/);
 await assert.rejects(keys.save('../escape',KEY),/PROVIDER_KEY_PROVIDER_INVALID/);
 assert.equal((await keys.save('deepseek-ab12','  '+KEY+'\n')).hint,'…'+KEY.slice(-4));assert.equal(await keys.load('deepseek-ab12'),KEY);
 assert.ok(!(await readFile(join(dir,'index.json'),'utf8')).includes(KEY.slice(0,12)),'index never contains the key');
 await keys.save('deepseek-ab12','sk-second-'+'b'.repeat(30));assert.equal(vault.files.size,2,'old record kept');
 assert.deepEqual(Object.keys(await keys.status(['deepseek-ab12','other-cd34'])),['deepseek-ab12','other-cd34']);
 assert.equal((await keys.clear('deepseek-ab12')).cleared,true);await assert.rejects(keys.load('deepseek-ab12'),/PROVIDER_KEY_MISSING/);assert.equal(vault.files.size,2,'nothing deleted');
});

test('HTTP connector: owner prices or a reported charge settle the cost; local models get no key header; paused/archived refuse before any request',async t=>{
 const {models,ledger,keys}=await setup(t);const d=models.add(API,'o');await keys.save(d.id,KEY);const calls=[];
 const fetchImpl=async(url,init)=>{calls.push({url:String(url),init});return sse([delta('你'),delta('好'),...done()])};
 const c=new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl});
 assert.deepEqual(c.validate({provider:d.id,model:'anything',billingMode:'x'}),{provider:d.id,model:'deepseek-flash',effort:'normal',billingMode:'paid_api'},'the row decides');
 let usage;assert.equal(await drain(c.send(ctx(),{character,config:c.validate(),onUsage:u=>usage=u})),'你好');
 assert.equal(calls[0].url,'https://api.deepseek.com/chat/completions');assert.equal(calls[0].init.redirect,'error');assert.equal(calls[0].init.headers.Authorization,'Bearer '+KEY);
 const body=JSON.parse(calls[0].init.body);assert.equal(body.model,'deepseek-flash');assert.equal(body.stream,true);assert.equal(body.max_tokens,4096);assert.ok(!('tools' in body));
 assert.ok(Math.abs(usage.cost_usd-(100*0.3+10*1.2)/1e6)<1e-9);assert.ok(models.firstSendDone(d.id));
 // Borrowed key, provider-reported charge (OpenRouter's usage.cost).
 const or=models.add({kind:'api',label:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1',model:'qwen/qwen-plus',keyMode:'required',keyFrom:d.id},'o');
 const orCalls=[];const o=new OpenAICompatibleConnector(or.id,{models,keys,ledger,fetchImpl:async(u,init)=>{orCalls.push(init);return sse([delta('hi'),...done({prompt_tokens:5,completion_tokens:1,cost:0.0042})])}});
 assert.equal(await drain(o.send(ctx(),{character,config:o.validate()})),'hi');assert.equal(orCalls[0].headers.Authorization,'Bearer '+KEY);assert.equal(orCalls[0].headers['X-Title'],'AI Chatroom');
 assert.equal(ledger.summary(or.id).spentUsd,null,'no prices: spend shown as unknown, not tracked');
 // Local model: no key, no Authorization header, cost 0 and settled.
 const local=models.add({kind:'api',label:'Ollama',baseUrl:'http://127.0.0.1:11434/v1',model:'llama3',keyMode:'none'},'o');const lc=[];
 const l=new OpenAICompatibleConnector(local.id,{models,keys,ledger,fetchImpl:async(u,init)=>{lc.push({u:String(u),init});return sse([delta('ok'),...done()])}});
 assert.equal(await drain(l.send(ctx(),{character,config:l.validate()})),'ok');assert.equal(lc[0].u,'http://127.0.0.1:11434/v1/chat/completions');assert.ok(!('Authorization' in lc[0].init.headers));assert.equal(ledger.summary(local.id).unsettled,0);
 models.setPaused(local.id,true,'o');await assert.rejects(drain(l.send(ctx(),{character,config:l.validate()})),/MODEL_PAUSED/);
 models.setPaused(local.id,false,'o');models.archive(local.id,'o');await assert.rejects(drain(l.send(ctx(),{character,config:l.validate()})),/MODEL_ARCHIVED/);assert.equal(lc.length,1);
 // Missing key: refused before any request.
 const nokey=models.add({...API,label:'Gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',model:'gemini-3.8-flash'},'o');let hit=0;
 await assert.rejects(drain(new OpenAICompatibleConnector(nokey.id,{models,keys,ledger,fetchImpl:async()=>{hit++}}).send(ctx(),{character,config:{}})),/PROVIDER_KEY_MISSING/);assert.equal(hit,0);
});

test('HTTP connector: HTTP errors map to fixed codes and cost nothing; mid-stream breaks keep the worst case; cancel aborts the download',async t=>{
 const {models,ledger,keys}=await setup(t);const d=models.add(API,'o');await keys.save(d.id,KEY);
 const run=c=>drain(c.send(ctx(),{character,config:{}}));
 for(const [status,code] of [[401,'PROVIDER_AUTH_FAILED'],[402,'PROVIDER_PAYMENT_REQUIRED'],[429,'PROVIDER_RATE_LIMITED'],[400,'PROVIDER_INVALID_REQUEST'],[404,'PROVIDER_INVALID_REQUEST'],[503,'PROVIDER_SERVER_ERROR']])
  await assert.rejects(run(new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:async()=>new Response('{"error":"x"}',{status})})),new RegExp(code));
 assert.equal(ledger.summary(d.id).spentUsd,0,'refused requests are settled at zero');
 await assert.rejects(run(new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:async()=>{throw new TypeError('fetch failed')}})),/PROVIDER_NETWORK_ERROR/);
 await assert.rejects(run(new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:async()=>sse([delta('半')])})),/PROVIDER_STREAM_INTERRUPTED/);
 const g=ledger.summary(d.id);assert.equal(g.unsettled,1);assert.ok(g.spentUsd>0.004,'kept at worst case');
 await assert.rejects(run(new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:async()=>sse([delta('x')],{type:'application/json'})})),/PROVIDER_STREAM_INVALID/);
 let seen;const hang=new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:(u,init)=>{seen=init.signal;return new Promise((_,rej)=>init.signal.addEventListener('abort',()=>rej(init.signal.reason)))}});
 const outer=new AbortController();const p=drain(hang.send(ctx(),{character,config:{},signal:outer.signal}));setTimeout(()=>outer.abort(),20);await assert.rejects(p,/CANCELLED/);assert.ok(seen.aborted);
 const colon=new OpenAICompatibleConnector(d.id,{models,keys,ledger,fetchImpl:async()=>sse([delta(':'),delta(' 聽得到'),delta('：好'),...done()])});assert.equal(await run(colon),'聽得到：好','a stray leading colon is dropped from the first chunk only');
});

function fakeChild(lines,{code=0,delay=5}={}){
 const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.killed=false;
 child.kill=()=>{child.killed=true;setImmediate(()=>child.emit('close',null));return true};
 let input='';child.stdin.on('data',d=>input+=d);child.input=()=>input;
 setTimeout(()=>{for(const l of lines)child.stdout.write(typeof l==='string'?l:JSON.stringify(l)+'\n');setTimeout(()=>{if(!child.killed)child.emit('close',code)},delay)},delay);
 return child;
}
test('CLI connector: claude runs tool-less in a sandbox with the API-key env stripped; grok gets the persona in the prompt; failures are fixed codes',async t=>{
 const {models,ledger}=await setup(t);const dir=await tmp(),exe=join(dir,'claude.exe'),grokExe=join(dir,'grok.exe');await writeFile(exe,'x');await writeFile(grokExe,'x');
 const registry=new CliRegistry({directory:dir});await registry.set('claude',exe);await registry.set('grok',grokExe);
 const cm=models.add({kind:'cli',label:'Claude',cli:'claude',model:'sonnet',limitMode:'calls',limitCalls:120,limitPeriod:'day'},'o');
 let spawned;const spawnImpl=(file,args,opts)=>{spawned={file,args,opts};spawned.child=fakeChild([{type:'stream_event',event:{delta:{type:'text_delta',text:'早'}}},{type:'stream_event',event:{delta:{type:'text_delta',text:'安'}}},{type:'result',is_error:false,result:'早安'}]);return spawned.child};
 const c=new CliConnector(cm.id,{models,ledger,registry,sandbox:dir,spawnImpl,platform:'win32'});
 process.env.ANTHROPIC_API_KEY='should-not-pass';t.after(()=>{delete process.env.ANTHROPIC_API_KEY});
 assert.equal(await drain(c.send(ctx('早'),{character,config:c.validate()})),'早安');assert.equal(spawned.file,exe);assert.equal(spawned.opts.shell,false);assert.equal(spawned.opts.cwd,join(dir,'claude'));
 const a=spawned.args;assert.equal(a[a.indexOf('--tools')+1],'');assert.equal(a[a.indexOf('--model')+1],'sonnet');assert.ok(a.includes('--safe-mode')&&a.includes('--no-session-persistence')&&a.includes('--strict-mcp-config'));
 assert.ok(!('ANTHROPIC_API_KEY' in spawned.opts.env),'never falls back to API billing');assert.match(spawned.child.input(),/早/);
 assert.deepEqual((await readdir(join(dir,'claude'))).filter(f=>f.startsWith('system-')),[],'temporary system prompt removed');
 assert.equal(ledger.summary(cm.id).limit.used,1);
 await assert.rejects(drain(new CliConnector(cm.id,{models,ledger,registry,sandbox:dir,spawnImpl:()=>fakeChild([{type:'result',is_error:true,result:'Not logged in'}],{code:1}),platform:'win32'}).send(ctx(),{character,config:{}})),/PROVIDER_CLI_NOT_LOGGED_IN/);
 await assert.rejects(drain(new CliConnector(cm.id,{models,ledger,registry,sandbox:dir,spawnImpl:()=>fakeChild([],{delay:5000}),platform:'win32',totalMs:50}).send(ctx(),{character,config:{}})),/PROVIDER_TIMEOUT/);
 await assert.rejects(drain(new CliConnector(cm.id,{models,ledger,registry,sandbox:dir,spawnImpl,platform:'linux'}).send(ctx(),{character,config:{}})),/PROVIDER_WINDOWS_ONLY/);
 const gm=models.add({kind:'cli',label:'Grok',cli:'grok',model:'default'},'o');let gs;
 const g=new CliConnector(gm.id,{models,ledger,registry,sandbox:dir,platform:'win32',spawnImpl:(f,args,opts)=>{gs={args,opts};return fakeChild(['哈囉，我是 Grok'])}});
 assert.equal(await drain(g.send(ctx('嗨'),{character:{id:'g',marker:'⚫',name:'Grok',persona:'你是 Grok。'},config:{}})),'哈囉，我是 Grok');
 assert.ok(!gs.args.includes('--always-approve'));assert.equal(gs.args.at(-2),'-p');assert.match(gs.args.at(-1),/你是 Grok。[\s\S]*嗨/);assert.equal(gs.args[gs.args.indexOf('--cwd')+1],join(dir,'grok'));
 assert.deepEqual(cleanEnv({XAI_API_KEY:'k',xai_api_key:'k',PATH:'p'}),{PATH:'p'});
 await assert.rejects(registry.set('claude','C:/x/claude.cmd'),/PROVIDER_CLI_PATH_INVALID/);
 assert.equal(cliErrorCode('Not logged in · Please run /login',true),'PROVIDER_CLI_NOT_LOGGED_IN');assert.equal(cliErrorCode("error: unknown option '--safe-mode'",false),'PROVIDER_CLI_FLAG_UNSUPPORTED');
 assert.equal(cliErrorCode('Claude usage limit reached',true),'PROVIDER_CLI_LIMIT');assert.equal(cliErrorCode('something else',true),'PROVIDER_CLI_REPORTED_ERROR');assert.equal(cliErrorCode('',false),'PROVIDER_CLI_FAILED');
});

test('chat messages: own replies are assistant turns, other members are labelled, roles alternate, memory goes to system',()=>{
 const m=chatMessages({messages:[{author_type:'user',body:'大家好'},{author_type:'assistant',character_id:'blue',body:'我是測試藍'},{author_type:'assistant',character_id:'m-a',body:'我是測試黃'},{author_type:'user',body:'再說一次'}],memberNames:{blue:{marker:'🔵',name:'測試藍'}},memory:[{title:'喜好',detail:'喜歡貓'}]},character);
 assert.equal(m[0].role,'system');assert.match(m[0].content,/你是測試黃/);assert.match(m[0].content,/喜好：喜歡貓/);
 assert.deepEqual(m.slice(1).map(x=>x.role),['user','assistant','user']);assert.equal(m[1].content,'大家好\n\n【測試藍】我是測試藍');
});

test('provider key round-trips through the real CredentialVault',async()=>{
 const {CredentialVault}=await import('../server/security/windows-vault.mjs');const dir=await tmp();
 const driver={purpose:'provider-keys',kind:'windows-dpapi-current-user',protect:async b=>Buffer.from(b),unprotect:async b=>Buffer.from(b)};
 const keys=new ProviderKeyStore({directory:dir,vault:new CredentialVault({directory:dir,provider:'provider-keys',driver})});
 await keys.save('deepseek-ab12','sk-test-0123456789abcdef');assert.equal(await keys.load('deepseek-ab12'),'sk-test-0123456789abcdef');await assert.rejects(keys.load('qwen'),{code:'PROVIDER_KEY_MISSING'});
});

test('legacy: a connection that was enabled in 0.1.0–0.1.2 becomes a model with the same id; nothing else is created',async t=>{
 const s=openStore(':memory:');t.after(()=>s.db.close());
 s.db.exec('CREATE TABLE provider_grants(sequence INTEGER PRIMARY KEY AUTOINCREMENT,provider TEXT NOT NULL,action TEXT NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL)');
 const g=(p,a,b)=>s.run('INSERT INTO provider_grants(provider,action,body,actor,at) VALUES(?,?,?,?,?)',p,a,JSON.stringify(b),'o','2026-10-30T00:00:00Z');
 g('deepseek','enable',{model:'deepseek-v4-pro',capUsd:12.5,allowPairedDevices:true});g('qwen','enable',{model:'qwen/qwen-plus'});g('qwen','disable',{});g('anthropic','enable',{model:'opus'});
 const models=new ModelStore(s);
 assert.deepEqual(models.list().map(m=>m.id).sort(),['anthropic','deepseek']);
 const d=models.get('deepseek');assert.equal(d.model,'deepseek-v4-pro');assert.equal(d.limit_usd,12.5);assert.equal(d.price_in,1.32);assert.equal(d.allow_phones,1);
 assert.equal(models.get('anthropic').cli,'claude');assert.equal(models.get('anthropic').limit_calls,120);
 new ModelStore(s);assert.equal(models.list().length,2,'runs once');
});

async function appFixture(t,fetchImpl){
 const root=await tmp(),vault=new FakeVault(),keys=new ProviderKeyStore({directory:join(root,'provider-keys'),vault});
 const f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost','https://phone.example'],delayMs:1,providerFactory:({store,dataDir})=>createProviderServices({store,dataDir,keys,fetchImpl})});t.after(()=>f.app.close());
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const post=(url,payload,h=headers)=>f.app.inject({method:'POST',url,headers:h,payload});
 const get=(url,h=headers)=>f.app.inject({url,headers:h}).then(r=>r.json());
 return {f,root,keys,post,get,headers};
}
test('app: the owner adds a model on the host, assigns it, a member replies through it; limits, phones and proxies are enforced',async t=>{
 const calls=[];const {f,keys,post,get,headers,root}=await appFixture(t,async(url,init)=>{calls.push(String(url));return sse([delta('我是'),delta('測試黃'),...done({prompt_tokens:50,completion_tokens:5})])});
 assert.deepEqual((await get('/api/models')).models,[],'no presets');
 const proxied={...headers,'x-forwarded-for':'100.64.0.2'};
 assert.equal((await post('/api/models',API,proxied)).json().message,'MODEL_LOCAL_OWNER_REQUIRED：請在 Windows 本機視窗操作');
 const added=await post('/api/models',{...API,limitMode:'calls',limitCalls:1,limitPeriod:'day',priceIn:undefined,priceOut:undefined,priceCached:undefined});assert.equal(added.statusCode,200,added.body);
 const m=added.json();assert.equal(m.ready,false);assert.equal(m.key.present,false);assert.equal(m.limit.mode,'calls');assert.deepEqual(m.users,[]);
 assert.ok((await get('/api/providers')).some(p=>p.id===m.id&&p.connected),'members can pick it');
 await keys.save(m.id,KEY);assert.equal((await get('/api/models')).models[0].ready,true);
 assert.equal((await post('/api/characters/blue/config',{provider:m.id},proxied)).statusCode,403,'switching to a real model is host-only');
 const cfg=await post('/api/characters/blue/config',{provider:m.id});assert.equal(cfg.statusCode,200,cfg.body);assert.deepEqual(cfg.json(),{provider:m.id,model:'deepseek-flash',effort:'normal',billingMode:'paid_api'});
 assert.deepEqual((await get('/api/models')).models[0].users.map(u=>u.id),['blue']);
 const room=(await post('/api/rooms',{title:'真實'})).json();
 const turn=(await post(`/api/rooms/${room.id}/messages`,{body:'你是誰',clientMsgId:'c1',members:['blue']})).json();
 for(let i=0;i<100&&(await get(`/api/rooms/${room.id}/turns`)).find(x=>x.id===turn.turnId).status==='running';i++)await new Promise(r=>setTimeout(r,20));
 const reply=(await get(`/api/rooms/${room.id}/messages`)).find(x=>x.turn_id===turn.turnId&&x.author_type!=='user');assert.equal(reply.body,'我是測試黃');assert.equal(calls.length,1);
 const second=(await post(`/api/rooms/${room.id}/messages`,{body:'再一次',clientMsgId:'c2',members:['blue']})).json();
 for(let i=0;i<100&&(await get(`/api/rooms/${room.id}/turns`)).find(x=>x.id===second.turnId).status==='running';i++)await new Promise(r=>setTimeout(r,20));
 const refused=(await get(`/api/rooms/${room.id}/messages`)).find(x=>x.turn_id===second.turnId&&x.author_type!=='user');assert.match(refused.body+refused.status,/MODEL_CALL_LIMIT|error/);assert.equal(calls.length,1,'over the limit: nothing sent');
 assert.equal((await post(`/api/models/${m.id}/topup`,{amount:1})).json().usage.limit.remaining,1);
 // Phones: refused until the owner allows them on this model.
 const code=(await post('/api/devices/code',{})).json().code,phone=await f.app.inject({method:'POST',url:'/api/pair',headers:{origin:'https://phone.example',host:'phone.example'},payload:{code,label:'Phone'}});
 const ph={cookie:phone.headers['set-cookie'].split(';')[0],origin:'https://phone.example',host:'phone.example','x-chatroom-action':'1'};
 assert.match((await post(`/api/rooms/${room.id}/messages`,{body:'手機',clientMsgId:'p1',members:['blue']},ph)).json().message,/PROVIDER_LOCAL_OWNER_ONLY/);
 assert.equal((await post(`/api/models/${m.id}`,{allowPhones:true})).json().allowPhones,true);
 assert.equal((await post(`/api/rooms/${room.id}/messages`,{body:'手機',clientMsgId:'p2',members:['blue']},ph)).statusCode,200,'allowed after a successful host send');
 assert.equal((await post(`/api/models/${m.id}/archive`,{confirmation:'nope'})).json().message,'MODEL_CONFIRMATION_REQUIRED');
 assert.equal((await post(`/api/models/${m.id}/archive`,{confirmation:'ARCHIVE_MODEL'})).json().message,'MODEL_IN_USE');
 assert.equal((await get('/api/health')).realModels,1);
 // Setup-Providers.cmd reads exactly what the App has (read-only).
 const listed=readModels(join(root,'chatroom.sqlite'));assert.deepEqual(listed.map(x=>x.id),[m.id]);assert.deepEqual(listed[0].users,['測試藍']);
 assert.match(describeModel(listed[0],{[m.id]:{present:true,hint:'…aaaa'}},{}),/DeepSeek · https:\/\/api\.deepseek\.com · deepseek-flash · key 已設定 …aaaa · 成員：測試藍/);
 assert.equal(readModels(join(root,'missing.sqlite')),null);
});
