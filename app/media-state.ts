// #18/#28 Pure helpers shared by the chat page and the appearance panels.
export type Outfit={id:string;name:string;assetId:string};
export type MediaSettings={avatars:Record<string,string>;outfits:Record<string,Outfit[]>;defaultOutfit:Record<string,string>;roomBackgrounds:Record<string,string>;defaultBackground:string|null;roomOutfits:Record<string,Record<string,string>>};
export type MediaView={version:number;settings:MediaSettings;assets:{id:string;width:number;height:number;mime:string}[]};
export const emptyMedia:MediaView={version:0,settings:{avatars:{},outfits:{},defaultOutfit:{},roomBackgrounds:{},defaultBackground:null,roomOutfits:{}},assets:[]};
const known=(view:MediaView,id:string|null|undefined)=>!!id&&view.assets.some(a=>a.id===id);
export const mediaURL=(id:string)=>'/api/media/'+encodeURIComponent(id);
export function avatarFor(view:MediaView,characterId:string|null|undefined){const id=view.settings.avatars[characterId||'user'];return known(view,id)?mediaURL(id):null}
export function backgroundFor(view:MediaView,roomId:string){const id=view.settings.roomBackgrounds[roomId]??view.settings.defaultBackground;return known(view,id)?mediaURL(id!):null}
// Room choice wins over the member's default outfit; a missing outfit falls back to the default.
export function outfitFor(view:MediaView,roomId:string,characterId:string):Outfit|null{const list=view.settings.outfits[characterId]||[],pick=(id?:string)=>list.find(o=>o.id===id);return pick(view.settings.roomOutfits[roomId]?.[characterId])||pick(view.settings.defaultOutfit[characterId])||null}
export function portraitsFor(view:MediaView,roomId:string,memberIds:string[]){return memberIds.map(id=>({characterId:id,outfit:outfitFor(view,roomId,id)})).filter((p):p is {characterId:string;outfit:Outfit}=>!!p.outfit&&known(view,p.outfit.assetId)).map(p=>({...p,url:mediaURL(p.outfit.assetId)}))}
export function parseMediaView(value:unknown):MediaView{const v=value as MediaView;if(!v||typeof v.version!=='number'||!v.settings||!Array.isArray(v.assets))throw Error('外觀設定格式不正確');return {...emptyMedia,...v,settings:{...emptyMedia.settings,...v.settings}}}
// Reads a File into base64 without the data: prefix (the page never builds blob/data URLs for display).
export function fileToBase64(file:Blob):Promise<string>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error('讀取圖片失敗'));r.onload=()=>{const s=String(r.result);resolve(s.slice(s.indexOf(',')+1))};r.readAsDataURL(file)})}
const PORTRAIT_KEY='chatroom-portraits-visible';
export function loadPortraitToggle(){try{return localStorage.getItem(PORTRAIT_KEY)==='1'}catch{return false}}
export function savePortraitToggle(on:boolean){try{localStorage.setItem(PORTRAIT_KEY,on?'1':'0')}catch{}}
export const mediaErrors:Record<string,string>={MEDIA_TYPE_UNSUPPORTED:'只接受 PNG、JPEG、WebP、GIF 圖片（不接受 SVG 等其他格式）。',MEDIA_IMAGE_INVALID:'圖片檔案無法辨識，或長寬超過 8192 像素。',MEDIA_IMAGE_TOO_LARGE:'單張圖片最大 8 MiB。',MEDIA_LIBRARY_FULL:'圖庫已達上限（300 張／256 MiB，或單一成員 20 套服裝）。',MEDIA_LABEL_INVALID:'名稱最多 60 字，且不能包含 < >。',MEDIA_SETTINGS_CONFLICT:'外觀設定已在別處變更，已重新讀取，請再操作一次。',MEDIA_IN_USE:'這張圖正在使用中；請先取消它作為頭像、背景或服裝，再刪除。',MEDIA_CONFIRMATION_REQUIRED:'請輸入 DELETE_IMAGE。',MEDIA_NOT_FOUND:'找不到這張圖片。',MEDIA_TARGET_INVALID:'找不到這位成員、房間或服裝。'};
export const mediaMessage=(e:unknown)=>mediaErrors[(e as Error).message]||(e as Error).message;
