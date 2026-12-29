'use strict'
// Both the small HUD and the fleet use the same in-window controller. Nothing
// here is persisted, and a shortcut cannot silently select a project on disk.
const slots=new WeakMap()
function forSlot(slot){
 if(!slots.has(slot))slots.set(slot,{cache:{current:{}},target:'',open:null})
 return slots.get(slot)
}
function request(slot){
 if(!slot)return
 const r=forSlot(slot)
 if(r.open)r.open()
 else r.target='relay'
}
module.exports={forSlot,request}
