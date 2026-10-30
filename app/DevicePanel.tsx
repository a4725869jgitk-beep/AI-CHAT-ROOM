import React,{useEffect,useState} from 'react';
import {PhoneQR} from './PhoneQR';
import {confirmInput} from './confirm-input';
import {systemAPI} from './SystemPanels';
import {api} from './read-network';
export function DeviceList({devices,current,onChanged}:{devices:any[];current:string;onChanged:()=>Promise<void>}){const [ids,setIds]=useState<string[]>([]),[preview,setPreview]=useState<any>(null),[word,setWord]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);async function act(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn()}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}}return <div><p>目前裝置不可列入批次撤銷；不會自動刪除或撤銷舊裝置。</p>{devices.map(d=><label key={d.id}><input type="checkbox" disabled={busy||d.id===current||!!d.revoked_at} checked={ids.includes(d.id)} onChange={e=>{setIds(e.target.checked?[...ids,d.id]:ids.filter(id=>id!==d.id));setPreview(null);setWord('')}}/>{d.label} · {d.role} · {d.id===current?'目前裝置 · ':''}{d.revoked_at?'已撤銷':Date.parse(d.expires_at)<=Date.now()?'已到期':'有效'}<small>最後使用：{d.last_seen_at?new Date(d.last_seen_at).toLocaleString():'未提供'} · 到期：{new Date(d.expires_at).toLocaleString()}{d.id==='local-agent'&&<> · 由本機 AI 代理透過 Agent.cmd 操作，撤銷後它就不能再操作 App</>}</small>{d.id==='local-agent'&&d.revoked_at&&<button type="button" disabled={busy} onClick={e=>{e.preventDefault();void act(async()=>{await api('/devices/local-agent/allow',{});await onChanged();setMessage('已重新允許本機 AI 代理。')})}}>重新允許本機 AI 代理</button>}</label>)}<button disabled={busy||!ids.length} onClick={()=>void act(async()=>{setPreview(await systemAPI('device-revoke-preview',{deviceIds:ids}));setWord('')})}>預覽撤銷選定舊裝置</button>{preview&&<div className="inline-review"><p>將撤銷{preview.devices.length}筆配對；舊裝置會被要求重新配對，不影響官方模型帳號。</p>{preview.devices.map((d:any)=><p key={d.id}>{d.label} · {d.id}</p>)}<label>輸入 REVOKE_SELECTED_DEVICES<input value={word} disabled={busy} onChange={e=>setWord(confirmInput(e.target.value))}/></label><button className="danger" disabled={busy||word!=='REVOKE_SELECTED_DEVICES'} onClick={()=>void act(async()=>{const r=await systemAPI('device-revoke-batch',{ticketId:preview.ticketId,confirmation:word});setPreview(null);setIds([]);await onChanged();setMessage('已撤銷'+r.revoked+'筆舊配對。')})}>確認撤銷選定裝置</button><button disabled={busy} onClick={()=>setPreview(null)}>取消</button></div>}{message&&<p role="status">{message}</p>}</div>}

// Phone access: shows the private HTTPS address(es) and, after generating a one-time code, a QR code that opens
// the address and pairs the phone in one scan.
export function PhoneSetup({code,onCode}:{code:string;onCode:()=>void}){
 const [urls,setUrls]=useState<string[]|null>(null);
 useEffect(()=>{void api('/devices/phone-info').then(v=>setUrls(v.phoneUrls)).catch(()=>setUrls([]))},[]);
 return <div className="phone-setup">
  <h3>手機連線</h3>
  {urls===null?<p>讀取中…</p>:urls.length===0?<p>還沒有手機網址。手機要透過私人 HTTPS（Tailscale）連進來：在主機雙擊 <b>Setup-Phone.cmd</b> 照著做，完成後重新啟動主機，這裡就會出現網址和 QR code。詳細步驟見「說明」頁或 docs/PHONE.md。</p>
   :<p>手機網址：{urls.map(u=><code key={u}>{u}</code>)}<br/><small>手機要先安裝 Tailscale 並登入同一個帳號才連得到。</small></p>}
  <button onClick={onCode}>產生手機單次配對碼</button>
  {code&&<div className="pair-qr">{urls&&urls.length>0&&<><PhoneQR text={`${urls[0]}/#pair=${code}`}/><p>用手機相機掃描：會打開聊天室並自動配對（十分鐘內、只能用一次）。</p></>}<p>或在手機的配對頁輸入：<span className="pair-code">{code}</span></p></div>}
  <p><small>配對碼等同一次性的登入鑰匙，只給你自己的手機用，不要傳給別人或貼到聊天。</small></p>
 </div>;
}
