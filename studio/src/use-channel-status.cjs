'use strict'
const {channelStatus}=require('./channel-status-model.cjs')
const {routePlatform,scope,quotaStore,project}=require('./cockpit-quota.cjs')
const {stamp}=require('./cockpit-accounts-model.cjs')

module.exports=({useEffect,useReducer})=>function useChannelStatus(p){
 const [,invalidate]=useReducer(n=>n+1,0)
 const key=scope(p),platform=key?routePlatform(p.channel):''
 useEffect(()=>quotaStore.subscribe(key,()=>invalidate()),[key])
 const now=Date.now(),base=channelStatus(p,now),memory=quotaStore.view(key)
 const {windows:rows,message,stale}=project(memory.data,now,stamp)
 const windows=p.channel?.local?rows:base.windows
 const changes=windows.map(w=>w.expires).concat(base.next).filter(t=>t>now)
 const next=changes.length?Math.min(...changes):null
 // A known reset or freshness boundary only. No polling or automatic IPC.
 useEffect(()=>{
  if(next==null)return
  const timer=setTimeout(invalidate,Math.max(1,next-Date.now()+1))
  return ()=>clearTimeout(timer)
 },[next])
 const sync=()=>{
  const siteId=p.channel?.siteId
  if(base.balance?.canSync&&siteId&&!p.channel.local)p.syncSite(siteId)
 }
 return {...base,windows,next,sync,
  observed:memory.data?stamp(memory.data.updatedAt):base.observed,
  cockpit:memory.data,cockpitStale:stale,cockpitBusy:memory.busy,cockpitError:memory.error||message,
  cockpitLabel:memory.label,cockpitManual:memory.manual,cockpitOptions:memory.options,cockpitSelected:memory.selected,
  cockpitPlatform:platform,loadCockpit:options=>quotaStore.load(key,platform,options)}
}
