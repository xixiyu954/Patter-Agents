'use strict'
const operations=new Map([
 ['library',new Set(['list','save','edit','remove'])],
 ['flows',new Set(['list','open','save','preview','remove'])]
])
function createDeskApi(bridge=window.patter){
 async function request(packet){
  const response=await bridge.studioDesk(packet)
  if(!response?.ok)throw Error(response?.error||'操作未完成，请重试')
  return response.data
 }
 return {
  quote:values=>request({...values,domain:'lab',action:'quote'}),
  inspect:id=>request({domain:'lab',action:'inspect',id}),
  async collection(domain,packet){
   if(!operations.get(domain)?.has(packet.action))throw Error('无效的资料操作')
   return request({...packet,domain})
  }
 }
}
// Search results may return in either order. A write invalidates outstanding reads,
// and leaving the collection revokes its callbacks but never resubmits a write.
function createCollectionVM(api,domain,repo){
 let generation=0,writing=false
 async function run(action,values,accept){
  const ticket=++generation
  try{
   const result=await api.collection(domain,{...values,repo,action})
   if(ticket===generation)accept(result)
  }catch(error){if(ticket===generation)throw error}
 }
 return {
  invalidate(){generation++},
  read(values,accept){if(!writing)return run('list',values,accept)},
  async perform(action,values,accept){
   if(writing)return
   writing=true
   try{await run(action,values,accept)}finally{writing=false}
  }
 }
}
module.exports={createDeskApi,createCollectionVM}
