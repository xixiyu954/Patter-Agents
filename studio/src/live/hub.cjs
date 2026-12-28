'use strict'
const {randomUUID}=require('node:crypto')
const {workspaceScope}=require('../desk.cjs')
const {teams,stage,clean,makeTask,batches,handoff,preview}=require('./hub-core.cjs')
const conflict=()=>Error('房间已有更新，请刷新后重试')
function createHub({db,model}){
 db.exec('CREATE TABLE IF NOT EXISTS studio_hub_rooms (id TEXT PRIMARY KEY, scope TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, title TEXT NOT NULL, archived INTEGER NOT NULL, body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS studio_hub_recent ON studio_hub_rooms(scope,updated DESC)')
 const tokens=new Map()
 let current=null,closed=false
 function read(scope,id){
  const row=typeof id==='string'&&db.prepare('SELECT body FROM studio_hub_rooms WHERE scope=? AND id=?').get(scope,id)
  if(!row)throw Error('当前工作区没有这个房间')
  return JSON.parse(row.body)
 }
 function save(scope,room,event,task){
  const updated=Date.now(),rev=room.rev+1
  const events=[{event,at:updated,task:task?.title||'',taskId:task?.id||''},...room.events.slice(0,149)]
  const data={...room,updated,events,rev}
  const json=JSON.stringify(data)
  if(json.length>1500000)throw Error('房间容量已满，可复用分工新建房间')
  const params=[rev,updated,room.title,+room.archived,json,scope,room.id]
  if(!room.rev)db.prepare('INSERT INTO studio_hub_rooms (rev,updated,title,archived,body,scope,id) VALUES (?,?,?,?,?,?,?)').run(...params)
  else if(!db.prepare('UPDATE studio_hub_rooms SET rev=?,updated=?,title=?,archived=?,body=? WHERE scope=? AND id=? AND rev=?').run(...params,room.rev).changes)throw conflict()
  return data
 }
 function create(scope,p,source){
  const template=source?source.template:p.template
  if(typeof template!=='string'||!Object.hasOwn(teams,template))throw Error('请先选择分工模板')
  const tasks=source?source.tasks.map(t=>makeTask(t.id,t)):teams[template].rows.map(([id,role,title,prompt,dependsOn])=>makeTask(id,{role,title,prompt,dependsOn,engine:'native'}))
  return save(scope,{id:randomUUID(),rev:0,archived:false,title:clean(p.title,80,'房间名'),goal:clean(p.goal,4000,'目标'),template,tasks,saved:false,notes:source&&p.notes===true?source.notes.filter(n=>!n.private):[],events:[]},source?'复用分工':'创建房间')
 }
 function deliver(room,task,p){
  const downstream=room.tasks.filter(t=>t.dependsOn.includes(task.id)).map(t=>t.id)
  const targets=p.targets===undefined?downstream:p.targets
  if(!Array.isArray(targets)||targets.length>12||targets.some(id=>!downstream.includes(id)||task.handover[id]))throw Error('请选择未交接的下游角色')
  if(p.action==='handover'&&!targets.length)throw Error('请选择接收人')
  const deadline=p.deadline||''
  if(deadline&&(typeof deadline!=='string'||!/^\d{4}-\d\d-\d\d$/.test(deadline)||!Number.isFinite(Date.parse(deadline))||new Date(deadline).toISOString().slice(0,10)!==deadline))throw Error('请检查交接期限')
  for(const id of targets)task.handover[id]={deadline,at:Date.now(),received:null,version:task.adopted}
  return targets.map(id=>room.tasks.find(t=>t.id===id).role).join('、')
 }
 function receive(room,task){
  for(const t of room.tasks){
   const sent=t.handover[task.id]
   if(sent&&!sent.received)sent.received=Date.now()
  }
 }
 function submit(task,text,source,hidden=false){
  if(task.results.length>=30)throw Error('已达 30 版，请从已有成果中采用')
  task.results.push({text:clean(text,20000,'成果'),at:Date.now(),source,role:task.role,private:hidden})
  task.status='review'
 }
 async function invoke(scope,room,task,p){
  if(!['ready','working'].includes(stage(room,task)))throw Error('请检查前置任务或先复核成果')
  if(task.results.length>=30)throw Error('已达 30 版')
  const info=await model({action:'state'})
  const {model:name,endpoint,protocol}=info
  if(!info.chosen){
   if(p.action==='prepare')return {chosen:false}
   throw Error('请先选择本机模型')
  }
  if(closed||read(scope,room.id).rev!==room.rev)throw conflict()
  const key=JSON.stringify([scope,room.id,room.rev,task.id,name,endpoint,protocol])
  if(p.action==='prepare'){
   const prompt=handoff(room,task,true,p.notes===true)
   if(prompt.length>8000)throw Error('提示词超过本机模型 8000 字限制，请精简材料或手动提交成果')
   const token=randomUUID()
   for(const [id,v] of tokens)if(v.expires<=Date.now()||v.key===key)tokens.delete(id)
   if(tokens.size>=24)tokens.delete(tokens.keys().next().value)
   tokens.set(token,{key,expires:Date.now()+180000,prompt})
   return {chosen:true,token,model:name,endpoint,protocol,prompt}
  }
  const auth=tokens.get(p.token)
  tokens.delete(p.token)
  if(!auth||auth.key!==key||auth.expires<=Date.now())throw Error('请求已变更或过期，请重新预览')
  if(current)throw Error('已有本机请求，请稍后重试')
  const active={scope,id:room.id,token:p.token,cancelled:false}
  current=active
  try{
   const result=await model({action:'infer',model:name,endpoint,protocol,prompt:auth.prompt})
   if(closed||active.cancelled)throw Error('已取消本机请求')
   receive(room,task)
   submit(task,result.text,'本机 · '+name)
   return save(scope,room,'本机生成成果',task)
  }finally{current=null}
 }
 async function run(p){
  if(closed)throw Error('协作中心已关闭')
  const scope=p.repo===''?'personal':workspaceScope(p.repo),action=p.action
  if(action==='list')return db.prepare("SELECT id,title,rev,archived,updated,json_extract(body,'$.saved') AS saved FROM studio_hub_rooms WHERE scope=? ORDER BY updated DESC,rowid DESC").all(scope).map(row=>({...row,archived:!!row.archived,saved:!!row.saved}))
  if(action==='create')return create(scope,p)
  const room=read(scope,p.id)
  if(action==='read')return room
  if(action==='cancel'&&current&&scope===current.scope&&current.id===p.id&&current.token===p.token){
   current.cancelled=true
   await model({action:'cancel'})
   return {cancelled:true}
  }
  if(room.rev!==p.rev)throw conflict()
  if(action==='clone')return create(scope,p,room)
  if(current?.id===room.id)throw Error('本机生成中，请等待或取消')
  if(action==='archive'&&typeof p.archived==='boolean'){
   room.archived=p.archived
   return save(scope,room,p.archived?'归档房间':'恢复房间')
  }
  if(room.archived)throw Error('请先恢复房间')
  if(action==='template'){
   room.saved=p.saved===true
   return save(scope,room,room.saved?'保存为模板':'移出模板')
  }
  if(action==='preview')return preview(room,p.notes===true)
  if(action==='note'){
   if(room.notes.length>=200)throw Error('已达 200 条笔记，请复用分工新建房间')
   if(p.target&&!room.tasks.some(t=>t.id===p.target))throw Error('指定角色已移除')
   room.notes.unshift({id:randomUUID(),private:p.private===true,target:p.target||'',text:clean(p.text,4000,'笔记'),at:Date.now()})
   return save(scope,room,'添加笔记')
  }
  if(action==='forgetNote'){
   const index=room.notes.findIndex(n=>n.id===p.note)
   if(index<0)throw conflict()
   room.notes.splice(index,1)
   return save(scope,room,'移除笔记')
  }
  const task=room.tasks.find(t=>t.id===p.task)
  if(action==='task'&&p.task==null){
   if(room.tasks.length>=12)throw Error('每个房间最多 12 项分工')
   const added=makeTask('t'+randomUUID().slice(0,8),p.row)
   room.tasks.push(added)
   batches(room)
   return save(scope,room,'新增分工',added)
  }
  if(task?.status==='done'&&action==='handover'){
   const roles=deliver(room,task,p)
   return save(scope,room,'交接给 '+roles,task)
  }
  if(!task||task.status==='done')throw Error('分工不存在或已锁定')
  const status=stage(room,task)
  if(action==='prepare'||action==='infer')return invoke(scope,room,task,p)
  if(['receipt','decline'].includes(action)&&task.status==='ready'){
   const sender=room.tasks.find(t=>t.id===p.from&&task.dependsOn.includes(t.id))
   const sent=sender?.handover[task.id]
   if(!sent||sent.received||sent.version!==sender.adopted)throw Error('请核对交接状态')
   if(action==='decline'){
    sender.returns.unshift({...sent,to:task.id,role:task.role,text:clean(p.text,1000,'拒收原因'),returned:Date.now()})
    sender.returns=sender.returns.slice(0,60)
    delete sender.handover[task.id]
    return save(scope,room,'拒收 '+sender.role+' V'+sent.version,task)
   }
   sent.received=Date.now()
   return save(scope,room,'签收 '+sender.role+' V'+sent.version,task)
  }
  if(action==='alternative'&&status==='review'){
   if(task.results.some(x=>x.text===p.text?.trim()))throw Error('这份成果已经保存')
   submit(task,p.text,'冲突后另存',p.private===true)
   return save(scope,room,'另存冲突稿',task)
  }
  if(action==='remove'||action==='task'){
   if(task.results.length||task.status!=='ready')throw Error('已开始的分工不能改写')
   if(action==='remove'){
    if(room.notes.some(n=>n.target===task.id))throw Error('此角色仍有关联笔记，请先处理笔记')
    if(room.tasks.some(t=>t.dependsOn.includes(task.id)))throw Error('后续分工依赖此项，请先解除依赖')
    room.tasks.splice(room.tasks.indexOf(task),1)
   }else Object.assign(task,makeTask(task.id,p.row))
   for(const t of room.tasks)if(action==='remove'||!task.dependsOn.includes(t.id))delete t.handover[task.id]
   batches(room)
   return save(scope,room,action==='remove'?'移除分工':'编辑分工',task)
  }
  if(action==='assign'&&status!=='review'){
   const changed=makeTask(task.id,{...task,role:p.role,engine:p.engine})
   task.role=changed.role
   task.engine=changed.engine
   return save(scope,room,'调整角色',task)
  }
  if(status==='waiting')throw Error('请先采用前置分工的成果')
  if(action==='start'&&status==='ready'){
   receive(room,task)
   task.status='working'
   return save(scope,room,'开始分工',task)
  }
  if(action==='reset'&&status==='working'&&!task.results.length){
   task.status='ready'
   return save(scope,room,'撤回开始',task)
  }
  if(action==='submit'&&['ready','working'].includes(status)){
   receive(room,task)
   submit(task,p.text,'手动录入',p.private===true)
   return save(scope,room,'提交成果',task)
  }
  if(action==='revise'&&status==='review'){
   if(task.results.length>=30)throw Error('已达 30 版，请从已有成果中采用')
   task.results.at(-1).feedback=clean(p.text,2000,'修改意见')
   task.status='working'
   return save(scope,room,'退回修改',task)
  }
  if(action==='accept'&&['review','working'].includes(status)){
   if(!Number.isInteger(p.version)||p.version<1||p.version>task.results.length)throw Error('请选择有效版本')
   task.status='done'
   task.adopted=p.version
   const roles=deliver(room,task,p)
   return save(scope,room,'采用 V'+p.version+(roles?' · 交接给 '+roles:''),task)
  }
  throw Error('当前分工状态不支持该操作')
 }
 function dispose(){closed=true;tokens.clear()}
 return {run,dispose}
}
module.exports={createHub}
