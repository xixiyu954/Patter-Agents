'use strict'
// Cockpit Tools 1.6.9 automation protocol v1. This module only delegates to
// the installed desktop CLI. No client files, service tokens or generic shell.
// https://github.com/jlcodes99/cockpit-tools/tree/v1.6.9/src-tauri/src/modules/automation
const fs=require('node:fs/promises')
const child=require('node:child_process')
const {randomUUID}=require('node:crypto')
const directory='C:\\Program Files\\Cockpit Tools'
const cli=directory+'\\cockpit-cli-bundled.exe'
const desktop=directory+'\\cockpit-tools.exe'
const maxBuffer=2*1024*1024
const platforms=new Set([
 'antigravity','antigravity_ide','t3code','codex','claude_manager','zed','github-copilot',
 'windsurf','kiro','cursor','grok','codebuddy','codebuddy_cn','qoder','qoder_cn','zcode',
 'trae','trae_solo','trae_cn','trae_solo_cn','workbuddy','workbuddy_ai','minimaxcode','codebuddy_cn_cli'
])
const params={
 status:[],doctor:[],platforms:[],open:[],accounts:['platform'],quota:['platform','id'],
 refresh:['platform','id','confirm'],switch:['platform','id','confirm'],members:[],
 add:['id','confirm'],remove:['id','confirm'],groups:[],tag:['id','tag','mode','confirm'],
 groupAdd:['group','id','confirm'],groupRemove:['group','id','confirm'],groupMove:['group','to','id','confirm'],
 codexStatus:[],instances:[],providers:['instance'],providerSwitch:['instance','provider','id','confirm'],
 history:['offset'],active:[],testResult:['id'],testTargets:[],startTest:['id','confirm'],
 startAccountTest:['id','model','confirm'],cancelTest:['id','confirm']
}
class SafeError extends Error{}
function check(ok,message='本机工具返回格式不兼容，请在桌面端核对'){
 if(!ok)throw new SafeError(message)
}
function validate(p){
 const bad='本机工具不支持此操作或参数'
 check(record(p)&&typeof p.action==='string'&&Object.hasOwn(params,p.action),bad)
 const fields=params[p.action]
 check((p.domain===undefined||p.domain==='cockpit')&&Object.keys(p).every(k=>k==='domain'||k==='action'||fields.includes(k)),bad)
 if(fields.includes('confirm'))check(p.confirm===true,'请先确认本次操作')
 if(fields.includes('platform'))check(platforms.has(p.platform),'请选择支持的平台')
 if(p.action==='startAccountTest')check(validModel(p.model),'请输入模型 ID，限 1 至 200 个英文字母、数字及 . _ - /')
 if(p.action==='history'&&p.offset!==undefined)check(Number.isInteger(p.offset)&&p.offset>=0&&p.offset<10000,bad)
 if(p.action==='tag'){
  check(p.mode==='add'||p.mode==='remove',bad)
  check(typeof p.tag==='string'&&p.tag.length<=20&&/^[\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9 _-]*$/u.test(p.tag)&&p.tag===p.tag.trim()&&!sensitive(p.tag)&&!/\d{11}/.test(p.tag),'标签限 1 至 20 个汉字、字母或数字，可含空格、短横线及下划线')
 }
}
function record(x){return !!x&&typeof x==='object'&&!Array.isArray(x)}
function array(x,max=1000){check(Array.isArray(x)&&x.length<=max);return x}
function options(){
 // Never inherit provider keys, PATH overrides, JS runtime hooks or proxy settings.
 const env={}
 for(const k of ['SystemRoot','WINDIR','APPDATA','LOCALAPPDATA','USERPROFILE','HOMEDRIVE','HOMEPATH','ProgramFiles','ProgramData','TEMP','TMP']){
  if(process.env[k])env[k]=process.env[k]
 }
 return {env,cwd:directory,shell:false}
}
async function exists(file){
 if(process.platform!=='win32')return false
 try{
  const stat=await fs.lstat(file)
  return stat.isFile()&&!stat.isSymbolicLink()&&(await fs.realpath(file)).toLowerCase()===file.toLowerCase()
 }catch{return false}
}
function execute(file,args,config){
 return new Promise((resolve,reject)=>{
  const proc=child.execFile(file,args,config,(err,stdout)=>{
   if(err)reject(new SafeError(err.killed?'本机工具响应超时，请先核对桌面端状态再重试':'本机工具未完成操作，请检查桌面端连接和操作结果'))
   else resolve(stdout)
  })
  proc.stdin?.end()
 })
}
function launch(file,args,config){
 return new Promise((resolve,reject)=>{
  const proc=child.spawn(file,args,config)
  const failed=()=>reject(new SafeError('未能打开官方桌面端，请检查安装'))
  const timer=setTimeout(failed,5000)
  proc.once('error',()=>{clearTimeout(timer);failed()})
  proc.once('spawn',()=>{clearTimeout(timer);proc.unref();resolve()})
 })
}

const plans=new Map(['Free','Starter','Individual','Standard','Basic','Pro','Pro+','Plus','Max','Ultra','Premium','Team','Teams','Business','Enterprise','Edu','Education','Trial','Go','API','API Key','Student','Unlimited','Personal','Developer'].map(k=>[k.toLowerCase(),k]))
const sensitive=s=>/^(?:sk[-_]|pk[-_]|gh[pousr]_|github_pat|xox[baprs]-|bearer|secret|token|password|api[-_ ]?key|authorization|密钥|密码)/i.test(s)
function validModel(s){
 return typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,199}$/.test(s)&&
  !s.includes('..')&&!s.includes('//')&&!s.endsWith('/')&&!s.split('/').some(sensitive)
}
function mask(text){
 if(typeof text!=='string'||text.length>254||sensitive(text))return '•••'
 const local=text.split('@',1)[0]
 return local.length>=3&&/^[a-zA-Z\u3400-\u9fff]/.test(local)?local[0]+'•••':'•••'
}
function opaque(value){
 check(typeof value==='string'&&value.length<=240&&/^[\p{L}\p{N}_][\p{L}\p{N}_.@+\-]*$/u.test(value)&&!sensitive(value),'此项目标识不适用于命令行，请在桌面端管理')
 return value
}
// Opaque capabilities never leave this main-process closure as raw IDs.
// Only a list that enumerated an item grants access to operate on that item.
// The type and platform are part of the namespace. Refresh replaces grants.
function handles(){
 const groups=new Map()
 function snapshot(key,ids){
  const prior=groups.get(key)
  const items=new Map()
  for(const raw of ids){
   opaque(raw)
   check(!items.has(raw),'发现重复标识，请先在桌面端核对')
   items.set(raw,prior?.get(raw)||randomUUID())
  }
  groups.set(key,items)
  return raw=>items.get(raw)
 }
 function get(key,id){
  if(typeof id==='string'&&id.length===36){
   for(const [raw,handle] of groups.get(key)||[])if(handle===id)return raw
  }
  throw new SafeError('选择已失效，请刷新列表后重新选择')
 }
 return {snapshot,get}
}
function numeric(v){return Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER?v:null}
function percent(v){return numeric(v)!=null&&v<=100?Math.round(v*100)/100:null}
function date(v){
 if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}(?:T[\d:.+-]{5,23}Z?)?$/.test(v))v=Date.parse(v)
 if(!Number.isFinite(v))return null
 const ms=v<1e11?v*1000:v
 return ms>=946684800000&&ms<4102444800000?Math.round(ms):null
}
function period(x,fallback){
 const n=x?.windowMinutes
 if(!Number.isInteger(n)||n<=0||n>525600)return fallback
 if(n===10080)return '7 天'
 return n%1440===0?n/1440+' 天':n%60===0?n/60+' 小时':n+' 分钟'
}

// Values have different meanings on different platforms. Missing amounts are
// kept distinct from zero. Never infer a 5 h period from the name "hourly".
function quotaWindows(platform,d){
 const windows=[]
 function add(label,w,resetAt){
  if(!record(w)||w.unlimited===true||w.hasQuota===false)return
  const total=numeric(w.total??w.entitlement)
  const amount=numeric(w.remaining)??(total!=null&&numeric(w.used)!=null?numeric(total-w.used):null)
  const remaining=w.remainingPercent!=null?percent(w.remainingPercent):
   w.usedPercent!=null?(percent(w.usedPercent)==null?null:percent(100-w.usedPercent)):
   total>0&&amount!=null?percent(100*amount/total):null
  const reset=date(w.resetAt??w.resetAtMs??w.resetDate??resetAt)
  if(remaining!=null||amount!=null||reset!=null)windows.push({label,remaining,resetAt:reset,amount,total})
 }
 switch(platform){
  case 'codex':
   add(period(d.hourly,'短周期'),d.hourly)
   add(period(d.weekly,'周额度'),d.weekly)
   if(d.providerUsage&&!d.providerUsage.quotaUnlimited){
    const u=d.providerUsage
    add('服务商额度',{remaining:u.quotaRemaining,total:u.quotaLimit,used:u.quotaUsed})
    add('服务商余额',{remaining:u.balance??u.remaining})
   }
   break
  case 'claude_manager':
   add('5 小时',d.fiveHour);add('7 天',d.sevenDay)
   add('Sonnet · 7 天',d.sevenDaySonnet);add('额外用量',d.extraUsage)
   break
  case 'antigravity':
  case 'antigravity_ide':
   array(d.models??[],256).forEach((x,i)=>{
    const name=typeof x?.name==='string'?x.name.toLowerCase():''
    const family=['gemini','claude','gpt','gemma'].find(s=>name.startsWith(s))||'模型'
    add(family+' '+(i+1),{remainingPercent:x?.percentage,resetAt:x?.reset_time})
   })
   break
  case 'github-copilot':
  case 'windsurf':
   add('补全',d.windows?.completions,d.resetDate)
   add('聊天',d.windows?.chat,d.resetDate)
   add('高级请求',d.windows?.premium_interactions,d.resetDate)
   if(platform==='windsurf'&&d.plan){
    add('日额度',{remainingPercent:d.plan.dailyRemainingPercent,resetAt:d.plan.dailyResetAt})
    add('周额度',{remainingPercent:d.plan.weeklyRemainingPercent,resetAt:d.plan.weeklyResetAt})
   }
   break
  case 'zed':
   if(d.tokenSpend)add('用量（分）',{total:d.tokenSpend.limitCents,used:d.tokenSpend.usedCents,remaining:d.tokenSpend.remainingCents},d.billingPeriodEndAt)
   if(d.editPredictions)add('编辑预测',{...d.editPredictions,total:d.editPredictions.limit},d.billingPeriodEndAt)
   break
  case 'kiro':
  case 'qoder':
  case 'qoder_cn':
   add('积分',d.credits,d.resetAt)
   add('赠送积分',d.bonus)
   break
  case 'codebuddy':
  case 'codebuddy_cn':
  case 'codebuddy_cn_cli':
  case 'workbuddy':
  case 'workbuddy_ai':
   if(!d.unlimited)add('积分',{remaining:d.remainingCredits})
   array(d.packages??[],256).forEach((v,i)=>add('资源包 '+(i+1),v))
   break
  case 'cursor':add('套餐',d.plan);break
  case 'grok':
   add('周额度',{used:d.weeklyUsed,total:d.weeklyTotal})
   add('按需',{used:d.onDemandUsed,total:d.onDemandCap})
   add('预付余额',{remaining:d.prepaidBalance})
   array(d.products??[],256).forEach((v,i)=>add('项目 '+(i+1),{...v,usedPercent:v?.usagePercent},d.periodEnd))
   break
  case 'trae':
  case 'trae_cn':
  case 'trae_solo':
  case 'trae_solo_cn':
   add('基础额度',d.basic,d.resetDate??d.planResetAt)
   add('赠送额度',d.bonus,d.resetDate??d.planResetAt)
   break
  case 'minimaxcode':
   add('积分',d)
   add('购买积分',{remaining:d.purchasedRemaining})
   add('赠送积分',{remaining:d.giftedRemaining})
   break
  case 't3code':
  case 'zcode':add('额度',d);break
 }
 return windows
}

const statuses=new Set(['queued','running','cancelling','interrupted','cancelled','completed','failed'])
const statusOf=s=>statuses.has(s)?s:'unknown'
function batch(row,id,canCancel=false){
 const items=array(row.items).map(x=>({
  status:statusOf(x.status),remaining:percent(x.quota?.remainingPercent),resetAt:date(x.quota?.resetAt)
 }))
 return {id,canCancel,createdAt:date(row.createdAt),finishedAt:date(row.finishedAt),status:statusOf(row.status),
  mode:['benchmark','fingerprint'].includes(row.mode)?row.mode:'unknown',count:items.length,
  completed:items.filter(x=>x.status==='completed').length,failed:items.filter(x=>x.status==='failed').length,items}
}
// Only T3's drivers in automation/t3code.rs and t3code_provider_extensions.rs.
const t3Drivers=new Set(['antigravity','codex','claudeAgent','workbuddy','workbuddy_ai','codebuddy',
 'codebuddy_cn','grok','minimaxcode','qoder','qoder_cn'])
function providerSummary(data){
 const providers=array(data.providers,100).map(row=>{
  const driver=t3Drivers.has(row.driver)?row.driver:'unknown'
  const list=array(row.instances)
  return {driver,accounts:array(row.accounts).length,instances:list.length,
   enabled:list.filter(i=>i.enabled===true).length,bound:list.filter(i=>!!i.boundAccountId).length}
 })
 return {providers,running:data.running===true,bindings:[]}
}

function createCockpit(deps={}){
 const runFile=deps.execute||execute,has=deps.exists||exists,open=deps.launch||launch
 const refs=handles()
 let busy=false
 let codexAccounts=new Map(),serviceMembers=new Map(),lastHistory=new Map(),lastActive=new Map()
 let providerGrants=new Map(),targetGrants=new Map(),ownTest=null
 async function invoke(args,timeout=10000){
  const stdout=await runFile(cli,args,{...options(),windowsHide:true,timeout,killSignal:'SIGKILL',maxBuffer,encoding:'utf8'})
  check(typeof stdout==='string'&&Buffer.byteLength(stdout)<=maxBuffer,'返回内容过长，请在桌面端查看')
  return stdout
 }
 async function query(args,timeout){
  const stdout=await invoke([...args,'--json'],timeout)
  try{return JSON.parse(stdout)}catch{throw new SafeError('本机工具没有返回有效数据，请核对桌面端版本')}
 }
 function accounts(rows,platform){
  const key=refs.snapshot(platform,array(rows).map(v=>v.id))
  const data=rows.map((v,i)=>{
   const plan=typeof v.plan==='string'?plans.get(v.plan.toLowerCase()):null
   const tags=array(v.tags??[],128).map(s=>mask(s))
   // Some adapters omit current-account information altogether. Never infer
   // it from list order, a nonempty plan or a recently used timestamp.
   const current=v.current??v.isCurrent
   const paused=v.paused??v.isPaused
   const expiresAt=date(v.subscriptionExpiresAt??v.subscription?.expiresAt)
   return {id:key(v.id),label:'账号 '+(i+1)+' · '+mask(v.email||v.name),plan:plan||'',tags,
    ...(typeof current==='boolean'?{current}:{}),...(typeof paused==='boolean'?{paused}:{}),
    ...(expiresAt?{expiresAt}:{})}
  })
  if(platform==='codex'){
   codexAccounts=new Map(rows.map((v,i)=>[v.id,data[i]]))
   serviceMembers.clear()
  }
  return {accounts:data}
 }
 function members(rows){
  const sources=array(rows).map(v=>opaque(v.sourceAccountId||v.accountId))
  const counts=new Map()
  for(const name of sources)counts.set(name,(counts.get(name)||0)+1)
  const resolve=refs.snapshot('service',rows.map(v=>v.accountId))
  const bindings=new Map()
  const data=rows.map((v,i)=>{
   // Cockpit can project one identity into a separate service member.
   // Removal accepts only the membership ID, not the underlying account.
   const account=codexAccounts.get(sources[i])
   const id=account&&counts.get(sources[i])===1?account.id:resolve(v.accountId)
   bindings.set(id,v.accountId)
   return {id,label:account?.label||'成员 '+(i+1),paused:typeof v.paused==='boolean'?v.paused:null}
  })
  serviceMembers=bindings
  return {members:data}
 }
 function groupList(reply){
  const groups=array(reply.groups)
  const resolve=refs.snapshot('group',groups.map(v=>v.id))
  return {groups:groups.map((v,i)=>{
   const ids=array(v.accountIds||[],10000)
   return {id:resolve(v.id),label:'分组 '+(i+1)+' · '+mask(v.name),count:ids.length,
    ids:ids.map(k=>codexAccounts.get(k)?.id).filter(Boolean)}
  })}
 }
 function providerList(data,instance){
  const summary=providerSummary(data)
  // Older, read-only summaries may omit the instance identity.
  if(!instance||data.t3InstanceId===undefined)return summary
  check(data.t3InstanceId===instance)
  const grants=new Map(),seen=new Set(),drivers=new Set()
  for(const row of data.providers){
   const driver=row.driver
   if(!t3Drivers.has(driver))continue
   check(!drivers.has(driver))
   drivers.add(driver)
   const accountsById=new Map(),eligible=new Map()
   const choices=row.accounts.map((v,i)=>{
    const raw=opaque(v.accountId),id=randomUUID()
    check(!accountsById.has(raw))
    accountsById.set(raw,id)
    eligible.set(id,raw)
    return {id,label:(v.isApiService===true?'本机服务 ':'账号 ')+(i+1)+' · '+mask(v.email||v.name)}
   })
   for(const [i,v] of row.instances.entries()){
    const provider=opaque(v.id),id=randomUUID()
    check(!seen.has(provider)&&typeof v.enabled==='boolean')
    seen.add(provider)
    const isDefault=provider===driver
    if(v.enabled)grants.set(id,{instance,provider,driver,eligible,bound:v.boundAccountId})
    summary.bindings.push({id,driver,label:isDefault?'默认供应商':'供应商 '+(i+1)+' · '+mask(v.name),
     enabled:v.enabled,isDefault,bound:!!v.boundAccountId,accountId:accountsById.get(v.boundAccountId)??null,accounts:choices})
   }
  }
  providerGrants=grants
  return summary
 }
 function targetList(rows){
  const targets=[],grants=new Map()
  for(const [i,row] of array(rows).entries()){
   const provider=opaque(row.providerId),key=opaque(row.apiKeyId)
   for(const [j,model] of array(row.models).entries()){
    if(!validModel(model))continue
    check(targets.length<2000)
    const id=randomUUID()
    grants.set(id,{provider,key,model})
    // Nonstandard model aliases can include private deployment names.
    const label=/^(?:gpt-[0-9](?:\.[0-9]{1,2})?|o[1-9])(?:-(?:mini|nano|pro|codex|chat|latest|max|[0-9]{4}-[0-9]{2}-[0-9]{2})){0,3}$/.test(model)?model:'模型 '+(j+1)
    targets.push({id,label:'供应商 '+(i+1)+' · '+mask(row.providerName)+' · '+label})
   }
  }
  targetGrants=grants
  return {targets}
 }
 function sameTarget(row,target){
  if(row?.mode!=='fingerprint'||row.model!==target.model||row.concurrency!==1||
   !Array.isArray(row.items)||row.items.length!==1||!record(row.items[0]))return false
  const item=row.items[0],source=item.provider
  return target.account?source==null&&item.accountId===target.account:
   source?.providerId===target.provider&&source.apiKeyId===target.key&&source.model===target.model
 }
 function owns(row){
  return ownTest!=null&&row?.id===ownTest.raw&&row.createdAt===ownTest.created&&sameTarget(row,ownTest.target)&&
   row.items[0].id===ownTest.item&&row.status==='running'&&row.finishedAt==null
 }
 function tests(rows,active){
  const key=active?'active':'history'
  const other=active?lastHistory:lastActive
  const byId=refs.snapshot(key,rows.map(v=>v.id))
  const cache=new Map()
  const result=rows.map(v=>{
   const id=ownTest?.raw===v.id?ownTest.id:other.get(v.id)||byId(v.id)
   cache.set(v.id,id)
   return batch(v,id,owns(v))
  })
  if(active){
   lastActive=cache
   if(!owns(rows[0]))ownTest=null
  }
  else lastHistory=cache
  return result
 }
 async function startTest(target){
  check(!!target,'请刷新评测目标后重新选择')
  const args=['pelican','start','--mode','fingerprint','--concurrency','1']
  if(target.account){
   check(/^[A-Za-z0-9_.-]+$/.test(target.account)&&!target.account.includes('..'),'此账号标识不支持评测')
   args.push('--model',target.model,target.account)
  }else args.push('--provider-target',[target.provider,target.key,target.model].join(':'))
  const reply=await query(args,45000)
  check(sameTarget(reply,target)&&reply.status==='running'&&reply.finishedAt==null&&date(reply.createdAt)!==null&&
   !lastHistory.has(reply.id)&&!lastActive.has(reply.id),'无法确认评测是否已启动，请先在桌面端核对，避免重复计费')
  const raw=opaque(reply.id),item=opaque(reply.items[0].id)
  // Reuse the active-list handle when the batch completes and ownership expires.
  const id=refs.snapshot('active',[raw])(raw)
  ownTest={id,raw,item,created:reply.createdAt,target}
  return {result:tests([reply],true)[0]}
 }
 async function cancelTest(id){
  check(ownTest&&ownTest.id===id,'仅可取消本次由此处启动的评测')
  const current=await query(['pelican','active'])
  if(!owns(current)){
   ownTest=null
   throw new SafeError('评测状态已变化，请刷新后核对')
  }
  const raw=ownTest.raw
  const reply=await query(['pelican','cancel',raw],45000)
  check(reply?.id===raw&&reply.createdAt===ownTest.created&&sameTarget(reply,ownTest.target)&&
   reply.items[0].id===ownTest.item&&['cancelled','completed','failed','interrupted'].includes(reply.status),
   '未能确认取消结果，请刷新评测状态')
  ownTest=null
  return {result:batch(reply,id)}
 }
 async function dispatch(p){
  validate(p)
  const {action,platform,id}=p
  if(action==='open'){
   check(await has(desktop),'未找到官方桌面端，请检查安装')
   await open(desktop,[],{...options(),stdio:'ignore',detached:true})
   return {ok:true}
  }
  const installed=await has(cli)
  if(action==='status'){
   const version=installed?(await invoke(['--version'],4000)).trim().match(/^cockpit-cli (\d{1,4}\.\d{1,4}\.\d{1,4})$/)?.[1]:''
   return {installed,version:version||'',path:installed?cli:'',desktop:await has(desktop)}
  }
  check(installed,'未检测到官方命令行工具，请先检查安装')
  switch(action){
   case 'platforms':{
    const data=await query(['account','platforms'])
    return {platforms:[...new Set(array(data).filter(v=>platforms.has(v)))]}
   }
   case 'doctor':{
    const d=await query(['doctor'])
    const version=Number.isSafeInteger(d.protocolVersion)&&d.protocolVersion>0&&d.protocolVersion<1000?String(d.protocolVersion):''
    return {connected:d.connected===true,version,capabilities:[...new Set(array(d.targets).map(t=>t?.id).filter(v=>platforms.has(v)))]}
   }
   case 'accounts':return accounts(await query(['account','list',platform]),platform)
   case 'quota':
   case 'refresh':{
    const raw=refs.get(platform,id)
    const refresh=action==='refresh'
    const d=await query(['account','quota',platform,raw,...(refresh?['--refresh']:[])],refresh?45000:10000)
    check(d.platform===platform&&d.accountId===raw)
    const q=d.quota
    check(['available','stale','unavailable','failed'].includes(q?.status))
    return {status:q.status,updatedAt:date(q.updatedAt),windows:record(q.data)&&['available','stale'].includes(q.status)?quotaWindows(platform,q.data):[]}
   }
   case 'switch':{
    check(platform!=='codebuddy_cn_cli','此切换会打开终端，请前往官方桌面端操作')
    const raw=refs.get(platform,id)
    const reply=await query(['account','switch',platform,raw],45000)
    check(reply.accountId===raw&&reply.platform===platform&&typeof reply.effect==='string')
    check(array(reply.warnings).length===0,'账号已切换，客户端同步有警告，请打开桌面端核对')
    check(reply.effect!=='account_profile_prepared','已准备独立配置，请打开桌面端确认切换')
    return {ok:true}
   }
   case 'members':return members(await query(['api-service','members']))
   case 'add':{
    const raw=refs.get('codex',id)
    const reply=await query(['api-service','add',raw],30000)
    check(array(reply.skippedAccounts).length===0&&array(reply.members).some(m=>m.accountId===raw||m.sourceAccountId===raw),'未能确认加入，请核对该账号是否可用于本机服务')
    serviceMembers.clear()
    return {ok:true}
   }
   case 'remove':{
    const raw=serviceMembers.get(id)
    check(!!raw,'请刷新本机服务成员后重新选择')
    const reply=await query(['api-service','remove',raw],30000)
    serviceMembers.clear()
    check(array(reply.removedAccountIds).includes(raw),'未能确认移除，请刷新本机服务成员')
    return {ok:true}
   }
   case 'groups':return groupList(await query(['account','groups']))
   case 'tag':{
    const raw=refs.get('codex',id)
    const reply=await query(['account','tags',raw,p.mode==='add'?'--add':'--remove',p.tag])
    const item=array(reply.accounts).find(v=>v.id===raw)
    check(array(item?.tags).some(tag=>tag.toLowerCase()===p.tag.toLowerCase())===(p.mode==='add'),'未能确认标签变更，请刷新列表核对')
    return {ok:true}
   }
   case 'groupAdd':
   case 'groupRemove':
   case 'groupMove':{
    const raw=refs.get('codex',id),group=refs.get('group',p.group)
    const moving=action==='groupMove'
    const to=moving?refs.get('group',p.to):null
    check(group!==to,'请选择不同的分组')
    const args=moving?['move','--from',group,'--to',to]:[action==='groupAdd'?'add':'remove',group]
    const reply=await query(['account','group',...args,raw])
    const contains=k=>array(array(reply.groups).find(v=>v.id===k)?.accountIds,10000).includes(raw)
    check(contains(group)===(action==='groupAdd')&&(!moving||contains(to)),'未能确认分组变更，请刷新列表核对')
    return {ok:true}
   }
   case 'codexStatus':{
    const reply=await query(['account','codex-status'])
    check(typeof reply.running==='boolean'&&(reply.boundAccountId===null||typeof reply.boundAccountId==='string'))
    const match=codexAccounts.get(reply.boundAccountId)
    return {running:reply.running,bound:!!reply.boundAccountId,account:match?{id:match.id,label:match.label}:null}
   }
   case 'instances':{
    providerGrants.clear()
    const rows=array(await query(['t3code','instances']))
    const get=refs.snapshot('instance',rows.map(v=>v.id))
    return {instances:rows.map((v,i)=>({id:get(v.id),label:v.isDefault===true?'默认实例':'实例 '+(i+1)+' · '+mask(v.name),running:v.running===true,isDefault:v.isDefault===true}))}
   }
   case 'providers':{
    const instance=p.instance===undefined?null:refs.get('instance',p.instance)
    providerGrants.clear()
    return providerList(await query(['t3code','providers',...(instance?['--instance',instance]:[])]),instance)
   }
   case 'providerSwitch':{
    const instance=refs.get('instance',p.instance)
    const grant=providerGrants.get(p.provider)
    check(grant?.instance===instance&&grant.eligible.has(id),'请重新选择当前实例的供应商和可用账号')
    const {driver,provider}=grant,account=grant.eligible.get(id)
    check(account!==grant.bound,'该供应商已绑定此账号')
    providerGrants.clear()
    const reply=await query(['t3code','switch',driver,account,'--instance',instance,'--provider',provider],45000)
    const queued=reply.effect==='default_selection_queued'
    check(reply.t3InstanceId===instance&&reply.providerInstanceId===provider&&reply.accountId===account&&
     reply.driver===driver&&typeof reply.appliedLive==='boolean'&&typeof reply.restartRequired==='boolean'&&
     (queued?provider===driver:reply.effect===(reply.appliedLive?'provider_account_applied_live':'provider_binding_saved')),
     '无法确认供应商绑定，请在桌面端核对')
    return {ok:true,appliedLive:reply.appliedLive,restartRequired:reply.restartRequired,queued}
   }
   case 'testTargets':{
    targetGrants.clear()
    return targetList(await query(['pelican','providers']))
   }
   case 'startTest':return startTest(targetGrants.get(id))
   case 'startAccountTest':return startTest({account:refs.get('codex',id),model:p.model})
   case 'cancelTest':return cancelTest(id)
   case 'history':{
    const reply=await query(['pelican','history','--offset',String(p.offset??0),'--limit','20'])
    return {history:tests(array(reply.items,20),false),hasMore:reply.hasMore===true}
   }
   case 'active':{
    const reply=await query(['pelican','active'])
    return {active:tests(reply==null?[]:[reply],true)[0]??null}
   }
   case 'testResult':{
    const raw=[...lastHistory,...lastActive].find(([,handle])=>handle===id)?.[0]
    check(!!raw,'请刷新评测记录后重新选择')
    const reply=await query(['pelican','get',raw])
    check(reply?.id===raw)
    const canCancel=owns(reply)
    if(!canCancel&&ownTest?.id===id)ownTest=null
    return {result:batch(reply,id,canCancel)}
   }
  }
 }
 return async packet=>{
  check(!busy,'本机工具正在处理上次操作，请稍候')
  busy=true
  try{
   // Snapshot validated values before the first async filesystem check.
   check(record(packet),'本机工具参数无效')
   return await dispatch({...packet})
  }catch(e){
   if(e instanceof SafeError)throw e
   throw new SafeError('本机工具未完成操作，请打开桌面端核对')
  }finally{busy=false}
 }
}
module.exports={createCockpit}
