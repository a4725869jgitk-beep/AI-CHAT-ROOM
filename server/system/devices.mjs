import {hash,now,id} from '../store.mjs';
const fail=code=>Object.assign(Error(code),{code});
export class DeviceControls{
 constructor(store,{disconnect=()=>{}}={}){this.s=store;this.disconnect=disconnect;this.tickets=new Map()}
 rows(ids,current){if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.includes(current))throw fail('SYSTEM_DEVICE_SELECTION_INVALID');return ids.map(id=>{const r=this.s.one('SELECT id,label,role,expires_at,revoked_at,last_seen_at FROM devices WHERE id=?',id);if(!r||r.revoked_at)throw fail('SYSTEM_DEVICE_SELECTION_INVALID');return r})}
 preview({deviceIds},actor){const rows=this.rows(deviceIds,actor),ticketId=id();for(const [k,v] of this.tickets)if(v.expires<Date.now())this.tickets.delete(k);if(this.tickets.size>=16)throw fail('SYSTEM_PREVIEW_BUSY');this.tickets.set(ticketId,{actor,ids:deviceIds,digest:hash(rows),expires:Date.now()+300000});return {ticketId,devices:rows,confirmation:'REVOKE_SELECTED_DEVICES'}}
 revoke({ticketId,confirmation},actor){if(confirmation!=='REVOKE_SELECTED_DEVICES')throw fail('SYSTEM_DEVICE_CONFIRMATION_REQUIRED');const p=this.tickets.get(ticketId);if(!p||p.actor!==actor||p.expires<Date.now())throw fail('SYSTEM_PREVIEW_EXPIRED');this.tickets.delete(ticketId);this.s.transaction(()=>{if(hash(this.rows(p.ids,actor))!==p.digest)throw fail('SYSTEM_DEVICE_SELECTION_CHANGED');for(const id of p.ids){this.s.run('UPDATE devices SET revoked_at=? WHERE id=?',now(),id);this.s.audit(actor,'device_batch_revoke',id)}});for(const id of p.ids)this.disconnect(id);return {revoked:p.ids.length}}
}
