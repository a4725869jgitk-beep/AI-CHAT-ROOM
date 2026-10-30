import React,{useState} from 'react';
import {api} from './read-network';
import {explainError} from './error-text';
import {confirmInput} from './confirm-input';

type M={id:string;marker:string;name:string;archived?:number};

// Neutral starting point for a persona. Shipped also as templates/persona-template.md.
export const PERSONA_TEMPLATE=`【名字】（例：小花）
【身分】你是誰、和使用者是什麼關係（例：使用者的讀書夥伴）
【說話方式】語氣、口頭禪、常用的稱呼（例：稱呼使用者為「你」，語氣輕鬆，偶爾用顏文字）
【擅長】你最想幫忙的事情（例：整理想法、討論書和電影）
【界線】不想做或不該做的事（例：不替其他成員發言；不知道就直說）
【和其他成員】在群聊裡怎麼互動（例：先回應使用者，再補充其他成員沒提到的地方）`;

export function MemberAdmin({owner,members,onChanged}:{owner:boolean;members:M[];onChanged:()=>Promise<void>}){
 const [marker,setMarker]=useState('💬'),[name,setName]=useState(''),[persona,setPersona]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [editing,setEditing]=useState<string|null>(null),[editName,setEditName]=useState(''),[editMarker,setEditMarker]=useState(''),[archiving,setArchiving]=useState<string|null>(null),[word,setWord]=useState('');
 async function act(fn:()=>Promise<string>){setBusy(true);setMessage('');try{setMessage(await fn());await onChanged()}catch(e){setMessage(explainError((e as Error).message))}finally{setBusy(false)}}
 if(!owner)return null;
 const active=members.filter(m=>!m.archived),archived=members.filter(m=>m.archived);
 return <section className="card member-admin">
  <h2>成員管理</h2>
  {!active.length&&<p className="notice">還沒有任何成員。先在下面新增一位，再到「模型連線」決定她／他要用哪個模型；沒接上連線前是模擬回覆。</p>}
  <fieldset disabled={busy}>
   <legend>新增成員</legend>
   <div className="member-new-row"><label>圖示<input className="marker-input" value={marker} maxLength={8} onChange={e=>setMarker(e.target.value)}/></label><label>名字<input value={name} maxLength={40} placeholder="例如：小花" onChange={e=>setName(e.target.value)}/></label></div>
   <label>人格設定（選填，之後也能在下面的成員卡片裡修改；最多 8000 字）<textarea rows={6} value={persona} maxLength={8000} onChange={e=>setPersona(e.target.value)}/></label>
   <div className="actions"><button type="button" onClick={()=>setPersona(PERSONA_TEMPLATE)}>套用範本</button><button type="button" disabled={!name.trim()} onClick={()=>void act(async()=>{const m=await api('/characters',{name:name.trim(),marker:marker.trim()||'💬',...(persona.trim()?{persona}:{})});setName('');setPersona('');return `已新增 ${m.marker} ${m.name}。`})}>新增</button></div>
   <small>人格不要寫進 API key、密碼等秘密；本 App 會擋下看起來像秘密的內容。</small>
  </fieldset>
  {active.length>0&&<details><summary>改名、換圖示或封存（{active.length} 位）</summary>{active.map(m=><div className="member-admin-row" key={m.id}>
   <strong>{m.marker} {m.name}</strong>
   {editing===m.id?<span className="inline-review"><input className="marker-input" value={editMarker} maxLength={8} onChange={e=>setEditMarker(e.target.value)}/><input value={editName} maxLength={40} onChange={e=>setEditName(e.target.value)}/><button disabled={busy||!editName.trim()} onClick={()=>void act(async()=>{await api(`/characters/${m.id}/profile`,{name:editName.trim(),marker:editMarker.trim()||'💬'});setEditing(null);return '已更新。'})}>保存</button><button onClick={()=>setEditing(null)}>取消</button></span>
    :<button disabled={busy} onClick={()=>{setEditing(m.id);setEditName(m.name);setEditMarker(m.marker)}}>改名／換圖示</button>}
   {archiving===m.id?<span className="inline-review"><label>輸入 ARCHIVE_MEMBER<input value={word} autoComplete="off" onChange={e=>setWord(confirmInput(e.target.value))}/></label><button className="danger" disabled={busy||word!=='ARCHIVE_MEMBER'} onClick={()=>void act(async()=>{await api(`/characters/${m.id}/archive`,{confirmation:word});setArchiving(null);return `${m.name} 已封存：聊天時不會出現，對話紀錄和人格都保留，可以隨時恢復。`})}>確認封存</button><button onClick={()=>setArchiving(null)}>取消</button></span>
    :<button disabled={busy} onClick={()=>{setArchiving(m.id);setWord('')}}>封存…</button>}
  </div>)}</details>}
  {archived.length>0&&<details><summary>已封存的成員（{archived.length} 位）</summary>{archived.map(m=><div className="member-admin-row" key={m.id}><span>{m.marker} {m.name}</span><button disabled={busy} onClick={()=>void act(async()=>{await api(`/characters/${m.id}/restore`,{});return `${m.name} 已恢復。`})}>恢復</button></div>)}</details>}
  {message&&<p role="status">{message}</p>}
 </section>;
}

export function AppNameCard({owner,name,onSaved}:{owner:boolean;name:string;onSaved:(n:string)=>void}){
 const [value,setValue]=useState(name),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 if(!owner)return null;
 return <section className="card"><h2>App 名稱</h2><p>顯示在側欄、配對頁和匯出檔的名稱。不會送給模型。</p>
  <label>名稱<input value={value} maxLength={40} onChange={e=>setValue(e.target.value)}/></label>
  <div className="actions"><button disabled={busy||!value.trim()} onClick={()=>{setBusy(true);setMessage('');api('/app-name',{name:value.trim()}).then((v:{name:string})=>{onSaved(v.name);setMessage('已保存。')}).catch(e=>setMessage(explainError((e as Error).message))).finally(()=>setBusy(false))}}>保存</button><button disabled={busy} onClick={()=>{setBusy(true);api('/app-name',{name:''}).then((v:{name:string})=>{setValue(v.name);onSaved(v.name);setMessage('已改回預設名稱。')}).catch(e=>setMessage(explainError((e as Error).message))).finally(()=>setBusy(false))}}>改回預設</button></div>
  <small>手機主畫面上的 App 名稱，在加入主畫面時可以自己改。</small>
  {message&&<p role="status">{message}</p>}
 </section>;
}
