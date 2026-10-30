import {spawn} from 'node:child_process';
import {win32,resolve} from 'node:path';
import {mkdir,writeFile,readFile,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const fail=code=>Object.assign(Error(code),{code});
// Constant code only. Secrets travel through stdin/stdout, never argv or temp files.
// This does not change PowerShell execution policy or machine configuration.
const command=`$ErrorActionPreference='Stop'; $inputBytes=$null; $result=$null; try {
 Add-Type -AssemblyName System.Security;
 $request=[Console]::In.ReadToEnd() | ConvertFrom-Json;
 $inputBytes=[Convert]::FromBase64String($request.bytes);
 if($request.purpose -eq 'provider-keys') { $entropy=[Text.Encoding]::UTF8.GetBytes('AIChatroom/provider-keys/v1') }
 else { throw 'Invalid purpose' };
 if($request.operation -eq 'protect') { $result=[Security.Cryptography.ProtectedData]::Protect($inputBytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser) }
 elseif($request.operation -eq 'unprotect') { $result=[Security.Cryptography.ProtectedData]::Unprotect($inputBytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser) }
 else { throw 'Invalid operation' };
 [Console]::Out.Write([Convert]::ToBase64String($result));
} catch { [Console]::Error.Write('DPAPI_FAILED'); exit 1 }
finally { if($inputBytes){[Array]::Clear($inputBytes,0,$inputBytes.Length)}; if($result){[Array]::Clear($result,0,$result.Length)} }`;
export class WindowsDpapi {
 constructor({platform=process.platform,systemRoot=process.env.SystemRoot||'C:\\Windows',spawnImpl=spawn,purpose='provider-keys'}={}){if(purpose!=='provider-keys')throw fail('VAULT_PURPOSE_INVALID');this.purpose=purpose;this.platform=platform;this.systemRoot=systemRoot;this.spawn=spawnImpl;this.kind='windows-dpapi-current-user'}
 async transform(operation,bytes){
  if(this.platform!=='win32')throw fail('WINDOWS_DPAPI_REQUIRED');
  if(!['protect','unprotect'].includes(operation)||!Buffer.isBuffer(bytes)||bytes.length>131072||!win32.isAbsolute(this.systemRoot))throw fail('VAULT_INPUT_INVALID');
  const executable=win32.join(this.systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
   const child=this.spawn(executable,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});
   let out='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value)};
   const timer=setTimeout(()=>{child.kill();finish(fail('DPAPI_TIMEOUT'))},10000);
   child.on('error',()=>finish(fail('DPAPI_UNAVAILABLE')));child.stdin.on('error',()=>finish(fail('DPAPI_FAILED')));
   child.stdout.on('data',b=>{out+=b.toString('utf8');if(out.length>262144){child.kill();finish(fail('DPAPI_RESPONSE_LIMIT'))}});
   child.on('close',code=>{const text=out.trim();if(code!==0||!text||!/^[A-Za-z0-9+/]+={0,2}$/.test(text)){finish(fail('DPAPI_FAILED'));return}finish(null,Buffer.from(text,'base64'))});
   child.stdin.end(JSON.stringify({operation,purpose:this.purpose,bytes:bytes.toString('base64')}));
  });
 }
 protect(bytes){return this.transform('protect',bytes)}
 unprotect(bytes){return this.transform('unprotect',bytes)}
}
export class CredentialVault {
 constructor({directory,provider='provider-keys',driver=new WindowsDpapi({purpose:provider})}={}){if(provider!=='provider-keys'||driver.purpose&&driver.purpose!==provider)throw fail('VAULT_PURPOSE_INVALID');this.provider=provider;this.directory=resolve(directory);this.driver=driver}
 path(id){if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))throw fail('VAULT_ID_INVALID');return resolve(this.directory,id+'.json')}
 async saveNew(payload){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw fail('VAULT_INPUT_INVALID');
  const plaintext=Buffer.from(JSON.stringify({version:1,provider:this.provider,payload}),'utf8');if(plaintext.length>65536)throw fail('VAULT_INPUT_LIMIT');
  let encrypted;try{encrypted=await this.driver.protect(plaintext)}finally{plaintext.fill(0)}
  if(!Buffer.isBuffer(encrypted)||!encrypted.length||encrypted.length>131072)throw fail('VAULT_CIPHER_INVALID');
  const id=randomUUID();await mkdir(this.directory,{recursive:true,mode:0o700});await writeFile(this.path(id),JSON.stringify({version:1,protection:this.driver.kind,ciphertext:encrypted.toString('base64')})+'\n',{flag:'wx',mode:0o600});return id;
 }
 async load(id){
  const file=this.path(id);if((await stat(file)).size>262144)throw fail('VAULT_FILE_LIMIT');let record;try{record=JSON.parse(await readFile(file,'utf8'))}catch{throw fail('VAULT_RECORD_INVALID')}
  if(record.version!==1||record.protection!==this.driver.kind||typeof record.ciphertext!=='string'||!record.ciphertext||!/^[A-Za-z0-9+/]+={0,2}$/.test(record.ciphertext))throw fail('VAULT_RECORD_INVALID');
  const plaintext=await this.driver.unprotect(Buffer.from(record.ciphertext,'base64'));try{if(plaintext.length>65536)throw fail('VAULT_INPUT_LIMIT');const value=JSON.parse(plaintext.toString('utf8'));if(value.version!==1||value.provider!==this.provider)throw fail('VAULT_RECORD_INVALID');return value.payload}catch{throw fail('VAULT_DECRYPT_INVALID')}finally{plaintext.fill(0)}
 }
}
