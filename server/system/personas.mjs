import {randomUUID} from 'node:crypto';
import {seedMembers,memberExists,hash,now} from '../store.mjs';
const fail=code=>Object.assign(Error(code),{code});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
export function parsePersonas(input,known=new Set(seedMembers().map(m=>m[0]))){const ids=known;
 if(!exact(input,['kind','characterId','name','text'])||!['paste','file'].includes(input.kind)||typeof input.text!=='string'||Buffer.byteLength(input.text)>220000)throw fail('PERSONA_IMPORT_INVALID');
 const name=input.kind==='file'?input.name:'貼上文字';if(typeof name!=='string'||name.length>120||/[\\/\x00-\x1f]/.test(name))throw fail('PERSONA_IMPORT_INVALID');
 let entries;if(input.kind==='file'&&/\.json$/i.test(name)){let raw;try{raw=JSON.parse(input.text.replace(/^\uFEFF/,''))}catch{throw fail('PERSONA_IMPORT_INVALID')}if(!exact(raw,['format','version','personas'])||!raw.format==='chatroom-personas'||raw.version!==1||!Array.isArray(raw.personas))throw fail('PERSONA_IMPORT_INVALID');entries=raw.personas}
 else{if(input.kind==='file'&&!/\.(txt|md)$/i.test(name))throw fail('PERSONA_IMPORT_INVALID');entries=[{id:input.characterId,persona:input.text.replace(/^\uFEFF/,'')}]}
 if(!entries.length||entries.length>6||entries.some(e=>!exact(e,['id','persona']))||new Set(entries.map(e=>e.id)).size!==entries.length)throw fail('PERSONA_IMPORT_INVALID');
 for(const e of entries)if(!exact(e,['id','persona'])||!ids.has(e.id)||typeof e.persona!=='string'||!e.persona.trim()||e.persona.length>8000||e.persona.includes('\0'))throw fail('PERSONA_IMPORT_INVALID');
 return {entries:entries.map(e=>({id:e.id,persona:e.persona})),source:input.kind,sourceName:name};
}
export function lineDifference(a,b){const old=a.split('\n'),next=b.split('\n');let front=0;while(front<old.length&&front<next.length&&old[front]===next[front])front++;let end=0;while(end<old.length-front&&end<next.length-front&&old.at(-end-1)===next.at(-end-1))end++;return {unchangedPrefix:front,removed:old.slice(front,old.length-end),added:next.slice(front,next.length-end),unchangedSuffix:end}}
export class Personas{
 constructor(store){this.s=store;this.tickets=new Map()}
 list(){return this.s.all('SELECT id,name,marker,persona_version,persona FROM characters').map(({persona,...c})=>({...c,characters:persona.length}))}
 history(id){if(!memberExists(this.s,id))throw fail('PERSONA_IMPORT_INVALID');return this.s.all('SELECT version,persona,source,source_name,at,restore_of FROM persona_versions WHERE character_id=? ORDER BY version DESC',id)}
 preview(input,actor){return this.prepare(parsePersonas(input,new Set(this.s.all('SELECT id FROM characters').map(r=>r.id))),actor)}
 prepare(parsed,actor){for(const [k,v] of this.tickets)if(v.expires<Date.now())this.tickets.delete(k);if(this.tickets.size>=32)throw fail('PERSONA_PREVIEW_BUSY');
 const changes=parsed.entries.map(e=>{const c=this.s.one('SELECT persona,persona_version FROM characters WHERE id=?',e.id);return {id:e.id,expectedVersion:c.persona_version,oldPersona:c.persona,persona:e.persona,characters:e.persona.length,changed:c.persona!==e.persona,diff:lineDifference(c.persona,e.persona)}}),ticketId=randomUUID(),expires=Date.now()+300000,body={...parsed,changes,actor,expires};this.tickets.set(ticketId,body);return {ticketId,expiresAt:new Date(expires).toISOString(),source:parsed.source,sourceName:parsed.sourceName,changes,previewHash:hash(changes),networkRequest:false};
 }
 revertPreview(id,version,actor){if(!memberExists(this.s,id)||!Number.isSafeInteger(version))throw fail('PERSONA_IMPORT_INVALID');const previous=this.s.one('SELECT persona FROM persona_versions WHERE character_id=? AND version=?',id,version);if(!previous)throw fail('PERSONA_VERSION_NOT_FOUND');return this.prepare({entries:[{id,persona:previous.persona}],source:'restore',sourceName:'回復版本 '+version,restoreOf:version},actor)}
 save({ticketId,confirmation},actor){if(confirmation!=='SAVE_PERSONAS')throw fail('PERSONA_CONFIRMATION_REQUIRED');const p=this.tickets.get(ticketId);if(!p||p.actor!==actor||p.expires<Date.now())throw fail('PERSONA_PREVIEW_EXPIRED');this.tickets.delete(ticketId);
 const changed=p.changes.filter(c=>c.changed);this.s.transaction(()=>{for(const c of p.changes)if(this.s.one('SELECT persona_version FROM characters WHERE id=?',c.id).persona_version!==c.expectedVersion)throw fail('PERSONA_VERSION_CONFLICT');for(const c of changed){const version=c.expectedVersion+1;this.s.run('INSERT INTO persona_versions VALUES(?,?,?,?,?,?,?)',c.id,version,c.persona,p.source,p.sourceName,now(),p.restoreOf??null);this.s.run('UPDATE characters SET persona=?,persona_version=? WHERE id=?',c.persona,version,c.id);this.s.audit(actor,'persona_save',c.id+':'+version)}});return {saved:changed.length,networkRequest:false};
 }
 export(){return {format:'chatroom-personas',version:1,personas:this.s.all('SELECT id,persona FROM characters').map(c=>({id:c.id,persona:c.persona}))}}
}
