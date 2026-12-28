'use strict'
// Exercise the same paneRead handler as the desktop. The repository below is
// synthetic; the numbers cover SQLite row materialization and snapshot work,
// not Electron IPC, window painting, or a real provider.
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const {performance} = require('node:perf_hooks')

function fixture(createHandoff) {
  const sql = new DatabaseSync(':memory:')
  sql.exec('CREATE TABLE history (conversation TEXT, seq INTEGER, sender TEXT, content TEXT, PRIMARY KEY(conversation,seq))')
  const write = sql.prepare('INSERT INTO history VALUES (?,?,?,?)')
  const read = sql.prepare('SELECT seq AS id,sender,content,seq AS createdAt FROM history WHERE conversation=? ORDER BY seq')
  const conversations = new Map()
  for (const id of ['main','side']) {
    conversations.set(id,{id,workspacePath:'fixture',mode:'direct',workerKind:'codex',model:'example',siteId:null,keyId:null})
    for (let i=1; i<=1000; i++) write.run(id,i,i%2?'user':'assistant',id+' #'+i+' '+('一段用于回归测试的本地历史记录。'.repeat(6)))
  }
  const calls = []
  const run = createHandoff({
    getRawDb:()=>sql, getConversation:id=>conversations.get(id),
    listMessages(id) {
      const rows = read.all(id)
      calls.push({id,count:rows.length})
      return rows
    }
  },{sendMessage:()=>assert.fail('paneRead must not dispatch')})
  const packet = {action:'paneRead',sourceId:'side',parentId:'main',repo:'fixture'}
  return {close:()=>sql.close(),async sample() {
    calls.length=0
    const start=performance.now()
    const data=await run(packet)
    const ms=performance.now()-start
    assert.equal(data.count,1000)
    assert.ok(data.stamp)
    assert.equal(data.messages.length,60)
    assert.deepEqual([data.messages[0].id,data.messages.at(-1).id],[941,1000])
    return {ms,order:calls.map(c=>c.id),rows:calls.reduce((s,c)=>s+c.count,0),
      visible:data.messages.length,replyBytes:Buffer.byteLength(JSON.stringify(data))}
  }}
}

async function measure(createHandoff) {
  const {sample,close}=fixture(createHandoff)
  try {
    const first=await sample()
    const {ms,...work}=first
    const elapsed=[]
    for(let i=0;i<30;i++){
      const {ms,...check}=await sample()
      assert.deepEqual(check,work)
      elapsed.push(ms)
    }
    const sorted=[...elapsed].sort((a,b)=>a-b)
    return {...work,firstMs:ms,medianMs:(sorted[14]+sorted[15])/2,p95Ms:sorted[28],samplesMs:elapsed}
  } finally {close()}
}
module.exports={measure}
if(require.main===module) measure(require('../src/handoff-store.cjs').createHandoff)
  .then(report=>console.log(JSON.stringify(report,null,2)))
  .catch(error=>{console.error(error);process.exitCode=1})
