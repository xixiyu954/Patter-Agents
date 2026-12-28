'use strict'
// Import the baseline's own capability table. The main process uses this
// same module for the actual history trim and wire payload.
const labels={off:'默认',low:'轻量',medium:'均衡',high:'深入',xhigh:'极高'}
const budgetLabel=k=>k===1000?'1M':k+'K'
const STORE='patter63.composer.preferences.v1'
function routeId(c){
 return JSON.stringify([c.workerKind,c.local?'local':'relay',c.siteId,c.groupId,c.groupName,c.agentId,c.model])
}
function profileFor(c,cap){
 // This adapter sends only the current prompt. It exposes neither CLI control.
 const managed=c.workerKind==='antigravity'
 const profile=cap.resolveModelCapabilityProfile(c.model,'api')
 const efforts=managed?[]:profile.supportedEfforts.filter(k=>Object.hasOwn(labels,k)&&!(c.local&&k==='off'))
 const budgets=managed?[]:profile.supportedContextBudgets.filter(k=>
  [32,128,200,256,1000].includes(k)&&k*1000<=profile.nativeContextTokens)
 return {managed,profile,efforts,budgets}
}
function readStore(storage){
 try{
  const pairs=JSON.parse(storage?.getItem(STORE)||'[]')
  if(!Array.isArray(pairs))return new Map()
  return new Map(pairs.slice(-256).filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string'&&pair[1]&&typeof pair[1]==='object'))
 }catch{return new Map()}
}
function defaultStorage(){try{return window.localStorage}catch{return null}}
function createComposer(cap=require('../runtime/out/shared/modelCapabilities.js'),storage=defaultStorage()){
 // Only explicit preference changes are persisted. Never save the temporary
 // adjustment made by the transport when switching to a more limited model.
 const saved=readStore(storage)
 const pending=new Map()
 const scope=(workspace,id,route)=>JSON.stringify([workspace||'',id,route])
 function put(key,values){
  saved.delete(key)
  saved.set(key,values)
  while(saved.size>256)saved.delete(saved.keys().next().value)
  try{
   if(!storage)return false
   storage.setItem(STORE,JSON.stringify([...saved]))
   return true
  }catch{return false}
 }
 // The initial IPC can be slower than an edit. Keep the edits scoped to the
 // channel on which they were made, even when boot restores another model.
 function hydrate(id,workspace){
  if(!id||!pending.size)return true
  let persisted=true
  for(const {route,repo,values} of pending.values()){
   const key=scope(repo||workspace,id,route)
   if(!put(key,{...saved.get(key),...values}))persisted=false
  }
  pending.clear()
  return persisted
 }
 function resolve({channel,workspace,id,record,effort,budget}){
  const route=routeId(channel)
  const {managed,profile,efforts,budgets}=profileFor(channel,cap)
  const key=scope(workspace,id||'',route)
  const savedValues=id?saved.get(key):null
  const early=pending.get(scope(workspace,'',route))||id&&pending.get(scope('','',route))
  const explicit={...savedValues,...early?.values}
  const match=record&&record.id===id&&(record.workspacePath||'')===(workspace||'')&&
    record.model===channel.model&&record.workerKind===channel.workerKind&&
    (channel.local||((record.siteId||'')===(channel.siteId||'')&&(record.keyId||'')===(channel.keyId||'')))
  const requestedEffort=efforts.includes(explicit.effort)?explicit.effort:
    match?record.reasoningEffort:!record?effort:profile.defaultEffort
  const requestedBudget=budgets.includes(explicit.budget)?explicit.budget:
    match?record.contextBudgetK:!record?budget:profile.defaultContextBudgetK
  const effective=cap.clampPolicyToProfile(profile,requestedEffort||profile.defaultEffort,requestedBudget||profile.defaultContextBudgetK)
  const allowed={effort:efforts,budget:budgets}
  return {
   key,managed,efforts,budgets,
   effort:managed?effort:efforts.includes(effective.reasoningEffort)?effective.reasoningEffort:efforts[0],
   budget:managed?budget:effective.contextBudgetK,
   save(field,value){
    if(!Object.hasOwn(allowed,field)||!allowed[field].includes(value))return false
    if(!id){
     const values={...pending.get(key)?.values,[field]:value}
     pending.set(key,{route,repo:workspace,values})
     return true
    }
    return put(key,{...saved.get(key),[field]:value})
   }
  }
 }
 return {resolve,hydrate}
}
function preselect(channel){
 return {...channel,previewOnly:true,keyId:null,callable:false,hint:'仅预选。配置密钥后，请重新选择通道。'}
}
module.exports={createComposer,profileFor,preselect,labels,budgetLabel}
