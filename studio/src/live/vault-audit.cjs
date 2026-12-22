'use strict'
const {createHash}=require('node:crypto')

// Match complianceExport840's wire format. Only operation metadata crosses
// this boundary. No repository, arguments, user text or exception details.
function createAudit({db,engine}){
 db.exec('CREATE TABLE IF NOT EXISTS p840_compliance_audit_chain(seq INTEGER PRIMARY KEY AUTOINCREMENT,event_type TEXT NOT NULL, actor_id TEXT NOT NULL,payload_redacted_json TEXT NOT NULL,prev_hash TEXT NOT NULL,entry_hash TEXT NOT NULL,created_at_ms INTEGER NOT NULL)')
 const last=db.prepare('SELECT seq,entry_hash FROM p840_compliance_audit_chain ORDER BY seq DESC LIMIT 1')
 const insert=db.prepare('INSERT INTO p840_compliance_audit_chain VALUES(?,?,?,?,?,?,?)')
 const select='SELECT seq,event_type AS eventType,actor_id AS actorId,payload_redacted_json AS payloadJson,prev_hash AS prevHash,entry_hash AS entryHash,created_at_ms AS createdAtMs FROM p840_compliance_audit_chain'
 const limitRows=db.prepare(select+' ORDER BY seq DESC LIMIT ?')
 const field=(action)=>typeof action==='string'&&/^[a-z][a-z0-9_.-]{0,62}$/i.test(action)&&!/(?:sk-|ghp_|token|secret|password|api[_-]?key)/i.test(action)?action:'unknown'
 function append(round,action,status){
  const prior=last.get()
  const prevHash=prior?.entry_hash||'0'.repeat(64),seq=(prior?.seq||0)+1
  const actor='studio',event=field(action),now=Date.now()
  const json=JSON.stringify({round:Number.isInteger(round)&&round>=1&&round<=22?round:0,status:status==='ok'?'ok':'error'})
  const hash=createHash('sha256').update([prevHash,seq,event,actor,json,now].join('|')).digest('hex')
  insert.run(seq,event,actor,json,prevHash,hash,now)
 }
 function recent(limit=20){
  return limitRows.all(Number.isInteger(limit)&&limit>0?Math.min(500,limit):20).map(row=>{
   let payload
   try{payload=JSON.parse(row.payloadJson)}catch{}
   return {round:Number.isInteger(payload?.round)?payload.round:0,action:field(row.eventType),status:payload?.status==='ok'?'ok':'error',at:new Date(row.createdAtMs).toISOString()}
  })
 }
 function verify(){
  const rows=db.prepare(select+' ORDER BY seq').all()
  try{
   for(const row of rows){
    row.payload=JSON.parse(row.payloadJson)
    const {round,status}=row.payload
    if(!Number.isInteger(round)||round<0||round>22||!['ok','error'].includes(status)||row.actorId!=='studio'||field(row.eventType)!==row.eventType||row.payloadJson!==JSON.stringify({round,status}))throw Error()
   }
   const verdict=engine('complianceExport840').createComplianceAuditLog().verifyChain(rows)
   const seq=db.prepare("SELECT seq FROM sqlite_sequence WHERE name='p840_compliance_audit_chain'").get()?.seq||0
   if(!verdict.ok||seq!==rows.length)return {ok:false,brokenAtSeq:verdict.brokenAtSeq||rows.length+1}
   return {...verdict,rows}
  }catch{return {ok:false}}
 }
 return {append,recent,verify}
}
module.exports={createAudit}
