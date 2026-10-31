// Read-only retries. Mutations never pass through this helper.
export function retryAfterMs(value:string|null,at=Date.now()){if(!value)return 0;const n=Number(value);if(Number.isFinite(n)&&n>=0)return Math.ceil(n*1000);const time=Date.parse(value);return Number.isFinite(time)?Math.max(0,time-at):0}
export function retryDelay(attempt:number,retryAfter=0){return Math.max(retryAfter,Math.min(30000,1000*2**Math.max(0,attempt)))}
export function retryable(status?:number){return status===undefined||status===429||!!status&&status>=500&&status<=599}
export function roomHeading(title:string|undefined,loaded:boolean,failed:boolean){return title||(failed?'房間暫時無法載入':loaded?'建立你的第一間房間':'正在載入房間…')}
let blockedUntil=0;
export function cooldownSeconds(at=Date.now()){return Math.max(0,Math.ceil((blockedUntil-at)/1000))}
export function onReadCooldown(listener:()=>void){cooldownListeners.add(listener);return ()=>{cooldownListeners.delete(listener)}}
const cooldownListeners=new Set<()=>void>();
const sleep=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{if(signal?.aborted){reject(signal.reason);return}const done=()=>{signal?.removeEventListener('abort',abort);resolve()},timer=setTimeout(done,ms),abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal?.reason)};signal?.addEventListener('abort',abort,{once:true})});
export async function waitReadGate(signal?:AbortSignal){while(blockedUntil>Date.now())await sleep(blockedUntil-Date.now(),signal)}
export function noteReadLimit(value:string|null){const delay=retryAfterMs(value);blockedUntil=Math.max(blockedUntil,Date.now()+delay);for(const listener of cooldownListeners)listener();return delay}
export async function readResponse(path:string,signal?:AbortSignal,stream=false){await waitReadGate(signal);const controller=new AbortController(),timer=stream?setTimeout(()=>controller.abort(),30000):undefined,deadline=stream?controller.signal:AbortSignal.timeout(30000);let r:Response;try{r=await fetch(path,{credentials:'same-origin',signal:signal?AbortSignal.any([signal,deadline]):deadline})}finally{clearTimeout(timer)}if(!r.ok){const delay=r.status===429?noteReadLimit(r.headers.get('retry-after')):retryAfterMs(r.headers.get('retry-after'));throw Object.assign(Error(r.status===429?'請求過於頻繁，暫時無法載入；稍後重試。':'暫時無法載入，稍後重試。'),{status:r.status,retryAfter:delay,response:r})}return r}
export async function boundedRead<T>(operation:()=>Promise<T>,{signal,onRetry=()=>{},wait=sleep,maxRetries=4}:{signal?:AbortSignal;onRetry?:(attempt:number,ms:number)=>void;wait?:(ms:number,signal?:AbortSignal)=>Promise<void>;maxRetries?:number}={}){for(let attempt=0;;attempt++){try{return await operation()}catch(e){if(signal?.aborted)throw e;const err=e as {status?:number;retryAfter?:number};if(!retryable(err.status)||attempt>=maxRetries)throw e;const ms=retryDelay(attempt,err.retryAfter);onRetry(attempt+1,ms);await wait(ms,signal)}}}
export async function api(path:string,body?:unknown,signal?:AbortSignal){if(body===undefined)return boundedRead(async()=>{try{const r=await readResponse('/api'+path,signal);return r.headers.get('content-type')?.includes('application/json')?r.json():r.text()}catch(e){const err=e as {response?:Response;code?:string};if(err.response?.status===401){try{const v=await err.response.json();err.code=v.code}catch{}}throw e}},{signal});const r=await fetch('/api'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Chatroom-Action':'1'},body:JSON.stringify(body)}),v=await r.json();if(!r.ok){if(r.status===429)noteReadLimit(r.headers.get('retry-after'));throw Object.assign(Error(v.message||'請求失敗'),{status:r.status,code:v.code})}return v}
// Fetch SSE instead of EventSource: status and Retry-After must be visible.
// No browser-internal automatic reconnect can bypass the shared cooldown.
// The stream never gives up after a few drops (phones lose it every time the screen locks). It keeps
// reconnecting with backoff (max 30 s), starts over after a healthy connection, and reconnects at once when
// `wake` fires (the page came back to the foreground or the network returned). The server replays missed events.
type EventOptions={onOpen?:()=>void;wake?:(kick:()=>void)=>()=>void};
async function streamOnce(url:string,onEvent:(data:string)=>void,signal:AbortSignal,onOpen:()=>void){const r=await readResponse(url,signal,true),reader=r.body?.getReader();if(!reader)throw Error('事件串流無法載入');const start=Date.now();onOpen();const abort=()=>{void reader.cancel().catch(()=>{})};signal.addEventListener('abort',abort,{once:true});const decoder=new TextDecoder();let pending='';try{while(!signal.aborted){let timer:ReturnType<typeof setTimeout>|undefined;let part:ReadableStreamReadResult<Uint8Array>;try{part=await Promise.race([reader.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('事件串流暫時沒有回應'),{stable:Date.now()-start>=30000})),45000)})])}finally{clearTimeout(timer)}if(part.done)break;pending+=decoder.decode(part.value,{stream:true});pending=pending.replace(/\r\n/g,'\n');let end;while((end=pending.indexOf('\n\n'))>=0){const block=pending.slice(0,end);pending=pending.slice(end+2);const data=block.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).replace(/^ /,'')).join('\n');if(data)onEvent(data)}if(pending.length>2097152)throw Error('事件資料超限')}throw Object.assign(Error('事件連線中斷'),{stable:Date.now()-start>=30000})}finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock()}}
export async function readEvents(path:()=>string,onEvent:(data:string)=>void,signal:AbortSignal,onFailure:(error:unknown)=>void,{onOpen,wake}:EventOptions={}){
 let failures=0;
 while(!signal.aborted){
  const kick=new AbortController(),attempt=AbortSignal.any([signal,kick.signal]),unwake=wake?.(()=>kick.abort());
  try{
   let err:{status?:number;retryAfter?:number;stable?:boolean}={};
   try{await streamOnce(path(),onEvent,attempt,()=>{failures=0;onOpen?.()})}catch(e){err=(e||{}) as typeof err}
   if(signal.aborted)return;
   if(err.status!==undefined&&!retryable(err.status)){onFailure(err);return}
   if(kick.signal.aborted||err.stable)failures=0;else failures++;
   if(failures)onFailure(Error('事件連線暫時中斷，正在自動重新連線。'));
   const ms=kick.signal.aborted?0:retryDelay(Math.max(0,failures-1),err.retryAfter||0);
   if(ms)await sleep(ms,attempt).catch(()=>{});
  }finally{unwake?.()}
 }
}
