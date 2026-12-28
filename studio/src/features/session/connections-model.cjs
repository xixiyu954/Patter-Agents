'use strict'

const {summary}=require('../../channel-model.cjs')
const {water}=require('../../treasury-state.cjs')
const {indexCatalog}=require('../../catalog-model.cjs')
const normal=s=>String(s??'').normalize('NFKC').toLowerCase().replaceAll('×','x').trim()
function display(value,fallback=''){
 if(typeof value!=='string'||!value.trim())return fallback
 if(/[a-z]:[\\/]|https?:\/\/|[?&#]\w+=|(?:^|\W)(?:sk[-_]|pk[-_]|gh[pousr]_|github_pat|xox[baprs]-|bearer\s|(?:token|password|secret|authorization|api[-_ ]?key|密钥|密码)\s*[:=])|[\w.-]+@[\w.-]+\.\w{2,}/i.test(value))return '信息已隐藏'
 return value.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,140)||fallback
}
const routeKey=c=>JSON.stringify([c?.id,c?.workerKind,c?.agentId,c?.local,c?.siteId,c?.keyId,c?.groupId,c?.groupName,c?.model,!!c?.previewOnly])
const terms=c=>JSON.stringify([routeKey(c),c.siteName,c.multiplier,c.protocol,c.source])
const current=(p,c)=>!!(c?.id&&!p.channel?.previewOnly&&routeKey(p.channel)===routeKey(c))
const order=(a,b)=>Number(b.active)-Number(a.active)||Number(b.ready)-Number(a.ready)
const usable=c=>c?.id&&c.callable===true&&!c.previewOnly&&!['offline','down','disabled','blocked'].includes(normal(c.health||c.state))
function localRows(p){
 return indexCatalog('agents',p.agents||[]).filter(a=>a.id).map(({id,label,item,provider,info,version})=>{
  const activeModel=p.channel?.local&&p.channel.agentId===id?display(p.channel.model):''
  const c=p.localRoute?.(item,activeModel)
  const valid=c?.local===true&&c.agentId===id&&!c.siteId&&!c.keyId
  const state=!item.installed?'未安装':item.enabled===false?'已停用':
   p.agentScan==='pending'?'扫描中':p.agentScan==='failed'?'需要重新扫描':
   !valid?'仅管理':c.workerKind==='codex'&&item.gatewayConnected?'网关已接管':!usable(c)?'暂不可用':'可直连'
  const ready=state==='可直连',active=valid&&current(p,c),name=display(label,'本机智能体')
  const mode=display(info,'本机工具')
  return {id,name,state,active,ready,mode,provider:display(provider),version:display(version),
   gateway:item.gatewayConnected===true?'已连接':item.gatewayConnected===false?'未连接':'未提供',
   kind:'local',model:display(c?.model),editable:ready&&c.workerKind==='codex',
   search:normal([name,mode,display(provider),state,display(version),'CLI 本机'].join(' '))}
 }).sort(order)
}
function poolRows(p){
 const analytics=new Map((p.analytics?.pools||[]).map(a=>[a.siteId,a]))
 const lookup=new Map()
 for(const c of p.channels||[]){
  if(!c.siteId||!c.id||c.local)continue
  if(!lookup.has(c.siteId))lookup.set(c.siteId,[])
  lookup.get(c.siteId).push(c)
 }
 return (p.sites||[]).filter(s=>s.id).map(site=>{
  const id=site.id,stats=analytics.get(id)
  const balance=Number.isFinite(site.balanceUsd)?site.balanceUsd:Number.isFinite(stats?.balanceUsd)?stats.balanceUsd:null
  const name=display(site.name,'未命名站点')
  const login=site.hasLoginSession===true?'已有登录会话':site.hasLoginSession===false?'未登录':'登录状态未知'
  const search=normal([name,'API 中转 额度池',login].join(' '))
  const block=site.enabled===false?'站点已停用':balance!==null&&balance<=0?'余额不足':
   stats?.health==='cooldown'?'站点冷却中':null
  const routes=(lookup.get(id)||[]).map(c=>{
   const {group,factor}=summary(c),model=display(c.model,'未知模型')
   const state=block||(!c.keyId?'待配密钥':!c.model||!usable(c)?'通道不可用':c.workerKind!=='api'?'请在模型列表选择':'可选择')
   const route=display(group),protocol=display(c.protocol,'API')
   return {kind:'pool',id:c.id,siteId:id,name,model,group:route,factor,protocol,state,active:current(p,c),ready:state==='可选择',
    hint:display(c.hint),search:normal([search,model,route,factor,protocol,state].join(' '))}
  }).sort(order)
  return {id,name,kind:'pool',search,routes,active:!!(p.channel?.siteId===id&&!p.channel.local),login,
   ready:routes.some(r=>r.ready),balance,stamp:site.balanceUpdatedAt||stats?.balanceUpdatedAt,ratio:water(stats?.balanceRatio),
   enabled:Number.isInteger(stats?.enabledKeyCount)&&stats.enabledKeyCount>=0?stats.enabledKeyCount:null,
   state:block||(routes.length?'':'暂无模型')}
 }).sort(order)
}
const connections=p=>({local:localRows(p),pool:poolRows(p)})
function filterRows(rows,query='',ready=false){
 const terms=normal(query).split(/\s+/).filter(Boolean)
 const hit=row=>(!ready||row.ready)&&terms.every(s=>row.search.includes(s))
 return rows.flatMap(row=>{
  if(!row.routes)return hit(row)?[row]:[]
  const routes=row.routes.filter(hit)
  return routes.length||(!row.routes.length&&hit(row))?[{...row,routes}]:[]
 })
}
function resolve(p,kind,id,siteId,model){
 if(p.streaming||p.disabled||p.ready===false||typeof p.choose!=='function')throw Error('当前任务忙，请稍后重试')
 const stale=()=>{throw Error('通道已变化或不可用，请重新选择')}
 let c
 if(kind==='local'){
  const row=localRows(p).find(r=>r.id===id)
  if(!row?.ready)stale()
  if(row.editable&&(!/^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,119}$/.test(model)||display(model)!==model))throw Error('请填写有效的本机模型名')
  c=p.localRoute(p.agents.find(a=>a.id===id),row.editable?model:'')
  if(!c?.local||c.agentId!==id||c.siteId||c.keyId||(row.editable&&c.model!==model))stale()
 }else{
  const row=poolRows(p).find(s=>s.id===siteId)?.routes.find(r=>r.id===id)
  if(!row?.ready)stale()
  c=p.channels.find(r=>r.siteId===siteId&&r.id===id)
  if(!c?.keyId||c.local||c.workerKind!=='api')stale()
 }
 if(!usable(c))stale()
 if(current(p,c))throw Error('已在使用这条通道')
 return c
}
// No credentials, draft contents or route objects are persisted. A confirmation
// is valid for one destination and the same conversation, project and source.
const scope=p=>JSON.stringify([p.repo,p.session,routeKey(p.channel)])
function present(p,row,model=row.model){
 const {id,kind,siteId}=row
 const route=resolve(p,kind,id,siteId,model)
 return {id,kind,siteId,model:route.model,source:scope(p),target:terms(route),name:row.name,group:row.group}
}
function chooseRoute(p,request){
 if(!request||request.source!==scope(p))throw Error('会话或当前通道已变化，请重新选择')
 const {id,kind,siteId,model,target}=request
 const route=resolve(p,kind,id,siteId,model)
 if(target!==terms(route))throw Error('目标通道已更新，请重新选择')
 if(p.choose(route)!==true)throw Error('未能切换，请稍后重试')
}
module.exports={connections,filterRows,chooseRoute,present,display}
