// AI聊天室 0.1.2: a local AI agent can operate the app through Agent.cmd (scripts/agent.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createApp} from '../server/app.mjs';
import {run,parseArgs,dataDir} from '../scripts/agent.mjs';
import {createProviderServices} from '../server/providers/index.mjs';
import {ProviderKeyStore} from '../server/providers/keys.mjs';

const TOKEN='a'.repeat(64);
const freePort=()=>new Promise((res,rej)=>{const s=createServer();s.once('error',rej);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>res(port))})});

async function injected(t,{agentToken=TOKEN,providers=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'chatroom-agent-'));
 const providerFactory=providers?({store,dataDir})=>createProviderServices({store,dataDir,keys:new ProviderKeyStore({directory:join(dir,'keys'),vault:{saveNew:async()=>{throw Error('no')},load:async()=>{throw Error('no')}}}),fetchImpl:async()=>{throw Error('offline')}}):undefined;
 const f=await createApp({dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1,agentToken,providerFactory});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250})});
 const agent=(method,url,payload,extra={})=>f.app.inject({method,url,payload,headers:{'x-agent-token':TOKEN,origin:'http://localhost','x-chatroom-action':'1',...extra}});
 return {f,agent};
}

test('agent token: exact token from this machine only, owner role, revocable, re-allowed only by a human owner',async t=>{
 const {f,agent}=await injected(t);
 const me=await agent('GET','/api/me');assert.equal(me.statusCode,200,me.body);assert.deepEqual(me.json(),{id:'local-agent',label:'本機 AI 代理（Agent.cmd）',role:'owner'});
 assert.equal((await agent('GET','/api/me',undefined,{'x-agent-token':'b'.repeat(64)})).json().message,'AGENT_TOKEN_INVALID');
 assert.equal((await agent('GET','/api/me',undefined,{'x-agent-token':'short'})).statusCode,401);
 assert.equal((await agent('GET','/api/me',undefined,{'x-forwarded-for':'100.64.0.9'})).json().message,'AGENT_TOKEN_INVALID','proxied requests never count as the local agent');
 assert.equal((await agent('GET','/api/me',undefined,{'tailscale-user-login':'x@y'})).statusCode,401);
 assert.equal((await f.app.inject({method:'POST',url:'/api/rooms',payload:{title:'x'},headers:{'x-agent-token':TOKEN,origin:'http://localhost'}})).statusCode,403,'writes still need the action header');
 assert.equal((await agent('POST','/api/rooms',{title:'代理開的房間'})).statusCode,200);
 assert.equal((await agent('POST','/api/characters',{name:'代理成員'})).statusCode,200);
 assert.ok(f.store.all('SELECT * FROM audit_log').some(a=>a.actor==='local-agent'&&a.action==='member_create'),'agent actions are audited under its own device id');
 // The owner (a paired human browser) sees and can revoke it like any device.
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 assert.ok((await f.app.inject({url:'/api/devices',headers})).json().some(d=>d.id==='local-agent'));
 assert.equal((await f.app.inject({method:'POST',url:'/api/devices/local-agent/revoke',headers,payload:{}})).statusCode,200);
 assert.equal((await agent('GET','/api/me')).json().message,'AGENT_ACCESS_REVOKED');
 assert.equal((await f.app.inject({method:'POST',url:'/api/devices/local-agent/allow',headers,payload:{}})).statusCode,200);
 assert.equal((await agent('GET','/api/me')).statusCode,200);
 assert.equal((await agent('POST','/api/devices/local-agent/allow',{})).json().message,'AGENT_CANNOT_REALLOW_ITSELF');
});

test('agent access can be switched off: no token means the header is always refused',async t=>{
 const {agent}=await injected(t,{agentToken:null});
 assert.equal((await agent('GET','/api/me')).json().message,'AGENT_TOKEN_INVALID');
});

test('owner-code: a local owner gets a one-time 48-hex host code that pairs a new owner window; never over a proxy',async t=>{
 const {f,agent}=await injected(t);
 const r=await agent('POST','/api/devices/owner-code',{});assert.equal(r.statusCode,200,r.body);const {code,expiresIn}=r.json();
 assert.match(code,/^[a-f0-9]{48}$/);assert.equal(expiresIn,600);
 const pair=await f.app.inject({method:'POST',url:'/api/pair',payload:{code,label:'這台電腦（主機）'}});assert.equal(pair.statusCode,200,pair.body);
 assert.equal((await f.app.inject({method:'POST',url:'/api/pair',payload:{code,label:'again'}})).statusCode,401,'one use only');
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const proxied={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1','x-forwarded-for':'100.64.0.2'};
 assert.equal((await f.app.inject({method:'POST',url:'/api/devices/owner-code',headers:proxied,payload:{}})).statusCode,403);
});

test('models through the agent token: add on the host with an owner-chosen limit, top up; proxied requests refused',async t=>{
 const {agent}=await injected(t);
 const r=await agent('POST','/api/models',{kind:'api',label:'DeepSeek',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',keyMode:'required',priceIn:0.3,priceOut:1.2,limitMode:'usd',limitUsd:12.5});
 assert.equal(r.statusCode,200,r.body);const m=r.json();assert.equal(m.usage.limit.cap,12.5);assert.equal(m.ready,false,'no key yet');
 assert.equal((await agent('POST',`/api/models/${m.id}/topup`,{amount:2.5})).json().usage.limit.cap,15);
 assert.equal((await agent('POST','/api/models',{kind:'api',label:'X',baseUrl:'https://x.example/v1',model:'x'},{'x-forwarded-for':'1.2.3.4'})).statusCode,401);
});

test('CLI argument parsing and data folder',()=>{
 assert.deepEqual(parseArgs(['members','add','--name','小花','--yes','--marker','🌸']),{pos:['members','add'],opt:{name:'小花',yes:true,marker:'🌸'}});
 assert.equal(dataDir({CHATROOM_DATA:'/x'}),'/x');
 assert.equal(dataDir({LOCALAPPDATA:'C:/U/AppData/Local'}),join('C:/U/AppData/Local','AIChatroom','data'));
});

test('CLI without a host: doctor reports, other commands explain how to start',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-agent-nohost-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
 const env={CHATROOM_DATA:dir,CHATROOM_PORT:String(await freePort())};
 const help=await run([],{env});assert.equal(help.ok,true);assert.ok(Object.keys(help.commands).some(k=>k.startsWith('models add')));assert.ok(!Object.keys(help.commands).some(k=>k.startsWith('connections')));
 const doc=await run(['doctor'],{env});assert.equal(doc.ok,false);assert.equal(doc.checks.find(c=>c.check==='host').ok,false);assert.equal(doc.checks.find(c=>c.check==='node').ok,true);
 await assert.rejects(run(['status'],{env}),e=>e.code==='HOST_NOT_STARTED');
 await writeFile(join(dir,'agent-token.txt'),JSON.stringify({disabled:true}));
 await assert.rejects(run(['members','list'],{env}),e=>e.code==='AGENT_ACCESS_DISABLED');
 await writeFile(join(dir,'agent-token.txt'),JSON.stringify({token:TOKEN,port:Number(env.CHATROOM_PORT),pid:1,launchedBy:'agent'}));
 await assert.rejects(run(['members','list'],{env}),e=>e.code==='HOST_UNREACHABLE');
 assert.deepEqual(await run(['stop'],{env}),{ok:true,alreadyStopped:true});
});

test('CLI drives a running host end to end: name, members, persona, rooms, a mock conversation, models, phone code',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-agent-live-'));const port=await freePort(),base=`http://127.0.0.1:${port}`;
 const f=await createApp({dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:[base],delayMs:1,agentToken:TOKEN});
 await f.app.listen({host:'127.0.0.1',port});t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250})});
 await writeFile(join(dir,'agent-token.txt'),JSON.stringify({token:TOKEN,port,pid:process.pid,launchedBy:'user'}));
 const env={CHATROOM_DATA:dir};const cli=argv=>run(argv,{env});
 const st=await cli(['status']);assert.equal(st.ok,true);assert.equal(st.url,base);assert.equal(st.appName,'AI聊天室');
 assert.equal((await cli(['app-name','我的','聊天室'])).name,'我的 聊天室');assert.equal((await cli(['app-name'])).name,'我的 聊天室');
 assert.equal((await cli(['app-name','--reset'])).name,'AI聊天室');
 const added=(await cli(['members','add','--name','小花','--marker','🌸','--persona','你是小花，說話溫柔。'])).member;
 assert.equal(added.name,'小花');assert.equal(added.uses,'mock');assert.equal(added.personaVersion,1);
 await assert.rejects(cli(['members','add','--name','小花']),e=>e.code==='MEMBER_NAME_TAKEN');
 const personaFile=join(dir,'persona.md');await writeFile(personaFile,'你是小花。\n喜歡園藝。');
 const p=(await cli(['members','persona','小花','--persona-file',personaFile])).member;assert.equal(p.personaVersion,2);
 assert.equal(f.store.one('SELECT persona FROM characters WHERE id=?',added.id).persona,'你是小花。\n喜歡園藝。');
 assert.equal((await cli(['members','update','小花','--name','小雪'])).member.name,'小雪');
 await assert.rejects(cli(['members','archive','小雪']),e=>e.code==='CONFIRMATION_REQUIRED');
 assert.equal((await cli(['members','archive','小雪','--yes'])).member.archived,true);
 assert.equal((await cli(['members','restore','小雪'])).member.archived,false);
 await assert.rejects(cli(['members','persona','不存在的人','--persona','x']),e=>e.code==='MEMBER_NOT_FOUND');
 const room=(await cli(['rooms','create','代理','測試'])).room;assert.equal(room.title,'代理 測試');
 assert.ok((await cli(['rooms','list'])).rooms.some(r=>r.id===room.id));
 const sent=await cli(['send','代理 測試','--text','大家好','--members','小雪','--wait','20']);
 assert.equal(sent.ok,true,JSON.stringify(sent));assert.equal(sent.status,'complete');assert.equal(sent.replies.length,1);assert.equal(sent.replies[0].member,'小雪');assert.equal(sent.replies[0].simulated,true);
 assert.equal((await cli(['models','examples'])).examples.length,7);
 const local=(await cli(['models','add','--label','本機','--url','http://127.0.0.1:11434/v1','--model','llama3','--no-key'])).model;
 assert.equal(local.key,'not-needed');assert.equal(local.ready,true);assert.equal(local.limit.mode,'none');
 const paid=(await cli(['models','add','--label','DeepSeek','--url','https://api.deepseek.com','--model','deepseek-flash','--limit','calls','--calls','50','--per','day'])).model;
 assert.equal(paid.key,'missing');assert.match(paid.todo,/Setup-Providers\.cmd 選 1/);assert.equal(paid.limit.cap,50);
 await assert.rejects(cli(['models','add','--label','貴','--url','https://api.x.com/v1','--model','x','--limit','usd','--usd','5']),e=>e.code==='MODEL_LIMIT_USD_NEEDS_PRICES');
 const borrowed=(await cli(['models','add','--label','DeepSeek Pro','--url','https://api.deepseek.com','--model','deepseek-v4-pro','--key-from','DeepSeek'])).model;assert.equal(borrowed.key,'borrowed-missing');
 assert.equal((await cli(['models','update','DeepSeek','--calls','80'])).model.limit.cap,80);
 assert.equal((await cli(['models','topup','DeepSeek','--amount','5'])).model.limit.cap,85);
 assert.equal((await cli(['models','assign','小雪','本機'])).member.uses,local.id);
 assert.deepEqual((await cli(['models','list'])).models.find(x=>x.id===local.id).users,['小雪']);
 await assert.rejects(cli(['models','archive','本機']),e=>e.code==='CONFIRMATION_REQUIRED');
 await assert.rejects(cli(['models','archive','本機','--yes']),e=>e.code==='MODEL_IN_USE');
 assert.equal((await cli(['models','assign','小雪','mock'])).member.uses,'mock');
 assert.equal((await cli(['models','archive','本機','--yes'])).model.archived,true);
 assert.equal((await cli(['models','pause','DeepSeek'])).model.paused,true);
 assert.ok((await cli(['status'])).models.some(x=>x.label==='DeepSeek'&&x.paused));
 const code=await cli(['phone-code']);assert.match(code.code,/^[a-f0-9]{24}$/);assert.equal(code.expiresInSeconds,600);
 const opened=await run(['open'],{env,platform:'linux'});assert.equal(opened.window,'skipped');
 await assert.rejects(cli(['stop']),e=>e.code==='HOST_STARTED_BY_USER','never stops a host the user started');
 const doc=await cli(['doctor']);assert.equal(doc.checks.find(c=>c.check==='agentAccess').ok,true);
 await assert.rejects(cli(['frobnicate']),e=>e.code==='UNKNOWN_COMMAND');
 assert.ok(f.store.all("SELECT * FROM audit_log WHERE actor='local-agent'").length>5);
});

test('CLI start launches a hidden host, status works, stop ends only that host',{timeout:90000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-agent-start-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
 const env={...process.env,CHATROOM_DATA:dir,CHATROOM_PORT:String(await freePort())};delete env.NODE_TEST_CONTEXT;
 const started=await run(['start','--wait','45'],{env});assert.equal(started.ok,true,JSON.stringify(started));assert.equal(started.started,true);
 t.after(async()=>{try{await run(['stop'],{env})}catch{}});
 const token=JSON.parse(await readFile(join(dir,'agent-token.txt'),'utf8'));assert.equal(token.launchedBy,'agent');assert.match(token.token,/^[a-f0-9]{64}$/);
 assert.equal((await run(['start'],{env})).alreadyRunning,true);
 const st=await run(['status'],{env});assert.equal(st.ok,true);assert.deepEqual(st.members,[],'a real install starts with no members');
 assert.ok(existsSync(join(dir,'pairing-code.txt')));
 assert.equal((await run(['stop'],{env})).stopped,true);
 assert.deepEqual(await run(['stop'],{env}),{ok:true,alreadyStopped:true});
 assert.ok(existsSync(join(dir,'chatroom.sqlite')),'stopping never removes data');
});

test('CLI process: one ASCII-only JSON line on stdout, exit code 1 on failure',async t=>{
 const {execFileSync,spawnSync}=await import('node:child_process');
 const dir=await mkdtemp(join(tmpdir(),'chatroom-agent-proc-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:250}));
 const env={...process.env,CHATROOM_DATA:dir,CHATROOM_PORT:String(await freePort())};
 const script=join(import.meta.dirname,'..','scripts','agent.mjs');
 const help=execFileSync(process.execPath,[script,'help'],{env}).toString();
 assert.equal(help.trim().split('\n').length,1);assert.match(help,/^[\x00-\x7f]*$/);assert.equal(JSON.parse(help).ok,true);
 const bad=spawnSync(process.execPath,[script,'status'],{env});assert.equal(bad.status,1);
 const out=bad.stdout.toString();assert.match(out,/^[\x00-\x7f]*$/,'Chinese hints are \\u-escaped');const v=JSON.parse(out);
 assert.equal(v.ok,false);assert.equal(v.error,'HOST_NOT_STARTED');assert.match(v.hint,/Agent\.cmd start/);
 const raw=spawnSync(process.execPath,[script,'status','--utf8'],{env}).stdout.toString();assert.match(raw,/主機/);
});

test('Agent.cmd: CRLF, ASCII, JSON-only stdout (prep output goes to stderr), same data folder and port as Start.cmd',async()=>{
 const text=await readFile(join(import.meta.dirname,'..','Agent.cmd'),'utf8');
 assert.match(text,/^[\x00-\x7f]*$/);assert.ok(!/[^\r]\n/.test(text),'CRLF only');
 for(const ps of ['assemble-runtime','verify-files','unpack-modules'])assert.match(text,new RegExp(ps+'\\.ps1" 1>&2'));
 assert.match(text,/CHATROOM_DATA=%LOCALAPPDATA%\\AIChatroom\\data/);assert.match(text,/CHATROOM_PORT=4327/);
 assert.ok(!/pause/i.test(text),'never waits for a key press');
 for(const line of text.split('\r\n').filter(l=>/^\s*echo \{/.test(l)))JSON.parse(line.trim().slice(5));
});
