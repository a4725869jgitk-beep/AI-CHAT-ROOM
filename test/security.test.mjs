import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {PassThrough,Writable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {CredentialVault,WindowsDpapi} from '../server/security/windows-vault.mjs';
const key=randomBytes(32);
const driver={kind:'test-aes-fixture-not-windows-dpapi',async protect(input){const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',key,nonce),ciphertext=Buffer.concat([c.update(input),c.final()]);return Buffer.concat([nonce,c.getAuthTag(),ciphertext])},async unprotect(input){const d=createDecipheriv('aes-256-gcm',key,input.subarray(0,12));d.setAuthTag(input.subarray(12,28));return Buffer.concat([d.update(input.subarray(28)),d.final()])}};
async function directory(t){const dir=await mkdtemp(join(tmpdir(),'chatroom-vault-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir}
test('native DPAPI refuses unsupported platforms before process spawn or vault file creation',async t=>{
 const base=await directory(t);let calls=0;const dpapi=new WindowsDpapi({platform:'linux',spawnImpl:()=>calls++}),vault=new CredentialVault({directory:join(base,'new'),driver:dpapi});await assert.rejects(vault.saveNew({dummy:'test-only'}),/WINDOWS_DPAPI_REQUIRED/);assert.equal(calls,0);await assert.rejects(access(join(base,'new')));
});
test('Windows driver keeps payload out of command arguments and sends no env/file plaintext',async()=>{
 const secret='DUMMY_TEST_ONLY_NOT_A_CREDENTIAL';let args,input,options,commandPath;
 const spawnImpl=(path,argv,opts)=>{commandPath=path;args=argv;options=opts;const child=new EventEmitter();child.stdout=new PassThrough();child.stdin=new Writable({write(chunk,_,callback){input=chunk.toString();callback();queueMicrotask(()=>{child.stdout.write(Buffer.from('fixture-encrypted-result').toString('base64'));child.emit('close',0)})}});child.kill=()=>{};return child};
 const output=await new WindowsDpapi({platform:'win32',spawnImpl}).protect(Buffer.from(secret));assert.equal(output.toString(),'fixture-encrypted-result');assert.ok(commandPath.endsWith('System32\\WindowsPowerShell\\v1.0\\powershell.exe'));assert.ok(!JSON.stringify(args).includes(secret));assert.ok(!args.includes('-ExecutionPolicy'));assert.equal(options.shell,false);assert.equal(options.env,undefined);assert.equal(Buffer.from(JSON.parse(input).bytes,'base64').toString(),secret);assert.equal(JSON.parse(input).purpose,'provider-keys');assert.ok(args.at(-1).includes('AIChatroom/provider-keys/v1'));assert.throws(()=>new WindowsDpapi({platform:'win32',purpose:'other',spawnImpl}),/VAULT_PURPOSE_INVALID/);assert.ok(!JSON.stringify(args).includes(secret));
});
test('vault writes only encrypted record, preserves earlier entries and recovers through fresh instance',async t=>{
 const dir=await directory(t),vault=new CredentialVault({directory:dir,driver}),payload={provider:'fixture-ab12',key:'DUMMY_ONLY'};const id=await vault.saveNew(payload),original=await readFile(vault.path(id),'utf8');assert.ok(!original.includes('DUMMY_ONLY'));assert.ok(!original.includes('refresh_token'));assert.deepEqual(await new CredentialVault({directory:dir,driver}).load(id),payload);
 const second=await vault.saveNew({refresh_token:'NEXT_DUMMY'});assert.notEqual(id,second);assert.equal(await readFile(vault.path(id),'utf8'),original);
});
test('vault rejects traversal, tampering and unknown protection; no plaintext fallback',async t=>{
 const vault=new CredentialVault({directory:await directory(t),driver});assert.throws(()=>vault.path('../anything'),/VAULT_ID_INVALID/);const id=await vault.saveNew({dummy:'test'}),record=JSON.parse(await readFile(vault.path(id),'utf8'));
 const bytes=Buffer.from(record.ciphertext,'base64');bytes[bytes.length-1]^=1;await writeFile(vault.path(id),JSON.stringify({...record,ciphertext:bytes.toString('base64')}));await assert.rejects(vault.load(id));await writeFile(vault.path(id),JSON.stringify({...record,protection:'plaintext'}));await assert.rejects(vault.load(id),/VAULT_RECORD_INVALID/);
});
test('vault rejects oversized payload before invoking protector',async t=>{
 let called=false;const vault=new CredentialVault({directory:await directory(t),driver:{...driver,protect:async()=>{called=true}}});await assert.rejects(vault.saveNew({text:'x'.repeat(70000)}),/VAULT_INPUT_LIMIT/);assert.equal(called,false);
});
function callback(draft,code='DUMMY_CODE'){const auth=new URL(draft.authorizationUrl()),url=new URL(options.redirectUri);url.searchParams.set('state',auth.searchParams.get('state'));url.searchParams.set('code',code);return url}