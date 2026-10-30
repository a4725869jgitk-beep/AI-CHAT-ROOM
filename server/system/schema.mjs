import {createReadStream} from 'node:fs';
import {DatabaseSync,backup} from 'node:sqlite';
import {join,dirname,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {lstat,mkdir,open,readFile} from 'node:fs/promises';
export const SCHEMA_VERSION=4;
export function schemaVersion(db){return db.prepare("SELECT name FROM sqlite_master WHERE name='migrations'").get()?Number(db.prepare('SELECT MAX(version) AS v FROM migrations').get().v)||0:0}
export async function regularAncestors(path,{lastMayBeMissing=false}={}){
 const parents=[];for(let p=resolve(path);;p=dirname(p)){parents.push(p);if(dirname(p)===p)break}
 for(const p of parents.reverse()){try{const s=await lstat(p);if(s.isSymbolicLink()||!s.isDirectory())throw Object.assign(Error('UNSAFE_PATH'),{code:'SYSTEM_PATH_UNSAFE'})}catch(e){if(lastMayBeMissing&&e.code==='ENOENT')continue;throw e}}
}
export function migrationPlan(file){return {file:resolve(file),backupFile:join(dirname(dirname(resolve(file))),'pre-migration','before-upgrade-'+Date.now()+'-'+randomUUID()+'.sqlite')}}
export async function migrateBackup(plan){
 const s=await lstat(plan.file);if(!s.isFile()||s.isSymbolicLink())throw Error('Unsafe migration source');await regularAncestors(dirname(plan.file));await regularAncestors(dirname(plan.backupFile),{lastMayBeMissing:true});await mkdir(dirname(plan.backupFile),{recursive:true,mode:0o700});
 const reserve=await open(plan.backupFile,'wx',0o600);await reserve.close();const source=new DatabaseSync(plan.file,{readOnly:true});try{await backup(source,plan.backupFile)}finally{source.close()}
 const copy=new DatabaseSync(plan.backupFile);try{copy.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE;');if(copy.prepare("SELECT name FROM sqlite_master WHERE name='devices'").get())copy.exec('DELETE FROM devices');if(copy.prepare("SELECT name FROM sqlite_master WHERE name='host_identity'").get())copy.exec('DELETE FROM host_identity');if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Migration backup integrity failure')}finally{copy.close()}
 const sum=createHash('sha256');for await(const chunk of createReadStream(plan.backupFile))sum.update(chunk);const digest=sum.digest('hex'),h=await open(plan.backupFile+'.sha256','wx',0o600);try{await h.writeFile(digest+'\n');await h.sync()}finally{await h.close()}const manifest=await open(plan.backupFile+'.manifest.json','wx',0o600);try{await manifest.writeFile(JSON.stringify({version:1,kind:'pre-migration',sourceSchema:'preserved',credentialsIncluded:false,sessionsIncluded:false,sha256:digest})+'\n');await manifest.sync()}finally{await manifest.close()}return plan.backupFile;
}
