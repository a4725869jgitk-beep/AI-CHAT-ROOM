// 0.1.5: one place that cuts the bundled docs into sections and searches them.
// Used by the in-app help page (説明) and by `Agent.cmd docs`, so people and AI agents find the same text.
export type DocSection={doc:string;docTitle:string;heading:string;path:string[];text:string};
export const DOC_TITLES:Record<string,string>={
 'USER-GUIDE':'使用說明','MODELS':'加入模型（MODELS）','PHONE':'手機（PHONE）','PAIRING':'配對（PAIRING）','TROUBLESHOOTING':'疑難排解（TROUBLESHOOTING）','AGENT-INSTALL':'AI 代理安裝手冊（AGENT-INSTALL）'
};
// Sections start at "## " or "### " headings; the text before the first heading belongs to the document itself.
export function splitSections(doc:string,markdown:string):DocSection[]{
 const docTitle=DOC_TITLES[doc]||doc,out:DocSection[]=[];let h2='',cur:DocSection|null={doc,docTitle,heading:docTitle,path:[],text:''},inCode=false;
 for(const line of String(markdown).replace(/\r\n/g,'\n').split('\n')){
  if(/^```/.test(line))inCode=!inCode;
  const m=!inCode&&/^(#{2,3})\s+(.+?)\s*$/.exec(line);
  if(m){if(cur&&cur.text.trim())out.push({...cur,text:cur.text.trim()});const heading=m[2];if(m[1]==='##')h2=heading;cur={doc,docTitle,heading,path:m[1]==='##'?[heading]:[h2,heading].filter(Boolean),text:''};continue}
  if(cur&&!(out.length===0&&cur.path.length===0&&/^#\s/.test(line)))cur.text+=line+'\n';
 }
 if(cur&&cur.text.trim())out.push({...cur,text:cur.text.trim()});
 return out;
}
// Every word of the query must appear in the heading or the text (case-insensitive). Heading hits rank first.
export function searchDocs(sections:DocSection[],query:string,{limit=8}:{limit?:number}={}):DocSection[]{
 const terms=String(query||'').toLowerCase().split(/[\s,，、]+/).filter(Boolean);if(!terms.length)return [];
 const scored=sections.map((s,i)=>{const head=(s.path.join(' ')+' '+s.heading).toLowerCase(),body=s.text.toLowerCase();let score=0;
  for(const t of terms){const inHead=head.includes(t),n=body.split(t).length-1;if(!inHead&&!n)return null;score+=(inHead?20:0)+Math.min(n,10)+(body.includes('`'+t+'`')?15:0)}
  return {s,i,score}}).filter((x):x is {s:DocSection;i:number;score:number}=>!!x);
 scored.sort((a,b)=>b.score-a.score||a.i-b.i);
 return scored.slice(0,limit).map(x=>x.s);
}
// Long sections (e.g. the error-code table) are cut down to the lines that match, with the table header kept,
// so an agent gets the row it needs rather than the whole table.
export function excerpt(s:DocSection,query:string,max=1500):string{
 if(s.text.length<=max)return s.text;
 const terms=String(query||'').toLowerCase().split(/[\s,，、]+/).filter(Boolean),lines=s.text.split('\n'),keep=new Set<number>();
 lines.forEach((l,i)=>{if(terms.some(t=>l.toLowerCase().includes(t))){keep.add(i);if(!l.startsWith('|')){if(i>0)keep.add(i-1);if(i+1<lines.length)keep.add(i+1)}}});
 const table=lines.findIndex(l=>l.startsWith('|'));if(table>=0&&[...keep].some(i=>lines[i].startsWith('|'))){keep.add(table);if(lines[table+1]?.startsWith('|'))keep.add(table+1)}
 const out:string[]=[];let last=-2;for(const i of [...keep].sort((a,b)=>a-b)){if(i>last+1&&out.length)out.push('…');out.push(lines[i]);last=i}
 const text=out.join('\n');return text.length>max*2?text.slice(0,max*2)+'…':text||s.text.slice(0,max)+'…';
}
