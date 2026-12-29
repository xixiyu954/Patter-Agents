'use strict'
const path=require('node:path')
const fs=require('node:fs/promises')
const {spawn}=require('node:child_process')
const {randomUUID,createHash}=require('node:crypto')

const commands={
 status:[],choose:['initial'],demo:[],start:['agent','body','parent'],pass:['body'],fail:['body'],
 index:[],snapshot:['sha'],note:[],windows:['agent'],focus:['windowId'],dock:['windowId'],restore:[],
 progress:['percent','body'],block:['body'],resolve:[],message:['agent','body','refId'],decision:['body'],memory:['body','refId'],
 handoff:['body','expected'],transfer:['agent','reason','summary','steps','evidence','picks','mailIds'],finish:['evidence','picks'],freeze:['picks'],
 lookup:['scope','body','offset','agent','hash','refId','picks','mailIds'],handle:['refId'],reopen:['refId'],correct:['hash','body'],
 release:[],revise:[],verify:[],guide:[],stop:[],confirm:['hash']
}
const limit={initial:1024,agent:24,parent:32,reason:100,body:4000,expected:16000,steps:3000,summary:1500,evidence:4000,hash:64,sha:40,windowId:36,scope:16,refId:32,picks:259,mailIds:263}
const components=['LibGit2Sharp.dll','git2-5853918.dll','RelayHost.exe']
async function validate(dir,pins){
 for(const name of components) {
  const file=path.join(dir,name)
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>24*1024*1024||
     createHash('sha256').update(await fs.readFile(file)).digest('hex')!==pins[name])
    throw Error('接力组件校验失败，请使用完整的便携版。')
 }
}
function request(input){
 if(!input||Array.isArray(input)||typeof input.action!=='string'||!Object.hasOwn(commands,input.action))throw Error('该操作不可用。')
 const {action,key,revision}=input,allowed=commands[action]
 const packet={action}
 for(const field of Object.keys(input)){
  if(['domain','key','action','revision'].includes(field))continue
  if(!allowed.includes(field))throw Error('请使用工作台提供的操作。')
  const v=input[field]
  if(field==='percent'||field==='offset'?(!Number.isInteger(v)||v<0||v>(field==='offset'?1000000:99)):(typeof v!=='string'||v.length>limit[field]||v.includes('\0')||!v.isWellFormed()))
    throw Error('请检查输入内容和长度。')
  packet[field]=v
 }
 for(const k of allowed){
  if(['initial','picks','mailIds'].includes(k)||action==='lookup'&&['agent','hash','refId'].includes(k)||k==='refId'&&['message','memory'].includes(action)||k==='evidence'&&action==='transfer'||action==='start'&&['parent','body'].includes(k))continue
  if(!Object.hasOwn(packet,k))throw Error('请填写完整内容。')
 }
 // A bookmark can preselect a local folder, never grant access or become an operation root.
 if(packet.initial!==undefined&&(!/^[a-z]:[\\/]/i.test(packet.initial)||packet.initial.slice(3).split(/[\\/]/).some(segment=>!segment||/[. ]$|[:*?"<>|\x00-\x1f]/.test(segment))))
  throw Error('常用路径无效，请重新选择本地项目。')
 if(packet.agent!==undefined&&!['Antigravity','Claude Code','Codex'].includes(packet.agent))throw Error('请选择接手者。')
 if(action==='lookup'&&(!['notes','memory','project','branch','pending','handled','thread','delivery','versions','origin','trace_all','trace_message','trace_memory','trace_check'].includes(packet.scope)||packet.body.length>200))throw Error('请检查检索范围和关键词。')
 if(action==='lookup'&&(packet.scope==='origin'||packet.scope.startsWith('trace_'))){
  if(!/^N-[0-9]{3,12}$/.test(packet.body))throw Error('来源节点无效。')
  if(packet.refId!==undefined&&packet.scope!=='trace_message')throw Error('只能定位原始传话。')
 }
 if(action==='lookup'&&packet.scope==='versions'&&!/^[a-f0-9]{64}$/.test(packet.hash))throw Error('请选择要追溯的有效经验。')
 if(packet.mailIds!==undefined&&!/^(?:none|[a-f0-9]{32}(?:,[a-f0-9]{32}){0,7})$/.test(packet.mailIds))throw Error('请重新选择随包传话，最多 8 条。')
 if(action==='correct'&&!/^[a-f0-9]{64}$/.test(packet.hash))throw Error('请重新选择要修正的经验。')
 if(packet.refId!==undefined&&!/^[a-f0-9]{32}$/.test(packet.refId))throw Error('传话编号无效。')
 if(packet.picks!==undefined&&!/^[a-f0-9]{64}(,[a-f0-9]{64}){0,3}$/.test(packet.picks))throw Error('本轮重点无效。')
 if(action==='snapshot'&&!/^[a-f0-9]{40}$/.test(packet.sha))throw Error('请选择有效的快照。')
 if(action==='transfer'&&!['quota_reached','switch','stage'].includes(packet.reason))throw Error('请选择切换原因。')
 if(action==='confirm'&&!/^[a-f0-9]{64}$/.test(packet.hash))throw Error('请重新核对接力包。')
 if(!['choose','demo','status'].includes(action)){
  if(typeof key!=='string'||typeof revision!=='string'||!/^[a-f0-9]{32}$/.test(revision))throw Error('请刷新选中的项目。')
  packet.revision=revision
 }
 return packet
}
// Keep credentials and other unrelated parent process settings out of the worker.
function environment(){
 const env={}
 for(const key of ['SystemRoot','windir','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','ProgramData','ProgramFiles','ProgramFiles(x86)','HOMEPATH','HOMEDRIVE','USERNAME','COMPUTERNAME','USERDOMAIN','SystemDrive'])if(process.env[key])env[key]=process.env[key]
 return env
}
function invoke(dir,packet){
 return new Promise((resolve,reject)=>{
  const child=spawn(path.join(dir,'RelayHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','ignore'],shell:false,cwd:dir,env:environment()})
  let size=0
  const chunks=[]
  const fail=()=>reject(Error('接力工具未返回结果，请刷新核对现场后重试。'))
  child.once('error',fail)
  child.stdin.on('error',()=>{})
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size<=8*1024*1024)chunks.push(chunk)})
  child.once('close',code=>{
   if(code!==0||size>8*1024*1024)return fail()
   try{
    const reply=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if(reply.ok&&reply.data)return resolve(reply.data)
    reject(Error(reply.error||'项目读取失败。'))
   }catch{fail()}
  })
  child.stdin.end(JSON.stringify(packet),'utf8')
 })
}
async function pick(dialog,win,initial){
 const answer=await dialog.showOpenDialog(win,{...(initial?{defaultPath:initial}:{}),title:'选择可信的本地接力项目',properties:['openDirectory']})
 if(answer.canceled||answer.filePaths.length!==1)return null
 const root=answer.filePaths[0]
 if(!/^[a-z]:[\\/]/i.test(root)||root.length<=3)throw Error('请选本机的项目子目录。')
 const lock=path.join(root,'.workbench','LOCK.json')
 for(const entry of [root,path.dirname(lock),lock]){
  try{
   const stat=await fs.lstat(entry)
   if(stat.isSymbolicLink())throw Error('请选择真实的本机目录。')
   if(entry===lock)return {root,action:'status'}
  }catch(e){if(e.code!=='ENOENT')throw e;break}
 }
 const confirmation=await dialog.showMessageBox(win,{type:'question',title:'初始化项目',message:'在这个目录启用 Relay？',
  detail:root+'\n\n将按需初始化本地 Git，增补 AGENTS.md 和 CLAUDE.md，并创建 .workbench。保留既有规则。请先确认目录可信，且已暂停其他写入。',
  buttons:['确认初始化','取消'],defaultId:1,cancelId:1,noLink:true})
 return confirmation.response===0?{root,action:'init'}:null
}
async function demoRoot(app){
 const name='Atlas-'+randomUUID().slice(0,8)
 const home=app.getPath('userData')
 // Source previews may run inside a Git checkout. Keep examples out of its tree.
 for(let dir=home;dir!==path.dirname(dir);dir=path.dirname(dir)){
  try{await fs.lstat(path.join(dir,'.git'))}
  catch(e){if(e.code==='ENOENT')continue;throw e}
  return path.join(app.getPath('documents'),'Patter','Relay Samples',name)
 }
 return path.join(home,'Relay Samples',name)
}
function createWorkbench({app,dialog},getWindow,pins,resources=process.resourcesPath){
 const dir=path.resolve(resources,'relay')
 let selected=null,busy=false,pair=null
 const windows=new Map()
 return async input=>{
  const packet=request(input)
  if(busy)throw Error('上一个操作仍在进行，请稍后刷新。')
  busy=true
  try{
   if(packet.action==='status'&&!selected)return null
   await validate(dir,pins)
   if(packet.action==='choose'||packet.action==='demo'){
    if(pair)throw Error('请先还原并排窗口，再切换项目。')
    const choice=packet.action==='choose'?await pick(dialog,getWindow(),packet.initial):{action:'demo',root:await demoRoot(app)}
    if(!choice)return {canceled:true}
    const result=await invoke(dir,choice)
    windows.clear()
    selected={root:choice.root,key:randomUUID()}
    return {...result,key:selected.key}
   }
   if(packet.action!=='status' && input.key!==selected?.key)throw Error('项目已切换，请刷新。')
   if(!selected)throw Error('请先选择项目。')
   if(packet.action==='note'){
    const pick=await dialog.showOpenDialog(getWindow(),{title:'选择要预览的本机笔记',properties:['openFile'],filters:[{name:'Markdown',extensions:['md']}]})
    if(pick.canceled||pick.filePaths.length!==1)return {canceled:true}
    const note=pick.filePaths[0]
    if(!/^[a-z]:[\\/]/i.test(note)||!note.toLowerCase().endsWith('.md')||note.slice(2).includes(':')||/[\\/]\.workbench[\\/]/i.test(note))
     throw Error('请选择普通本机 Markdown 文件。')
    packet.notePath=note
   }
   if(packet.action==='focus'||packet.action==='dock'||packet.action==='restore'){
    const action=packet.action
    const target=action==='restore'?pair:windows.get(packet.windowId)
    if(!target||action!=='restore'&&target.revision!==packet.revision)throw Error('请重新查找窗口。')
    if(action==='dock'&&pair)throw Error('请先还原原来的窗口。')
    const win=getWindow()
    const owner=Number(win.getNativeWindowHandle().readBigUInt64LE(0))
    if(!Number.isSafeInteger(owner)||owner<1||action==='restore'&&owner!==pair.owner)throw Error('主窗口已变化。')
    Object.assign(packet,{agent:target.agent,client:target.client,caption:target.caption,owner})
    if(action==='dock')packet.minWidth=Math.ceil(win.getMinimumSize()[0]*require('electron').screen.getDisplayMatching(win.getBounds()).scaleFactor)
    if(action==='restore')packet.placement=pair.placement
    delete packet.windowId
   }
   const response=await invoke(dir,{...packet,root:selected.root})
   if(packet.action==='windows'){
    windows.clear()
    response.windowsFor=packet.agent
    response.windows=response.windows.map(({client,caption})=>{
     const id=randomUUID()
     windows.set(id,{client,caption,agent:packet.agent,revision:packet.revision})
     return {id,caption}
    })
   }
   if(packet.action==='dock')pair={agent:packet.agent,client:packet.client,owner:packet.owner,placement:response.placement}
   if(packet.action==='restore')pair=null
   delete response.placement
   return {...response,key:selected.key,docked:pair?.agent||''}
  }finally{busy=false}
 }
}
module.exports={createWorkbench}
