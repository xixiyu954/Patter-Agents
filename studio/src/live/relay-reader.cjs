'use strict'
// One child per confirmed project. After the initial open it accepts read-only
// requests for that root only. Each call reopens the repository and validates
// its view revision. No client, socket, disk cache or replay on failure.
const {spawn}=require('node:child_process')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
function createReader(dir,environment,options){
 let session
 const close=(child=session)=>{
  if(!child)return
  if(child===session)session=null
  clearTimeout(child.idle)
  child.cmd.stdin.destroy()
  if(child.cmd.exitCode===null&&!child.cmd.killed)child.cmd.kill()
  const pending=child.pending
  if(pending){child.pending=null;clearTimeout(pending.timer);pending.reject(Error('项目读取已停止，请重新读取。'))}
 }
 function start(root){
  const cmd=spawn(path.join(dir,'RelayHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','ignore'],shell:false,cwd:dir,env:{...environment(),PATTER_RELAY_READER:'1'}})
  const child=session={cmd,root,id:randomUUID(),reads:0}
  const fail=()=>close(child)
  cmd.on('error',fail);cmd.stdin.on('error',fail);cmd.stdout.on('error',fail)
  cmd.once('close',fail)
  cmd.stdout.on('data',buf=>{
   const req=child.pending
   if(!req||(req.size+=buf.length)>8*1024*1024)return fail()
   req.chunks.push(buf)
   if(buf.indexOf(10)<0)return
   let reply
   try{reply=JSON.parse(Buffer.concat(req.chunks).toString('utf8'))}catch{return fail()}
   child.pending=null;clearTimeout(req.timer)
   if(req.inspect&&reply.ok){
    child.reads++
    child.lastMs=Date.now()-req.at
   }
   child.id=randomUUID()
   if(reply.ok&&reply.data)req.resolve(reply.data)
   else req.reject(Error(reply.error||'未能读取快照。'))
   // Pending requests keep the process alive. Idle workers cannot hold up quit.
   child.idle=setTimeout(()=>close(child),30000)
   child.idle.unref()
   for(const stream of [cmd,cmd.stdin,cmd.stdout])stream.unref?.()
  })
  options.onReaderStart?.()
  return child
 }
 function request(packet,timeout){
  if(!['init','demo','status','snapshot','source','journal'].includes(packet.action))throw Error('读取动作无效。')
  if(session?.pending)throw Error('正在读取中。')
  if(session&&(packet.root!==session.root||['init','demo','status'].includes(packet.action)))close()
  const child=session||start(packet.root)
  clearTimeout(child.idle)
  for(const stream of [child.cmd,child.cmd.stdin,child.cmd.stdout])stream.ref?.()
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{
    child.pending=null
    close(child)
    reject(Error('本地接力工具响应超时，请刷新核对现场后重试。'))
   },timeout)
   child.id=randomUUID()
   child.pending={resolve,reject,timer,chunks:[],size:0,at:Date.now(),inspect:['source','snapshot','journal'].includes(packet.action)}
   child.cmd.stdin.write(JSON.stringify(packet)+'\n')
  })
 }
 function state(){
  if(!session)return null
  const {id,cmd,pending,reads,lastMs}=session
  return {id,pid:cmd.pid||null,reads,lastMs,state:pending?(pending.inspect?'reading':'opening'):'idle'}
 }
 function release(id){
  if(!session||id!==session.id||session.pending&&!session.pending.inspect)
   throw Error('读取状态已变化，请刷新后重试。')
  close()
 }
 return {request,close:()=>close(),service:{state,release}}
}
module.exports={createReader}