import React,{useState} from 'react';
import {confirmInput} from './confirm-input';
import {systemAPI} from './SystemPanels';
import {mediaURL,fileToBase64,mediaMessage,portraitsFor,type MediaView,type Outfit} from './media-state';

type Person={id:string;name:string;marker:string};
type Asset={id:string;mime:string;bytes:number;width:number;height:number;label:string;usedBy:string[]};
type Library={version:number;settings:MediaView['settings'];assets:Asset[];count:number;totalBytes:number};
const assetName=(a:Asset)=>(a.label||a.id.slice(4,12))+` · ${a.width}×${a.height}`;
const mib=(n:number)=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(n<10485760?1:0)+' MiB';

function ImageSelect({label,value,assets,disabled,onChange}:{label:string;value:string|null|undefined;assets:Asset[];disabled:boolean;onChange:(id:string|null)=>void}){
 return <label className="media-select">{label}<span>{value&&<img src={mediaURL(value)} alt=""/>}<select disabled={disabled} value={value||''} onChange={e=>onChange(e.target.value||null)}><option value="">（不使用）</option>{assets.map(a=><option key={a.id} value={a.id}>{assetName(a)}</option>)}</select></span></label>
}

// 成員頁：圖庫＋每位成員（與擁有者）的頭像、立繪服裝。只有 Windows 本機擁有者能改。
export function AppearancePanel({owner,members,onChanged}:{owner:boolean;members:Person[];onChanged:()=>Promise<void>}){
 const [lib,setLib]=useState<Library|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[label,setLabel]=useState(''),[deleting,setDeleting]=useState(''),[word,setWord]=useState(''),[outfitName,setOutfitName]=useState<Record<string,string>>({}),[outfitImage,setOutfitImage]=useState<Record<string,string>>({});
 async function load(){setLib(await systemAPI('media-library'))}
 async function act(fn:()=>Promise<void>,done=''){setBusy(true);setMessage('');try{await fn();await load();await onChanged();if(done)setMessage(done)}catch(e){setMessage(mediaMessage(e));if((e as Error).message==='MEDIA_SETTINGS_CONFLICT')await load().catch(()=>{})}finally{setBusy(false)}}
 const change=(body:object,done='已保存。')=>act(async()=>{await systemAPI('media-change',{expectedVersion:lib!.version,...body})},done);
 if(!owner)return <section className="card"><h2>外觀與圖片</h2><p>背景、頭像與立繪只能在 Windows 本機擁有者視窗設定；這台裝置可以看到設定好的圖片。</p></section>;
 return <section className="card appearance"><h2>外觀與圖片（只存本機）</h2><p>圖片存進本機資料庫，不會上傳或外送，並自動包含在系統備份裡。只接受 PNG／JPEG／WebP／GIF，單張最大 8 MiB；判斷依據是檔案內容，不看副檔名。</p>
  {!lib?<button disabled={busy} onClick={()=>void act(async()=>{})}>讀取圖庫</button>:<>
  <fieldset disabled={busy}><label>新圖片名稱（選填，例如「小花・婚紗」）<input value={label} maxLength={60} onChange={e=>setLabel(e.target.value)}/></label><label>選擇圖片檔<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;void act(async()=>{if(file.size>8*1024*1024)throw Error('MEDIA_IMAGE_TOO_LARGE');const r=await systemAPI('media-upload',{dataBase64:await fileToBase64(file),label:label.trim()});setLabel('');setMessage(r.duplicate?'這張圖已經在圖庫裡，沒有重複保存。':'已加入圖庫。')})}}/></label></fieldset>
  <p>圖庫 {lib.count} 張 · {mib(lib.totalBytes)}／256 MiB</p>
  <div className="media-grid">{lib.assets.map(a=><figure key={a.id}><img src={mediaURL(a.id)} alt={a.label||'圖片'} loading="lazy"/><figcaption>{assetName(a)}<small>{mib(a.bytes)} · {a.usedBy.length?'使用中 '+a.usedBy.length+' 處':'未使用'}</small><input className="media-name" aria-label={'圖片名稱 '+(a.label||a.id)} key={a.id+':'+a.label} defaultValue={a.label} placeholder="（未命名）" maxLength={60} disabled={busy} onBlur={e=>{const label=e.target.value.trim();if(label!==a.label)void act(async()=>{await systemAPI('media-rename',{assetId:a.id,label})},'已改名。')}} onKeyDown={e=>{if(e.key==='Enter')(e.target as HTMLInputElement).blur()}}/>{a.usedBy.length?<small>使用中的圖片不能刪除；先在下方改用別張。</small>:deleting===a.id?<span className="confirm-box" role="alertdialog" aria-label="確認刪除圖片"><b>確定刪除「{a.label||'未命名圖片'}」？</b><small>刪除後無法復原（舊備份裡仍會有）。</small><button className="danger" disabled={busy} onClick={()=>void act(async()=>{await systemAPI('media-delete',{assetId:a.id,confirmation:'DELETE_IMAGE'});setDeleting('')},'已從圖庫刪除。')}>確定刪除</button><button disabled={busy} onClick={()=>setDeleting('')}>取消</button></span>:<button disabled={busy} onClick={()=>setDeleting(a.id)}>刪除</button>}</figcaption></figure>)}</div>
  <h3>房間背景</h3><ImageSelect label="所有房間的預設背景（個別房間可在聊天頁另選）" value={lib.settings.defaultBackground} assets={lib.assets} disabled={busy} onChange={id=>void change({op:'background',roomId:'*',assetId:id})}/>
  <h3>頭像與立繪</h3><ImageSelect label="你的頭像" value={lib.settings.avatars.user} assets={lib.assets} disabled={busy} onChange={id=>void change({op:'avatar',characterId:'user',assetId:id})}/>
  {members.map(m=>{const outfits:Outfit[]=lib.settings.outfits[m.id]||[];return <details key={m.id} className="member-appearance"><summary>{m.marker} {m.name} · 服裝 {outfits.length} 套</summary>
   <ImageSelect label="頭像" value={lib.settings.avatars[m.id]} assets={lib.assets} disabled={busy} onChange={id=>void change({op:'avatar',characterId:m.id,assetId:id})}/>
   {outfits.map(o=><div key={o.id} className="outfit-row"><img src={mediaURL(o.assetId)} alt=""/><div><strong>{o.name}</strong>{lib.settings.defaultOutfit[m.id]===o.id&&<small>預設服裝</small>}<div className="actions"><select disabled={busy} value={o.assetId} aria-label={'更換 '+o.name+' 的圖片'} onChange={e=>void change({op:'outfit-image',characterId:m.id,outfitId:o.id,assetId:e.target.value})}>{lib.assets.map(a=><option key={a.id} value={a.id}>{assetName(a)}</option>)}</select>{lib.settings.defaultOutfit[m.id]!==o.id&&<button disabled={busy} onClick={()=>void change({op:'outfit-default',characterId:m.id,outfitId:o.id})}>設為預設</button>}<input aria-label={'服裝名稱 '+o.name} key={o.name} defaultValue={o.name} maxLength={60} disabled={busy} onBlur={e=>{const name=e.target.value.trim();if(name&&name!==o.name)void change({op:'outfit-rename',characterId:m.id,outfitId:o.id,name},'已改名。');else e.target.value=o.name}}/><button disabled={busy} onClick={()=>void change({op:'outfit-remove',characterId:m.id,outfitId:o.id},'已移除這套服裝（圖片仍在圖庫）。')}>移除這套</button></div></div></div>)}
   {outfits.length<20&&<div className="outfit-add"><label>新服裝名稱（例如「常服」「婚紗」）<input value={outfitName[m.id]||''} maxLength={60} onChange={e=>setOutfitName({...outfitName,[m.id]:e.target.value})}/></label><label>立繪圖片<select value={outfitImage[m.id]||''} onChange={e=>setOutfitImage({...outfitImage,[m.id]:e.target.value})}><option value="">（從圖庫選擇）</option>{lib.assets.map(a=><option key={a.id} value={a.id}>{assetName(a)}</option>)}</select></label><button disabled={busy||!(outfitName[m.id]||'').trim()||!outfitImage[m.id]} onClick={()=>void change({op:'outfit-add',characterId:m.id,assetId:outfitImage[m.id],name:(outfitName[m.id]||'').trim()},'已新增服裝。').then(()=>{setOutfitName({...outfitName,[m.id]:''});setOutfitImage({...outfitImage,[m.id]:''})})}>新增服裝</button></div>}
  </details>})}
 </>}{message&&<p role="status">{message}</p>}</section>
}

// 聊天頁：各成員在本房間的服裝（所有配對裝置都能換，擁有者可決定）、
// 本房間背景（只限本機擁有者），以及立繪顯示開關（每台裝置各自記住）。
async function chooseRoomOutfit(body:object){const r=await fetch('/api/media/room-outfit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Chatroom-Action':'1'},body:JSON.stringify(body)}),v=await r.json();if(!r.ok)throw Error(v.message||'更換服裝失敗');return v}
export function ChatAppearance({owner,roomId,members,selected,view,portraits,onPortraits,onChanged}:{owner:boolean;roomId:string;members:Person[];selected:string[];view:MediaView;portraits:boolean;onPortraits:(on:boolean)=>void;onChanged:()=>Promise<void>}){
 const [lib,setLib]=useState<Library|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const hasOutfits=members.some(m=>(view.settings.outfits[m.id]||[]).length),s=view.settings;
 const dressable=members.filter(m=>(s.outfits[m.id]||[]).length&&(selected.includes(m.id)||s.roomOutfits[roomId]?.[m.id]));
 async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn()}catch(e){setMessage(mediaMessage(e))}finally{await onChanged().catch(()=>{});setBusy(false)}}
 const outfit=(characterId:string,outfitId:string|null)=>run(async()=>{await chooseRoomOutfit({expectedVersion:view.version,roomId,characterId,outfitId})});
 const background=(assetId:string|null)=>run(async()=>{const current=lib||await systemAPI('media-library');await systemAPI('media-change',{expectedVersion:current.version,op:'background',roomId,assetId});setLib(await systemAPI('media-library'))});
 return <div className="chat-appearance"><label className="portrait-toggle"><input type="checkbox" checked={portraits} disabled={!hasOutfits} onChange={e=>onPortraits(e.target.checked)}/> 顯示立繪{!hasOutfits&&'（尚未設定服裝）'}</label>
  {roomId&&(dressable.length>0||owner)&&<details onToggle={e=>{if(owner&&(e.target as HTMLDetailsElement).open&&!lib)void systemAPI('media-library').then(setLib).catch(e=>setMessage(mediaMessage(e)))}}><summary>本房間外觀</summary><fieldset disabled={busy}>
   {dressable.map(m=><label key={m.id}>{m.marker} {m.name} 在本房間的服裝<select value={s.roomOutfits[roomId]?.[m.id]||''} onChange={e=>void outfit(m.id,e.target.value||null)}><option value="">跟隨預設（{(s.outfits[m.id].find(o=>o.id===s.defaultOutfit[m.id])||{name:'無'}).name}）</option>{s.outfits[m.id].map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>)}
   {!dressable.length&&<small>勾選的成員還沒有服裝；服裝在「成員」頁新增。</small>}
   {owner&&(lib?<ImageSelect label="本房間背景（不選則用預設背景）" value={lib.settings.roomBackgrounds[roomId]} assets={lib.assets} disabled={busy} onChange={id=>void background(id)}/>:<p>讀取圖庫中…</p>)}
   <small>{owner?'圖庫、頭像和新增服裝在「成員」頁設定。':'這台裝置可以換服裝；背景、頭像與圖庫要在 Windows 本機設定。'}</small></fieldset>{message&&<p role="status">{message}</p>}</details>}
 </div>
}

export function PortraitStage({view,roomId,memberIds,members}:{view:MediaView;roomId:string;memberIds:string[];members:Person[]}){
 const list=portraitsFor(view,roomId,memberIds);if(!list.length)return null;
 return <div className="portrait-stage" aria-label="成員立繪">{list.map(p=>{const m=members.find(x=>x.id===p.characterId);return <figure key={p.characterId}><img src={p.url} alt={(m?.name||'')+'・'+p.outfit.name}/><figcaption>{m?.marker} {m?.name} · {p.outfit.name}</figcaption></figure>})}</div>
}
