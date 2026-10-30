export type ShellStatus={type:'CHATROOM_SHELL_STATUS';version:string;build:string;entry:string;styles:string[];complete:boolean};
export type PwaState={phase:'checking'|'ready'|'update'|'unavailable';version?:string;build?:string};
export function shellState(value:unknown,version:string,entry:string,styles:string[]=[]):PwaState{
 const v=value as ShellStatus;
 if(!v||v.type!=='CHATROOM_SHELL_STATUS'||typeof v.version!=='string'||!/^\d+\.\d+\.\d+(?:-r\d+|-rc\.\d+)?$/.test(v.version)||typeof v.build!=='string'||!/^[a-f0-9]{16}$/.test(v.build)||typeof v.entry!=='string'||!/^\/assets\/[A-Za-z0-9_-]+\.js$/.test(v.entry)||!Array.isArray(v.styles)||v.styles.some(path=>typeof path!=='string'||!/^\/assets\/[A-Za-z0-9_-]+\.css$/.test(path))||v.complete!==true)return {phase:'unavailable'};
 return {phase:v.version===version&&v.entry===entry&&JSON.stringify([...v.styles].sort())===JSON.stringify([...styles].sort())?'ready':'update',version:v.version,build:v.build};
}
export function queryShell(worker:ServiceWorker|null,timeoutMs=2500):Promise<unknown>{
 return new Promise(resolve=>{if(!worker){resolve(null);return}const channel=new MessageChannel();let timer:ReturnType<typeof setTimeout>;const done=(value:unknown)=>{clearTimeout(timer);channel.port1.close();channel.port2.close();resolve(value)};channel.port1.onmessage=event=>done(event.data);timer=setTimeout(()=>done(null),timeoutMs);try{worker.postMessage({type:'CHATROOM_SHELL_STATUS'},[channel.port2])}catch{done(null)}});
}
// Listen for actual controller changes, not just installation. Do not reload a
// page or discard drafts when a new worker claims it.
export function connectPwa(serviceWorker:ServiceWorkerContainer|undefined,version:string,entry:string,onState:(state:PwaState)=>void,styles:string[]=[]){
 if(!serviceWorker){onState({phase:'unavailable'});return ()=>{}}
 let disposed=false,serial=0;const workers=new Set<ServiceWorker>();let registration:ServiceWorkerRegistration|undefined;
 const inspect=async()=>{const seq=++serial,value=await queryShell(serviceWorker.controller);if(!disposed&&seq===serial)onState(shellState(value,version,entry,styles))};
 const changed=()=>{void inspect()};
 const watch=()=>{const worker=registration?.installing;if(worker&&!workers.has(worker)){workers.add(worker);worker.addEventListener('statechange',changed)}};
 serviceWorker.addEventListener('controllerchange',changed);void inspect();
 void serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{if(disposed)return;registration=reg;reg.addEventListener('updatefound',watch);watch();void inspect()}).catch(()=>{if(!disposed)void inspect()});
 void serviceWorker.ready.then(()=>{if(!disposed)void inspect()}).catch(()=>{});
 return ()=>{disposed=true;serial++;serviceWorker.removeEventListener('controllerchange',changed);registration?.removeEventListener('updatefound',watch);for(const worker of workers)worker.removeEventListener('statechange',changed)};
}
