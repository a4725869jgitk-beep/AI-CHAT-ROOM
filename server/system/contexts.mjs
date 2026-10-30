import {randomUUID} from 'node:crypto';
import {memberRows,memberExists,hash,now} from '../store.mjs';
const fail=code=>Object.assign(Error(code),{code});

// Member context: the owner's full conversation history with one member,
// imported as text. The whole file is kept (versioned, never overwritten);
// only the most recent two weeks are sent with every message, and the full
// text is searched only when the owner explicitly asks with 「查：…」.
export const CONTEXT_LIMITS=Object.freeze({bytes:8*1024*1024,recentDays:14,recentChars:40000,fallbackChars:30000,lookupHits:3,lookupChars:1500,queryChars:60});
export const CONTEXT_CONFIRMATION='SAVE_CONTEXT';

// Date at the start of (or alone on) a line. Only unambiguous year-first forms.
const DATE_RE=/(20\d{2})\s*(?:[-/.]|年)\s*(\d{1,2})\s*(?:[-/.]|月)\s*(\d{1,2})\s*日?/;
export function lineDate(line){
 const m=DATE_RE.exec(line.slice(0,80));if(!m)return null;
 const y=+m[1],mo=+m[2],d=+m[3];if(mo<1||mo>12||d<1||d>31)return null;
 const t=Date.UTC(y,mo-1,d);const check=new Date(t);if(check.getUTCMonth()!==mo-1)return null;return t;
}
// Picks the recent window: from the first line dated within `days` of the
// newest date in the file, to the end. The window only depends on the file,
// so it stays identical (cache-friendly) until the owner imports a new version.
export function analyseContext(text,{days=CONTEXT_LIMITS.recentDays,maxChars=CONTEXT_LIMITS.recentChars,fallbackChars=CONTEXT_LIMITS.fallbackChars}={}){
 const lines=text.split(/\r?\n/);let newest=null,oldest=null,dated=0;const dates=new Array(lines.length);
 for(let i=0;i<lines.length;i++){const d=lineDate(lines[i]);dates[i]=d;if(d!==null){dated++;if(newest===null||d>newest)newest=d;if(oldest===null||d<oldest)oldest=d}}
 let start,mode;
 if(dated>=2&&newest!==null){const from=newest-(days-1)*86400000;start=dates.findIndex(d=>d!==null&&d>=from);mode='dated'}
 if(start===undefined||start<0){start=0;let total=0;for(let i=lines.length-1;i>=0;i--){total+=lines[i].length+1;if(total>fallbackChars){start=i+1;break}}mode='tail'}
 // Exporters often put a speaker label (e.g. "you asked") above the dated line; keep it with its message.
 if(mode==='dated'){let i=start;while(i>0&&!lines[i-1].trim())i--;if(i<start&&i>0&&lines[i-1].trim().length<=30&&lineDate(lines[i-1])===null)start=i-1}
 // Too long even for two weeks: drop whole lines from the front of the window.
 let windowText=lines.slice(start).join('\n');
 if(windowText.length>maxChars){let i=start;let len=windowText.length;while(i<lines.length-1&&len>maxChars){len-=lines[i].length+1;i++}start=i;windowText=lines.slice(start).join('\n');mode+='-trimmed'}
 const iso=t=>t===null?null:new Date(t).toISOString().slice(0,10);
 return {chars:text.length,lines:lines.length,datedLines:dated,oldest:iso(oldest),newest:iso(newest),mode,recentStartLine:start+1,recentChars:windowText.length,recentText:windowText.trim()};
}
// Paragraph-ish chunks for explicit lookups.
export function chunks(text,size=900){
 const out=[];let cur='';for(const para of text.split(/\n{2,}|\r?\n(?=\S*\s*20\d{2}\s*(?:[-/.]|年))/)){if((cur+para).length>size&&cur){out.push(cur);cur=''}cur+=(cur?'\n':'')+para;while(cur.length>size*2){out.push(cur.slice(0,size*2));cur=cur.slice(size*2)}}
 if(cur.trim())out.push(cur);return out;
}
const bigrams=s=>{const t=s.replace(/\s+/g,'');const out=new Set();for(let i=0;i<t.length-1;i++)out.add(t.slice(i,i+2));return out};
export function searchContext(text,query,{hits=CONTEXT_LIMITS.lookupHits,maxChars=CONTEXT_LIMITS.lookupChars}={}){
 const q=String(query||'').trim();if(!q)return [];
 const terms=q.split(/\s+/).filter(Boolean),grams=bigrams(q);
 const scored=chunks(text).map((c,i)=>{let s=0;for(const t of terms){let at=c.indexOf(t);while(at>=0){s+=10*t.length;at=c.indexOf(t,at+t.length)}}if(!s&&grams.size){let g=0;for(const b of grams)if(c.includes(b))g++;if(g/grams.size>=0.6)s=g}return {i,s,c}}).filter(x=>x.s>0);
 scored.sort((a,b)=>b.s-a.s||a.i-b.i);
 return scored.slice(0,hits).sort((a,b)=>a.i-b.i).map(x=>({chunk:x.i,text:x.c.length>maxChars?x.c.slice(0,maxChars)+'…':x.c}));
}
// 「查：關鍵字」 or 「查:關鍵字」 on the first line of the owner's message.
export function lookupQuery(body){const m=/^\s*查\s*[:：]\s*([^\n]{1,200})/.exec(String(body||''));if(!m)return null;const q=m[1].trim().slice(0,CONTEXT_LIMITS.queryChars);return q||null}

// Multi-file import. Each file is cut into dated blocks (a dated line, the short speaker label just above it,
// and everything until the next dated line). Blocks from every file (and, when adding, from the version in
// use) are de-duplicated and put in date order, so the two-week window always counts back from the NEWEST date
// across all files. A file with no dates at all is placed at its import time, under a visible dated header.
const dayIso=t=>new Date(t).toISOString().slice(0,10);
export function splitBlocks(text){
 const lines=String(text).replace(/^﻿/,'').split(/\r?\n/),starts=[];
 for(let i=0;i<lines.length;i++){const d=lineDate(lines[i]);if(d===null)continue;let st=i;const prev=lines[i-1]?.trim();if(i>0&&prev&&prev.length<=30&&lineDate(lines[i-1])===null&&(i<2||!lines[i-2].trim()))st=i-1;if(starts.length&&starts.at(-1).s>=st)continue;starts.push({s:st,date:d})}
 if(!starts.length)return [];
 const pre=lines.slice(0,starts[0].s).join('\n').trim();
 return starts.map((b,k)=>{const end=k+1<starts.length?starts[k+1].s:lines.length;let t=lines.slice(b.s,end).join('\n').replace(/\s+$/,'');if(k===0&&pre)t=pre+'\n\n'+t;return {date:b.date,text:t}});
}
const blockKey=t=>hash(t.replace(/\s+/g,' ').trim());
export function mergeContext({existing=null,files,importedAt=new Date()}){
 const all=[],seen=new Set(),sources=[...(existing?.sources||[])],added=[];
 const take=(blocks,src)=>{let kept=0,dup=0;for(const b of blocks){const k=blockKey(b.text);if(seen.has(k)){dup++;continue}seen.add(k);all.push({...b,order:all.length});kept++}return {kept,dup}};
 if(existing)take(splitBlocks(existing.body).length?splitBlocks(existing.body):[{date:Date.parse(existing.at||importedAt),text:existing.body.trim()}],null);
 for(const f of files){
  let blocks=splitBlocks(f.text),undated=false;
  if(!blocks.length){undated=true;const day=Date.UTC(importedAt.getUTCFullYear(),importedAt.getUTCMonth(),importedAt.getUTCDate());blocks=[{date:day,text:`${dayIso(day)}（匯入時間；「${f.name}」裡沒有日期）\n${String(f.text).replace(/^﻿/,'').trim()}`}]}
  const {kept,dup}=take(blocks);const dates=blocks.map(b=>b.date);
  const info={name:f.name,blocks:blocks.length,duplicates:dup,kept,oldest:dayIso(Math.min(...dates)),newest:dayIso(Math.max(...dates)),undated,chars:String(f.text).length,importedAt:importedAt.toISOString()};
  added.push(info);sources.push(info);
 }
 all.sort((a,b)=>a.date-b.date||a.order-b.order);
 return {body:all.map(b=>b.text).join('\n\n'),sources,added};
}
// Which part of each source falls inside the window that is sent with every message.
export function markSources(sources,body,analysis){
 if(!analysis.mode.startsWith('dated'))return sources.map(s=>({...s,recent:'unknown'}));
 const lines=body.split(/\r?\n/);let from=null;for(let i=analysis.recentStartLine-1;i<lines.length;i++){const d=lineDate(lines[i]);if(d!==null){from=d;break}}
 return sources.map(s=>{const o=Date.parse(s.oldest),n=Date.parse(s.newest);return {...s,recent:from===null?'none':o>=from?'all':n>=from?'partial':'none'}});
}

export class MemberContexts{
 constructor(store){
  this.s=store;this.tickets=new Map();this.cache=new Map();
  store.db.exec(`CREATE TABLE IF NOT EXISTS member_context_versions(character_id TEXT NOT NULL,version INTEGER NOT NULL,body TEXT NOT NULL,source_name TEXT NOT NULL,content_hash TEXT NOT NULL,restore_of INTEGER,at TEXT NOT NULL,PRIMARY KEY(character_id,version));
  CREATE TRIGGER IF NOT EXISTS member_context_versions_immutable_update BEFORE UPDATE ON member_context_versions BEGIN SELECT RAISE(ABORT,'immutable member context'); END;
  CREATE TRIGGER IF NOT EXISTS member_context_versions_immutable_delete BEFORE DELETE ON member_context_versions BEGIN SELECT RAISE(ABORT,'immutable member context'); END;
  CREATE TABLE IF NOT EXISTS member_context_active(sequence INTEGER PRIMARY KEY AUTOINCREMENT,character_id TEXT NOT NULL,version INTEGER,at TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS member_context_active_immutable_update BEFORE UPDATE ON member_context_active BEGIN SELECT RAISE(ABORT,'immutable member context history'); END;
  CREATE TRIGGER IF NOT EXISTS member_context_active_immutable_delete BEFORE DELETE ON member_context_active BEGIN SELECT RAISE(ABORT,'immutable member context history'); END;`);
  if(!store.all('PRAGMA table_info(member_context_versions)').some(c=>c.name==='sources'))store.db.exec('ALTER TABLE member_context_versions ADD COLUMN sources TEXT');
 }
 activeVersion(id){const r=this.s.one('SELECT version FROM member_context_active WHERE character_id=? ORDER BY sequence DESC LIMIT 1',id);return r?.version??null}
 body(id,version){const key=id+':'+version;if(this.cache.has(key))return this.cache.get(key);const r=this.s.one('SELECT body FROM member_context_versions WHERE character_id=? AND version=?',id,version);if(!r)return null;const v={body:r.body,analysis:analyseContext(r.body)};if(this.cache.size>12)this.cache.clear();this.cache.set(key,v);return v}
 // What a turn needs: the pinned version number, so replays stay identical.
 activeFor(id){const v=this.activeVersion(id);return v===null?null:{version:v}}
 recentText(id,version){return version==null?'':(this.body(id,version)?.analysis.recentText||'')}
 lookup(id,version,query){if(version==null||!query)return [];const b=this.body(id,version);return b?searchContext(b.body,query):[]}
 view(){return memberRows(this.s).map(([id,marker,name])=>{const v=this.activeVersion(id);const b=v===null?null:this.body(id,v);const {recentText,...a}=b?.analysis||{};return {id,marker,name,version:v,analysis:b?a:null,sources:b?markSources(this.sourcesOf(id,v),b.body,b.analysis):[],history:this.s.all('SELECT version,source_name,content_hash,restore_of,at,length(body) AS chars FROM member_context_versions WHERE character_id=? ORDER BY version DESC LIMIT 20',id)}})}
 sourcesOf(id,version){const r=this.s.one('SELECT sources,source_name,body,at FROM member_context_versions WHERE character_id=? AND version=?',id,version);if(!r)return [];if(r.sources)return JSON.parse(r.sources);const blocks=splitBlocks(r.body),dates=blocks.map(b=>b.date);return [{name:r.source_name,blocks:blocks.length,kept:blocks.length,duplicates:0,oldest:dates.length?dayIso(Math.min(...dates)):null,newest:dates.length?dayIso(Math.max(...dates)):null,undated:!dates.length,chars:r.body.length,importedAt:r.at}]}
 recentPreview(id){const v=this.activeVersion(id);return v===null?'':this.recentText(id,v)}
 sweep(){for(const [k,v] of this.tickets)if(v.expires<Date.now())this.tickets.delete(k);if(this.tickets.size>=16)throw fail('CONTEXT_PREVIEW_BUSY')}
 // files: one or more {name,text} (.txt/.md). mode 'add' merges them into the version in use; 'replace' starts over.
 preview({characterId,name,text,files,mode='add'},actor,{clock=()=>new Date()}={}){
  if(!memberExists(this.s,characterId))throw fail('CONTEXT_MEMBER_INVALID');
  const list=files??[{name,text}];if(!Array.isArray(list)||!list.length||list.length>20||!['add','replace'].includes(mode))throw fail('CONTEXT_FILE_INVALID');
  for(const f of list){
   if(!f||typeof f.name!=='string'||!f.name||f.name.length>120||/[\\/\x00-\x1f]/.test(f.name)||!/\.(txt|md)$/i.test(f.name))throw fail('CONTEXT_FILE_INVALID');
   if(typeof f.text!=='string'||!f.text.trim()||f.text.includes('\0'))throw fail('CONTEXT_TEXT_INVALID');
  }
  const active=this.activeVersion(characterId),existing=mode==='add'&&active!==null?{body:this.body(characterId,active).body,sources:this.sourcesOf(characterId,active)}:null;
  const merged=mergeContext({existing,files:list,importedAt:clock()});
  if(Buffer.byteLength(merged.body)>CONTEXT_LIMITS.bytes)throw fail('CONTEXT_TEXT_INVALID');
  const sourceName=list.length===1?list[0].name:`${list[0].name} 等 ${list.length} 個檔案`;
  return this.prepare({characterId,sourceName,text:merged.body,sources:merged.sources,added:merged.added,mode:existing?'add':'replace',restoreOf:null},actor);
 }
 restorePreview({characterId,version},actor){if(!memberExists(this.s,characterId)||!Number.isSafeInteger(version))throw fail('CONTEXT_MEMBER_INVALID');const r=this.s.one('SELECT body,source_name FROM member_context_versions WHERE character_id=? AND version=?',characterId,version);if(!r)throw fail('CONTEXT_VERSION_NOT_FOUND');return this.prepare({characterId,sourceName:r.source_name,text:r.body,sources:this.sourcesOf(characterId,version),added:[],mode:'restore',restoreOf:version},actor)}
 prepare({characterId,sourceName,text,sources=[],added=[],mode='replace',restoreOf},actor){
  this.sweep();const a=analyseContext(text),ticketId=randomUUID(),expires=Date.now()+600000,expectedActive=this.activeVersion(characterId);
  this.tickets.set(ticketId,{characterId,sourceName,text,sources,restoreOf,actor,expires,expectedActive,contentHash:hash(text)});
  const {recentText,...summary}=a;
  const marked=markSources(sources,text,a),addedNames=new Set(added.map(x=>x.name+'|'+x.importedAt));
  return {ticketId,expiresAt:new Date(expires).toISOString(),characterId,sourceName,restoreOf,importMode:mode,sources:marked.map(x=>({...x,new:addedNames.has(x.name+'|'+x.importedAt)})),duplicatesDropped:added.reduce((n,x)=>n+x.duplicates,0),...summary,recentHead:recentText.slice(0,300),recentTail:recentText.slice(-300),contentHash:hash(text),networkRequest:false};
 }
 save({ticketId,confirmation},actor){
  if(confirmation!==CONTEXT_CONFIRMATION)throw fail('CONTEXT_CONFIRMATION_REQUIRED');
  const p=this.tickets.get(ticketId);if(!p||p.actor!==actor||p.expires<Date.now())throw fail('CONTEXT_PREVIEW_EXPIRED');this.tickets.delete(ticketId);
  return this.s.transaction(()=>{
   if(this.activeVersion(p.characterId)!==p.expectedActive)throw fail('CONTEXT_VERSION_CONFLICT');
   let version;
   if(p.restoreOf!==null)version=p.restoreOf;
   else{version=(this.s.one('SELECT MAX(version) AS v FROM member_context_versions WHERE character_id=?',p.characterId).v||0)+1;this.s.run('INSERT INTO member_context_versions(character_id,version,body,source_name,content_hash,restore_of,at,sources) VALUES(?,?,?,?,?,?,?,?)',p.characterId,version,p.text,p.sourceName,p.contentHash,null,now(),JSON.stringify(p.sources))}
   this.s.run('INSERT INTO member_context_active(character_id,version,at) VALUES(?,?,?)',p.characterId,version,now());
   this.s.audit(actor,'context_save',p.characterId+':'+version);
   return {characterId:p.characterId,version,restored:p.restoreOf!==null,networkRequest:false};
  });
 }
 // Stop sending context for a member (the stored versions stay).
 deactivate({characterId,confirmation},actor){if(!memberExists(this.s,characterId))throw fail('CONTEXT_MEMBER_INVALID');if(confirmation!=='STOP_CONTEXT')throw fail('CONTEXT_CONFIRMATION_REQUIRED');this.s.run('INSERT INTO member_context_active(character_id,version,at) VALUES(?,?,?)',characterId,null,now());this.s.audit(actor,'context_stop',characterId);return {characterId,version:null}}
}
