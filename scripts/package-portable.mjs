// 1.0 portable package (runs on any OS; build `npm run build` first).
// Output: release/<name>-<version>/... (zip root = app folder) + release/<name>-<version>.zip
//         release/<name>-<version>-runtime/node.exe.partN (Windows Node, split under the 30 MB transfer limit)
// Never overwrites: refuses when the output folder already exists. Never copies data, keys or secrets.
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,readdirSync,statSync,lstatSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,relative} from 'node:path';
import {execFileSync} from 'node:child_process';

const root=resolve(import.meta.dirname,'..');
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d};
const name=arg('name','AIChatroom'),version=pkg.version,nodeExe=arg('node-exe',''),nodeSha=arg('node-sha256',''),partSize=Number(arg('part-bytes',25_000_000)),nodeMode=arg('node-mode','parts');
if(!['parts','embed'].includes(nodeMode))throw Error('--node-mode must be parts or embed');
const base=join(root,'release',`${name}-${version}`),out=base,runtimeOut=join(root,'release',`${name}-${version}-runtime`);
if(existsSync(base)||existsSync(runtimeOut))throw Error('release folder exists; refusing to overwrite: '+base);
if(!existsSync(join(root,'dist','index.html')))throw Error('dist missing: run npm run build first');

// what ships: the whole app (so Check.cmd and docs work) minus dependencies, build output folders and anything private
const include=['server','scripts','dist','test','docs','templates','app','public','index.html','tsconfig.json','vite.config.js','package.json','package-lock.json','README.md','AGENTS.md','CHANGELOG.md','LICENSE'];
const banned=[/client_secret/i,/\.sqlite(-wal|-shm)?$/i,/pairing-code\.txt$/i,/agent-token\.txt$/i,/agent-host\.log$/i,/(^|[\\/])\.env/i,/[\\/]data[\\/]/i,/\.dpapi$/i,/network\.json(\.before-.*)?$/i,/[\\/]node_modules[\\/]/];
mkdirSync(out,{recursive:true});
for(const item of include){const from=join(root,item);if(!existsSync(from))continue;cpSync(from,join(out,item),{recursive:true,filter:src=>{const rel=relative(root,src);return !banned.some(b=>b.test(rel))}})}
for(const f of readdirSync(root))if(f.endsWith('.cmd'))cpSync(join(root,f),join(out,f));

// production dependencies (pure JS; real copies instead of links so the folder survives zip/unzip on Windows)
execFileSync('npm',['ci','--omit=dev','--ignore-scripts','--install-links','--no-audit','--no-fund'],{cwd:out,stdio:'inherit'});
// typescript is pure JS and only needed by the offline checks (Check.cmd)
cpSync(join(root,'node_modules','typescript'),join(out,'node_modules','typescript'),{recursive:true});

// node_modules/.bin holds only command shims that npm makes as symlinks; Windows' tar cannot create them
// and the app never uses them. Packaging refuses any remaining symlink.
rmSync(join(out,'node_modules','.bin'),{recursive:true,force:true});
const links=(function walkLinks(d){return readdirSync(d).flatMap(f=>{const p=join(d,f),st=lstatSync(p);return st.isSymbolicLink()?[p]:st.isDirectory()?walkLinks(p):[]})})(out);
if(links.length)throw Error('symlinks cannot ship to Windows: '+links.slice(0,5).join(', '));
mkdirSync(join(out,'runtime'));
// Explorer's zip extraction is slow and can stop part-way on ~7,500 small files, so the
// dependencies travel as one tar.gz that Start.cmd unpacks with Windows' built-in tar and checks first.
const tgz=join(out,'runtime','node_modules.tar.gz');
execFileSync('tar',['--format=pax','-czf',tgz,'node_modules'],{cwd:out});
const modCount=execFileSync('tar',['-tzf',tgz]).toString().split('\n').filter(Boolean).length;
writeFileSync(join(out,'runtime','node_modules.sha256'),`${createHash('sha256').update(readFileSync(tgz)).digest('hex')}  node_modules.tar.gz  entries=${modCount}\n`);
rmSync(join(out,'node_modules'),{recursive:true});   // only the copy this script just installed
// Windows Node runtime: verified hash, split into parts that Start.cmd reassembles and re-verifies
let parts=0;
if(nodeExe){
 const buf=readFileSync(nodeExe),sha=createHash('sha256').update(buf).digest('hex');
 if(nodeSha&&sha!==nodeSha.toLowerCase())throw Error('node.exe hash differs from the official value');
 if(nodeMode==='embed'){writeFileSync(join(out,'runtime','node.exe'),buf);writeFileSync(join(out,'runtime','node.exe.sha256'),`${sha}  node.exe  source=Node.js v24.22.0 official win-x64/node.exe\n`)}
 else{mkdirSync(runtimeOut);
  for(let off=0;off<buf.length;off+=partSize){parts++;writeFileSync(join(runtimeOut,`node.exe.part${parts}`),buf.subarray(off,off+partSize))}
  writeFileSync(join(out,'runtime','node.exe.sha256'),`${sha}  node.exe  parts=${parts}  source=Node.js v24.22.0 official win-x64/node.exe\n`)}
}
writeFileSync(join(out,'runtime','README.txt'),'這個資料夾放 Windows 版 Node（runtime\\node.exe）和執行套件（node_modules.tar.gz，第一次執行 Start.cmd 時自動解開到 node_modules）。\r\n若這裡只有 node.exe.part1～partN，第一次執行 Start.cmd 會自動組合並以 node.exe.sha256 驗證。\r\n沒有 runtime 時，Start.cmd 會改用電腦上已安裝的 Node 24。\r\n');

// guard: nothing private slipped in
const walk=d=>readdirSync(d).flatMap(f=>{const p=join(d,f);return statSync(p).isDirectory()?walk(p):[p]});
const files=walk(out),bad=files.filter(p=>{const rel=relative(out,p);return !rel.startsWith('node_modules')&&banned.some(b=>b.test(rel))});
if(bad.length)throw Error('private file in payload: '+bad.join(', '));

// manifest with per-file SHA-256 (lets anyone verify a clean unzip)
const manifest=files.map(p=>{const h=createHash('sha256').update(readFileSync(p)).digest('hex');return `${h}  ${relative(out,p).split('\\').join('/')}`}).sort((a,b)=>a.slice(66).localeCompare(b.slice(66)));
// the same list ships inside the folder so Start.cmd can confirm a complete unzip on first run
writeFileSync(join(out,'runtime','MANIFEST-SHA256.txt'),manifest.join('\n')+'\n');
const zip=join(root,'release',`${name}-${version}.zip`);
// no inner folder: every unzip tool (Explorer, tar, 7-Zip) gives the same layout
execFileSync('zip',['-qr9X',zip,'.'],{cwd:out});
const zipSha=createHash('sha256').update(readFileSync(zip)).digest('hex');
console.log(JSON.stringify({zip,bytes:statSync(zip).size,sha256:zipSha,files:files.length,runtimeParts:parts,runtimeOut:parts?runtimeOut:null},null,1));
