'use strict'
// One app-owned, short-lived diagnostic. No command line, project paths,
// credentials, renderer-provided process IDs or user-selectable modules.
const path=require('node:path')
const os=require('node:os')
const {randomUUID}=require('node:crypto')
const target=20
const minimumFree=256*1048576
const mib=bytes=>Math.round(bytes/1048576*10)/10
const keys=new Set(['round','domain','action','repo','jobId'])

function createJobs({electron,audit,window,reader},free=os.freemem){
 let closed=false,current=null
 let job={jobId:null,status:'idle',samples:[],attempt:0}
 function state(){
  const {samples,status}=job
  return {...job,reader:reader?.state()||null,ownerPid:process.pid,pid:current?.child.pid||null,
   active:!!current,target,samples:samples.map(row=>({...row})),
   canResume:!current&&status!=='complete'&&samples.length>0&&samples.length<target}
 }
 function terminate(run,status){
  if(current!==run)return
  run.reason||=status
  job.status='stopping'
  // UtilityProcess.pid is unavailable until spawn. Keep the slot until exit,
  // including when a user cancels before the spawn notification arrives.
  if(!run.signalled&&run.child.pid){
   try{run.signalled=run.child.kill()}catch{}
  }
 }
 function finish(run,code){
  if(current!==run)return
  clearTimeout(run.timer)
  current=null
  const status=run.reason||(code===0&&job.samples.length===target?'complete':'failed')
  job.status=status
  if(!closed){
   try{audit?.(30,'job-'+status,['complete','cancelled'].includes(status)?'ok':'error')}
   catch{job.auditError=true}
  }
 }
 function receive(run,value){
  if(current!==run||run.reason)return
  const child=run.child
  const fail=()=>terminate(run,'failed')
  if(!child.pid||job.samples.length>=target)return fail()
  // A strictly alternating sequence of probe numbers and numeric results.
  // Reply only with the sequence number, or zero to acknowledge completion.
  if(!run.pending){
   if(value!==run.next)return fail()
   if(free()<minimumFree)return terminate(run,'protected')
   run.pending=true
   try{child.postMessage(value)}catch{fail()}
   return
  }
  if(!Array.isArray(value)||value.length!==3)return fail()
  const [n,ms,rss]=value
  if(n!==run.next||!Number.isFinite(ms)||ms<0||ms>30000||
     !Number.isSafeInteger(rss)||rss<=0)return fail()
  run.pending=false
  run.next++
  job.samples.push({at:Date.now(),pid:child.pid,rttMs:Math.round(ms*100)/100,
   mainMiB:mib(process.memoryUsage.rss()),childMiB:mib(rss)})
  if(job.samples.length===target){
   try{child.postMessage(0)}catch{fail()}
  }
 }
 function launch(resume){
  if(current)throw Error('请先等待当前进程退出')
  if(window&&!window()?.isVisible())throw Error('请从可见的工作室窗口手动启动诊断')
  if(free()<minimumFree)throw Error('可用内存不足 256 MiB，暂不启动诊断')
  const env={}
  for(const key of ['SystemRoot','WINDIR'])if(process.env[key])env[key]=process.env[key]
  const jobId=randomUUID()
  let child
  try{
   child=electron.utilityProcess.fork(path.join(__dirname,'job-worker.cjs'),[],{
    env,execArgv:[],cwd:path.dirname(process.execPath),stdio:'ignore',serviceName:'Patter · 本地诊断'
   })
  }catch{throw Error('诊断进程启动失败，请检查本机构建后重试')}
  job={jobId,status:'starting',attempt:resume?job.attempt+1:1,samples:resume?job.samples:[]}
  let release
  const done=new Promise(resolve=>{release=resolve})
  const run={child,done,next:1,pending:false}
  current=run
  child.once('spawn',()=>{
   if(current!==run)return
   if(run.reason)terminate(run,run.reason)
   else job.status='running'
  })
  child.on('message',value=>receive(run,value))
  child.on('error',()=>terminate(run,'failed'))
  child.once('exit',code=>{try{finish(run,code)}finally{release()}})
  // Stop before the child-side 24 s orphan guard to preserve the reason.
  run.timer=setTimeout(()=>terminate(run,'timeout'),20000)
  run.timer.unref?.()
  return state()
 }
 async function run(packet){
  if(closed)throw Error('本地诊断服务已关闭')
  if(packet?.round!==30||Object.keys(packet).some(key=>!keys.has(key))||
    packet.domain!==undefined&&packet.domain!=='live'||
    packet.repo!=null&&(typeof packet.repo!=='string'||packet.repo.length>32768))throw Error('无效的诊断请求')
  const {action,jobId}=packet
  if(action==='state'&&!Object.hasOwn(packet,'jobId'))return state()
  if(action==='releaseReader'&&reader&&typeof jobId==='string'){
   if(window&&!window()?.isVisible())throw Error('请在当前窗口确认读取状态。')
   reader.release(jobId)
   return state()
  }
  if(action==='start'&&!Object.hasOwn(packet,'jobId')&&!job.jobId)return launch(false)
  if(!jobId||jobId!==job.jobId)throw Error('诊断任务已变化，请刷新后重试')
  if(action==='cancel'&&current&&!current.reason){
   terminate(current,'cancelled')
   return state()
  }
  if(action==='restart'&&!current)return launch(false)
  if(action==='resume'&&state().canResume)return launch(true)
  throw Error('当前诊断不支持此操作，请刷新后重试')
 }
 function dispose(){
  closed=true
  const active=current
  if(active)terminate(active,'cancelled')
  return active?.done
 }
 return {run,dispose}
}
module.exports={createJobs}
