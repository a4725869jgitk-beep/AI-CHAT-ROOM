import {schemaVersion,SCHEMA_VERSION} from './system/schema.mjs';
import {DatabaseSync, backup} from 'node:sqlite';
import {randomUUID, createHash} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export const id=()=>randomUUID(), now=()=>new Date().toISOString();
export function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v)}
export const hash=v=>'sha256:'+createHash('sha256').update(typeof v==='string'?v:canonical(v)).digest('hex');
// Fresh installs start with NO members: the owner adds them in 「成員」.
// The automated test suite (node --test sets NODE_TEST_CONTEXT) runs against six neutral fixture members.
export const TEST_MEMBERS=Object.freeze([['blue','🔵','測試藍','OpenAI'],['claude','🟢','測試綠','Anthropic'],['deepseek','🟡','測試黃','DeepSeek'],['gemini','🟣','測試紫','Gemini'],['qwen','🟠','測試橙','Qwen'],['grok','⚫','測試黑','xAI']]);
export const seedMembers=()=>process.env.NODE_TEST_CONTEXT?TEST_MEMBERS:[];
export const members=seedMembers();
// Live member directory (members are user-defined, so always read the database).
export const memberRows=s=>s.all('SELECT id,marker,name FROM characters ORDER BY rowid').map(c=>[c.id,c.marker,c.name]);
export const DEFAULT_APP_NAME='AI聊天室';
export const appName=s=>s.one('SELECT name FROM app_profile WHERE singleton=1')?.name||DEFAULT_APP_NAME;
export const memberExists=(s,id)=>typeof id==='string'&&!!s.one('SELECT id FROM characters WHERE id=?',id);
export function openStore(file){
 if(file!==':memory:')mkdirSync(dirname(file),{recursive:true});
 const db=new DatabaseSync(file);if(schemaVersion(db)>SCHEMA_VERSION){db.close();throw Error('Unsupported future schema: stop before modifying data')} db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 // 0.1.3: the chat-selection batch table was renamed; carry rows over from 0.1.0–0.1.2 databases.
 if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bridge_candidate_batches'").get()&&!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_candidate_batches'").get())db.exec('ALTER TABLE bridge_candidate_batches RENAME TO memory_candidate_batches');
 db.exec(`CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,title TEXT NOT NULL,type TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS characters(id TEXT PRIMARY KEY,marker TEXT NOT NULL,name TEXT NOT NULL,provider_label TEXT NOT NULL,persona TEXT NOT NULL,persona_version INTEGER NOT NULL DEFAULT 1,config TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,room_id TEXT REFERENCES rooms(id),turn_id TEXT,attempt_id TEXT,character_id TEXT REFERENCES characters(id),author_type TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,visible INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,config TEXT,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS messages_room ON messages(room_id,seq);
 CREATE VIRTUAL TABLE IF NOT EXISTS message_fts USING fts5(message_id UNINDEXED,body);
 CREATE TRIGGER IF NOT EXISTS message_fts_insert AFTER INSERT ON messages BEGIN INSERT INTO message_fts VALUES(new.id,new.body); END;
 CREATE TRIGGER IF NOT EXISTS message_fts_update AFTER UPDATE OF body,deleted ON messages BEGIN DELETE FROM message_fts WHERE message_id=old.id; INSERT INTO message_fts VALUES(new.id,CASE WHEN new.deleted=1 THEN '' ELSE new.body END); END;
 CREATE TABLE IF NOT EXISTS turns(id TEXT PRIMARY KEY,room_id TEXT REFERENCES rooms(id),client_msg_id TEXT NOT NULL,request_hash TEXT NOT NULL,context TEXT NOT NULL,mode TEXT NOT NULL,status TEXT NOT NULL,participants TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(room_id,client_msg_id));
 CREATE TABLE IF NOT EXISTS model_invocations(id TEXT PRIMARY KEY,turn_id TEXT REFERENCES turns(id),message_id TEXT REFERENCES messages(id),character_id TEXT,config TEXT NOT NULL,billing_mode TEXT NOT NULL,status TEXT NOT NULL,error_code TEXT,started_at TEXT NOT NULL,finished_at TEXT);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,room_id TEXT REFERENCES rooms(id),type TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS memory_events(id TEXT PRIMARY KEY,room_id TEXT REFERENCES rooms(id),title TEXT NOT NULL,detail TEXT NOT NULL,category TEXT NOT NULL,approval_status TEXT NOT NULL,export_allowed INTEGER NOT NULL DEFAULT 0,model_allowed INTEGER NOT NULL DEFAULT 0,supersedes TEXT REFERENCES memory_events(id),created_at TEXT NOT NULL,approved_at TEXT);
 CREATE TABLE IF NOT EXISTS memory_sources(event_id TEXT REFERENCES memory_events(id),message_id TEXT REFERENCES messages(id),PRIMARY KEY(event_id,message_id));
 CREATE TABLE IF NOT EXISTS snapshots(sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,body_json TEXT NOT NULL,content_hash TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS snapshot_immutable BEFORE UPDATE ON snapshots BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
 CREATE TRIGGER IF NOT EXISTS snapshot_no_delete BEFORE DELETE ON snapshots BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
 CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,label TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,role TEXT NOT NULL,expires_at TEXT NOT NULL,revoked_at TEXT,last_seen_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS audit_log(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,object_id TEXT,result TEXT NOT NULL,at TEXT NOT NULL);`);
 const run=(sql,...args)=>db.prepare(sql).run(...args), one=(sql,...args)=>db.prepare(sql).get(...args), all=(sql,...args)=>db.prepare(sql).all(...args);
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}};
 for(const [mid,marker,name,provider] of members)run('INSERT OR IGNORE INTO characters(id,marker,name,provider_label,persona,config) VALUES(?,?,?,?,?,?)',mid,marker,name,provider,`你是${name}。僅代表自己的角色發言。`,JSON.stringify({provider:'mock',model:'mock-calm',effort:'normal',billingMode:'mock'}));
 run('INSERT OR IGNORE INTO migrations VALUES(1,?)',now());
 db.exec('CREATE TABLE IF NOT EXISTS app_profile(singleton INTEGER PRIMARY KEY CHECK(singleton=1),name TEXT NOT NULL,at TEXT NOT NULL)');
 if(!all('PRAGMA table_info(characters)').some(c=>c.name==='archived'))db.exec('ALTER TABLE characters ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
 if(!all('PRAGMA table_info(messages)').some(c=>c.name==='revision')){db.exec('ALTER TABLE messages ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');run('INSERT OR IGNORE INTO migrations VALUES(2,?)',now())}
 if(!all('PRAGMA table_info(model_invocations)').some(c=>c.name==='usage')){db.exec('ALTER TABLE model_invocations ADD COLUMN usage TEXT');run('INSERT OR IGNORE INTO migrations VALUES(3,?)',now())}
 db.exec(`CREATE TABLE IF NOT EXISTS persona_versions(character_id TEXT NOT NULL REFERENCES characters(id),version INTEGER NOT NULL,persona TEXT NOT NULL,source TEXT NOT NULL,source_name TEXT NOT NULL,at TEXT NOT NULL,restore_of INTEGER,PRIMARY KEY(character_id,version));
 CREATE TRIGGER IF NOT EXISTS persona_versions_immutable_update BEFORE UPDATE ON persona_versions BEGIN SELECT RAISE(ABORT,'immutable persona history'); END;
 CREATE TRIGGER IF NOT EXISTS persona_versions_immutable_delete BEFORE DELETE ON persona_versions BEGIN SELECT RAISE(ABORT,'immutable persona history'); END;
 CREATE TABLE IF NOT EXISTS system_preferences(version INTEGER PRIMARY KEY,body TEXT NOT NULL,at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS memory_candidate_batches(batch_id TEXT NOT NULL,event_id TEXT NOT NULL UNIQUE REFERENCES memory_events(id),PRIMARY KEY(batch_id,event_id));
 CREATE TABLE IF NOT EXISTS room_lifecycle(sequence INTEGER PRIMARY KEY AUTOINCREMENT,room_id TEXT NOT NULL,action TEXT NOT NULL,body TEXT NOT NULL,at TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS room_lifecycle_immutable_update BEFORE UPDATE ON room_lifecycle BEGIN SELECT RAISE(ABORT,'immutable room history'); END;
 CREATE TRIGGER IF NOT EXISTS room_lifecycle_immutable_delete BEFORE DELETE ON room_lifecycle BEGIN SELECT RAISE(ABORT,'immutable room history'); END;`);
 transaction(()=>{for(const c of all('SELECT id,persona,persona_version FROM characters'))run('INSERT OR IGNORE INTO persona_versions VALUES(?,?,?,?,?,?,NULL)',c.id,c.persona_version,c.persona,'baseline','既有角色設定',now());run('INSERT OR IGNORE INTO migrations VALUES(4,?)',now())});
 const audit=(actor,action,object,result='ok')=>run('INSERT INTO audit_log VALUES(?,?,?,?,?,?)',id(),actor,action,object,result,now());
 const event=(room,type,data)=>run('INSERT INTO events(room_id,type,data,created_at) VALUES(?,?,?,?)',room,type,JSON.stringify(data),now());
 // A killed process never silently retries a model call.
 transaction(()=>{for(const t of all("SELECT * FROM turns WHERE status='running'")){run("UPDATE turns SET status='interrupted' WHERE id=?",t.id);run("UPDATE messages SET status='interrupted',visible=1 WHERE turn_id=? AND status='streaming'",t.id);run("UPDATE model_invocations SET status='interrupted',error_code='HOST_RESTART',usage=NULL,finished_at=? WHERE turn_id=? AND status='running'",now(),t.id);run('UPDATE messages SET visible=1 WHERE turn_id=?',t.id);event(t.room_id,'refresh',{turnId:t.id,status:'interrupted'})}});
 return {db,run,one,all,transaction,audit,event,backup:path=>backup(db,path)};
}
