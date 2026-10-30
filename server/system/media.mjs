import {createHash} from 'node:crypto';
import {createInflate} from 'node:zlib';
import {memberExists,now} from '../store.mjs';

// #18 / #28 Local appearance: room backgrounds, member avatars and member
// portraits (立繪) with outfits. Images are stored as BLOBs inside the local
// SQLite database, so they are never sent anywhere and are automatically part
// of every system backup / restore. Only PNG, JPEG, WebP and GIF are accepted,
// detected from the bytes themselves (never trusting the file name); SVG and
// anything else are refused. Settings are an append-only versioned document.
const fail=code=>Object.assign(Error(code),{code});
export const MEDIA_LIMITS=Object.freeze({imageBytes:8*1024*1024,side:8192,totalBytes:256*1024*1024,count:300,outfits:20,label:60});
const empty=()=>({avatars:{},outfits:{},defaultOutfit:{},roomBackgrounds:{},defaultBackground:null,roomOutfits:{}});

const u16be=(b,o)=>b.readUInt16BE(o),u24le=(b,o)=>b[o]|b[o+1]<<8|b[o+2]<<16;
// Returns {mime,width,height} or throws MEDIA_TYPE_UNSUPPORTED / MEDIA_IMAGE_INVALID.
export function sniffImage(buf){
 if(!Buffer.isBuffer(buf)||buf.length<26)throw fail('MEDIA_IMAGE_INVALID');
 let out=null;
 if(buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))){if(buf.toString('latin1',12,16)!=='IHDR')throw fail('MEDIA_IMAGE_INVALID');out={mime:'image/png',width:buf.readUInt32BE(16),height:buf.readUInt32BE(20)}}
 else if(buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff){let o=2;while(o+9<buf.length){if(buf[o]!==0xff){o++;continue}const marker=buf[o+1];if(marker===0xff){o++;continue}if(marker===0xd8||marker===0x01||(marker>=0xd0&&marker<=0xd7)){o+=2;continue}if(marker===0xd9||marker===0xda)break;const len=u16be(buf,o+2);if(len<2)break;if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){out={mime:'image/jpeg',height:u16be(buf,o+5),width:u16be(buf,o+7)};break}o+=2+len}if(!out)throw fail('MEDIA_IMAGE_INVALID')}
 else if(buf.toString('latin1',0,4)==='RIFF'&&buf.toString('latin1',8,12)==='WEBP'){const kind=buf.toString('latin1',12,16);if(kind==='VP8X'&&buf.length>=30)out={mime:'image/webp',width:u24le(buf,24)+1,height:u24le(buf,27)+1};else if(kind==='VP8L'&&buf.length>=25&&buf[20]===0x2f){const b=buf.readUInt32LE(21);out={mime:'image/webp',width:(b&0x3fff)+1,height:((b>>14)&0x3fff)+1}}else if(kind==='VP8 '&&buf.length>=30&&buf[23]===0x9d&&buf[24]===0x01&&buf[25]===0x2a)out={mime:'image/webp',width:buf.readUInt16LE(26)&0x3fff,height:buf.readUInt16LE(28)&0x3fff};else throw fail('MEDIA_IMAGE_INVALID')}
 else if(['GIF87a','GIF89a'].includes(buf.toString('latin1',0,6)))out={mime:'image/gif',width:buf.readUInt16LE(6),height:buf.readUInt16LE(8)};
 else throw fail('MEDIA_TYPE_UNSUPPORTED');
 if(!Number.isSafeInteger(out.width)||!Number.isSafeInteger(out.height)||out.width<1||out.height<1||out.width>MEDIA_LIMITS.side||out.height>MEDIA_LIMITS.side)throw fail('MEDIA_IMAGE_INVALID');
 return out;
}
// Codex review: a valid header is not a valid image. Before anything is stored
// the whole file structure is checked; nothing here claims a full pixel decode
// except where stated.
//  PNG : every chunk in bounds with a correct CRC-32, IHDR first, IDAT present,
//        PLTE before IDAT for palette images (absent for grey),
//        IEND last with nothing after it, and the concatenated IDAT stream is
//        really inflated (streamed, never buffered) to exactly the byte count the
//        IHDR geometry requires (Adam7 aware), with every scanline's filter byte
//        in 0..4. The filtered pixel values are not reconstructed.
//  JPEG: marker walk from SOI; every segment in bounds; SOF with 1/3/4 sane
//        components; DQT and DHT (or progressive/arith tables) before scans; each
//        SOS refers only to SOF components and is followed by entropy data;
//        must reach EOI. Entropy data itself is not Huffman-decoded.
//  GIF : header, screen descriptor, colour tables, every extension and image
//        sub-block in bounds, LZW minimum code size 2..8, non-empty image data,
//        image inside the logical screen, at least one image and the 0x3B trailer.
//        LZW data itself is not decoded.
//  WebP: RIFF size equals the file, every chunk in bounds; VP8 key-frame start
//        code, dimensions and first partition inside the chunk; VP8L signature,
//        version 0 and dimensions; VP8X needs a matching image chunk, or for
//        animation ANIM plus ANMF frames that each carry a VP8/VP8L bitstream of
//        the declared frame size inside the canvas. The bitstream is not decoded.
const crc32Table=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=(buf,start,end)=>{let c=0xffffffff;for(let i=start;i<end;i++)c=crc32Table[(c^buf[i])&0xff]^(c>>>8);return (c^0xffffffff)>>>0};
const bad=()=>fail('MEDIA_IMAGE_INVALID');
// Streams the zlib data, counting output and checking the filter-type byte at
// the start of every scanline (must be 0..4); output is never kept in memory.
function inflateScanlines(parts,rows){return new Promise((resolve,reject)=>{const z=createInflate(),limit=rows.reduce((n,r)=>n+r.count*r.len,0);let total=0,pass=0,left=rows[0]?.count||0,next=0,done=false;
 const finish=(e,v)=>{if(done)return;done=true;if(e)z.destroy();e?reject(e):resolve(v)};
 const advance=()=>{left--;while(!left&&pass<rows.length-1){pass++;left=rows[pass].count}};
 z.on('data',d=>{if(done)return;const end=total+d.length;if(end>limit)return finish(bad());while(left&&next<end){if(d[next-total]>4)return finish(bad());next+=rows[pass].len;advance()}total=end});
 z.on('error',()=>finish(bad()));z.on('end',()=>finish(null,total));for(const p of parts)z.write(p);z.end()})}
async function checkPng(buf,info){
 let o=8,first=true,sawIdat=false,sawEnd=false,ihdr=null,plte=0;const idat=[];
 while(o<buf.length){if(o+12>buf.length)throw bad();const len=buf.readUInt32BE(o);if(len>0x7fffffff||o+12+len>buf.length)throw bad();const type=buf.toString('latin1',o+4,o+8);if(!/^[A-Za-z]{4}$/.test(type))throw bad();
  if(crc32(buf,o+4,o+8+len)!==buf.readUInt32BE(o+8+len))throw bad();
  if(first){if(type!=='IHDR'||len!==13)throw bad();ihdr=buf.subarray(o+8,o+21);first=false}
  else if(type==='IHDR')throw bad();
  if(type==='PLTE'){if(plte||sawIdat||len%3||!len||len>768)throw bad();plte=len/3}
  if(type==='IDAT'){if(sawEnd)throw bad();sawIdat=true;idat.push(buf.subarray(o+8,o+8+len))}
  if(type==='IEND'){if(len!==0)throw bad();sawEnd=true;o+=12;break}
  o+=12+len}
 if(!sawIdat||!sawEnd||o!==buf.length)throw bad();
 const depth=ihdr[8],color=ihdr[9],interlace=ihdr[12],ok={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]}[color];if(!ok||!ok.includes(depth)||ihdr[10]!==0||ihdr[11]!==0||interlace>1)throw bad();
 // Codex review r2: palette images need PLTE before the first IDAT (enforced in the walk), sized for the bit depth; grey images must not carry one.
 if(color===3&&(!plte||plte>(1<<depth)))throw bad();if((color===0||color===4)&&plte)throw bad();
 const channels={0:1,2:3,3:1,4:2,6:4}[color],bits=channels*depth,row=w=>w?1+Math.ceil(w*bits/8):0;const {width:W,height:H}=info;
 const rows=[];if(!interlace)rows.push({count:H,len:row(W)});else for(const [x0,y0,dx,dy] of [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]){const w=Math.ceil((W-x0)/dx),h=Math.ceil((H-y0)/dy);if(w>0&&h>0)rows.push({count:h,len:row(w)})}
 const expected=rows.reduce((n,r)=>n+r.count*r.len,0),got=await inflateScanlines(idat,rows);if(got!==expected)throw bad()}
function checkJpeg(buf){
 let o=2,sof=null,sawScan=false,tables={dqt:false,dht:false};const comps=new Set();
 while(true){if(o+2>buf.length)throw bad();if(buf[o]!==0xff)throw bad();let m=buf[o+1];while(m===0xff){o++;if(o+2>buf.length)throw bad();m=buf[o+1]}
  if(m===0xd9){if(!sof||!sawScan)throw bad();return}
  if(m===0xd8||m===0x00||(m>=0xd0&&m<=0xd7))throw bad();
  if(o+4>buf.length)throw bad();const len=buf.readUInt16BE(o+2);if(len<2||o+2+len>buf.length)throw bad();const seg=buf.subarray(o+4,o+2+len);
  if(m>=0xc0&&m<=0xcf&&![0xc4,0xc8,0xcc].includes(m)){if(sof||seg.length<6)throw bad();const n=seg[5];if(![1,3,4].includes(n)||seg.length!==6+3*n||![8,12,16].includes(seg[0]))throw bad();for(let i=0;i<n;i++){const id=seg[6+3*i],hv=seg[7+3*i];if(!(hv>>4)||!(hv&15)||(hv>>4)>4||(hv&15)>4||seg[8+3*i]>3)throw bad();comps.add(id)}sof={progressive:m===0xc2||m===0xc6||m===0xca,arithmetic:m>=0xc9}}
  else if(m===0xdb)tables.dqt=true;else if(m===0xc4)tables.dht=true;
  else if(m===0xda){if(!sof||!tables.dqt||(!tables.dht&&!sof.arithmetic))throw bad();const n=seg[0];if(!n||n>4||seg.length!==4+2*n)throw bad();for(let i=0;i<n;i++)if(!comps.has(seg[1+2*i]))throw bad();
   o+=2+len;let data=0;while(o+1<buf.length&&!(buf[o]===0xff&&buf[o+1]!==0x00&&!(buf[o+1]>=0xd0&&buf[o+1]<=0xd7))){o++;data++}if(o+1>=buf.length||!data)throw bad();sawScan=true;continue}
  o+=2+len}}
function checkGif(buf,info){
 let o=13;const packed=buf[10];if(packed&0x80)o+=3*(1<<((packed&7)+1));if(o>buf.length)throw bad();let images=0;
 const blocks=()=>{let bytes=0;while(true){if(o>=buf.length)throw bad();const n=buf[o++];if(!n)return bytes;if(o+n>buf.length)throw bad();o+=n;bytes+=n}};
 while(true){if(o>=buf.length)throw bad();const b=buf[o++];
  if(b===0x3b){if(!images)throw bad();return}
  if(b===0x21){if(o>=buf.length)throw bad();o++;blocks();continue}
  if(b===0x2c){if(o+9>buf.length)throw bad();const x=buf.readUInt16LE(o),y=buf.readUInt16LE(o+2),w=buf.readUInt16LE(o+4),h=buf.readUInt16LE(o+6),p=buf[o+8];o+=9;if(!w||!h||x+w>info.width||y+h>info.height)throw bad();if(p&0x80)o+=3*(1<<((p&7)+1));if(o>=buf.length)throw bad();const lzw=buf[o++];if(lzw<2||lzw>8)throw bad();if(!blocks())throw bad();images++;continue}// Codex review r2: an image with zero LZW bytes is not an image
  throw bad()}}
function checkWebp(buf,info){
 const size=buf.readUInt32LE(4);if(size+8!==buf.length&&size+9!==buf.length||size%2)throw bad();
 let o=12;const chunks=[];while(o<buf.length){if(o+8>buf.length)throw bad();const type=buf.toString('latin1',o,o+4),len=buf.readUInt32LE(o+4);if(o+8+len>buf.length)throw bad();chunks.push({type,o:o+8,len});o+=8+len+(len&1)}if(o!==buf.length&&o!==buf.length+1)throw bad();
 const vp8=c=>{const d=buf.subarray(c.o,c.o+c.len);if(d.length<10||(d[0]&1)||d[3]!==0x9d||d[4]!==0x01||d[5]!==0x2a)throw bad();const part=(d[0]|d[1]<<8|d[2]<<16)>>>5;if(10+part>d.length||!(d.readUInt16LE(6)&0x3fff)||!(d.readUInt16LE(8)&0x3fff))throw bad();return {w:d.readUInt16LE(6)&0x3fff,h:d.readUInt16LE(8)&0x3fff}};
 const vp8l=c=>{const d=buf.subarray(c.o,c.o+c.len);if(d.length<6||d[0]!==0x2f)throw bad();const b=d.readUInt32LE(1);if(b>>>29)throw bad();return {w:(b&0x3fff)+1,h:((b>>14)&0x3fff)+1}};
 // Codex review r2: every ANMF frame must hold a real VP8/VP8L bitstream (optionally after ALPH) whose size equals the frame header and fits on the canvas.
 const frame=f=>{if(f.len<24)throw bad();const x=(buf[f.o]|buf[f.o+1]<<8|buf[f.o+2]<<16)*2,y=(buf[f.o+3]|buf[f.o+4]<<8|buf[f.o+5]<<16)*2,w=u24le(buf,f.o+6)+1,h=u24le(buf,f.o+9)+1;if(x+w>info.width||y+h>info.height)throw bad();
  let q=f.o+16,end=f.o+f.len,seen=null,alph=false;while(q<end){if(q+8>end)throw bad();const t=buf.toString('latin1',q,q+4),n=buf.readUInt32LE(q+4);if(q+8+n>end)throw bad();const c={type:t,o:q+8,len:n};
   if(t==='ALPH'){if(alph||seen||!n)throw bad();alph=true}else if(t==='VP8 '||t==='VP8L'){if(seen)throw bad();seen=t==='VP8 '?vp8(c):vp8l(c)}else throw bad();q+=8+n+(n&1)}
  if(!seen||seen.w!==w||seen.h!==h)throw bad()};
 const first=chunks[0];if(!first)throw bad();let dims;
 if(first.type==='VP8 ')dims=vp8(first);else if(first.type==='VP8L')dims=vp8l(first);
 else if(first.type==='VP8X'){if(first.len<10)throw bad();const anim=buf[first.o]&0x02,img=chunks.find(c=>c.type==='VP8 '||c.type==='VP8L');if(anim){if(!chunks.some(c=>c.type==='ANIM'&&c.len>=6))throw bad();const frames=chunks.filter(c=>c.type==='ANMF');if(!frames.length)throw bad();for(const f of frames)frame(f);return}if(!img)throw bad();dims=img.type==='VP8 '?vp8(img):vp8l(img)}
 else throw bad();
 if(dims.w!==info.width||dims.h!==info.height)throw bad()}
// Header sniff plus the structural checks above; used by upload().
export async function validateImage(buf){const info=sniffImage(buf);if(info.mime==='image/png')await checkPng(buf,info);else if(info.mime==='image/jpeg')checkJpeg(buf);else if(info.mime==='image/gif')checkGif(buf,info);else checkWebp(buf,info);return info}
const cleanLabel=v=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||v.length>MEDIA_LIMITS.label||/[\x00-\x1f<>]/.test(v))throw fail('MEDIA_LABEL_INVALID');return v.trim()};

export class MediaLibrary{
 constructor(store){this.s=store;store.db.exec(`CREATE TABLE IF NOT EXISTS media_assets(id TEXT PRIMARY KEY,sha256 TEXT UNIQUE NOT NULL,mime TEXT NOT NULL,bytes INTEGER NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,label TEXT NOT NULL,data BLOB NOT NULL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS media_settings(version INTEGER PRIMARY KEY,body TEXT NOT NULL,at TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS media_settings_no_update BEFORE UPDATE ON media_settings BEGIN SELECT RAISE(ABORT,'immutable media settings');END;
  CREATE TRIGGER IF NOT EXISTS media_settings_no_delete BEFORE DELETE ON media_settings BEGIN SELECT RAISE(ABORT,'immutable media settings');END;`)}
 current(){const r=this.s.one('SELECT * FROM media_settings ORDER BY version DESC LIMIT 1');if(!r)return {version:0,settings:empty()};return {version:r.version,settings:{...empty(),...JSON.parse(r.body)}}}
 assets(){return this.s.all('SELECT id,mime,bytes,width,height,label,created_at FROM media_assets ORDER BY created_at DESC,id')}
 usage(settings){const used=new Map(),add=(id,what)=>{if(!id)return;if(!used.has(id))used.set(id,[]);used.get(id).push(what)};
  for(const [c,a] of Object.entries(settings.avatars))add(a,'avatar:'+c);for(const [c,list] of Object.entries(settings.outfits))for(const o of list)add(o.assetId,'outfit:'+c+':'+o.id);
  for(const [r,a] of Object.entries(settings.roomBackgrounds))add(a,'background:'+r);add(settings.defaultBackground,'background:*');return used}
 // Everything a paired device needs to render; no image bytes.
 view(){const {version,settings}=this.current(),rooms=new Set(this.s.all("SELECT id FROM rooms WHERE status NOT IN ('deleted','purged')").map(r=>r.id));
  const keep=o=>Object.fromEntries(Object.entries(o).filter(([k])=>rooms.has(k)));
  return {version,settings:{...settings,roomBackgrounds:keep(settings.roomBackgrounds),roomOutfits:keep(settings.roomOutfits)},assets:this.assets().map(({id,width,height,mime})=>({id,width,height,mime})),networkRequest:false}}
 // Owner management view with sizes, labels and where each image is used.
 library(){const {version,settings}=this.current(),used=this.usage(settings),assets=this.assets().map(a=>({...a,usedBy:used.get(a.id)||[]}));
  return {version,settings,assets,count:assets.length,totalBytes:assets.reduce((n,a)=>n+a.bytes,0),limits:MEDIA_LIMITS,storedIn:'local-database',includedInBackups:true,networkRequest:false}}
 raw(id){if(typeof id!=='string'||!/^img-[a-f0-9]{32}$/.test(id))throw fail('MEDIA_NOT_FOUND');const r=this.s.one('SELECT mime,data,sha256 FROM media_assets WHERE id=?',id);if(!r)throw fail('MEDIA_NOT_FOUND');return {mime:r.mime,data:Buffer.from(r.data),etag:'"'+r.sha256+'"'}}
 async upload({dataBase64,label},actor){if(typeof dataBase64!=='string'||!dataBase64.length||dataBase64.length>Math.ceil(MEDIA_LIMITS.imageBytes/3)*4+4||!/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64))throw fail('MEDIA_IMAGE_INVALID');
  const data=Buffer.from(dataBase64,'base64');if(!data.length||data.length>MEDIA_LIMITS.imageBytes)throw fail('MEDIA_IMAGE_TOO_LARGE');const name=cleanLabel(label),info=await validateImage(data),sha=createHash('sha256').update(data).digest('hex'),id='img-'+sha.slice(0,32);
  return this.s.transaction(()=>{const existing=this.s.one('SELECT id FROM media_assets WHERE sha256=?',sha);if(existing)return {id:existing.id,duplicate:true,networkRequest:false};
   const t=this.s.one('SELECT COUNT(*) n,COALESCE(SUM(bytes),0) b FROM media_assets');if(t.n>=MEDIA_LIMITS.count||t.b+data.length>MEDIA_LIMITS.totalBytes)throw fail('MEDIA_LIBRARY_FULL');
   this.s.run('INSERT INTO media_assets VALUES(?,?,?,?,?,?,?,?,?)',id,sha,info.mime,data.length,info.width,info.height,name,data,now());this.s.audit(actor,'media_upload',id);return {id,duplicate:false,...info,bytes:data.length,networkRequest:false}})}
 // One small change per call, bound to the version the page last saw.
 change({expectedVersion,op,characterId,roomId,assetId=null,outfitId=null,name},actor){
  return this.s.transaction(()=>{const {version,settings}=this.current();if(expectedVersion!==version)throw fail('MEDIA_SETTINGS_CONFLICT');const next=structuredClone(settings);
   const asset=()=>{if(assetId===null)return null;if(typeof assetId!=='string'||!this.s.one('SELECT id FROM media_assets WHERE id=?',assetId))throw fail('MEDIA_NOT_FOUND');return assetId};
   const member=()=>{if(!memberExists(this.s,characterId))throw fail('MEDIA_TARGET_INVALID');return characterId};
   const room=()=>{if(roomId==='*')return '*';const r=typeof roomId==='string'&&this.s.one('SELECT status FROM rooms WHERE id=?',roomId);if(!r||['deleted','purged'].includes(r.status))throw fail('MEDIA_TARGET_INVALID');return roomId};
   const outfitOf=(c,o)=>{const hit=(next.outfits[c]||[]).find(x=>x.id===o);if(!hit)throw fail('MEDIA_TARGET_INVALID');return hit};
   const set=(map,k,v)=>{if(v===null)delete map[k];else map[k]=v};
   if(op==='avatar'){const c=characterId==='user'?'user':member();set(next.avatars,c,asset())}
   else if(op==='background'){const r=room(),a=asset();if(r==='*')next.defaultBackground=a;else set(next.roomBackgrounds,r,a)}
   else if(op==='outfit-add'){const c=member(),a=asset();if(!a)throw fail('MEDIA_NOT_FOUND');const list=next.outfits[c]||[];if(list.length>=MEDIA_LIMITS.outfits)throw fail('MEDIA_LIBRARY_FULL');const label=cleanLabel(name);if(!label)throw fail('MEDIA_LABEL_INVALID');const oid='outfit-'+(list.reduce((n,o)=>Math.max(n,Number(o.id.slice(7))||0),0)+1);next.outfits[c]=[...list,{id:oid,name:label,assetId:a}];if(!next.defaultOutfit[c])next.defaultOutfit[c]=oid}
   else if(op==='outfit-rename'){const o=outfitOf(member(),outfitId),label=cleanLabel(name);if(!label)throw fail('MEDIA_LABEL_INVALID');o.name=label}
   else if(op==='outfit-image'){const o=outfitOf(member(),outfitId),a=asset();if(!a)throw fail('MEDIA_NOT_FOUND');o.assetId=a}
   else if(op==='outfit-remove'){const c=member();outfitOf(c,outfitId);next.outfits[c]=next.outfits[c].filter(o=>o.id!==outfitId);if(!next.outfits[c].length)delete next.outfits[c];if(next.defaultOutfit[c]===outfitId)set(next.defaultOutfit,c,next.outfits[c]?.[0]?.id||null);for(const r of Object.keys(next.roomOutfits)){if(next.roomOutfits[r][c]===outfitId)delete next.roomOutfits[r][c];if(!Object.keys(next.roomOutfits[r]).length)delete next.roomOutfits[r]}}
   else if(op==='outfit-default'){const c=member();if(outfitId!==null)outfitOf(c,outfitId);set(next.defaultOutfit,c,outfitId)}
   else if(op==='room-outfit'){const r=room(),c=member();if(r==='*')throw fail('MEDIA_TARGET_INVALID');if(outfitId!==null)outfitOf(c,outfitId);const map={...(next.roomOutfits[r]||{})};set(map,c,outfitId);if(Object.keys(map).length)next.roomOutfits[r]=map;else delete next.roomOutfits[r]}
   else throw fail('MEDIA_OPERATION_INVALID');
   this.s.run('INSERT INTO media_settings VALUES(?,?,?)',version+1,JSON.stringify(next),now());this.s.audit(actor,'media_settings',op);return {version:version+1,networkRequest:false}})}
 // Images in use cannot be deleted; unassign first. Deleting is permanent.
 // rename a library image (label only; bytes, id and every use stay the same).
 rename({assetId,label},actor){const name=cleanLabel(label);const r=this.s.run('UPDATE media_assets SET label=? WHERE id=?',name,assetId);if(!r.changes)throw fail('MEDIA_NOT_FOUND');this.s.audit(actor,'media_rename',assetId);return {id:assetId,label:name,networkRequest:false}}
 remove({assetId,confirmation},actor){if(confirmation!=='DELETE_IMAGE')throw fail('MEDIA_CONFIRMATION_REQUIRED');return this.s.transaction(()=>{const {settings}=this.current();if(this.usage(settings).has(assetId))throw fail('MEDIA_IN_USE');const r=this.s.run('DELETE FROM media_assets WHERE id=?',assetId);if(!r.changes)throw fail('MEDIA_NOT_FOUND');this.s.audit(actor,'media_delete',assetId);return {deleted:true,networkRequest:false}})}
 // Called inside the room-purge transaction: drop that room's appearance choices.
 forgetRoom(roomId,actor){const {version,settings}=this.current();if(!(roomId in settings.roomBackgrounds)&&!(roomId in settings.roomOutfits))return;const next=structuredClone(settings);delete next.roomBackgrounds[roomId];delete next.roomOutfits[roomId];this.s.run('INSERT INTO media_settings VALUES(?,?,?)',version+1,JSON.stringify(next),now());this.s.audit(actor,'media_settings','room-forget')}
}
