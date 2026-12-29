'use strict'
// Keep sampling in the host when the panel closes. Poll only for a visible
// view and let explicit commands supersede an in-flight status read.
function createJobsModel(call,update){
 let state=null,problem='',pending=false,closed=false,visible=true,timer,sequence=0
 const publish=()=>update({state,pending,problem})
 async function request(action='state'){
  const command=action!=='state'
  if(closed||pending||command&&(!state||problem))return
  clearTimeout(timer)
  const seq=++sequence
  if(command){pending=true;publish()}
  try{
   const result=await call(action,command&&action!=='start'?{jobId:action==='releaseReader'?state.reader?.id:state.jobId}:{})
   if(!closed&&seq===sequence){
    state=result
    problem=''
   }
  }catch(error){
   if(!closed&&seq===sequence)problem=error?.message||'诊断状态暂时不可用'
  }finally{
   if(!closed&&seq===sequence){
    pending=false
    publish()
    if(visible&&(state?.active||state?.reader)&&!problem)timer=setTimeout(()=>request(),state.active?600:2500)
   }
  }
 }
 return {request,visible(value){
  visible=value
  clearTimeout(timer)
  if(value)void request()
 },dispose(){closed=true;clearTimeout(timer)}}
}
module.exports={createJobsModel}
