import React,{useEffect,useState} from 'react';
import {systemAPI} from './SystemPanels';
import {confirmInput} from './confirm-input';
import {explainError} from './error-text';

type Analysis={chars:number;lines:number;datedLines:number;oldest:string|null;newest:string|null;mode:string;recentStartLine:number;recentChars:number};
type Source={name:string;blocks:number;kept:number;duplicates:number;oldest:string|null;newest:string|null;undated:boolean;chars:number;importedAt:string;recent:'all'|'partial'|'none'|'unknown';new?:boolean};
type MemberView={id:string;marker:string;name:string;version:number|null;analysis:Analysis|null;sources:Source[];history:{version:number;source_name:string;at:string;chars:number}[]};
type Preview=Analysis&{ticketId:string;characterId:string;sourceName:string;restoreOf:number|null;importMode:'add'|'replace'|'restore';sources:Source[];duplicatesDropped:number;recentHead:string;recentTail:string};
type Price={label:string;in:number|null;cached:number|null;kind:string};

// Rough extra cost per message, from the prices the owner entered for the member's model.
const costLine=(price:Price|undefined,provider:string,chars:number)=>{if(provider==='mock')return '這位成員目前是模擬回覆，不會送出，也不計費。';if(!price)return '';if(price.kind==='cli')return '走訂閱，會用掉訂閱額度、回覆變慢一點；超出方案或部分模型（如 Fable）可能另扣點數。';const tokens=Math.ceil(chars*1.1);if(price.in===null)return `每則訊息約多 ${tokens.toLocaleString()} tokens（「${price.label}」沒有填價格，無法估算費用）。`;const full=tokens*price.in/1e6,hit=price.cached!==null?tokens*price.cached/1e6:null;return `每則訊息約多 ${tokens.toLocaleString()} tokens：快取未命中約 US$${full.toFixed(4)}${hit!==null?`，命中後約 US$${hit.toFixed(4)}`:''}（${price.label}）`};
const recentText:Record<Source['recent'],string>={all:'每次帶入',partial:'部分每次帶入，較早的查詢才讀',none:'查詢才讀（寫「查：」時才找）',unknown:'依字數取最後一段'};
function SourceTable({sources}:{sources:Source[]}){return <table className="context-sources"><thead><tr><th>檔案</th><th>時間範圍</th><th>讀取方式</th><th>段落</th></tr></thead><tbody>{sources.map((x,i)=><tr key={i} className={x.new?'new':''}><td>{x.new?'🆕 ':''}{x.name}</td><td>{x.undated?`沒有日期（以匯入時間 ${x.oldest} 定位）`:`${x.oldest} ～ ${x.newest}`}</td><td>{recentText[x.recent]}</td><td>{x.kept}{x.duplicates?`（重複略過 ${x.duplicates}）`:''}</td></tr>)}</tbody></table>}
const modeText=(m:string)=>m.startsWith('dated')?'依檔案內的日期取最後 14 天':'檔案內沒有足夠的日期，改取最後 3 萬字';

export function ContextPanel({owner}:{owner:boolean}){
 const [view,setView]=useState<MemberView[]|null>(null),[member,setMember]=useState(''),[providerOf,setProviderOf]=useState<Record<string,string>>({}),[prices,setPrices]=useState<Record<string,Price>>({}),[mode,setMode]=useState<'add'|'replace'>('add'),[preview,setPreview]=useState<Preview|null>(null),[word,setWord]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[stopWord,setStopWord]=useState('');
 async function act(fn:()=>Promise<string|void>){setBusy(true);setMessage('');try{const m=await fn();if(m)setMessage(m)}catch(e){setMessage(explainError((e as Error).message))}finally{setBusy(false)}}
 async function load(){const v=(await systemAPI('context-view')).members as MemberView[];setView(v);setMember(m=>m||v[0]?.id||'');try{const r=await fetch('/api/characters',{credentials:'same-origin'});if(r.ok)setProviderOf(Object.fromEntries((await r.json()).map((c:any)=>[c.id,c.config?.provider||'mock'])));const mr=await fetch('/api/models',{credentials:'same-origin'});if(mr.ok)setPrices(Object.fromEntries((await mr.json()).models.map((m:any)=>[m.id,{label:m.label,in:m.prices.in,cached:m.prices.cached,kind:m.kind}])))}catch{}}
 useEffect(()=>{if(owner)void act(load)},[owner]);
 if(!owner)return null;
 const current=view?.find(m=>m.id===member);
 return <div className="context-panel"><h2>成員脈絡匯入</h2>
  <p>把你和某位成員在官方 app 的<b>對話紀錄</b>（.txt／.md）匯入，可以一次選好幾個檔案，之後也能再追加。重複的段落只留一份，全部依日期排好。整份保存在主機的資料庫裡（隨備份保存），每次匯入都是新版本，舊版不會刪除。</p>
  <ul><li>平常聊天只會帶<b>最近兩週</b>：以所有檔案裡<b>最新的日期</b>往回算 14 天（沒有日期的檔案以匯入時間定位）。</li><li>想問更早的事，在訊息第一行寫 <code>查：關鍵字</code>（例如 <code>查：生日 蛋糕</code>），本 App 才會到完整紀錄裡找相關段落，<b>只附在那一則</b>。</li></ul>
  {!view?<p>讀取中…</p>:<>
   <div className="context-members">{view.map(m=><button key={m.id} className={m.id===member?'active':''} disabled={busy} onClick={()=>{setMember(m.id);setPreview(null);setWord('')}}>{m.marker} {m.name}{m.version!==null?` · v${m.version}`:' · 未匯入'}</button>)}</div>
   {current&&<div className="card">
    <h3>{current.marker} {current.name}</h3>
    {current.analysis?<><p>目前使用 v{current.version} · 全文 {current.analysis.chars.toLocaleString()} 字 · 日期 {current.analysis.oldest||'—'} ～ {current.analysis.newest||'—'} · 平常帶入 {current.analysis.recentChars.toLocaleString()} 字（{modeText(current.analysis.mode)}）<br/><small>{costLine(prices[providerOf[current.id]],providerOf[current.id]||'mock',current.analysis.recentChars)}</small></p>{current.sources.length>0&&<SourceTable sources={current.sources}/>}</>:<p>尚未匯入；聊天時不會帶入任何脈絡。</p>}
    {current.version!==null&&<div role="radiogroup" aria-label="匯入方式"><label><input type="radio" checked={mode==='add'} onChange={()=>setMode('add')}/>追加到目前內容（重複段落自動略過）</label><label><input type="radio" checked={mode==='replace'} onChange={()=>setMode('replace')}/>只用這次選的檔案（舊版仍保留在版本紀錄）</label></div>}
    <label>選擇脈絡檔（.txt／.md，可多選，合計最大 8 MB）<input type="file" multiple accept=".txt,.md,text/plain,text/markdown" disabled={busy} onChange={e=>{const list=[...(e.target.files||[])];e.target.value='';if(!list.length)return;void act(async()=>{if(list.length>20||list.reduce((n,f)=>n+f.size,0)>8*1024*1024)throw Error('CONTEXT_TEXT_INVALID');const files=await Promise.all(list.map(async f=>({name:f.name,text:await f.text()})));setPreview(await systemAPI('context-preview',{characterId:member,files,mode:current.version===null?'replace':mode}));setWord('')})}}/></label>
    {preview&&preview.characterId===member&&<div className="inline-review">
     <p className="target-banner">要{preview.restoreOf?`回復到 v${preview.restoreOf}`:preview.importMode==='add'?'追加':'匯入'}的是：{current.name} 的脈絡「{preview.sourceName}」{preview.duplicatesDropped>0?`（重複段落略過 ${preview.duplicatesDropped} 段）`:''}</p><SourceTable sources={preview.sources}/>
     <p>全文 {preview.chars.toLocaleString()} 字／{preview.lines.toLocaleString()} 行 · 找到 {preview.datedLines} 行日期（{preview.oldest||'—'} ～ {preview.newest||'—'}）</p>
     <p>平常帶入：從第 {preview.recentStartLine} 行開始，共 {preview.recentChars.toLocaleString()} 字（{modeText(preview.mode)}{preview.mode.includes('trimmed')?'；兩週內容太長，已從前面整行裁到 4 萬字':''}）</p>
     <p><small>{costLine(prices[providerOf[member]],providerOf[member]||'mock',preview.recentChars)}</small></p>
     <details><summary>看平常帶入內容的開頭與結尾</summary><pre className="context-sample">{preview.recentHead}{'\n…\n'}{preview.recentTail}</pre></details>
     <label>輸入 SAVE_CONTEXT<input value={word} disabled={busy} autoComplete="off" onChange={e=>setWord(confirmInput(e.target.value))}/></label>
     <button className="danger" disabled={busy||word!=='SAVE_CONTEXT'} onClick={()=>void act(async()=>{const r=await systemAPI('context-save',{ticketId:preview.ticketId,confirmation:word});setPreview(null);setWord('');await load();return `${current.name} 的脈絡${r.restored?'已回復到':'已保存為'} v${r.version}。下一則訊息開始生效。`})}>保存並使用</button><button disabled={busy} onClick={()=>setPreview(null)}>取消</button>
     {word!=='SAVE_CONTEXT'&&<small className="why-disabled">確認字需完全等於 SAVE_CONTEXT</small>}
    </div>}
    {current.history.length>0&&<details><summary>版本紀錄（{current.history.length}）</summary>{current.history.map(h=><p key={h.version}>v{h.version} · {h.source_name} · {h.chars.toLocaleString()} 字 · {new Date(h.at).toLocaleString()} {h.version!==current.version&&<button disabled={busy} onClick={()=>void act(async()=>{setPreview(await systemAPI('context-restore-preview',{characterId:member,version:h.version}));setWord('')})}>預覽回復這版</button>}</p>)}</details>}
    {current.version!==null&&<p><label>停止帶入脈絡（版本都保留），輸入 STOP_CONTEXT<input value={stopWord} disabled={busy} onChange={e=>setStopWord(confirmInput(e.target.value))}/></label><button disabled={busy||stopWord!=='STOP_CONTEXT'} onClick={()=>void act(async()=>{await systemAPI('context-stop',{characterId:member,confirmation:stopWord});setStopWord('');await load();return '已停止帶入；需要時可從版本紀錄回復。'})}>停止帶入</button></p>}
   </div>}
  </>}
  {message&&<p role="status">{message}</p>}
 </div>;
}
