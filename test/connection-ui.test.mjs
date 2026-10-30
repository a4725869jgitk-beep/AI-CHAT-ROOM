import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {checkIdentity} from '../app/connection-state.ts';
import {createApp} from '../server/app.mjs';
import {openStore,id,now} from '../server/store.mjs';
import {RoomTools} from '../server/system/rooms.mjs';
const project=fileURLToPath(new URL('../',import.meta.url));
async function component(t,name){const directory=await mkdtemp(join(project,'.ui-render-'));t.after(()=>rm(directory,{recursive:true,force:true}));const source=await readFile(new URL('../app/'+name+'.tsx',import.meta.url),'utf8'),result=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}),file=join(directory,name+'.mjs');await writeFile(file,result.outputText);return import(pathToFileURL(file).href)}
const identity={id:'same-device',role:'companion',label:'Phone'};
test('identity checks distinguish confirmed /me 401 from health failures, throttling and malformed responses',async()=>{
 for(const failure of [Error('offline'),Object.assign(Error('rate'),{status:429}),Object.assign(Error('server'),{status:503}),Object.assign(Error('health unauthorized'),{status:401})]){const calls=[];assert.deepEqual(await checkIdentity(async path=>{calls.push(path);throw failure}),{state:'unreachable'});assert.deepEqual(calls,['/health'])}
 for(const failure of [Error('offline'),Object.assign(Error('rate'),{status:429}),Object.assign(Error('server'),{status:500}),Object.assign(Error('denied'),{status:403})])assert.deepEqual(await checkIdentity(async path=>{if(path==='/health')return {};throw failure}),{state:'unreachable'});
 for(const code of ['SESSION_MISSING','SESSION_INVALID','SESSION_DEVICE_NOT_FOUND','SESSION_REVOKED','SESSION_EXPIRED'])assert.deepEqual(await checkIdentity(async path=>{if(path==='/health')return {};throw Object.assign(Error('unauthorized'),{status:401,code})}),{state:'pair_required',reason:code});
 assert.deepEqual(await checkIdentity(async path=>path==='/health'?{}:null),{state:'unreachable'});
 assert.deepEqual(await checkIdentity(async path=>path==='/health'?{}:identity),{state:'paired',identity});
});
test('offline and checking React gates never render pairing inputs or assert a valid session; confirmed 401 exposes pairing',async t=>{
 const {ConnectionGate}=await component(t,'ConnectionGate'),children=React.createElement('input',{type:'password','aria-label':'單次配對碼'});
 for(const state of ['checking','unreachable']){const html=renderToStaticMarkup(React.createElement(ConnectionGate,{state,cooldown:17,retry(){},children}));assert.ok(!html.includes('type="password"'));assert.ok(!html.includes('配對仍有效'));assert.match(html,/有效性須等主機恢復後確認/);assert.match(html,/Tailscale/);assert.match(html,/等待17秒/);assert.match(html,/<button disabled/)}
 assert.match(renderToStaticMarkup(React.createElement(ConnectionGate,{state:'pair_required',cooldown:0,retry(){},children})),/type="password"/);
});
test('real local HTTP identity survives an unreachable interval without creating a device or extending expiry; revocation requires pairing',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('No external request'));const root=await mkdtemp(join(tmpdir(),'chatroom-identity-0417-')),f=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'fixture',origins:['http://localhost']});t.after(async()=>{await f.app.close();await rm(root,{recursive:true,force:true})});
 const p=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'fixture',label:'Retained'}}),cookie=p.headers['set-cookie'].split(';')[0],device=p.json(),before=f.store.one('SELECT * FROM devices WHERE id=?',device.id),count=f.store.one('SELECT COUNT(*) n FROM devices').n;
 let reachable=true;const read=async path=>{if(!reachable)throw Error('host unreachable');const r=await f.app.inject({url:'/api'+path,headers:{cookie}});if(r.statusCode!==200)throw Object.assign(Error('read denied'),{status:r.statusCode,code:r.json().code});assert.equal(r.headers['set-cookie'],undefined);return r.json()};
 assert.equal((await checkIdentity(read)).identity.id,device.id);reachable=false;assert.deepEqual(await checkIdentity(read),{state:'unreachable'});reachable=true;assert.equal((await checkIdentity(read)).identity.id,device.id);assert.equal(f.store.one('SELECT COUNT(*) n FROM devices').n,count);assert.equal(f.store.one('SELECT * FROM devices WHERE id=?',device.id).expires_at,before.expires_at);
 f.store.run('UPDATE devices SET revoked_at=? WHERE id=?',now(),device.id);assert.equal((await checkIdentity(read)).state,'pair_required');
});