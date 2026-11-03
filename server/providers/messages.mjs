export const MAX_CONTEXT_CHARS=60000;

// Turns the stored room context into an OpenAI-style message list for ONE
// member. The member's own earlier replies become "assistant" turns; the
// owner and the other members are "user" turns labelled with who spoke, so a
// group conversation reads naturally to every model.
// Order matters for provider prompt caches: the parts that never change come
// first (rules, persona, imported two-week context), the parts that change now
// and then (approved memory) come after, and per-message lookups go last.
export const RULES='你正在「AI聊天室」的房間裡，和本 App 的擁有者（使用者）以及其他成員對話；怎麼稱呼使用者、說話的語氣，以你的人格設定為準。只代表你自己發言，不要替其他成員說話。\n對話紀錄裡每段話開頭的「【名字】」標出是誰說的：【使用者】是本 App 的擁有者，其他名字是房間裡的其他成員；沒有標記的是你自己之前說的話。看清楚每句話是誰對誰說的再回覆。回覆時直接說話，不要在開頭加名字、冒號或標記。';
export const SEARCH_RULE='你可以上網搜尋。遇到最新消息、近期事件、價格、現任人物等可能已經改變的事，先搜尋再回答；用到搜尋結果時，在那句話後面附上來源網址。不需要查的就直接回答，不要為了搜尋而搜尋，也不要把搜尋過程寫出來。';
export function systemParts(character,context){
 const stable=[RULES,'',`你是 ${character.marker||''} ${character.name}。`,character.persona||`你是${character.name}。`];
 // 0.1.5 網路搜尋: only on models the user turned it on for.
 if(character.webSearch)stable.push('',SEARCH_RULE);
 if(character.recentContext)stable.push('','以下是你和使用者最近兩週的對話紀錄（由舊到新，供你掌握最近的說話習慣與近況；不要逐字重複）：',character.recentContext);
 const dynamic=[];const memory=(context.memory||[]).filter(m=>m&&m.title);
 // Who is in this round, in what order, and who has already spoken (kept after the stable part for caching).
 const r=context.round,who=id=>context.memberNames?.[id]?.name||'成員';
 // 自動接話: the members keep talking to each other without a new message from the owner.
 if(r?.mode==='followup')dynamic.push(r.reason==='mention'
  ?`這是自動接話：使用者還沒有再發言，${who(r.by)} 剛才在話裡 @ 了你，請接著回應（${who(r.by)} 說的話在對話紀錄最後面）。`
  :`這是自動續聊：使用者還沒有再發言，房間裡的成員正接著聊。上一位說話的是 ${who(r.by)}；請自然地接下去，可以回應 ${who(r.by)}、使用者或其他成員。話不用長，沒有新內容時簡短回應即可。`,'');
 else if(r&&Array.isArray(r.order)&&r.order.length>1){
  const others=r.order.filter(id=>id!==character.id).map(who);
  if(r.mode==='group'){const before=r.order.slice(0,Math.max(0,r.order.indexOf(character.id))).map(who);
   dynamic.push(`這一輪是群聊：使用者這則訊息請 ${r.order.map(who).join('、')} 依序回覆，你是第 ${r.order.indexOf(character.id)+1} 位。${before.length?`在你之前已經回覆的是 ${before.join('、')}，他們剛說的話在對話紀錄最後面；你可以回應使用者，也可以接著他們的話說。`:'你是第一個回覆的。'}`,'')}
  else dynamic.push(`這一輪是各自作答：${others.join('、')} 也在同時回答，彼此看不到對方這一輪的答案；請只回答使用者。`,'');
 }
 if(r?.followUp&&Array.isArray(r.followUp.pool)){const pool=r.followUp.pool.filter(id=>id!==character.id).map(who);if(pool.length)dynamic.push(`房間開著「自動接話」：想請某位成員接著說，就在回覆裡寫「@名字」（${pool.map(n=>'@'+n).join('、')}），對方會接著回應${r.followUp.policy==='free'?'；沒有 @ 的話，也會有其他成員自然地接話':''}。不需要時就別 @，也不要替別人說話。`,'')}
 if(memory.length){dynamic.push('以下是使用者批准你參考的房間記憶：');for(const m of memory)dynamic.push(`- ${m.title}：${String(m.detail||'').slice(0,600)}`)}
 if(character.lookups?.length){dynamic.push('',`使用者這次明確要求查找「${character.lookupQuery||''}」。以下是從你和使用者的完整對話紀錄中找到的相關段落，只在回答這則訊息時參考：`);character.lookups.forEach((l,i)=>dynamic.push(`〔片段 ${i+1}〕`,l.text))}
 else if(character.lookupQuery)dynamic.push('',`使用者這次要求查找「${character.lookupQuery}」，但完整對話紀錄中沒有找到相關段落；請如實說明找不到，不要編造。`);
 return {stable:stable.join('\n'),dynamic:dynamic.join('\n')};
}
export function systemPrompt(character,context){const p=systemParts(character,context);return p.dynamic?p.stable+'\n\n'+p.dynamic:p.stable}
export function chatMessages(context,character){
 const out=[];let total=0;
 const history=[...(context.messages||[])].reverse();
 for(const m of history){
  if(!m||typeof m.body!=='string'||!m.body.trim())continue;
  // simulated (Mock / synthetic) replies are test output, not what a member said; real models never see them.
  if(m.simulated)continue;
  let entry;
  if(m.author_type==='user')entry={role:'user',content:`【使用者】${m.body}`};
  else if(m.character_id===character.id)entry={role:'assistant',content:m.body};
  else{const n=context.memberNames?.[m.character_id]?.name||'成員';entry={role:'user',content:`【${n}】${m.body}`}}
  total+=entry.content.length;if(total>MAX_CONTEXT_CHARS&&out.length)break;
  out.unshift(entry);
 }
 // Merge consecutive same-role turns: several providers reject two "user"
 // messages in a row.
 const merged=[];for(const e of out){const last=merged.at(-1);if(last&&last.role===e.role)last.content+='\n\n'+e.content;else merged.push({...e})}
 while(merged.length&&merged[0].role!=='user')merged.shift();
 return [{role:'system',content:systemPrompt(character,context)},...merged];
}
// Flat transcript for CLIs that take a single prompt.
export function transcriptPrompt(context,character){
 const msgs=chatMessages(context,character).slice(1);
 const body=msgs.map(m=>m.role==='assistant'?`【${character.name}（你）】${m.content}`:m.content).join('\n\n');
 return `以下是房間目前的對話（由舊到新）。請以 ${character.name} 的身分接著回覆：看清楚每句話是誰說的，回應使用者，必要時也回應其他成員。只輸出回覆本身，不要加名字、冒號或任何標記。\n\n${body}`;
}
export const contextText=(context,character)=>chatMessages(context,character).map(m=>m.content).join('\n');
