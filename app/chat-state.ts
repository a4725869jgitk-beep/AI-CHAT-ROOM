export function nearBottom(top:number,height:number,viewport:number){return height-top-viewport<=80}
export function mergeMessages<T extends {id:string;seq:number;revision:number}>(old:T[],recent:T[]){if(!recent.length)return old;const first=recent[0].seq,known=new Map(old.map(m=>[m.id,m]));return [...old.filter(m=>m.seq<first),...recent.map(m=>{const p=known.get(m.id);return p&&p.revision>m.revision?p:m})]}
export function drawerGesture(start:{x:number;y:number},end:{x:number;y:number},open:boolean){const dx=end.x-start.x,dy=end.y-start.y;if(Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*1.5)return null;if(open&&dx<0)return false;if(!open&&start.x>=20&&start.x<=44&&dx>0)return true;return null}

export function followAfterScroll(previous:boolean,manual:boolean,top:number,height:number,viewport:number){return manual?nearBottom(top,height,viewport):previous}
export function preserveReadingTop(top:number,anchorOffset:number,newOffset:number){return Math.max(0,top+newOffset-anchorOffset)}
