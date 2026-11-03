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
 const dir=await mkdtemp(join(tmpdir(),'chatroom-rounds-'));const f=await createApp({random:()=>0,dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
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

// 0.1.5: group rounds no longer always follow the pick order. Whoever spoke earlier last round is less likely to go
// early this round, never impossible, and over many rounds everyone opens about equally often.
test('speaking order: weights favour whoever spoke later last round, no one is ever excluded, openers even out',async()=>{
 const {orderWeights,speakingOrder}=await import('../server/speaking-order.mjs');
 assert.deepEqual(orderWeights(['a','b','c','d'],['a','b','c']),[0.25,0.5,0.75,1],'first speaker last time gets the lowest weight; a newcomer gets full weight');
 assert.ok(orderWeights(['a'],['a','b','c','d','e','f']).every(w=>w>0),'never zero');
 assert.deepEqual(speakingOrder(['a','b','c'],[],()=>0),['a','b','c']);
 assert.deepEqual(speakingOrder(['a','b','c'],['a','b','c'],()=>0.99),['c','b','a'],'with the same draw, last round\'s order is reversed');
 let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
 const firsts={a:0,b:0,c:0};let prev=[];
 for(let i=0;i<3000;i++){const o=speakingOrder(['a','b','c'],prev,rnd);assert.deepEqual([...o].sort(),['a','b','c']);firsts[o[0]]++;prev=o}
 for(const k of Object.keys(firsts))assert.ok(firsts[k]>850&&firsts[k]<1150,`${k} opened ${firsts[k]} of 3000 rounds`);
 let again=0;prev=['a','b','c'];for(let i=0;i<3000;i++){const o=speakingOrder(['a','b','c'],prev,rnd);if(o[0]===prev[0])again++;prev=o}
 assert.ok(again>0&&again<700,`last opener opened again ${again} of 3000 times (rarer than 1 in 3, but possible)`);
});

test('group round order uses the previous group round in the same room',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-order-'));const seq=[0.99,0.99,0.5,0];let i=0;
 const f=await createApp({random:()=>seq[i++]??0,dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const req=async(url,payload)=>{const r=await f.app.inject({method:payload===undefined?'GET':'POST',url:'/api'+url,headers,payload});assert.equal(r.statusCode,200,r.body);return r.json()};
 const room=await req('/rooms',{title:'順序'});const seen=[];
 f.mock.send=async function*(context,options){seen.push(options.character.id);yield '嗯。'};
 const settled=async tid=>{for(let k=0;k<1000;k++){if(f.store.one('SELECT status FROM turns WHERE id=?',tid).status!=='running')return;await delay(5)}throw Error('did not settle')};
 // First round: no history, every weight is 1, random 0.99 picks the last remaining each time -> reversed pick order.
 let turn=await req(`/rooms/${room.id}/messages`,{body:'一',clientMsgId:crypto.randomUUID(),members:['blue','claude']});await settled(turn.turnId);
 assert.deepEqual(seen,['claude','blue']);
 // Second round: claude opened last time (weight 1/3), blue was second (2/3). A draw of 0.5 lands on blue; with equal
 // weights the same draw would have landed on claude, so the result shows the previous round counted.
 seen.length=0;turn=await req(`/rooms/${room.id}/messages`,{body:'二',clientMsgId:crypto.randomUUID(),members:['blue','claude']});await settled(turn.turnId);
 assert.deepEqual(seen,['blue','claude']);
 const msgs=await req(`/rooms/${room.id}/messages`);assert.deepEqual(msgs.filter(m=>m.character_id).map(m=>m.character_id),['claude','blue','blue','claude']);
});

// final4-r2 (Codex P2 ×2): the previous round is found even behind many one-member rounds, and the drawn order is saved,
// so a retried member is told its real place in the round.
test('speaking order: found behind 25 one-member rounds; a retry keeps the drawn order',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-order2-'));let draws=[0.99,0.99];
 const f=await createApp({random:()=>draws.length?draws.shift():0,dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const req=async(url,payload)=>{const r=await f.app.inject({method:payload===undefined?'GET':'POST',url:'/api'+url,headers,payload});assert.equal(r.statusCode,200,r.body);return r.json()};
 const room=await req('/rooms',{title:'順序2'});const seen=[];let failBlue=true;
 f.mock.send=async function*(context,options){const who=options.character.id;seen.push({who,round:context.round});if(who==='blue'&&failBlue){failBlue=false;throw Object.assign(Error('MOCK_FAILURE'),{code:'MOCK_FAILURE'})}yield '嗨。'};
 const settled=async tid=>{for(let k=0;k<1000;k++){if(f.store.one('SELECT status FROM turns WHERE id=?',tid).status!=='running')return;await delay(5)}throw Error('did not settle')};
 // Round 1: draws 0.99, 0.99 -> claude, blue. blue (second) fails.
 const first=await req(`/rooms/${room.id}/messages`,{body:'一',clientMsgId:crypto.randomUUID(),members:['blue','claude']});await settled(first.turnId);
 assert.deepEqual(seen.map(x=>x.who),['claude','blue']);
 assert.deepEqual(JSON.parse(f.store.one('SELECT participants FROM turns WHERE id=?',first.turnId).participants),['claude','blue'],'the drawn order is saved');
 seen.length=0;await req(`/turns/${first.turnId}/retry`,{memberId:'blue'});await settled(first.turnId);
 assert.deepEqual(seen[0].round.order,['claude','blue'],'the retried member is still second, after claude');
 // 25 one-member rounds in between must not hide the two-member round.
 for(let k=0;k<25;k++){const x=await req(`/rooms/${room.id}/messages`,{body:'單'+k,clientMsgId:crypto.randomUUID(),members:['blue']});await settled(x.turnId)}
 // Next two-member round: claude opened last time (1/3), blue second (2/3); a draw of 0.5 lands on blue.
 draws=[0.5,0];seen.length=0;const last=await req(`/rooms/${room.id}/messages`,{body:'二',clientMsgId:crypto.randomUUID(),members:['blue','claude']});await settled(last.turnId);
 assert.deepEqual(seen.map(x=>x.who),['blue','claude']);
});

// final5-r2 (Codex P2): the next round's weights follow who actually finished a reply, not the planned order.
test('speaking order: a member cancelled before speaking, or whose reply failed, is not treated as having gone early',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-order3-'));let draws=[0,0,0];
 const f=await createApp({random:()=>draws.length?draws.shift():0,dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const req=async(url,payload)=>{const r=await f.app.inject({method:payload===undefined?'GET':'POST',url:'/api'+url,headers,payload});assert.equal(r.statusCode,200,r.body);return r.json()};
 const room=await req('/rooms',{title:'順序3'});const seen=[];let mode='fail-claude';
 f.mock.send=async function*(context,options){const who=options.character.id;seen.push(who);if(mode==='fail-claude'&&who==='claude')throw Object.assign(Error('MOCK_FAILURE'),{code:'MOCK_FAILURE'});yield '嗨。'};
 const settled=async tid=>{for(let k=0;k<1000;k++){if(f.store.one('SELECT status FROM turns WHERE id=?',tid).status!=='running')return;await delay(5)}throw Error('did not settle')};
 // Round 1 (draws 0): blue, claude, deepseek planned; claude's reply fails. Who finished: blue, deepseek.
 let x=await req(`/rooms/${room.id}/messages`,{body:'一',clientMsgId:crypto.randomUUID(),members:['blue','claude','deepseek']});await settled(x.turnId);
 assert.deepEqual(seen,['blue','claude','deepseek']);
 // Round 2, picked as claude, blue, deepseek. Weights from who finished: claude (failed) 1, blue 1/3, deepseek 2/3, total 2;
 // a draw of 0.55 -> 1.1 passes claude and lands on blue. With planned-order weights (claude 2/4, blue 1/4, deepseek 3/4,
 // total 1.5) the same draw -> 0.825 would land on deepseek.
 mode='ok';seen.length=0;draws=[0.55,0,0];
 x=await req(`/rooms/${room.id}/messages`,{body:'二',clientMsgId:crypto.randomUUID(),members:['claude','blue','deepseek']});await settled(x.turnId);
 assert.equal(seen[0],'blue');
});
