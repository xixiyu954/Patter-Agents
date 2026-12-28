'use strict'
const stale='原会话、工作区或交接内容已变化，请重新核对'
const expired='预览已使用或过期，请重新核对'
const uncertain='接力结果待核对，请查看关联会话，勿重复发送'

// Compare the fields the user approved, ignoring unrelated balance refreshes.
// The main process additionally checks the full transcript and credential.
function handoffKey({sourceId,sourceRevision,repo,route,body,rules}){
 const {id,workerKind,local,siteId,keyId,model,agentId}=route||{}
 return JSON.stringify([sourceId,sourceRevision,repo,id,workerKind,local,siteId,keyId,model,agentId,
  body.trim(),rules.map(r=>[r.id,r.revision,r.text])])
}

function createHandoffFlow({api,session,host,now=Date.now}){
 let current=null,submitting=null

 function release(item){
  if(!item?.token||item.reserving)return
  const token=item.token
  item.token=null
  void api.discard(token).catch(()=>{})
 }
 function discard(){
  const old=current
  current=null
  release(old)
 }
 function check(item){
  const live=host()
  if(current!==item||!live?.active(item.input)||handoffKey(live.input)!==item.key)throw Error(stale)
  if(item.expiresAt && now()>=item.expiresAt)throw Error(expired)
  return live
 }

 async function preview(input){
  if(submitting)throw Error('正在核对交接')
  discard()
  const item=current={input,key:handoffKey(input)}
  try{
   check(item)
   await api.verify(input.repo,input.rules)
   check(item)
   item.expiresAt=now()+300000
   const {token,...view}=await api.preview(input)
   item.token=token
   check(item)
   if(!token||view.body!==input.body.trim())throw Error(stale)
   return {...view,expiresAt:item.expiresAt}
  }catch(e){
   if(current===item)current=null
   release(item) // also dispose a preview that arrived after cancellation
   throw e
  }
 }

 async function commit(item){
  let owner,run,issue
  const {input}=item,edit=session.getEdit()
  try{
   check(item)
   await api.verify(input.repo,input.rules)
   owner=check(item)
   run=owner.begin(input)
   item.reserving=true
   let booking
   try{booking=await api.reserve(item.token,owner.draft)}
   catch(e){
    if(e.rejected)item.reserving=false
    throw e
   }
   check(item)
   const child=booking?.child
   if(!child?.id||child.id===input.sourceId||(child.workspacePath||'')!==input.repo)throw Error(stale)
   // Install synchronously. execute may send its first stream event before returning.
   owner.install(run,child)
   if(session.getEdit()===edit)session.setEdit(null)
   const result=await api.execute(item.token)
   if(result?.routeError!==null&&!result?.routeError?.code)throw Error(uncertain)
   return result
  }catch(e){
   if(!item.reserving)throw e
   issue=uncertain
   throw Object.assign(Error(issue),{reviewRequired:true})
  }finally{
   if(current===item)current=null
   release(item)
   if(run)await owner.finish(run,issue)
  }
 }

 function confirm(){
  if(submitting)return submitting
  if(!current?.token)return Promise.reject(Error(expired))
  submitting=commit(current).finally(()=>{submitting=null})
  return submitting
 }
 return {preview,confirm,discard}
}
module.exports={createHandoffFlow,handoffKey}
