// Setup-Phone.cmd (and Agent.cmd phone-setup): give phones a private HTTPS address for this PC via Tailscale.
// 1. finds the official Tailscale client and checks that this PC is signed in to a tailnet;
// 2. runs `tailscale serve --bg <port>` so https://<this-pc>.<tailnet>.ts.net reaches http://127.0.0.1:<port>
//    (only devices in the owner's own tailnet can open it);
// 3. adds that address to the App's allowlist (data\network.json; the previous file is kept as a copy).
// The host must be restarted afterwards to pick up the new allowlist. Nothing is deleted or opened to the internet.
import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join,resolve,win32} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {addOrigin} from '../server/network-config.mjs';
const fail=(code,hint='')=>Object.assign(Error(code),{code,hint});

export const runFile=(file,args,{timeout=60000}={})=>new Promise(res=>execFile(file,args,{windowsHide:true,timeout},(err,out,errOut)=>res({ok:!err,code:err?.code??0,out:String(out||''),err:String(errOut||'')})));
export async function findTailscale({env=process.env,run=runFile,exists=existsSync}={}){
 const fixed=[win32.join(env.ProgramFiles||'C:\\Program Files','Tailscale','tailscale.exe'),win32.join(env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Tailscale','tailscale.exe')];
 for(const f of fixed)if(exists(f))return f;
 const where=await run(win32.join(env.SystemRoot||'C:\\Windows','System32','where.exe'),['tailscale.exe']);
 const found=where.ok?where.out.split(/\r?\n/).map(s=>s.trim()).find(s=>/\.exe$/i.test(s)):null;
 return found||null;
}
// Reads `tailscale status --json`: is this PC connected, and what is its MagicDNS name?
export function parseStatus(text){
 let v;try{v=JSON.parse(text)}catch{throw fail('TAILSCALE_STATUS_UNREADABLE','無法讀取 Tailscale 狀態；請確認 Tailscale 已安裝並開啟。')}
 const running=v.BackendState==='Running',dns=String(v.Self?.DNSName||'').replace(/\.$/,'');
 return {running,dnsName:/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(dns)?dns.toLowerCase():null,state:v.BackendState||'unknown'};
}
export const phoneOrigin=dnsName=>'https://'+dnsName;
// `tailscale serve` prints an admin-console link when HTTPS certificates are not enabled for the tailnet yet.
export function serveProblem(out){const m=String(out).match(/https:\/\/login\.tailscale\.com\/[^\s"']+/);return m?m[0]:null}

export async function inspect({env=process.env,run=runFile,exists=existsSync}={}){
 const exe=await findTailscale({env,run,exists});
 if(!exe)return {ready:false,step:'install',hint:'這台電腦還沒有 Tailscale。請使用者到 https://tailscale.com/download 下載 Windows 版安裝並登入；手機也安裝 Tailscale App，登入同一個帳號。'};
 const st=await run(exe,['status','--json']);
 let status;try{status=parseStatus(st.out)}catch(e){return {ready:false,step:'open',tailscale:exe,hint:e.hint}}
 if(!status.running||!status.dnsName)return {ready:false,step:'login',tailscale:exe,state:status.state,hint:'Tailscale 還沒連上。請使用者打開 Tailscale（右下角圖示）並登入，再執行一次。'};
 return {ready:true,tailscale:exe,dnsName:status.dnsName,phoneUrl:phoneOrigin(status.dnsName)};
}
// Performs the change. `confirm` must be true: the caller has the owner's explicit yes.
export async function apply({data,port=4327,confirm=false,env=process.env,run=runFile,exists=existsSync,clock}={}){
 const info=await inspect({env,run,exists});if(!info.ready)return info;
 if(confirm!==true)throw fail('CONFIRMATION_REQUIRED','這會開啟 Tailscale Serve（只有你自己 tailnet 裡的裝置能連）並把手機網址加進允許清單。先問使用者，同意後再執行。');
 const served=await run(info.tailscale,['serve','--bg',String(port)],{timeout:90000});
 const link=serveProblem(served.out+'\n'+served.err);
 if(!served.ok)return {ready:false,step:'serve',tailscale:info.tailscale,hint:link?`這個 tailnet 還沒開啟 HTTPS 憑證。請使用者用瀏覽器打開 ${link} 按同意，再執行一次。`:'tailscale serve 沒有成功；請使用者確認 Tailscale 是最新版本，或照 docs/PHONE.md 手動設定。',enableLink:link};
 const net=addOrigin({data,port,origin:info.phoneUrl,clock});
 return {ready:true,done:true,phoneUrl:info.phoneUrl,allowlistChanged:net.changed,allowlistBackup:net.backup,restartNeeded:net.changed,
  next:net.changed?'重新啟動主機（關掉黑色視窗再雙擊 Start.cmd）讓新網址生效；之後在 App「裝置管理」掃 QR code 配對手機。':'網址早就在允許清單裡；直接在 App「裝置管理」掃 QR code 配對手機。'};
}

async function main(){
 if(process.platform!=='win32'){console.error('FAIL WINDOWS_ONLY');process.exit(1)}
 const data=process.env.CHATROOM_DATA||join(process.env.LOCALAPPDATA||'','AIChatroom','data'),port=Number(process.env.CHATROOM_PORT||4327);
 console.log('AI聊天室 · 手機連線設定（Tailscale）\n手機和這台電腦都登入同一個 Tailscale 帳號後，手機就能用私人 HTTPS 網址連進來；其他人連不到。\n');
 const info=await inspect();
 if(!info.ready){console.log(info.hint);return}
 console.log(`偵測到 Tailscale，已連線。\n手機網址會是：${info.phoneUrl}\n\n接下來會：\n 1. 執行 tailscale serve --bg ${port}（把這個網址轉到本機的 AI聊天室）\n 2. 把網址加進允許清單 ${resolve(data,'network.json')}（舊檔會先複製保留）\n`);
 const r=createInterface({input:stdin,output:stdout});let a;try{a=(await r.question('輸入 SETUP_PHONE 開始，Enter 取消：')).trim()}finally{r.close()}
 if(a!=='SETUP_PHONE'){console.log('已取消，沒有任何變更。');return}
 const out=await apply({data,port,confirm:true});
 if(!out.done){console.log(out.hint);return}
 console.log(`PASS 手機網址：${out.phoneUrl}${out.allowlistBackup?`\n     舊的允許清單保留在：${out.allowlistBackup}`:''}\n${out.next}`);
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename)main().catch(e=>{console.error('FAIL '+(e.code&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'PHONE_SETUP_FAILED'));process.exitCode=1});
