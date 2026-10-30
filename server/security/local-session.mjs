import {hash,id} from '../store.mjs';
export function localSession(store){
 store.db.exec('CREATE TABLE IF NOT EXISTS host_identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1),value TEXT NOT NULL)');
 store.run('INSERT OR IGNORE INTO host_identity VALUES(1,?)',id());
 const value=store.one('SELECT value FROM host_identity WHERE singleton=1').value;if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value))throw Error('SESSION_IDENTITY_INVALID');
 const name='chatroom_session_'+value.replaceAll('-','');
 const options=(req,origins,expires)=>({path:'/',httpOnly:true,sameSite:'strict',secure:!!req.headers.origin?.startsWith('https://')||origins.every(o=>o.startsWith('https:')),maxAge:Math.max(0,Math.floor((Date.parse(expires)-Date.now())/1000)),expires:new Date(expires)});
 return {name,options,find(req){const legacy=!Object.hasOwn(req.cookies,name),token=legacy?req.cookies.chatroom_session:req.cookies[name];if(token===undefined)return {reason:'SESSION_COOKIE_MISSING'};if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return {reason:'SESSION_COOKIE_INVALID'};const device=store.one('SELECT * FROM devices WHERE token_hash=?',hash(token));if(!device)return {reason:'SESSION_DEVICE_NOT_FOUND'};if(device.revoked_at)return {reason:'SESSION_REVOKED'};if(!Number.isFinite(Date.parse(device.expires_at))||Date.parse(device.expires_at)<=Date.now())return {reason:'SESSION_EXPIRED'};return {device,token,legacy}}};
}
