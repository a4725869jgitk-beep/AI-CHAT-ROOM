// Setup-Providers.cmd: the ONLY place where API keys are entered.
// It lists exactly the models added in the App (「模型連線」→「加入模型」), reads them from the App's own
// database (read-only), and stores a key for the model you pick. Keys are typed into this console (never
// echoed), protected with Windows DPAPI for the current Windows user and stored as new files.
// Nothing here sends a model request or changes the App's settings.
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {join,resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {execFile,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {stat,mkdir,writeFile,rename,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {ProviderKeyStore} from '../server/providers/keys.mjs';
import {CliRegistry,cleanEnv} from '../server/providers/cli-connector.mjs';

export function readModels(dbFile){
 if(!existsSync(dbFile))return null;
 const db=new DatabaseSync(dbFile,{readOnly:true});
 try{
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='models'").get())return [];
  const users=new Map();for(const c of db.prepare("SELECT name,json_extract(config,'$.provider') AS p FROM characters WHERE archived=0").all())users.set(c.p,[...(users.get(c.p)||[]),c.name]);
  return db.prepare('SELECT id,label,kind,base_url,model,cli,key_mode,key_ref,paused FROM models WHERE archived=0 ORDER BY created_at').all().map(m=>({...m,users:users.get(m.id)||[]}));
 }finally{db.close()}
}
// What the list shows for one model, given the key index status and the CLI registry.
export function describeModel(m,keyStatus,cli,all=[]){
 const who=m.users.length?'成員：'+m.users.join('、'):'尚未指定成員';
 let state;
 if(m.kind==='cli')state=cli[m.cli]?.path?'官方 CLI 已登記':'官方 CLI 未登記（選 3）';
 else if(m.key_mode==='none')state='不需要 key';
 else if(m.key_ref)state='沿用「'+(all.find(x=>x.id===m.key_ref)?.label||m.key_ref)+'」的 key';
 else state=keyStatus[m.id]?.present?'key 已設定 '+keyStatus[m.id].hint:'key 未設定（選 1）';
 return `${m.label}${m.paused?'（暫停中）':''} · ${m.kind==='cli'?m.cli+' CLI':m.base_url} · ${m.model} · ${state} · ${who}`;
}

const run=(file,args,timeout=30000)=>new Promise(res=>execFile(file,args,{windowsHide:true,timeout,env:cleanEnv()},(err,out,errOut)=>res({ok:!err,out:String(out||'').trim(),err:String(errOut||'').trim()})));
function hidden(question){
 return new Promise((resolve,reject)=>{
  stdout.write(question);let value='';
  const wasRaw=stdin.isRaw;stdin.setRawMode?.(true);stdin.resume();stdin.setEncoding('utf8');
  const done=(v,e)=>{stdin.removeListener('data',onData);stdin.setRawMode?.(!!wasRaw);stdin.pause();stdout.write('\n');e?reject(e):resolve(v)};
  const onData=chunk=>{for(const ch of chunk){
   if(ch==='\r'||ch==='\n')return done(value);
   if(ch==='\u0003')return done('',Object.assign(Error('CANCELLED'),{code:'CANCELLED'}));
   if(ch==='\u0008'||ch==='\u007f'){if(value.length){value=value.slice(0,-1);stdout.write('\b \b')}continue}
   if(ch>=' '&&value.length<300){value+=ch;stdout.write('*')}
  }};
  stdin.on('data',onData);
 });
}
// 0.1.5: a blank line before every question so the prompt does not get lost under long lists.
const ask=async q=>{const r=createInterface({input:stdin,output:stdout});try{return (await r.question('\n'+q)).trim()}finally{r.close()}};
const exists=async p=>!!(await stat(p).catch(()=>null))?.isFile();
const sys32=f=>join(process.env.SystemRoot||'C:\\Windows','System32',f);
export const CODEX_EXE=['package','vendor','x86_64-pc-windows-msvc','bin','codex.exe'];
// Places the official Codex CLI is usually found: PATH, an npm global install, or an earlier download made here.
async function codexCandidates(toolsDir){
 const out=[];const add=async p=>{if(p&&!out.includes(p)&&await exists(p))out.push(p)};
 const where=await run(sys32('where.exe'),['codex.exe']);
 if(where.ok)for(const f of where.out.split(/\r?\n/).map(x=>x.trim()).filter(x=>/\.exe$/i.test(x)))await add(f);
 if(process.env.APPDATA){const g=join(process.env.APPDATA,'npm','node_modules','@openai');
  await add(join(g,'codex','node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe'));
  await add(join(g,'codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe'))}
 for(const v of (await readdir(toolsDir).catch(()=>[])).sort().reverse())await add(join(toolsDir,v,...CODEX_EXE));
 return out;
}
// Downloads the official Codex CLI for Windows from the npm registry (the package `npm install -g @openai/codex`
// installs), checks the registry's sha512 integrity and unpacks it into a new folder next to the data folder.
export async function downloadCodex(toolsDir,{fetchImpl=fetch,confirm=async()=>false,log=console.log,unpack}={}){
 const bad=code=>Object.assign(Error(code),{code});
 const get=async url=>{const r=await fetchImpl(url);if(!r.ok)throw bad('CODEX_DOWNLOAD_FAILED');return r};
 log('正在查詢 npm 官方套件庫上最新的 Codex CLI…');
 const ver=String((await (await get('https://registry.npmjs.org/@openai%2fcodex/latest')).json()).version||'');
 if(!/^\d+\.\d+\.\d+$/.test(ver))throw bad('CODEX_DOWNLOAD_FAILED');
 const meta=await (await get(`https://registry.npmjs.org/@openai%2fcodex/${ver}-win32-x64`)).json(),tarball=String(meta.dist?.tarball||''),integrity=String(meta.dist?.integrity||'');
 if(!tarball.startsWith('https://registry.npmjs.org/@openai/codex/-/')||!integrity.startsWith('sha512-'))throw bad('CODEX_DOWNLOAD_FAILED');
 const dest=join(toolsDir,ver),exe=join(dest,...CODEX_EXE);
 if(await exists(exe)){log(`已經下載過 Codex CLI ${ver}：${exe}`);return exe}
 const mb=meta.dist?.unpackedSize?Math.round(meta.dist.unpackedSize/1048576):null;
 log(`將下載 OpenAI 官方 Codex CLI ${ver}（Windows x64，下載約 180 MB${mb?`，解開後約 ${mb} MB`:''}），放到：\n  ${dest}\n來源：${tarball}`);
 if(!await confirm()){log('已取消。');return null}
 const body=Buffer.from(await (await get(tarball)).arrayBuffer());
 if('sha512-'+createHash('sha512').update(body).digest('base64')!==integrity)throw bad('CODEX_INTEGRITY_MISMATCH');
 log('PASS 下載完成，sha512 與官方套件庫一致。正在解開…');
 const work=dest+'.partial-'+Date.now();await mkdir(work,{recursive:true});const tgz=join(work,'codex.tgz');await writeFile(tgz,body);
 const ok=unpack?await unpack(tgz,work):(await run(sys32('tar.exe'),['-xzf',tgz,'-C',work],600000)).ok;
 if(!ok||!await exists(join(work,...CODEX_EXE)))throw bad('CODEX_UNPACK_FAILED');
 await rename(work,dest);log(`PASS 已解開到 ${dest}（壓縮檔留在資料夾裡，不刪除）`);return exe;
}
async function checkCodex(exe){
 const st=await run(exe,['login','status']),text=(st.out+'\n'+st.err).trim();console.log('Codex 登入狀態：'+(text||'無法讀取'));
 if(/api key/i.test(text))console.log('注意：Codex 目前是用 API key 登入，會改走付費 API。請在 PowerShell 執行 codex logout，再用 codex login 以 ChatGPT 帳號登入。');
 else if(!/chatgpt/i.test(text)&&await ask('還沒以 ChatGPT 登入。輸入 LOGIN 現在開啟 Codex 登入（會開瀏覽器，用你的 ChatGPT 帳號登入；Enter 略過）：')==='LOGIN'){
  await new Promise(res=>{const c=spawn(exe,['login'],{stdio:'inherit',env:cleanEnv(),windowsHide:false});c.on('close',res);c.on('error',res)});
  const again=await run(exe,['login','status']);console.log('Codex 登入狀態：'+((again.out+'\n'+again.err).trim()||'無法讀取'));
 }
}

async function main(){
 if(process.platform!=='win32'){console.error('FAIL WINDOWS_DPAPI_REQUIRED');process.exit(1)}
 if(!process.env.CHATROOM_DATA&&!process.env.LOCALAPPDATA){console.error('FAIL LOCALAPPDATA_REQUIRED');process.exit(1)}
 const dataDir=process.env.CHATROOM_DATA||join(process.env.LOCALAPPDATA,'AIChatroom','data'),dbFile=join(dataDir,'chatroom.sqlite');
 const keys=new ProviderKeyStore({directory:join(dataDir,'provider-keys')}),registry=new CliRegistry({directory:dataDir});
 const load=()=>readModels(dbFile);
 const keyed=list=>list.filter(m=>m.kind==='api'&&m.key_mode==='required'&&!m.key_ref);
 async function show(){
  const list=load();
  if(list===null){console.log('\n還沒有資料。請先雙擊 Start.cmd 啟動一次，在 App 的「模型連線」按「加入模型」。');return list}
  if(!list.length){console.log('\n還沒有任何模型。請先在 App 的「模型連線」按「加入模型」，再回到這裡輸入 key。');return list}
  const st=await keys.status(list.map(m=>m.id)),cli=await registry.read();
  console.log('\n── App 裡的模型（與「模型連線」頁同步）──');
  list.forEach((m,i)=>console.log(`  ${String(i+1).padStart(2)}. ${describeModel(m,st,cli,list)}`));
  console.log('');return list;
 }
 async function setKey(){
  const list=load()||[],need=keyed(list);if(!need.length){console.log('目前沒有需要 key 的模型。本機模型（例如 Ollama）不需要 key；需要 key 的模型請先在 App 加入。');return}
  need.forEach((m,i)=>console.log(`  ${i+1}. ${m.label}（${m.base_url}）`));
  const pick=need[Number(await ask('要輸入哪個模型的 key？（Enter 取消）：'))-1];if(!pick){console.log('已取消。');return}
  console.log(`請貼上「${pick.label}」的 API key。輸入時只會顯示 *，不會出現在畫面上。`);
  console.log('（在這個黑色視窗按右鍵即可貼上；不要把 key 貼到聊天或交給任何 AI。）');
  const key=await hidden('Key：');if(!key){console.log('已取消。');return}
  const out=await keys.save(pick.id,key);const borrowers=list.filter(m=>m.key_ref===pick.id).map(m=>m.label);
  console.log(`PASS 已加密保存「${pick.label}」的 key，結尾 ${out.hint}。舊的 key 檔案保留不刪。${borrowers.length?'\n     沿用這把 key 的模型：'+borrowers.join('、'):''}`);
 }
 async function clearKey(){
  const list=load()||[],st=await keys.status(list.map(m=>m.id)),have=keyed(list).filter(m=>st[m.id]?.present);if(!have.length){console.log('沒有已設定的 key。');return}
  have.forEach((m,i)=>console.log(`  ${i+1}. ${m.label} ${st[m.id].hint}`));
  const pick=have[Number(await ask('要停用哪一把 key？（Enter 取消）：'))-1];if(!pick){console.log('已取消。');return}
  if(await ask('輸入 CLEAR_KEY 確認：')!=='CLEAR_KEY'){console.log('已取消。');return}
  const out=await keys.clear(pick.id);console.log(out.cleared?'PASS App 不再使用這把 key（加密檔案保留，不刪除）。也建議到服務商網站撤銷它。':'這把 key 本來就沒有設定。');
 }
 async function registerCli(){
  console.log('\n登記哪個官方 CLI？\n  1 = claude（Claude Code）\n  2 = grok（Grok CLI，實驗性）\n  3 = codex（Codex CLI，ChatGPT 方案）\n  Enter = 取消');
  const cli=await ask('請輸入編號：');const name={1:'claude',2:'grok',3:'codex'}[cli]||null;if(!name){console.log('已取消。');return}
  const toolsDir=join(dataDir,'..','tools','codex');let found;
  if(name==='codex')found=await codexCandidates(toolsDir);
  else{const where=await run(sys32('where.exe'),[name+'.exe']);found=where.ok?where.out.split(/\r?\n/).map(s=>s.trim()).filter(s=>/\.exe$/i.test(s)):[]}
  if(!found.length&&name!=='codex'){console.log(`找不到 ${name}.exe。請先安裝官方 CLI（${name==='claude'?'Claude Code':'Grok CLI'}），並在一般終端機用 ${name==='claude'?'claude 然後 /login':'grok login'} 登入你的訂閱帳號，再回來登記。`);return}
  console.log('\n找到的路徑：');found.forEach((f,i)=>console.log(`  ${i+1}. ${f}`));
  if(name==='codex')console.log(`  D. 從 npm 官方套件庫下載最新版 Codex CLI${found.length?'（更新）':''}`);
  const answer=await ask(found.length?'選擇要登記的路徑編號（Enter 取消）：':'找不到 codex.exe。輸入 D 下載官方 Codex CLI（Enter 取消）：');
  let pick=found[Number(answer)-1];
  if(name==='codex'&&/^d$/i.test(answer))pick=await downloadCodex(toolsDir,{confirm:async()=>await ask('輸入 INSTALL_CODEX 開始下載（Enter 取消）：')==='INSTALL_CODEX'});
  if(!pick){console.log('已取消。');return}
  const ver=await run(pick,['--version']);console.log('版本：'+(ver.out||ver.err||'無法讀取'));
  if(name==='claude'){const st=await run(pick,['auth','status','--text']);console.log('登入狀態：\n'+(st.out||st.err||'無法讀取'));if(!/claude\.ai|subscription|訂閱|Pro|Max/i.test(st.out))console.log('注意：看起來不是以 Claude 訂閱登入。App 會移除 ANTHROPIC_API_KEY 等環境變數，避免改走 API 計費；請先用 claude 然後 /login 以訂閱帳號登入。')}
  let options={};
  if(name==='codex'){await checkCodex(pick);options.compat=/^c$/i.test(await ask('人格指示：Enter=標準（建議，以成員人格取代 Codex 的寫程式指示）  C=相容模式（只有出現 PROVIDER_CLI_INSTRUCTIONS_REJECTED 時才用）：'))}
  await registry.set(name,pick,options);console.log(`\nPASS 已登記 ${name}：${pick}${options.compat?'（相容模式）':''}`);
  if(name==='codex')console.log('下一步：回 App「模型連線」→「加入模型」→ 範例選「ChatGPT（Codex CLI，訂閱）」，再指定給成員。登入由 Codex 自己續期。');
 }
 console.log('AI聊天室 · 模型 key 與官方 CLI 設定\n只保存 key 與 CLI 位置，不會送出任何模型請求、不會扣款。絕對不要把 key 貼到聊天裡。');
 while(true){
  await show();
  console.log('────────────────────────────\n要做什麼？\n  1 = 輸入／更換 API key\n  2 = 停用 API key\n  3 = 登記官方 CLI（Claude Code／Codex／Grok）\n  Enter = 結束');
  const a=await ask('請輸入編號：');
  if(a==='1')await setKey();else if(a==='2')await clearKey();else if(a==='3')await registerCli();else break;
 }
 console.log('結束。回到 App「模型連線」頁按「重新整理」就會看到最新狀態。');
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename)main().catch(e=>{console.error('FAIL '+(e.code&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'PROVIDER_SETUP_FAILED'));process.exitCode=1});
