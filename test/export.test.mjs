import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {analyseContext} from '../server/system/contexts.mjs';
import {localStamp} from '../server/system/transcript-export.mjs';

test('room export uses the owner\'s web-exporter format, keeps group context, filters by day, and re-imports cleanly',async t=>{
 const root=await mkdtemp(join(tmpdir(),'export-'));
 const f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost'],delayMs:1});t.after(()=>f.app.close());
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const room=(await f.app.inject({method:'POST',url:'/api/rooms',headers,payload:{title:'匯出/測試'}})).json();
 const s=f.store,add=(id,author,cid,body,at,status='complete',deleted=0)=>s.run('INSERT INTO messages(id,room_id,author_type,character_id,body,status,deleted,created_at) VALUES(?,?,?,?,?,?,?,?)',id,room.id,author,cid,body,status,deleted,at);
 add('u1','user',null,'早安','2026-10-20T01:00:00.000Z');add('a1','assistant','deepseek','早安呀🟡','2026-10-20T01:00:05.000Z');add('a2','assistant','blue','早，使用者','2026-10-20T01:00:06.000Z');
 add('a3','assistant','qwen','（失敗）','2026-10-20T01:00:07.000Z','error');add('u2','user',null,'已刪除','2026-10-21T01:00:00.000Z','complete',1);add('u3','user',null,'第二天','2026-10-22T01:00:00.000Z');add('a4','assistant','deepseek','好','2026-10-22T01:00:05.000Z');
 const get=q=>f.app.inject({url:`/api/rooms/${room.id}/export?${q}`,headers});
 const all=await get('member=all');assert.equal(all.statusCode,200);assert.match(all.headers['content-type'],/text\/plain/);assert.match(decodeURIComponent(all.headers['content-disposition']),/匯出_測試_全員\.txt/);
 const text=all.body;assert.match(text,new RegExp(`you asked\\n\\nmessage time: ${localStamp('2026-10-20T01:00:00.000Z')}\\n早安\\n\\n測試黃 response\\n早安呀🟡\\n\\n測試藍 response\\n早，使用者`));
 assert.ok(!text.includes('（失敗）')&&!text.includes('已刪除'),'failed and deleted messages are left out');assert.equal(all.headers['x-export-count'],'5');
 const one=(await get('member=deepseek')).body;assert.match(one,/\[聊天室・測試藍\] response\n早，使用者/);assert.match(one,/測試黃 response\n好/);
 const day=localStamp('2026-10-22T01:00:00.000Z').slice(0,10),ranged=(await get(`member=all&from=${day}`)).body;assert.ok(!ranged.includes('早安'));assert.ok(ranged.includes('第二天'));
 assert.equal((await get('member=nobody')).statusCode,400);assert.equal((await get('member=all&from=10/22')).statusCode,400);
 const a=analyseContext(text);assert.equal(a.mode,'dated');assert.equal(a.datedLines,2,'exported file is read by the importer like the owner\'s own exports');
 assert.equal((await f.app.inject({url:`/api/rooms/${room.id}/export`})).statusCode,401,'paired devices only');
});
