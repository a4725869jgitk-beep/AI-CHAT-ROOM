import React,{useMemo,useState} from 'react';
import guide from '../docs/USER-GUIDE.md?raw';
import models from '../docs/MODELS.md?raw';
import phone from '../docs/PHONE.md?raw';
import pairing from '../docs/PAIRING.md?raw';
import trouble from '../docs/TROUBLESHOOTING.md?raw';
import {splitSections,searchDocs,DOC_TITLES,type DocSection} from './doc-search';

// 0.1.5: every user guide ships with the app and can be searched here (offline). Agents use the same index via `Agent.cmd docs`.
const DOCS:[string,string][]=[['USER-GUIDE',guide],['MODELS',models],['PHONE',phone],['PAIRING',pairing],['TROUBLESHOOTING',trouble]];
const ALL:DocSection[]=DOCS.flatMap(([d,t])=>splitSections(d,t));
const SUGGEST=['網路搜尋','思考強度','自動接話','金額上限','Fable','手機','備份','查：','訂閱','服務地區','錯誤代碼'];

function Marked({text,terms}:{text:string;terms:string[]}){
 if(!terms.length)return <>{text}</>;
 const re=new RegExp('('+terms.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')','gi');
 return <>{text.split(re).map((p,i)=>i%2?<mark key={i}>{p}</mark>:<React.Fragment key={i}>{p}</React.Fragment>)}</>;
}

export function HelpPage(){
 const [q,setQ]=useState('');
 const terms=q.toLowerCase().split(/[\s,，、]+/).filter(Boolean);
 const hits=useMemo(()=>q.trim()?searchDocs(ALL,q,{limit:30}):[],[q]);
 const title=(s:DocSection)=>s.path.length>1?s.path.join(' › '):s.heading;
 return <section className="card offline-help"><h2>使用說明</h2>
  <p>隨版本打包，閱讀和搜尋都不會發起網路請求。文件中的確認字串不會自動執行。</p>
  <label>搜尋說明<input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="輸入功能或錯誤代碼，例如：網路搜尋、PROVIDER_CLI_NOT_SET"/></label>
  {!q&&<p className="hint">常用：{SUGGEST.map(s=><button key={s} className="chip" onClick={()=>setQ(s)}>{s}</button>)}</p>}
  {q.trim()?<>
   <p role="status">找到 {hits.length} 段{hits.length===30?'（只列前 30 段，請加更多關鍵字）':''}{!hits.length&&'：換個說法，或拆成較短的關鍵字試試'}</p>
   {hits.map((s,i)=><details key={i} open={i<5}><summary><small>{s.docTitle}</small> {title(s)}</summary><pre><Marked text={s.text} terms={terms}/></pre></details>)}
  </>:DOCS.map(([d])=><div key={d}><h3>{DOC_TITLES[d]}</h3>{ALL.filter(s=>s.doc===d).map((s,i)=><details key={i}><summary>{title(s)}</summary><pre>{s.text}</pre></details>)}</div>)}
 </section>;
}
