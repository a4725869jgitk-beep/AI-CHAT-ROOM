import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {analyseContext,lineDate,searchContext,lookupQuery,MemberContexts,CONTEXT_LIMITS} from '../server/system/contexts.mjs';
import {ProviderKeyStore} from '../server/providers/keys.mjs';
import {createProviderServices} from '../server/providers/index.mjs';

class FakeVault{constructor(){this.files=new Map();this.n=0}async saveNew(payload){const id='00000000-0000-4000-8000-'+String(++this.n).padStart(12,'0');this.files.set(id,JSON.stringify({version:1,provider:'provider-keys',payload}));return id}async load(id){return JSON.parse(this.files.get(id)).payload}}
const KEY='sk-test-'+'c'.repeat(32);
const enc=s=>new TextEncoder().encode(s);
const sse=events=>new Response(new ReadableStream({start(c){for(const e of events)c.enqueue(enc(typeof e==='string'?e:'data: '+JSON.stringify(e)+'\n\n'));c.close()}}),{status:200,headers:{'content-type':'text/event-stream'}});
const delta=t=>({choices:[{delta:{content:t}}]});
function history(days){const lines=[];for(let d=1;d<=days;d++){const day=String(d).padStart(2,'0');lines.push(`2026-09-${day} 21:00`,`擁有者：第${d}天的話題`,`測試藍：回應第${d}天`)}return lines.join('\n')}

test('dates: year-first forms only, invalid days refused',()=>{
 assert.equal(lineDate('2026-10-20 擁有者：嗨'),Date.UTC(2026,9,20));assert.equal(lineDate('2026/1/5'),Date.UTC(2026,0,5));assert.equal(lineDate('2026年10月3日 晚上'),Date.UTC(2026,9,3));
 assert.equal(lineDate('2026-02-30'),null);assert.equal(lineDate('10/20/2026'),null);assert.equal(lineDate('沒有日期'),null);
});

test('recent window = last 14 days of the FILE, stable regardless of today; tail fallback; long windows trimmed by whole lines',()=>{
 const a=analyseContext(history(30));assert.equal(a.mode,'dated');assert.equal(a.newest,'2026-09-30');assert.equal(a.oldest,'2026-09-01');
 assert.ok(a.recentText.startsWith('2026-09-17'),'window starts 13 days before the newest date');assert.ok(!a.recentText.includes('第16天'));assert.ok(a.recentText.endsWith('回應第30天'));
 assert.deepEqual(analyseContext(history(30)),a,'same file, same window');
 const plain=Array.from({length:3000},(_,i)=>'沒有日期的第'+i+'行').join('\n'),b=analyseContext(plain);assert.equal(b.mode,'tail');assert.ok(b.recentChars<=CONTEXT_LIMITS.fallbackChars);assert.ok(b.recentText.endsWith('第2999行'));
 const big=analyseContext(history(14).replace(/的話題/g,'的話題'+'。'.repeat(4000)));assert.match(big.mode,/trimmed/);assert.ok(big.recentChars<=CONTEXT_LIMITS.recentChars);
});

test('lookups: only on an explicit 查： line; keyword hits ranked, CJK fuzzy fallback, nothing invented',()=>{
 assert.equal(lookupQuery('查：生日那天'),'生日那天');assert.equal(lookupQuery('  查: 生日 蛋糕\n其他'),'生日 蛋糕');assert.equal(lookupQuery('我想查一下'),null);assert.equal(lookupQuery('你記得生日嗎'),null);
 const text='2026-01-01\n今天去看海。\n\n2026-02-14\n情人節做了巧克力蛋糕，擁有者說很好吃。\n\n2026-03-01\n討論聊天室的名字。';
 const hits=searchContext(text,'巧克力 蛋糕');assert.equal(hits.length,1);assert.match(hits[0].text,/巧克力蛋糕/);
 assert.match(searchContext(text,'聊天室名字')[0].text,/聊天室的名字/,'bigram fallback');assert.deepEqual(searchContext(text,'火星旅行'),[]);
});

test('member context store: preview/save with confirmation, append-only versions, restore and stop keep everything',async t=>{
 const s=openStore(':memory:');t.after(()=>s.db.close());const c=new MemberContexts(s);
 assert.throws(()=>c.preview({characterId:'nobody',name:'a.txt',text:'x'},'o'),/CONTEXT_MEMBER_INVALID/);assert.throws(()=>c.preview({characterId:'blue',name:'a.exe',text:'x'},'o'),/CONTEXT_FILE_INVALID/);
 const p=c.preview({characterId:'blue',name:'測試藍.txt',text:'﻿'+history(20)},'o');assert.equal(p.newest,'2026-09-20');assert.equal(p.networkRequest,false);
 assert.throws(()=>c.save({ticketId:p.ticketId,confirmation:'yes'},'o'),/CONTEXT_CONFIRMATION_REQUIRED/);assert.throws(()=>c.save({ticketId:p.ticketId,confirmation:'SAVE_CONTEXT'},'other'),/CONTEXT_PREVIEW_EXPIRED/);
 const p1=c.preview({characterId:'blue',name:'測試藍.txt',text:history(20)},'o');assert.equal(c.save({ticketId:p1.ticketId,confirmation:'SAVE_CONTEXT'},'o').version,1);
 const stale=c.preview({characterId:'blue',name:'b.txt',text:'2026-10-01\nnew\n2026-10-02\nmore'},'o'),p2=c.preview({characterId:'blue',name:'c.txt',text:history(5)},'o');
 assert.equal(c.save({ticketId:p2.ticketId,confirmation:'SAVE_CONTEXT'},'o').version,2);assert.throws(()=>c.save({ticketId:stale.ticketId,confirmation:'SAVE_CONTEXT'},'o'),/CONTEXT_VERSION_CONFLICT/);
 const r=c.restorePreview({characterId:'blue',version:1},'o');assert.deepEqual(c.save({ticketId:r.ticketId,confirmation:'SAVE_CONTEXT'},'o'),{characterId:'blue',version:1,restored:true,networkRequest:false});assert.equal(c.activeVersion('blue'),1);
 assert.equal(c.deactivate({characterId:'blue',confirmation:'STOP_CONTEXT'},'o').version,null);assert.equal(c.activeVersion('blue'),null);
 assert.equal(Number(s.one("SELECT COUNT(*) n FROM member_context_versions WHERE character_id='blue'").n),2,'nothing deleted');
 assert.throws(()=>s.run('DELETE FROM member_context_versions'),/immutable/);assert.throws(()=>s.run("UPDATE member_context_versions SET body='x'"),/immutable/);
});

test('app: imported context reaches only that member, the two-week window is pinned per turn, 查： adds excerpts for that one message, history window jumps in steps of 40',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ctx-app-')),vault=new FakeVault(),keysDir=join(root,'provider-keys');const bodies=[];
 const fetchImpl=async(u,init)=>{bodies.push(JSON.parse(init.body));return sse([delta('收到'),{choices:[],usage:{prompt_tokens:10,completion_tokens:2}},'data: [DONE]\n\n'])};
 const f=await createApp({random:()=>0,dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1,providerFactory:({store,dataDir})=>createProviderServices({store,dataDir,keys:new ProviderKeyStore({directory:keysDir,vault}),fetchImpl})});t.after(()=>f.app.close());
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const post=async(url,payload)=>{const r=await f.app.inject({method:'POST',url,headers,payload});assert.equal(r.statusCode,200,url+' '+r.body);return r.json()};
 const model=await post('/api/models',{kind:'api',label:'DeepSeek',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',keyMode:'required'});
 await new ProviderKeyStore({directory:keysDir,vault}).save(model.id,KEY);
 await post('/api/characters/deepseek/config',{provider:model.id});
 const text='2026-08-15\n那天我們一起決定了聊天室的貓咪吉祥物叫做小黑。\n\n'+history(30);
 const p=await post('/api/system/context-preview',{characterId:'deepseek',name:'測試黃.txt',text});await post('/api/system/context-save',{ticketId:p.ticketId,confirmation:'SAVE_CONTEXT'});
 const room=await post('/api/rooms',{title:'脈絡測試'});
 const wait=async tid=>{for(let i=0;i<300;i++){const ts=(await f.app.inject({url:`/api/rooms/${room.id}/turns`,headers})).json();if(ts.find(x=>x.id===tid)?.status!=='running')return;await new Promise(r=>setTimeout(r,10))}assert.fail('turn stuck')};
 await wait((await post(`/api/rooms/${room.id}/messages`,{body:'最近好嗎',clientMsgId:'a1',members:['deepseek','blue']})).turnId);
 const sys=bodies[0].messages[0].content;assert.match(sys,/最近兩週的對話紀錄/);assert.match(sys,/第30天/);assert.ok(!sys.includes('小黑'),'old events are not sent by default');
 await wait((await post(`/api/rooms/${room.id}/messages`,{body:'查：吉祥物\n還記得那天嗎？',clientMsgId:'a2',members:['deepseek']})).turnId);
 assert.match(bodies[1].messages[0].content,/小黑/);assert.ok(bodies[1].messages[0].content.startsWith(sys.split('\n\n以下是使用者批准')[0].slice(0,200)),'stable prefix unchanged');
 await wait((await post(`/api/rooms/${room.id}/messages`,{body:'再聊一句',clientMsgId:'a3',members:['deepseek']})).turnId);assert.ok(!bodies[2].messages[0].content.includes('小黑'),'the excerpt was for that one message only');
 const msgs=(await f.app.inject({url:`/api/rooms/${room.id}/messages`,headers})).json();const looked=msgs.find(m=>m.config?.contextLookups);assert.equal(looked.config.contextVersion,1);assert.equal(looked.config.contextLookups,1);
 assert.ok(!msgs.some(m=>m.character_id==='blue'&&m.config?.contextVersion),'members without an imported context get none');
 // History window: 81..120 visible messages keep the same oldest message.
 const s=f.store;for(let i=0;i<100;i++)s.run("INSERT INTO messages(id,room_id,author_type,body,status,created_at) VALUES(?,?,?,?,?,?)",'m'+i,room.id,'user','填充'+i,'complete',new Date().toISOString());
 await wait((await post(`/api/rooms/${room.id}/messages`,{body:'A',clientMsgId:'b1',members:['blue']})).turnId);const first=JSON.parse(s.one("SELECT context FROM turns WHERE client_msg_id='b1'").context).messages[0].id;
 await wait((await post(`/api/rooms/${room.id}/messages`,{body:'B',clientMsgId:'b2',members:['blue']})).turnId);const second=JSON.parse(s.one("SELECT context FROM turns WHERE client_msg_id='b2'").context).messages[0].id;
 assert.equal(first,second,'window start does not slide every turn');
});

test('the owner\'s web-exporter format ("message time: YYYY-MM-DD hh:mm:ss" under a speaker label) is recognised',()=>{
 const block=(d,q,a)=>`you asked\n\nmessage time: 2026-09-${d} 19:37:26\n${q}\n\nchatgpt response\n[輕輕點頭]\n${a}\n`;
 const text=[block('01','第一天','回一'),block('10','第十天','回十'),block('20','第二十天','回二十')].join('\n');
 const a=analyseContext(text);assert.equal(a.mode,'dated');assert.equal(a.newest,'2026-09-20');assert.equal(a.datedLines,3);
 assert.ok(a.recentText.startsWith('you asked'),'speaker label kept with its dated message');assert.ok(a.recentText.includes('第十天'));assert.ok(!a.recentText.includes('第一天'));
 assert.match(searchContext(text,'第一天')[0].text,/回一/);
});
