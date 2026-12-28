'use strict'
// Keep the initial empty conversation and decode supported chat budgets.
// Existing conversation rows are never rewritten.
const assert=require('node:assert/strict')
function blankConversation(source,once){
 // A local or detached destination has an explicit null site. Preserve the
 // legacy fallback only for callers that did not specify such a destination.
 source=once(source,'input.siteId ?? "site-autocode"',
  'input.siteId === null && ["codex","antigravity","branch"].includes(input.workerKind) ? null : (input.siteId ?? "site-autocode")')
 // The chat protocol and model table permit 256K. Do not silently read
 // a saved 256K window back as 128K when restoring the conversation.
 source=once(source,'rawBudget === 200 || rawBudget === 1e3','rawBudget === 200 || rawBudget === 256 || rawBudget === 1e3')
 const marker='if (this.db.prepare("SELECT COUNT(*) as c FROM conversations").get().c === 0) {'
 const begin=source.indexOf(marker)
 const end=source.indexOf('\n\t\t}\n\t}\n\tinsertSiteRaw(s)',begin)
 assert.ok(begin!==-1&&begin===source.lastIndexOf(marker)&&end>begin,'Unexpected conversation seed')
 const seed=source.slice(begin,end)
 const start=seed.indexOf('\n\t\t\tthis.addMessage({')
 assert.equal((seed.match(/this\.addMessage\(\{/g)||[]).length,2)
 assert.equal((seed.match(/conversationId: "conv-welcome"/g)||[]).length,2)
 assert.ok(start>0&&seed.endsWith('});')&&seed.includes('快速上手 · 合奏与比价演示'))
 const clean=once(seed.slice(0,start),'"快速上手 · 合奏与比价演示"','"新会话"')
 return once(source,seed,once(clean,"'auto-edit', 1, 'idle'","'auto-edit', 0, 'idle'"))
}
module.exports={blankConversation}
