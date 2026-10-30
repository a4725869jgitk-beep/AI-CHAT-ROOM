import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadNetworkConfig,validateOrigins} from '../server/network-config.mjs';
import {createApp} from '../server/app.mjs';
import {spawn} from 'node:child_process';
function fixture(t){const data=mkdtempSync(join(tmpdir(),'chatroom-network-'));t.after(()=>rmSync(data,{recursive:true,force:true}));return data}
const origins=['http://127.0.0.1:4327','http://localhost:4327','https://my-pc.example.ts.net'];
test('canonical origins normalize hostname case and default ports without widening authority',t=>{
 const data=fixture(t),saved=loadNetworkConfig({data,envOrigins:'HTTPS://MY-PC.EXAMPLE.TS.NET:443,http://LOCALHOST:80,https://my-pc.example.ts.net'});
 assert.deepEqual(saved.origins,['https://my-pc.example.ts.net','http://localhost']);assert.deepEqual(loadNetworkConfig({data}).origins,saved.origins);
 assert.deepEqual(validateOrigins(['https://my-pc.example.ts.net:444']),['https://my-pc.example.ts.net:444']);
});
test('first explicit origin setting survives restart; exact Host/Origin enforced',async t=>{
 const data=fixture(t),first=loadNetworkConfig({data,envOrigins:origins.join(',')});assert.equal(first.source,'saved-new');
 const again=loadNetworkConfig({data});assert.deepEqual(again.origins,origins);assert.equal(again.source,'saved');
 const {app}=await createApp({dbFile:join(data,'test.sqlite'),origins:again.origins});t.after(()=>app.close());
 assert.equal((await app.inject({url:'/api/health',headers:{host:'my-pc.example.ts.net',origin:origins[2]}})).statusCode,200);
 for(const headers of [{host:'other.example.ts.net'},{host:'my-pc.example.ts.net.evil.test'},{host:'my-pc.example.ts.net',origin:'https://other.example.ts.net'}])assert.equal((await app.inject({url:'/api/health',headers})).statusCode,403);
});
test('existing configuration and unrelated user data are never overwritten by an environment override',t=>{
 const data=fixture(t),file=loadNetworkConfig({data,envOrigins:origins.join(',')}).file;
 const before=readFileSync(file,'utf8');writeFileSync(join(data,'user-data.txt'),'keep');
 const override=loadNetworkConfig({data,envOrigins:'http://localhost:4327'});assert.equal(override.temporaryOverride,true);assert.deepEqual(override.origins,['http://localhost:4327']);
 assert.equal(readFileSync(file,'utf8'),before);assert.deepEqual(loadNetworkConfig({data}).origins,origins);assert.equal(readFileSync(join(data,'user-data.txt'),'utf8'),'keep');
});
test('default localhost launch creates no trust file; malformed/future config fails closed without modification',t=>{
 const data=fixture(t),defaults=loadNetworkConfig({data});assert.equal(defaults.source,'default');assert.equal(existsSync(defaults.file),false);
 for(const body of ['{broken',JSON.stringify({version:2,origins}),JSON.stringify({version:1,origins:['http://remote.test']})]){
  writeFileSync(defaults.file,body);assert.throws(()=>loadNetworkConfig({data,envOrigins:origins.join(',')}),/已停止啟動/);assert.equal(readFileSync(defaults.file,'utf8'),body);
 }
});
test('invalid/wildcard origins cannot be persisted and origin counts are bounded',t=>{
 const data=fixture(t);
 for(const raw of ['', 'https://*.ts.net','https://user:pass@remote.test','https://remote.test/path','https://remote.test/','https://remote.test?x=1','http://remote.test','file:///tmp/example'])assert.throws(()=>loadNetworkConfig({data,envOrigins:raw}));
 assert.equal(existsSync(join(data,'network.json')),false);assert.throws(()=>validateOrigins(Array(17).fill('https://remote.test')));
});
test('real startup saves once and a fresh process with no origin environment loads the same file',async t=>{
 const data=fixture(t);
 async function launch(envOrigins){
  const env={...process.env,CHATROOM_DATA:data,CHATROOM_PORT:'0',CHATROOM_PROTOCOL_LAB:'0'};delete env.CHATROOM_ORIGINS;
  if(envOrigins!==undefined)env.CHATROOM_ORIGINS=envOrigins;
  const child=spawn(process.execPath,['server/start.mjs'],{env,stdio:['ignore','pipe','pipe']});let output='',stderr='';
  t.after(()=>child.kill('SIGTERM'));child.stderr.on('data',b=>stderr+=b);
  const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('startup timeout '+stderr)),5000);
   child.stdout.on('data',b=>{output+=b;if(/來源設定/.test(output)){clearTimeout(timer);resolve()}});
   child.once('exit',code=>{clearTimeout(timer);reject(Error('startup failed '+code+' '+stderr))});
  });
  child.kill('SIGTERM');assert.deepEqual(await exited,{code:0,signal:null});return output;
 }
 assert.match(await launch(origins.join(',')),/來源設定已保存/);const before=readFileSync(join(data,'network.json'),'utf8');
 assert.match(await launch(),/已讀取保存的來源設定/);assert.equal(readFileSync(join(data,'network.json'),'utf8'),before);
});
