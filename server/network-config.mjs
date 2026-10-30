import {readFileSync,writeFileSync,copyFileSync,renameSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';

// A local, exact-origin allowlist. Never infer trust from the incoming Host.
export function validateOrigins(values){
 if(!Array.isArray(values)||!values.length||values.length>16)throw Error('來源設定必須包含 1–16 個完整 Origin');
 return [...new Set(values.map(value=>{
  if(typeof value!=='string'||value.length>2048)throw Error('來源設定格式錯誤');
  const raw=value.trim();let url;try{url=new URL(raw)}catch{throw Error('來源設定必須是完整 http/https Origin')}
  if(!/^https?:\/\/[^/?#]+$/i.test(raw)||url.username||url.password||raw.includes('*')||!url.hostname||!['http:','https:'].includes(url.protocol))throw Error('來源設定不允許路徑、萬用字元、帳密或非 http/https 網址');
  if(url.protocol==='http:'&&!['127.0.0.1','localhost'].includes(url.hostname))throw Error('遠端來源必須使用 HTTPS');
  return url.origin;
 }))];
}

export function loadNetworkConfig({data,port=4327,envOrigins}={}){
 const file=resolve(data,'network.json');let saved;
 try{
  const config=JSON.parse(readFileSync(file,'utf8'));
  if(config.version!==1)throw Error('不支援的來源設定版本');
  saved=validateOrigins(config.origins);
 }catch(e){if(e.code!=='ENOENT')throw Error(`無法讀取來源設定 ${file}；已停止啟動，請保留原檔並檢查內容。${e.message}`)}
 if(envOrigins!==undefined){
  const origins=validateOrigins(envOrigins.split(','));
  if(!saved){
   // Exclusive create: never replace a previously saved user configuration.
   writeFileSync(file,JSON.stringify({version:1,origins},null,2)+'\n',{flag:'wx',mode:0o600});
   return {origins,file,source:'saved-new',temporaryOverride:false};
  }
  return {origins,file,source:'environment',temporaryOverride:JSON.stringify([...origins].sort())!==JSON.stringify([...saved].sort())};
 }
 return {origins:saved||validateOrigins([`http://127.0.0.1:${port}`,`http://localhost:${port}`]),file,source:saved?'saved':'default',temporaryOverride:false};
}

// Adds one HTTPS origin (the phone address) to network.json. The previous file is copied aside first and the
// new one is written to a temporary file and renamed into place, so nothing is lost if anything fails.
export function addOrigin({data,port=4327,origin,clock=()=>new Date()}){
 const [clean]=validateOrigins([origin]);if(!clean.startsWith('https://'))throw Error('手機網址必須是 https://');
 const current=loadNetworkConfig({data,port}),file=resolve(data,'network.json');
 if(current.origins.includes(clean))return {changed:false,origins:current.origins,file,backup:null};
 const origins=validateOrigins([...current.origins,clean]);let backup=null;
 if(existsSync(file)){backup=file+'.before-'+clock().toISOString().replace(/[:.]/g,'-');copyFileSync(file,backup)}
 const tmp=file+'.'+process.pid+'.tmp';writeFileSync(tmp,JSON.stringify({version:1,origins},null,2)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,file);
 return {changed:true,origins,file,backup};
}
