'use strict'

// One instance per renderer. The workspace snapshot is only an in-memory
// scope key. No project path or conversation identifier is added to the IPC.
function createRelayApi(bridge){
 const pending=new Map()
 async function request(action,params){
  const result=await bridge.studioDesk({...params,domain:'live',round:28,action})
  if(!result?.ok)throw Error(result?.error||'中转服务暂不可用')
  return result.data
 }
 function peek(scope){
  if(pending.has(scope))return pending.get(scope)
  const read=request('peek').finally(()=>{
   if(pending.get(scope)===read)pending.delete(scope)
  })
  pending.set(scope,read)
  return read
 }
 function write(action,params){
  // A reader arriving after a change must not join a pre-change snapshot.
  pending.clear()
  return request(action,params).finally(()=>pending.clear())
 }
 return {
  peek,
  state:(force=false)=>request('state',{force:force===true}),
  read:id=>request('read',{id}),
  preferences:patch=>write('preferences',{patch}),
  discard:id=>write('discard',{id}),
  export:(id,split,format)=>write('export',{id,split,format}),
  start:({model,siteId,keyId})=>write('start',{model,siteId,keyId}),
  stop:()=>write('stop'),
  copy:()=>write('copy'),
  rotate:()=>write('rotate'),
  clientAdd:({name,route,fallback,daily,rpm,concurrency,dailyTokens})=>
   write('clientAdd',{name,route,fallback,daily,rpm,concurrency,dailyTokens}),
  clientEdit:({id,daily,rpm,concurrency,dailyTokens})=>
   write('clientEdit',{id,daily,rpm,concurrency,dailyTokens}),
  clientCopy:id=>write('clientCopy',{id}),
  clientRotate:id=>write('clientRotate',{id}),
  clientRevoke:id=>write('clientRevoke',{id})
 }
}
const relayApi=createRelayApi({studioDesk:packet=>window.patter.studioDesk(packet)})
module.exports={createRelayApi,relayApi}
