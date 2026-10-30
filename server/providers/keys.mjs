import {CredentialVault} from '../security/windows-vault.mjs';
import {mkdir,readFile,writeFile,rename,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {MODEL_ID} from './models.mjs';
const fail=code=>Object.assign(Error(code),{code});

// API keys only, one per model id (a model may borrow another model's key). Each save writes a NEW
// DPAPI-protected file (never overwriting an old one); a small non-secret index points at the current file
// per model. Removing a key only clears the pointer and keeps the old encrypted file, so nothing is deleted.
const validId=id=>typeof id==='string'&&MODEL_ID.test(id);
const KEY_SHAPE=/^[\x21-\x7e]{16,256}$/;
export const keyHint=k=>'…'+k.slice(-4);

export class ProviderKeyStore{
 constructor({directory,vault}={}){
  this.directory=resolve(directory);
  this.vault=vault||new CredentialVault({directory:this.directory,provider:'provider-keys'});
  this.indexFile=resolve(this.directory,'index.json');
 }
 async index(){
  let raw;try{const st=await stat(this.indexFile);if(st.size>65536)throw fail('PROVIDER_KEY_INDEX_INVALID');raw=await readFile(this.indexFile,'utf8')}catch(e){if(e.code==='ENOENT')return {};throw e.code?.startsWith('PROVIDER_')?e:fail('PROVIDER_KEY_INDEX_INVALID')}
  let out;try{out=JSON.parse(raw)}catch{throw fail('PROVIDER_KEY_INDEX_INVALID')}
  if(!out||typeof out!=='object'||Array.isArray(out))throw fail('PROVIDER_KEY_INDEX_INVALID');
  for(const [k,v] of Object.entries(out))if(!validId(k)||typeof v?.id!=='string'||typeof v?.setAt!=='string'||typeof v?.hint!=='string')throw fail('PROVIDER_KEY_INDEX_INVALID');
  return out;
 }
 async writeIndex(next){
  await mkdir(this.directory,{recursive:true,mode:0o700});
  const tmp=this.indexFile+'.'+process.pid+'.'+Date.now()+'.tmp';
  await writeFile(tmp,JSON.stringify(next,null,1)+'\n',{flag:'wx',mode:0o600});
  await rename(tmp,this.indexFile);
 }
 async status(ids){const idx=await this.index();return Object.fromEntries((ids||Object.keys(idx)).map(p=>[p,idx[p]?{present:true,setAt:idx[p].setAt,hint:idx[p].hint}:{present:false}]))}
 async save(provider,key,{clock=()=>new Date()}={}){
  if(!validId(provider))throw fail('PROVIDER_KEY_PROVIDER_INVALID');
  if(typeof key!=='string')throw fail('PROVIDER_KEY_INVALID');
  const k=key.trim();if(!KEY_SHAPE.test(k))throw fail('PROVIDER_KEY_INVALID');
  const id=await this.vault.saveNew({provider,key:k});
  const idx=await this.index();idx[provider]={id,setAt:clock().toISOString(),hint:keyHint(k)};await this.writeIndex(idx);
  return {provider,setAt:idx[provider].setAt,hint:idx[provider].hint};
 }
 async clear(provider){
  if(!validId(provider))throw fail('PROVIDER_KEY_PROVIDER_INVALID');
  const idx=await this.index();if(!idx[provider])return {provider,cleared:false};
  delete idx[provider];await this.writeIndex(idx);return {provider,cleared:true};
 }
 // Returns the plaintext key for one request. Callers must not log or store it.
 async load(provider){
  const idx=await this.index(),entry=idx[provider];if(!entry)throw fail('PROVIDER_KEY_MISSING');
  let value;try{value=await this.vault.load(entry.id)}catch(e){throw fail(e.code==='WINDOWS_DPAPI_REQUIRED'?'PROVIDER_KEY_WINDOWS_ONLY':'PROVIDER_KEY_UNREADABLE')}
  // CredentialVault.load() already returns the saved payload ({provider,key}).
  const key=value?.key;if(value?.provider!==provider||typeof key!=='string'||!KEY_SHAPE.test(key))throw fail('PROVIDER_KEY_UNREADABLE');
  return key;
 }
}
