'use strict'
const fs=require('node:fs'),path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {createAudit}=require('./vault-audit.cjs')

function createVault(ctx){
 const {electron,db,engine}=ctx
 const trail=createAudit({db,engine})
 let closed=false,busy=false,files,mcp,plugins,activeMcp=0
 const pending=new Map()
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
 const live=()=>{if(closed)throw Error('窗口已关闭，请重新打开')}
 async function pick(title,extensions){
  const options={title,properties:[extensions?'openFile':'openDirectory'],...(extensions?{filters:[{name:title,extensions}]}:{})}
  const result=await electron.dialog.showOpenDialog(ctx.window(),options)
  live()
  if(result.canceled||!result.filePaths?.length)throw Error('已取消选择')
  return result.filePaths[0]
 }
 async function confirm(message,detail,accept){
  const result=await electron.dialog.showMessageBox(ctx.window(),{title:'淅语 · 请复核',type:'warning',message,detail,buttons:[accept,'取消'],cancelId:1,defaultId:1,noLink:true})
  live()
  if(result.response!==0)throw Error('已取消操作')
 }
 function preview(kind,data){
  const token=randomUUID()
  pending.set(kind,{token,data,until:Date.now()+5*60_000})
  return token
 }
 function consume(kind,token){
  const state=pending.get(kind)
  if(!state||state.token!==token||state.until<=Date.now())throw Error('请重新预览，核对最新内容')
  pending.delete(kind)
  return state.data
 }
 function transaction(fn){
  db.exec('SAVEPOINT vault_update')
  try{const result=fn();db.exec('RELEASE vault_update');return result}
  catch(e){db.exec('ROLLBACK TO vault_update; RELEASE vault_update');throw e}
 }
 async function importText(title,extensions,max=65536){
  const file=await pick(title,extensions)
  const info=fs.lstatSync(file)
  if(!path.isAbsolute(file)||file.startsWith('\\\\')||!info.isFile()||info.nlink!==1||fs.realpathSync.native(file)!==file||!extensions.includes(path.extname(file).slice(1).toLowerCase())||info.size>max||/(?:^\.|credential|password|token|secret|api[-_]?key|private|:)/i.test(path.basename(file)))throw Error('请选择符合类型与大小要求的普通文件')
  const data=fs.readFileSync(file)
  if(data.length!==info.size||!require('node:buffer').isUtf8(data)||data.includes(0))throw Error('请选择 UTF-8 文件')
  const value=data.toString('utf8').replace(/^\uFEFF/,'')
  if(/-----BEGIN [^-]*PRIVATE KEY-----/.test(value))throw Error('请勿导入私钥')
  return value
 }
 const env={...ctx,sha,live,pick,confirm,preview,consume,transaction,importText}
 async function audit(action){
  const {rows,...result}=trail.verify()
  if(action==='audit')return {...result,items:result.ok?trail.recent(200):[]}
  if(!result.ok)throw Error('审计链校验失败，已暂停导出')
  if(!rows.length)throw Error('暂无审计记录')
  const choice=await electron.dialog.showSaveDialog(ctx.window(),{title:'导出已核验的操作记录',defaultPath:'patter-audit-'+Date.now()+'.jsonl',filters:[{name:'JSON Lines',extensions:['jsonl']}]})
  live()
  if(choice.canceled||!choice.filePath)throw Error('已取消导出')
  const out=choice.filePath
  if(!path.isAbsolute(out)||!out.endsWith('.jsonl')||out.startsWith('\\\\')||path.basename(out).includes(':')||fs.realpathSync.native(path.dirname(out))!==path.dirname(out))throw Error('请选择本机普通目录中的新 jsonl 文件')
  const body=rows.map(row=>JSON.stringify(row)).join('\n')+'\n'
  try{fs.writeFileSync(out,body,{flag:'wx',mode:0o600,flush:true})}
  catch(e){throw Error(e.code==='EEXIST'?'文件已存在，请另选新文件':'写入未完成，请检查空间与目录权限')}
  return {...result,file:out,sha256:sha(body)}
 }
 async function run(p){
  live()
  // Only the MCP transport has operation-scoped cancellation and a bounded
  // concurrency limit. File, profile and plugin writes stay serialized.
  if(p.round===8&&p.action==='cancel')return (mcp||=require('./vault-mcp.cjs').createMcp(env)).run(p)
  if(busy)throw Error('正在处理上一项操作，请稍后重试')
  if(p.round===8&&['call','discover'].includes(p.action)){
   activeMcp++
   try{return await (mcp||=require('./vault-mcp.cjs').createMcp(env)).run(p)}
   finally{activeMcp--}
  }
  if(activeMcp&&!(p.round===8&&['state','disable','remove'].includes(p.action)))throw Error('请先等待本机工具操作结束')
  busy=true
  try{
   if(p.round===20&&['audit','exportAudit'].includes(p.action))return await audit(p.action)
   if([4,18].includes(p.round))return await (files||=require('./vault-files.cjs').createFiles(env)).run(p)
   if(p.round===8)return await (mcp||=require('./vault-mcp.cjs').createMcp(env)).run(p)
   if(p.round===20)return await (plugins||=require('./vault-plugins.cjs').createPlugins(env)).run(p)
   throw Error('未知工具操作')
  }finally{busy=false}
 }
 return {run,dispose(){closed=true;pending.clear();files?.dispose?.();mcp?.dispose?.()}}
}
module.exports={createVault}
