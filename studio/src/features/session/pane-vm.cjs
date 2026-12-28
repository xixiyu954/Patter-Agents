'use strict'
const {status}=require('../../handoff-model.cjs')
const browserClock={
 frame(fn){const id=requestAnimationFrame(fn);return ()=>cancelAnimationFrame(id)},
 timer(fn){const id=setTimeout(fn,2300);return ()=>clearTimeout(id)},
 visible:()=>!document.hidden
}
// A live assistant row is also checkpointed in the database. When a pane is
// reopened keep only one live copy, leaving the terminal read authoritative.
function resumeStream(task,snap){
 if(!task||!snap||!(snap.count>task.count))return {snap}
 const last=snap.messages.at(-1),reply=last?.sender==='assistant'?last:null
 const user=reply?snap.messages.at(-2):last
 if(user?.sender!=='user'||user.content!==task.prompt)return {snap}
 if(!reply||!snap.running||(task.messageId&&task.messageId!==reply.id))return {snap,pendingPrompt:''}
 task.messageId=reply.id
 if(reply.content.startsWith(task.partial))task.partial=reply.content
 return {snap:{...snap,messages:snap.messages.slice(0,-1)},pendingPrompt:'',partial:task.partial}
}
function createPaneVM({session,api,scope,clock=browserClock}){
 const id=scope.sourceId,slot=session.scope(scope.repo,id)
 const listeners=new Set()
 let active=false,epoch=0,sequence=0,composing=false,off,cancelTimer,cancelFrame
 const settled={busy:false,finishing:false,stopping:false,pendingPrompt:'',partial:''}
 let view={...settled,snap:null,text:slot.getDraft(),busy:!!slot.getTask(),reading:false,notice:''}
 const state=()=>view
 function update(patch){
  if(!active)return
  view={...view,...patch}
  for(const notify of listeners)notify()
 }
 function poll(){
  cancelTimer?.();cancelTimer=null
  if(active&&view.snap?.running&&!view.busy&&!view.stopping){
   cancelTimer=clock.timer(()=>clock.visible()?refresh():poll())
  }
 }
 function refresh(clear=false){
  if(!view.busy&&!view.stopping)return read(clear)
 }
 async function read(clear=false,finish=false){
  if(!active)return
  const current=++sequence
  cancelTimer?.();cancelTimer=null
  update({reading:true})
  let snap,failure
  try{
   snap=await api.read(scope)
  }catch(e){
   snap=null
   failure=e?.message||'读取失败，请重试'
  }
  if(!active||current!==sequence)return
  const notice=failure?[(finish||view.busy)&&view.notice,failure].filter(Boolean).join('。'):clear?'':view.notice
  update({...resumeStream(slot.getTask(),snap),notice,reading:false,...(finish?settled:{})})
  poll()
 }
 function onEvent(event){
  if(!active||event.conversationId!==id)return
  const task=slot.getTask()
  if(event.kind==='delta'){
   if(!task||(event.messageId&&task.messageId&&event.messageId!==task.messageId))return
   task.messageId??=event.messageId
   task.partial=(task.partial+String(event.textDelta||'')).slice(-50000)
   if(!cancelFrame)cancelFrame=clock.frame(()=>{
    cancelFrame=null
    if(task===slot.getTask())update({partial:task.partial})
   })
  }else if(!view.busy)refresh()
 }
 async function observe(task){
  const ticket=epoch
  update({busy:true,text:slot.getDraft(),notice:'',partial:task.partial,pendingPrompt:task.prompt,stopping:!!task.stop})
  if(task.stop)followStop(task,task.stop)
  const result=await task.done
  if(!active||ticket!==epoch)return
  cancelFrame?.();cancelFrame=null
  const notice=result.failure||(result.issue&&result.issue!=='CANCELLED'?
   (status[result.issue]||'回复需核对')+'，未自动重试':'')
  update({text:slot.getDraft(),notice,finishing:true,stopping:false,partial:task.partial})
  // Keep send locked through the matching post-send snapshot. Late earlier reads cannot unlock it.
  await read(false,true)
 }
 function send(){
  const {text,snap,busy}=view
  if(!active||busy||view.reading||view.stopping||composing||slot.getTask()||!text.trim()||!snap?.stamp||snap.running)return
  if(slot.getDraft()!==text){update({text:slot.getDraft()});return}
  const cleared=slot.setDraft('')
  const task={partial:'',prompt:text.trim(),count:snap.count??snap.messages.length}
  slot.setTask(task)
  sequence++
  task.done=(async()=>{
   try{
    const result=await api.send(scope,text,snap.stamp)||{}
    // Match direct send: only a confirmed routing miss is known unsent.
    // Partial, stopped and unknown runs are never staged for resubmission.
    if(result.issue==='NO_MATCHING_MODEL')slot.restoreDraft(text,cleared)
    return result
   }
   catch(e){
    slot.restoreDraft(text,cleared)
    return {failure:e?.message||'发送未完成，请先核对会话记录'}
   }finally{if(slot.getTask()===task)slot.setTask(null)}
  })()
  return observe(task)
 }
 async function followStop(task,receipt){
  const ticket=epoch
  const accepted=await receipt
  if(!accepted&&active&&epoch===ticket&&task===slot.getTask())update({stopping:false,notice:'停止失败，请核对'})
 }
 async function stop(){
  const task=slot.getTask()
  if(!active||view.stopping||view.finishing||(!task&&(!view.snap?.running||view.busy||view.reading)))return
  update({stopping:true,notice:''})
  if(task){
   // Share a pending stop with a reopened pane. Its acknowledgement is not a final reply.
   task.stop??=(async()=>api.stop(id))().then(()=>true,()=>{task.stop=null;return false})
   return followStop(task,task.stop)
  }
  // This run was already active on opening. Its final snapshot must be read explicitly.
  const ticket=epoch
  cancelTimer?.();cancelTimer=null
  try{await api.stop(id)}
  catch{
   if(active&&epoch===ticket){update({stopping:false,notice:'停止失败，请核对'});poll()}
   return
  }
  if(active&&epoch===ticket){update({stopping:false});await read()}
 }
 function dispose(){
  active=false;epoch++;sequence++;composing=false
  off?.();cancelTimer?.();cancelFrame?.()
  off=cancelTimer=cancelFrame=null
 }
 function start(){
  if(active)return dispose
  active=true
  off=api.subscribe(onEvent)
  const task=slot.getTask()
  update({...settled,snap:null,notice:'',text:slot.getDraft()})
  if(task)observe(task)
  read()
  return dispose
 }
 return {state,start,dispose,refresh,stop,send,
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
  compose(value){composing=value},
  input(text){if(active&&!view.busy){slot.setDraft(text);update({text})}}
 }
}
function createUsePane(React,api){
 return function usePane(session,repo,parentId,sourceId){
  const vm=React.useMemo(()=>createPaneVM({api,session,scope:{repo,parentId,sourceId}}),[session,repo,parentId,sourceId])
  const view=React.useSyncExternalStore(vm.subscribe,vm.state)
  React.useLayoutEffect(vm.start,[vm])
  return {...view,refresh:vm.refresh,send:vm.send,stop:vm.stop,input:vm.input,compose:vm.compose}
 }
}
module.exports={createPaneVM,createUsePane}
