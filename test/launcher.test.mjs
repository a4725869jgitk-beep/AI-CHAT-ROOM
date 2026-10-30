// portable launcher, app window, runtime reassembly, packaging guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {appWindowCommand,browserCandidates,maybeOpenAppWindow} from '../server/app-window.mjs';

const root=join(import.meta.dirname,'..');
const env={ProgramFiles:'C:\\PF','ProgramFiles(x86)':'C:\\PF86',LOCALAPPDATA:'C:\\U\\Local'};

test('app window prefers Chrome, falls back to Edge, honours CHATROOM_APP_BROWSER',()=>{
 const all=browserCandidates(env);assert.match(all[0],/chrome\.exe$/);assert.ok(all.some(p=>/msedge\.exe$/.test(p)));
 assert.match(browserCandidates({...env,CHATROOM_APP_BROWSER:'edge'})[0],/msedge\.exe$/);
 const onlyEdge=appWindowCommand('http://127.0.0.1:4327/',{env,exists:p=>/msedge/.test(p)});
 assert.deepEqual(onlyEdge.args,['--app=http://127.0.0.1:4327/']);assert.match(onlyEdge.file,/msedge\.exe$/);
 assert.equal(appWindowCommand('http://127.0.0.1:4327/',{env,exists:()=>false}),null);
});

test('app window only opens loopback URLs',()=>{
 assert.throws(()=>appWindowCommand('https://example.com/',{env,exists:()=>true}),/APP_WINDOW_URL_INVALID/);
 assert.throws(()=>appWindowCommand('http://192.168.1.2:4327/',{env,exists:()=>true}),/APP_WINDOW_URL_INVALID/);
});

test('app window is opt-in, Windows only, and never throws',()=>{
 const calls=[],run=(f,a)=>{calls.push([f,a]);return {on(){},unref(){}}},log=()=>{};
 assert.equal(maybeOpenAppWindow('http://127.0.0.1:4327/',{env:{...env,CHATROOM_OPEN_APP:'1'},platform:'linux',run,log}),'skipped');
 assert.equal(maybeOpenAppWindow('http://127.0.0.1:4327/',{env,platform:'win32',run,log,exists:()=>true}),'skipped');
 assert.equal(maybeOpenAppWindow('http://127.0.0.1:4327/',{env:{...env,CHATROOM_OPEN_APP:'1'},platform:'win32',run,log,exists:()=>true}),'opened');
 assert.equal(calls.length,1);
 assert.equal(maybeOpenAppWindow('http://127.0.0.1:4327/',{env:{...env,CHATROOM_OPEN_APP:'1'},platform:'win32',run:()=>{throw Error('x')},log,exists:()=>true}),'failed');
 assert.equal(maybeOpenAppWindow('http://127.0.0.1:4327/',{env:{...env,CHATROOM_OPEN_APP:'1'},platform:'win32',run,log,exists:()=>false}),'no-browser');
});

test('Start.cmd opens the app window by default, keeps the shared data folder, and reassembles the runtime first',async()=>{
 const s=await readFile(join(root,'Start.cmd'),'utf8');
 assert.match(s,/CHATROOM_DATA=%LOCALAPPDATA%\\AIChatroom\\data/);
 assert.match(s,/if not defined CHATROOM_OPEN_APP set "CHATROOM_OPEN_APP=1"/);
 assert.ok(s.indexOf('assemble-runtime.ps1')<s.indexOf('server\\start.mjs'));
 assert.match(s,/runtime\\node\.exe/);
});

test('runtime assembly verifies SHA-256, never overwrites node.exe, keeps the parts',async()=>{
 const p=await readFile(join(root,'scripts','assemble-runtime.ps1'),'utf8');
 assert.equal(p.charCodeAt(0),0xfeff,'UTF-8 BOM so Windows PowerShell reads the Chinese messages');
 assert.match(p,/if \(Test-Path -LiteralPath \$target\) \{ exit 0 \}/);
 assert.match(p,/Get-FileHash -LiteralPath \$tmp -Algorithm SHA256/);
 assert.match(p,/FileMode\]::CreateNew/);
 assert.doesNotMatch(p,/Remove-Item[^\n]*part/);
});

test('desktop shortcut never overwrites an existing one',async()=>{
 const p=await readFile(join(root,'scripts','create-shortcut.ps1'),'utf8');
 assert.equal(p.charCodeAt(0),0xfeff);
 assert.match(p,/if \(Test-Path -LiteralPath \$lnk\) \{[^}]*exit 0 \}/);
});

test('portable packager refuses to overwrite and screens out private files',async()=>{
 const p=await readFile(join(root,'scripts','package-portable.mjs'),'utf8');
 assert.match(p,/refusing to overwrite/);
 for(const s of ['client_secret','sqlite','pairing-code','\\.env','dpapi','network\\.json'])assert.ok(p.includes(s),s);
 assert.match(p,/--omit=dev/);assert.match(p,/--install-links/);
});

test('version and visible labels say 1.0 release candidate, not Mock-only',async()=>{
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 assert.match(pkg.version,/^\d+\.\d+\.\d+/);
 const main=await readFile(join(root,'app','main.tsx'),'utf8');
 assert.doesNotMatch(main,/僅 Mock 模式|所有回覆均為 Mock|記憶橋驗證/);
 const start=await readFile(join(root,'server','start.mjs'),'utf8');
 assert.match(start,/AI聊天室： http/);assert.match(start,/maybeOpenAppWindow/);
});

test('rc.3: first start verifies the unzip, then unpacks dependencies from one checked archive; never deletes',async()=>{
 const s=await readFile(join(root,'Start.cmd'),'utf8');
 const a=s.indexOf('assemble-runtime.ps1'),v=s.indexOf('verify-files.ps1'),u=s.indexOf('unpack-modules.ps1'),st=s.indexOf('server\\start.mjs');
 assert.ok(a>0&&a<v&&v<u&&u<st,'order: runtime, verify, unpack, start');
 const verify=await readFile(join(root,'scripts','verify-files.ps1'),'utf8'),unpack=await readFile(join(root,'scripts','unpack-modules.ps1'),'utf8');
 for(const p of [verify,unpack])assert.equal(p.charCodeAt(0),0xfeff);
 assert.match(verify,/Get-FileHash/);assert.doesNotMatch(verify,/Remove-Item/);
 assert.match(unpack,/Get-FileHash -LiteralPath \$tgz/);assert.match(unpack,/tar\.exe -xzf/);
 assert.match(unpack,/Rename-Item -LiteralPath \$target -NewName \('node_modules\.partial-'/,'a partial node_modules is renamed aside');
 assert.doesNotMatch(unpack,/Remove-Item -LiteralPath \$target/);
 const pkg=await readFile(join(root,'scripts','package-portable.mjs'),'utf8');assert.match(pkg,/node_modules\.tar\.gz/);assert.match(pkg,/runtime','MANIFEST-SHA256\.txt'/);
});

test('rc.4: no symlinks ship (Windows tar cannot create them) and the zip has no inner folder',async()=>{
 const pkg=await readFile(join(root,'scripts','package-portable.mjs'),'utf8');
 assert.match(pkg,/rmSync\(join\(out,'node_modules','\.bin'\)/);assert.match(pkg,/isSymbolicLink\(\)/);assert.match(pkg,/symlinks cannot ship to Windows/);
 assert.match(pkg,/execFileSync\('zip',\['-qr9X',zip,'\.'\],\{cwd:out\}\)/);
});

test('0.1.1: the startup SQLite probe passes and every failing step in Start.cmd pauses so the message stays visible',async()=>{
 const {execFileSync}=await import('node:child_process');
 const out=execFileSync(process.execPath,[join(root,'scripts','sqlite-spike.mjs')]).toString();assert.match(out,/^PASS Node /);
 const s=await readFile(join(root,'Start.cmd'),'utf8');
 assert.doesNotMatch(s,/if errorlevel 1 exit \/b 1/,'no silent exit: the window would close before the error can be read');
 assert.equal((s.match(/if errorlevel 1 \(\r?\n\s*pause/g)||[]).length,5,'runtime, verify, unpack and both SQLite probes pause on failure');
});

test('0.1.2: the host App window pairs itself with a one-time code carried in the URL fragment',async()=>{
 const code='a'.repeat(48);
 assert.deepEqual(appWindowCommand(`http://127.0.0.1:4327/#pair=${code}`,{env,exists:p=>/chrome/.test(p)}).args,[`--app=http://127.0.0.1:4327/#pair=${code}`]);
 for(const bad of [`http://127.0.0.1:4327/#pair=${'a'.repeat(47)}`,`http://127.0.0.1:4327/#pair=${'G'.repeat(48)}`,`http://127.0.0.1:4327/?pair=${code}`,`http://192.168.1.5:4327/#pair=${code}`])
  assert.throws(()=>appWindowCommand(bad,{env,exists:()=>true}),/APP_WINDOW_URL_INVALID/,bad);
 const start=await readFile(join(root,'server','start.mjs'),'utf8');assert.match(start,/maybeOpenAppWindow\(`http:\/\/\$\{host\}:\$\{port\}\/#pair=\$\{pairCode\}`\)/);
 const main=await readFile(join(root,'app','main.tsx'),'utf8');
 assert.match(main,/history\.replaceState\(null,'',window\.location\.pathname\+window\.location\.search\)/,'the code is removed from the address bar');
 assert.ok(main.indexOf('const launchPairCode')<main.indexOf('function App(){'),'read once, before the app renders');
 assert.match(main,/api\('\/pair',\{code:launchPairCode/);
 const open=await readFile(join(root,'scripts','open-app.mjs'),'utf8');
 assert.ok(open.indexOf("'/api/devices/owner-code'")>open.indexOf("pairing-code.txt"),'Open-App prefers a fresh owner code from the local agent, falling back to the start code');
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));assert.ok(/^0\.1\.[2-9]$/.test(pkg.version));
 const devices=await readFile(join(root,'app','DevicePanel.tsx'),'utf8');assert.match(devices,/重新允許本機 AI 代理/);assert.match(devices,/\/devices\/local-agent\/allow/);
});
