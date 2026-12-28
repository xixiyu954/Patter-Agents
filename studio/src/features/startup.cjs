'use strict'
async function loadBootstrap(bridge,quick){
 if(quick===true&&bridge.studioDesk)return (await bridge.studioDesk({domain:'startup'}))?.data
 return bridge.bootstrap?.()
}
// Render the saved project first. The normal refresh also covers failure of the quick path.
function startBoot(load,onScanError){
 let active=true,pending=true
 const done=(async()=>{
  try{
   try{await load(true)}catch{/* The full refresh below is authoritative. */}
   if(active)await load(false)
  }catch{if(active)onScanError()}
  finally{pending=false}
 })()
 return {done,canPoll:()=>active&&!pending,dispose(){active=false}}
}
module.exports={loadBootstrap,startBoot}
