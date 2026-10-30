import {schemaVersion,SCHEMA_VERSION,migrationPlan,migrateBackup} from './system/schema.mjs';
import {createServer} from 'node:net';
import {askConfirmation,StartupStop,stopStartup} from './startup-prompt.mjs';
import {createApp} from './app.mjs';
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DatabaseSync,backup} from 'node:sqlite';
import {loadNetworkConfig} from './network-config.mjs';
import {maybeOpenAppWindow} from './app-window.mjs';
import {randomBytes} from 'node:crypto';
// expected refusals print one line and exit non-zero; no stack trace.
const refuse=(message,code=1)=>stopStartup(new StartupStop(message,code));
const data=resolve(process.env.CHATROOM_DATA||'data');mkdirSync(data,{recursive:true,mode:0o700});
if(existsSync(resolve(data,'restore-pending.json'))){let p,c;try{p=JSON.parse(readFileSync(resolve(data,'restore-pending.json'),'utf8'));c=JSON.parse(readFileSync(resolve(data,'restore-completed.json'),'utf8'))}catch{refuse('Restore incomplete: preserve new folder; do not start this data directory')}if(p.version!==1||c.version!==1||p.backupId!==c.backupId||p.safetyBackupId!==c.safetyBackupId)refuse('Restore incomplete: preserve new folder; do not start this data directory')}
const host=process.env.CHATROOM_HOST||'127.0.0.1',port=Number(process.env.CHATROOM_PORT||4327);
if(host!=='127.0.0.1'&&host!=='localhost')refuse('請透過私人 HTTPS 代理連線；後端只允許綁定 loopback');

// Reserve the listening port before any schema/data mutation; an old host must be stopped first.
const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',e=>reject(Error(e.code==='EADDRINUSE'?'主機連接埠正在使用；請先停止舊版，資料未升級。':'無法保留本機連接埠；資料未升級。')));reservation.listen({host,port,exclusive:true},resolve)}).catch(e=>refuse(e.message));
const probe=new DatabaseSync(':memory:');probe.exec('CREATE VIRTUAL TABLE probe USING fts5(body)');probe.close();
const dbFile=resolve(data,'chatroom.sqlite');
// AI聊天室 0.1.0–0.1.2 named the database institute.sqlite. Copy it once (online backup API, WAL-safe);
// the old file is left exactly as it was.
const legacyDb=resolve(data,'institute.sqlite');
if(!existsSync(dbFile)&&existsSync(legacyDb)){const old=new DatabaseSync(legacyDb,{readOnly:true});try{await backup(old,dbFile)}finally{old.close()}console.log('已把 0.1.x 的資料庫複製成 chatroom.sqlite；原本的 institute.sqlite 保留未動。')}
if(existsSync(dbFile)){
 const previous=new DatabaseSync(dbFile,{readOnly:true});let version;try{version=schemaVersion(previous)}finally{previous.close()}
 if(version>SCHEMA_VERSION)refuse('Unsupported future schema: stop before modifying data');
 if(version<SCHEMA_VERSION){const plan=migrationPlan(dbFile);console.log('資料庫需要升級到新的結構（版本 '+version+' → '+SCHEMA_VERSION+'）。升級後舊版程式無法再開啟這份資料。\n資料位置：'+data+'\n升級前會先備份到：'+plan.backupFile+'\n要用舊版時，請從這份備份還原到新的資料夾（見 docs/TROUBLESHOOTING.md）。');
 let accepted=process.argv.includes('--accept-schema-upgrade');if(!accepted)accepted=await askConfirmation({question:'輸入 MIGRATE_SCHEMA 才備份並升級；Enter 取消：',expected:'MIGRATE_SCHEMA'});if(!accepted){console.log('未升級，可用舊版開啟；資料庫內容未變更。');await new Promise(r=>reservation.close(r));process.exit(2)}await migrateBackup(plan);console.log('PASS 遷移前備份已驗證：'+plan.backupFile);
 }
}

const network=loadNetworkConfig({data,port,envOrigins:process.env.CHATROOM_ORIGINS});
const origins=network.origins;
// Per-run token for the local AI agent CLI (Agent.cmd). CHATROOM_AGENT_ACCESS=0 turns it off.
const agentToken=process.env.CHATROOM_AGENT_ACCESS==='0'?null:randomBytes(32).toString('hex');
const {app,pairCode}=await createApp({agentToken,dbFile,origins});
writeFileSync(resolve(data,'pairing-code.txt'),pairCode,{mode:0o600});
writeFileSync(resolve(data,'agent-token.txt'),agentToken?JSON.stringify({token:agentToken,port,pid:process.pid,launchedBy:process.env.CHATROOM_LAUNCHED_BY==='agent'?'agent':'user',startedAt:new Date().toISOString()}):JSON.stringify({disabled:true}),{mode:0o600});
let closing=false;for(const sig of ['SIGINT','SIGTERM'])process.on(sig,async()=>{if(closing)return;closing=true;await app.close();process.exit(0)});
await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));await app.listen({host,port});console.log(`AI聊天室： http://${host}:${port}\n單次主機配對碼：${resolve(data,'pairing-code.txt')}（十分鐘有效）`);

console.log(network.source==='saved-new'?`來源設定已保存：${network.file}`:network.source==='saved'?`已讀取保存的來源設定：${network.file}`:network.source==='environment'?'本次使用 CHATROOM_ORIGINS 來源設定':'使用本機預設來源設定');
if(network.temporaryOverride)console.warn('本次環境設定與保存內容不同；僅本次生效，未覆寫 network.json。');
// The host's own App window pairs itself with this run's one-time code (owner pairing is loopback-only anyway).
maybeOpenAppWindow(`http://${host}:${port}/#pair=${pairCode}`);
