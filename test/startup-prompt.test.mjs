import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {askConfirmation,StartupStop,stopStartup} from '../server/startup-prompt.mjs';

const ask=input=>{const i=new PassThrough(),o=new PassThrough();o.resume();const p=askConfirmation({input:i,output:o,question:'Q: ',expected:'MIGRATE_SCHEMA'});input(i);return p};
const stack=/\n\s+at |ABORT_ERR|Node\.js v/;

test('confirmation is true only for the token after trimming surrounding whitespace (case-sensitive); Enter, wrong token and EOF cancel without rejecting',async()=>{
 assert.equal(await ask(i=>i.write('MIGRATE_SCHEMA\n')),true);
 assert.equal(await ask(i=>i.write('  MIGRATE_SCHEMA \r\n')),true);
 assert.equal(await ask(i=>i.write('\n')),false);
 assert.equal(await ask(i=>i.write('migrate_schema_4\n')),false);
 assert.equal(await ask(i=>i.end()),false);
 // Ctrl+C / Ctrl+D on a real console were checked by pty: exit 2, no ABORT_ERR stack.
});

test('stopStartup prints one line with the stop code and rethrows unexpected errors untouched',()=>{
 let out='',code;stopStartup(new StartupStop('只印一行',3),{stderr:{write:s=>out+=s},exit:c=>{code=c}});assert.equal(out,'只印一行\n');assert.equal(code,3);
 const bug=TypeError('real bug');assert.throws(()=>stopStartup(bug,{stderr:{write(){}},exit(){}}),e=>e===bug);
});

async function legacyData(t){const {openStore}=await import('../server/store.mjs');const root=await mkdtemp(join(tmpdir(),'chatroom-cancel-17-')),dir=join(root,'data'),file=join(dir,'chatroom.sqlite');t.after(()=>rm(root,{recursive:true,force:true}));const s=openStore(file);s.run('DELETE FROM migrations WHERE version=4');s.db.close();return {root,dir,file}}
function run(dir,stdin,extra={}){const child=spawn(process.execPath,['server/start.mjs'],{env:{...process.env,CHATROOM_DATA:dir,CHATROOM_PORT:'0',CHATROOM_PROTOCOL_LAB:'0',...extra},stdio:['pipe','pipe','pipe']});let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);stdin(child.stdin);const timer=setTimeout(()=>child.kill('SIGKILL'),15000);return new Promise(r=>child.once('exit',(code,signal)=>{clearTimeout(timer);r({code,signal,out,err})}))}

test('Start cancel by Enter or closed stdin prints one explanation, exits 2 without stack, and creates no backup',async t=>{
 const {root,dir,file}=await legacyData(t),before=await readFile(file);
 for(const feed of [s=>s.end('\n'),s=>s.end()]){const r=await run(dir,feed);assert.equal(r.signal,null,'must not hang');assert.equal(r.code,2);assert.equal(r.out.match(/未升級，可用舊版開啟；資料庫內容未變更。/g)?.length,1);assert.equal(r.err,'');assert.doesNotMatch(r.out+r.err,stack)}
 assert.deepEqual(await readFile(file),before);await assert.rejects(readdir(join(root,'pre-migration')),{code:'ENOENT'});
});

test('startup refusals (incomplete restore, future schema) print one line and exit 1 without stack',async t=>{
 const {dir,file}=await legacyData(t);await writeFile(join(dir,'restore-pending.json'),'{"version":1}');let r=await run(dir,s=>s.end());assert.equal(r.code,1);assert.equal(r.err,'Restore incomplete: preserve new folder; do not start this data directory\n');assert.doesNotMatch(r.err,stack);
 await rm(join(dir,'restore-pending.json'));const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(file);db.exec("INSERT INTO migrations(version,at) VALUES(99,'x')");db.close();
 r=await run(dir,s=>s.end());assert.equal(r.code,1);assert.equal(r.err,'Unsupported future schema: stop before modifying data\n');
});
