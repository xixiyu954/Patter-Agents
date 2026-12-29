'use strict'
const {pathKey,labels}=require('./view-model.cjs')
const {triage,openSteps,items}=require('./desk.cjs')
const states={
 running:['执行中','live'],completed:['已交付','ok'],failed:['失败','bad'],disconnected:['断联','bad'],offline:['离线','warn'],
 awaiting_review:['待审阅','warn'],waiting_user:['待确认','warn'],blocked:['阻塞','bad'],queued:['排队中','idle'],
 aborted:['已中止','idle'],pending:['待执行','idle'],merged:['已合并','ok'],discarded:['已放弃','idle']
}
function workerState(w){
 if(w.blockedBy?.length&&['pending','queued','blocked','waiting'].includes(w.status))return {label:'等待前置',tone:'warn'}
 const status=['merged','discarded'].includes(w.reviewStatus)?w.reviewStatus:w.status
 const [label,tone]=Object.hasOwn(states,status)?states[status]:['待确认','idle']
 return {label,tone}
}
function dependencies(session,worker){
 const blocking=new Set(worker?.blockedBy||[])
 return [...new Set([...(worker?.dependsOn||[]),...blocking])].map(id=>{
  const w=session.workers.find(item=>item.taskId===id||item.workerId===id)
  return {id,worker:w,title:w?.title||id,blocked:blocking.has(id)}
 })
}
function transferBrief(data,session,w){
 if(!w||!session?.repoRoot||!data?.owner||data.phase!=='working'||pathKey(data.root)!==pathKey(session.repoRoot))return null
 const brief=['舰队任务 · '+w.title,'记录状态 · '+workerState(w).label,
  w.branchName&&'任务分支 · '+w.branchName,Array.isArray(w.changedFiles)&&'涉及 '+w.changedFiles.length+' 个文件',
  '请先核对工作树和实际差异，确认是否已合入当前分支，再继续。'].filter(Boolean).join('\n')
 if(brief.length>4000||/[\u0000-\u001f]/.test(w.title+(w.branchName||''))||/api[_-]?key|password|secret|authorization|cookie|token\s*[:=]|bearer\s|sk-[a-z0-9_-]{16}|gh[pousr]_|github_pat_|PRIVATE KEY/i.test(brief))return null
 return brief
}
function snapshotsFor(data,id){
 const snapshots=new Set((data.history||[]).map(item=>item.sha)),index=new Map(data.nodes.map(n=>[n.Id,n]))
 const items=[]
 for(const event of data.events||[]){
  if(event.Kind!=='handoff')continue
  const sha=event.Payload.split(' · ').at(-1)
  if(!snapshots.has(sha))continue
  const incoming=event.To&&event.NodeId===id
  const outgoing=event.To&&index.get(event.NodeId)?.ParentId===id
  if(incoming||outgoing||(!event.To&&event.NodeId===id))items.push({sha,relation:incoming?'接手前':outgoing?'交出时':'冻结时'})
 }
 return items
}
function groupRows(rows,data){
 const groups=new Map()
 function add(path,relay=false,key='none'){
  const id=pathKey(path)||key
  if(!groups.has(id))groups.set(id,{id,path,relay,rows:[]})
  return groups.get(id)
 }
 if(data)add(data.root,true)
 for(const {session,workers} of rows)add(session.repoRoot,false,'unknown:'+session.fleetId).rows.push({session,workers})
 return Array.from(groups.values())
}
// Show facts belonging to this node only. A later branch can reuse its
// parent without having received the parent's handoff packet.
function branchNotes(data,n,children){
 const notes=[]
 const add=(label,text,alert=false)=>notes.push({label,text:text?.trim()||'未知',alert})
 const active=n.Id===data.active?.Id
 const next=Array.isArray(n.NextSteps)?n.NextSteps.join('\n'):''
 if(n.Status==='blocked')add('卡点',n.Blocker,true)
 else if(n.Blocker)add(n.Status==='queued'?'带入卡点':'原卡点',n.Blocker)
 if(active&&data.phase==='working'){
  if(data.handoffReady&&data.handoff){
   const remaining=openSteps(data.handoff)
   add('下一步',remaining||(items(data.handoff).length?'清单已全部勾选':''))
  }else if(next)add('接手项',next)
  else if(n.Status==='blocked')add('下一步','')
  else if(n.Summary)add('进展',n.Summary)
 }else if(n.Status==='queued')add('接手项',next)
 else if(n.Status==='passed'||n.Status==='handoff_wait'){
  const matches=children.filter(c=>c.Status!=='cancelled'&&c.NextSteps?.length)
  const target=matches.length===1?matches[0]:null
  add(n.Status==='passed'?'已交给':'待交给',target?.Agent?target.Agent+' · '+target.Id:'')
  if(!target&&n.Summary)add('交接',n.Summary)
 }else if(n.Status==='done'&&n.Evidence?.length)add('验收',n.Evidence.join('\n'))
 else if(n.Summary)add('进展',n.Summary)
 return notes
}
function projectTree(data,{folded=new Set(),term='',filter='all',focus,pathOnly=false}={}){
 const nodes=data?.nodes||[],byId=new Map(nodes.map(n=>[n.Id,n])),children=new Map(),roots=[]
 const active=data?.active?.Id
 for(const n of nodes){
  if(!byId.has(n.ParentId))roots.push(n)
  else{
   if(!children.has(n.ParentId))children.set(n.ParentId,[])
   children.get(n.ParentId).push(n)
  }
 }
 function pathTo(id){
  const seen=new Set(),path=[]
  while(byId.has(id)&&!seen.has(id)){
   seen.add(id)
   const n=byId.get(id)
   path.unshift(n)
   id=n.ParentId
  }
  return path
 }
 const path=pathTo(active),onPath=new Set(path.map(n=>n.Id)),detail=pathTo(focus||active)
 const scoped=pathOnly?new Set(detail.map(n=>n.Id)):null
 const q=term.trim().toLowerCase(),filtered=q||filter!=='all'||pathOnly,keep=new Set(),matches=new Set()
 const notes=new Map(nodes.map(n=>[n.Id,branchNotes(data,n,children.get(n.Id)||[])]))
 const needed=new Set((data?triage(data):[]).map(n=>n.Id))
 const state=n=>n.Id===active&&data.phase==='review'?'review':n.Status
 for(const n of nodes){
  if(scoped&&!scoped.has(n.Id))continue
  const s=state(n)
  const done=['done','passed','checkpoint','cancelled'].includes(s)
  if(filter==='review'&&!needed.has(n.Id)||filter==='active'&&done||filter==='done'&&!done)continue
  if(q&&![data.root,data.branch,n.Title,n.Summary,n.Blocker,n.Id,n.Agent,labels[s],...notes.get(n.Id).map(r=>r.text)].some(x=>x?.toLowerCase().includes(q)))continue
  matches.add(n.Id)
  for(const p of pathTo(n.Id))keep.add(p.Id)
 }
 const rows=[],seen=new Set()
 function visit(n,depth,hidden,lines,last){
  if(seen.has(n.Id))return 0
  seen.add(n.Id)
  if(!keep.has(n.Id))return 0
  const nested=(children.get(n.Id)||[]).filter(c=>keep.has(c.Id)&&!seen.has(c.Id))
  const s=state(n),closed=!filtered&&folded.has(n.Id)
  const progress=Number.isInteger(n.Progress)&&n.Progress>=0&&n.Progress<=100?n.Progress:null
  const row={node:n,progress,notes:notes.get(n.Id),depth,last,lines,onPath:onPath.has(n.Id),active:n.Id===active,closed,match:matches.has(n.Id),missing:!!n.ParentId&&!byId.has(n.ParentId),
   pending:data.pendingByNode?.[n.Id]||0,hidesActive:closed&&onPath.has(n.Id)&&n.Id!==active,hiddenPending:0,
   state:s,label:labels[s]||'待确认',tone:['done','passed','checkpoint'].includes(s)?'ok':s==='blocked'?'bad':s==='working'?'live':s==='cancelled'?'idle':'warn'}
  if(!hidden)rows.push(row)
  row.size=0
  nested.forEach((child,i)=>{
   const item=visit(child,depth+1,hidden||closed,[...lines,!last],i===nested.length-1)
   if(item){row.size+=item.size+1;row.hiddenPending+=item.pending+item.hiddenPending}
  })
  return row
 }
 for(const n of [...roots,...nodes])visit(n,0,false,[],true)
 return {rows,path,detail,matches,needed}
}
module.exports={projectTree,groupRows,workerState,dependencies,transferBrief,snapshotsFor}
