import {id as newId,now} from '../store.mjs';
const fail=(code,status=409)=>Object.assign(Error(code),{code,statusCode:status});
const MICRO=1e6;
export const usdMicros=usd=>Math.ceil(usd*MICRO);
export const monthOf=d=>d.toISOString().slice(0,7);
export const dayOf=d=>d.toISOString().slice(0,10);
// Conservative token estimate: CJK text is ~1 token per char (3 UTF-8 bytes),
// English ~4 chars per token. bytes/2 over-counts both, which is what a
// budget guard wants.
export const estimateTokens=text=>Math.ceil(Buffer.byteLength(String(text),'utf8')/2)+16;

// One usage row per real request, keyed by model id. A row is reserved at its worst-case cost BEFORE the
// network call and settled once with the actual cost. Rows left reserved (crash, unknown result) keep
// counting at the worst case. Limits come from the model row plus append-only top-ups for the period.
export class ModelLedger{
 constructor(store,models,{clock=()=>new Date()}={}){
  this.s=store;this.models=models;this.clock=clock;
  store.db.exec(`CREATE TABLE IF NOT EXISTS provider_usage(id TEXT PRIMARY KEY,provider TEXT NOT NULL,model TEXT NOT NULL,invocation_id TEXT,character_id TEXT,month TEXT NOT NULL,day TEXT NOT NULL,reserved_micros INTEGER NOT NULL,actual_micros INTEGER,state TEXT NOT NULL,usage TEXT,created_at TEXT NOT NULL,settled_at TEXT);
  CREATE INDEX IF NOT EXISTS provider_usage_month ON provider_usage(provider,month);
  CREATE TRIGGER IF NOT EXISTS provider_usage_no_delete BEFORE DELETE ON provider_usage BEGIN SELECT RAISE(ABORT,'provider usage is kept'); END;
  CREATE TRIGGER IF NOT EXISTS provider_usage_settle_once BEFORE UPDATE ON provider_usage WHEN old.state<>'reserved' OR new.reserved_micros<>old.reserved_micros OR new.id<>old.id OR new.provider<>old.provider OR new.month<>old.month BEGIN SELECT RAISE(ABORT,'provider usage settles once'); END;`);
 }
 period(m,at=this.clock()){return m.limit_mode==='calls'&&m.limit_period==='day'?dayOf(at):monthOf(at)}
 topups(m,at=this.clock()){const unit=m.limit_mode==='usd'?'usd':'calls';return Number(this.s.one('SELECT COALESCE(SUM(amount),0) AS n FROM model_topups WHERE model_id=? AND period=? AND unit=?',m.id,this.period(m,at),unit).n)}
 // Sum of settled actual cost plus the worst case of anything not settled.
 spentMicros(id,month=monthOf(this.clock())){return Number(this.s.one("SELECT COALESCE(SUM(CASE WHEN state='settled' THEN actual_micros ELSE reserved_micros END),0) AS n FROM provider_usage WHERE provider=? AND month=?",id,month).n)}
 callsIn(id,period){return Number(this.s.one(`SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND ${period.length===10?'day':'month'}=?`,id,period).n)}
 limit(m,at=this.clock()){
  if(m.limit_mode==='usd'){const cap=m.limit_usd+this.topups(m,at),spent=this.spentMicros(m.id,monthOf(at))/MICRO;return {mode:'usd',period:'month',base:m.limit_usd,topups:this.topups(m,at),cap,used:spent,remaining:Math.max(0,(usdMicros(cap)-usdMicros(spent))/MICRO)}}
  if(m.limit_mode==='calls'){const p=this.period(m,at),cap=m.limit_calls+this.topups(m,at),used=this.callsIn(m.id,p);return {mode:'calls',period:m.limit_period,base:m.limit_calls,topups:this.topups(m,at),cap,used,remaining:Math.max(0,cap-used)}}
  return {mode:'none'};
 }
 topup(id,amount,actor){
  const m=this.models.require(id);
  if(m.limit_mode==='none')throw fail('MODEL_TOPUP_NO_LIMIT',400);
  const n=typeof amount==='string'?Number(amount):amount;
  const ok=m.limit_mode==='usd'?typeof n==='number'&&Number.isFinite(n)&&n>=0.01&&n<=10000&&Math.round(n*100)===n*100:Number.isInteger(n)&&n>=1&&n<=100000;
  if(!ok)throw fail('MODEL_TOPUP_INVALID',400);
  const at=this.clock();this.s.transaction(()=>{this.s.run('INSERT INTO model_topups VALUES(?,?,?,?,?,?,?)',newId(),m.id,this.period(m,at),m.limit_mode==='usd'?'usd':'calls',n,actor,now());this.models.log(m.id,'topup',{amount:n,unit:m.limit_mode},actor)});
  return this.limit(this.models.get(id),at);
 }
 summary(id){
  const m=this.models.require(id),at=this.clock(),month=monthOf(at);
  const out={month,calls:this.callsIn(id,month),callsToday:this.callsIn(id,dayOf(at)),unsettled:Number(this.s.one("SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND month=? AND state<>'settled'",id,month).n),spentUsd:m.price_in!==null||this.reportedCalls(id,month)||this.chargedCalls(id,month)?this.spentMicros(id,month)/MICRO:null,reportedCostCalls:this.reportedCalls(id,month),unknownCostCalls:this.unknownCostCalls(id,month,m),limit:this.limit(m,at)};
  // The hit rate only counts calls whose provider reported cache figures; calls without them are counted separately.
  const c=this.s.one("SELECT COALESCE(SUM(json_extract(usage,'$.prompt_tokens')),0) AS p,COALESCE(SUM(json_extract(usage,'$.cached_tokens')),0) AS h FROM provider_usage WHERE provider=? AND month=? AND usage IS NOT NULL AND json_type(usage,'$.cached_tokens') IN ('integer','real')",id,month);
  out.promptTokens=Number(c.p);out.cachedTokens=Number(c.h);out.cacheHitRate=out.promptTokens?Math.round(out.cachedTokens/out.promptTokens*1000)/10:null;
  out.unreportedCacheCalls=Number(this.s.one("SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND month=? AND usage IS NOT NULL AND json_extract(usage,'$.prompt_tokens') IS NOT NULL AND (json_type(usage,'$.cached_tokens') IS NULL OR json_type(usage,'$.cached_tokens')='null')",id,month).n);
  return out;
 }
 // 0.1.5: calls whose charge the provider reported, and calls whose cost nobody knows (no prices, nothing reported).
 reportedCalls(id,month){return Number(this.s.one("SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND month=? AND json_extract(usage,'$.cost_source')='reported'",id,month).n)}
 // Records from before 0.1.5 have no cost_source: a charge above 0 was known (shown); a 0 on a paid model without prices
 // could have been "not reported", so it is counted as unknown rather than as free.
 chargedCalls(id,month){return Number(this.s.one("SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND month=? AND state='settled' AND actual_micros>0",id,month).n)}
 unknownCostCalls(id,month,m=this.models.get(id)){const legacy=m&&m.kind==='api'&&m.key_mode==='required'&&m.price_in===null?" OR (state='settled' AND actual_micros=0 AND (usage IS NULL OR json_type(usage,'$.cost_source') IS NULL))":'';return Number(this.s.one(`SELECT COUNT(*) AS n FROM provider_usage WHERE provider=? AND month=? AND (json_extract(usage,'$.cost_source')='unknown'${legacy})`,id,month).n)}
 // Atomically checks the owner's limit and records the worst-case reservation.
 reserve({id,inputText,invocationId,characterId}){
  const m=this.models.require(id),at=this.clock(),month=monthOf(at);
  const reserved=m.price_in!==null?usdMicros((estimateTokens(inputText)*m.price_in+m.max_output*m.price_out)/1e6):0;
  return this.s.transaction(()=>{
   const l=this.limit(m,at);
   if(l.mode==='usd'&&this.spentMicros(id,month)+reserved>usdMicros(l.cap))throw fail('MODEL_BUDGET_EXCEEDED');
   if(l.mode==='calls'&&l.used>=l.cap)throw fail('MODEL_CALL_LIMIT');
   const rid=newId();
   this.s.run('INSERT INTO provider_usage(id,provider,model,invocation_id,character_id,month,day,reserved_micros,actual_micros,state,usage,created_at,settled_at) VALUES(?,?,?,?,?,?,?,?,NULL,?,NULL,?,NULL)',rid,id,m.model,invocationId||null,characterId||null,month,dayOf(at),reserved,'reserved',now());
   return {id:rid,reservedUsd:reserved/MICRO};
  });
 }
 // actualUsd null => no usable cost; the row stays at worst case (state 'unknown') so a budget is never under-counted.
 settle(reservationId,{actualUsd=null,usage=null}={}){
  const row=this.s.one('SELECT * FROM provider_usage WHERE id=?',reservationId);if(!row||row.state!=='reserved')return null;
  if(actualUsd===null||!Number.isFinite(actualUsd)||actualUsd<0){this.s.run("UPDATE provider_usage SET state='unknown',usage=?,settled_at=? WHERE id=?",usage?JSON.stringify(usage):null,now(),reservationId);return {state:'unknown'}}
  const micros=usdMicros(actualUsd);
  // 0.1.5: rows written from now on always say where their cost came from ("none": nothing was sent or nothing was charged),
  // so only records from older versions lack it.
  const u=usage&&usage.cost_source?usage:{...(usage||{}),cost_source:'none'};
  this.s.run("UPDATE provider_usage SET state='settled',actual_micros=?,usage=?,settled_at=? WHERE id=?",micros,JSON.stringify(u),now(),reservationId);
  return {state:'settled',actualUsd:micros/MICRO};
 }
}
