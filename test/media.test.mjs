import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore,now,id} from '../server/store.mjs';
import {LocalPaths} from '../server/system/paths.mjs';
import {SystemBackups} from '../server/system/backups.mjs';
import {RoomTools} from '../server/system/rooms.mjs';
import {MediaLibrary,sniffImage,validateImage,MEDIA_LIMITS} from '../server/system/media.mjs';
import {createApp} from '../server/app.mjs';

function crc32(buf){let c,crc=~0;for(const b of buf){c=(crc^b)&0xff;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crc=(crc>>>8)^c}return ~crc>>>0}
const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type,'latin1'),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc])};
export function png(w=2,h=3,seed=0){const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;const raw=Buffer.alloc((w*3+1)*h,seed);for(let y=0;y<h;y++)raw[y*(w*3+1)]=0;return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])}
const jpeg=(w,h)=>Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0,0x00,0x10]),Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1'),Buffer.from([0xff,0xc0,0x00,0x11,0x08,h>>8,h&255,w>>8,w&255,3,1,0x22,0,2,0x11,1,3,0x11,1]),Buffer.from([0xff,0xd9])]);
const gif=(w,h)=>{const b=Buffer.alloc(32);b.write('GIF89a',0,'latin1');b.writeUInt16LE(w,6);b.writeUInt16LE(h,8);return b};
const webp=(w,h)=>{const b=Buffer.alloc(40);b.write('RIFF',0,'latin1');b.writeUInt32LE(32,4);b.write('WEBPVP8X',8,'latin1');b.writeUInt32LE(10,16);b.writeUIntLE(w-1,24,3);b.writeUIntLE(h-1,27,3);return b};
const b64=b=>b.toString('base64');
// Real tiny files written by Pillow (8×6), embedded so the suite needs no image library.
const REAL={jpeg:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDP8HfDey+TmP8AKiiiuWjXqcu5tw/mmL+px/eM/9k=',jpegProg:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAGAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAVAQEBAAAAAAAAAAAAAAAAAAACA//aAAwDAQACEAMQAAABnEn/AP/EABcQAAMBAAAAAAAAAAAAAAAAAAACBAX/2gAIAQEAAQUCjzUP/8QAGhEAAAcAAAAAAAAAAAAAAAAAAAEDBAUTIv/aAAgBAwEBPwGPdK0lof/EABYRAQEBAAAAAAAAAAAAAAAAAAIAEf/aAAgBAgEBPwENZf/EABUQAQEAAAAAAAAAAAAAAAAAAABB/9oACAEBAAY/Ao//xAAVEAEBAAAAAAAAAAAAAAAAAAAAIf/aAAgBAQABPyGA/9oADAMBAAIAAwAAABAD/8QAFREBAQAAAAAAAAAAAAAAAAAAADH/2gAIAQMBAT8QpD//xAAVEQEBAAAAAAAAAAAAAAAAAAAAQf/aAAgBAgEBPxCo/8QAFhAAAwAAAAAAAAAAAAAAAAAAAEGR/9oACAEBAAE/EHcH/9k=',gif:'R0lGODdhCAAGAIUAANLItLTIpZbIltKgpbSglpagh3jIh1rIeHigeFqgadJ4lrR4h5Z4eHh4aVp4WjzIaR7IWgDISzygWh6gSwCgPDx4Sx54PAB4LdJQh7RQeJZQaXhQWlpQSzxQPB5QLQBQHtIoeLQoaZYoWtIAabQAWpYAS3goS1ooPHgAPFoALTwoLR4oHgAoDzwAHh4ADwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACwAAAAACAAGAAAIOQBfuGiRAkUJEiNYrFBxwoSIECA+eOjAYYOGDBguWKjgoAGDBQooTJCQAEEBAgMiQHhwwICAAAACAgA7',webp:'UklGRkoAAABXRUJQVlA4ID4AAADQAQCdASoIAAYAAkA4JbACdAD0Mct1pAD++V++urOQWPQpP8sIa6IJ9LDtnhoIf7dBv/rt8+jb/H/XIAAAAA==',webpLossless:'UklGRioAAABXRUJQVlA4TB4AAAAvB0ABALmM6H/sIqL/ASEBYY7/GyULxmMeYgKAWzc='};
const real=k=>Buffer.from(REAL[k],'base64');
// Incompressible PNG (stored deflate blocks) to exercise the route body limit with a genuinely valid file.
import {randomBytes} from 'node:crypto';
function noisyPng(w,h){const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;const raw=randomBytes((w*3+1)*h);for(let y=0;y<h;y++)raw[y*(w*3+1)]=0;return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:0})),chunk('IEND',Buffer.alloc(0))])}

test('image type comes from the bytes: PNG/JPEG/WebP/GIF accepted with dimensions; SVG, HTML and oversize refused',()=>{
 assert.deepEqual(sniffImage(png(2,3)),{mime:'image/png',width:2,height:3});assert.deepEqual(sniffImage(jpeg(640,480)),{mime:'image/jpeg',width:640,height:480});
 assert.deepEqual(sniffImage(gif(10,20)),{mime:'image/gif',width:10,height:20});assert.deepEqual(sniffImage(webp(1200,1800)),{mime:'image/webp',width:1200,height:1800});
 for(const bad of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'),Buffer.from('<!doctype html><script>alert(1)</script>'),Buffer.alloc(64,7)])assert.throws(()=>sniffImage(bad),/MEDIA_TYPE_UNSUPPORTED/);
 assert.throws(()=>sniffImage(png(MEDIA_LIMITS.side+1,1)),/MEDIA_IMAGE_INVALID/);assert.throws(()=>sniffImage(gif(0,5)),/MEDIA_IMAGE_INVALID/);assert.throws(()=>sniffImage(Buffer.from([0xff,0xd8,0xff,0xd9,...Array(30).fill(0)])),/MEDIA_IMAGE_INVALID/);
});

async function fixture(t){t.mock.method(globalThis,'fetch',()=>assert.fail('Offline fixture: no network allowed'));const root=await mkdtemp(join(tmpdir(),'chatroom-media-')),base=join(root,'data'),appRoot=join(root,'application'),destination=join(root,'backups');for(const p of [base,appRoot,destination])await mkdir(p);const s=openStore(join(base,'chatroom.sqlite'));t.after(async()=>{s.db.close();await rm(root,{recursive:true,force:true})});const m=new MediaLibrary(s);s.run('INSERT INTO rooms VALUES(?,?,?,?,?)','r','外觀房間','group','active',now());return {root,base,appRoot,destination,s,m}}

test('upload dedupes by content, enforces size/label rules and reads back the exact bytes',async t=>{
 const f=await fixture(t),a=await f.m.upload({dataBase64:b64(png(4,4,1)),label:'測試藍頭像'},'owner');assert.match(a.id,/^img-[a-f0-9]{32}$/);assert.equal(a.duplicate,false);assert.equal(a.mime,'image/png');
 assert.equal((await f.m.upload({dataBase64:b64(png(4,4,1)),label:'again'},'owner')).duplicate,true);assert.equal(f.m.library().count,1);
 for(const body of [{dataBase64:'not base64!'},{dataBase64:''},{dataBase64:b64(png()),label:'<script>'},{dataBase64:b64(png()),label:'x'.repeat(61)},{dataBase64:b64(Buffer.from('<svg/>'.repeat(10)))}])await assert.rejects(f.m.upload(body,'owner'),/MEDIA_/);
 await assert.rejects(f.m.upload({dataBase64:b64(Buffer.concat([png(),Buffer.alloc(MEDIA_LIMITS.imageBytes)]))},'owner'),/MEDIA_IMAGE/);
 const raw=f.m.raw(a.id);assert.equal(raw.mime,'image/png');assert.deepEqual(raw.data,png(4,4,1));assert.throws(()=>f.m.raw('../etc'),/MEDIA_NOT_FOUND/);
});

test('avatar, backgrounds and outfits are versioned changes; conflicts, bad targets and in-use deletion are refused',async t=>{
 const f=await fixture(t),av=(await f.m.upload({dataBase64:b64(png(2,2,1))},'owner')).id,bg=(await f.m.upload({dataBase64:b64(real('jpeg'))},'owner')).id,dress=(await f.m.upload({dataBase64:b64(real('webp'))},'owner')).id,wedding=(await f.m.upload({dataBase64:b64(real('gif'))},'owner')).id;
 let v=f.m.change({expectedVersion:0,op:'avatar',characterId:'blue',assetId:av},'owner').version;
 assert.throws(()=>f.m.change({expectedVersion:0,op:'avatar',characterId:'claude',assetId:av},'owner'),/MEDIA_SETTINGS_CONFLICT/);
 v=f.m.change({expectedVersion:v,op:'background',roomId:'r',assetId:bg},'owner').version;v=f.m.change({expectedVersion:v,op:'background',roomId:'*',assetId:bg},'owner').version;
 v=f.m.change({expectedVersion:v,op:'outfit-add',characterId:'blue',assetId:dress,name:'常服'},'owner').version;v=f.m.change({expectedVersion:v,op:'outfit-add',characterId:'blue',assetId:wedding,name:'婚紗'},'owner').version;
 let s=f.m.library().settings;assert.deepEqual(s.outfits.blue.map(o=>[o.id,o.name]),[['outfit-1','常服'],['outfit-2','婚紗']]);assert.equal(s.defaultOutfit.blue,'outfit-1','first outfit becomes default');
 v=f.m.change({expectedVersion:v,op:'room-outfit',roomId:'r',characterId:'blue',outfitId:'outfit-2'},'owner').version;assert.equal(f.m.view().settings.roomOutfits.r.blue,'outfit-2');
 for(const bad of [{op:'avatar',characterId:'nobody',assetId:av},{op:'avatar',characterId:'blue',assetId:'img-'+'0'.repeat(32)},{op:'background',roomId:'missing',assetId:bg},{op:'room-outfit',roomId:'r',characterId:'blue',outfitId:'outfit-9'},{op:'room-outfit',roomId:'*',characterId:'blue',outfitId:'outfit-1'},{op:'outfit-add',characterId:'blue',assetId:dress,name:''},{op:'drop-table'}])assert.throws(()=>f.m.change({expectedVersion:v,...bad},'owner'),/MEDIA_/);
 assert.throws(()=>f.m.remove({assetId:wedding,confirmation:'DELETE_IMAGE'},'owner'),/MEDIA_IN_USE/);assert.throws(()=>f.m.remove({assetId:wedding,confirmation:'yes'},'owner'),/CONFIRMATION_REQUIRED/);
 v=f.m.change({expectedVersion:v,op:'outfit-remove',characterId:'blue',outfitId:'outfit-2'},'owner').version;s=f.m.library().settings;assert.equal(s.roomOutfits.r,undefined,'room selection of a removed outfit is cleared');assert.equal(s.defaultOutfit.blue,'outfit-1');
 assert.deepEqual(f.m.remove({assetId:wedding,confirmation:'DELETE_IMAGE'},'owner'),{deleted:true,networkRequest:false});assert.equal(f.m.library().count,3);
 assert.throws(()=>f.s.run('UPDATE media_settings SET body=?',"{}"),/immutable media settings/);assert.equal(f.s.one('SELECT COUNT(*) n FROM media_settings').n,v);
});

test('images ride inside system backups, and a purged room drops its appearance choices',async t=>{
 const f=await fixture(t),paths=new LocalPaths({appRoot:f.appRoot,dataRoot:f.base,driveCheck:async()=>{}}),b=new SystemBackups({store:f.s,base:f.base,appRoot:f.appRoot,paths,supported:true,appVersion:'fixture'}),r=new RoomTools(f.s,b,{media:f.m});
 await b.setPreferences({backupPath:f.destination,retain:5,expectedVersion:0},'owner');const bg=(await f.m.upload({dataBase64:b64(png(3,3,9))},'owner')).id;f.m.change({expectedVersion:0,op:'background',roomId:'r',assetId:bg},'owner');
 const backup=await b.backup('owner'),copy=new DatabaseSync(join(backup.folder,'chatroom.sqlite'),{readOnly:true});try{assert.deepEqual(Buffer.from(copy.prepare('SELECT data FROM media_assets WHERE id=?').get(bg).data),png(3,3,9))}finally{copy.close()}
 const d=r.deletePreview({roomId:'r'},'owner');await r.delete({ticketId:d.ticketId,confirmation:'DELETE_ROOM',roomTitle:d.title},'owner');assert.equal(f.m.view().settings.roomBackgrounds.r,undefined,'recycled rooms are hidden from the render view');assert.equal(f.m.library().settings.roomBackgrounds.r,bg,'but restorable until purge');
 const p=r.purgePreview({roomIds:['r']},'owner');await r.purge({ticketId:p.ticketId,confirmation:'PURGE_RECYCLED_ROOMS',roomCount:1},'owner');assert.equal(f.m.library().settings.roomBackgrounds.r,undefined);assert.ok(f.m.library().assets.find(a=>a.id===bg),'the image itself stays in the library');
});

test('HTTP: phone can view and load images with safe headers; only the Windows owner can upload or change',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));const root=await mkdtemp(join(tmpdir(),'chatroom-media-http-'));
 const f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost']});t.after(async()=>{await f.app.close();await rm(root,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const up=await f.app.inject({method:'POST',url:'/api/system/media-upload',headers,payload:{dataBase64:b64(real('jpeg')),label:'背景'}});assert.equal(up.statusCode,200,up.body);const img=up.json().id;
 assert.equal((await f.app.inject({method:'POST',url:'/api/system/media-upload',headers,payload:{dataBase64:b64(Buffer.from('<svg onload=alert(1)>'.repeat(5)))}})).json().message,'MEDIA_TYPE_UNSUPPORTED');
 const big=await f.app.inject({method:'POST',url:'/api/system/media-upload',headers,payload:{dataBase64:b64(noisyPng(1024,2048))}});assert.equal(big.statusCode,200,big.body+' — a valid 6 MiB image fits through the route body limit');
 const code=await f.app.inject({method:'POST',url:'/api/devices/code',headers,payload:{}}),phone=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:code.json().code,label:'Phone'}}),pc=phone.headers['set-cookie'].split(';')[0];
 const view=await f.app.inject({url:'/api/media',headers:{cookie:pc}});assert.equal(view.statusCode,200);assert.ok(view.json().assets.some(a=>a.id===img));assert.ok(!view.body.includes('data'),'view has no image bytes');
 const raw=await f.app.inject({url:'/api/media/'+img,headers:{cookie:pc}});assert.equal(raw.statusCode,200);assert.equal(raw.headers['content-type'],'image/jpeg');assert.equal(raw.headers['x-content-type-options'],'nosniff');assert.equal(raw.headers['cache-control'],'private, no-cache');assert.deepEqual(raw.rawPayload,real('jpeg'));
 assert.equal((await f.app.inject({url:'/api/media/'+img})).statusCode,401,'unpaired browsers get nothing');assert.equal((await f.app.inject({url:'/api/media/img-'+'f'.repeat(32),headers:{cookie:pc}})).statusCode,404);
 for(const path of ['media-library','media-upload','media-change','media-delete'])assert.equal((await f.app.inject({method:'POST',url:'/api/system/'+path,headers:{...headers,cookie:pc},payload:{}})).statusCode,403,path);
});

test('chat render helpers: room outfit beats default, missing images fall back silently, background falls back to default',async()=>{
 const {avatarFor,backgroundFor,outfitFor,portraitsFor,emptyMedia}=await import('../app/media-state.ts');const a=id=>({id,width:1,height:1,mime:'image/png'});
 const view={version:3,assets:[a('img-av'),a('img-bg'),a('img-d'),a('img-w')],settings:{...emptyMedia.settings,avatars:{claude:'img-av',blue:'img-gone'},outfits:{claude:[{id:'outfit-1',name:'常服',assetId:'img-d'},{id:'outfit-2',name:'婚紗',assetId:'img-w'}],blue:[{id:'outfit-1',name:'常服',assetId:'img-gone'}]},defaultOutfit:{claude:'outfit-1',blue:'outfit-1'},roomBackgrounds:{r1:'img-bg'},defaultBackground:'img-bg',roomOutfits:{r1:{claude:'outfit-2'},r2:{claude:'outfit-9'}}}};
 assert.equal(avatarFor(view,'claude'),'/api/media/img-av');assert.equal(avatarFor(view,'blue'),null,'unknown image → emoji marker');assert.equal(avatarFor(view,null),null);
 assert.equal(backgroundFor(view,'r1'),'/api/media/img-bg');assert.equal(backgroundFor(view,'other'),'/api/media/img-bg');assert.equal(backgroundFor({...view,settings:{...view.settings,defaultBackground:null}},'other'),null);
 assert.equal(outfitFor(view,'r1','claude').name,'婚紗');assert.equal(outfitFor(view,'r2','claude').name,'常服','stale room choice falls back to default');assert.equal(outfitFor(view,'r1','grok'),null);
 assert.deepEqual(portraitsFor(view,'r1',['blue','claude','grok']).map(p=>[p.characterId,p.outfit.name,p.url]),[['claude','婚紗','/api/media/img-w']]);
});

test('owner decision: a paired phone may switch a member outfit for a room, and nothing else',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));const root=await mkdtemp(join(tmpdir(),'chatroom-media-phone-'));
 const f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost']});t.after(async()=>{await f.app.close();await rm(root,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'},sys=async(path,payload)=>{const r=await f.app.inject({method:'POST',url:'/api/system/'+path,headers,payload});assert.equal(r.statusCode,200,r.body);return r.json()};
 f.store.run('INSERT INTO rooms VALUES(?,?,?,?,?)','pr','手機換裝室','group','active',now());
 const daily=(await sys('media-upload',{dataBase64:b64(png(2,4,1))})).id,dress=(await sys('media-upload',{dataBase64:b64(png(2,4,2))})).id;
 let v=(await sys('media-change',{expectedVersion:0,op:'outfit-add',characterId:'claude',assetId:daily,name:'常服'})).version;v=(await sys('media-change',{expectedVersion:v,op:'outfit-add',characterId:'claude',assetId:dress,name:'婚紗'})).version;
 const code=await f.app.inject({method:'POST',url:'/api/devices/code',headers,payload:{}}),phone=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:code.json().code,label:'Phone'}}),ph={cookie:phone.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const pick=payload=>f.app.inject({method:'POST',url:'/api/media/room-outfit',headers:ph,payload});
 let r=await pick({expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:'outfit-2'});assert.equal(r.statusCode,200,r.body);v=r.json().version;
 assert.equal((await f.app.inject({url:'/api/media',headers:{cookie:ph.cookie}})).json().settings.roomOutfits.pr.claude,'outfit-2');
 assert.equal(f.store.one("SELECT actor FROM audit_log WHERE action='media_settings' ORDER BY rowid DESC LIMIT 1").actor,f.store.one("SELECT id FROM devices WHERE label='Phone'").id,'audited as the phone');
 for(const bad of [{expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:'outfit-2',op:'avatar'},{expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:'outfit-2',assetId:daily},{expectedVersion:v,roomId:'*',characterId:'claude',outfitId:'outfit-1'},{expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:'outfit-9'},{expectedVersion:v-1,roomId:'pr',characterId:'claude',outfitId:'outfit-1'}]){r=await pick(bad);assert.equal(r.statusCode,409,JSON.stringify(bad));assert.match(r.json().message,/^MEDIA_/)}
 assert.equal((await f.app.inject({method:'POST',url:'/api/media/room-outfit',headers:{cookie:ph.cookie,origin:'http://localhost'},payload:{expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:null}})).statusCode,403,'action header still required');
 r=await pick({expectedVersion:v,roomId:'pr',characterId:'claude',outfitId:null});assert.equal(r.statusCode,200);assert.equal((await f.app.inject({url:'/api/media',headers:{cookie:ph.cookie}})).json().settings.roomOutfits.pr,undefined,'back to default');
 for(const path of ['media-change','media-upload','media-delete','media-library'])assert.equal((await f.app.inject({method:'POST',url:'/api/system/'+path,headers:ph,payload:{}})).statusCode,403,path);
});

test('review fix: whole-file structure is checked; forged headers, truncation and corruption never reach the database',async t=>{
 for(const k of Object.keys(REAL))assert.deepEqual(await validateImage(real(k)),{...sniffImage(real(k))},k);assert.equal((await validateImage(png(5,7,3))).width,5);
 const forged=Buffer.alloc(26);Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13]).copy(forged);forged.write('IHDR',12,'latin1');forged.writeUInt32BE(64,16);forged.writeUInt32BE(64,20);
 assert.deepEqual(sniffImage(forged),{mime:'image/png',width:64,height:64},'header alone looks fine');await assert.rejects(validateImage(forged),/MEDIA_IMAGE_INVALID/);
 const good=png(6,4,2),flip=(b,i)=>{const c=Buffer.from(b);c[i]^=0x01;return c};
 const idatAt=good.indexOf('IDAT'),badFilter=(()=>{const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(2);ihdr.writeUInt32BE(2,4);ihdr[8]=8;ihdr[9]=2;const raw=Buffer.alloc(14);raw[0]=5;return Buffer.concat([good.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])})();
 const shortRows=(()=>{const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(4);ihdr.writeUInt32BE(100,4);ihdr[8]=8;ihdr[9]=2;return Buffer.concat([good.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.alloc(13*3))),chunk('IEND',Buffer.alloc(0))])})();
 const cases={'png bad CRC':flip(good,idatAt+6),'png filter byte 5':badFilter,'png fewer rows than IHDR':shortRows,'png trailing bytes':Buffer.concat([good,Buffer.from('extra')]),'png no IEND':good.subarray(0,good.length-12)};
 for(const k of Object.keys(REAL)){const b=real(k);for(const cut of [1,2,Math.floor(b.length/2)])if(b.length-cut>=26)cases[k+' cut '+cut]=b.subarray(0,b.length-cut)}
 const g=real('gif');cases['gif missing trailer']=g.subarray(0,g.length-1);const w=real('webp');const wr=Buffer.from(w);wr.writeUInt32LE(w.readUInt32LE(4)+64,4);cases['webp RIFF size lies']=wr;
 const j=real('jpeg');cases['jpeg EOI removed']=j.subarray(0,j.lastIndexOf(Buffer.from([0xff,0xd9])));
 for(const [name,b] of Object.entries(cases))await assert.rejects(validateImage(b),/MEDIA_IMAGE_INVALID/,name);
 const f=await fixture(t);for(const [name,b] of Object.entries(cases))await assert.rejects(f.m.upload({dataBase64:b64(b)},'owner'),/MEDIA_IMAGE_INVALID/,name);
 assert.equal(f.s.one('SELECT COUNT(*) n FROM media_assets').n,0,'nothing stored');
});

test('review fix: images revalidate on every use; a deleted image is gone at its old URL; room-outfit keeps the global pairing/origin/action checks',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));const root=await mkdtemp(join(tmpdir(),'chatroom-media-cache-'));
 const f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost']});t.after(async()=>{await f.app.close();await rm(root,{recursive:true,force:true})});
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),cookie=owner.headers['set-cookie'].split(';')[0],headers={cookie,origin:'http://localhost','x-chatroom-action':'1'};
 const img=(await f.app.inject({method:'POST',url:'/api/system/media-upload',headers,payload:{dataBase64:b64(real('gif'))}})).json().id;
 const first=await f.app.inject({url:'/api/media/'+img,headers:{cookie}});assert.equal(first.statusCode,200);assert.equal(first.headers['cache-control'],'private, no-cache');assert.doesNotMatch(first.headers['cache-control'],/immutable|max-age/);
 const again=await f.app.inject({url:'/api/media/'+img,headers:{cookie,'if-none-match':first.headers.etag}});assert.equal(again.statusCode,304);assert.equal(again.rawPayload.length,0);
 assert.equal((await f.app.inject({method:'POST',url:'/api/system/media-delete',headers,payload:{assetId:img,confirmation:'DELETE_IMAGE'}})).statusCode,200);
 for(const h of [{cookie},{cookie,'if-none-match':first.headers.etag}])assert.equal((await f.app.inject({url:'/api/media/'+img,headers:h})).statusCode,404,'deleted image no longer served, even to a client holding its ETag');
 f.store.run('INSERT INTO rooms VALUES(?,?,?,?,?)','hr','外觀','group','active',now());const body={expectedVersion:0,roomId:'hr',characterId:'claude',outfitId:null};
 assert.equal((await f.app.inject({method:'POST',url:'/api/media/room-outfit',headers:{origin:'http://localhost','x-chatroom-action':'1'},payload:body})).statusCode,401,'unpaired');
 assert.equal((await f.app.inject({method:'POST',url:'/api/media/room-outfit',headers:{...headers,origin:'http://evil.example'},payload:body})).statusCode,403,'foreign origin');
 assert.equal((await f.app.inject({method:'POST',url:'/api/media/room-outfit',headers:{cookie,origin:'http://localhost'},payload:body})).statusCode,403,'missing action header');
});

test('review r2: animated WebP frames need a real bitstream inside the canvas; empty GIF images and palette PNG without PLTE are refused',async()=>{
 const anim=Buffer.from('UklGRogAAABXRUJQVlA4WAoAAAACAAAABQAAAwAAQU5JTQYAAAAAAAAAAABBTk1GKgAAAAAAAAAAAAUAAAMAAGQAAAJWUDhMEQAAAC8FwAAAB1CZIlem/4GI6H8AAEFOTUYqAAAAAAAAAAAABQAAAwAAZAAAAFZQOEwRAAAALwXAAAAHUJnKFLn/gYjofwAA','base64');assert.equal((await validateImage(anim)).mime,'image/webp','real animated WebP passes');
 const riff=chunks=>{const body=Buffer.concat([Buffer.from('WEBP','latin1'),...chunks]);const h=Buffer.alloc(8);h.write('RIFF',0,'latin1');h.writeUInt32LE(body.length,4);return Buffer.concat([h,body])};
 const ck=(t,d)=>{const h=Buffer.alloc(8);h.write(t,0,'latin1');h.writeUInt32LE(d.length,4);return Buffer.concat([h,d,d.length&1?Buffer.alloc(1):Buffer.alloc(0)])};
 const vp8x=(w,h)=>{const d=Buffer.alloc(10);d[0]=0x02;d.writeUIntLE(w-1,4,3);d.writeUIntLE(h-1,7,3);return ck('VP8X',d)},anim6=ck('ANIM',Buffer.alloc(6));
 const anmf=(x,y,w,h,inner)=>{const d=Buffer.alloc(16);d.writeUIntLE(x/2,0,3);d.writeUIntLE(y/2,3,3);d.writeUIntLE(w-1,6,3);d.writeUIntLE(h-1,9,3);return ck('ANMF',Buffer.concat([d,inner]))};
 const vp8l=(w,h)=>{const d=Buffer.alloc(10);d[0]=0x2f;d.writeUInt32LE(((w-1)|((h-1)<<14))>>>0,1);return ck('VP8L',d)};
 assert.equal((await validateImage(riff([vp8x(6,4),anim6,anmf(0,0,6,4,vp8l(6,4))]))).width,6,'well-formed synthetic frame passes the structural walk');
 const cases={'ANMF header only (16 bytes)':riff([vp8x(6,4),anim6,anmf(0,0,6,4,Buffer.alloc(0))]),'ANMF with junk sub-chunk':riff([vp8x(6,4),anim6,anmf(0,0,6,4,ck('JUNK',Buffer.alloc(8)))]),'frame size differs from bitstream':riff([vp8x(6,4),anim6,anmf(0,0,6,4,vp8l(5,4))]),'frame outside canvas':riff([vp8x(6,4),anim6,anmf(2,0,6,4,vp8l(6,4))]),'no ANMF at all':riff([vp8x(6,4),anim6])};
 const gif=data=>{const b=[Buffer.from('GIF89a','latin1'),Buffer.from([4,0,4,0,0,0,0]),Buffer.from([0x2c,0,0,0,0,4,0,4,0,0,2]),data,Buffer.from([0x3b])];const g=Buffer.concat(b);return g.length<26?Buffer.concat([g.subarray(0,g.length-1),Buffer.from([0x21,0xfe,8,1,2,3,4,5,6,7,8,0,0x3b])]):g};
 assert.equal((await validateImage(gif(Buffer.from([3,0x84,0x8f,0x02,0])))).mime,'image/gif','GIF with image data passes');
 cases['GIF image with zero LZW bytes']=gif(Buffer.from([0]));
 const pngOf=(color,depth,parts)=>{const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(2);ihdr.writeUInt32BE(2,4);ihdr[8]=depth;ihdr[9]=color;return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),...parts,chunk('IEND',Buffer.alloc(0))])};
 const idat=chunk('IDAT',deflateSync(Buffer.from([0,0,1,0,1,0]))),plte=chunk('PLTE',Buffer.from([0,0,0,255,255,255]));
 assert.equal((await validateImage(pngOf(3,8,[plte,idat]))).mime,'image/png','palette PNG with PLTE before IDAT passes');
 Object.assign(cases,{'palette PNG without PLTE':pngOf(3,8,[idat]),'PLTE after IDAT':pngOf(3,8,[idat,plte]),'grey PNG carrying PLTE':pngOf(0,8,[plte,chunk('IDAT',deflateSync(Buffer.from([0,0,0,0,0,0])))]),'palette larger than bit depth allows':pngOf(3,1,[chunk('PLTE',Buffer.alloc(9)),chunk('IDAT',deflateSync(Buffer.from([0,0,0,0])))])});
 for(const [name,b] of Object.entries(cases))await assert.rejects(validateImage(b),/MEDIA_IMAGE_INVALID/,name);
});

test('image rename changes only the label; bad labels refused; unknown ids 404-style error',async t=>{
 const f=await fixture(t),a=await f.m.upload({dataBase64:b64(png(4,4,7)),label:'舊名字'},'owner');
 assert.deepEqual(f.m.rename({assetId:a.id,label:' 新名字 '},'owner'),{id:a.id,label:'新名字',networkRequest:false});
 assert.equal(f.m.library().assets.find(x=>x.id===a.id).label,'新名字');assert.deepEqual(f.m.raw(a.id).data,png(4,4,7),'bytes untouched');
 assert.throws(()=>f.m.rename({assetId:a.id,label:'<b>x</b>'},'owner'),/MEDIA_LABEL_INVALID/);assert.throws(()=>f.m.rename({assetId:a.id,label:'x'.repeat(61)},'owner'),/MEDIA_LABEL_INVALID/);
 assert.throws(()=>f.m.rename({assetId:'img-'+'0'.repeat(32),label:'x'},'owner'),/MEDIA_NOT_FOUND/);
 assert.equal(f.m.rename({assetId:a.id,label:''},'owner').label,'','a name can be cleared');
});
