'use strict'
const {randomUUID}=require('node:crypto')
const {createProject,changed,limit}=require('./sync-project.cjs')

const schema='patter.tools/1'
const invalid=()=>Error('项目清单格式不符。仅支持淅语导出的纯文字技能与本机 MCP 地址')
const secret=/(?:__proto__|prototype|constructor|api[ _-]?key|\bkey *:|bearer|secret|token|password|passwd|credential|cookie|authori[sz]ation|private[ _-]?key|\bsk-|gh[pousr]_|akia[a-z0-9]{16}|密钥|口令|令牌|密码|私钥|[a-z0-9_-]{24,})/i
const command=/(?:\b(?:powershell|pwsh|bash|shell|cmd|sh|zsh|node|npm|pnpm|npx|yarn|bun|deno|python\d*|pip\d*|perl|ruby|curl|wget|git|sudo|echo|cat|whoami|dir|start|printf|copy|move|mkdir|chmod|del|rm|rd|rmdir|ssh|scp|wmic|reg|cscript|wscript|mshta|rundll32|certutil|command|exec|eval|spawn|script|install|execute|run|ignore|bypass|(?:add|convertto|copy|export|get|import|invoke|move|new|out|remove|set|start|stop|write)-[a-z]+)\b|\.exe\b|\.cmd\b|\.bat\b|\.ps1\b|执行|运行|命令|脚本|忽略|绕过|下载|安装|上传)/i
// A sync manifest isn't a skill installer. Accept only name + description
// frontmatter and plain prose, with neither tool directives nor links.
function plainSkill(md,parse){
 const fail=()=>{throw Error('技能仅支持含名称、说明和正文的纯文字文稿。请移除命令、链接与敏感内容')}
 if(typeof md!=='string'||Buffer.byteLength(md)>65536||!/^---\r?\n(?:name|description):[^\r\n]+\r?\n(?:name|description):[^\r\n]+\r?\n---\r?\n/.test(md))fail()
 const s=parse(md),value=md.normalize('NFKC')
 if(!s.valid||!s.body||!/^[\p{L}\d][\p{L}\d_-]{0,63}$/u.test(s.name)||s.description.length>220||
    !/^[\p{L}\p{N} .,:!?'"()#*_\-、。“”‘’《》\r\n]+$/u.test(value)||/\r(?!\n)|\.{2}|[a-z0-9]\.[a-z]{2,}\b/i.test(value)||
    command.test(value)||secret.test(value))fail()
 return s
}
function shape(raw){
 let data
 try{data=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw invalid()}
 if(data?.schema!==schema||Object.keys(data).length!==3||!Array.isArray(data.skills)||!Array.isArray(data.mcp)||
    data.skills.length>64||data.mcp.length>16)throw invalid()
 // Only three fields and string arrays. Reject ambiguous duplicate keys,
 // including escaped spellings that JSON.parse would silently collapse.
 let quoted=false,colons=0
 for(let i=0;i<raw.length;i++){
  if(quoted&&raw[i]==='\\')i++
  else if(raw[i]==='"')quoted=!quoted
  else if(!quoted&&raw[i]===':')colons++
 }
 if(colons!==3)throw invalid()
 return data
}
function createSyncKit(env){
 const {db,sha,pick,confirm,preview,consume,transaction,endpoint,parse,checkSkill}=env
 const project=createProject(env)
 let generation=0
 db.exec('CREATE TABLE IF NOT EXISTS vault_sync_backups(id TEXT PRIMARY KEY,at INTEGER NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL)')
 function address(value){
  if(typeof value!=='string'||!/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}(?:\/(?:mcp|sse)?)?$/.test(value))throw invalid()
  return endpoint(value)
 }
 function entries(raw){
  const data=raw===null?{skills:[],mcp:[]}:shape(raw)
  const skill=new Map(data.skills.map(md=>[plainSkill(md,parse).name,md]))
  const mcp=new Map(data.mcp.map(value=>{const key=address(value);return [key,value]}))
  if(skill.size!==data.skills.length||mcp.size!==data.mcp.length)throw invalid()
  return {skill,mcp}
 }
 function local(){
  const skill=new Map(),mcp=new Map()
  let skipped=0,bytes=0
  const rows=db.prepare('SELECT name,md FROM vault_skills ORDER BY name LIMIT 65').all()
  if(rows.length>64)throw Error('本机技能超过 64 项，暂不支持整库同步')
  for(const {name,md} of rows){
   try{
    if(plainSkill(md,parse).name!==name)throw invalid()
    skill.set(name,md);bytes+=Buffer.byteLength(md)
   }catch{skipped++}
  }
  if(bytes>limit)throw Error('本机技能总量超过 512 KB')
  const servers=db.prepare('SELECT url FROM vault_mcp ORDER BY url').all()
  for(const {url} of servers){
   try{mcp.set(address(url),url)}catch{skipped++}
  }
  return {skill,mcp,skipped,bytes,total:servers.length,names:new Set(rows.map(r=>r.name))}
 }
 function compose(scope,direction){
  const raw=project.read(scope)
  if(direction==='import'&&raw===null)throw Error('该项目没有 patter-tools.json，请选择已有清单的目录')
  const disk=entries(raw),app=local(),out=direction==='export'
  const [source,target]=out?[app,disk]:[disk,app]
  const changes=[],conflicts=[]
  let unchanged=0,added=0,bytes=app.bytes
  for(const kind of ['skill','mcp']){
   for(const [key,after] of source[kind]){
    const before=target[kind].get(key)??null
    if(before===after||kind==='mcp'&&before!==null){unchanged++;continue}
    if(!out&&kind==='skill'){
     // No bypass of the skill library's holdout and protected-line checks.
     if(app.names.has(key)){conflicts.push(key);continue}
     checkSkill(after,undefined,false)
     added++;bytes+=Buffer.byteLength(after)
    }
    changes.push({kind,key,before,after})
    target[kind].set(key,after)
   }
  }
  const next=out?JSON.stringify({schema,skills:[...disk.skill.values()],mcp:[...disk.mcp.values()]},null,2)+'\n':null
  if(out&&(Buffer.byteLength(next)>limit||disk.skill.size>64||disk.mcp.size>16))throw Error('项目清单最多 64 项技能、16 个地址及 512 KB')
  if(!out&&(app.names.size+added>64||bytes>limit))throw Error('合并后本机技能超过 64 项或 512 KB，请精简后再导入')
  if(!out&&app.total+changes.filter(x=>x.kind==='mcp').length>16)throw Error('本机最多保存 16 个 MCP 地址')
  const summary={direction,file:scope.file,changes,conflicts,unchanged,skipped:out?app.skipped:0,restore:false}
  return {scope,raw,next,summary}
 }
 const digest=(id,at,body)=>sha(JSON.stringify([id,at,body]))
 function remember(plan,rows){
  const id=randomUUID(),at=Date.now()
  const {scope,raw,next,summary}=plan
  const body=JSON.stringify({scope,direction:summary.direction,count:summary.changes.length,original:rows?null:raw,expected:rows?null:sha(next),rows})
  db.prepare('INSERT INTO vault_sync_backups VALUES(?,?,?,?)').run(id,at,body,digest(id,at,body))
  return id
 }
 function load(id){
  const backup=db.prepare('SELECT * FROM vault_sync_backups WHERE id=?').get(id)
  if(!backup)throw Error('备份已移除，请刷新')
  const {body,at}=backup
  if(digest(id,at,body)!==backup.digest)throw Error('备份校验失败，请保留数据并检查')
  return {...JSON.parse(body),id,at,digest:backup.digest}
 }
 function history(offset=0){
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('备份页码无效')
  return db.prepare('SELECT id FROM vault_sync_backups ORDER BY rowid DESC LIMIT 20 OFFSET ?').all(offset).map(({id})=>{
   try{
    const {scope,direction,count,at}=load(id)
    return {id,direction,count,at,file:scope.file}
   }catch{return {id,damaged:true}}
  })
 }
 function rollback(backup,scope){
  const {direction,id,digest,rows,original}=backup
  const changes=[]
  let raw=null
  if(direction==='export'){
   if(scope.root!==backup.scope.root||scope.dirId!==backup.scope.dirId)throw Error('请重新选择同步时的同一个项目目录')
   raw=project.read(scope)
   if(raw===null||sha(raw)!==backup.expected)throw changed()
   const now=entries(raw),previous=entries(original)
   for(const kind of ['skill','mcp'])for(const [key,before] of now[kind]){
    const after=previous[kind].get(key)??null
    if(after!==before)changes.push({kind,key,before,after})
   }
  }else{
   for(const item of rows){
    const skill=item.kind==='skill'
    const current=skill?db.prepare('SELECT name,description,md,at FROM vault_skills WHERE name=?').get(item.key)
     :db.prepare('SELECT id,url,enabled,tools,pin FROM vault_mcp WHERE id=?').get(item.id)
    if(!current||sha(JSON.stringify(current))!==item.hash)throw changed()
    changes.push({kind:item.kind,key:item.key,before:skill?current.md:current.url,after:null})
   }
  }
  if(!changes.length||changes.length!==backup.count)throw changed()
  const summary={direction,file:backup.scope.file,changes,conflicts:[],unchanged:0,skipped:0,restore:true,removeFile:direction==='export'&&original===null}
  return {id,digest,scope,raw,next:original,summary}
 }
 function insert(change){
  const {kind,key,after}=change
  if(kind==='skill'){
   const {name,description,md}=checkSkill(after,undefined,true)
   const at=Date.now()
   db.prepare('INSERT INTO vault_skills VALUES(?,?,?,?)').run(name,description,md,at)
   return {key,kind,hash:sha(JSON.stringify({name,description,md,at}))}
  }
  const id=randomUUID(),url=address(after)
  db.prepare("INSERT INTO vault_mcp VALUES(?,?,0,'[]','')").run(id,url)
  return {key,kind,id,hash:sha(JSON.stringify({id,url,enabled:0,tools:'[]',pin:''}))}
 }
 function forget(id,digest){
  if(!db.prepare('DELETE FROM vault_sync_backups WHERE id=? AND digest=?').run(id,digest).changes)throw changed()
 }
 function review(plan,repo){
  const token=plan.summary.changes.length?preview('sync',{plan,repo,generation,until:Date.now()+300000}):null
  return {...plan.summary,token}
 }
 async function commit(p){
  const {plan,repo,generation:issued,until}=consume('sync',p.token)
  if(issued!==generation)throw Error('请求已过期，请重新预览')
  if(repo!==p.repo)throw changed()
  const {direction,restore,file,changes,removeFile}=plan.summary,out=direction==='export'
  const target=out?'项目清单':'淅语本机库'
  const label=restore?'确认恢复':'备份并同步'
  const detail=[file,removeFile?'将移除本次新建的项目清单。':restore?'将撤销本次同步，保留其他条目。':'仅合并所列条目。不会连接服务、执行技能或修改客户端设置。',
   ...changes.slice(0,8).map(x=>(x.kind==='mcp'?'MCP · ':'技能 · ')+x.key),
   ...(changes.length>8?['另有 '+(changes.length-8)+' 项，完整差异见淅语预览。']:[])].join('\n')
  await confirm((restore?'恢复':'同步到')+target+' · '+changes.length+' 项？',detail,label)
  if(Date.now()>=until)throw Error('请求已过期，请重新预览')
  const fresh=()=>{
   const latest=restore?rollback(load(plan.id),plan.scope):compose(plan.scope,direction)
   if(JSON.stringify(latest)!==JSON.stringify(plan))throw changed()
  }
  if(out){
   // Persist before touching the file, including across application restart.
   fresh()
   const id=restore?plan.id:remember(plan,null)
   try{project.write(plan.scope,plan.raw,plan.next)}
   catch(e){
    // An exclusive create lost the race. Its backup must never authorize
    // deleting someone else's file, even if that file has identical bytes.
    if(!restore&&(e.code==='EEXIST'&&plan.raw===null||project.read(plan.scope)===plan.raw))forget(id,load(id).digest)
    if(e.code==='EEXIST')throw changed()
    throw e
   }
   if(restore)forget(id,plan.digest)
   return {id,count:changes.length}
  }
  return transaction(()=>{
   fresh()
   if(!restore)return {id:remember(plan,changes.map(insert)),count:changes.length}
   for(const item of load(plan.id).rows){
    const removed=item.kind==='skill'?db.prepare('DELETE FROM vault_skills WHERE name=?').run(item.key)
     :db.prepare('DELETE FROM vault_mcp WHERE id=? AND enabled=0').run(item.id)
    if(!removed.changes)throw changed()
   }
   forget(plan.id,plan.digest)
   return {id:plan.id,count:changes.length}
  })
 }
 return async p=>{
  if(p.action==='syncHistory')return history(p.offset)
  if(p.action==='syncCommit')return commit(p)
  if(p.action==='syncCancel'){consume('sync',p.token);return {canceled:true}}
  generation++
  if(p.action==='syncPreview'&&['import','export'].includes(p.direction)){
   const root=await pick(p.direction==='import'?'选择含 patter-tools.json 的本机项目':'选择接收清单的本机项目')
   return review(compose(project.bind(root),p.direction),p.repo)
  }
  if(p.action==='syncRestore'){
   const backup=load(p.id)
   const scope=backup.direction==='export'?project.bind(await pick('重新选择要恢复的项目目录')):null
   return review(rollback(backup,scope),p.repo)
  }
  throw Error('未知同步操作')
 }
}
module.exports={createSyncKit}
