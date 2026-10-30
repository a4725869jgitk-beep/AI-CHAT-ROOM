import React,{useEffect,useRef} from 'react';
import {drawerGesture} from './chat-state';
export function useDrawer(open:boolean,setOpen:(v:boolean)=>void){
 const button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null),start=useRef<{x:number;y:number}|null>(null),previous=useRef(false);
 useEffect(()=>{if(!window.matchMedia('(max-width:620px)').matches)return;if(open){panel.current?.querySelector<HTMLElement>('button,input,select')?.focus()}else if(previous.current)button.current?.focus();previous.current=open;const onKey=(e:KeyboardEvent)=>{if(!open)return;if(e.key==='Escape'){e.preventDefault();setOpen(false)}if(e.key==='Tab'){const items=[...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]')||[])].filter(el=>el.getClientRects().length);if(!items.length)return;const first=items[0],last=items.at(-1)!;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[open]);
 function begin(e:React.TouchEvent){if(e.touches.length!==1)return;const p=e.touches[0];start.current={x:p.clientX,y:p.clientY}}
 function end(e:React.TouchEvent){const p=e.changedTouches[0],s=start.current;start.current=null;if(!p||!s||!window.matchMedia('(max-width:620px)').matches)return;const result=drawerGesture(s,{x:p.clientX,y:p.clientY},open);if(result!==null)setOpen(result)}
 return {button,panel,begin,end,cancel:()=>{start.current=null}};
}
