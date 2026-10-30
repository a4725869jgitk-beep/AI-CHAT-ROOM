import {readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const sha=value=>createHash('sha256').update(value).digest('hex');
export async function buildPwa(directory,version,template){
 const root=resolve(directory),manifest=JSON.parse(await readFile(join(root,'.vite/manifest.json'),'utf8')),entry=manifest['index.html'];
 if(!entry?.isEntry)throw Error('PWA_ENTRY_MISSING');
 const paths=new Set(['index.html','icon.svg','icon-180.png','manifest.webmanifest']),visited=new Set();
 function visit(key){if(visited.has(key))return;visited.add(key);const chunk=manifest[key];if(!chunk)throw Error('PWA_IMPORT_MISSING');for(const name of [chunk.file,...(chunk.css||[]),...(chunk.assets||[])]){if(typeof name!=='string'||!name.startsWith('assets/'))throw Error('PWA_ASSET_INVALID');paths.add(name)}for(const key of [...(chunk.imports||[]),...(chunk.dynamicImports||[])])visit(key)}
 visit('index.html');
 const web=JSON.parse(await readFile(join(root,'manifest.webmanifest'),'utf8'));for(const icon of web.icons||[]){if(!/^\/icon-[0-9]+(?:-maskable)?\.png$/.test(icon.src))throw Error('PWA_ICON_INVALID');paths.add(icon.src.slice(1))}
 const html=await readFile(join(root,'index.html'),'utf8'),refs=[...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(x=>x[1].slice(1));
 if(!refs.includes(entry.file)||refs.some(path=>!paths.has(path)))throw Error('PWA_HTML_MANIFEST_MISMATCH');
 const files={};for(const path of [...paths].sort()){
  if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.split('/').some(x=>x==='..'||x==='.'))throw Error('PWA_PATH_INVALID');
  const file=join(root,path);if(!(await lstat(file)).isFile())throw Error('PWA_FILE_INVALID');files[path==='index.html'?'/':'/'+path]=sha(await readFile(file));
 }
 if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-r[0-9]+|-rc\.[0-9]+)?$/.test(version))throw Error('PWA_VERSION_INVALID');
 const config={version,build:sha(JSON.stringify({version,files})).slice(0,16),entry:'/'+entry.file,styles:refs.filter(path=>path.endsWith('.css')).map(path=>'/'+path).sort(),files};
 if(!template.includes('/* PWA_CONFIG */null'))throw Error('PWA_TEMPLATE_INVALID');
 await writeFile(join(root,'sw.js'),template.replace('/* PWA_CONFIG */null',JSON.stringify(config)));
 await writeFile(join(root,'pwa-build.json'),JSON.stringify(config,null,2)+'\n');
 return config;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const base=fileURLToPath(new URL('../',import.meta.url)),pkg=JSON.parse(await readFile(join(base,'package.json'),'utf8'));
 const config=await buildPwa(process.argv[2]||join(base,'dist'),pkg.version,await readFile(join(base,'public/sw.js'),'utf8'));
 console.log('PASS version-pinned offline shell '+config.version+' / '+config.build+' / '+Object.keys(config.files).length+' verified static resources.');
}
