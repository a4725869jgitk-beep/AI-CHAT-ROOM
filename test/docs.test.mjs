// The documentation is what other people's AI agents read: keep it complete and in sync with the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {run} from '../scripts/agent.mjs';

const root=join(import.meta.dirname,'..');
const read=p=>readFile(join(root,p),'utf8');
const docs=async()=>Object.fromEntries(await Promise.all(['README.md','AGENTS.md','docs/AGENT-INSTALL.md','docs/MODELS.md','docs/PHONE.md','docs/PAIRING.md','docs/USER-GUIDE.md','docs/TROUBLESHOOTING.md'].map(async p=>[p,await read(p)])));

test('every Agent.cmd command appears in the agent manual',async()=>{
 const help=await run(['help'],{env:{CHATROOM_DATA:'/nonexistent'}}),manual=await read('docs/AGENT-INSTALL.md');
 for(const usage of Object.keys(help.commands)){const words=usage.split(' ').filter(w=>/^[a-z][a-z-]*$/.test(w)).slice(0,2).join(' ');assert.ok(manual.includes(words),`AGENT-INSTALL.md is missing "${words}"`)}
});

test('every error code the agent CLI can return is explained in the agent manual',async()=>{
 const src=await read('scripts/agent.mjs'),manual=await read('docs/AGENT-INSTALL.md');
 const codes=new Set([...src.matchAll(/fail\('([A-Z_]+)'/g),...src.matchAll(/error:'([A-Z_]+)'/g),...src.matchAll(/'([A-Z_]+)':'([A-Z_]+)'/g)].map(m=>m[1]).filter(c=>c.length>3));
 for(const c of ['NOT_BUILT','PREPARE_FAILED'])codes.add(c);
 for(const c of codes)assert.ok(manual.includes(c),`AGENT-INSTALL.md does not explain ${c}`);
});

test('every App error code is in the troubleshooting table, and every .cmd launcher is documented',async()=>{
 const text=await read('app/error-text.ts'),ts=await read('docs/TROUBLESHOOTING.md');
 const codes=[...text.matchAll(/^ ([A-Z0-9_]+):'/gm)].map(m=>m[1]);assert.ok(codes.length>50);
 for(const c of codes)assert.ok(ts.includes('`'+c+'`'),`TROUBLESHOOTING.md is missing ${c}`);
 const d=await docs(),cmds=(await readdir(root)).filter(f=>f.endsWith('.cmd'));
 for(const f of cmds){assert.ok(d['README.md'].includes(f),`README.md does not mention ${f}`);assert.ok(Object.entries(d).some(([p,s])=>p!=='README.md'&&s.includes(f)),`no guide explains ${f}`)}
});

test('every CHATROOM_* environment variable the code reads is in the manual; nothing removed is still documented',async()=>{
 const files=['server/start.mjs','server/app-window.mjs','scripts/agent.mjs','scripts/open-app.mjs','scripts/provider-setup.mjs','scripts/phone-setup.mjs'];
 const vars=new Set();for(const f of files)for(const m of (await read(f)).matchAll(/CHATROOM_[A-Z_]+/g))if(m[0]!=='CHATROOM_LAUNCHED_BY')vars.add(m[0]);
 const manual=await read('docs/AGENT-INSTALL.md');for(const v of vars)assert.ok(manual.includes('`'+v+'`'),`AGENT-INSTALL.md env table is missing ${v}`);
 const d=await docs();
 for(const [p,s] of Object.entries(d))for(const gone of ['INSTI'+'TUTE_','Setup-OpenAI','Renew-OpenAI','Check-OpenAIModels','connections enable','provider-access','ENABLE_DEEPSEEK','DISABLE_PROVIDER','institute.sqlite','Google \u6587\u4ef6','\u7814\u7a76\u9662'])
  assert.ok(!s.includes(gone)||(gone==='institute.sqlite'&&/0\.1\.[0-2]|0\.1\.x/.test(s)),`${p} still mentions "${gone}"`);
 assert.match(d['docs/USER-GUIDE.md'],/^# /,'the in-app help page needs its title line');
 for(const link of ['docs/MODELS.md','docs/PHONE.md','docs/PAIRING.md','docs/AGENT-INSTALL.md','docs/TROUBLESHOOTING.md','docs/USER-GUIDE.md'])assert.ok(d['README.md'].includes(link),`README.md does not link ${link}`);
});

// 0.1.5: every feature is explained in the guides, the in-app help can find it, and an agent can read it with Agent.cmd docs.
test('every feature is documented and can be found by searching the help (people) and Agent.cmd docs (agents)',async()=>{
 const {splitSections,searchDocs}=await import('../app/doc-search.ts');
 const names=['USER-GUIDE','MODELS','PHONE','PAIRING','TROUBLESHOOTING'];
 const all=(await Promise.all(names.map(async n=>splitSections(n,await read('docs/'+n+'.md'))))).flat();
 const FEATURES={'房間':'USER-GUIDE','群聊單輪':'USER-GUIDE','獨立第一輪':'USER-GUIDE','單人':'USER-GUIDE','@全員':'USER-GUIDE','自動接話':'USER-GUIDE','取消本輪':'USER-GUIDE','重試此成員':'USER-GUIDE','回收':'USER-GUIDE','封存':'USER-GUIDE','搜尋已儲存的訊息':'USER-GUIDE','故障注入':'USER-GUIDE','記住你上次選的成員':'USER-GUIDE','本次覆蓋':'USER-GUIDE',
  '人格':'USER-GUIDE','套用範本':'USER-GUIDE','頭像':'USER-GUIDE','立繪':'USER-GUIDE','背景':'USER-GUIDE','加入模型':'USER-GUIDE','下拉選單':'USER-GUIDE','Fable':'MODELS','使用上限':'USER-GUIDE','金額上限':'USER-GUIDE','次數上限':'USER-GUIDE','加值':'USER-GUIDE','思考強度':'USER-GUIDE','網路搜尋':'USER-GUIDE','訂閱':'USER-GUIDE','費用未知':'USER-GUIDE','Codex':'MODELS','ChatGPT 登入':'USER-GUIDE',
  '成員脈絡':'USER-GUIDE','查：':'USER-GUIDE','匯出房間紀錄':'USER-GUIDE','長期記憶':'USER-GUIDE','記憶匯出':'USER-GUIDE','備份':'USER-GUIDE','還原':'USER-GUIDE','裝置管理':'USER-GUIDE','Setup-Phone':'PHONE','QR':'PHONE','配對碼':'PAIRING','Agent.cmd':'USER-GUIDE','系統設定':'USER-GUIDE','搜尋說明':'USER-GUIDE','本室調用紀錄':'USER-GUIDE','Setup-Providers':'MODELS','Ollama':'MODELS','OpenRouter':'MODELS'};
 for(const [kw,doc] of Object.entries(FEATURES)){const hits=searchDocs(all,kw,{limit:50});assert.ok(hits.length,`no help section mentions "${kw}"`);assert.ok(hits.some(h=>h.doc===doc),`"${kw}" is not explained in ${doc}.md`)}
 // Every error code an App user can see is findable, and the agent command returns its row.
 const codes=[...(await read('app/error-text.ts')).matchAll(/^ ([A-Z0-9_]+):'/gm)].map(m=>m[1]);
 for(const c of codes)assert.ok(searchDocs(all,c).some(h=>h.doc==='TROUBLESHOOTING'),`help search does not find ${c}`);
 const listed=await run(['docs'],{env:{CHATROOM_DATA:'/nonexistent'}});assert.equal(listed.ok,true);assert.deepEqual(listed.docs.map(d=>d.doc).sort(),['AGENT-INSTALL',...names].sort());
 const found=await run(['docs','--search','PROVIDER_CLI_NOT_SET'],{env:{CHATROOM_DATA:'/nonexistent'}});assert.equal(found.results[0].doc,'TROUBLESHOOTING');assert.match(found.results[0].text,/PROVIDER_CLI_NOT_SET/);assert.ok(found.results[0].text.length<3200,'long tables are cut to the matching rows');
 const fable=await run(['docs','--doc','MODELS','--search','Fable'],{env:{CHATROOM_DATA:'/nonexistent'}});assert.ok(fable.results.every(r=>r.doc==='MODELS')&&fable.results.length);
 await assert.rejects(run(['docs','--doc','NOPE'],{env:{CHATROOM_DATA:'/nonexistent'}}),/DOC_NOT_FOUND/);
});

// 0.1.5-final3: collect every code-like string from the source instead of a fixed list, so a new error code or
// confirmation word cannot ship without an explanation that the help search and Agent.cmd docs can find.
test('every error code and confirmation word in the source can be found in the docs',async()=>{
 const {splitSections,searchDocs}=await import('../app/doc-search.ts');
 const names=['USER-GUIDE','MODELS','PHONE','PAIRING','TROUBLESHOOTING','AGENT-INSTALL'];
 const all=(await Promise.all(names.map(async n=>splitSections(n,await read('docs/'+n+'.md'))))).flat();
 const walk=async d=>(await Promise.all((await readdir(join(root,d),{withFileTypes:true})).map(e=>e.isDirectory()?walk(d+'/'+e.name):/\.(mjs|ts|tsx)$/.test(e.name)?[d+'/'+e.name]:[]))).flat();
 const files=[...await walk('server'),...await walk('scripts'),...await walk('app')];
 // Not user-facing: environment variable names that the CLIs read or that we strip, and build-time PWA checks.
 const notCodes=/^(PWA_|ANTHROPIC_|OPENAI_|XAI_|CLAUDE_CODE_|CODEX_API_KEY$|CHATROOM_)/;
 const codes=new Set();for(const f of files)for(const m of (await read(f)).matchAll(/['"`]([A-Z][A-Z0-9]*_[A-Z0-9_]+)['"`]/g))if(!notCodes.test(m[1]))codes.add(m[1]);
 assert.ok(codes.size>150,`only ${codes.size} codes collected`);
 const missing=[...codes].filter(c=>!searchDocs(all,c,{limit:1}).length);
 assert.deepEqual(missing,[],`these codes are not explained in any guide: ${missing.join(' ')}`);
 for(const word of ['DELETE_SELECTED_BACKUPS','PURGE_RECYCLED_ROOMS','RESTORE_SYSTEM_BACKUP','REVOKE_SELECTED_DEVICES'])assert.ok(searchDocs(all,word).some(h=>h.doc==='USER-GUIDE'),`USER-GUIDE does not explain ${word}`);
 const {explainError}=await import('../app/error-text.ts');
 assert.match(explainError('SOME_NEW_CODE'),/說明.*SOME_NEW_CODE.*Agent\.cmd docs --search SOME_NEW_CODE/s,'unknown codes point people to the help search');
 assert.equal(explainError('plain text'),'plain text');
});

test('the docs and the App agree that subscriptions can still cost extra credits',async()=>{
 for(const p of ['app/main.tsx','app/ContextPanel.tsx','docs/MODELS.md','docs/USER-GUIDE.md','README.md'])assert.ok(!/不另(外)?計費/.test(await read(p)),`${p} still says subscriptions never cost extra`);
 assert.match(await read('docs/USER-GUIDE.md'),/跨.*房|所有房間/,'message search covers all rooms');
});

test('group speaking order and the service-region disclaimer are documented and searchable',async()=>{
 const {splitSections,searchDocs}=await import('../app/doc-search.ts');
 const all=(await Promise.all(['USER-GUIDE','MODELS'].map(async n=>splitSections(n,await read('docs/'+n+'.md'))))).flat();
 assert.ok(searchDocs(all,'發言順序').some(h=>h.doc==='USER-GUIDE'),'USER-GUIDE explains the speaking order');
 for(const kw of ['服務地區','封禁','一概不負責'])assert.ok(searchDocs(all,kw).some(h=>h.doc==='MODELS'),`MODELS.md disclaimer misses "${kw}"`);
 const readme=await read('README.md');assert.match(readme,/服務地區與免責聲明/);assert.match(readme,/封禁/);assert.match(readme,/简体中文/);
 assert.match(await read('app/ModelPanel.tsx'),/支援地區/);
});
