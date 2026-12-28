'use strict'
const {safe,quotaSnapshot,accountQuota,number}=require('./cockpit-accounts-model.cjs')

// Only platforms with an actual CLI quota adapter belong here. A Gemini CLI
// login is independent of the Gemini models in an Antigravity subscription.
const platforms=new Set(['antigravity','antigravity_ide','codex','claude_manager','cursor','kiro','qoder',
 'qoder_cn','windsurf','github-copilot','grok','zed','codebuddy','codebuddy_cn','codebuddy_cn_cli',
 'workbuddy','workbuddy_ai','minimaxcode','trae','trae_cn','trae_solo','trae_solo_cn','t3code','zcode'])
const aliases={claude:'claude_manager',claude_code:'claude_manager',claudeagent:'claude_manager',
 codex_cli:'codex',cursor_cli:'cursor',kiro_cli:'kiro',qoder_global:'qoder',github_copilot:'github-copilot',
 minimax_code:'minimaxcode',trae_cli:'trae'}
function routePlatform(c){
 if(!c?.local||c.workerKind==='branch'||c.previewOnly)return ''
 const raw=String(c.agentId||c.workerKind||'').toLowerCase().replace(/^(?:local|ext):/,'').replaceAll('-','_')
 const name=Object.hasOwn(aliases,raw)?aliases[raw]:raw
 return platforms.has(name)?name:''
}
function scope(p){
 const c=p.channel||{},platform=routePlatform(c)
 if(!platform||p.mustHandoff||p.workspaceMismatch)return ''
 return JSON.stringify([platform,p.repo,p.session,c.id,c.workerKind,c.agentId,c.model,c.accountId,c.profileId,
  c.siteId,c.keyId,c.groupId,c.groupName])
}
function snapshot(reply,now){
 const {status,updatedAt,windows:rows}=quotaSnapshot(reply,now)
 const windows=rows.map(({id,label,remaining,amount,total,resetAt,expires})=>{
  const text=remaining!==null?number(remaining)+'% 剩余':amount!==null?'余额 '+number(amount)+(total===null?'':' / '+number(total)):'未提供'
  return {id,label,amount:remaining,text,resetAt,expires}
 })
 return {status,updatedAt,windows}
}
function project(data,now,stamp){
 const {status,windows:rows}=accountQuota(data,now)
 const windows=rows.map(row=>({...row,reset:row.resetAt?'重置 '+stamp(row.resetAt,now):''}))
 let message=''
 if(status==='failed')message='额度查询失败，请重试。'
 else if(status==='stale')message='快照已过期，请联网刷新。'
 else if(data&&!windows.length)message='暂无额度数据，可联网刷新。'
 return {windows,message,stale:status==='stale'}
}

// Closure-scoped opaque references. Only masked names and option indexes go
// into the UI. Drop a scope after its final subscriber leaves. A microtask
// allows the compact and expanded inspector to exchange places in one commit.
function createQuotaStore(call){
 const records=new Map(),listeners=new Map()
 function notify(key){for(const fn of listeners.get(key)||[])fn()}
 function subscribe(key,fn){
  if(!key)return
  let set=listeners.get(key)
  if(!set)listeners.set(key,set=new Set())
  set.add(fn)
  return ()=>{
   set.delete(fn)
   if(!set.size){
    listeners.delete(key)
    queueMicrotask(()=>{if(!listeners.has(key))records.delete(key)})
   }
  }
 }
 function clear(platform){
  for(const [key,state] of records)if(state.platform===platform){records.delete(key);notify(key)}
 }
 function view(key){
  const state=records.get(key)
  const choices=state?.choices||[]
  return {data:state?.data||null,busy:!!state?.busy,error:state?.error||'',
   label:state?.label||'',options:choices.map(row=>row.label),manual:!!state?.manual,
   selected:choices.findIndex(row=>row.id===state?.id)}
 }
 async function load(key,platform,{refresh=false,index,expected}={}){
  const old=records.get(key)
  if(!key||!platform||old?.busy)return null
  const chosen=index!==undefined?old?.choices?.[index]:null
  if(index!==undefined&&(!Number.isInteger(index)||!chosen))return null
  if(refresh&&(!old?.id||!old?.data||chosen||(expected!==undefined&&expected!==old.data)))return null
  const manual=!!chosen||old?.manual===true
  // A failed refresh must never silently redirect the next read to whichever
  // account happens to be current. Recheck the user's selection by handle.
  let selection=manual?{manual,id:chosen?.id??old.id,label:chosen?.label??old.label,choices:old.choices}:{}
  const request={...old,...selection,platform,busy:true,error:'',data:null}
  records.set(key,request);notify(key)
  const active=()=>records.get(key)===request
  function finish(next){
   if(!active())return null
   records.set(key,{platform,busy:false,...next})
   notify(key)
   return next.data||null
  }
  try{
   const listed=await call('accounts',{platform})
   if(!active())return null
   const accounts=Array.isArray(listed?.accounts)?listed.accounts.filter(a=>a&&typeof a.id==='string'&&a.id):[]
   if(!accounts.length)return finish({error:'未找到本机账号，请打开账号管理。'})
   const choices=accounts.map((row,i)=>({id:row.id,label:safe(row.label,'账号 '+(i+1))}))
   const current=accounts.filter(a=>a.current===true)
   let account=current.length===1?current[0]:null
   if(!account&&!current.length&&platform==='codex'&&!chosen&&!old?.manual){
    // Codex Tools can supply its default binding separately from account list.
    const binding=await call('codexStatus',{}).catch(()=>null)
    if(!active())return null
    if(binding?.bound===true)account=accounts.find(a=>a.id===binding.account?.id)
   }
   if(manual)account=accounts.find(a=>a.id===selection.id)
   if(!account||refresh&&old.id!==account.id){
    return finish({choices,error:refresh?'账号已变化，请重新选择后读取。':'无法确定当前账号，请选择查看对象。'})
   }
   const id=account.id,label=choices.find(item=>item.id===id).label
   if(manual)selection={manual,id,label,choices}
   const reply=await call(refresh?'refresh':'quota',{platform,id,...(refresh?{confirm:true}:{})})
   const data=snapshot(reply,Date.now())
   return finish({id,label,manual,choices:manual?choices:[],data})
  }catch{
   return finish({...selection,error:'读取失败，请在账号管理中检查 Cockpit Tools 连接。'})
  }
 }
 return {subscribe,clear,view,load}
}
const quotaStore=createQuotaStore(require('./features/session/access-api.cjs').call)
module.exports={scope,routePlatform,snapshot,project,createQuotaStore,quotaStore}
