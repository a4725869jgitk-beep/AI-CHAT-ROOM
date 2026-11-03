import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,unlink,stat} from 'node:fs/promises';
import {resolve,isAbsolute,basename} from 'node:path';
import {randomUUID} from 'node:crypto';
import {systemPrompt,transcriptPrompt} from './messages.mjs';
const fail=(code,status=502)=>Object.assign(Error(code),{code,statusCode:status});
export const CLI_TOTAL_MS=180000,CLI_MAX_BYTES=4*1024*1024,GROK_PROMPT_CHARS=20000,CLI_EXIT_GRACE_MS=2000;
export const CLI_NAMES=['claude','grok','codex'];
// Environment variables that would silently switch a CLI from the owner's
// subscription login to pay-per-token API billing, or to another endpoint.
// Codex reads CODEX_API_KEY / OPENAI_API_KEY for API billing; the ChatGPT login kept by the Codex CLI is used instead.
const STRIP_ENV=['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_USE_FOUNDRY','XAI_API_KEY','XAI_BASE_URL','CODEX_API_KEY','OPENAI_API_KEY','OPENAI_BASE_URL','OPENAI_ORG_ID','OPENAI_PROJECT_ID',
 // 0.1.5: the per-model 思考強度 decides; an inherited effort setting would silently override it.
 'CLAUDE_CODE_EFFORT_LEVEL'];
export const cleanEnv=(env=process.env)=>{const out={...env};for(const k of Object.keys(out))if(STRIP_ENV.includes(k.toUpperCase()))delete out[k];return out};

// The CLI's own words are never stored or shown (they may echo account
// details); they are only mapped onto a fixed, explainable code.
export function cliErrorCode(text,reported){
 const t=String(text||'');
 if(/not logged in|please run \/login|codex login|log ?in required|unauthori[sz]ed|authentication|oauth|invalid api key|credential|sign in again|token.*(expired|revoked)/i.test(t))return 'PROVIDER_CLI_NOT_LOGGED_IN';
 if(/instructions? (are |is )?not (valid|allowed|supported)|invalid instructions/i.test(t))return 'PROVIDER_CLI_INSTRUCTIONS_REJECTED';
 if(/usage limit|rate limit|limit reached|quota|too many requests|overloaded/i.test(t))return 'PROVIDER_CLI_LIMIT';
 if(/unknown option|unrecognized|unknown argument|invalid option|error: option|did you mean/i.test(t))return 'PROVIDER_CLI_FLAG_UNSUPPORTED';
 if(/model.*(not found|not available|invalid|not supported|does not exist)|invalid model/i.test(t))return 'PROVIDER_CLI_MODEL_UNAVAILABLE';
 return reported?'PROVIDER_CLI_REPORTED_ERROR':'PROVIDER_CLI_FAILED';
}
// 0.1.5: a Codex CLI signed in with an API key bills the API, not the ChatGPT plan. Asked before every send;
// anything other than a clear ChatGPT sign-in is refused (the user's login is never changed from here).
export function codexLoginKind(r){
 const s=typeof r==='string'?{text:r,code:0}:r||{},t=String(s.text||''),lines=t.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(/api key/i.test(t))return 'api_key';
 if(lines.some(l=>/^not logged in\b/i.test(l)))return 'none';
 // Only a clean run that printed exactly the ChatGPT status line counts; anything odd is "unknown" and refused.
 if(s.code===0&&!s.timedOut&&!s.error&&!s.overflow&&!s.aborted&&lines.length===1&&/^logged in using chatgpt$/i.test(lines[0]))return 'chatgpt';
 return 'unknown';
}
export const CODEX_LOGIN_CHECK_MS=20000;
// Non-secret record of which official CLI executable to run, written by
// Setup-Providers.cmd after the owner has logged in to that CLI themselves.
export class CliRegistry{
 constructor({directory}){this.file=resolve(directory,'provider-cli.json');this.directory=resolve(directory)}
 async read(){try{const st=await stat(this.file);if(st.size>16384)throw fail('PROVIDER_CLI_CONFIG_INVALID',500);const v=JSON.parse(await readFile(this.file,'utf8'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){if(e.code==='ENOENT')return {};throw fail('PROVIDER_CLI_CONFIG_INVALID',500)}}
 async set(cli,path,options={}){
  if(!CLI_NAMES.includes(cli))throw fail('PROVIDER_CLI_INVALID',400);
  if(typeof path!=='string'||!isAbsolute(path)||!/\.exe$/i.test(path)||basename(path).toLowerCase()!==cli+'.exe')throw fail('PROVIDER_CLI_PATH_INVALID',400);
  const st=await stat(path).catch(()=>null);if(!st?.isFile())throw fail('PROVIDER_CLI_PATH_INVALID',400);
  const v=await this.read();v[cli]={path,setAt:new Date().toISOString(),...(cli==='codex'&&options.compat?{compat:true}:{})};await mkdir(this.directory,{recursive:true});await writeFile(this.file,JSON.stringify(v,null,1)+'\n');return v[cli];
 }
 async path(cli){return (await this.entry(cli)).path}
 async entry(cli){const v=await this.read(),e=v[cli];if(!e?.path)throw fail('PROVIDER_CLI_NOT_SET',409);const st=await stat(e.path).catch(()=>null);if(!st?.isFile())throw fail('PROVIDER_CLI_MISSING',409);return e}
}

// Runs one official CLI (a model the owner added with kind 'cli') in print mode inside an empty sandbox folder.
export class CliConnector{
 constructor(modelId,{models,ledger,registry,sandbox,spawnImpl=spawn,totalMs=CLI_TOTAL_MS,exitGraceMs=CLI_EXIT_GRACE_MS,platform=process.platform}={}){
  this.provider=modelId;this.models=models;this.ledger=ledger;this.registry=registry;this.sandboxRoot=sandbox;this.spawn=spawnImpl;this.totalMs=totalMs;this.exitGraceMs=exitGraceMs;this.platform=platform;
 }
 get m(){const m=this.models.get(this.provider);if(!m)throw fail('MODEL_NOT_FOUND',404);if(m.kind!=='cli')throw fail('MODEL_KIND_INVALID',500);return m}
 get p(){return {cli:this.m.cli}}
 get sandbox(){return resolve(this.sandboxRoot,this.m.cli)}
 status(){const m=this.m;return {connected:!m.paused&&!m.archived,authMethod:'official_cli_login',billingMode:'subscription',simulated:false,label:m.label,experimental:m.cli==='grok'}}
 listCapabilities(){const m=this.m;return {models:[m.model],efforts:[m.effort||'default'],modelEfforts:{[m.model]:[m.effort||'default']},billingMode:'subscription',simulated:false}}
 validate(){const m=this.m;return {provider:this.provider,model:m.model,effort:m.effort||'default',billingMode:'subscription'}}
 args(config,promptFile){
  const m=this.m;
  if(this.p.cli==='claude')return claudeArgs({...config,effort:m.effort,webSearch:!!m.web_search},promptFile);
  if(this.p.cli==='codex')return codexArgs({...config,effort:m.effort,webSearch:!!m.web_search},this.sandbox,promptFile);
  // 0.1.5: Grok CLI's reasoning models think at "high" by default; for chat that can mean thousands of hidden reasoning
  // tokens and one to two minutes per reply. --effort (alias of --reasoning-effort) lets each model card choose.
  return ['--output-format','plain','--no-auto-update','--no-alt-screen','--cwd',this.sandbox,...(config.model==='default'?[]:['-m',config.model]),...(m.effort?['--effort',m.effort]:[]),'-p'];
 }
 // 0.1.5-r2: the whole result counts — exit code, timeout, start error and size — not just the text.
 loginStatus(exe,signal){
  return new Promise(res=>{let out='',overflow=false,timedOut=false,error=false,settled=false,timer=null,kill=null,child=null;
   const end=(code=null,sig=null)=>{if(!settled){settled=true;if(timer)clearTimeout(timer);if(kill)signal?.removeEventListener('abort',kill);res({text:out,code,signal:sig,timedOut,error,overflow,aborted:!!signal?.aborted})}};
   // r3: a CLI that cannot even start is a refused check, not a crash.
   try{child=this.spawn(exe,['login','status'],{cwd:this.sandbox,env:cleanEnv(),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']})}catch{error=true;return end()}
   kill=()=>{try{child.kill()}catch{}end()};timer=setTimeout(()=>{timedOut=true;kill()},CODEX_LOGIN_CHECK_MS);signal?.addEventListener('abort',kill,{once:true});
   const add=b=>{if(out.length+b.length>4000){overflow=true;return}out+=b.toString('utf8')};child.stdout?.on('data',add);child.stderr?.on('data',add);child.on('error',()=>{error=true;end()});child.on('close',(code,sig)=>end(code,sig))});
 }
 async *send(context,{character,config,signal,onUsage,authorize}){
  if(this.platform!=='win32'&&!this.allowNonWindows)throw fail('PROVIDER_WINDOWS_ONLY',409);
  const m=this.m;if(m.archived)throw fail('MODEL_ARCHIVED',409);if(m.paused)throw fail('MODEL_PAUSED',409);config={...config,model:m.model};
  const cli=m.cli,entry=await this.registry.entry(cli),exe=entry.path;
  await mkdir(this.sandbox,{recursive:true});
  if(signal?.aborted)throw fail('CANCELLED');
  if(cli==='codex'){const st=await this.loginStatus(exe,signal);if(signal?.aborted)throw fail('CANCELLED');const kind=codexLoginKind(st);if(kind!=='chatgpt')throw fail(kind==='api_key'?'PROVIDER_CLI_API_KEY_LOGIN':kind==='none'?'PROVIDER_CLI_NOT_LOGGED_IN':'PROVIDER_CLI_LOGIN_UNKNOWN',409)}
  // 0.1.5: a cancel during the checks above stops here, before anything is reserved or started.
  if(signal?.aborted)throw fail('CANCELLED');
  const reservation=this.ledger.reserve({id:this.provider,inputText:'',characterId:character.id});
  let promptFile=null,settled=false;const settle=v=>{if(!settled){settled=true;this.ledger.settle(reservation.id,v)}};
  let args,stdinText;
  if(cli==='claude'||cli==='codex'&&!entry.compat){
   // The persona goes in a temporary file: Claude reads it as the system prompt, Codex as its model instructions
   // (replacing the coding-agent prompt, so the member talks as herself rather than as a coding assistant).
   if(m.web_search)character={...character,webSearch:true};
   promptFile=resolve(this.sandbox,'system-'+randomUUID()+'.txt');await writeFile(promptFile,systemPrompt(character,context),{flag:'wx'});
   args=this.args(config,promptFile);stdinText=transcriptPrompt(context,character);
  }else if(cli==='codex'){
   // Compatibility mode (Setup-Providers): keep Codex's own instructions and put the persona in front of the prompt.
   if(m.web_search)character={...character,webSearch:true};
   args=this.args(config,null);stdinText=systemPrompt(character,context)+'\n\n'+transcriptPrompt(context,character);
  }else{
   // Grok has no system-prompt flag; persona goes in front of the prompt.
   let prompt=systemPrompt(character,context)+'\n\n'+transcriptPrompt(context,character);
   if(prompt.length>GROK_PROMPT_CHARS)prompt=prompt.slice(0,2000)+'\n…（中間較舊的對話已省略）…\n'+prompt.slice(-(GROK_PROMPT_CHARS-2100));
   args=[...this.args(config),prompt];stdinText='';
  }
  // 0.1.5: cancelled while the prompt file was being written: nothing is started.
  if(signal?.aborted){settle({actualUsd:0});if(promptFile)await unlink(promptFile).catch(()=>{});throw fail('CANCELLED')}
  // 0.1.5-r2: the sender's permission is checked once more right before the CLI starts.
  try{authorize?.()}catch(e){settle({actualUsd:0});if(promptFile)await unlink(promptFile).catch(()=>{});throw e}
  const child=this.spawn(exe,args,{cwd:this.sandbox,env:cleanEnv(),shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
  // A reply is finished as soon as the CLI reports its final event ("result" for Claude, "turn.completed" for Codex).
  // Some CLI processes linger after that; the turn does not wait for them to exit.
  const queue=[];let wake=null,streamed=false,ended=false,done=false,failure=null,bytes=0,buf='',plain='',yielded=false,finalText=null,assistantText='',resultError=false,errText='',usage=null;
  const push=v=>{queue.push(v);wake?.();wake=null};
  const finish=()=>{done=true;wake?.();wake=null};
  const stop=code=>{if(!failure)failure=fail(code);try{child.kill()}catch{};wake?.();wake=null};
  const onOuter=()=>stop('CANCELLED');signal?.addEventListener('abort',onOuter,{once:true});
  const timer=setTimeout(()=>stop('PROVIDER_TIMEOUT'),this.totalMs);
  child.on('error',()=>stop('PROVIDER_CLI_START_FAILED'));
  child.stderr.on('data',b=>{if(errText.length<4000)errText+=b.toString('utf8')});
  const onEvent=ev=>{
   if(cli==='claude'){
    if(ev.type==='stream_event'&&ev.event?.delta?.type==='text_delta'&&typeof ev.event.delta.text==='string'){push(ev.event.delta.text);streamed=true}
    // With 網路搜尋 Claude may write a line, search, then answer in a new message: keep the parts apart.
    else if(ev.type==='stream_event'&&ev.event?.type==='message_start'&&streamed)push('\n\n');
    else if(ev.type==='assistant'&&Array.isArray(ev.message?.content))assistantText+=ev.message.content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text).join('');
    else if(ev.type==='result'){finalText=typeof ev.result==='string'?ev.result:null;resultError=!!ev.is_error;if(resultError)errText+=' '+(ev.subtype||'')+' '+(finalText||'');finish()}
   }else{
    // codex exec --json: the reply arrives whole in item.completed (agent_message); turn.completed ends the turn.
    if(ev.type==='item.completed'&&ev.item?.type==='agent_message'&&typeof ev.item.text==='string')finalText=ev.item.text;
    else if(ev.type==='turn.completed'){usage=ev.usage&&typeof ev.usage==='object'?ev.usage:null;finish()}
    // "error" may be followed by a successful retry; only turn.failed (or a failing exit) ends the reply with an error.
    else if(ev.type==='error'){if(errText.length<4000)errText+=' '+String(ev.message||'')}
    else if(ev.type==='turn.failed'){resultError=true;errText+=' '+String(ev.error?.message||'');finish()}
   }
  };
  child.stdout.on('data',b=>{
   bytes+=b.length;if(bytes>CLI_MAX_BYTES)return stop('PROVIDER_BYTE_LIMIT');
   if(cli==='grok'){plain+=b.toString('utf8');return}
   buf+=b.toString('utf8');let nl;
   while((nl=buf.indexOf('\n'))>=0){const line=buf.slice(0,nl).trim();buf=buf.slice(nl+1);if(!line)continue;let ev;try{ev=JSON.parse(line)}catch{continue}if(ev&&typeof ev==='object')onEvent(ev)}
  });
  child.on('close',code=>{ended=true;if(code!==0&&!failure&&!done)failure=fail(cliErrorCode(errText,resultError));wake?.();wake=null});
  child.stdin.on('error',()=>{});child.stdin.end(stdinText);
  try{
   while(true){
    if(queue.length){let t=queue.shift();if(!yielded){t=t.replace(/^[\s:：]+/,'');if(!t)continue}yielded=true;yield t;continue}
    if(failure)throw failure;
    if(ended||done)break;
    await new Promise(r=>{wake=r});
   }
   if(failure)throw failure;
   if(cli!=='grok'&&resultError)throw fail(cliErrorCode(errText,true));
   // 0.1.5: Claude and Codex end a good reply with a final event (result / turn.completed). Without it the reply is
   // treated as incomplete, even if some text arrived: it is kept on screen but marked unfinished.
   if(cli!=='grok'&&!done){
    if(yielded||finalText||assistantText){
     settle({actualUsd:0});
     // 0.1.5-r2: text that arrived but was not shown yet (Codex sends it whole) is handed over before the error, so it is kept.
     if(!yielded){const text=(finalText||assistantText).replace(/^[\s:：]+/,'').trim();if(text){yielded=true;yield text}}
     throw fail('PROVIDER_STREAM_INCOMPLETE');
    }
    throw fail(cliErrorCode(errText,false));
   }
   if(!yielded){const text=(cli==='grok'?plain:(finalText||assistantText||'')).replace(/^[\s:：]+/,'').trim();if(!text)throw fail(cli==='codex'&&!done?cliErrorCode(errText,false):'PROVIDER_EMPTY_REPLY');yield text}
   settle({actualUsd:0});onUsage?.({provider:this.provider,model:config.model,billing:'subscription',...(usage?{inputTokens:usage.input_tokens,cachedTokens:usage.cached_input_tokens,outputTokens:usage.output_tokens}:{})});
   this.models.markFirstSend(this.provider);
  }finally{
   clearTimeout(timer);signal?.removeEventListener('abort',onOuter);
   settle({actualUsd:0});
   // The prompt file was read when the CLI started; if Windows still holds it, try again once the process closed.
   if(promptFile)await unlink(promptFile).catch(()=>{if(!ended)child.once('close',()=>void unlink(promptFile).catch(()=>{}))});
   if(!ended){const t=setTimeout(()=>{if(!ended){try{child.kill()}catch{}}},done&&!failure?this.exitGraceMs:0);t.unref?.()}
  }
 }
}
// Claude Code in print mode with no tools, one turn and nothing saved. 網路搜尋 allows only WebSearch and WebFetch
// (a few turns, so it can search and then answer); 思考強度 is passed as --effort.
export function claudeArgs(config,promptFile){
 const tools=config.webSearch?['--tools','WebSearch,WebFetch','--allowedTools','WebSearch,WebFetch','--max-turns',String(CLAUDE_SEARCH_TURNS)]:['--tools','','--max-turns','1'];
 return ['-p','--output-format','stream-json','--verbose','--include-partial-messages',...tools,'--disallowedTools','mcp__*','--strict-mcp-config','--disable-slash-commands','--no-session-persistence','--safe-mode','--permission-mode','dontAsk','--permission-prompts','none','--model',config.model,...(config.effort?['--effort',config.effort]:[]),'--system-prompt-file',promptFile];
}
export const CLAUDE_SEARCH_TURNS=6;
// Codex CLI on the owner's ChatGPT plan (the CLI renews its own login). No tools: shell, web search, images and
// sub-agents are switched off, the user's own Codex config (MCP servers, plugins) is not loaded, nothing is written
// (read-only sandbox, ephemeral session), and it runs in an empty folder.
// 0.1.5: 網路搜尋 turns on live web search only; 思考強度 sets model_reasoning_effort.
export function codexArgs(config,sandbox,promptFile){
 const c=(k,v)=>['-c',`${k}=${v}`];
 return ['exec','--json','--skip-git-repo-check','--ephemeral','--ignore-user-config','--sandbox','read-only','-C',sandbox,
  ...c('approval_policy','"never"'),...c('web_search',config.webSearch?'"live"':'"disabled"'),...(config.effort?c('model_reasoning_effort',JSON.stringify(config.effort)):[]),
  ...c('features.shell_tool','false'),...c('features.unified_exec','false'),...c('features.view_image','false'),...c('features.multi_agent','false'),...c('features.apps','false'),...c('features.plugins','false'),...c('features.hooks','false'),
  ...c('include_environment_context','false'),...c('include_permissions_instructions','false'),...c('include_apps_instructions','false'),...c('include_collaboration_mode_instructions','false'),
  ...(promptFile?c('model_instructions_file',JSON.stringify(promptFile)):[]),
  ...(config.model==='default'?[]:['-m',config.model]),'-'];
}
