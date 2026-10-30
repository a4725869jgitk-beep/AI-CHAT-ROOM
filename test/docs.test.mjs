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
