'use strict'
// Both the small HUD and the fleet use the same in-window controller. Nothing
// here is persisted, and a shortcut cannot silently select a project on disk.
const slots=new WeakMap()
function forSlot(slot){
 if(!slots.has(slot))slots.set(slot,{cache:{current:{}},target:'',open:null})
 return slots.get(slot)
}
function request(slot,focusCurrent=false,pins=false){
 if(!slot)return
 const r=forSlot(slot)
 if(r.open){r.open();if(pins)r.cache.current.vm?.viewPins?.()}
 else {r.target='relay';r.focusCurrent=focusCurrent;r.focusPins=pins}
}
// A passive hint from the last local read. Only the fleet can verify it.
function attention(slot,repo){
 const state=slots.get(slot)?.cache.current.vm?.read()
 if(!state?.data||state.busy||state.error||state.stale||state.watchError||state.confirm)return null
 const {data,workspace,checkedAt}=state
 const {pathKey}=require('./view-model.cjs')
 if(!Number.isFinite(checkedAt)||pathKey(repo)!==workspace||workspace&&pathKey(data.root)!==workspace)return null
 const others=(state.favorites||[]).map(root=>state.visits?.[pathKey(root)]).filter(v=>v&&pathKey(v.root)!==pathKey(data.root)&&(v.label||v.pending))
 if(others.length&&!data.demo)return {pins:true,label:'项目待办 '+(others.length+Number(data.phase==='review'||['queued','blocked'].includes(data.active?.Status)||!!data.pendingCount||!!data.needsIntake)),title:'项目待办 · 上次核对的常用项目 · '+others.map(v=>[v.root.split(/[\\/]/).at(-1),v.label||'待处理传话',new Date(v.checkedAt).toLocaleString('zh-CN')].join(' ')).join(' ／ ')}
 if(!data.active)return null
 const label=data.phase==='review'?'待审核':data.active.Status==='queued'?'待接手':data.active.Status==='blocked'?'接力阻塞':data.needsIntake?'待抽查':data.pendingCount?'待处理传话':''
 if(!label)return null
 const time=new Date(checkedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
 return {label,demo:!!data.demo,title:[data.demo?'Atlas 示例':'项目接力','上次查看 '+time,data.active.Id,label,'打开舰队核对'].join(' · ')}
}
module.exports={forSlot,request,attention}
