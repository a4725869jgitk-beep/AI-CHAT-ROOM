// Filled by scripts/build-pwa.mjs after Vite emits its manifest.
const SHELL=/* PWA_CONFIG */null;
const CACHE=SHELL?'chatroom-shell-'+SHELL.version+'-'+SHELL.build:'chatroom-shell-unbuilt';
const READY='/__chatroom_shell_ready__';
const target=path=>new URL(path,self.location.origin).href;
async function verifiedFetch(path){
 const response=await fetch(new Request(target(path),{cache:'reload',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(30000)}));
 if(!response.ok||response.type==='opaque')throw Error('PWA_RESOURCE_UNAVAILABLE');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==SHELL.files[path])throw Error('PWA_BUILD_MISMATCH');
 return response;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 if(!SHELL)throw Error('PWA_BUILD_REQUIRED');
 const cache=await caches.open(CACHE);
 // Do not skip waiting until this exact HTML, JS, CSS and icon set is complete.
 // A stale HTTP response or missing asset leaves the previous worker in charge.
 for(const path of Object.keys(SHELL.files))await cache.put(target(path),await verifiedFetch(path));
 await cache.put(target(READY),new Response(SHELL.build));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 if(!SHELL||!await cache.match(target(READY)))throw Error('PWA_SHELL_INCOMPLETE');
 await self.clients.claim();
 // Keep previous static generations for already-open pages. Never clear cookies,
 // application storage or unrelated caches. Navigation never searches old shells.
})()));
self.addEventListener('message',event=>{
 if(event.data?.type!=='CHATROOM_SHELL_STATUS'||!event.ports?.[0])return;
 event.waitUntil((async()=>{const cache=await caches.open(CACHE),complete=!!SHELL&&!!await cache.match(target(READY))&&(await Promise.all(Object.keys(SHELL.files).map(path=>cache.match(target(path))))).every(Boolean);event.ports[0].postMessage({type:'CHATROOM_SHELL_STATUS',version:SHELL?.version,build:SHELL?.build,entry:SHELL?.entry,styles:SHELL?.styles,complete})})());
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(!SHELL||url.origin!==self.location.origin||request.method!=='GET'||url.pathname==='/api'||url.pathname.startsWith('/api/')||url.pathname==='/sw.js')return;
 const path=url.pathname==='/'||url.pathname==='/index.html'?'/':url.pathname;
 const known=Object.hasOwn(SHELL.files,path),oldAsset=/^\/assets\/[A-Za-z0-9_-]+\.(?:js|css|woff2?|png|svg)$/.test(path);
 if(!known&&!oldAsset)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  if(known){
   const response=await cache.match(target(path));
   if(response)return response;
   try{const fresh=await verifiedFetch(path);await cache.put(target(path),fresh.clone());return fresh}catch{return new Response('AI聊天室 v'+SHELL.version+'：離線介面不完整，請連回主機後更新。',{status:503,headers:{'content-type':'text/plain;charset=utf-8'}})}
  }
  // Only immutable named assets may fall back to previous app caches. Old HTML
  // must never be used to satisfy a new-generation navigation.
  for(const name of await caches.keys())if(name!==CACHE&&/^chatroom-shell-/.test(name)){const old=await (await caches.open(name)).match(request);if(old)return old}
  return fetch(request);
 })());
});
