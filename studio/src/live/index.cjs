'use strict'
const path=require('node:path')
const groups=new Map([[4,'vault'],[8,'vault'],[18,'vault'],[20,'vault'],[11,'relay'],[14,'relay'],[15,'relay'],[19,'relay'],[7,'media'],[10,'media'],[17,'media'],[9,'insights'],[12,'insights'],[16,'insights'],[21,'insights'],[22,'insights'],[23,'polish'],[24,'polish'],[25,'polish'],[26,'polish'],[27,'hub'],[28,'cabin'],[30,'jobs']])
async function permitAudio(win,dialog,allowed,wc,permission,details){
 const valid=()=>win&&!win.isDestroyed()&&win.isVisible()&&wc===win.webContents&&permission==='media'
  &&details?.isMainFrame===true&&details.mediaTypes?.length===1&&details.mediaTypes[0]==='audio'
  &&allowed(wc.getURL())&&(!details.requestingUrl||allowed(details.requestingUrl))
 if(!valid())return false
 const choice=await dialog.showMessageBox(win,{type:'question',title:'语音输入',message:'允许工作室使用一次麦克风？',detail:'音频在本机处理。停止或离开语音工具后结束采集。',buttons:['取消','允许本次录音'],cancelId:0,defaultId:0,noLink:true})
 return choice.response===1&&valid()
}
function attachAudio(win,electron,allowed){
 const session=win.webContents.session
 let pending=false
 session.setPermissionRequestHandler((wc,permission,reply,details)=>{
  if(pending||permission!=='media'){reply(false);return}
  pending=true
  permitAudio(win,electron.dialog,allowed,wc,permission,details).then(ok=>reply(ok),()=>reply(false)).finally(()=>{pending=false})
 })
}
function createLive(env,overrides={}){
 const engine=name=>{
  if(!/^[A-Za-z][A-Za-z0-9]+$/.test(name))throw Error('未知引擎')
  const modules=path.basename(path.dirname(__dirname))==='src'?'../../extensions/out/main/p621':'..'
  return require(path.join(__dirname,modules,name+'.js'))
 }
 const factories={
  cabin:ctx=>require('./cabin.cjs').createCabin(ctx),
  hub:ctx=>require('./hub.cjs').createHub({...ctx,model:p=>run({...p,round:17})}),
  jobs:ctx=>require('./job-host.cjs').createJobs(ctx),
  polish:ctx=>require('./polish.cjs').createPolish(ctx),
  vault:ctx=>require('./vault.cjs').createVault(ctx),media:ctx=>require('./media.cjs').createMedia(ctx),
  relay:ctx=>require('./relay.cjs').createRelay(ctx),insights:ctx=>require('./insights.cjs').createInsights(ctx)
 }
 const services=new Map()
 let closed=false
 const trail=overrides.trail||require('./vault-audit.cjs').createAudit({db:env.db,engine})
 const audit=(round,action,status)=>{if(!closed)trail.append(round,action,status)}
 const ctx={...env,engine,audit,available:()=>Object.keys(factories).filter(name=>{try{return !!service(name)}catch{return false}})}
 function service(name){
  if(!services.has(name)){
   const handler=(overrides[name]||factories[name])(ctx)
   if(!handler||typeof handler.run!=='function')throw Error('服务未准备好')
   services.set(name,handler)
  }
  return services.get(name)
 }
 function start(){
  try{service('polish').start()}catch{console.warn('启动检查暂不可用')}
  // Reminders persist across restarts even if the panel stays closed.
  try{service('relay')}catch{console.warn('提醒服务暂不可用')}
 }
 async function run(packet){
  if(closed||!packet||typeof packet!=='object'||Array.isArray(packet))throw Error('工具台暂不可用')
  const {round,action}=packet,group=groups.get(round)
  if(!group||typeof action!=='string'||!/^[a-zA-Z][\w.-]{0,62}$/.test(action)||Object.hasOwn(packet,'scope'))throw Error('无效的工具请求')
  const shouldLog=!['peek','state','history','list','read','status','poll','refresh','get','info'].includes(action)
  let data
  try{
   const handler=service(group)
   // Consume the previous boot marker before a new run can be recorded,
   // even when the first request precedes the deferred background startup.
   if(round===24&&action==='find')handler.start?.()
   data=await handler.run(packet)
  }
  catch(error){if(shouldLog)audit(round,action,'error');throw error}
  if(round===17&&action==='infer'&&data?.text){try{require('./usage.cjs').recordInference(env.db,data)}catch{audit(9,'local-record','error')}}
  if(shouldLog)audit(round,action,data?.ok===false||data?.ready===false?'error':'ok')
  return data
 }
 async function dispose(){
  if(closed)return
  closed=true
  await Promise.allSettled(Array.from(services.values(),async svc=>svc.dispose?.()))
  services.clear()
 }
 return {run,start,dispose}
}
function expose(electron,db,window,network,reader){
 let service,stopped=false
 function get(){
  if(stopped||db.p621SchemaError)throw Error('数据库未就绪，请检查独立资料目录')
  return service||=createLive({db:db.getRawDb(),owner:db,network,home:electron.app.getPath('userData'),electron,window,reader})
 }
 const init=setTimeout(()=>{try{get().start()}catch{console.warn('工作室服务未启动，可稍后重试')}},1200)
 init.unref()
 electron.app.once('will-quit',()=>{stopped=true;clearTimeout(init);void service?.dispose()})
 return p=>get().run(p)
}
module.exports={createLive,permitAudio,attachAudio,expose}
