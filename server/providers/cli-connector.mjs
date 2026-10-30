import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,unlink,stat} from 'node:fs/promises';
import {resolve,isAbsolute,basename} from 'node:path';
import {randomUUID} from 'node:crypto';
import {systemPrompt,transcriptPrompt} from './messages.mjs';
const fail=(code,status=502)=>Object.assign(Error(code),{code,statusCode:status});
export const CLI_TOTAL_MS=180000,CLI_MAX_BYTES=4*1024*1024,GROK_PROMPT_CHARS=20000;
// Environment variables that would silently switch a CLI from the owner's
// subscription login to pay-per-token API billing, or to another endpoint.
const STRIP_ENV=['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_USE_FOUNDRY','XAI_API_KEY','XAI_BASE_URL'];
export const cleanEnv=(env=process.env)=>{const out={...env};for(const k of Object.keys(out))if(STRIP_ENV.includes(k.toUpperCase()))delete out[k];return out};

// The CLI's own words are never stored or shown (they may echo account
// details); they are only mapped onto a fixed, explainable code.
export function cliErrorCode(text,reported){
 const t=String(text||'');
 if(/not logged in|please run \/login|log ?in required|unauthori[sz]ed|authentication|oauth|invalid api key|credential/i.test(t))return 'PROVIDER_CLI_NOT_LOGGED_IN';
 if(/usage limit|rate limit|limit reached|quota|too many requests|overloaded/i.test(t))return 'PROVIDER_CLI_LIMIT';
 if(/unknown option|unrecognized|unknown argument|invalid option|error: option|did you mean/i.test(t))return 'PROVIDER_CLI_FLAG_UNSUPPORTED';
 if(/model.*(not found|not available|invalid)|invalid model/i.test(t))return 'PROVIDER_CLI_MODEL_UNAVAILABLE';
 return reported?'PROVIDER_CLI_REPORTED_ERROR':'PROVIDER_CLI_FAILED';
}
// Non-secret record of which official CLI executable to run, written by
// Setup-Providers.cmd after the owner has logged in to that CLI themselves.
export class CliRegistry{
 constructor({directory}){this.file=resolve(directory,'provider-cli.json');this.directory=resolve(directory)}
 async read(){try{const st=await stat(this.file);if(st.size>16384)throw fail('PROVIDER_CLI_CONFIG_INVALID',500);const v=JSON.parse(await readFile(this.file,'utf8'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){if(e.code==='ENOENT')return {};throw fail('PROVIDER_CLI_CONFIG_INVALID',500)}}
 async set(cli,path){
  if(!['claude','grok'].includes(cli))throw fail('PROVIDER_CLI_INVALID',400);
  if(typeof path!=='string'||!isAbsolute(path)||!/\.exe$/i.test(path)||basename(path).toLowerCase()!==cli+'.exe')throw fail('PROVIDER_CLI_PATH_INVALID',400);
  const st=await stat(path).catch(()=>null);if(!st?.isFile())throw fail('PROVIDER_CLI_PATH_INVALID',400);
  const v=await this.read();v[cli]={path,setAt:new Date().toISOString()};await mkdir(this.directory,{recursive:true});await writeFile(this.file,JSON.stringify(v,null,1)+'\n');return v[cli];
 }
 async path(cli){const v=await this.read(),p=v[cli]?.path;if(!p)throw fail('PROVIDER_CLI_NOT_SET',409);const st=await stat(p).catch(()=>null);if(!st?.isFile())throw fail('PROVIDER_CLI_MISSING',409);return p}
}

// Runs one official CLI (a model the owner added with kind 'cli') in print mode inside an empty sandbox folder.
export class CliConnector{
 constructor(modelId,{models,ledger,registry,sandbox,spawnImpl=spawn,totalMs=CLI_TOTAL_MS,platform=process.platform}={}){
  this.provider=modelId;this.models=models;this.ledger=ledger;this.registry=registry;this.sandboxRoot=sandbox;this.spawn=spawnImpl;this.totalMs=totalMs;this.platform=platform;
 }
 get m(){const m=this.models.get(this.provider);if(!m)throw fail('MODEL_NOT_FOUND',404);if(m.kind!=='cli')throw fail('MODEL_KIND_INVALID',500);return m}
 get p(){return {cli:this.m.cli}}
 get sandbox(){return resolve(this.sandboxRoot,this.m.cli)}
 status(){const m=this.m;return {connected:!m.paused&&!m.archived,authMethod:'official_cli_login',billingMode:'subscription',simulated:false,label:m.label,experimental:m.cli==='grok'}}
 listCapabilities(){const m=this.m;return {models:[m.model],efforts:['normal'],modelEfforts:{[m.model]:['normal']},billingMode:'subscription',simulated:false}}
 validate(){const m=this.m;return {provider:this.provider,model:m.model,effort:'normal',billingMode:'subscription'}}
 args(config,promptFile){
  if(this.p.cli==='claude')return ['-p','--output-format','stream-json','--verbose','--include-partial-messages','--tools','','--disallowedTools','mcp__*','--strict-mcp-config','--disable-slash-commands','--no-session-persistence','--safe-mode','--max-turns','1','--permission-mode','dontAsk','--permission-prompts','none','--model',config.model,'--system-prompt-file',promptFile];
  return ['--output-format','plain','--no-auto-update','--no-alt-screen','--cwd',this.sandbox,...(config.model==='default'?[]:['-m',config.model]),'-p'];
 }
 async *send(context,{character,config,signal,onUsage}){
  if(this.platform!=='win32'&&!this.allowNonWindows)throw fail('PROVIDER_WINDOWS_ONLY',409);
  const m=this.m;if(m.archived)throw fail('MODEL_ARCHIVED',409);if(m.paused)throw fail('MODEL_PAUSED',409);config={...config,model:m.model};
  const exe=await this.registry.path(m.cli);
  await mkdir(this.sandbox,{recursive:true});
  const reservation=this.ledger.reserve({id:this.provider,inputText:'',characterId:character.id});
  let promptFile=null,settled=false;const settle=v=>{if(!settled){settled=true;this.ledger.settle(reservation.id,v)}};
  let args,stdinText;
  if(this.p.cli==='claude'){
   promptFile=resolve(this.sandbox,'system-'+randomUUID()+'.txt');await writeFile(promptFile,systemPrompt(character,context),{flag:'wx'});
   args=this.args(config,promptFile);stdinText=transcriptPrompt(context,character);
  }else{
   // Grok has no system-prompt flag; persona goes in front of the prompt.
   let prompt=systemPrompt(character,context)+'\n\n'+transcriptPrompt(context,character);
   if(prompt.length>GROK_PROMPT_CHARS)prompt=prompt.slice(0,2000)+'\n…（中間較舊的對話已省略）…\n'+prompt.slice(-(GROK_PROMPT_CHARS-2100));
   args=[...this.args(config),prompt];stdinText='';
  }
  const child=this.spawn(exe,args,{cwd:this.sandbox,env:cleanEnv(),shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const queue=[];let wake=null,ended=false,failure=null,bytes=0,buf='',plain='',yielded=false,finalText=null,resultError=false,errText='';
  const push=v=>{queue.push(v);wake?.();wake=null};
  const stop=code=>{if(!failure)failure=fail(code);try{child.kill()}catch{};wake?.();wake=null};
  const onOuter=()=>stop('CANCELLED');signal?.addEventListener('abort',onOuter,{once:true});
  const timer=setTimeout(()=>stop('PROVIDER_TIMEOUT'),this.totalMs);
  child.on('error',()=>stop('PROVIDER_CLI_START_FAILED'));
  child.stderr.on('data',b=>{if(errText.length<4000)errText+=b.toString('utf8')});
  child.stdout.on('data',b=>{
   bytes+=b.length;if(bytes>CLI_MAX_BYTES)return stop('PROVIDER_BYTE_LIMIT');
   if(this.p.cli==='grok'){plain+=b.toString('utf8');return}
   buf+=b.toString('utf8');let nl;
   while((nl=buf.indexOf('\n'))>=0){const line=buf.slice(0,nl).trim();buf=buf.slice(nl+1);if(!line)continue;let ev;try{ev=JSON.parse(line)}catch{continue}
    if(ev.type==='stream_event'&&ev.event?.delta?.type==='text_delta'&&typeof ev.event.delta.text==='string')push(ev.event.delta.text);
    else if(ev.type==='result'){finalText=typeof ev.result==='string'?ev.result:null;resultError=!!ev.is_error;if(resultError)errText+=' '+(ev.subtype||'')+' '+(finalText||'')}
   }
  });
  child.on('close',code=>{ended=true;if(code!==0&&!failure)failure=fail(cliErrorCode(errText,resultError));wake?.();wake=null});
  child.stdin.on('error',()=>{});child.stdin.end(stdinText);
  try{
   while(true){
    if(queue.length){let t=queue.shift();if(!yielded){t=t.replace(/^[\s:：]+/,'');if(!t)continue}yielded=true;yield t;continue}
    if(failure)throw failure;
    if(ended)break;
    await new Promise(r=>{wake=r});
   }
   if(failure)throw failure;
   if(this.p.cli==='claude'&&resultError)throw fail(cliErrorCode(errText,true));
   if(!yielded){const text=(this.p.cli==='grok'?plain:(finalText||'')).replace(/^[\s:：]+/,'').trim();if(!text)throw fail('PROVIDER_EMPTY_REPLY');yield text}
   settle({actualUsd:0});onUsage?.({provider:this.provider,model:config.model,billing:'subscription'});
   this.models.markFirstSend(this.provider);
  }finally{
   clearTimeout(timer);signal?.removeEventListener('abort',onOuter);
   if(!ended){try{child.kill()}catch{}}
   settle({actualUsd:0});
   if(promptFile)await unlink(promptFile).catch(()=>{});
  }
 }
}
