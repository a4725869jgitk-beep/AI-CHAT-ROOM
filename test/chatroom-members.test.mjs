// AI聊天室 0.1: user-defined members, app name, connections not tied to members.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createApp} from '../server/app.mjs';

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'chatroom-members-'));const f=await createApp({dbFile:join(dir,'db.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});
 t.after(async()=>{await f.app.close();await rm(dir,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}});
 const headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const post=(url,payload)=>f.app.inject({method:'POST',url,headers,payload});
 const get=url=>f.app.inject({url,headers}).then(r=>r.json());
 return {f,post,get,headers};
}

test('a fresh install has no members (the six fixtures exist only under node --test)',()=>{
 const env={...process.env};delete env.NODE_TEST_CONTEXT;
 const out=execFileSync(process.execPath,['--input-type=module','-e',"import {openStore} from './server/store.mjs';const s=openStore(':memory:');console.log(JSON.stringify({n:s.one('SELECT COUNT(*) AS n FROM characters').n}))"],{cwd:join(import.meta.dirname,'..'),env}).toString();
 assert.equal(JSON.parse(out).n,0);
});

test('owner adds, renames, archives and restores members; nothing is deleted',async t=>{
 const {f,post,get}=await fixture(t);
 const created=await post('/api/characters',{name:'小花',marker:'🌸'});assert.equal(created.statusCode,200,created.body);const m=created.json();
 assert.match(m.id,/^m-[a-f0-9]{12}$/);assert.equal(m.config.provider,'mock');assert.match(m.persona,/小花/);
 assert.equal(f.store.one('SELECT COUNT(*) AS n FROM persona_versions WHERE character_id=?',m.id).n,1,'creation records persona v1');
 assert.equal((await post('/api/characters',{name:'小花'})).json().message,'MEMBER_NAME_TAKEN');
 assert.equal((await post('/api/characters',{name:'壞<script>'})).statusCode,400);
 assert.equal((await post('/api/characters',{name:'秘',persona:'我的 api key: sk-abcdefghijklmnop1234'})).json().message,'MEMBER_PERSONA_SENSITIVE');
 const renamed=(await post(`/api/characters/${m.id}/profile`,{name:'小雪',marker:'❄️'})).json();assert.equal(renamed.name,'小雪');assert.equal(renamed.marker,'❄️');
 const room=(await post('/api/rooms',{title:'測試'})).json();
 assert.equal((await post(`/api/characters/${m.id}/archive`,{confirmation:'nope'})).json().message,'MEMBER_CONFIRMATION_REQUIRED');
 assert.equal((await post(`/api/characters/${m.id}/archive`,{confirmation:'ARCHIVE_MEMBER'})).statusCode,200);
 assert.equal((await get('/api/characters')).find(c=>c.id===m.id).archived,1,'archived members stay listed');
 assert.equal((await post(`/api/rooms/${room.id}/messages`,{body:'嗨',clientMsgId:'a1',members:[m.id]})).json().message,'MEMBER_ARCHIVED');
 assert.equal((await post(`/api/characters/${m.id}/restore`,{})).statusCode,200);
 assert.equal((await post(`/api/rooms/${room.id}/messages`,{body:'嗨',clientMsgId:'a2',members:[m.id]})).statusCode,200,'restored member can chat again');
});

test('members added at run time get labelled by name in other members\' prompts',async t=>{
 const {f,post}=await fixture(t);
 const a=(await post('/api/characters',{name:'阿明'})).json(),room=(await post('/api/rooms',{title:'群聊'})).json();
 const turn=(await post(`/api/rooms/${room.id}/messages`,{body:'大家好',clientMsgId:'n1',members:[a.id,'claude']})).json();
 const ctx=JSON.parse(f.store.one('SELECT context FROM turns WHERE id=?',turn.turnId).context);
 assert.equal(ctx.memberNames[a.id].name,'阿明');
});

test('app name: default AI聊天室, owner can rename and reset; visible before pairing; used in exports',async t=>{
 const {f,post,headers}=await fixture(t);
 assert.equal((await f.app.inject({url:'/api/health'})).json().appName,'AI聊天室');
 assert.equal((await post('/api/app-name',{name:'我的小客廳'})).json().name,'我的小客廳');
 assert.equal((await f.app.inject({url:'/api/health'})).json().appName,'我的小客廳');
 const room=(await post('/api/rooms',{title:'房間一'})).json();
 const exp=await f.app.inject({url:`/api/rooms/${room.id}/export`,headers});
 assert.match(exp.body,/^我的小客廳 匯出紀錄：房間一/);
 assert.equal((await post('/api/app-name',{name:''})).json().name,'AI聊天室');
});
