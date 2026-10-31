// Group rounds answer in order and see each other; 自動接話 lets members keep answering each other (bounded).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {systemPrompt} from '../server/providers/messages.mjs';
import {readEvents} from '../app/read-network.ts';

const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function fixture(t,lines){
 const dir=await mkdtemp(join(tmpdir(),'chatroom-rounds-'));const f=await createApp({dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const req=async(url,payload,code=200)=>{const r=await f.app.inject({method:payload===undefined?'GET':'POST',url:'/api'+url,headers,payload});assert.equal(r.statusCode,code,r.body);return r.json()};
 const room=await req('/rooms',{title:'接話測試'});const seen=[];
 f.mock.send=async function*(context,options){const who=options.character.id;seen.push({who,round:context.round,last:context.messages.at(-1)});await delay(2);if(lines[who] instanceof Error)throw lines[who];yield lines[who]??'嗯。'};
 const settled=async tid=>{for(let i=0;i<1000;i++){if(f.store.one('SELECT status FROM turns WHERE id=?',tid).status!=='running')return;await delay(5)}throw Error('did not settle')};
 const send=(opts={})=>req(`/rooms/${room.id}/messages`,{body:'大家怎麼看？',clientMsgId:crypto.randomUUID(),members:['blue'],...opts});
 return {f,req,room,seen,settled,send};
}

test('group round: members answer one after another and the later one receives the earlier reply',async t=>{
 const {seen,settled,send,f}=await fixture(t,{});
 const turn=await send({members:['blue','claude']});await settled(turn.turnId);
 assert.deepEqual(seen.map(s=>s.who),['blue','claude']);assert.equal(seen[0].last.author_type,'user');assert.equal(seen[1].last.character_id,'blue','the second member sees the first reply');
 assert.equal(seen[1].round.mode,'group');assert.deepEqual(seen[1].round.order,['blue','claude']);assert.equal(f.store.one('SELECT status FROM turns WHERE id=?',turn.turnId).status,'complete');
});

test('自動接話 (mention): a member @-mentioned in the last reply answers next, until nobody is mentioned',async t=>{
 const {seen,settled,send,req,room,f}=await fixture(t,{blue:'我覺得不對。@測試綠 妳說呢？',claude:'對了一半。＠測試黃 妳怎麼看？',deepseek:'兩邊都有道理。'});
 const turn=await send({followUp:{policy:'mention',limit:4,pool:['blue','claude','deepseek']}});assert.equal(turn.followUp.policy,'mention');await settled(turn.turnId);
 assert.deepEqual(seen.map(s=>s.who),['blue','claude','deepseek']);
 assert.equal(seen[1].round.mode,'followup');assert.equal(seen[1].round.by,'blue');assert.equal(seen[1].round.reason,'mention');assert.equal(seen[1].last.character_id,'blue');
 assert.equal(seen[2].round.by,'claude','full-width ＠ also counts');
 assert.deepEqual((await req(`/rooms/${room.id}/messages`)).map(m=>m.character_id||'user'),['user','blue','claude','deepseek']);
 assert.deepEqual(JSON.parse(f.store.one('SELECT participants FROM turns WHERE id=?',turn.turnId).participants),['blue','claude','deepseek']);
});

test('自動接話 (free): members keep chatting up to the limit; independent rounds, bad settings, cancel and failures stop it',async t=>{
 const {seen,settled,send,req,room,f}=await fixture(t,{blue:'今天天氣真好。',claude:'適合整理檔案。',deepseek:'適合睡午覺。'});
 const turn=await send({followUp:{policy:'free',limit:2,pool:['blue','claude','deepseek']}});await settled(turn.turnId);
 assert.deepEqual(seen.map(s=>s.who),['blue','claude','deepseek'],'the member who has spoken least answers next, never the last speaker');
 seen.length=0;const ind=await send({members:['blue','claude'],mode:'independent',followUp:{policy:'free',limit:3,pool:['blue','claude']}});await settled(ind.turnId);assert.equal(seen.length,2,'independent rounds never chain');
 await req(`/rooms/${room.id}/messages`,{body:'x',clientMsgId:'bad-limit',members:['blue'],followUp:{policy:'free',limit:9,pool:['blue']}},400);
 await req(`/rooms/${room.id}/messages`,{body:'x',clientMsgId:'bad-policy',members:['blue'],followUp:{policy:'forever',limit:2,pool:['blue']}},400);
 seen.length=0;f.mock.send=async function*(context,options){seen.push({who:options.character.id});if(options.character.id==='claude')throw Object.assign(Error('PROVIDER_CLI_LIMIT'),{code:'PROVIDER_CLI_LIMIT'});yield '@測試綠 妳說'};
 const failing=await send({followUp:{policy:'mention',limit:6,pool:['blue','claude']}});await settled(failing.turnId);assert.deepEqual(seen.map(s=>s.who),['blue','claude'],'a failed reply ends the chain');
 seen.length=0;f.mock.send=async function*(context,options){seen.push({who:options.character.id});await delay(40);yield options.character.id==='blue'?'@測試綠 接著說':'@測試藍 換妳'};
 const long=await send({followUp:{policy:'mention',limit:6,pool:['blue','claude']}});for(let i=0;i<200&&seen.length<2;i++)await delay(5);
 await req(`/turns/${long.turnId}/cancel`,{});await settled(long.turnId);await delay(100);assert.ok(seen.length<=3,'no further members after cancel');
});

test('prompts: 自動接話 tells members how to pass the conversation on, and who mentioned them',()=>{
 const memberNames={blue:{name:'測試藍'},claude:{name:'測試綠'},deepseek:{name:'測試黃'}};
 const p=systemPrompt({id:'deepseek',name:'測試黃',persona:'你是測試黃。'},{messages:[],memory:[],memberNames,round:{mode:'followup',order:['blue','claude','deepseek'],by:'claude',reason:'mention',followUp:{policy:'mention',pool:['blue','claude','deepseek']}}});
 assert.match(p,/測試綠 剛才在話裡 @ 了你/);assert.match(p,/@測試藍、@測試綠/);assert.doesNotMatch(p,/@測試黃/);
 const g=systemPrompt({id:'claude',name:'測試綠',persona:'你是測試綠。'},{messages:[],memory:[],memberNames,round:{mode:'group',order:['blue','claude']}});
 assert.match(g,/依序回覆，你是第 2 位/);assert.match(g,/在你之前已經回覆的是 測試藍/);assert.doesNotMatch(g,/自動接話/);
});

test('the room event stream keeps reconnecting after repeated drops and stops only on a non-retryable status',async t=>{
 const controller=new AbortController();let calls=0,opened=0,kickNow=()=>{};const seen=[];
 t.mock.method(globalThis,'fetch',async()=>{calls++;if(calls<=6)return new Response('busy',{status:503});return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {"seq":7}\n\n'))}}),{status:200})});
 await readEvents(()=>'/api/rooms/a/events',data=>{seen.push(JSON.parse(data));controller.abort()},controller.signal,()=>kickNow(),{onOpen:()=>opened++,wake:kick=>{kickNow=kick;return()=>{kickNow=()=>{}}}});
 assert.equal(calls,7,'no longer gives up after four retries');assert.equal(opened,1);assert.deepEqual(seen,[{seq:7}]);
 let gaveUp=null;t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:401}));
 await readEvents(()=>'/api/rooms/a/events',()=>{},new AbortController().signal,e=>{gaveUp=e});assert.equal(gaveUp?.status,401);
});
