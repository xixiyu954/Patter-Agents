'use strict'
const {randomUUID}=require('node:crypto')
const {basename}=require('node:path')
const {redactSecrets}=require((basename(__dirname)==='src'?'../extensions/out/main/p621/':'./')+'memoryService640.js')
const MAX_BATCH=50
const changed='项目规则已变更或失效，请重新选择'
const stale='来源记忆已更改或删除，请核对最新原文'
function content(value,max,label,required=true){
 if(typeof value!=='string'||value.length>max||value.includes('\0')||!value.isWellFormed())throw Error(label+'最多 '+max+' 个字符')
 const result=redactSecrets(value.trim())
 if(!result&&required)throw Error('请填写'+label)
 if(result.length>max)throw Error('请缩短'+label)
 return result
}
function identifier(id){
 if(typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) throw Error('记录编号无效')
 return id
}
function start(offset=0){
 if(!Number.isSafeInteger(offset)||offset<0)throw Error('请重新加载列表')
 return offset
}
function createDecisions(db){
 // Append-only, strictly project scoped. Ordinary library search and global
 // memory injection must never see withdrawn or unselected decision text.
 db.exec('CREATE TABLE IF NOT EXISTS studio_project_decisions ('+
  'scope TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL,'+
  'memoId TEXT, memoUpdatedAt INTEGER, revoked INTEGER NOT NULL, updatedAt INTEGER NOT NULL,'+
  'PRIMARY KEY(scope,id,revision))')
 const dbrow="d.id,d.revision,d.text,d.source,d.memoId,d.memoUpdatedAt,d.updatedAt,"+
  "CASE WHEN d.revoked=1 THEN 'revoked' WHEN d.memoId IS NOT NULL AND NOT EXISTS ("+
  "SELECT 1 FROM agent_memories m WHERE m.id=d.memoId AND m.namespace=d.scope AND m.scope_agent='studio' AND m.updated_at=d.memoUpdatedAt"+
  ") THEN 'stale' ELSE 'active' END AS state"
 const latest=db.prepare('SELECT '+dbrow+' FROM studio_project_decisions d WHERE d.scope=? AND d.id=? ORDER BY d.revision DESC LIMIT 1')
 const listing=db.prepare('WITH current AS (SELECT '+dbrow+',d.rowid AS seq FROM studio_project_decisions d WHERE d.scope=? AND NOT EXISTS ('+
  'SELECT 1 FROM studio_project_decisions newer WHERE newer.scope=d.scope AND newer.id=d.id AND newer.revision>d.revision)) '+
  "SELECT *,count(*) OVER () AS total FROM current WHERE (?='all' OR state=?) AND (instr(lower(text),lower(?))>0 OR instr(lower(source),lower(?))>0) "+
  'ORDER BY seq DESC LIMIT ? OFFSET ?')
 const history=db.prepare('SELECT '+dbrow+',count(*) OVER () AS total FROM studio_project_decisions d WHERE d.scope=? AND d.id=? ORDER BY d.revision DESC LIMIT ? OFFSET ?')
 const add=db.prepare('INSERT INTO studio_project_decisions(scope,id,revision,text,source,memoId,memoUpdatedAt,revoked,updatedAt) VALUES(?,?,?,?,?,?,?,?,?)')
 const origin=db.prepare("SELECT summary AS text FROM agent_memories WHERE namespace=? AND scope_agent='studio' AND id=? AND updated_at=?")
 const select=(scope,id)=>{
  const record=latest.get(scope,identifier(id))
  if(!record)throw Error(changed)
  return {...record}
 }
 const linked=(scope,memoId,memoUpdatedAt)=>{
  if(!Number.isSafeInteger(memoUpdatedAt))throw Error(stale)
  const note=origin.get(scope,identifier(memoId),memoUpdatedAt)
  if(!note)throw Error(stale)
  return {text:note.text}
 }
 const page=rows=>({items:rows.map(({total,seq,...r})=>r),total:rows[0]?.total||0})
 function run(scope,p){
  if(typeof scope!=='string'||!/^[a-f0-9]{32}$/.test(scope))throw Error('请先选择工作区')
  if(p.action==='list'){
   const q=content(p.query??'',128,'搜索词',false)
   const filter=p.filter??'active'
   if(!['active','all'].includes(filter))throw Error('请选择规则状态')
   return page(listing.all(scope,filter,filter,q,q,MAX_BATCH,start(p.offset)))
  }
  if(p.action==='history'){
   const r=select(scope,p.id)
   return page(history.all(scope,r.id,MAX_BATCH,start(p.offset)))
  }
  if(p.action==='origin'){
   const r=select(scope,p.id)
   return linked(scope,r.memoId,r.memoUpdatedAt)
  }
  if(p.action==='verify'){
   const ids=new Set()
   if(!Array.isArray(p.rows)||p.rows.length>MAX_BATCH)throw Error('每次最多引用 50 条项目规则')
   for(const item of p.rows){
    const r=select(scope,item?.id)
    if(ids.has(r.id)||r.state!=='active'||r.revision!==item.revision||r.text!==item.text)throw Error(changed)
    ids.add(r.id)
   }
   return true
  }
  if(!['save','edit','revoke'].includes(p.action))throw Error('未知的项目规则操作')
  const prior=p.action==='save'?null:select(scope,p.id)
  const revoke=p.action==='revoke'
  if(prior&&(prior.revision!==p.revision||revoke&&prior.state==='revoked'))throw Error(changed)
  const draft=revoke?prior:p
  const text=content(draft.text,480,'规则正文')
  const source=content(draft.source,160,'来源')
  const memoId=draft.memoId??null
  const memoUpdatedAt=draft.memoUpdatedAt??null
  if(!revoke&&(memoId!==null||memoUpdatedAt!==null))linked(scope,memoId,memoUpdatedAt)
  if(prior?.state==='active'&&!revoke&&prior.text===text&&prior.source===source&&prior.memoId===memoId&&prior.memoUpdatedAt===memoUpdatedAt)throw Error('内容未变化，无需新版本')
  const id=prior?.id??randomUUID()
  // No await between comparison and the single atomic append. A second
  // writer of the same revision also fails the composite primary key.
  add.run(scope,id,(prior?.revision??0)+1,text,source,memoId,memoUpdatedAt,revoke?1:0,Math.max(Date.now(),(prior?.updatedAt??0)+1))
  return select(scope,id)
 }
 return {run}
}
module.exports={createDecisions}

