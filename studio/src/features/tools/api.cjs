'use strict'
// Catalog panels have no gateway or room access. Scope comes from the host.
const tools=new Set([4,7,8,9,10,11,12,14,15,16,17,18,19,20,21,22,23,24,25,26,30])
function createToolCall(round,repo,bridge=window.patter){
 return async function call(action,params={}){
  if(!tools.has(round)||typeof action!=='string'||!action||Object.hasOwn(params,'scope'))throw Error('无效的工具请求')
  const response=await bridge.studioDesk({...params,domain:'live',round,action,repo})
  if(!response?.ok)throw Error(response?.error||'请求失败，请重试')
  return response.data
 }
}
module.exports={createToolCall}
