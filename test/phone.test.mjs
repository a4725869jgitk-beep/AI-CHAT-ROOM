// AI聊天室 0.1.3: phones get a private HTTPS address (Tailscale) and pair by scanning a QR code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseStatus,serveProblem,inspect,apply,findTailscale} from '../scripts/phone-setup.mjs';
import {addOrigin,loadNetworkConfig} from '../server/network-config.mjs';
import {createApp} from '../server/app.mjs';

const STATUS=JSON.stringify({BackendState:'Running',Self:{DNSName:'My-PC.tail1234.ts.net.'}});
const fakeRun=(calls,{serveOk=true,serveOut=''}={})=>async(file,args)=>{calls.push([file,...args]);if(args[0]==='status')return {ok:true,out:STATUS,err:''};if(args[0]==='serve')return {ok:serveOk,out:serveOut,err:''};return {ok:false,out:'',err:''}};
const env={ProgramFiles:'C:\\Program Files',SystemRoot:'C:\\Windows'};

test('Tailscale status: connected PC and its MagicDNS name; HTTPS-not-enabled link is surfaced',()=>{
 assert.deepEqual(parseStatus(STATUS),{running:true,dnsName:'my-pc.tail1234.ts.net',state:'Running'});
 assert.equal(parseStatus(JSON.stringify({BackendState:'NeedsLogin',Self:{}})).running,false);
 assert.throws(()=>parseStatus('not json'),/TAILSCALE_STATUS_UNREADABLE/);
 assert.equal(serveProblem('Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=abc\n'),'https://login.tailscale.com/f/serve?node=abc');
});

test('phone setup: tells the user what to install; refuses without confirmation; with it, serves and adds the address (old allowlist kept)',async t=>{
 const data=await mkdtemp(join(tmpdir(),'chatroom-phone-'));
 assert.equal((await inspect({env,run:async()=>({ok:false,out:'',err:''}),exists:()=>false})).step,'install');
 const exists=p=>p==='C:\\Program Files\\Tailscale\\tailscale.exe';
 assert.equal(await findTailscale({env,run:async()=>({ok:false}),exists}),'C:\\Program Files\\Tailscale\\tailscale.exe');
 const info=await inspect({env,run:fakeRun([]),exists});assert.equal(info.phoneUrl,'https://my-pc.tail1234.ts.net');
 const calls=[];await assert.rejects(apply({data,confirm:false,env,run:fakeRun(calls),exists}),/CONFIRMATION_REQUIRED/);assert.ok(!calls.some(c=>c[1]==='serve'),'nothing changed without a yes');
 await writeFile(join(data,'network.json'),JSON.stringify({version:1,origins:['http://127.0.0.1:4327','http://localhost:4327']})+'\n');
 const out=await apply({data,confirm:true,env,run:fakeRun(calls),exists,clock:()=>new Date('2026-11-01T00:00:00Z')});
 assert.equal(out.done,true);assert.equal(out.restartNeeded,true);assert.deepEqual(calls.find(c=>c[1]==='serve').slice(1),['serve','--bg','4327']);
 assert.deepEqual(loadNetworkConfig({data}).origins,['http://127.0.0.1:4327','http://localhost:4327','https://my-pc.tail1234.ts.net']);
 const backups=(await readdir(data)).filter(f=>f.startsWith('network.json.before-'));assert.equal(backups.length,1);
 assert.deepEqual(JSON.parse(await readFile(join(data,backups[0]),'utf8')).origins,['http://127.0.0.1:4327','http://localhost:4327'],'previous allowlist kept');
 assert.equal((await apply({data,confirm:true,env,run:fakeRun([]),exists})).allowlistChanged,false,'running it again changes nothing');
 const failed=await apply({data,confirm:true,env,run:fakeRun([],{serveOk:false,serveOut:'visit https://login.tailscale.com/f/serve?node=x'}),exists});assert.equal(failed.enableLink,'https://login.tailscale.com/f/serve?node=x');
 assert.throws(()=>addOrigin({data,origin:'http://evil.example'}),/HTTPS/);
});

test('app: owner sees the phone address; a companion code from a QR pairs the phone over HTTPS',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chatroom-phone-app-'));
 const f=await createApp({dbFile:join(dir,'chatroom.sqlite'),pairCode:'owner-code',origins:['http://localhost','https://my-pc.tail1234.ts.net'],delayMs:1});t.after(()=>f.app.close());
 const owner=await f.app.inject({method:'POST',url:'/api/pair',payload:{code:'owner-code',label:'Owner'}}),headers={cookie:owner.headers['set-cookie'].split(';')[0],origin:'http://localhost','x-chatroom-action':'1'};
 assert.deepEqual((await f.app.inject({url:'/api/devices/phone-info',headers})).json(),{phoneUrls:['https://my-pc.tail1234.ts.net']});
 const code=(await f.app.inject({method:'POST',url:'/api/devices/code',headers,payload:{}})).json().code;assert.match(code,/^[a-f0-9]{24}$/);
 const phone=await f.app.inject({method:'POST',url:'/api/pair',headers:{origin:'https://my-pc.tail1234.ts.net',host:'my-pc.tail1234.ts.net'},payload:{code,label:'iPhone（掃 QR 配對）'}});
 assert.equal(phone.statusCode,200,phone.body);assert.equal(phone.json().role,'companion');
 assert.equal((await f.app.inject({url:'/api/devices/phone-info',headers:{cookie:phone.headers['set-cookie'].split(';')[0],origin:'https://my-pc.tail1234.ts.net',host:'my-pc.tail1234.ts.net'}})).statusCode,403,'only the owner sees it');
 const main=await readFile(new URL('../app/main.tsx',import.meta.url),'utf8');assert.match(main,/#pair=\(\[a-f0-9\]\{48\}\|\[a-f0-9\]\{24\}\)/,'the page accepts phone codes from the QR link');
});
