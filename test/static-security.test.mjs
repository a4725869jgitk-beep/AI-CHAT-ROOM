import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {createApp} from '../server/app.mjs';

// Send the literal HTTP path: app.inject / URL constructors can normalize dot segments.
function rawGet(port,path){return new Promise((ok,no)=>{
 const req=request({hostname:'127.0.0.1',port,path,headers:{host:'localhost'}},res=>{
  let body='';res.setEncoding('utf8');res.on('data',b=>body+=b);res.on('end',()=>ok({status:res.statusCode,body,headers:res.headers}));
 });req.on('error',no);req.setTimeout(5000,()=>req.destroy(Error('Local fixture timeout')));req.end();
})}
test('literal HTTP noncanonical static paths cannot expose guarded files or files outside static root',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-static-security-')),dist=join(dir,'dist');
 let app;
 try{
  await mkdir(join(dist,'api'),{recursive:true});
  await writeFile(join(dist,'index.html'),'PUBLIC_STATIC_FIXTURE');
  await writeFile(join(dist,'api','private.txt'),'SYNTHETIC_GUARDED_FILE');
  await writeFile(join(dir,'outside.txt'),'SYNTHETIC_OUTSIDE_FILE');
  ({app}=await createApp({dbFile:join(dir,'chatroom.sqlite'),dist,origins:['http://localhost']}));
  await app.listen({host:'127.0.0.1',port:0});const port=app.server.address().port;
  const plain=await rawGet(port,'/');assert.equal(plain.status,200);assert.equal(plain.body,'PUBLIC_STATIC_FIXTURE');
  const direct=await rawGet(port,'/api/private.txt');assert.equal(direct.status,401);
  for(const path of ['/foo/../api/private.txt','/foo/%2E%2E/api/private.txt','/foo/%2e%2e/api/private.txt','/./api/private.txt','//api/private.txt','/foo%2F..%2Fapi/private.txt','/../outside.txt','/%2e%2e/outside.txt']){
   const r=await rawGet(port,path);assert.ok([400,401,403,404].includes(r.status),`${path}: ${r.status}`);
   assert.equal(r.body.includes('SYNTHETIC_GUARDED_FILE'),false,path);
   assert.equal(r.body.includes('SYNTHETIC_OUTSIDE_FILE'),false,path);
  }
  const denied=await app.inject({url:'/',headers:{host:'untrusted.invalid'}});assert.equal(denied.statusCode,403);
 }finally{if(app)await app.close();await rm(dir,{recursive:true,force:true})}
});
test('PWA script and manifest retain usable MIME types and zero-age caching; API remains no-store',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-static-pwa-')),dist=join(dir,'dist');let app;
 try{
  await mkdir(dist);await writeFile(join(dist,'index.html'),'PUBLIC_PWA_FIXTURE');
  for(const name of ['sw.js','manifest.webmanifest'])await writeFile(join(dist,name),await readFile(new URL('../public/'+name,import.meta.url)));
  ({app}=await createApp({dbFile:join(dir,'chatroom.sqlite'),dist,origins:['http://localhost']}));await app.listen({host:'127.0.0.1',port:0});const port=app.server.address().port;
  const sw=await rawGet(port,'/sw.js');assert.equal(sw.status,200);assert.match(sw.headers['content-type'],/(?:application|text)\/javascript/);assert.match(sw.headers['cache-control'],/(?:no-store|max-age=0)(?:\b|,)/);
  const manifest=await rawGet(port,'/manifest.webmanifest');assert.equal(manifest.status,200);assert.match(manifest.headers['content-type'],/application\/manifest\+json/);assert.match(manifest.headers['cache-control'],/(?:no-store|max-age=0)(?:\b|,)/);assert.equal(JSON.parse(manifest.body).start_url,'/');
  const health=await rawGet(port,'/api/health');assert.equal(health.status,200);assert.equal(health.headers['cache-control'],'no-store');assert.equal(JSON.parse(health.body).realModels,0);
 }finally{if(app)await app.close();await rm(dir,{recursive:true,force:true})}
});
