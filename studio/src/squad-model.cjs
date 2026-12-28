'use strict'
const {analyze}=require('./plan')
const budget=require('./fleet-budget.cjs')
const id=()=>crypto.randomUUID()
const KEY='patter.squad.v1'
function load(){
 const all=JSON.parse(localStorage.getItem(KEY)||'[]')
 if(!Array.isArray(all))throw Error('无法读取组队记录')
 return all
}
function save(group){
 const all=load()
 const i=all.findIndex(g=>g.id===group.id)
 if(i>=0&&all[i].version!==group.version)throw Error('计划版本已变化，请重新打开')
 if(all.some(g=>!g.archived&&g.id!==group.id&&g.items.some(it=>group.items.some(t=>t.id===it.id))))throw Error('已在其他组队中，请刷新')
 const next={...group,version:id()}
 if(i===-1)all.push(next)
 else all[i]=next
 localStorage.setItem(KEY,JSON.stringify(all))
 return next
}
function draft(tasks){
 if(!tasks.length||tasks.length>12||tasks.some(t=>t.status!=='todo'))throw Error('请选择 1 至 12 项待办')
 const repo=tasks[0].workspacePath||''
 if(tasks.some(t=>(t.workspacePath||'')!==repo))throw Error('只允许同一工作区内的任务组队')
 return {id:id(),repo,goal:'',hours:tasks.length/2,items:tasks.map((t,i)=>({
  id:t.id,uid:'board_'+(i+1),updated:t.updatedAt,minutes:30,engine:'native',deps:[],criterion:'',history:[]
 }))}
}
function inspect(group,tasks,sessions){
 const byId=new Map(tasks.map(t=>[t.id,t]))
 const rows=group.items.map(r=>{
  const task=byId.get(r.id)
  if(!task||task.updatedAt!==r.updated)throw Error('任务已变化或缺失，请刷新后重新规划')
  return {...r,task,title:task.title,prompt:task.description?.trim()||task.title,enabled:true,dependsOn:r.deps}
 })
 const {error,batches}=analyze(rows,group.goal)
 if(error)throw Error(error)
 const status=new Map()
 for(const ticket of batches.flat()){
  const r=rows.find(t=>t.id===ticket)
  const deps=r.deps.map(k=>status.get(k))
  const wait=deps.filter(d=>!d.accepted).map(d=>d.title)
  const worker=r.run&&sessions.find(s=>s.fleetId===r.run.fleetId)?.workers?.find(w=>w.taskId===r.run.taskId)
  const stamp=worker&&JSON.stringify([r.id,r.run.fleetId,worker.workerId,worker.taskId,worker.revisionNumber,worker.diffHash,
   worker.engine,worker.resolvedModelId||worker.modelId,worker.reviewStatus,worker.status,deps.map(d=>d.proof?.id)])
  const checkable=!wait.length&&!!worker&&['completed','awaiting_review'].includes(worker.status)&&
   !['discarded','acp_blocked'].includes(worker.reviewStatus)
  const accepted=checkable&&r.proof?.stamp===stamp
  const ready=!r.run&&!wait.length&&!r.pending
  const label=wait.length?'等待 '+wait.join('、'):r.pending?'需核对启动结果':ready?'可送审':accepted?'已验收':
   !worker?'未找到对应成员':checkable?(r.proof?'版本已变 · 请重审':'待验收'):
   ['queued','running'].includes(worker.status)?'执行中':'未通过 · 需处理'
  status.set(r.id,{...r,label,worker,stamp,checkable,accepted,ready})
 }
 return rows.map(r=>status.get(r.id))
}
function batch(group,tasks,sessions){
 return inspect(group,tasks,sessions).filter(r=>r.ready).map(r=>({
   id:r.uid,title:r.title.trim(),engine:r.engine,prompt:r.prompt+(r.criterion.trim()?'\n验收要求　'+r.criterion.trim():''),
   dependsOn:[],squad:{group:group.id,version:group.version,task:r.id,repo:group.repo,minutes:r.minutes??30,hours:group.hours??group.items.length/2,planned:budget.estimate(group).planned}
 }))
}
function revoke(group,key,reason){
 const r=group.items.find(t=>t.id===key)
 if(r.proof){r.history.push({...r.proof,reason});delete r.proof}
}
function accept(group,key,tasks,sessions,location,result){
 if(!location.trim()||!result.trim())throw Error('请填写验收证据位置与复核结果')
 const row=inspect(group,tasks,sessions).find(t=>t.id===key)
 if(!row?.checkable)throw Error('无可验收的当前版本，或前置任务仍未通过')
 const r=group.items.find(t=>t.id===key)
 revoke(group,key,'版本更新')
 r.proof={id:id(),stamp:row.stamp,worker:row.worker.workerId,revision:row.worker.revisionNumber,
  hash:row.worker.diffHash,location:location.trim(),result:result.trim(),at:Date.now()}
}
async function snapshot(bridge){
 const [data,fleet]=await Promise.all([bridge.tasks.list(),bridge.ecosystem.fleetList()])
 if(!Array.isArray(data?.tasks||data)||!Array.isArray(fleet?.sessions))throw Error('无法核对任务与舰队，请刷新后重试')
 return {tasks:data.tasks||data,sessions:fleet.sessions}
}
// Persist only the assignment IDs and verification data. Each approval
// can launch the current ready subset once. No automatic retry on IPC loss.
async function beforeLaunch(rows,payload,bridge){
 const meta=rows?.[0]?.squad
 if(!meta)return
 const {tasks,sessions}=await snapshot(bridge)
 const g=load().find(t=>t.id===meta.group&&!t.archived)
 if(!g||g.version!==meta.version)throw Error('组队已变化，请返回看板')
 if(g.repo&&g.repo!==payload.repoRoot)throw Error('工作区与组队计划不一致，请核对 Git 仓库')
 budget.validate(g)
 const now=batch(g,tasks,sessions)
 if(!now.length||now.length!==payload.tasks.length||now.some((r,i)=>r.id!==payload.tasks[i].id||
    r.title!==payload.tasks[i].title||!payload.tasks[i].prompt.endsWith('\n'+r.prompt.trim()))){
   throw Error('前置任务或分工已变化，请返回看板核对')
 }
 const pending=id()
 for(const t of payload.tasks)g.items.find(r=>r.uid===t.id).pending=pending
 return {group:save(g),pending}
}
async function launched(ticket,fleetId,payload,update){
 if(!ticket||!fleetId)return
 const {group:g,pending}=ticket
 const items=g.items.filter(t=>t.pending===pending)
 for(const r of items){
  r.run={fleetId,taskId:r.uid}
  r.engine=payload.tasks.find(t=>t.id===r.uid).engine
  delete r.pending
 }
 g.repo=payload.repoRoot
 let current=save(g)
 for(const item of items){
   const task=await update({id:item.id,status:'in_progress'})
   current.items.find(t=>t.id===item.id).updated=task.updatedAt
   current=save(current)
 }
}
function linked(fleetId){
 try{return load().some(g=>!g.archived&&g.items.some(r=>r.run?.fleetId===fleetId))}catch{return false}
}
module.exports={budget,load,save,draft,inspect,batch,accept,revoke,snapshot,beforeLaunch,launched,linked}
