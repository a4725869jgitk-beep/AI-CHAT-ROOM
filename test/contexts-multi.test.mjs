// Member context import with several files: merged by date, duplicates dropped, window anchored on the newest date.
import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../server/store.mjs';
import {MemberContexts,mergeContext,splitBlocks,analyseContext,markSources} from '../server/system/contexts.mjs';

const A='開頭說明\n\n使用者\n2026-09-01 10:00\n早安\n\n測試藍\n2026-09-01 10:01\n早\n\n使用者\n2026-10-20 09:00\n最近的話';
const B='使用者\n2026-10-20 09:00\n最近的話\n\n使用者\n2026-10-25 08:00\n更新的話';
const NOTE='沒有日期的筆記\n第二行';
const at=new Date('2026-10-31T03:00:00Z');

test('blocks keep the speaker label and any leading notes with their dated message',()=>{
 const b=splitBlocks(A);assert.equal(b.length,3);assert.ok(b[0].text.startsWith('開頭說明\n\n使用者\n2026-09-01'));assert.ok(b[1].text.startsWith('測試藍\n2026-09-01 10:01'));
 assert.deepEqual(splitBlocks(NOTE),[],'no dates, no blocks');
});

test('several files merge in date order, overlapping messages are kept once, undated files sit at their import date',()=>{
 const m=mergeContext({files:[{name:'b.txt',text:B},{name:'a.txt',text:A},{name:'note.md',text:NOTE}],importedAt:at});
 assert.deepEqual(m.added.map(x=>[x.name,x.kept,x.duplicates,x.oldest,x.newest,x.undated]),[['b.txt',2,0,'2026-10-20','2026-10-25',false],['a.txt',2,1,'2026-09-01','2026-10-20',false],['note.md',1,0,'2026-10-31','2026-10-31',true]]);
 assert.ok(m.body.indexOf('早安')<m.body.indexOf('最近的話')&&m.body.indexOf('最近的話')<m.body.indexOf('更新的話'),'date order regardless of file order');
 assert.equal(m.body.split('最近的話').length-1,1,'the shared message appears once');
 assert.match(m.body,/2026-10-31（匯入時間；「note\.md」裡沒有日期）\n沒有日期的筆記/);
 const a=analyseContext(m.body);assert.equal(a.newest,'2026-10-31','the window counts back from the newest date across all files');
 assert.deepEqual(markSources(m.sources,m.body,a).map(x=>[x.name,x.recent]),[['b.txt','all'],['a.txt','partial'],['note.md','all']]);
 const only=mergeContext({files:[{name:'a.txt',text:A}],importedAt:at}),oa=analyseContext(only.body);
 assert.deepEqual(markSources(only.sources,only.body,oa).map(x=>x.recent),['partial'],'September is outside the two weeks before 2026-10-20');
});

test('store: add merges into the version in use, replace starts over, versions and sources are kept, restore works',async t=>{
 const s=openStore(':memory:');t.after(()=>s.db.close());const c=new MemberContexts(s),clock=()=>at;
 const p1=c.preview({characterId:'blue',files:[{name:'a.txt',text:A}]},'o',{clock});assert.equal(p1.importMode,'replace');c.save({ticketId:p1.ticketId,confirmation:'SAVE_CONTEXT'},'o');
 const p2=c.preview({characterId:'blue',files:[{name:'b.txt',text:B},{name:'note.md',text:NOTE}],mode:'add'},'o',{clock});
 assert.equal(p2.importMode,'add');assert.equal(p2.duplicatesDropped,1);assert.deepEqual(p2.sources.map(x=>[x.name,!!x.new]),[['a.txt',false],['b.txt',true],['note.md',true]]);
 assert.equal(c.save({ticketId:p2.ticketId,confirmation:'SAVE_CONTEXT'},'o').version,2);
 const v=c.view().find(m=>m.id==='blue');assert.equal(v.version,2);assert.deepEqual(v.sources.map(x=>x.name),['a.txt','b.txt','note.md']);assert.equal(v.analysis.newest,'2026-10-31');
 const p3=c.preview({characterId:'blue',files:[{name:'b.txt',text:B}],mode:'replace'},'o',{clock});c.save({ticketId:p3.ticketId,confirmation:'SAVE_CONTEXT'},'o');
 assert.deepEqual(c.view().find(m=>m.id==='blue').sources.map(x=>x.name),['b.txt']);
 const r=c.restorePreview({characterId:'blue',version:2},'o');assert.deepEqual(r.sources.map(x=>x.name),['a.txt','b.txt','note.md']);c.save({ticketId:r.ticketId,confirmation:'SAVE_CONTEXT'},'o');
 assert.equal(c.activeVersion('blue'),2);assert.equal(s.one('SELECT COUNT(*) AS n FROM member_context_versions').n,3,'nothing overwritten');
 for(const bad of [{files:[]},{files:Array.from({length:21},(_,i)=>({name:i+'.txt',text:'x'}))},{files:[{name:'x.pdf',text:'x'}]},{files:[{name:'x.txt',text:'  '}]},{files:[{name:'x.txt',text:'x'}],mode:'merge'}])
  assert.throws(()=>c.preview({characterId:'blue',...bad},'o'),/CONTEXT_(FILE|TEXT)_INVALID/);
 const legacy=c.preview({characterId:'gemini',name:'old.txt',text:A},'o');assert.equal(legacy.sources[0].name,'old.txt','single-file requests still work');
});
