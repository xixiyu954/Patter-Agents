'use strict'
const {relayApi}=require('./api.cjs')
const reasons={ok:'已返回',upstream:'上游拒绝',daily:'今日次数已满',rpm:'请求过快',tokens:'今日 Token 已满',concurrency:'并发已满',failed:'连接失败',active:'转发中',cancelled:'已断开',unknown:'结果待核对'}
const same=(a,b)=>a.siteId===b.siteId&&a.keyId===b.keyId&&a.model===b.model
const pick=({siteId,keyId,model})=>({siteId,keyId,model})
const siteName=(c,sites)=>sites.find(s=>s.id===c.siteId)?.name||'原站点已移除'

function selectRequestRow(record,sites){
 const {id,name,model,started,protocol,ms,code,tokens,reason}=record
 // The main process can choose a backup before admission. A local rejection
 // has no visited site or credential, including in the search index.
 const local=['daily','tokens','rpm','concurrency'].includes(reason)
 return {id,name,model,started,protocol,ms,code,tokens,status:reasons[reason],
  destination:local?'本机已拦截':(record.backup?'后备 · ':'')+siteName(record,sites),
  detail:local?'未访问上游':'凭据编号末四位 '+record.keyId?.slice(-4)}
}

function requestRows(records,sites,query){
 const term=query.trim().toLowerCase()
 return records.map(r=>selectRequestRow(r,sites)).filter(r=>
  !term||[r.id,r.name,r.code,r.model,r.destination,r.detail,r.status].join(' ').toLowerCase().includes(term))
}

function clientEditor(gw,channels,form){
 const routes=channels.filter(c=>c.callable&&c.keyId&&c.siteId&&!c.local)
 const primary=routes.find(c=>same(c,gw))||gw
 const choices=[primary,...routes.filter((c,i)=>!same(c,primary)&&routes.findIndex(x=>same(c,x))===i)]
 const selected=form?choices.findIndex(c=>same(c,form.route)):-1
 const backup=form?.fallback?choices.findIndex(c=>same(c,form.fallback)):-1
 const canSubmit=!!form&&gw.running&&!gw.needsRebind&&(form.id?
  !!gw.clients?.some(c=>c.id===form.id&&!c.disabled):selected>=0&&(!form.fallback||backup>=0))
 return {choices,primary,selected,backup,canSubmit}
}

function clientPayload({id,name,route,fallback,daily,rpm,concurrency,dailyTokens}){
 const limits={daily:+daily,rpm:+rpm,concurrency:+concurrency,dailyTokens:+dailyTokens}
 return id?{...limits,id}:{...limits,name,route:pick(route),fallback:fallback?pick(fallback):null}
}

function createUseClients(React,api=relayApi){
 const {useState,useMemo}=React
 return function useClients({gw,channels,sites,perform,update}){
  const [view,tab]=useState('keys'),[form,edit]=useState(null),[confirm,setConfirm]=useState(null)
  const [note,tell]=useState(''),[query,search]=useState(''),[opened,expand]=useState('')
  const editor=clientEditor(gw,channels,form)
  const rows=useMemo(()=>view==='logs'?requestRows(gw.requests||[],sites,query):[],[view,gw.requests,sites,query])
  const site=c=>siteName(c,sites)
  const name=c=>[site(c),c.groupName,c.model].filter(Boolean).join(' · ')
  const change=v=>{tab(v);tell('');setConfirm(null)}
  const begin=client=>{edit(client);setConfirm(null);tell('')}
  const init=()=>begin({name:'',daily:100,rpm:10,concurrency:1,dailyTokens:0,route:pick(editor.primary),fallback:null})
  const write=patch=>{edit(old=>({...old,...patch}));tell('')}
  const act=(kind,send,notice)=>perform(kind,async()=>{
   await send()
   edit(current=>current===form?null:current)
   setConfirm(null);tell(notice)
   await update(true)
  })
  function submit(){
   if(!editor.canSubmit)return
   const payload=clientPayload(form)
   return form.id?act('clientEdit',()=>api.clientEdit(payload),'已更新限额，今日用量保留。'):
    act('clientAdd',()=>api.clientAdd(payload),'客户端已创建。复制专属令牌后，填入对应应用。')
  }
  const copy=c=>act('clientCopy',()=>api.clientCopy(c.id),'已复制 '+c.name+' 的令牌，60 秒后清除未改动的剪贴板内容。')
  const accept=()=>confirm.rotate?act('clientRotate',()=>api.clientRotate(confirm.id),'已轮换，请重新复制令牌。'):
   act('clientRevoke',()=>api.clientRevoke(confirm.id),'已撤销。')
  return {...editor,view,form,confirm,setConfirm,note,query,search,opened,expand,rows,site,name,change,
   begin,init,write,submit,copy,accept,list:gw.clients||[],refresh:()=>perform('refresh',()=>update(true))}
 }
}
module.exports={createUseClients,selectRequestRow,requestRows,clientEditor,clientPayload}
