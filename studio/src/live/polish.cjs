'use strict'
const fs=require('node:fs'),path=require('node:path'),{Worker}=require('node:worker_threads')
function work(action,params,flag){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,'polish-worker.cjs'),{workerData:{action,params,flag}})
  worker.once('message',msg=>msg.error?reject(Error(msg.error)):resolve(msg.data))
  worker.once('error',()=>reject(Error('本机后台工具启动失败，请核对构建')))
  worker.once('exit',()=>reject(Error('任务已中断，请重新预检')))
 })
}
const inside=(folder,child)=>{
 const relative=path.relative(folder,child)
 return relative!== '..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)
}
function ordinaryDirectory(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||/^[/\\]{2}/.test(dir))return false
 const full=path.resolve(dir)
 const parsed=path.parse(full),relative=path.relative(parsed.root,full)
 if(!relative)return false
 let current=parsed.root,real=fs.realpathSync.native(current)
 for(const part of relative.split(path.sep).filter(Boolean)){
  const next=path.join(current,part),st=fs.lstatSync(next)
  if(!st.isDirectory()||st.isSymbolicLink())return false
  const resolved=fs.realpathSync.native(next)
  if(path.relative(path.dirname(resolved),real))return false
  current=next;real=resolved
 }
 return real
}
function localDirectory(dir,home){
 const real=ordinaryDirectory(dir)
 if(!real)throw Error('请选择本机普通资料目录，请避开根目录和链接')
 const exclude=[home,fs.realpathSync.native(home),...(process.platform==='win32'?['D:\\Patter','D:\\Patter-Data']:[])]
 if(exclude.some(no=>inside(no,real)||inside(real,no)))throw Error('请先准备独立离线副本，避开现有安装和正在使用的资料')
 return real
}
function schemas(){
 const dev=path.basename(path.dirname(__dirname))==='src'
 const roots=dev?['../../runtime/out/main/db/p621Schema','../../extensions/out/main/db/p621Schema']:['../../db/p621Schema']
 return roots.flatMap(root=>{
  const dir=path.join(__dirname,root)
  return fs.readdirSync(dir).filter(n=>/^\d.*\.js$/.test(n)).map(n=>[n,require(path.join(dir,n)).id])
 }).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,id])=>id)
}
function createPolish(ctx){
 const {db,home,electron,engine}=ctx
 const recovery=engine('walCrashRecovery870')
 const watch=recovery.createLongSoakWatchdog({windowSize:120})
 const folders={base:'',incoming:''}
 let session,dbPath,timer,preview,receipt,busy=false,disposed=false,check
 let lastError='',cancelFlag
 async function background(action,params){
  cancelFlag=new Int32Array(new SharedArrayBuffer(4))
  try{return await work(action,params,cancelFlag)}finally{cancelFlag=null}
 }
 const sample=()=>{
  const m=process.memoryUsage()
  let walBytes=0
  try{walBytes=fs.statSync(dbPath+'-wal').size}catch{}
  return watch.recordSample({rssBytes:m.rss,heapUsedBytes:m.heapUsed,externalBytes:m.external,walBytes,
   activeHandles:process.getActiveResourcesInfo?.().length||0})
 }
 function start(){
  if(session||disposed)return
  dbPath=db.prepare('PRAGMA database_list').all().find(x=>x.name==='main')?.file
  if(!dbPath||!inside(home,dbPath))throw Error('未找到当前工作室的独立数据库')
  const firstBoot=!db.prepare('SELECT 1 FROM p870_crash_recovery_journal LIMIT 1').get()
  const r=recovery.recoverAfterUncleanShutdown({db,dbPath,firstBoot})
  db.prepare('INSERT INTO p870_crash_recovery_journal VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(r.id,r.bootSessionId,+r.uncleanShutdown,r.quickCheckResult,r.pendingOpsFound,0,r.opsRolledBack,r.walSizeBytes,+r.walCheckpointTriggered,r.recoveredAt)
  db.exec('DELETE FROM p870_crash_recovery_journal WHERE rowid NOT IN (SELECT rowid FROM p870_crash_recovery_journal ORDER BY rowid DESC LIMIT 60)')
  session={...r,firstBoot}
  sample()
  timer=setInterval(sample,15000)
  timer.unref?.()
 }
 function health(refresh){
  start()
  if(refresh){
   const ok=db.prepare('PRAGMA quick_check(1)').get().quick_check==='ok'
   check={ok,at:new Date().toISOString()}
  }
  return {session,check,samples:watch.getSamples(),count:watch.getReport().totalSamples,
   history:db.prepare('SELECT unclean_shutdown,quick_check_result,pending_ops_found,recovered_at FROM p870_crash_recovery_journal ORDER BY rowid DESC LIMIT 5').all()}
 }
 async function pick(options){
  const result=await electron.dialog.showOpenDialog(ctx.window(),options)
  if(disposed||result.canceled)return null
  return result.filePaths[0]||null
 }
 async function documentTool({action,body,query}){
  if(action==='file'){
   const file=await pick({title:'选择 UTF-8 文本或表格',properties:['openFile'],filters:[{name:'文档',extensions:['txt','md','tsv']}]})
   if(!file)return {canceled:true}
   const st=await fs.promises.lstat(file)
   if(!st.isFile()||!/\.(txt|md|tsv)$/i.test(file)||st.size>196608)throw Error('请选择不超过 192 KB 的文本、Markdown 或 TSV 文件')
   const content=await fs.promises.readFile(file)
   let text
   try{text=new TextDecoder('utf-8',{fatal:true}).decode(content)}catch{throw Error('请将文档另存为 UTF-8')}
   if(text.includes('\0'))throw Error('无法读取二进制文件')
   return {name:path.basename(file),body:text}
  }
  if(action==='state')return {history:db.prepare('SELECT phase,estimated_cents,actual_cents,updated_at,block_reason FROM p880_dispatch_execution_runs ORDER BY rowid DESC LIMIT 6').all()}
  if(action!=='find')throw Error('未知文档操作')
  if(typeof body!=='string'||!body.trim()||Buffer.byteLength(body)>196608)throw Error('请提供 192 KB 以内的正文')
  if(typeof query!=='string'||!query.trim()||query.length>120)throw Error('请输入 120 字以内的关键词')
  const guard=engine('liveDispatchGuard880').createLiveDispatchGuard({db,dailyCapCents:0})
  const {grantId}=guard.issueScopeGrant({workspaceRoot:home,maxSpendCents:0,allowedTools:['document.search']})
  try{
   const {runId}=guard.planDispatch({tools:['document.search'],estimatedCents:0})
   let error
   const result=await guard.executeDispatch({grantId,runId,executorFn:async()=>{
    try{return {actualCents:0,data:await work('find',{body,query})}}
    catch(e){error=e;throw Object.assign(e,{partialCents:0})}
   }})
   if(!result.ok)throw error||Error('当前授权范围不允许执行检索')
   return {...result.result.data,cost:result.actualCents}
  }finally{guard.revokeScopeGrant(grantId)}
 }
 async function merge({action,slot}){
  if(action==='state')return {folders:{...folders},busy,cancellable:!!cancelFlag,preview,receipt,lastError}
  if(action==='choose'&&['base','incoming'].includes(slot)){
   const dir=await pick({title:slot==='base'?'选择基础资料副本':'选择要并入的资料副本',properties:['openDirectory']})
   if(dir){folders[slot]=localDirectory(dir,home);preview=null;receipt=null}
   return {...folders}
  }
  if(action==='clear'){folders.base=folders.incoming='';preview=receipt=null;return {...folders}}
  if(!folders.base||!folders.incoming)throw Error('请先选择两份独立的资料')
  const params={prodDir:localDirectory(folders.base,home),previewDir:localDirectory(folders.incoming,home)}
  if(action==='plan'){
   preview=receipt=null
   preview=await background('plan',params)
   return preview
  }
  if(action!=='export'||!preview)throw Error('请重新预检')
  const parent=await pick({title:'选择用来存放新副本的空闲目录',properties:['openDirectory','createDirectory']})
  if(!parent)return {canceled:true}
  const expectedFingerprint=preview.fingerprint
  preview=null
  receipt=await background('export',{...params,parent:localDirectory(parent,home),expectedFingerprint})
  return receipt
 }
 async function run(p){
  if(disposed)throw Error('服务已关闭')
  if(p.round===23&&['state','check'].includes(p.action))return health(p.action==='check')
  if(p.round===26&&p.action==='state'){
   const schemaIds=schemas()
   const gate=engine('gaReleaseGate900').runL6GaReleaseGate({version:electron.app.getVersion(),schemaIds})
   const required=['p870_crash_recovery_journal','p880_dispatch_execution_runs','p890_migration_audit_runs','p900_ga_release_attestations']
   const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(x=>x.name)
   return {...gate,schemasOK:!gate.blockers.some(x=>x.startsWith('SCHEMA_')),tablesOK:required.every(x=>tables.includes(x))}
  }
  if(![24,25].includes(p.round))throw Error('未知操作')
  if(p.round===25&&p.action==='cancel'){
   if(cancelFlag)Atomics.store(cancelFlag,0,1)
   return {requested:!!cancelFlag}
  }
  const invoke=()=>p.round===25?merge(p):documentTool(p)
  if(p.action==='state')return invoke()
  if(busy)throw Error('已有任务在处理中，请稍候')
  busy=true
  if(p.round===25)lastError=''
  try{return await invoke()}
  catch(error){if(p.round===25)lastError=error.message;throw error}
  finally{busy=false}
 }
 function dispose(){
  if(disposed)return
  disposed=true
  clearInterval(timer)
  if(cancelFlag)Atomics.store(cancelFlag,0,1)
  if(session&&!busy)recovery.markCleanShutdown({dbPath})
 }
 return {run,start,dispose}
}
module.exports={createPolish}
