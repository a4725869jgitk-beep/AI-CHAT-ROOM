import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {buildPwa} from '../scripts/build-pwa.mjs';
import {shellState,queryShell,connectPwa} from '../app/pwa-state.ts';
const origin='https://fixture.invalid',project=fileURLToPath(new URL('../',import.meta.url));
async function fixture(t){
 t.mock.method(globalThis,'fetch',()=>assert.fail('No external network'));
 const root=await mkdtemp(join(tmpdir(),'chatroom-pwa-r1-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'.vite'));await mkdir(join(root,'assets'));
 const values={'index.html':'<!doctype html><title>0.1.2</title><script src="/assets/main-current.js"></script>','assets/main-current.js':'console.log("current gate");','assets/shared-current.js':'console.log("current shared");','assets/main-current.css':'body{color:white}','assets/lazy-current.js':'console.log("lazy");','assets/waitlab-unneeded.js':'lab','assets/old-leftover.js':'old leftovers','icon.svg':'<svg/>','icon-180.png':'png180','icon-192.png':'png192','icon-512.png':'png512','manifest.webmanifest':JSON.stringify({icons:[{src:'/icon-192.png'},{src:'/icon-512.png'}]})};
 for(const [path,value] of Object.entries(values))await writeFile(join(root,path),value);
 const manifest={'index.html':{file:'assets/main-current.js',isEntry:true,imports:['_shared'],dynamicImports:['_lazy']},_shared:{file:'assets/shared-current.js',css:['assets/main-current.css']},_lazy:{file:'assets/lazy-current.js'},'wait-lab.html':{file:'assets/waitlab-unneeded.js',isEntry:true}};
 await writeFile(join(root,'.vite/manifest.json'),JSON.stringify(manifest));const template=await readFile(new URL('../public/sw.js',import.meta.url),'utf8'),config=await buildPwa(root,'0.1.2',template),source=await readFile(join(root,'sw.js'),'utf8');return {root,values,manifest,template,config,source};
}
function runtime(f){
 const maps=new Map(),listeners=new Map(),network=[],actions=[];let offline=false,mutate=null;
 const key=x=>typeof x==='string'?x:x.url;
 const caches={async open(name){if(!maps.has(name))maps.set(name,new Map());const map=maps.get(name);return {async match(request){return map.get(key(request))?.clone()},async put(request,response){map.set(key(request),response.clone())}}},async keys(){return [...maps.keys()]}};
 const self={location:{origin},addEventListener(name,fn){listeners.set(name,fn)},async skipWaiting(){actions.push('skip')},clients:{async claim(){actions.push('claim')}}};
 const fetch=async request=>{network.push({url:request.url,cache:request.cache,method:request.method,redirect:request.redirect});if(offline)throw Error('offline');const path=new URL(request.url).pathname,value=mutate?.(path)??f.values[path==='/'?'index.html':path.slice(1)];if(value instanceof Response)return value;if(value===undefined)return new Response('not found',{status:404});return new Response(value,{headers:{'content-type':path==='/'?'text/html':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'application/octet-stream'}})};
 runInNewContext(f.source,{self,caches,fetch,crypto:webcrypto,URL,Request,Response,Uint8Array,AbortSignal});
 async function event(name,extra={}){let promise;listeners.get(name)({...extra,waitUntil(p){promise=p}});if(promise)await promise}
 async function request(path,{method='GET',external=false}={}){let result;const url=external?'https://other.invalid'+path:origin+path;listeners.get('fetch')({request:new Request(url,{method}),respondWith(value){result=value}});return result?await result:undefined}
 async function status(){let value;await event('message',{data:{type:'CHATROOM_SHELL_STATUS'},ports:[{postMessage(v){value=JSON.parse(JSON.stringify(v))}}]});return value}
 return {maps,caches,network,actions,event,request,status,setOffline(v){offline=v},setMutate(v){mutate=v}};
}
test('PWA builder follows main static/dynamic dependencies only, hashes exact bytes and refuses non-static manifest paths',async t=>{
 const f=await fixture(t);assert.ok(f.config.files['/assets/lazy-current.js']);assert.ok(f.config.files['/assets/shared-current.js']);assert.ok(f.config.files['/assets/main-current.css']);assert.ok(!f.config.files['/assets/waitlab-unneeded.js']);assert.ok(!f.config.files['/assets/old-leftover.js']);assert.ok(!f.source.includes('/* PWA_CONFIG */null'));assert.deepEqual(JSON.parse(await readFile(join(f.root,'pwa-build.json'),'utf8')),f.config);
 for(const file of ['../credentials.json','api/me','assets/../../secret.txt']){f.manifest['index.html'].file=file;await writeFile(join(f.root,'.vite/manifest.json'),JSON.stringify(f.manifest));await assert.rejects(()=>buildPwa(f.root,'0.1.2',f.template),/PWA_(ASSET_INVALID|PATH_INVALID|HTML_MANIFEST_MISMATCH)/)}
});
test('new worker verifies and caches every main-shell resource with HTTP reload before skipWaiting then claims clients',async t=>{
 const f=await fixture(t),r=runtime(f);await r.event('install');assert.deepEqual(r.actions,['skip']);assert.equal(r.network.length,Object.keys(f.config.files).length);assert.ok(r.network.every(x=>x.cache==='reload'&&x.method==='GET'&&x.redirect==='error'));await r.event('activate');assert.deepEqual(r.actions,['skip','claim']);assert.equal((await r.status()).complete,true);assert.equal((await r.status()).version,'0.1.2');
});
test('stale HTML cannot activate a new worker or overwrite any legacy shell',async t=>{
 const f=await fixture(t),r=runtime(f),old=await r.caches.open('chatroom-shell-v14');await old.put(origin+'/',new Response('OLD PAIR FORM'));r.setMutate(path=>path==='/'?'OLD HTTP CACHED HTML':undefined);await assert.rejects(()=>r.event('install'),/PWA_BUILD_MISMATCH/);assert.deepEqual(r.actions,[]);assert.equal(await (await old.match(origin+'/')).text(),'OLD PAIR FORM');assert.equal((await r.status()).complete,false);await assert.rejects(()=>r.event('activate'),/INCOMPLETE/);assert.deepEqual(r.actions,[]);
});
test('missing or changed JavaScript/CSS leaves installation incomplete, without skipWaiting or false ready',async t=>{
 const f=await fixture(t);for(const [path,value] of [['/assets/main-current.js',new Response('missing',{status:404})],['/assets/main-current.css','STALE CSS']]){const r=runtime(f);r.setMutate(p=>p===path?value:undefined);await assert.rejects(()=>r.event('install'),/PWA_(RESOURCE_UNAVAILABLE|BUILD_MISMATCH)/);assert.deepEqual(r.actions,[]);assert.equal((await r.status()).complete,false)}
});
test('offline reload uses this generation HTML and every required asset, never a legacy HTML or arbitrary cache match',async t=>{
 const f=await fixture(t),r=runtime(f);for(const name of ['chatroom-shell-v14','unrelated-app']){const old=await r.caches.open(name);await old.put(origin+'/',new Response('OLD PAIR FORM'))}await r.event('install');await r.event('activate');r.setOffline(true);const before=r.network.length;
 for(const path of Object.keys(f.config.files)){const response=await r.request(path);assert.equal(response.status,200);assert.equal(await response.text(),f.values[path==='/'?'index.html':path.slice(1)])}assert.equal(await (await r.request('/index.html?offline=1')).text(),f.values['index.html']);assert.equal(r.network.length,before);for(const name of ['chatroom-shell-v14','unrelated-app'])assert.equal(await (await (await r.caches.open(name)).match(origin+'/')).text(),'OLD PAIR FORM');
});
test('worker never intercepts or caches API/auth requests, mutations, cross-origin traffic or unknown documents',async t=>{
 const f=await fixture(t),r=runtime(f);await r.event('install');const before=r.network.length;
 for(const path of ['/api','/api/me','/api/rooms','/oauth/callback','/credentials.json','/wait-lab.html','/sw.js','/unknown'])assert.equal(await r.request(path),undefined);assert.equal(await r.request('/',{method:'POST'}),undefined);assert.equal(await r.request('/',{external:true}),undefined);assert.equal(r.network.length,before);
 for(const map of r.maps.values())for(const url of map.keys())assert.ok(!url.includes('/api/')&&!url.includes('credentials'));
});
test('lost static entry is reported as incomplete and returns a versioned failure instead of old assets or HTML',async t=>{
 const f=await fixture(t),r=runtime(f);await r.event('install');const map=r.maps.get('chatroom-shell-'+f.config.version+'-'+f.config.build);map.delete(origin+'/assets/main-current.js');r.setOffline(true);assert.equal((await r.status()).complete,false);const response=await r.request('/assets/main-current.js');assert.equal(response.status,503);assert.match(await response.text(),/v0.1.2.*離線介面不完整/);
});
test('readiness requires current page version and actual entry script, not just a cached version label',()=>{
 const good={type:'CHATROOM_SHELL_STATUS',version:'0.1.2',build:'0123456789abcdef',entry:'/assets/main-new.js',styles:[],complete:true};assert.equal(shellState(good,'0.1.2','/assets/main-new.js').phase,'ready');assert.equal(shellState(good,'0.1.1','/assets/main-old.js').phase,'update');assert.equal(shellState(good,'0.1.2','/assets/main-old.js').phase,'update');assert.equal(shellState({...good,styles:['/assets/new.css']},'0.1.2',good.entry,['/assets/old.css']).phase,'update');for(const value of [null,{...good,complete:false},{...good,entry:'/api/me'},{...good,build:'bad'}])assert.equal(shellState(value,'0.1.2',good.entry).phase,'unavailable');
});
test('old worker without status response times out locally and does not retry or request network',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));let calls=0;assert.equal(await queryShell({postMessage(){calls++}},10),null);assert.equal(calls,1);assert.equal(await queryShell(null,10),null);
});
test('controller changes recheck readiness without reloading the page or sending user data',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No network'));const container=new EventTarget(),registration=new EventTarget();registration.installing=null;const states=[],registrations=[];let posts=0,notify=()=>{};
 const next=()=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('local status timed out')),2000);notify=()=>{clearTimeout(timer);resolve()}});
 function worker(version,entry){return {postMessage(message,ports){posts++;assert.deepEqual(message,{type:'CHATROOM_SHELL_STATUS'});ports[0].postMessage({type:'CHATROOM_SHELL_STATUS',version,entry,styles:[],build:'0123456789abcdef',complete:true})}}}
 container.controller=worker('0.1.1','/assets/main-old.js');container.ready=Promise.resolve(registration);container.register=async(...args)=>{registrations.push(args);return registration};const first=next(),stop=connectPwa(container,'0.1.2','/assets/main-new.js',s=>{states.push(s);notify()});t.after(stop);await first;assert.equal(states.at(-1).phase,'update');assert.deepEqual(registrations,[['/sw.js',{updateViaCache:'none'}]]);const second=next();container.controller=worker('0.1.2','/assets/main-new.js');container.dispatchEvent(new Event('controllerchange'));await second;assert.equal(states.at(-1).phase,'ready');stop();const before=posts;container.dispatchEvent(new Event('controllerchange'));assert.equal(posts,before);
});
test('offline readiness React label always identifies page version and distinguishes ready, update and unknown',async t=>{
 const dir=await mkdtemp(join(project,'.pwa-render-'));t.after(()=>rm(dir,{recursive:true,force:true}));const source=await readFile(new URL('../app/PwaStatus.tsx',import.meta.url),'utf8'),result=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}),file=join(dir,'status.mjs');await writeFile(file,result.outputText);const {PwaStatus}=await import(pathToFileURL(file).href);
 for(const phase of ['checking','ready','update','unavailable']){const html=renderToStaticMarkup(React.createElement(PwaStatus,{version:'0.1.2',state:{phase,version:'0.4.18',build:'0123456789abcdef'}}));assert.match(html,/目前介面 v0.1.2/);if(phase==='ready')assert.match(html,/離線介面已就緒/);if(phase==='update')assert.match(html,/先處理未保存草稿，再手動重新整理/);if(phase==='unavailable')assert.ok(!html.includes('已就緒'))}
});
