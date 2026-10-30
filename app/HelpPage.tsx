import React from 'react';
import guide from '../docs/USER-GUIDE.md?raw';
export function HelpPage(){return <section className="card offline-help"><h2>使用說明</h2><p>隨版本打包，閱讀不會發起網路請求。按主題展開全文；文件中的確認字串不會自動執行。</p>{guide.split(/^## /m).map((part,i)=>i?<details key={i}><summary>{part.split('\n')[0]}</summary><pre>{part.slice(part.indexOf('\n')+1)}</pre></details>:<p key={i}>{part.replace(/^# /,'')}</p>)}</section>}
