import React,{useEffect,useState} from 'react';
import {confirmInput} from './confirm-input';
import {explainError} from './error-text';
import {api} from './read-network';

type LimitMode='none'|'usd'|'calls';
type Usage={month:string;calls:number;callsToday:number;unsettled:number;spentUsd:number|null;reportedCostCalls?:number;unknownCostCalls?:number;cacheHitRate:number|null;unreportedCacheCalls:number;limit:{mode:LimitMode;period?:'day'|'month';base?:number;topups?:number;cap?:number;used?:number;remaining?:number}};
export type ModelView={id:string;label:string;kind:'api'|'cli';baseUrl:string|null;model:string;cli:string|null;keyMode:'required'|'none';keyFrom:string|null;prices:{in:number|null;out:number|null;cached:number|null};maxOutputTokens:number;limit:{mode:LimitMode;usd:number|null;calls:number|null;period:'day'|'month'|null};allowPhones:boolean;effort:string|null;webSearch:boolean;searchSupported:boolean;firstSendDone:boolean;paused:boolean;archived:boolean;billingMode:string;key:{required:boolean;owner?:string;ownerLabel?:string;present?:boolean;hint?:string};cliPath?:string|null;ready:boolean;users:{id:string;name:string;marker:string}[];usage:Usage};
type Example={example:string;label:string;kind:'api'|'cli';baseUrl?:string;model:string;keyMode?:'required'|'none';cli?:string;note:string};
type Member={id:string;marker:string;name:string;archived?:number;config:{provider:string}};
type Draft={label:string;kind:'api'|'cli';baseUrl:string;model:string;keyMode:'required'|'none';keyFrom:string;cli:string;priceIn:string;priceOut:string;priceCached:string;limitMode:LimitMode;limitUsd:string;limitCalls:string;limitPeriod:'day'|'month';allowPhones:boolean;maxOutputTokens:string;effort:string;webSearch:boolean};

const usd=(n?:number|null)=>n===undefined||n===null?'—':'US$'+n.toFixed(n<0.1&&n>0?4:2);
const str=(n:number|null|undefined)=>n===null||n===undefined?'':String(n);
const blank:Draft={label:'',kind:'api',baseUrl:'',model:'',keyMode:'required',keyFrom:'',cli:'claude',priceIn:'',priceOut:'',priceCached:'',limitMode:'calls',limitUsd:'5',limitCalls:'100',limitPeriod:'day',allowPhones:false,maxOutputTokens:'4096',effort:'',webSearch:false};
const fromModel=(m:ModelView):Draft=>({label:m.label,kind:m.kind,baseUrl:m.baseUrl||'',model:m.model,keyMode:m.keyMode,keyFrom:m.keyFrom||'',cli:m.cli||'claude',priceIn:str(m.prices.in),priceOut:str(m.prices.out),priceCached:str(m.prices.cached),limitMode:m.limit.mode,limitUsd:str(m.limit.usd)||'5',limitCalls:str(m.limit.calls)||'100',limitPeriod:m.limit.period||'day',allowPhones:m.allowPhones,maxOutputTokens:String(m.maxOutputTokens),effort:m.effort||'',webSearch:m.webSearch});
// 0.1.5 思考強度 / 網路搜尋: only what each service really offers (the host checks again).
const EFFORTS:Record<string,string[]>={api:['none','minimal','low','medium','high','xhigh'],claude:['low','medium','high','xhigh','max'],codex:['none','minimal','low','medium','high','xhigh','max'],grok:['low','medium','high','xhigh']};
const EFFORT_TEXT:Record<string,string>={none:'none（不思考）',minimal:'minimal（最少）',low:'low（低）',medium:'medium（中）',high:'high（高）',xhigh:'xhigh（很高）',max:'max（最高）'};
const effortsFor=(d:Draft)=>EFFORTS[d.kind==='api'?'api':d.cli]||[];
const isOpenRouter=(u:string)=>{try{return new URL(u).hostname==='openrouter.ai'}catch{return false}};
export const canSearch=(d:Pick<Draft,'kind'|'cli'|'baseUrl'>)=>d.kind==='cli'?d.cli==='claude'||d.cli==='codex':isOpenRouter(d.baseUrl);
const SEARCH_COST:Record<string,string>={claude:'用你的 Claude 訂閱額度（搜尋會多用幾輪，額度消耗較快）',codex:'用你的 ChatGPT 方案額度',openrouter:'由 OpenRouter 另外收費（固定用 Exa，約每次 US$0.007，以 OpenRouter 公布為準），會算進這個模型的花費。搜尋費用沒有保證上限，所以不能搭配「金額上限」'};
// 0.1.5: official CLI models are picked from a list (typing them was error-prone); 「其他」 still allows any ID.
const OTHER='__other__';
const CLI_MODELS:Record<string,{id:string;label:string}[]>={
 claude:[{id:'sonnet',label:'sonnet（Claude Sonnet，日常建議）'},{id:'opus',label:'opus（Claude Opus，較強、用量較多）'},{id:'haiku',label:'haiku（Claude Haiku，快速）'},{id:'fable',label:'fable（Claude Fable）⚠ 可能用到額外點數'}],
 codex:[{id:'default',label:'default（由 Codex 依你的方案決定，建議）'},{id:'gpt-6.1-sol',label:'gpt-6.1-sol'}],
 grok:[{id:'default',label:'default（由 Grok CLI 決定）'}]};
// Empty price fields are sent as null so they can be cleared.
function body(d:Draft,edit:boolean){
 const n=(v:string)=>v.trim()===''?null:Number(v);
 return {...(edit?{}:{kind:d.kind}),label:d.label,model:d.model,maxOutputTokens:Number(d.maxOutputTokens),allowPhones:d.allowPhones,limitMode:d.limitMode,limitUsd:n(d.limitUsd),limitCalls:n(d.limitCalls),limitPeriod:d.limitPeriod,effort:d.effort,webSearch:d.webSearch&&canSearch(d),
  ...(d.kind==='api'?{baseUrl:d.baseUrl,keyMode:d.keyMode,keyFrom:d.keyMode==='required'?d.keyFrom:'',priceIn:n(d.priceIn),priceOut:n(d.priceOut),priceCached:n(d.priceCached)}:{cli:d.cli})};
}
export function limitText(l:Usage['limit']){
 if(l.mode==='usd')return `本月 ${usd(l.used)}／上限 ${usd(l.cap)}${l.topups?`（含加值 ${usd(l.topups)}）`:''}，剩 ${usd(l.remaining)}`;
 if(l.mode==='calls')return `${l.period==='day'?'今天':'本月'} ${l.used}／${l.cap} 次${l.topups?`（含加值 ${l.topups} 次）`:''}，剩 ${l.remaining} 次`;
 return '不限制';
}

function ModelForm({initial,examples,keyModels,editing,onDone,onCancel}:{initial:Draft;examples:Example[];keyModels:ModelView[];editing?:ModelView;onDone:()=>Promise<void>;onCancel:()=>void}){
 const [d,setD]=useState<Draft>(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[note,setNote]=useState('');
 const set=(patch:Partial<Draft>)=>setD(v=>({...v,...patch}));
 // r6 review: 「其他」 is its own mode, so typing an ID that starts like a listed one (sonnet-custom) keeps the input open.
 const [custom,setCustom]=useState(initial.kind==='cli'&&!!initial.model&&!(CLI_MODELS[initial.cli]||[]).some(x=>x.id===initial.model));
 function useExample(id:string){const e=examples.find(x=>x.example===id);if(!e)return;setNote(e.note);setCustom(e.kind==='cli'&&!(CLI_MODELS[e.cli||'']||[]).some(x=>x.id===e.model));
  set({label:e.label,kind:e.kind,baseUrl:e.baseUrl||'',model:e.model,keyMode:e.keyMode||'required',cli:e.cli||'claude',limitMode:e.kind==='cli'?'calls':e.keyMode==='none'?'none':'calls',limitCalls:e.kind==='cli'?'120':'100',limitPeriod:'day'})}
 const hasPrices=d.priceIn.trim()!==''&&d.priceOut.trim()!=='';
 async function submit(){setBusy(true);setMessage('');try{await api(editing?`/models/${editing.id}`:'/models',body(d,!!editing));await onDone()}catch(e){setMessage(explainError((e as Error).message))}finally{setBusy(false)}}
 return <fieldset className="model-form" disabled={busy}><legend>{editing?`編輯「${editing.label}」`:'加入模型'}</legend>
  {!editing&&<label>從範例填入（之後都可以改）<select value="" onChange={e=>useExample(e.target.value)}><option value="">選擇範例…</option>{examples.map(e=><option key={e.example} value={e.example}>{e.label}</option>)}</select></label>}
  {note&&<p className="hint">{note}</p>}
  <label>名稱（顯示用）<input value={d.label} maxLength={40} onChange={e=>set({label:e.target.value})} placeholder="例如：DeepSeek、我的 Ollama"/></label>
  {!editing&&<div role="radiogroup" aria-label="類型"><label><input type="radio" checked={d.kind==='api'} onChange={()=>set({kind:'api',effort:'',limitMode:d.limitMode==='usd'?'usd':d.limitMode})}/>API（OpenAI 相容，含本機開源模型）</label><label><input type="radio" checked={d.kind==='cli'} onChange={()=>{setCustom(false);set({kind:'cli',effort:'',model:CLI_MODELS[d.cli]?.[0]?.id||'',limitMode:d.limitMode==='usd'?'calls':d.limitMode})}}/>官方 CLI（用你的訂閱）</label></div>}
  {d.kind==='api'?<>
   <label>API 網址（base URL）<input value={d.baseUrl} onChange={e=>set({baseUrl:e.target.value})} placeholder="https://api.example.com/v1" inputMode="url"/></label>
   <small>會自動接上 /chat/completions。外部服務必須是 https；本機服務可以用 http://127.0.0.1。</small>
   <label>模型 ID<input value={d.model} onChange={e=>set({model:e.target.value})} placeholder="服務商文件上的模型名稱"/></label>
   <div role="radiogroup" aria-label="API key"><label><input type="radio" checked={d.keyMode==='required'} onChange={()=>set({keyMode:'required'})}/>需要 API key</label><label><input type="radio" checked={d.keyMode==='none'} onChange={()=>set({keyMode:'none',keyFrom:''})}/>不需要（本機模型）</label></div>
   {d.keyMode==='required'&&<label>key 從哪裡來<select value={d.keyFrom} onChange={e=>set({keyFrom:e.target.value})}><option value="">這個模型自己的 key（在 Setup-Providers.cmd 輸入）</option>{keyModels.filter(m=>m.id!==editing?.id).map(m=><option key={m.id} value={m.id}>沿用「{m.label}」的 key</option>)}</select></label>}
   <details open={hasPrices||d.limitMode==='usd'}><summary>價格（選填，每百萬 token 美元；要用金額上限時必填）</summary>
    <label>輸入<input value={d.priceIn} inputMode="decimal" onChange={e=>set({priceIn:e.target.value})}/></label><label>輸出<input value={d.priceOut} inputMode="decimal" onChange={e=>set({priceOut:e.target.value})}/></label><label>快取命中輸入（沒有就留空）<input value={d.priceCached} inputMode="decimal" onChange={e=>set({priceCached:e.target.value})}/></label>
    <small>照服務商官網的價格填，用來估算花費。實際扣款以服務商帳單為準。</small></details>
  </>:<>
   <label>官方 CLI<select value={d.cli} onChange={e=>{setCustom(false);set({cli:e.target.value,model:CLI_MODELS[e.target.value]?.[0]?.id||'',effort:'',webSearch:false})}}><option value="claude">Claude Code（claude）</option><option value="grok">Grok CLI（grok，實驗性）</option><option value="codex">Codex CLI（codex，ChatGPT 方案）</option></select></label>
   <label>模型<select value={custom?OTHER:d.model} onChange={e=>{const other=e.target.value===OTHER;setCustom(other);set({model:other?'':e.target.value})}}>{(CLI_MODELS[d.cli]||[]).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}<option value={OTHER}>其他（自己輸入模型 ID）</option></select></label>
   {d.kind==='cli'&&d.cli==='claude'&&d.model==='fable'&&<p className="warn">Fable 不一定包含在訂閱額度裡：Pro 方案（以及 Team／Enterprise 的一般席位）從第一次使用就扣<b>額外用量點數（隨用隨付）</b>；Max／Ultra 每週最多一半的額度可用在 Fable，超過後要點數。需要 Claude Code 2.1.255 以上（Fable 5.1）。以 Claude 官方說明為準。</p>}
   {custom&&<label>模型 ID<input value={d.model} onChange={e=>set({model:e.target.value})} placeholder="只能有英數字和 . _ : -，例如 claude-opus-5-5"/></label>}
   <small>先安裝官方 CLI 並用你的訂閱登入，再到 Setup-Providers.cmd 選 3 登記。</small>
  </>}
  <div role="radiogroup" aria-label="使用上限" className="limit-choice"><strong>使用上限</strong>
   <label><input type="radio" checked={d.limitMode==='none'} onChange={()=>set({limitMode:'none'})}/>不限制</label>
   {d.kind==='api'&&<label><input type="radio" checked={d.limitMode==='usd'} onChange={()=>set({limitMode:'usd'})}/>金額上限</label>}
   <label><input type="radio" checked={d.limitMode==='calls'} onChange={()=>set({limitMode:'calls'})}/>次數上限</label>
  </div>
  {d.limitMode==='usd'&&<label>每月最多 US$<input value={d.limitUsd} inputMode="decimal" onChange={e=>set({limitUsd:e.target.value})}/></label>}
  {d.limitMode==='usd'&&!hasPrices&&<p className="warn">金額上限需要先填輸入和輸出的價格。</p>}
  {d.limitMode==='usd'&&d.webSearch&&canSearch(d)&&<p className="warn">開了網路搜尋的模型不能用金額上限（搜尋費用沒有保證上限）。請改用次數上限或不限制，或取消網路搜尋。</p>}
  {d.limitMode==='calls'&&<label className="inline-review">最多<input value={d.limitCalls} inputMode="numeric" onChange={e=>set({limitCalls:e.target.value})}/>次，每<select value={d.limitPeriod} onChange={e=>set({limitPeriod:e.target.value as 'day'|'month'})}><option value="day">天</option><option value="month">月</option></select></label>}
  {d.limitMode==='none'&&d.kind==='api'&&d.keyMode==='required'&&<p className="warn">付費 API 不設上限時，花費只受服務商那邊的額度限制。建議也在服務商網站替這把 key 設上限。</p>}
  <small>用完會停止送出，可以按「加值」讓這個月（或今天）繼續用；下個週期回到這裡的設定。</small>
  <label><input type="checkbox" checked={d.allowPhones} onChange={e=>set({allowPhones:e.target.checked})}/>允許已配對的手機使用這個模型（要先在主機成功送出一次）</label>
  {effortsFor(d).length>0&&<label>思考強度<select value={d.effort} onChange={e=>set({effort:e.target.value})}><option value="">服務預設</option>{effortsFor(d).map(x=><option key={x} value={x}>{EFFORT_TEXT[x]||x}</option>)}</select></label>}
  {effortsFor(d).length>0&&<small>強度越高通常想得越久、用量越多。實際支援哪些等級依模型而定；不支援時服務會回錯誤，改回「服務預設」即可。</small>}
  {canSearch(d)?<><label><input type="checkbox" checked={d.webSearch} onChange={e=>set({webSearch:e.target.checked})}/>網路搜尋（預設關閉）</label>
   <small>開啟後，成員遇到最新消息、近期事件等問題會先上網查，並附上來源網址。花費：{SEARCH_COST[d.kind==='cli'?d.cli:'openrouter']}。</small></>
   :<small>網路搜尋：{d.kind==='cli'?'Grok CLI 目前不支援。':'目前支援 OpenRouter（例如 Qwen、DeepSeek 都可以經 OpenRouter 開搜尋）、Claude Code 和 Codex CLI；其他 API 服務還不支援。'}</small>}
  <details><summary>進階</summary><label>每則回覆最多輸出 tokens<input value={d.maxOutputTokens} inputMode="numeric" onChange={e=>set({maxOutputTokens:e.target.value})}/></label></details>
  <div className="actions"><button className="primary" onClick={()=>void submit()}>{editing?'儲存':'加入'}</button><button onClick={onCancel}>取消</button></div>
  {message&&<p role="status">{message}</p>}
 </fieldset>;
}

function ModelCard({m,members,local,examples,keyModels,onChanged}:{m:ModelView;members:Member[];local:boolean;examples:Example[];keyModels:ModelView[];onChanged:()=>Promise<void>}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[editing,setEditing]=useState(false),[topup,setTopup]=useState(''),[archiving,setArchiving]=useState(false),[word,setWord]=useState(''),[assign,setAssign]=useState('');
 async function act(fn:()=>Promise<string>){setBusy(true);setMessage('');try{setMessage(await fn());await onChanged()}catch(e){setMessage(explainError((e as Error).message))}finally{setBusy(false)}}
 const others=members.filter(x=>!x.archived&&x.config.provider!==m.id);
 const status=m.archived?'已封存':m.paused?'⏸ 暫停中':!m.ready?(m.kind==='cli'?'官方 CLI 未登記':'缺 API key'):'● 可以使用';
 const keyLine=m.kind==='cli'?(m.cliPath?`官方 CLI：${m.cliPath}`:'官方 CLI 還沒登記：執行 Setup-Providers.cmd 選 3'):!m.key.required?'不需要 API key':m.key.owner!==m.id?`沿用「${m.key.ownerLabel}」的 key${m.key.present?'（已設定）':'（那把 key 還沒輸入）'}`:m.key.present?`API key 已設定 ${m.key.hint}`:'API key 還沒輸入：執行 Setup-Providers.cmd 選 1';
 if(editing)return <div className="card model-card"><ModelForm initial={fromModel(m)} examples={examples} keyModels={keyModels} editing={m} onDone={async()=>{setEditing(false);await onChanged()}} onCancel={()=>setEditing(false)}/></div>;
 return <div className={'card model-card'+(m.archived?' archived':'')}>
  <h3>{m.label}</h3><p className="model-status">{status} · {m.kind==='cli'?`${m.cli} CLI（訂閱）`:m.billingMode==='free'?'API（不需要 key）':'API'}</p>
  <p><small>{m.kind==='api'?<>{m.baseUrl} · </>:null}模型 {m.model} · 思考強度 {m.effort?EFFORT_TEXT[m.effort]||m.effort:'服務預設'}{m.searchSupported?` · 網路搜尋${m.webSearch?'開':'關'}`:''}</small></p>
  <p><small>{keyLine}</small></p>
  <p>使用上限：{limitText(m.usage.limit)}{m.usage.spentUsd!==null&&m.limit.mode!=='usd'?` · 本月${m.usage.reportedCostCalls?'（含服務商回報）':'估計'} ${usd(m.usage.spentUsd)}`:''}{m.usage.unknownCostCalls?` · ${m.usage.unknownCostCalls} 次費用未知（沒填單價、服務商也沒回報）`:''} · 本月 {m.usage.calls} 次{m.usage.cacheHitRate!==null?` · 快取命中 ${m.usage.cacheHitRate}%`:''}{m.usage.unsettled>0&&<small>（{m.usage.unsettled} 筆結果不明，以最高可能費用計）</small>}</p>
  {m.prices.in!==null&&<p><small>價格（每百萬 token）：輸入 {usd(m.prices.in)} · 輸出 {usd(m.prices.out)}{m.prices.cached!==null?` · 快取 ${usd(m.prices.cached)}`:''}</small></p>}
  <p>使用的成員：{m.users.length?m.users.map(u=><span key={u.id} className="chip">{u.marker} {u.name}{local&&<button disabled={busy} aria-label={`讓 ${u.name} 改回模擬回覆`} onClick={()=>void act(async()=>{await api(`/characters/${u.id}/config`,{provider:'mock'});return `${u.name} 已改回模擬回覆。`})}>×</button>}</span>):'還沒有'}{m.allowPhones?' · 手機可用':''}</p>
  {!m.archived&&local&&<div className="actions">
   {others.length>0&&<span className="inline-review"><select aria-label="選擇成員" value={assign} disabled={busy} onChange={e=>setAssign(e.target.value)}><option value="">讓成員使用…</option>{others.map(x=><option key={x.id} value={x.id}>{x.marker} {x.name}</option>)}</select><button disabled={busy||!assign} onClick={()=>void act(async()=>{await api(`/characters/${assign}/config`,{provider:m.id});const name=members.find(x=>x.id===assign)?.name;setAssign('');return `${name} 之後會使用「${m.label}」。`})}>指定</button></span>}
   {m.limit.mode!=='none'&&<span className="inline-review"><input aria-label="加值數量" value={topup} inputMode="decimal" placeholder={m.limit.mode==='usd'?'美元':'次數'} onChange={e=>setTopup(e.target.value)}/><button disabled={busy||!topup.trim()} onClick={()=>void act(async()=>{await api(`/models/${m.id}/topup`,{amount:Number(topup)});setTopup('');return m.limit.mode==='usd'?`本月額度已加值 US$${topup}。`:`${m.limit.period==='day'?'今天':'本月'}已加 ${topup} 次。`})}>加值</button></span>}
   <button disabled={busy} onClick={()=>setEditing(true)}>編輯</button>
   <button disabled={busy} onClick={()=>void act(async()=>{await api(`/models/${m.id}/pause`,{paused:!m.paused});return m.paused?'已恢復使用。':'已暫停：使用它的成員暫時不能回覆，設定都保留。'})}>{m.paused?'恢復使用':'暫停'}</button>
   {!archiving?<button disabled={busy} onClick={()=>{setArchiving(true);setWord('')}}>封存…</button>:<span className="inline-review"><label>輸入 ARCHIVE_MODEL<input value={word} disabled={busy} onChange={e=>setWord(confirmInput(e.target.value))}/></label><button className="danger" disabled={busy||word!=='ARCHIVE_MODEL'} onClick={()=>void act(async()=>{await api(`/models/${m.id}/archive`,{confirmation:word});setArchiving(false);return '已封存（用量紀錄與 key 都保留，可以還原）。'})}>確認封存</button><button disabled={busy} onClick={()=>setArchiving(false)}>取消</button></span>}
  </div>}
  {m.archived&&local&&<button disabled={busy} onClick={()=>void act(async()=>{await api(`/models/${m.id}/restore`,{});return '已還原。'})}>還原</button>}
  {message&&<p role="status">{message}</p>}
 </div>;
}

export function ModelPanel({owner,members,onMembersChanged}:{owner:boolean;members:Member[];onMembersChanged:()=>Promise<void>}){
 const [view,setView]=useState<{localOwner:boolean;examples:Example[];models:ModelView[]}|null>(null),[error,setError]=useState(''),[adding,setAdding]=useState(false);
 async function load(){try{setView(await api('/models'));setError('')}catch(e){setError(explainError((e as Error).message))}}
 useEffect(()=>{if(owner)void load()},[owner]);
 if(!owner)return <section className="card"><h2>模型連線</h2><p>請在主機擁有者裝置查看。</p></section>;
 if(!view)return <section className="card"><h2>模型連線</h2><p>{error||'讀取中…'}</p></section>;
 const local=view.localOwner,active=view.models.filter(m=>!m.archived),archived=view.models.filter(m=>m.archived);
 const keyModels=active.filter(m=>m.kind==='api'&&m.keyMode==='required'&&!m.keyFrom);
 const changed=async()=>{await load();await onMembersChanged()};
 return <section className="providers">
  <div className="card"><h2>模型連線</h2>
   <p>這裡沒有預設的模型，全部由你自己加入：任何 OpenAI 相容的 API（DeepSeek、Gemini、OpenRouter……），本機的開源模型（Ollama、LM Studio），或官方 CLI（Claude Code、Grok）。加入後，在卡片上「讓成員使用」。沒指定模型的成員是模擬回覆。</p>
   <p>API key 只在 <b>Setup-Providers.cmd</b> 的黑色視窗輸入（加密保存），清單會和這裡同步。不要把 key 貼到聊天或交給任何 AI。完整步驟見「說明」頁或 docs/MODELS.md。</p>
   <p className="hint">各服務有自己的支援地區與條款。App 不檢查所在地；在不支援的地區使用可能導致帳號被限制或封禁，風險由你自行承擔，作者不負責（說明搜尋「服務地區」）。</p>
   {!local&&<p className="warn">新增、修改、加值、指定成員只能在 Windows 主機本機的視窗操作。</p>}
   {local&&!adding&&<button className="primary" onClick={()=>setAdding(true)}>＋ 加入模型</button>}
   {error&&<p role="status">{error}</p>}
  </div>
  {adding&&<div className="card"><ModelForm initial={blank} examples={view.examples} keyModels={keyModels} onDone={async()=>{setAdding(false);await changed()}} onCancel={()=>setAdding(false)}/></div>}
  {active.length===0&&!adding&&<div className="card"><p>還沒有任何模型。按「＋ 加入模型」開始，可以從範例填入。</p></div>}
  <div className="provider-grid">{active.map(m=><ModelCard key={m.id} m={m} members={members} local={local} examples={view.examples} keyModels={keyModels} onChanged={changed}/>)}</div>
  {archived.length>0&&<details className="card"><summary>已封存的模型（{archived.length}）</summary>{archived.map(m=><ModelCard key={m.id} m={m} members={members} local={local} examples={view.examples} keyModels={keyModels} onChanged={changed}/>)}</details>}
  <button onClick={()=>void load()}>重新整理</button>
 </section>;
}
