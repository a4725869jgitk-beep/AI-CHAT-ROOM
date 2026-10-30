import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {webDesktopIO} from '../app/desktop-io.ts';

// Real HTTP route injection and on-disk SQLite, synthetic personas only.
async function fixture(t){
 t.mock.method(globalThis,'fetch',()=>assert.fail('No external requests'));
 const root=await mkdtemp(join(tmpdir(),'chatroom-persona-roundtrip-'));
 const app=await createApp({dbFile:join(root,'chatroom.sqlite'),pairCode:'persona-fixture',origins:['http://localhost']});
 t.after(async()=>{await app.app.close();await rm(root,{recursive:true,force:true})});
 await app.app.ready();
 const pair=await app.app.inject({method:'POST',url:'/api/pair',payload:{code:'persona-fixture',label:'test owner'}});
 const headers={cookie:pair.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 const request=(path,payload={})=>app.app.inject({method:'POST',url:'/api/system/'+path,headers,payload});
 const post=async(path,payload)=>{const response=await request(path,payload);assert.equal(response.statusCode,200,response.body);return response.json()};
 const save=async preview=>post('persona-save',{ticketId:preview.ticketId,confirmation:'SAVE_PERSONAS'});
 return {...app,post,request,save};
}
test('six personas export/import preserves CRLF, emoji and combining characters; same import is a no-op',async t=>{
 const f=await fixture(t),original=await f.post('persona-export'),configs=f.store.all('SELECT id,config FROM characters');
 const data={...original,personas:original.personas.map((p,i)=>({id:p.id,persona:`測試 ${i} 🔵👩‍🔬 e\u0301\r\n第二行\n尾端空白  `}))};
 const input=await webDesktopIO.readPersonaFile(new File([JSON.stringify(data)],'six.json'));
 const preview=await f.post('persona-preview',input);assert.equal(preview.changes.length,6);
 assert.deepEqual(await f.post('persona-export'),original);
 assert.equal((await f.save(preview)).saved,6);assert.deepEqual(await f.post('persona-export'),data);
 const reimport=await webDesktopIO.readPersonaFile(new File([JSON.stringify(await f.post('persona-export'))],'again.json'));
 assert.equal((await f.save(await f.post('persona-preview',reimport))).saved,0);
 for(const p of data.personas){const h=(await f.post('persona-history',{characterId:p.id})).history;assert.equal(h.length,2);assert.equal(h[0].persona,p.persona)}
 assert.deepEqual(f.store.all('SELECT id,config FROM characters'),configs);
 for(const table of ['messages','turns','model_invocations'])assert.equal(f.store.one(`SELECT count(*) AS n FROM ${table}`).n,0);
});
test('TXT/Markdown import and restoring a previous persona append exact versions, never replace history',async t=>{
 const f=await fixture(t),before=(await f.post('persona-export')).personas.find(p=>p.id==='blue').persona;
 for(const name of ['blue.txt','blue.md']){
  const text=`${name}\n**測試用，不是預設人格**\n🔵`,input=await webDesktopIO.readPersonaFile(new File(['\uFEFF'+text],name));
  await f.save(await f.post('persona-preview',{...input,characterId:'blue'}));
 }
 const history=(await f.post('persona-history',{characterId:'blue'})).history;
 const preview=await f.post('persona-revert-preview',{characterId:'blue',version:1});
 assert.equal(preview.changes[0].persona,before);await f.save(preview);
 const after=(await f.post('persona-history',{characterId:'blue'})).history;
 assert.equal(after[0].version,4);assert.equal(after[0].restore_of,1);assert.equal(after[0].persona,before);assert.deepEqual(after.slice(1),history);
});
test('one conflicting member rejects an entire six-person import and consumes its stale preview',async t=>{
 const f=await fixture(t),all=await f.post('persona-export');all.personas=all.personas.map(p=>({...p,persona:'新草稿 '+p.id}));
 const bulk=await f.post('persona-preview',{kind:'file',name:'six.json',text:JSON.stringify(all)});
 await f.save(await f.post('persona-preview',{kind:'paste',characterId:'grok',text:'另一視窗剛保存'}));
 const before=await f.post('persona-export'),audit=f.store.all('SELECT * FROM audit_log');
 const conflict=await f.request('persona-save',{ticketId:bulk.ticketId,confirmation:'SAVE_PERSONAS'});
 assert.equal(conflict.statusCode,409);assert.match(conflict.body,/PERSONA_VERSION_CONFLICT/);
 assert.deepEqual(await f.post('persona-export'),before);assert.deepEqual(f.store.all('SELECT * FROM audit_log'),audit);
 assert.match((await f.request('persona-save',{ticketId:bulk.ticketId,confirmation:'SAVE_PERSONAS'})).body,/PERSONA_PREVIEW_EXPIRED/);
});
test('invalid UTF-8/file size/extensions fail before persona preview and never guess an encoding',async()=>{
 for(const file of [new File([new Uint8Array([0xc3,0x28])],'bad.txt'),new File(['x'.repeat(220001)],'large.md'),new File(['text'],'bad.exe')])await assert.rejects(webDesktopIO.readPersonaFile(file));
 const text='🔵\n原樣保留';assert.equal((await webDesktopIO.readPersonaFile(new File([text],'ok.MD'))).text,text);
});
test('8000 UTF-16 units accepted; over-limit JSON entry rejects all members without truncation',async t=>{
 const f=await fixture(t),text='🔵'.repeat(4000);await f.save(await f.post('persona-preview',{kind:'paste',characterId:'blue',text}));
 const before=await f.post('persona-export'),data={...before,personas:before.personas.map(p=>({...p,persona:p.id==='grok'?text+'x':'new'}))};
 const response=await f.request('persona-preview',{kind:'file',name:'limit.json',text:JSON.stringify(data)});
 assert.equal(response.statusCode,409);assert.match(response.body,/PERSONA_IMPORT_INVALID/);assert.deepEqual(await f.post('persona-export'),before);
});
