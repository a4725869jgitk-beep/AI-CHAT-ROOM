import {resolve,relative,dirname,parse,join,isAbsolute} from 'node:path';
import {lstat,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {regularAncestors} from './schema.mjs';
const execute=promisify(execFile),fail=code=>Object.assign(Error(code),{code});
export async function windowsLocalDrive(path){
 if(process.platform!=='win32')throw fail('WINDOWS_LOCAL_PATH_REQUIRED');const drive=parse(resolve(path)).root.slice(0,2);if(!/^[a-z]:$/i.test(drive))throw fail('SYSTEM_PATH_UNSAFE');
 const root=process.env.SystemRoot;if(!root||!isAbsolute(root))throw fail('SYSTEM_VOLUME_UNVERIFIED');
 const script=`$ErrorActionPreference='Stop';$d=Get-CimInstance -ClassName Win32_LogicalDisk -Filter ("DeviceID='"+$env:CHATROOM_SYSTEM_DRIVE+"'");if($null -eq $d){exit 3};[Console]::Out.Write([int]$d.DriveType)`;
 let out;try{out=await execute(join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{shell:false,windowsHide:true,timeout:15000,maxBuffer:4096,env:{SystemRoot:root,WINDIR:root,CHATROOM_SYSTEM_DRIVE:drive}})}catch{throw fail('SYSTEM_VOLUME_UNVERIFIED')}
 if(!['2','3'].includes(out.stdout.trim()))throw fail('SYSTEM_NETWORK_PATH_REJECTED');
}
const inside=(path,parent)=>{const r=relative(parent,path);return !r||!r.startsWith('..')&&!isAbsolute(r)};
export class LocalPaths{
 constructor({appRoot,dataRoot,driveCheck=windowsLocalDrive}={}){this.appRoot=resolve(appRoot);this.dataRoot=resolve(dataRoot);this.driveCheck=driveCheck}
 async validate(raw,{newFolder=false,additionalProtected=[]}={}){
  if(typeof raw!=='string'||raw.length>1024||!isAbsolute(raw)||/^[\\/]{2}/.test(raw)||/[\x00-\x1f<>"|?*]/.test(raw)||raw.slice(2).includes(':'))throw fail('SYSTEM_PATH_UNSAFE');
  const path=resolve(raw);if(path===parse(path).root)throw fail('SYSTEM_PATH_UNSAFE');
  for(const part of path.slice(parse(path).root.length).split(/[\\/]/))if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)||/[. ]$/.test(part))throw fail('SYSTEM_PATH_UNSAFE');
  for(const p of [this.appRoot,this.dataRoot,...additionalProtected])if(inside(path,resolve(p)))throw fail('SYSTEM_PATH_PROTECTED');
  const inspect=newFolder?dirname(path):path;await regularAncestors(inspect);const real=await realpath(inspect);for(const p of [this.appRoot,this.dataRoot,...additionalProtected]){let protectedReal;try{protectedReal=await realpath(p)}catch{protectedReal=resolve(p)}if(inside(real,protectedReal))throw fail('SYSTEM_PATH_PROTECTED')}
  if(newFolder){try{await lstat(path);throw fail('SYSTEM_DESTINATION_EXISTS')}catch(e){if(e.code!=='ENOENT')throw e}}else{const info=await lstat(path);if(!info.isDirectory()||info.isSymbolicLink())throw fail('SYSTEM_PATH_UNSAFE')}
  await this.driveCheck(path);return path;
 }
}
