'use strict'
const {listDecisions,verifyDecisions,subscribeDecisions}=require('../../decisions.cjs')

function createHandoffApi(bridge=window.patter){
 async function call(action,values){
  const reply=await bridge.studioDesk({...values,domain:'handoff',action})
  if(!reply?.ok){
   // An explicit refusal leaves a reservation unused. A lost reply does not tell us that.
   throw Object.assign(Error(reply?.error||'无法读取接力信息'),{rejected:reply?.ok===false})
  }
  return reply.data
 }
 return {
  hasDraft:sourceId=>call('hasDraft',{sourceId}),
  getDraft:sourceId=>call('getDraft',{sourceId}),
  clearDraft:sourceId=>call('clearDraft',{sourceId}),
  links:sourceId=>call('links',{sourceId}),
  snapshot:sourceId=>call('snapshot',{sourceId}),
  rules:listDecisions,verify:verifyDecisions,subscribe:subscribeDecisions,
  preview({sourceId,sourceRevision,repo,route,body,rules}){
   const {workerKind,model,siteId,keyId}=route
   return call('preview',{sourceId,sourceRevision,repo,body,route:{workerKind,model,siteId,keyId},
    rules:rules.map(({id,revision,text})=>({id,revision,text}))})
  },
  discard:token=>call('discard',{token}),
  reserve:(token,saveDraft)=>call('reserve',{token,saveDraft}),
  execute:token=>call('execute',{token})
 }
}
module.exports={createHandoffApi}
