import {resolve} from 'node:path';
import {ModelStore,MODEL_EXAMPLES,EFFORTS,searchSupported} from './models.mjs';
import {ProviderKeyStore} from './keys.mjs';
import {ModelLedger} from './ledger.mjs';
import {OpenAICompatibleConnector} from './http-connector.mjs';
import {CliConnector,CliRegistry} from './cli-connector.mjs';
const fail=(code,status=409)=>Object.assign(Error(code),{code,statusCode:status});

// Wires the user-added models together. Nothing here sends anything by itself: a member reaches a real
// model only after the owner added that model on the Windows host and assigned it to the member.
export function createProviderServices({store,dataDir,keys,registry,fetchImpl,spawnImpl,clock,platform=process.platform,httpOptions={},cliOptions={}}){
 const models=new ModelStore(store),ledger=new ModelLedger(store,models,{clock});
 keys=keys||new ProviderKeyStore({directory:resolve(dataDir,'provider-keys')});
 registry=registry||new CliRegistry({directory:dataDir});
 const cache=new Map();
 // One connector object per model id; it reads its row on every use, so edits apply immediately.
 function connector(id){
  const m=models.get(id);if(!m)return null;
  const key=id+':'+m.kind;let c=cache.get(key);
  if(!c){c=m.kind==='api'?new OpenAICompatibleConnector(id,{models,keys,ledger,fetchImpl,clock,...httpOptions}):new CliConnector(id,{models,ledger,registry,sandbox:resolve(dataDir,'provider-sandbox'),spawnImpl,platform,...cliOptions});cache.set(key,c)}
  return c;
 }
 async function view(){
  const all=models.list(),keyStatus=await keys.status(all.map(m=>m.id)).catch(()=>({})),cli=await registry.read().catch(()=>({}));
  return {examples:MODEL_EXAMPLES,efforts:EFFORTS,models:all.map(m=>{
   const keyOwner=models.keyOwner(m),keyState=keyOwner?{required:true,owner:keyOwner,ownerLabel:keyOwner===m.id?m.label:models.get(keyOwner)?.label||keyOwner,...(keyStatus[keyOwner]||{present:false})}:{required:false};
   const ready=m.kind==='cli'?!!cli[m.cli]?.path:!keyOwner||!!keyState.present;
   return {id:m.id,label:m.label,kind:m.kind,baseUrl:m.base_url,model:m.model,cli:m.cli,keyMode:m.key_mode,keyFrom:m.key_ref,
    prices:{in:m.price_in,out:m.price_out,cached:m.price_cached},maxOutputTokens:m.max_output,
    limit:{mode:m.limit_mode,usd:m.limit_usd,calls:m.limit_calls,period:m.limit_period},
    allowPhones:!!m.allow_phones,effort:m.effort??null,webSearch:!!m.web_search,searchSupported:searchSupported(m.kind,m.cli,m.base_url),firstSendDone:models.firstSendDone(m.id),paused:!!m.paused,archived:!!m.archived,
    billingMode:models.billingMode(m),key:keyState,cliPath:m.kind==='cli'?cli[m.cli]?.path||null:undefined,ready,
    users:models.users(m.id),usage:ledger.summary(m.id),createdAt:m.created_at,updatedAt:m.updated_at}})};
 }
 // Called before a turn is created, so a refused turn leaves nothing behind.
 function checkTurn(configs,{localOwner}){
  const blocked=[];
  for(const [member,c] of Object.entries(configs)){
   if(c.provider==='mock')continue;
   const m=models.get(c.provider);if(!m)throw fail('MODEL_NOT_FOUND',404);
   if(m.archived)throw fail('MODEL_ARCHIVED');if(m.paused)throw fail('MODEL_PAUSED');
   // Name every member that blocks a phone turn, and why, instead of only the first refusal.
   if(!localOwner){const who=`${store.one('SELECT name FROM characters WHERE id=?',member)?.name||'成員'}（${m.label}）`;
    if(!m.allow_phones)blocked.push(`${who}：還沒勾選「允許已配對的手機」`);else if(!models.firstSendDone(m.id))blocked.push(`${who}：已允許手機，但要先在主機成功送出一次`)}
  }
  if(blocked.length)throw Object.assign(fail('PROVIDER_LOCAL_OWNER_ONLY',403),{detail:blocked.join('；')});
 }
 return {models,ledger,keys,registry,connector,view,checkTurn};
}
