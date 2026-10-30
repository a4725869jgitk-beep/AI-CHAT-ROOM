// Setup-Providers.cmd: the ONLY place where API keys are entered.
// It lists exactly the models added in the App (「模型連線」→「加入模型」), reads them from the App's own
// database (read-only), and stores a key for the model you pick. Keys are typed into this console (never
// echoed), protected with Windows DPAPI for the current Windows user and stored as new files.
// Nothing here sends a model request or changes the App's settings.
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {join,resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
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

const run=(file,args)=>new Promise(res=>execFile(file,args,{windowsHide:true,timeout:30000,env:cleanEnv()},(err,out,errOut)=>res({ok:!err,out:String(out||'').trim(),err:String(errOut||'').trim()})));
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
const ask=async q=>{const r=createInterface({input:stdin,output:stdout});try{return (await r.question(q)).trim()}finally{r.close()}};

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
  const cli=await ask('登記哪個官方 CLI？1=claude  2=grok（Enter 取消）：');const name=cli==='1'?'claude':cli==='2'?'grok':null;if(!name){console.log('已取消。');return}
  const where=await run(join(process.env.SystemRoot||'C:\\Windows','System32','where.exe'),[name+'.exe']);
  const found=where.ok?where.out.split(/\r?\n/).map(s=>s.trim()).filter(s=>/\.exe$/i.test(s)):[];
  if(!found.length){console.log(`找不到 ${name}.exe。請先安裝官方 CLI（${name==='claude'?'Claude Code':'Grok CLI'}），並在一般終端機用 ${name==='claude'?'claude 然後 /login':'grok login'} 登入你的訂閱帳號，再回來登記。`);return}
  found.forEach((f,i)=>console.log(`  ${i+1}. ${f}`));
  const pick=found[Number(await ask('選擇要登記的路徑編號（Enter 取消）：'))-1];if(!pick){console.log('已取消。');return}
  const ver=await run(pick,['--version']);console.log('版本：'+(ver.out||ver.err||'無法讀取'));
  if(name==='claude'){const st=await run(pick,['auth','status','--text']);console.log('登入狀態：\n'+(st.out||st.err||'無法讀取'));if(!/claude\.ai|subscription|訂閱|Pro|Max/i.test(st.out))console.log('注意：看起來不是以 Claude 訂閱登入。App 會移除 ANTHROPIC_API_KEY 等環境變數，避免改走 API 計費；請先用 claude 然後 /login 以訂閱帳號登入。')}
  await registry.set(name,pick);console.log(`PASS 已登記 ${name}：${pick}`);
 }
 console.log('AI聊天室 · 模型 key 與官方 CLI 設定\n只保存 key 與 CLI 位置，不會送出任何模型請求、不會扣款。絕對不要把 key 貼到聊天裡。');
 while(true){
  await show();
  const a=await ask('1=輸入／更換 API key  2=停用 API key  3=登記官方 CLI  Enter=結束：');
  if(a==='1')await setKey();else if(a==='2')await clearKey();else if(a==='3')await registerCli();else break;
 }
 console.log('結束。回到 App「模型連線」頁按「重新整理」就會看到最新狀態。');
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename)main().catch(e=>{console.error('FAIL '+(e.code&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'PROVIDER_SETUP_FAILED'));process.exitCode=1});
