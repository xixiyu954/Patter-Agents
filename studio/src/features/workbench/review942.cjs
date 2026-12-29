'use strict'
const {handoffSections}=require('./reader.cjs')
const {captions,describe,openSteps}=require('./desk.cjs')
const shaPattern=/^[a-f0-9]{40}$/
function journal(data,query='',group='all'){
 const nodes=new Map((data.nodes||[]).map(n=>[n.Id,n]))
 const shots=new Map((data.history||[]).filter(h=>shaPattern.test(h.sha)).map(h=>[h.sha,h]))
 const rows=(data.events||[]).map(e=>{
  const k=e.Kind||'',node=nodes.get(e.NodeId),at=Date.parse(e.At)
  const match=k==='handoff'&&/ · ([a-f0-9]{40})$/.exec(e.Payload)
  const sha=match&&shots.has(match[1])?match[1]:null
  if(sha)shots.delete(sha)
  const group=k==='confirmed'||k==='revised'?'approval':k==='handoff'?'handoff':k.startsWith('message')?'message':k.startsWith('check_')?'evidence':'task'
  return {id:e.Id,at:Number.isFinite(at)?at:null,group,sha,node:e.NodeId,title:node?.Title,who:[e.From||node?.Agent,e.To].filter(Boolean).join(' → '),
   kind:k,label:captions[k]||k||'项目事件',text:k==='revised'?'交接单已退回修订':describe({...e,Payload:e.Payload||''})}
 })
 for(const [sha,item] of shots)rows.push({id:'snapshot-'+sha,at:null,group:'snapshot',label:'快照',sha,text:item.name||sha.slice(0,10)})
 const words=query.trim().toLowerCase().split(/\s+/)
 return rows.filter(e=>{
  if(group!=='all'&&(group==='snapshot'?!e.sha:e.group!==group))return false
  const ref=[e.node,e.title,e.who,e.label,e.text,e.sha].join(' ').toLowerCase()
  return words.every(w=>ref.includes(w))
 }).sort((a,b)=>(b.at??-Infinity)-(a.at??-Infinity))
}
function digest(data,draft={}){
 const n=data.active||{},incoming=data.phase==='review'||n.Status==='queued'
 const doc=incoming?data.frozenHandoff||'':draft.handoff??data.handoff
 const fields=handoffSections(doc)
 const last=data.lastCheck
 const checked=last?.NodeId===n.Id&&['check_passed','check_failed'].includes(last.Kind)
 const evidence=[...(n.Evidence||[]),...(!incoming&&draft.evidence?[draft.evidence]:[])]
 const summary=incoming?n.Summary||fields?.[0].value:draft.summary??(fields?.[0].value||n.Summary)
 const steps=incoming?n.Status==='queued'?n.NextSteps:openSteps(doc):draft.steps??openSteps(doc)
 const entry=(tag,value)=>tag+'　'+(String(Array.isArray(value)?value.join('\n'):value??'').trim()||'未提供')
 const flow=journal(data,'','handoff').find(e=>e.sha===data.snapshot&&e.sha)
 return [String(data.root||'').split(/[\\/]/).pop()+' · '+(data.branch||'未知分支'),
  entry('任务',[n.Id,n.Title||data.goal].filter(Boolean).join(' · ')),
  entry('接力',incoming?flow?.who||n.Agent:[n.Agent,draft.agent].filter(Boolean).join(' → ')),
  incoming?entry('冻结版本',data.snapshot):'交接预览 · 尚未冻结',
  data.reviewChanged?'记录已改变，须重新核对。':'',
  entry('进展',summary),!incoming&&draft.picks?.length?entry('本轮重点摘录',draft.picks.map(p=>p.text+(p.length>p.text.length?'…':''))):'',
  entry('改动文件',fields?.[1].value),entry('待解决',[n.Blocker,fields?.[2].value].filter(Boolean)),
  entry('下一步',steps),entry('验收依据（记录）',evidence),entry('本节点抽查',checked?captions[last.Kind]+' · '+last.Payload:'暂无可核对记录')].filter(Boolean).join('\n')
}
// Local lookup keys only. File versions are separately bound to host digests.
function fingerprint(text){
 let a=0x811c9dc5,b=0x9e3779b9
 for(let i=0;i<text.length;i++){
  const c=text.charCodeAt(i)
  a=Math.imul(a^c,0x01000193)
  b=Math.imul(b+c,0x85ebca77)^(b>>>13)
 }
 return text.length+'.'+(a>>>0).toString(36)+'.'+(b>>>0).toString(36)
}
function notebook(disk,project,file){
 const key='patter.relay.annotations.1.'+fingerprint(JSON.stringify([project.root.replaceAll('/','\\').toLowerCase(),project.branch,file]))
 function list(){
  const rows=JSON.parse(disk.getItem(key)??'[]')
  if(!Array.isArray(rows)||rows.some(n=>!n||typeof n.id!=='string'||typeof n.body!=='string'||typeof n.version!=='string'||typeof n.hash!=='string'||!Number.isSafeInteger(n.line)||!['+','-'].includes(n.sign)))throw Error('批注存储格式异常，已保留原记录。')
  return rows
 }
 function restore(n){
  const rows=list()
  if(rows.some(t=>t.id===n.id))return
  if(rows.length>=120)throw Error('这个文件已有 120 条批注，请先整理。')
  disk.setItem(key,JSON.stringify([n,...rows]))
 }
 function append(version,row,body){
  const message=body.trim()
  if(!message||message.length>1000)throw Error('请填写 1 至 1000 字的批注。')
  if(!/^[a-f0-9]{40}:.+/.test(version)||!['+','-'].includes(row.sign)||!Number.isSafeInteger(row.line)||row.line<1)throw Error('请重新选择变更行。')
  const n={id:crypto.randomUUID(),version,sign:row.sign,line:row.line,hash:fingerprint(row.text),body:message,at:Date.now()}
  restore(n)
  return n
 }
 function remove(note){disk.setItem(key,JSON.stringify(list().filter(n=>n.id!==note.id)))}
 return {list,restore,append,remove}
}
function anchor(note,version,rows){
 if(note.version.split(':',2).join(':')!==version.split(':',2).join(':'))return {kind:'stale'}
 let index=-1
 for(let i=0;i<rows.length;i++){
  const r=rows[i]
  if(r.sign!==note.sign||fingerprint(r.text)!==note.hash)continue
  if(note.version===version&&note.line===r.line)return {kind:'exact',index:i}
  if(index!==-1)return {kind:'stale'}
  index=i
 }
 return index===-1?{kind:'stale'}:{kind:'moved',index}
}
function pinSummary(d,checkedAt){
 const n=d.active
 const label=d.phase==='review'?'待审核':n?.Status==='queued'?'待接手':n?.Status==='blocked'?'接力阻塞':d.needsIntake?'待抽查':''
 return {root:d.root,branch:d.branch,label,visit:d.visit,checkedAt,id:n?.Id,title:n?.Title,agent:n?.Agent,pending:d.pendingCount}
}
module.exports={journal,digest,notebook,anchor,fingerprint,pinSummary}
