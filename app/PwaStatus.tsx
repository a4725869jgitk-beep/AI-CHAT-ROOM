import React from 'react';
import type {PwaState} from './pwa-state';
export function PwaStatus({state,version}:{state:PwaState;version:string}){
 return <div className="pwa-status" role="status">目前介面 v{version} · {state.phase==='ready'?`離線介面已就緒 v${state.version}（${state.build}）`:state.phase==='update'?`離線介面 v${state.version} 已準備；請先處理未保存草稿，再手動重新整理以切換。`:state.phase==='checking'?'正在核對離線介面版本…':'離線介面版本尚未核實，請保持連線並重新整理後再檢查。'}{state.phase!=='ready'&&<small>不會自動重整、清除配對或更改登入期限。</small>}</div>
}
