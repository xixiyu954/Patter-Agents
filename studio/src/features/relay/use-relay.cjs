'use strict'
const {relayApi}=require('./api.cjs')
const {keepRows}=require('../../workspace-model.cjs')
const {jobStatus}=require('../../cabin-model.cjs')

function watchVisible(refresh,ms,doc=document,clock=window){
 const inspect=()=>{if(!doc.hidden)refresh()}
 const timer=clock.setInterval(inspect,ms)
 doc.addEventListener('visibilitychange',inspect)
 return ()=>{
  clock.clearInterval(timer)
  doc.removeEventListener('visibilitychange',inspect)
 }
}

function subscribePeek(api,work,receive){
 let active=true
 api.peek(work).then(data=>{if(active)receive(data)},()=>{})
 return ()=>{active=false}
}

function relayStatus({latest,active,gateway},work){
 const ack=work?.view?.ack
 const issue=latest&&!work?.used?.has(latest.id)&&(latest.id!==ack?.id||latest.updated>ack.updated)
 return active?'转发中':issue?'有中断记录':gateway?'网关运行中':''
}

function commandRecords({records=[]}){
 return records.map(x=>{
  const time=new Date(x.started).toLocaleString('zh-CN',{hour12:false})
  return {id:'record:'+x.id,label:x.model,terms:[jobStatus(x),time,x.protocol,x.source==='gateway'?'外部':'工作室'].join(' '),
   detail:[jobStatus(x),time,x.retain?'已保存 '+x.chars+' 字':'仅记录状态'].join(' · '),section:'本机记录',n:'history'}
 })
}

// A list response and a detail response have different lifetimes. Selecting
// another row cancels the detail, without throwing away an updated list.
function createRelayController(api,view,apply){
 let page=view.page||'routes',data=null,record=null
 let active=true,locked=false,timer
 let listVersion=0,detailVersion=0,updating=0,reading=0
 const emit=patch=>{if(active)apply(patch)}
 let errorSource=''
 function fail(error,source='action'){
  if(source!=='action'&&errorSource==='action')return
  errorSource=error?source:''
  emit({error})
 }
 function recover(source,patch){
  if(errorSource!==source)return emit(patch)
  errorSource=''
  emit({...patch,error:''})
 }
 const notify=msg=>emit({msg})
 const show=modal=>emit({modal})
 function tell(msg){
  if(!active)return
  clearTimeout(timer)
  notify(msg)
  timer=setTimeout(()=>notify(''),2500)
 }
 function invalidate(){
  listVersion++;detailVersion++
  updating=reading=0
 }
 function setPage(next){
  if(page!==next)invalidate()
  page=next
  errorSource=''
  emit({page,error:'',saved:null})
 }
 function clearRecord(){
  detailVersion++;reading=0
  view.recordId=''
  record=null
  recover('detail',{record,saved:null})
 }
 async function detail(id){
  const token=++detailVersion
  reading=token
  try{
   const next=await api.read(id)
   if(active&&token===detailVersion&&page==='history'&&view.recordId===id&&next.id===id){
    record=next
    recover('detail',{record})
   }
  }catch(e){
   if(active&&token===detailVersion)fail(e.message,'detail')
  }finally{
   if(reading===token)reading=0
  }
 }
 function load(id){
  if(!active||page!=='history')return
  const changed=view.recordId!==id
  if(changed)record=null
  view.recordId=id
  if(changed)recover('detail',{record,saved:null})
  else emit({record,saved:null})
  return detail(id)
 }
 async function update(force=false){
  if(!active||updating&&!force)return false
  if(force)invalidate()
  const token=++listVersion,selection=detailVersion
  updating=token
  try{
   const next=await api.state(force)
   if(!active||token!==listVersion)return false
   const prefs=data&&JSON.stringify(data.prefs)===JSON.stringify(next.prefs)?data.prefs:next.prefs
   data={...next,items:keepRows(data?.items||[],next.items),prefs}
   recover('list',{data})
   if(page==='history'&&view.recordId&&selection===detailVersion){
    const row=next.items.find(x=>x.id===view.recordId)
    if(!row)clearRecord()
    else if(!reading&&(row.id!==record?.id||row.updated!==record.updated||row.state!==record.state||row.chars!==record.chars)){
     await detail(row.id)
    }
   }
   return active&&token===listVersion
  }catch(e){
   if(active&&token===listVersion)fail(e.message,'list')
   return false
  }finally{
   if(updating===token)updating=0
  }
 }
 async function perform(kind,action){
  if(!active||locked)return
  locked=true
  errorSource=''
  emit({busy:kind,error:''})
  try{await action()}
  catch(e){fail(e.message||'请稍后重试')}
  finally{locked=false;emit({busy:''})}
 }
 function commit(kind,action,message,id){
  return perform(kind,async()=>{
   const result=await action()
   if(!active)return
   if(kind==='discard'&&view.recordId===id)clearRecord()
   if(kind==='export'&&view.recordId===id&&!result.cancelled)emit({saved:result})
   if(message)tell(message)
   show('')
   await update(true)
  })
 }
 return {
  activate(){active=true},
  dispose(){active=false;invalidate();clearTimeout(timer)},
  locked:()=>locked,perform,update,load,setPage,show,fail,notify,
  modify:patch=>commit('preferences',()=>api.preferences(patch)),
  save:(id,split,format)=>commit('export',()=>api.export(id,split,format),'',id),
  discard:id=>commit('discard',()=>api.discard(id),'',id),
  start:route=>commit('start',()=>api.start(route)),
  stop:()=>commit('stop',()=>api.stop()),
  rotate:()=>commit('rotate',()=>api.rotate(),'已更换，请重新复制令牌'),
  copy:()=>commit('copy',()=>api.copy(),'已复制临时令牌，60 秒后清除未改动的剪贴板内容'),
  copyAddress:url=>perform('address',async()=>{await navigator.clipboard.writeText(url);tell('已复制地址')}),
  sync:(syncSite,id)=>perform('sync',async()=>{await syncSite(id);await update()}),
  refresh:refreshData=>perform('refresh',async()=>{await refreshData();if(await update(true))tell('已刷新')})
 }
}

function createRelayHooks(React,api=relayApi){
 const {useEffect,useLayoutEffect,useState}=React
 function useRelay(view){
  const [state,set]=useState({page:view.page||'routes',busy:'',error:'',msg:'',modal:'',record:null,saved:null,data:null})
  const [vm]=useState(()=>createRelayController(api,view,patch=>set(prev=>({...prev,...patch}))))
  useLayoutEffect(()=>{vm.activate();return vm.dispose},[vm])
  useEffect(()=>{if(!document.hidden)vm.update()},[vm,state.page])
  const streaming=state.page==='history'&&state.data?.items.some(r=>r.state==='stream'||r.state==='waiting')
  useEffect(()=>watchVisible(()=>{if(!vm.locked())vm.update()},streaming?1100:5000),[vm,streaming])
  return {...state,...vm}
 }
 function useRelayStatus(enabled,work){
  const [summary,set]=useState(null)
  useEffect(()=>{
   if(!enabled)return
   let leave
   const inspect=()=>{
    if(document.hidden)return
    leave?.()
    leave=subscribePeek(api,work,data=>{
     const status=relayStatus(data,work)
     set(prev=>prev&&prev.work===work&&prev.status===status?prev:{work,status})
    })
   }
   const idle=requestIdleCallback(inspect,{timeout:240})
   const stop=watchVisible(inspect,5000)
   return ()=>{cancelIdleCallback(idle);stop();leave?.()}
  },[enabled,work])
  return enabled&&summary&&summary.work===work?summary.status:''
 }
 function useRelayRecords(work){
  const [summary,set]=useState(null)
  useEffect(()=>subscribePeek(api,work,data=>set({work,rows:commandRecords(data)})),[work])
  return summary&&summary.work===work?summary.rows:[]
 }
 return {useRelay,useRelayStatus,useRelayRecords}
}
module.exports={createRelayController,createRelayHooks,watchVisible,subscribePeek}
