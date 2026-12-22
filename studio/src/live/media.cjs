'use strict'
function createMedia(ctx){
 const units=new Map()
 const factories=new Map([
  [7,()=>require('./media-browser.cjs').createBrowser(ctx)],
  [10,()=>require('./media-speech.cjs').createSpeech(ctx)],
  [17,()=>require('./media-model.cjs').createModels(ctx)]
 ])
 let closed=false
 async function run(packet){
  if(closed||!factories.has(packet?.round))throw Error('这项工具不可用')
  if(!units.has(packet.round))units.set(packet.round,factories.get(packet.round)())
  return units.get(packet.round).run(packet)
 }
 async function dispose(){
  closed=true
  await Promise.allSettled(Array.from(units.values(),async unit=>unit.dispose()))
  units.clear()
 }
 return {run,dispose}
}
module.exports={createMedia}
