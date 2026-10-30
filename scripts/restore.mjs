import {DatabaseSync,backup} from 'node:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const source=process.argv[2]&&resolve(process.argv[2]),folder=process.argv[3]&&resolve(process.argv[3]);
if(!source||!existsSync(source)||!folder||existsSync(folder))throw Error('Usage: node scripts/restore.mjs BACKUP NEW_DATA_FOLDER; refuses existing destination');
const db=new DatabaseSync(source,{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Corrupt backup');mkdirSync(folder,{recursive:false,mode:0o700});await backup(db,resolve(folder,'chatroom.sqlite'));console.log('Restored into a NEW folder. Stop server, then choose this folder using CHATROOM_DATA.')}finally{db.close()}
