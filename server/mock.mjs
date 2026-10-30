import {setTimeout as delay} from 'node:timers/promises';
export const capabilities={models:['mock-calm','mock-vivid'],efforts:['normal','deliberate'],billingMode:'mock',quota:'unknown',simulated:true,modelEfforts:{'mock-calm':['normal'],'mock-vivid':['normal','deliberate']}};
export class MockConnector{
 calls=0;
 status(){return {connected:true,authMethod:'none',billingMode:'mock',simulated:true}}
 authenticate(){return this.status()}
 listModels(){return capabilities.models}
 listCapabilities(){return capabilities}
 getQuota(){return 'unknown'}
 cancel(controller){controller.abort()}
 async *send(context,{character,config,fault='none',signal,delayMs=45}){
  if(config.billingMode&&config.billingMode!=='mock')throw new Error('PAID_API_DISABLED_NO_CONSENT');
  if(!capabilities.modelEfforts[config.model]?.includes(config.effort))throw new Error('UNSUPPORTED_CAPABILITY');
  this.calls++;
  if(fault==='timeout'){await delay(650,null,{signal});throw new Error('MOCK_TIMEOUT')}
  const prompt=context.messages.filter(m=>m.author_type==='user').at(-1)?.body||'';
  const answer=`${character.marker} ${character.name}｜Mock 模擬回覆\n收到：「${prompt}」。\n這是 ${config.model}／${config.effort} 的介面測試，沒有呼叫 ${character.provider_label}。本輪僅代表 ${character.name} 作答。`;
  const chunks=answer.match(/[\s\S]{1,8}/gu)||[];
  for(let i=0;i<chunks.length;i++){await delay(delayMs,null,{signal});if(fault==='error'&&i===3)throw new Error('MOCK_FAILURE');yield chunks[i]}
 }
}
