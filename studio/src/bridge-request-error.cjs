'use strict'
// Keep the service's diagnostics verbatim, including request IDs, units and
// line breaks. Only Electron's leading transport wrapper belongs to the UI.
const envelope=/^(?:Error:\s*)?Error invoking remote method (?:'[^'\r\n]+'|"[^"\r\n]+"):\s*(?:Error:\s*)?/
module.exports=function bridgeRequestError(error){
 const raw=error?.message??error
 let reason=typeof raw==='string'?raw.trim():''
 while(envelope.test(reason))reason=reason.replace(envelope,'')
 if(!reason||/^(?:Error:?\s*)?(?:\[object Object\]|undefined|null)?$/.test(reason))
  return '未收到具体错误详情，请核对当前通道后重试。'
 return reason
}
