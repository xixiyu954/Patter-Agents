'use strict'
const {createHash}=require('node:crypto')
const {win32,basename}=require('node:path')
const dev=basename(__dirname)==='src'
const root=dev?'../extensions/out/main/p621/':'./'
const {createLazyModuleLoader}=require(root+'perfHealth700')
function workspaceScope(repo){
 if(typeof repo!=='string'||!repo.trim()||repo.length>32000||repo.includes('\0')||!win32.isAbsolute(repo.trim()))throw Error('请先选择工作区')
 const dir=win32.normalize(repo.trim()).replace(/[\\/]+$/,'').toLowerCase()
 if(!dir)throw Error('请选择有效的项目文件夹')
 return createHash('sha256').update('workspace:'+dir).digest('hex').slice(0,32)
}
// Capture the previous run BEFORE Stage 6/7 normalizes queued/running
// workers to aborted/failed and persists the restored sessions. Never
// submit work here. A launch approval may already have been recorded.
const reviewKey='studio860.unfinished'
function recordInterrupted(db){
 if(db.getSetting(reviewKey,''))return
 let sessions
 try{sessions=JSON.parse(db.getSetting('stage67.fleetSessions','[]'))}catch{return}
 if(!Array.isArray(sessions))return
 if(sessions.slice(0,20).some(s=>s?.fleetId&&Array.isArray(s.workers)&&s.workers.some(
  w=>w?.status==='queued'||w?.status==='running'
 ))) db.setSetting(reviewKey,require('node:crypto').randomUUID())
}
function createDesk(database){
 const get=()=>{
  if(database.p621SchemaError)throw Error('本地数据库未准备好，请检查资料目录和迁移记录')
  return database.getRawDb()
 }
 const loader=createLazyModuleLoader({
  decisions:()=>require('./decisions-store.cjs').createDecisions(get()),
  library:()=>require('./library.cjs').createLibrary(get()),
  flows:()=>require('./flows.cjs').createFlows(get()),
  lab:()=>require('./lab.cjs').createLab(get())
 })
 return async function run(packet){
  if(!packet||typeof packet!=='object'||Array.isArray(packet)||Object.hasOwn(packet,'scope'))throw Error('请求格式不正确')
  const {domain,layer,repo,action,query,id,text,goal,kind,rows}=packet
  if(domain==='review'){
   // An opaque marker only. Never save a payload, grant, task text or repo.
   const key=reviewKey
   const current=database.getSetting(key,'')
   if(action==='peek')return {pending:!!current,id:current}
   if(action==='begin'){
    if(current)throw Error('上次审批结果待核对，请先返回草稿检查舰队')
    const id=require('node:crypto').randomUUID()
    database.setSetting(key,id)
    return {pending:true,id}
   }
   if(action!=='finish'||!current||id!==current)throw Error('审批状态发生变化，请重新核对')
   database.setSetting(key,'')
   return {pending:false,id:''}
  }
  if(domain==='lab')return loader.get(domain).run(packet)
  if(domain==='decisions'){
   // Drive-relative and current-drive paths do not identify a project.
   const dir=typeof repo==='string'?repo.trim().replaceAll('/','\\'):''
   if(layer!=='project'||!/^(?:[A-Za-z]:\\|\\\\(?![?.]\\)[^\\:]+\\[^\\:]+)/.test(dir))throw Error('请先选择完整的工作区路径')
   const project=workspaceScope(dir)
   return loader.get('decisions').run(project,packet)
  }
  if(!['flows','library'].includes(domain)||!['global','project'].includes(layer))throw Error('请明确选择资料范围')
  const scope=layer==='global'?'global':workspaceScope(repo)
  if(domain==='flows'&&repo&&layer!=='project')throw Error('请选择当前项目的工作流')
  return loader.get(domain).run({action,scope,query,id,text,goal,kind,rows,updatedAt:packet.updatedAt})
 }
}
module.exports={createDesk,workspaceScope,recordInterrupted}
