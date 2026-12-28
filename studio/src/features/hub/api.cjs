'use strict'
const actions=new Set(['list','create','read','cancel','clone','archive','template','preview',
 'note','forgetNote','task','handover','prepare','infer','receipt','decline','alternative',
 'remove','assign','start','reset','submit','revise','accept'])
function createHubApi(repo,bridge=window.patter){
 return async function call(action,values={}){
  if(!actions.has(action)||Object.hasOwn(values,'scope'))throw Error('无效的协作操作')
  const r=await bridge.studioDesk({...values,domain:'live',round:27,repo,action})
  if(!r?.ok)throw Error(r?.error||'操作没有完成，请稍后重试')
  return r.data
 }
}
function createRoomVM(call){
 let generation=0,pending=null
 async function initial(previous){
  const current=++generation
  const items=await call('list')
  if(generation!==current)return null
  const room=items.find(x=>x.id===previous)||items.find(x=>!x.archived)
  const data=room?await call('read',{id:room.id}):null
  return generation===current?{items,data}:null
 }
 async function infer({id,token,task,rev}){
  if(pending)throw Error('正在生成，请先核对已有请求')
  const entry=pending={packet:{id,token,task,rev},cancelling:false}
  try{return await call('infer',entry.packet)}
  finally{if(pending===entry)pending=null}
 }
 async function cancel(){
  const entry=pending
  if(!entry||entry.cancelling)return
  entry.cancelling=true
  try{await call('cancel',entry.packet)}catch(e){entry.cancelling=false;throw e}
 }
 return {initial,infer,cancel,invalidate(){generation++}}
}
module.exports={createHubApi,createRoomVM}
