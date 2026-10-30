import React,{useEffect,useState} from 'react';
import {api} from './read-network';

type Room={id:string;title:string};type Member={id:string;marker:string;name:string};
// Download a room as text in the same shape as common web exporters of official chat apps.
export function ExportPanel({owner,members,currentRoom}:{owner:boolean;members:Member[];currentRoom?:string}){
 const [rooms,setRooms]=useState<Room[]>([]),[room,setRoom]=useState(currentRoom||''),[member,setMember]=useState('all'),[from,setFrom]=useState(''),[to,setTo]=useState('');
 useEffect(()=>{if(owner)void api('/rooms').then((r:Room[])=>{setRooms(r);if(!room&&r[0])setRoom(r[0].id)}).catch(()=>{})},[owner]);
 if(!owner)return null;
 const roomTitle=rooms.find(r=>r.id===room)?.title||'房間',who=member==='all'?'全員':members.find(m=>m.id===member)?.name||member;
 const fileName=`${roomTitle.replace(/[\\/:*?"<>|]/g,'_')}_${who}${from||to?`_${from||'起'}~${to||'今'}`:''}.txt`;
 const qs=new URLSearchParams({member,...(from?{from}:{}),...(to?{to}:{})}).toString();
 return <div className="export-panel"><h2>匯出房間紀錄</h2>
  <p>把房間的對話下載成 txt，格式跟網頁插件匯出的一樣（<code>you asked</code>／<code>message time:</code>／<code>… response</code>）。可以貼回官方 app 讓那邊的成員知道本 App 發生了什麼，也可以跟官方紀錄合併後，再到上面的「成員脈絡匯入」匯入。</p>
  <label>房間<select value={room} onChange={e=>setRoom(e.target.value)}>{rooms.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>
  <label>給誰看<select value={member} onChange={e=>setMember(e.target.value)}><option value="all">全員（每位成員的回覆都標上自己的名字）</option>{members.map(m=><option key={m.id} value={m.id}>{m.marker} {m.name}（其他成員的話標為「聊天室・名字」）</option>)}</select></label>
  <div className="actions"><label>從<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>到<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></div>
  <a className={'button'+(room?'':' disabled')} href={room?`/api/rooms/${room}/export?${qs}`:undefined} download={fileName}>下載 txt</a>
  <p><small>只匯出已完成的訊息；刪除或回收中的訊息不會出現。日期留空就是全部。</small></p>
 </div>;
}
