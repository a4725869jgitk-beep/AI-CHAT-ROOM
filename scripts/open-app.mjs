// Open-App.cmd: reopen the standalone app window while the host is running.
import {createConnection} from 'node:net';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {maybeOpenAppWindow} from '../server/app-window.mjs';
const port=Number(process.env.CHATROOM_PORT||4327),base=`http://127.0.0.1:${port}/`;
// Reuse this run's one-time pairing code if it is still fresh, so a never-paired browser can pair itself.
const data=process.env.CHATROOM_DATA||(process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,'AIChatroom','data'):'');
let url=base;try{const f=join(data,'pairing-code.txt');if(Date.now()-statSync(f).mtimeMs<9*60000){const c=readFileSync(f,'utf8').trim();if(/^[a-f0-9]{48}$/.test(c))url=base+'#pair='+c}}catch{}
const up=await new Promise(r=>{const s=createConnection({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();r(true)});s.once('error',()=>r(false));s.setTimeout(1500,()=>{s.destroy();r(false)})});
if(!up){console.log('主機沒有在執行。請先雙擊 Start.cmd（它會自動開啟 App 視窗）。');process.exit(1)}
// 0.1.2: when this host allows the local agent, ask it for a fresh one-time owner code so the window can always pair itself.
try{const t=JSON.parse(readFileSync(join(data,'agent-token.txt'),'utf8'));if(t.token&&Number(t.port)===port){const origin=`http://127.0.0.1:${port}`;const r=await fetch(origin+'/api/devices/owner-code',{method:'POST',headers:{'x-agent-token':t.token,'x-chatroom-action':'1',origin,'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(3000)});if(r.ok){const {code}=await r.json();if(/^[a-f0-9]{48}$/.test(code))url=base+'#pair='+code}}}catch{}
const r=maybeOpenAppWindow(url,{env:{...process.env,CHATROOM_OPEN_APP:'1'}});
if(r==='skipped')console.log('App 視窗只在 Windows 上開啟；請用瀏覽器開啟 '+base);
