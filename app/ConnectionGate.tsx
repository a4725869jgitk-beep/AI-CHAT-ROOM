import React from 'react';
export function ConnectionGate({state,cooldown,retry,children}:{state:'checking'|'unreachable'|'pair_required'|'paired';cooldown:number;retry:()=>void;children:React.ReactNode}){
 if(state==='pair_required')return <>{children}</>;
 return <div className="card" role="status"><h2>{state==='checking'?'正在連線主機…':'暫時連不到主機'}</h2><p>尚未確認需要重新配對。已保存的配對資料不會因連線失敗而清除；有效性須等主機恢復後確認。</p><p>請確認 Windows 主機正在執行；手機請檢查網路與 Tailscale 是否已連線。恢復後會自動核對並接回。</p>{cooldown>0?<p>等待{cooldown}秒後自動重試，不會自動重新配對。</p>:<p>稍後自動重試；目前不需要輸入配對碼。</p>}<button disabled={cooldown>0||state==='checking'} onClick={retry}>重試連線</button></div>
}
