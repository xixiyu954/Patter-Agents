'use strict'
// Never keep these snapshots outside the open panel. The adapter supplies opaque
// handles; use them for identity only, never as display labels or DOM values.
const list=v=>Array.isArray(v)?v:[]
const safe=(v,fallback='')=>{
 if(typeof v!=='string')return fallback
 const s=v.trim().replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'')
 if(!s||/https?:\/\/|[a-z]:[\\/]|[\w.-]+@[\w.-]+\.\w+|(?:^|\W)(?:sk-|gh[pousr]_|bearer\s|(?:token|password|api[-_ ]?key|secret)\s*[:=])|[A-Za-z0-9_-]{32,}|\d{11}/i.test(s))return fallback
 return s.slice(0,100)
}
const validTag=t=>/^[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9 _-]{0,19}$/.test(t)&&safe(t)===t&&
 !/^(?:sk[-_]|pk[-_]|gh[pousr]_|github_pat|xox[baprs]-|bearer|secret|token|password|api[-_ ]?key|authorization|密钥|密码)/i.test(t)
const canSwitch=platform=>!!platform&&platform!=='codebuddy_cn_cli'
const names={
 codex:'Codex',claude:'Claude',claude_manager:'Claude Manager',claude_code:'Claude Code',gemini:'Gemini',gemini_cli:'Gemini CLI',
 grok:'Grok',kiro:'Kiro',opencode:'OpenCode',cursor:'Cursor',antigravity:'Antigravity',antigravity_ide:'Antigravity IDE',
 windsurf:'Windsurf',codebuddy:'CodeBuddy',codebuddy_cn:'CodeBuddy（国内）',codebuddy_cn_cli:'CodeBuddy CLI（国内）',
 t3code:'T3 Code',zed:'Zed','github-copilot':'GitHub Copilot',qoder:'Qoder',qoder_cn:'Qoder（国内）',zcode:'ZCode',
 trae:'Trae',trae_cn:'Trae（国内）',trae_solo:'Trae Solo',trae_solo_cn:'Trae Solo（国内）',workbuddy:'WorkBuddy',
 workbuddy_ai:'WorkBuddy AI',minimaxcode:'MiniMax Code'
}
const platformName=p=>Object.hasOwn(names,p)?names[p]:safe(p,'未知平台')
const percent=n=>Number.isFinite(n)&&n>=0&&n<=100?n:null
const number=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:4}):'—'
// Cockpit adapters may return epoch milliseconds or an ISO date. Normalize only
// finite, bounded dates so display code never turns arbitrary text into a URL
// or silently accepts an invalid timestamp.
const dateValue=v=>{
 const n=typeof v==='number'?v:(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}(?:(?:T|\s)\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(v)?Date.parse(v):NaN)
 return Number.isFinite(n)&&n>0&&n<8.64e15?n:null
}
const stamp=n=>{const value=dateValue(n);return value===null?'':new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}
function windowSummary(w){
 const n=percent(w.remaining)
 const amount=Number.isFinite(w.amount)?number(w.amount)+(Number.isFinite(w.total)?' / '+number(w.total):''):''
 const reset=stamp(w.resetAt)
 return {n,text:n===null?(amount?'余额 '+amount:'未提供'):'剩余 '+number(n)+'%',
  note:[n!==null&&amount?'余额 '+amount:'',reset?'重置 '+reset:'重置时间未知'].filter(Boolean).join(' · ')}
}
// Set expiry on receipt, even without a provider timestamp. Reopening a card,
// filtering the list or showing the same data in the HUD cannot extend it.
const quotaTtl=30*60*1000
function quotaSnapshot(reply,now=Date.now()){
 const updatedAt=dateValue(reply?.updatedAt)
 const status=['available','stale','unavailable','failed'].includes(reply?.status)?reply.status:'unavailable'
 if(status!=='available')return {status,updatedAt,windows:[]}
 const until=Math.min(updatedAt??now,now)+quotaTtl
 if(updatedAt>now+60000||until<=now)return {status:'stale',updatedAt,windows:[]}
 const windows=[]
 for(const [index,row] of list(reply.windows).slice(0,24).entries()){
  const remaining=percent(row?.remaining)
  const amount=Number.isFinite(row?.amount)&&row.amount>=0?row.amount:null
  const total=Number.isFinite(row?.total)&&row.total>=0?row.total:null
  const resetAt=dateValue(row?.resetAt)
  if(remaining===null&&amount===null&&resetAt===null)continue
  const expires=Math.min(resetAt??Infinity,until)
  windows.push({id:'cockpit-'+index,label:safe(row.label,'额度 '+(index+1)),remaining,amount,total,resetAt,expires})
 }
 return {status:windows.length?'available':'unavailable',updatedAt,windows}
}
function accountQuota(data,now=Date.now()){
 const windows=data?.status==='available'?data.windows.filter(row=>row.expires>now):[]
 const status=data?.status==='available'&&!windows.length?'stale':data?.status
 return {status,windows,next:windows.length?Math.min(...windows.map(row=>row.expires)):null}
}
function accountsFrom(r){
 return list(r?.accounts).filter(a=>a&&a.id).map((a,i)=>{
  const expiry=dateValue(a.expiresAt??a.subscriptionExpiresAt??a.subscription?.expiresAt)
  return {id:a.id,label:safe(a.label,'账号 '+(i+1)),plan:safe(a.plan),tags:list(a.tags).map(t=>safe(t,'已隐藏')),
   current:a.current===true,paused:a.paused===true?true:a.paused===false?false:null,expiresAt:expiry}
 })
}
async function detect(call){
 const status=await call('status',{})
 const info={installed:status.installed===true,desktop:status.desktop===true,version:safe(status.version),connected:false,platforms:[]}
 if(!info.installed)return info
 try{
  const d=await call('doctor',{})
  if(d.connected!==true)return info
  info.connected=true
  const catalog=await call('platforms',{})
  info.platforms=[...new Set(list(catalog.platforms).filter(p=>typeof p==='string'&&/^[a-z0-9_-]{1,48}$/i.test(p)&&list(d.capabilities).includes(p)))]
 }catch(e){info.error=safe(e.message,'连接检查失败，请重新检查。')}
 return info
}
const validModel=m=>typeof m==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,199}$/.test(m)&&
 !/(?:\.\.|\/\/|\/$|(?:^|\/)(?:sk[-_]|pk[-_]|gh[pousr]_|github_pat|xox[baprs]-|bearer|token|password|secret|api[-_]?key|authorization))/i.test(m)
const initial=()=>({codex:null,targets:null,platform:'',accounts:null,quotas:new Map(),pool:null,instances:null,providers:null,history:null,active:undefined,result:null})
// Read-only and confirmed actions have separate allowlists. There is no CLI,
// command text, dynamic action path or effect that performs an account read.
async function read(call,s,action,value){
 const platform=s.platform
 switch(action){
 case 'accounts':
  return {accounts:accountsFrom(await call('accounts',{platform})),codex:null,quotas:new Map()}
 case 'quota':{
  if(!s.accounts?.includes(value))break
  const quota=quotaSnapshot(await call('quota',{platform,id:value.id}))
  return {quotas:new Map(s.quotas).set(value.id,quota)}
 }
 case 'pool':{
  const accounts=accountsFrom(await call('accounts',{platform:'codex'}))
  const members=list((await call('members',{})).members)
  const groups=list((await call('groups',{})).groups)
  return {pool:{accounts,members,groups},...(platform==='codex'&&s.accounts?{accounts,quotas:new Map()}:null)}
 }
 case 'codexStatus':return {codex:await call('codexStatus',{})}
 case 'testTargets':return {targets:list((await call('testTargets',{})).targets)}
 case 'instances':return {instances:list((await call('instances',{})).instances),providers:null}
 case 'providers':{
  if(value&&!s.instances?.includes(value))break
  return {providers:{instance:value,data:await call('providers',value?{instance:value.id}:{})}}
 }
 case 'active':return {active:(await call('active',{})).active??null,result:null}
 case 'history':{
  if(!Number.isInteger(value)||value<0||value>9999)break
  const out=await call('history',{offset:value})
  return {history:{offset:value,rows:list(out.history),more:out.hasMore===true},result:null}
 }
 case 'testResult':
  if(!value?.id||!(s.active===value||s.history?.rows.includes(value)))break
  return {result:(await call('testResult',{id:value.id})).result}
 }
 throw Error('当前项目已变化，请重新读取。')
}
function prepare(s,action,row,options={}){
 const {platform,pool}=s
 const id=row?.id
 const target=safe(row?.label,'所选账号')
 const ask=(title,detail,values,done)=>({action,title,detail,values,done})
 if(action==='open'&&s.info?.desktop)return ask('打开 Cockpit Tools','即将启动本机官方桌面端。请在那里完成登录或授权，返回后重新检查连接。',{},'已请求打开 Cockpit Tools。')
 if(id&&action==='providerSwitch'&&s.providers?.instance?.id){
  const binding=options.binding
  if(list(s.providers.data?.bindings).includes(binding)&&list(binding?.accounts).includes(row)&&binding.enabled===true&&binding.accountId!==id){
   const profile=safe(s.providers.instance.label,'指定实例')+' · '+platformName(binding.driver)+' · '+safe(binding.label,'所选配置')
   return ask('切换实例账号',profile+' 将使用 '+target+'。此操作会更改 T3 Code 的账号绑定，可能需要重启实例。',{instance:s.providers.instance.id,provider:binding.id,id,confirm:true},'已更新实例绑定。')
  }
 }
 if(id&&action==='cancelTest'&&row===s.active&&row.canCancel===true){
  return ask('停止评测','只停止本窗口发起的这批评测。已经发出的请求仍可能计费。',{id,confirm:true},'已请求停止评测。')
 }
 if(id&&(action==='startTest'&&s.targets?.includes(row)||action==='startAccountTest'&&platform==='codex'&&s.accounts?.includes(row)&&validModel(options.model))){
  const model=action==='startAccountTest'?options.model:null
  return ask('开始指纹评测',target+(model?' · '+model:'')+'。Cockpit Tools 将向这个目标发送多次真实请求，可能扣除额度并产生费用。关闭面板不会停止评测。',{id,confirm:true,...(model?{model}:{})},'评测已提交。')
 }
 if(id&&s.accounts?.includes(row)){
  const args={platform,id,confirm:true}
  const name=platformName(platform)+' · '+target
  if(action==='refresh')return ask('联网刷新额度',name+' 将向服务方查询最新额度，可能触发访问频率限制。',args,'已请求刷新额度。')
  if(action==='switch'&&canSwitch(platform))return ask('切换客户端账号','切换至 '+name+' 将更改此平台在本机的登录凭据。客户端可能按设置重启，请先保存工作。',args,'已请求切换账号，请在对应客户端核对登录状态。')
  if(action==='tag'&&platform==='codex'&&validTag(options.tag)&&['add','remove'].includes(options.mode)){
   const verb=options.mode==='add'?'添加':'移除'
   return ask(verb+'标签','将为 '+name+' '+verb+'标签“'+options.tag+'”，更改会保存到 Cockpit Tools。',{id,tag:options.tag,mode:options.mode,confirm:true},'已更新标签，请重新读取账号。')
  }
 }
 if(id&&pool){
  const member=pool.members.find(m=>m.id===id)
  if(action==='add'&&!member&&pool.accounts.includes(row))return ask('加入 API 服务池',target+' 将可参与 Codex API 请求分配，后续请求可能消耗此账号额度。',{id,confirm:true},'已加入服务池，请重新读取。')
  if(action==='remove'&&member===row)return ask('移出 API 服务池','后续 Codex API 请求将不再分配给 '+target+'。此操作保留账号。',{id,confirm:true},'已移出服务池，请重新读取。')
  const {group,to}=options
  if(pool.accounts.includes(row)&&group?.id&&pool.groups.includes(group)){
   const here=list(group.ids).includes(id)
   const args={id,group:group.id,confirm:true}
   const label=safe(group.label,'所选分组')
   const note='。更改会保存到 Cockpit Tools。'
   if(!here&&action==='groupAdd')return ask('加入分组','将 '+target+' 加入“'+label+'”'+note,args,'已加入分组，请重新读取。')
   if(here&&action==='groupRemove')return ask('移出分组','将 '+target+' 从“'+label+'”移除'+note,args,'已移出分组，请重新读取。')
   if(here&&action==='groupMove'&&to?.id&&pool.groups.includes(to)&&to.id!==group.id&&!list(to.ids).includes(id)){
    return ask('移动分组','将 '+target+' 从“'+label+'”移动至“'+safe(to.label,'目标分组')+'”'+note,{...args,to:to.id},'已移动分组，请重新读取。')
   }
  }
 }
 throw Error('此操作不可用，请检查当前选择。')
}
async function apply(call,s,request){
 const {action,values,done}=request
 if(!['open','refresh','switch','tag','add','remove','groupAdd','groupRemove','groupMove','startTest','startAccountTest','providerSwitch','cancelTest'].includes(action)||
    (action!=='open'&&values.confirm!==true))throw Error('请先确认操作。')
 const result=await call(action,values)
 if(['startTest','startAccountTest','cancelTest'].includes(action)){
  if(!result?.result?.id)throw Error('未能核对评测回执。请先查看进行中的任务，避免重复发起。')
  return {notice:done,active:result.result,result:null,history:null,panel:'records'}
 }
 if(action==='refresh'&&Array.isArray(result?.windows)){
  const data=quotaSnapshot(result)
  const {status}=accountQuota(data)
  const notice=status==='failed'?'刷新失败，请稍后重试。':status==='stale'?'返回的是过期快照，请核对更新时间。':
   status==='unavailable'?'平台暂未提供额度。':'已收到额度快照。'
  return {notice,quotas:new Map(s.quotas).set(values.id,data)}
 }
 if(result?.ok!==true)throw Error('未收到成功回执，请先核对当前状态。')
 if(action==='refresh'){
  const quotas=new Map(s.quotas);quotas.delete(values.id)
  return {notice:'已请求刷新，请重新查看额度。',quotas}
 }
 if(action==='providerSwitch')return {providers:null,notice:done+(result.restartRequired?'需要重启 T3 Code。':result.queued?'已排队。':result.appliedLive?'已在运行中的实例生效。':'请重新读取以核对。')}
 if(action==='switch')return {notice:done,codex:null,accounts:null,quotas:new Map(),pool:null}
 if(action==='open')return {notice:done,codex:null}
 if(action==='tag')return {notice:done,accounts:null,quotas:new Map(),pool:null}
 return {notice:done,pool:null}
}
module.exports={detect,initial,read,prepare,apply,safe,platformName,windowSummary,quotaSnapshot,accountQuota,validTag,validModel,canSwitch,stamp,dateValue,number,list}
