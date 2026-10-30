import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DeviceControls} from './devices.mjs';
import {RoomTools} from './rooms.mjs';
import {Personas} from './personas.mjs';
import {SystemBackups} from './backups.mjs';
import {schemaVersion} from './schema.mjs';
import {MediaLibrary,MEDIA_LIMITS} from './media.mjs';
import {MemberContexts} from './contexts.mjs';
export function registerSystemRoutes({app,store,dbFile,appVersion,requireLocalOwner,track,backupFactory,sensitive,notify,disconnect}={}){
 const base=dirname(resolve(dbFile)),appRoot=fileURLToPath(new URL('../../',import.meta.url)),personas=new Personas(store),backups=backupFactory?backupFactory({store,base,appRoot,appVersion}):new SystemBackups({store,base,appRoot,appVersion});
 const contexts=new MemberContexts(store),media=new MediaLibrary(store),rooms=new RoomTools(store,backups,{sensitive,notify,media}),devices=new DeviceControls(store,{disconnect});
 const action=async fn=>{try{return await fn()}catch(e){const code=/^(PERSONA|SYSTEM|MEDIA|CONTEXT)_[A-Z0-9_]+$/.test(e.code||'')||e.code==='WINDOWS_LOCAL_PATH_REQUIRED'?e.code:'SYSTEM_OPERATION_FAILED';throw Object.assign(Error(code),{statusCode:409})}};
 const post=(path,fn,bodyLimit=262144)=>app.post('/api/system/'+path,{bodyLimit},req=>{requireLocalOwner(req,'SYSTEM');return track(action(()=>fn(req.body||{},req.device.id)))});
 post('device-revoke-preview',(b,a)=>devices.preview(b,a));
 post('device-revoke-batch',(b,a)=>devices.revoke(b,a));
 post('info',()=>({appVersion,schema:schemaVersion(store.db),dataDirectory:base,applicationDirectory:appRoot,supported:backups.supported,nativeDialogs:false}));
 post('personas',()=>({members:personas.list()}));
 post('persona-history',b=>({history:personas.history(b.characterId)}));
 post('persona-preview',(b,a)=>personas.preview(b,a));
 post('persona-revert-preview',(b,a)=>personas.revertPreview(b.characterId,b.version,a));
 post('persona-save',(b,a)=>personas.save(b,a));
 post('persona-export',()=>personas.export());
 post('backup-settings',()=>backups.preferences());
 post('backup-settings-save',(b,a)=>backups.setPreferences(b,a));
 post('backup-list',()=>backups.list());
 post('backup-now',(_b,a)=>backups.backup(a));
 post('restore-preview',(b,a)=>backups.restorePreview(b,a));
 post('restore',(b,a)=>backups.restore(b,a));
 post('room-list',()=>({rooms:rooms.list()}));
 post('room-delete-preview',(b,a)=>rooms.deletePreview(b,a));
 post('room-delete',(b,a)=>rooms.delete(b,a));
 post('room-restore',(b,a)=>rooms.restore(b,a));
 post('room-purge-preview',(b,a)=>rooms.purgePreview(b,a));
 post('room-purge',(b,a)=>rooms.purge(b,a));
 post('backup-delete-preview',(b,a)=>backups.deletePreview(b,a));
 post('backup-delete',(b,a)=>backups.deleteBackups(b,a));
 post('memory-selection-preview',(b,a)=>rooms.selectionPreview(b,a),524288);
 post('memory-selection-save',(b,a)=>rooms.selectionSave(b,a));
 post('memory-batches',()=>({batches:rooms.batches()}));
 post('memory-batch-preview',(b,a)=>rooms.batchPreview(b,a));
 post('memory-batch-apply',(b,a)=>rooms.batchApply(b,a));
 post('candidate-withdraw',(b,a)=>rooms.withdraw(b,a));
 // #18/#28 appearance. Viewing works for every paired device; changes are Windows local owner only.
 app.get('/api/media',()=>action(()=>media.view()));
 app.get('/api/media/:id',async(req,reply)=>{let r;try{r=media.raw(req.params.id)}catch{throw Object.assign(Error('MEDIA_NOT_FOUND'),{statusCode:404})}// Codex review: revalidate on every use so a deleted image (404) or a revoked device (401) takes effect at once.
  reply.header('Cache-Control','private, no-cache').header('ETag',r.etag).header('Content-Disposition','inline');if(req.headers['if-none-match']===r.etag)return reply.code(304).send();return reply.type(r.mime).send(r.data)});
 post('media-library',()=>media.library());
 post('media-upload',(b,a)=>media.upload(b,a),Math.ceil(MEDIA_LIMITS.imageBytes/3)*4+4096);
 post('media-change',(b,a)=>media.change(b,a));
 post('media-delete',(b,a)=>media.remove(b,a));
 post('media-rename',(b,a)=>media.rename(b,a));
 // Owner decision 2026-10-21 19:26: any paired device (e.g. the iPhone) may switch a member's outfit for a room.
 // Only this one cosmetic choice; the op is fixed server-side, so no upload, avatar, background or deletion.
 app.post('/api/media/room-outfit',{bodyLimit:4096},req=>{const b=req.body||{};if(typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['expectedVersion','roomId','characterId','outfitId'].includes(k)))throw Object.assign(Error('MEDIA_OPERATION_INVALID'),{statusCode:409});return track(action(()=>media.change({expectedVersion:b.expectedVersion,op:'room-outfit',roomId:b.roomId,characterId:b.characterId,outfitId:b.outfitId??null},req.device.id)))});
 // Member context (full history import; two-week window; explicit lookups).
 post('context-view',()=>({members:contexts.view()}));
 post('context-preview',(b,a)=>contexts.preview(b,a),12*1024*1024);
 post('context-restore-preview',(b,a)=>contexts.restorePreview(b,a));
 post('context-save',(b,a)=>contexts.save(b,a));
 post('context-stop',(b,a)=>contexts.deactivate(b,a));
 post('context-recent',b=>({characterId:b.characterId,text:contexts.recentPreview(b.characterId)}));
 app.addHook('preClose',()=>backups.close());return {personas,backups,rooms,devices,media,contexts};
}
