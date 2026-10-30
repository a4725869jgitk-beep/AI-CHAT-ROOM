import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile,writeFile,readdir,symlink,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore,now,id} from '../server/store.mjs';
import {LocalPaths} from '../server/system/paths.mjs';
import {SystemBackups} from '../server/system/backups.mjs';
import {RoomTools} from '../server/system/rooms.mjs';
import {createApp} from '../server/app.mjs';

async function fixture(t){t.mock.method(globalThis,'fetch',()=>assert.fail('Offline fixture: no network allowed'));const root=await mkdtemp(join(tmpdir(),'chatroom-b12-')),base=join(root,'data'),appRoot=join(root,'application'),destination=join(root,'backups');for(const path of [base,appRoot,destination])await mkdir(path);const dbFile=join(base,'chatroom.sqlite'),s=openStore(dbFile);t.after(async()=>{try{s.db.close()}catch{}await rm(root,{recursive:true,force:true})});const paths=new LocalPaths({appRoot,dataRoot:base,driveCheck:async()=>{}}),b=new SystemBackups({store:s,base,appRoot,paths,supported:true,appVersion:'fixture'}),r=new RoomTools(s,b);s.run('INSERT INTO rooms VALUES(?,?,?,?,?)','r','測試房間','group','active',now());return {root,base,dbFile,destination,s,paths,b,r}}
const configured=f=>f.b.setPreferences({backupPath:f.destination,retain:5,expectedVersion:0},'owner');
function message(s,body,room='r'){const mid=id();s.run('INSERT INTO messages(id,room_id,author_type,body,status,visible,deleted,created_at) VALUES(?,?,?,?,?,?,?,?)',mid,room,'user',body,'complete',1,0,now());return mid}
function event(s,status='draft',room='r'){const eid=id();s.run('INSERT INTO memory_events(id,room_id,title,detail,category,approval_status,created_at) VALUES(?,?,?,?,?,?,?)',eid,room,'測試記憶','人工摘要','fixture',status,now());return eid}
async function recycle(f,withdrawApproved=false){const p=f.r.deletePreview({roomId:'r',withdrawApproved},'owner');await f.r.delete({ticketId:p.ticketId,confirmation:'DELETE_ROOM',roomTitle:p.title},'owner')}
const backupNames=async f=>(await readdir(f.destination)).filter(n=>n.startsWith('chatroom-backup-')).sort();

test('purge only accepts recycled rooms and needs typed confirmation plus exact room count; ticket is single-use',async t=>{
 const f=await fixture(t);await configured(f);message(f.s,'一般內容');
 assert.throws(()=>f.r.purgePreview({roomIds:['r']},'owner'),/SYSTEM_PURGE_INVALID/,'active room cannot be purged');
 for(const roomIds of [[],'r',['r','r'],[1],Array.from({length:51},(_,i)=>'x'+i)])assert.throws(()=>f.r.purgePreview({roomIds},'owner'),/SYSTEM_PURGE_INVALID/);
 await recycle(f);let p=f.r.purgePreview({roomIds:['r']},'owner');assert.equal(p.requiresConfirmation,'PURGE_RECYCLED_ROOMS');assert.equal(p.rooms[0].messageCount,1);
 await assert.rejects(f.r.purge({ticketId:p.ticketId,confirmation:'purge',roomCount:1},'owner'),/CONFIRMATION_REQUIRED/);
 p=f.r.purgePreview({roomIds:['r']},'owner');await assert.rejects(f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:2},'owner'),/CONFIRMATION_REQUIRED/);
 await assert.rejects(f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner'),/PREVIEW_EXPIRED/,'consumed ticket');
 p=f.r.purgePreview({roomIds:['r']},'owner');await assert.rejects(f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'phone'),/PREVIEW_EXPIRED/,'actor-bound');
 assert.equal(f.s.one("SELECT status FROM rooms WHERE id='r'").status,'deleted');assert.equal(f.s.one('SELECT COUNT(*) n FROM messages').n,1);
});

test('purge backs up first, removes room content everywhere, leaves a scrubbed tombstone and cannot be restored',async t=>{
 const f=await fixture(t);await configured(f);f.s.run('INSERT INTO rooms VALUES(?,?,?,?,?)','other','保留房間','group','active',now());const secret='PURGE_SENTINEL_紫色測試紫_'+id(),mid=message(f.s,secret),keep=message(f.s,'OTHER_ROOM_KEEP','other');
 const eid=event(f.s,'draft');f.s.run('INSERT INTO memory_sources VALUES(?,?)',eid,mid);f.s.run('INSERT INTO memory_candidate_batches VALUES(?,?)','batch',eid);f.s.run('INSERT INTO turns VALUES(?,?,?,?,?,?,?,?,?)','t1','r','c','h','{}','single','complete','[]',now());f.s.run("INSERT INTO model_invocations(id,turn_id,message_id,config,billing_mode,status,started_at) VALUES('mi','t1',?,'{}','mock','complete',?)",mid,now());f.s.run("INSERT INTO events(room_id,type,data,created_at) VALUES('r','x','{}',?)",now());
 await recycle(f);assert.equal((await backupNames(f)).length,1);
 const p=f.r.purgePreview({roomIds:['r']},'owner'),result=await f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner');
 assert.equal(result.purged,1);assert.equal(result.reversible,false);assert.equal(result.messages,1);assert.equal(result.memory,1);
 const names=await backupNames(f);assert.equal(names.length,2);const manifest=JSON.parse(await readFile(join(f.destination,result.backupId,'manifest.json'),'utf8'));assert.equal(manifest.reason,'before-room-purge');
 const copy=new DatabaseSync(join(f.destination,result.backupId,'chatroom.sqlite'),{readOnly:true});try{assert.equal(copy.prepare('SELECT body FROM messages WHERE id=?').get(mid).body,secret,'pre-purge backup keeps the content for recovery')}finally{copy.close()}
 for(const [sql,arg] of [['SELECT COUNT(*) n FROM messages WHERE room_id=?','r'],['SELECT COUNT(*) n FROM memory_events WHERE room_id=?','r'],['SELECT COUNT(*) n FROM turns WHERE room_id=?','r'],['SELECT COUNT(*) n FROM events WHERE room_id=?','r'],['SELECT COUNT(*) n FROM memory_sources WHERE message_id=?',mid],['SELECT COUNT(*) n FROM memory_candidate_batches WHERE event_id=?',eid],['SELECT COUNT(*) n FROM model_invocations WHERE message_id=?',mid],['SELECT COUNT(*) n FROM message_fts WHERE message_id=?',mid]])assert.equal(f.s.one(sql,arg).n,0,sql);
 assert.equal(f.s.one('SELECT body FROM messages WHERE id=?',keep).body,'OTHER_ROOM_KEEP');
 assert.deepEqual({...f.s.one("SELECT status,title FROM rooms WHERE id='r'")},{status:'purged',title:'（已永久清除的房間）'});
 assert.equal(f.s.one("SELECT action FROM room_lifecycle WHERE room_id='r' ORDER BY sequence DESC LIMIT 1").action,'purged');
 assert.throws(()=>f.r.restore({roomId:'r'},'owner'),/SYSTEM_ROOM_INVALID/);assert.ok(!f.r.list().some(x=>x.id==='r'));
 assert.throws(()=>f.r.deletePreview({roomId:'r'},'owner'),/SYSTEM_ROOM_INVALID/);assert.throws(()=>f.r.selection({roomId:'r',mode:'all'}),/SYSTEM_ROOM_INVALID/);
 assert.ok(f.s.one('SELECT COUNT(*) n FROM audit_log WHERE action=?','room_purge').n>=1);
 for(const n of await readdir(f.base))if(n.startsWith('chatroom.sqlite')){const b=await readFile(join(f.base,n));assert.equal(b.includes(Buffer.from(secret)),false,'secure_delete: purged text must not remain in '+n)}
});

test('approved memory or cross-room references block purge; withdrawing approved memory at recycle time allows it',async t=>{
 const f=await fixture(t);await configured(f);message(f.s,'x');event(f.s,'approved');await recycle(f,false);
 assert.throws(()=>f.r.purgePreview({roomIds:['r']},'owner'),/SYSTEM_PURGE_APPROVED_MEMORY/);f.r.restore({roomId:'r'},'owner');await recycle(f,true);
 assert.equal(f.r.purgePreview({roomIds:['r']},'owner').roomCount,1);
 const g=await fixture(t);await configured(g);const mid=message(g.s,'referenced');g.s.run('INSERT INTO rooms VALUES(?,?,?,?,?)','o','他室','group','active',now());const foreign=event(g.s,'draft','o');g.s.run('INSERT INTO memory_sources VALUES(?,?)',foreign,mid);await recycle(g);
 assert.throws(()=>g.r.purgePreview({roomIds:['r']},'owner'),/SYSTEM_PURGE_REFERENCED/);
});

test('a change after preview stops before the backup and before any deletion; missing backup path stops too',async t=>{
 const f=await fixture(t);await configured(f);message(f.s,'x');await recycle(f);const before=(await backupNames(f)).length,p=f.r.purgePreview({roomIds:['r']},'owner');message(f.s,'late write');
 await assert.rejects(f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner'),/SYSTEM_PURGE_CHANGED/);assert.equal((await backupNames(f)).length,before);assert.equal(f.s.one("SELECT COUNT(*) n FROM messages WHERE room_id='r'").n,2);
 const g=await fixture(t);await configured(g);await recycle(g);g.s.run('INSERT INTO system_preferences VALUES(?,?,?)',2,JSON.stringify({backupPath:'',retain:5}),now());const q=g.r.purgePreview({roomIds:['r']},'owner');
 await assert.rejects(g.r.purge({ticketId:q.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner'),/PATH_REQUIRED/);assert.equal(g.s.one("SELECT status FROM rooms WHERE id='r'").status,'deleted');
});

test('deleting selected backups makes a fresh backup first and removes only the selected folders',async t=>{
 const f=await fixture(t);await configured(f);const a=await f.b.backup('owner'),b=await f.b.backup('owner'),c=await f.b.backup('owner');
 let p=await f.b.deletePreview({backupIds:[a.id,b.id]},'owner');assert.equal(p.backupCount,2);assert.equal(p.requiresConfirmation,'DELETE_SELECTED_BACKUPS');assert.ok(p.backups.every(x=>x.valid&&x.reason==='manual'&&x.bytes>0));
 await assert.rejects(f.b.deleteBackups({ticketId:p.ticketId,confirmation:'DELETE_SELECTED_BACKUPS',backupCount:1},'owner'),/CONFIRMATION_REQUIRED/);
 p=await f.b.deletePreview({backupIds:[a.id,b.id]},'owner');await assert.rejects(f.b.deleteBackups({ticketId:p.ticketId,confirmation:'delete',backupCount:2},'owner'),/CONFIRMATION_REQUIRED/);
 await assert.rejects(f.b.restore({ticketId:p.ticketId,backupId:a.id,confirmation:'RESTORE_SYSTEM_BACKUP'},'owner'),/PREVIEW_EXPIRED/,'delete ticket is not a restore ticket');
 const r=await f.b.deleteBackups({ticketId:p.ticketId,confirmation:'DELETE_SELECTED_BACKUPS',backupCount:2},'owner');assert.deepEqual(r.deleted.sort(),[a.id,b.id].sort());assert.deepEqual(r.failed,[]);
 const names=await backupNames(f);assert.ok(!names.includes(a.id)&&!names.includes(b.id));assert.ok(names.includes(c.id));assert.ok(names.includes(r.safetyBackupId));
 const list=await f.b.list();assert.equal(list.count,2);assert.ok(list.backups.every(x=>x.valid));assert.equal(list.backups.find(x=>x.id===r.safetyBackupId).reason,'before-backup-delete');
 assert.equal(f.s.one("SELECT COUNT(*) n FROM audit_log WHERE action='system_backup_delete'").n,2);
});

test('refuses traversal, symlinks and unexpected files; a change after preview deletes nothing and makes no backup',async t=>{
 const f=await fixture(t);await configured(f);const a=await f.b.backup('owner');
 for(const backupIds of [[],['../data'],['chatroom-backup-1'],[a.id,a.id]])await assert.rejects(f.b.deletePreview({backupIds},'owner'),/SYSTEM_BACKUP_INVALID/);
 const fake='chatroom-backup-1700000000000-00000000-0000-4000-8000-000000000000';await symlink(join(f.destination,a.id),join(f.destination,fake),process.platform==='win32'?'junction':'dir');await assert.rejects(f.b.deletePreview({backupIds:[fake]},'owner'),/SYSTEM_BACKUP_INVALID/);await rm(join(f.destination,fake));
 await writeFile(join(f.destination,a.id,'notes.txt'),'user file');await assert.rejects(f.b.deletePreview({backupIds:[a.id]},'owner'),/DELETE_UNEXPECTED/);await rm(join(f.destination,a.id,'notes.txt'));
 const p=await f.b.deletePreview({backupIds:[a.id]},'owner');await writeFile(join(f.destination,a.id,'settings.json'),'[]\n');
 await assert.rejects(f.b.deleteBackups({ticketId:p.ticketId,confirmation:'DELETE_SELECTED_BACKUPS',backupCount:1},'owner'),/SYSTEM_BACKUP_CHANGED/);assert.deepEqual(await backupNames(f),[a.id]);
 const q=await f.b.deletePreview({backupIds:[a.id]},'owner');assert.equal(q.backups[0].valid,false,'tampered backup is shown as unverified but can still be removed');
 const r=await f.b.deleteBackups({ticketId:q.ticketId,confirmation:'DELETE_SELECTED_BACKUPS',backupCount:1},'owner');assert.deepEqual(r.deleted,[a.id]);await assert.rejects(lstat(join(f.destination,a.id)),{code:'ENOENT'});
});

test('HTTP: purged room disappears from the room list; companion device cannot reach purge or backup delete',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));const root=await mkdtemp(join(tmpdir(),'chatroom-b12-http-')),base=join(root,'data'),backupsDir=join(root,'backups');await mkdir(base);await mkdir(backupsDir);
 const f=await createApp({dbFile:join(base,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost'],systemBackupFactory:({store,base:b,appRoot,appVersion})=>new SystemBackups({store,base:b,appRoot,appVersion,supported:true,paths:new LocalPaths({appRoot,dataRoot:b,driveCheck:async()=>{}})})});t.after(async()=>{await f.app.close();await rm(root,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'},post=async(path,payload={})=>{const r=await f.app.inject({method:'POST',url:'/api/system/'+path,headers,payload});assert.equal(r.statusCode,200,path+' '+r.body);return r.json()};
 f.store.run('INSERT INTO rooms VALUES(?,?,?,?,?)','hr','HTTP清除測試','group','active',now());message(f.store,'HTTP body','hr');
 await post('backup-settings-save',{backupPath:backupsDir,retain:5,expectedVersion:0});const d=await post('room-delete-preview',{roomId:'hr'});await post('room-delete',{ticketId:d.ticketId,confirmation:'DELETE_ROOM',roomTitle:'HTTP清除測試'});
 const p=await post('room-purge-preview',{roomIds:['hr']});const done=await post('room-purge',{ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1});assert.equal(done.purged,1);
 const rooms=(await f.app.inject({url:'/api/rooms',headers:{cookie:headers.cookie}})).json();assert.ok(!rooms.some(r=>r.id==='hr'));
 
 assert.equal((await post('room-list')).rooms.some(r=>r.id==='hr'),false);
 const code=await f.app.inject({method:'POST',url:'/api/devices/code',headers,payload:{}}),phone=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:code.json().code,label:'Phone'}}),pc=phone.headers['set-cookie'].split(';')[0];
 for(const path of ['room-purge-preview','room-purge','backup-delete-preview','backup-delete'])assert.equal((await f.app.inject({method:'POST',url:'/api/system/'+path,headers:{...headers,cookie:pc},payload:{}})).statusCode,403,path);
});

test('review fix: same-length edit with restored mtime still changes the fingerprint; nothing is deleted and no backup is made',async t=>{
 const {stat,utimes}=await import('node:fs/promises');const f=await fixture(t);await configured(f);const a=await f.b.backup('owner');
 for(const name of ['settings.json','manifest.json']){
  const file=join(f.destination,a.id,name),before=await readFile(file),T=1700000000;await utimes(file,T,T);const st=await stat(file),p=await f.b.deletePreview({backupIds:[a.id]},'owner');
  const edited=Buffer.from(before);edited[edited.length-2]=edited[edited.length-2]===0x20?0x09:0x20;assert.equal(edited.length,before.length);await writeFile(file,edited);await utimes(file,T,T);
  const st2=await stat(file);assert.equal(st2.size,st.size);assert.equal(st2.mtimeMs,st.mtimeMs,'mtime restored');
  await assert.rejects(f.b.deleteBackups({ticketId:p.ticketId,confirmation:'DELETE_SELECTED_BACKUPS',backupCount:1},'owner'),/SYSTEM_BACKUP_CHANGED/,name);
  assert.deepEqual(await readFile(file),edited,'edited file preserved');assert.deepEqual(await backupNames(f),[a.id],'no deletion and no pre-delete backup');
  await writeFile(file,before);await utimes(file,T,T)}
 const q=await f.b.deletePreview({backupIds:[a.id]},'owner');assert.ok(q.backups[0].valid);
});

test('review fix: WAL cleanup is reported separately; busy or failed cleanup still returns the committed purge',async t=>{
 const f=await fixture(t);await configured(f);const secret='WAL_SENTINEL_'+id();message(f.s,secret);await recycle(f);
 // A second connection holding a read transaction keeps TRUNCATE from finishing (busy).
 const reader=new DatabaseSync(f.dbFile);reader.exec('BEGIN');reader.prepare('SELECT COUNT(*) n FROM messages').get();
 let p=f.r.purgePreview({roomIds:['r']},'owner'),r=await f.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner');
 reader.exec('COMMIT');reader.close();
 assert.equal(r.committed,true);assert.equal(r.purged,1);assert.equal(r.walCleanup.status,'busy');assert.equal(r.walCleanup.attempts,3);
 assert.equal(f.s.one("SELECT status FROM rooms WHERE id='r'").status,'purged','data purge stays committed');
 assert.throws(()=>f.r.purgePreview({roomIds:['r']},'owner'),/SYSTEM_PURGE_INVALID/,'a second run is refused, not repeated');
 assert.deepEqual(await f.r.walCheckpoint(1,0),{status:'complete',attempts:1},'once the reader leaves, cleanup completes');
 // A checkpoint that throws is reported as failed, never as an exception after commit.
 const g=await fixture(t);await configured(g);message(g.s,'x');await recycle(g);const one=g.s.one;g.s.one=(sql,...a)=>{if(/wal_checkpoint/.test(sql))throw Error('disk I/O error');return one(sql,...a)};
 p=g.r.purgePreview({roomIds:['r']},'owner');r=await g.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner');g.s.one=one;
 assert.equal(r.committed,true);assert.deepEqual(r.walCleanup,{status:'failed',attempts:3});assert.equal(g.s.one("SELECT status FROM rooms WHERE id='r'").status,'purged');
 // Happy path reports complete.
 const h=await fixture(t);await configured(h);message(h.s,'y');await recycle(h);p=h.r.purgePreview({roomIds:['r']},'owner');r=await h.r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner');assert.equal(r.walCleanup.status,'complete');
});
