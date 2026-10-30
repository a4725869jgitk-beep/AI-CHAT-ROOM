import {DatabaseSync,backup} from 'node:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const source=resolve(process.argv[2]||'data/chatroom.sqlite'),target=process.argv[3]&&resolve(process.argv[3]);
if(!target||!existsSync(source)||existsSync(target))throw Error('Usage: node scripts/backup.mjs SOURCE NEW_TARGET; source must exist and target must be new');
mkdirSync(dirname(target),{recursive:true});const db=new DatabaseSync(source,{readOnly:true});try{await backup(db,target);const check=new DatabaseSync(target,{readOnly:true});try{if(check.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Backup integrity failure')}finally{check.close()}console.log('Consistent SQLite backup created; preserve it as private data.')}finally{db.close()}
