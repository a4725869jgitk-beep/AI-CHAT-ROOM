export type Identity={id:string;role:string;label:string};
export type IdentityCheck={state:'paired';identity:Identity}|{state:'pair_required';reason:string}|{state:'unreachable'};
// Only a current /me 401 proves pairing is required. A failed health check,
// network error or throttled identity read says nothing about saved cookies.
export async function checkIdentity(read:(path:string)=>Promise<unknown>):Promise<IdentityCheck>{
 try{await read('/health')}catch{return {state:'unreachable'}}
 try{const identity=await read('/me') as Identity;if(!identity||typeof identity.id!=='string'||typeof identity.role!=='string'||typeof identity.label!=='string')return {state:'unreachable'};return {state:'paired',identity}}
 catch(e){const error=e as {status?:number;code?:string};return error.status===401?{state:'pair_required',reason:error.code||'SESSION_UNKNOWN'}:{state:'unreachable'}}
}
