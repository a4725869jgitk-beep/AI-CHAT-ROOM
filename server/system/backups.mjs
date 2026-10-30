import {join,resolve} from 'node:path';
import {DatabaseSync,backup} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {createReadStream,constants} from 'node:fs';
import {mkdir,lstat,readFile,writeFile,rename,readdir,open,copyFile,unlink,rmdir} from 'node:fs/promises';
import {LocalPaths} from './paths.mjs';
import {schemaVersion,SCHEMA_VERSION,regularAncestors} from './schema.mjs';
import {validateOrigins} from '../network-config.mjs';
import {hash,now} from '../store.mjs';
const fail=code=>Object.assign(Error(code),{code}),idPattern=/^chatroom-backup-\d+-[a-f0-9-]{36}$/;
const required=['chatroom.sqlite','personas.json','persona-history.json','settings.json'],allowed=[...required,'network.json'];
async function diskHash(file){const h=createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);return h.digest('hex')}
async function safeFile(file,max=536870912){const s=await lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw fail('SYSTEM_BACKUP_INVALID');return s}
async function durable(file,text){const h=await open(file,'wx',0o600);try{await h.writeFile(text);await h.sync()}finally{await h.close()}}
function integrity(db){if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||schemaVersion(db)!==SCHEMA_VERSION)throw fail('SYSTEM_BACKUP_INVALID')}
export class SystemBackups{
 constructor({store,base,appRoot,paths=new LocalPaths({dataRoot:base,appRoot}),appVersion='unknown',supported=process.platform==='win32'}={}){Object.assign(this,{s:store,base:resolve(base),appRoot:resolve(appRoot),paths,appVersion,supported});this.active=null;this.tickets=new Map()}
 preferences(){const r=this.s.one('SELECT * FROM system_preferences ORDER BY version DESC LIMIT 1');const body=r?JSON.parse(r.body):{backupPath:'',retain:10};if(typeof body.backupPath!=='string'||!Number.isSafeInteger(body.retain)||body.retain<1||body.retain>50)throw fail('SYSTEM_SETTINGS_INVALID');return {version:r?.version||0,...body,supported:this.supported,credentialBackup:false,automaticDeletion:false}}
 async setPreferences({backupPath,retain,expectedVersion},actor){this.requireSupport();if(this.active)throw fail('SYSTEM_BACKUP_BUSY');if(!Number.isSafeInteger(retain)||retain<1||retain>50)throw fail('SYSTEM_SETTINGS_INVALID');const path=await this.paths.validate(backupPath);this.s.transaction(()=>{const old=this.preferences();if(old.version!==expectedVersion)throw fail('SYSTEM_SETTINGS_CONFLICT');this.s.run('INSERT INTO system_preferences VALUES(?,?,?)',old.version+1,JSON.stringify({backupPath:path,retain}),now());this.s.audit(actor,'system_preferences',String(old.version+1))});return this.preferences()}
 requireSupport(){if(!this.supported)throw fail('WINDOWS_LOCAL_PATH_REQUIRED')}
 async exclusive(fn){this.requireSupport();if(this.active)throw fail('SYSTEM_BACKUP_BUSY');let finish;this.active=new Promise(r=>finish=r);try{return await fn()}finally{finish();this.active=null}}
 async network(){const path=join(this.base,'network.json');try{await regularAncestors(this.base);await safeFile(path,65536);const raw=await readFile(path);const p=JSON.parse(raw);if(p.version!==1||!Array.isArray(p.origins)||p.origins.length>16)throw fail('SYSTEM_SETTINGS_INVALID');return Buffer.from(JSON.stringify({version:1,origins:validateOrigins(p.origins)},null,2)+'\n')}catch(e){if(e.code==='ENOENT')return null;throw e}}
 async create(actor,reason='manual'){
  const prefs=this.preferences();if(!prefs.backupPath)throw fail('SYSTEM_BACKUP_PATH_REQUIRED');const root=await this.paths.validate(prefs.backupPath),id='chatroom-backup-'+Date.now()+'-'+randomUUID(),folder=join(root,'.pending-'+id),final=join(root,id);await mkdir(folder,{mode:0o700});
  const network=await this.network(),dbFile=join(folder,'chatroom.sqlite');const reserve=await open(dbFile,'wx',0o600);await reserve.close();await this.s.backup(dbFile);
  const db=new DatabaseSync(dbFile);try{
   db.exec('PRAGMA trusted_schema=OFF; DELETE FROM devices; PRAGMA journal_mode=DELETE;');if(db.prepare("SELECT name FROM sqlite_master WHERE name='host_identity'").get())db.exec('DELETE FROM host_identity');integrity(db);
   const personas=db.prepare('SELECT id,persona FROM characters').all(),history=db.prepare('SELECT * FROM persona_versions ORDER BY character_id,version').all(),settings=db.prepare('SELECT * FROM system_preferences ORDER BY version').all();
   await durable(join(folder,'personas.json'),JSON.stringify({format:'chatroom-personas',version:1,personas},null,2)+'\n');await durable(join(folder,'persona-history.json'),JSON.stringify(history,null,2)+'\n');await durable(join(folder,'settings.json'),JSON.stringify(settings,null,2)+'\n');
  }finally{db.close()}
  const after=await this.network();if((network?hash(network.toString()):null)!==(after?hash(after.toString()):null))throw fail('SYSTEM_SETTINGS_CONFLICT');if(network)await durable(join(folder,'network.json'),network);
  const files=[];for(const name of network?allowed:required){const file=join(folder,name),s=await safeFile(file);files.push({name,bytes:s.size,sha256:await diskHash(file)})}
  const manifest={format:'chatroom-system-backup',version:1,id,createdAt:now(),appVersion:this.appVersion,schema:SCHEMA_VERSION,reason,credentialsIncluded:false,sessionsIncluded:false,files};await durable(join(folder,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  // The allowlisted SQLite copy excludes paired sessions; no credential directory is traversed.
  await this.validateFolder(folder,id);await this.paths.validate(root);await rename(folder,final);this.s.audit(actor,'system_backup',id);return {id,folder:final,manifest,networkRequest:false};
 }
 async backup(actor){return this.exclusive(()=>this.create(actor))}
 async validateFolder(folder,id){
  await regularAncestors(folder);await safeFile(join(folder,'manifest.json'),65536);let m;try{m=JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'))}catch{throw fail('SYSTEM_BACKUP_INVALID')}
  if(m.format!=='chatroom-system-backup'||m.version!==1||m.id!==id||!idPattern.test(id)||m.schema!==SCHEMA_VERSION||m.credentialsIncluded!==false||m.sessionsIncluded!==false||!Array.isArray(m.files)||m.files.length<4||m.files.length>5||new Set(m.files.map(f=>f.name)).size!==m.files.length||required.some(n=>!m.files.some(f=>f.name===n))||m.files.some(f=>!allowed.includes(f.name)||!/^[a-f0-9]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<0))throw fail('SYSTEM_BACKUP_INVALID');
  const names=await readdir(folder);if(names.some(n=>n!=='manifest.json'&&!m.files.some(f=>f.name===n)))throw fail('SYSTEM_BACKUP_INVALID');for(const f of m.files){const path=join(folder,f.name),s=await safeFile(path);if(s.size!==f.bytes||await diskHash(path)!==f.sha256)throw fail('SYSTEM_BACKUP_HASH_MISMATCH')}
  const db=new DatabaseSync(join(folder,'chatroom.sqlite'),{readOnly:true});try{integrity(db);if(db.prepare("SELECT name FROM sqlite_master WHERE name='host_identity'").get()&&db.prepare('SELECT COUNT(*) AS n FROM host_identity').get().n!==0)throw fail('SYSTEM_BACKUP_INVALID');if(db.prepare('SELECT COUNT(*) AS n FROM devices').get().n!==0)throw fail('SYSTEM_BACKUP_INVALID')}finally{db.close()}return m;
 }
 async list(){this.requireSupport();const prefs=this.preferences();if(!prefs.backupPath)return {backups:[],pending:[],count:0,bytes:0,retain:prefs.retain,overLimit:false};const root=await this.paths.validate(prefs.backupPath),names=await readdir(root);if(names.length>2000)throw fail('SYSTEM_BACKUP_LIMIT');const backups=[],pending=[];let bytes=0;
  for(const id of names){if(id.startsWith('.pending-chatroom-backup-')){pending.push(id);continue}if(!idPattern.test(id))continue;try{const m=await this.validateFolder(join(root,id),id),size=m.files.reduce((sum,f)=>sum+f.bytes,0);bytes+=size;backups.push({id,createdAt:m.createdAt,bytes:size,valid:true,reason:m.reason})}catch(e){backups.push({id,valid:false,code:e.code||'SYSTEM_BACKUP_INVALID',bytes:0})}}
  backups.sort((a,b)=>b.id.localeCompare(a.id));return {backups:backups.map((b,i)=>({...b,recent:i<prefs.retain})),pending,count:backups.length,bytes,retain:prefs.retain,overLimit:backups.length>prefs.retain,automaticDeletion:false};
 }
 async restorePreview({backupId,destination},actor){this.requireSupport();if(!idPattern.test(backupId||''))throw fail('SYSTEM_BACKUP_INVALID');const root=await this.paths.validate(this.preferences().backupPath),folder=join(root,backupId),manifest=await this.validateFolder(folder,backupId),target=await this.paths.validate(destination,{newFolder:true,additionalProtected:[root]});
  for(const [id,t] of this.tickets)if(t.expires<Date.now())this.tickets.delete(id);if(this.tickets.size>=16)throw fail('SYSTEM_BACKUP_BUSY');const ticketId=randomUUID(),expires=Date.now()+300000;this.tickets.set(ticketId,{actor,root,folder,backupId,target,manifestHash:hash(manifest),expires});return {ticketId,backupId,destination:target,createdAt:manifest.createdAt,files:manifest.files.map(f=>({name:f.name,bytes:f.bytes})),expiresAt:new Date(expires).toISOString(),credentialsIncluded:false,requiresConfirmation:'RESTORE_SYSTEM_BACKUP'};
 }
 async restore({ticketId,backupId,confirmation},actor){if(confirmation!=='RESTORE_SYSTEM_BACKUP')throw fail('SYSTEM_RESTORE_CONFIRMATION_REQUIRED');return this.exclusive(async()=>{const t=this.tickets.get(ticketId);if(!t||t.kind==='delete'||t.actor!==actor||t.expires<Date.now()||t.backupId!==backupId)throw fail('SYSTEM_RESTORE_PREVIEW_EXPIRED');this.tickets.delete(ticketId);
   if(await this.paths.validate(this.preferences().backupPath)!==t.root)throw fail('SYSTEM_SETTINGS_CONFLICT');const m=await this.validateFolder(t.folder,t.backupId);if(hash(m)!==t.manifestHash)throw fail('SYSTEM_BACKUP_HASH_MISMATCH');await this.paths.validate(t.target,{newFolder:true,additionalProtected:[t.root]});
   const safety=await this.create(actor,'before-restore');await this.validateFolder(t.folder,t.backupId);await this.paths.validate(t.target,{newFolder:true,additionalProtected:[t.root]});await mkdir(t.target,{mode:0o700});
   await durable(join(t.target,'restore-pending.json'),JSON.stringify({version:1,backupId,safetyBackupId:safety.id,at:now()})+'\n');await copyFile(join(t.folder,'chatroom.sqlite'),join(t.target,'chatroom.sqlite'),constants.COPYFILE_EXCL);if(await diskHash(join(t.target,'chatroom.sqlite'))!==m.files.find(f=>f.name==='chatroom.sqlite').sha256)throw fail('SYSTEM_BACKUP_HASH_MISMATCH');
   const db=new DatabaseSync(join(t.target,'chatroom.sqlite'));try{db.exec('PRAGMA trusted_schema=OFF; DELETE FROM devices;');if(db.prepare("SELECT name FROM sqlite_master WHERE name='host_identity'").get())db.exec('DELETE FROM host_identity');integrity(db)}finally{db.close()}
   for(const name of ['personas.json','persona-history.json','settings.json'])await durable(join(t.target,'restored-'+name),await readFile(join(t.folder,name)));
   if(m.files.some(f=>f.name==='network.json'))await durable(join(t.target,'network.saved-for-review.json'),await readFile(join(t.folder,'network.json')));
   const instructions=['1. 保留現有主機視窗，確認下方完成訊息與安全備份位置。','2. 在目前主機視窗 Ctrl+C，若詢問終止批次工作輸入Y，確認主機停止。','3. 在新版 ai-chatroom 目錄開 PowerShell，執行：',"$env:CHATROOM_DATA = '"+t.target.replaceAll("'","''")+"'",'.\\Start.cmd','4. App 視窗會自動配對（舊的配對不會被還原）。API key 不在備份裡：用 Setup-Providers.cmd 重新輸入。','5. network.saved-for-review.json僅供核對，私人HTTPS來源未自動啟用；先本機驗資料。','6. 需要回原資料時先停主機，再把 CHATROOM_DATA 設回原路徑；不要覆蓋任一資料夾。'];
   await durable(join(t.target,'restore-completed.json'),JSON.stringify({version:1,backupId,safetyBackupId:safety.id,at:now()},null,2)+'\n');
   this.s.audit(actor,'system_restore_prepared',backupId);return {restored:true,destination:t.target,safetyBackup:safety.folder,instructions,activated:false,credentialsIncluded:false,networkRequest:false};
  });
 }
 // #13 Delete selected backups. Owner-only (route), typed confirmation + count,
 // preview-bound fingerprint over every file's name, size, mtime and SHA-256 of
 // its actual bytes (manifest included, also for damaged backups), a fresh backup first, and only known backup files
 // are unlinked one by one (manifest first) before rmdir: never a recursive delete.
 async deletable(root,id){if(!idPattern.test(id||''))throw fail('SYSTEM_BACKUP_INVALID');const folder=join(root,id);let st;try{await regularAncestors(folder);st=await lstat(folder)}catch{throw fail('SYSTEM_BACKUP_INVALID')}if(!st.isDirectory()||st.isSymbolicLink())throw fail('SYSTEM_BACKUP_INVALID');
  const entries=await readdir(folder,{withFileTypes:true});if(entries.length>allowed.length+1)throw fail('SYSTEM_BACKUP_DELETE_UNEXPECTED');const files=[];
  for(const e of entries){if(!e.isFile()||!(e.name==='manifest.json'||allowed.includes(e.name)))throw fail('SYSTEM_BACKUP_DELETE_UNEXPECTED');const f=await lstat(join(folder,e.name));if(!f.isFile()||f.isSymbolicLink())throw fail('SYSTEM_BACKUP_DELETE_UNEXPECTED');files.push({name:e.name,bytes:f.size,mtime:f.mtimeMs,sha256:await diskHash(join(folder,e.name))})}
  files.sort((a,b)=>a.name.localeCompare(b.name));let manifest=null,valid=true;try{manifest=await this.validateFolder(folder,id)}catch{valid=false;try{manifest=JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'))}catch{}}
  return {id,folder,files,valid,reason:typeof manifest?.reason==='string'?manifest.reason:'unknown',createdAt:typeof manifest?.createdAt==='string'?manifest.createdAt:null,bytes:files.reduce((n,f)=>n+f.bytes,0)}}
 async deletePreview({backupIds},actor){this.requireSupport();if(!Array.isArray(backupIds)||!backupIds.length||backupIds.length>50||new Set(backupIds).size!==backupIds.length)throw fail('SYSTEM_BACKUP_INVALID');
  const prefs=this.preferences();if(!prefs.backupPath)throw fail('SYSTEM_BACKUP_PATH_REQUIRED');const root=await this.paths.validate(prefs.backupPath),items=[];for(const id of backupIds)items.push(await this.deletable(root,id));
  for(const [k,t] of this.tickets)if(t.expires<Date.now())this.tickets.delete(k);if(this.tickets.size>=16)throw fail('SYSTEM_BACKUP_BUSY');const ticketId=randomUUID(),expires=Date.now()+300000;
  this.tickets.set(ticketId,{kind:'delete',actor,root,ids:[...backupIds],fingerprint:hash(items.map(i=>[i.id,i.files])),expires});
  return {ticketId,backups:items.map(({folder,files,...i})=>({...i,safetyKind:['before-room-delete','before-room-purge','before-restore','before-backup-delete'].includes(i.reason)})),backupCount:items.length,bytes:items.reduce((n,i)=>n+i.bytes,0),expiresAt:new Date(expires).toISOString(),requiresConfirmation:'DELETE_SELECTED_BACKUPS',backupFirst:true,reversible:false,networkRequest:false}}
 async deleteBackups({ticketId,confirmation,backupCount},actor){if(confirmation!=='DELETE_SELECTED_BACKUPS')throw fail('SYSTEM_BACKUP_DELETE_CONFIRMATION_REQUIRED');
  return this.exclusive(async()=>{const t=this.tickets.get(ticketId);if(!t||t.kind!=='delete'||t.actor!==actor||t.expires<Date.now())throw fail('SYSTEM_BACKUP_DELETE_PREVIEW_EXPIRED');this.tickets.delete(ticketId);if(backupCount!==t.ids.length)throw fail('SYSTEM_BACKUP_DELETE_CONFIRMATION_REQUIRED');
   if(await this.paths.validate(this.preferences().backupPath)!==t.root)throw fail('SYSTEM_SETTINGS_CONFLICT');
   const check=async()=>{const items=[];for(const id of t.ids)items.push(await this.deletable(t.root,id));if(hash(items.map(i=>[i.id,i.files]))!==t.fingerprint)throw fail('SYSTEM_BACKUP_CHANGED');return items};
   await check();const safety=await this.create(actor,'before-backup-delete');const items=await check(),deleted=[],failed=[];
   for(const item of items){try{for(const f of [...item.files].sort((a,b)=>(b.name==='manifest.json')-(a.name==='manifest.json')))await unlink(join(item.folder,f.name));await rmdir(item.folder);deleted.push(item.id);this.s.audit(actor,'system_backup_delete',item.id)}catch(e){failed.push({id:item.id,code:e.code==='ENOENT'?'SYSTEM_BACKUP_CHANGED':'SYSTEM_BACKUP_DELETE_FAILED'})}}
   return {deleted,failed,safetyBackup:safety.folder,safetyBackupId:safety.id,reversible:false,networkRequest:false}})}
 async close(){await this.active}
}
