'use strict'
function createPaneApi(bridge=window.patter){
 async function call(action,{repo,parentId,sourceId},values){
  let result
  try{result=await bridge.studioDesk({domain:'handoff',action,sourceId,parentId,repo:repo||'',...values})}
  catch(e){
   // IPC can vanish after dispatch. Never offer an ambiguous send as an unsent draft.
   if(action==='paneSend')return {issue:'RESULT_UNKNOWN'}
   throw e
  }
  if(action==='paneSend'&&result?.ok!==false&&
   (result?.ok!==true||!Object.hasOwn(result.data??{},'issue')))return {issue:'RESULT_UNKNOWN'}
  if(!result?.ok)throw Error(result?.error||'读取失败，请重试')
  return result.data
 }
 return {
  create:(scope,title,route)=>call('paneCreate',scope,{title,route}),
  read:scope=>call('paneRead',scope),
  send:(scope,text,stamp)=>call('paneSend',scope,{text,stamp}),
  stop:id=>bridge.chat.abort(id),
  subscribe:listener=>bridge.onStream?.(listener)||(()=>{})
 }
}
module.exports={createPaneApi}
