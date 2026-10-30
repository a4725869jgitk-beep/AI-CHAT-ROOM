import {chatMessages} from './messages.mjs';
const fail=(code,status=502)=>Object.assign(Error(code),{code,statusCode:status});
export const HTTP_TOTAL_MS=180000,HTTP_IDLE_MS=60000,HTTP_MAX_BYTES=4*1024*1024;

const statusCode=s=>s===401||s===403?'PROVIDER_AUTH_FAILED':s===402?'PROVIDER_PAYMENT_REQUIRED':s===429?'PROVIDER_RATE_LIMITED':s===400||s===404||s===422?'PROVIDER_INVALID_REQUEST':s>=500?'PROVIDER_SERVER_ERROR':'PROVIDER_HTTP_ERROR';

// Streaming client for any OpenAI-compatible /chat/completions endpoint the owner added as a model
// (DeepSeek, Gemini's OpenAI layer, OpenRouter, a local Ollama / LM Studio …).
// The model row is read fresh on every request, so edits apply at once.
// No retries, no fallback model, no switch to another model.
export class OpenAICompatibleConnector{
 constructor(modelId,{models,keys,ledger,fetchImpl=globalThis.fetch,clock=()=>new Date(),totalMs=HTTP_TOTAL_MS,idleMs=HTTP_IDLE_MS}={}){
  this.provider=modelId;this.models=models;this.keys=keys;this.ledger=ledger;this.fetch=fetchImpl;this.clock=clock;this.totalMs=totalMs;this.idleMs=idleMs;
 }
 get m(){const m=this.models.get(this.provider);if(!m)throw fail('MODEL_NOT_FOUND',404);if(m.kind!=='api')throw fail('MODEL_KIND_INVALID',500);return m}
 url(m=this.m){return new URL(m.base_url+'/chat/completions')}
 status(){const m=this.m;return {connected:!m.paused&&!m.archived,authMethod:m.key_mode==='none'?'none':'api_key',billingMode:this.models.billingMode(m),simulated:false,label:m.label}}
 listCapabilities(){const m=this.m;return {models:[m.model],efforts:['normal'],modelEfforts:{[m.model]:['normal']},billingMode:this.models.billingMode(m),simulated:false}}
 // Member configs only name the model row; the row decides the model id and billing.
 validate(){const m=this.m;return {provider:this.provider,model:m.model,effort:'normal',billingMode:this.models.billingMode(m)}}
 // Cache hits: DeepSeek reports prompt_cache_hit_tokens; OpenRouter, Gemini and OpenAI report prompt_tokens_details.cached_tokens.
 static cachedTokens(u){const v=Number(u?.prompt_cache_hit_tokens??u?.prompt_tokens_details?.cached_tokens??0);return Number.isFinite(v)&&v>=0?v:0}
 // null when the provider did not report cache figures at all (shown as 「未回報」, not 0%).
 static reportedCached(u){const raw=u?.prompt_cache_hit_tokens??u?.prompt_tokens_details?.cached_tokens;if(raw===undefined||raw===null)return null;const v=Number(raw);return Number.isFinite(v)&&v>=0?v:null}
 // A provider-reported charge (OpenRouter's usage.cost) wins; otherwise the owner's prices; no prices -> 0.
 costUsd(usage,m=this.m){
  if(!usage)return null;
  const reported=Number(usage.cost);if(usage.cost!==undefined&&usage.cost!==null&&Number.isFinite(reported)&&reported>=0)return reported;
  if(m.price_in===null)return 0;
  const inT=Number(usage.prompt_tokens),outT=Number(usage.completion_tokens);
  if(!Number.isFinite(inT)||!Number.isFinite(outT)||inT<0||outT<0)return null;
  const hit=m.price_cached!==null?Math.min(OpenAICompatibleConnector.cachedTokens(usage),inT):0;
  return ((inT-hit)*m.price_in+hit*(m.price_cached||0)+outT*m.price_out)/1e6;
 }
 normalUsage(usage){return usage?{prompt_tokens:usage.prompt_tokens??null,completion_tokens:usage.completion_tokens??null,cached_tokens:OpenAICompatibleConnector.reportedCached(usage)}:null}
 requestMessages(context,character){return chatMessages(context,character)}
 async *send(context,{character,config,signal,onUsage}){
  const m=this.m;if(m.archived)throw fail('MODEL_ARCHIVED',409);if(m.paused)throw fail('MODEL_PAUSED',409);
  const keyOwner=this.models.keyOwner(m),key=keyOwner?await this.keys.load(keyOwner):null;
  const messages=this.requestMessages(context,character);
  const reservation=this.ledger.reserve({id:this.provider,inputText:messages.map(m=>typeof m.content==='string'?m.content:m.content.map(x=>x.text).join('\n')).join('\n'),characterId:character.id});
  const controller=new AbortController();let idleTimer,settled=false,usage=null,received=false;
  const abort=code=>{if(!controller.signal.aborted)controller.abort(fail(code))};
  const onOuter=()=>abort('CANCELLED');signal?.addEventListener('abort',onOuter,{once:true});
  const total=setTimeout(()=>abort('PROVIDER_TIMEOUT'),this.totalMs);
  const idle=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>abort('PROVIDER_IDLE_TIMEOUT'),this.idleMs)};
  const settle=v=>{if(settled)return;settled=true;this.ledger.settle(reservation.id,v)};
  try{
   const url=this.url(m),body={model:m.model,messages,stream:true,max_tokens:m.max_output,stream_options:{include_usage:true}};
   let res;idle();
   try{res=await this.fetch(url,{method:'POST',redirect:'error',signal:controller.signal,headers:{...(key?{'Authorization':'Bearer '+key}:{}),'Content-Type':'application/json','Accept':'text/event-stream',...(url.hostname==='openrouter.ai'?{'X-Title':'AI Chatroom'}:{})},body:JSON.stringify(body)})}
   catch(e){settle({actualUsd:0});throw controller.signal.aborted?(controller.signal.reason?.code==='CANCELLED'?fail('CANCELLED'):controller.signal.reason):fail('PROVIDER_NETWORK_ERROR')}
   if(res.status!==200){settle({actualUsd:0});try{await res.body?.cancel()}catch{}throw fail(statusCode(res.status))}
   if(!/text\/event-stream/i.test(res.headers.get('content-type')||'')){settle({actualUsd:0});try{await res.body?.cancel()}catch{}throw fail('PROVIDER_STREAM_INVALID')}
   const reader=res.body.getReader(),decoder=new TextDecoder();let buf='',bytes=0,done=false;
   while(!done){
    let chunk;try{chunk=await reader.read()}catch{throw controller.signal.aborted?(controller.signal.reason?.code==='CANCELLED'?fail('CANCELLED'):controller.signal.reason):fail('PROVIDER_STREAM_INTERRUPTED')}
    if(chunk.done)break;idle();bytes+=chunk.value.length;if(bytes>HTTP_MAX_BYTES)throw fail('PROVIDER_BYTE_LIMIT');
    buf+=decoder.decode(chunk.value,{stream:true});
    let nl;while((nl=buf.indexOf('\n'))>=0){
     const line=buf.slice(0,nl).replace(/\r$/,'');buf=buf.slice(nl+1);
     if(!line.startsWith('data:'))continue;const data=line.slice(5).trim();
     if(data==='[DONE]'){done=true;break}
     let ev;try{ev=JSON.parse(data)}catch{throw fail('PROVIDER_STREAM_INVALID')}
     if(ev.error)throw fail('PROVIDER_STREAM_ERROR');
     if(ev.usage)usage=ev.usage;
     const text=ev.choices?.[0]?.delta?.content;
     if(typeof text==='string'&&text){const out=received?text:text.replace(/^[\s:：]+/,'');if(out){received=true;yield out}}
    }
   }
   if(!done&&!usage)throw fail('PROVIDER_STREAM_INTERRUPTED');
   if(!received)throw fail('PROVIDER_EMPTY_REPLY');
   const cost=this.costUsd(usage,m),nu=this.normalUsage(usage);settle({actualUsd:cost,usage:nu});
   onUsage?.({provider:this.provider,model:m.model,...nu,cost_usd:cost});
   this.models.markFirstSend(this.provider);
  }catch(e){
   // Charged or not is unknown once streaming started; keep worst case.
   const cost=usage?this.costUsd(usage,m):m.price_in===null&&!received?0:null;settle({actualUsd:cost,usage:this.normalUsage(usage)});
   throw e.code?e:fail('PROVIDER_ERROR');
  }finally{
   clearTimeout(total);clearTimeout(idleTimer);signal?.removeEventListener('abort',onOuter);
   // Consumer stopped early (cancel / message removed): stop the download and
   // keep the request at its worst case unless usage already arrived.
   if(!settled){abort('CANCELLED');settle({actualUsd:usage?this.costUsd(usage,m):m.price_in===null?0:null,usage:this.normalUsage(usage)})}
  }
 }
}
