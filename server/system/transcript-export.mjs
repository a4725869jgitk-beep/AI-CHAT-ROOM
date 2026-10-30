import {memberRows,appName} from '../store.mjs';
// Export a room as text in the same shape as common web exporters of official chat apps
// ( ("you asked" / "message time: …" / "<x> response"), so it can be pasted
// back into an official app, or merged with official history and re-imported.
const pad=n=>String(n).padStart(2,'0');
// Host local time, like the browser exporter (Windows host runs in the owner's zone).
export const localStamp=iso=>{const d=new Date(iso);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`};
const DAY=/^\d{4}-\d{2}-\d{2}$/;
export function parseExportQuery(q={}){
 const member=q.member||'all';if(member!=='all'&&(typeof member!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(member)))throw Object.assign(Error('EXPORT_MEMBER_INVALID'),{statusCode:400});
 const from=q.from||null,to=q.to||null;if((from&&!DAY.test(from))||(to&&!DAY.test(to)))throw Object.assign(Error('EXPORT_RANGE_INVALID'),{statusCode:400});
 return {member,from,to};
}
export function exportTranscript(store,room,{member='all',from=null,to=null}={}){
 const NAME=Object.fromEntries(memberRows(store).map(([id,,name])=>[id,name]));if(member!=='all'&&!NAME[member])throw Object.assign(Error('EXPORT_MEMBER_INVALID'),{statusCode:400});
 const rows=store.all("SELECT author_type,character_id,body,status,created_at FROM messages WHERE room_id=? AND deleted=0 AND visible=1 ORDER BY seq",room.id);
 const inRange=r=>{const day=localStamp(r.created_at).slice(0,10);return (!from||day>=from)&&(!to||day<=to)};
 const out=[];let count=0;
 for(const r of rows){
  if(!inRange(r)||typeof r.body!=='string'||!r.body.trim())continue;
  if(r.author_type==='user'){out.push('you asked','',`message time: ${localStamp(r.created_at)}`,r.body.trim(),'');count++;continue}
  if(r.status!=='complete')continue;
  if(member!=='all'&&r.character_id!==member){
   // Other members stay in the record, clearly marked, so a single member still sees the group context.
   out.push(`[聊天室・${NAME[r.character_id]||'成員'}] response`,r.body.trim(),'');count++;continue;
  }
  out.push(`${NAME[r.character_id]||r.character_id} response`,r.body.trim(),'');count++;
 }
 const who=member==='all'?'全員':NAME[member];
 const header=`${appName(store)} 匯出紀錄：${room.title}（${who}）\n`;
 return {text:header+'\n'+out.join('\n').replace(/\n{3,}/g,'\n\n').trim()+'\n',count,names:NAME};
}
export const exportFileName=(room,member,from,to,NAME={})=>`${room.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,60)}_${member==='all'?'全員':NAME[member]}${from||to?`_${from||'起'}~${to||'今'}`:''}.txt`;
