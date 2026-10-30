// open the host UI as a standalone app window (Chromium --app mode, no address bar).
// Uses the browser's normal profile so the host's existing pairing cookie keeps working.
// Only on Windows, only when CHATROOM_OPEN_APP=1 (Start.cmd sets it); failure never stops the host.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

export function browserCandidates(env=process.env){
 const pf=env.ProgramFiles||'C:\\Program Files',pf86=env['ProgramFiles(x86)']||'C:\\Program Files (x86)',local=env.LOCALAPPDATA||'';
 const chrome=[join(pf,'Google','Chrome','Application','chrome.exe'),join(pf86,'Google','Chrome','Application','chrome.exe')];
 if(local)chrome.push(join(local,'Google','Chrome','Application','chrome.exe'));
 const edge=[join(pf86,'Microsoft','Edge','Application','msedge.exe'),join(pf,'Microsoft','Edge','Application','msedge.exe')];
 const pref=(env.CHATROOM_APP_BROWSER||'').toLowerCase();
 return pref==='edge'?[...edge,...chrome]:[...chrome,...edge];
}

export function appWindowCommand(url,{env=process.env,exists=existsSync}={}){
 // The fragment may carry the one-time host pairing code (#pair=<48 hex>); fragments never reach the server.
 if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?(#pair=[a-f0-9]{48})?$/.test(url))throw Error('APP_WINDOW_URL_INVALID');
 const file=browserCandidates(env).find(p=>exists(p));
 return file?{file,args:['--app='+url]}:null;
}

export function maybeOpenAppWindow(url,{env=process.env,platform=process.platform,exists=existsSync,run=spawn,log=console.log}={}){
 if(platform!=='win32'||env.CHATROOM_OPEN_APP!=='1')return 'skipped';
 let cmd;try{cmd=appWindowCommand(url,{env,exists})}catch{return 'invalid'}
 if(!cmd){log('找不到 Chrome 或 Edge，請自行用瀏覽器開啟 '+url);return 'no-browser'}
 try{const child=run(cmd.file,cmd.args,{detached:true,stdio:'ignore',windowsHide:false});child.on?.('error',()=>log('無法開啟 App 視窗，請自行用瀏覽器開啟 '+url));child.unref?.();log('已開啟 App 視窗（'+(cmd.file.toLowerCase().includes('msedge')?'Edge':'Chrome')+'）。關掉視窗不會停止主機；要停止主機請關閉這個黑色視窗。');return 'opened'}
 catch{log('無法開啟 App 視窗，請自行用瀏覽器開啟 '+url);return 'failed'}
}
