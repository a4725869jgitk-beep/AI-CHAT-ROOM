export const MAX_CONTEXT_CHARS=60000;

// Turns the stored room context into an OpenAI-style message list for ONE
// member. The member's own earlier replies become "assistant" turns; the
// owner and the other members are "user" turns labelled with who spoke, so a
// group conversation reads naturally to every model.
// Order matters for provider prompt caches: the parts that never change come
// first (rules, persona, imported two-week context), the parts that change now
// and then (approved memory) come after, and per-message lookups go last.
export const RULES='你正在「AI聊天室」的房間裡，和本 App 的擁有者（使用者）以及其他成員對話；怎麼稱呼使用者、說話的語氣，以你的人格設定為準。只代表你自己發言，不要替其他成員說話。\n訊息中以「【名字】」開頭的內容是其他成員說的話；沒有標記的是使用者說的話。回覆時直接說話，不要在開頭加名字、冒號或標記。';
export function systemParts(character,context){
 const stable=[RULES,'',`你是 ${character.marker||''} ${character.name}。`,character.persona||`你是${character.name}。`];
 if(character.recentContext)stable.push('','以下是你和使用者最近兩週的對話紀錄（由舊到新，供你掌握最近的說話習慣與近況；不要逐字重複）：',character.recentContext);
 const dynamic=[];const memory=(context.memory||[]).filter(m=>m&&m.title);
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
  if(m.author_type==='user')entry={role:'user',content:m.body};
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
 return `以下是房間目前的對話（由舊到新）。請以 ${character.name} 的身分回覆最後一則訊息。只輸出回覆本身，不要加名字、冒號或任何標記。\n\n${body}`;
}
export const contextText=(context,character)=>chatMessages(context,character).map(m=>m.content).join('\n');
