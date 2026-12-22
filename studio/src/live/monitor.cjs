'use strict'
const {Worker}=require('node:worker_threads')
const os=require('node:os')
// No external JS, file access or dynamic input in this workload. Limit the
// allocation, wall clock and child isolate. Only counters cross the port.
function workload(){
 const {workerData,parentPort}=require('node:worker_threads')
 const blocks=[]
 let cycles=0,elapsed=0,paused=false
 parentPort.on('message',v=>{paused=v==='pause'})
 const timer=setInterval(()=>{
  if(paused)return
  cycles++;elapsed+=125
  if(blocks.length<workerData.mb)blocks.push(Buffer.alloc(1024*1024,cycles%251+1))
  else blocks[cycles%blocks.length].fill(cycles%251)
  parentPort.postMessage({cycles,mb:blocks.length,elapsed})
  if(elapsed>=workerData.seconds*1000){clearInterval(timer);parentPort.close()}
 },125)
}
const round=v=>Math.round(v*10)/10
function createMonitor({engine,audit,db,sample:read=()=>{
 const {heapUsed,rss}=process.memoryUsage()
 return {heap:round(heapUsed/1048576),rss:round(rss/1048576)}
}}){
 const {createMemorySoakWatchdog}=engine('memorySoakWatchdog850')
 db?.exec('CREATE TABLE IF NOT EXISTS studio_live_watch(id INTEGER PRIMARY KEY CHECK(id=1),ceiling INTEGER NOT NULL)')
 let ceiling=db?.prepare('SELECT ceiling FROM studio_live_watch WHERE id=1').get()?.ceiling||512
 let history=[],alarm=false,guard,worker,timeout,job={status:'idle',mb:0,cycles:0},lastAt=0,closed=false
 function limit(mb){
  if(!Number.isInteger(mb)||mb<64||mb>4096)throw Error('堆内存上限须为 64 至 4096 MB 的整数')
  db?.prepare('INSERT OR REPLACE INTO studio_live_watch VALUES(1,?)').run(mb)
  ceiling=mb
  guard=createMemorySoakWatchdog({windowSize:12,maxHeapMb:mb,leakSlopeThresholdMb:Math.max(32,mb*.2)})
  alarm=false
  sample()
 }
 function sample(){
  const v=read()
  const nowMs=Math.max(lastAt,Date.now());lastAt=nowMs
  const row={...v,at:nowMs}
  history.push(row)
  if(history.length>90)history.shift()
  const state=guard.recordSample({heapUsedMb:v.heap,rssMb:v.rss,nowMs})
  alarm=state.state==='alarmed'
  if(state.triggered){
   if(worker)void stop('protected')
   audit(21,'heap-limit','error')
  }
  if(state.cleared)audit(21,'heap-normal','ok')
  if(worker&&os.freemem()<256*1048576)void stop('protected')
 }
 function state(){
  return {ceiling,alarm,active:!!worker,job:{...job},samples:history.slice(),free:Math.round(os.freemem()/1048576)}
 }
 function start({mb,seconds}){
  if(closed||worker)throw Error('请等待上次测试结束')
  if(![8,16,32].includes(mb)||!Number.isInteger(seconds)||seconds<2||seconds>60)throw Error('测试仅支持 8、16 或 32 MB，时长 2 至 60 秒')
  sample()
  if(alarm||os.freemem()<(mb+256)*1048576)throw Error('可用内存不足或存在告警，暂不启动')
  const current=new Worker('('+workload.toString()+')()', {eval:true,workerData:{mb,seconds},resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8}})
  worker=current
  job={seconds,target:mb,mb:0,cycles:0,elapsed:0,status:'running'}
  current.on('message',msg=>{if(worker===current)Object.assign(job,msg)})
  current.on('error',()=>{if(worker===current)void stop('failed')})
  current.once('exit',code=>{
   if(worker!==current)return
   worker=null;clearTimeout(timeout)
   job.status=code!==0||job.elapsed<seconds*1000?'failed':'complete'
   audit(21,'load-finish',job.status==='complete'?'ok':'error')
  })
  timeout=setTimeout(()=>{if(worker===current)void stop('timeout')},120000)
  timeout.unref()
  return state()
 }
 async function stop(reason='cancelled'){
  const current=worker
  if(current){
   clearTimeout(timeout);worker=null;job.status=reason
   await current.terminate().catch(()=>{})
  }
  return state()
 }
 function pause(){if(job.status!=='running'||!worker)throw Error('当前没有运行任务');worker.postMessage('pause');job.status='paused';return state()}
 function resume(){if(job.status!=='paused'||!worker)throw Error('任务未暂停');worker.postMessage('resume');job.status='running';return state()}
 limit(ceiling)
 const timer=setInterval(sample,2000);timer.unref()
 return {state,start,stop,pause,resume,sample,limit,dispose:()=>{closed=true;clearInterval(timer);return stop()}}
}
module.exports={createMonitor}
