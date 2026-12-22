'use strict'
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {Worker}=require('node:worker_threads')

const KB=1024,MB=KB*KB
const document=/\.(?:txt|md|markdown|rst|csv|tsv|srt|vtt|log)$/i
const snapshot=/\.(?:json|jsonl|html?|css|scss|less|jsx?|tsx?|mjs|cjs|vue|py|go|rs|java|rb|c|cpp|h|hpp|swift|kt|sql|xml|ya?ml|toml|svg|pdf|png|jpe?g|webp|gif|wav|mp3|docx|xlsx|pptx)$/i
const privateName=/(?:^\.|^node_modules$|^latest\.yml$|^patter-data$|^patter-bootstrap$|^preview-data$|^appdata$|^windows$|^programdata$|^program files(?: \(x86\))?$|auth\.json|id_rsa|passwd|password|credentials?|private[-_]?key|api[-_]?key|secret|token|cookie|keychain)/i
const invalid=name=>!name||name.length>240||privateName.test(name)||/[\x00-\x1f:\\/*?"<>|\u202a-\u202e\u2066-\u2069]|[. ]$|^(?:com[1-9]|lpt[1-9]|aux|nul|prn|con)(?:\.|$)/i.test(name)
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
const linked=()=>Error('无法处理链接、重定向或非常规文件，请选择普通项目目录')
const changed=()=>Error('内容或路径有变化，请刷新并重新预览')
const exists=(file,dir)=>{
 const info=stat(file)
 if(!info)return
 if(info.isSymbolicLink()||(dir?!info.isDirectory():!info.isFile()||info.nlink!==1)||fs.realpathSync.native(file)!==file)throw linked()
 return info
}
function validName(rel,docs){
 if(typeof rel!=='string'||rel.length>1100||rel.split('/').some(invalid)||!(document.test(rel)||!docs&&snapshot.test(rel)))throw Error('请使用工作区内允许的相对文件名')
}
function createFiles({db,engine,home,sha,live,pick,confirm,preview,consume,transaction}){
 const boundary=engine('sandboxGuard650')
 const roots=new Map()
 let job
 db.exec('CREATE TABLE IF NOT EXISTS vault_blobs(hash TEXT PRIMARY KEY,data BLOB NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS vault_snapshots(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,label TEXT NOT NULL,at INTEGER NOT NULL,manifest TEXT NOT NULL,digest TEXT NOT NULL,bytes INTEGER NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS vault_journal(workspace TEXT PRIMARY KEY,backup TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS vault_undo(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,rel TEXT NOT NULL,previous BLOB,expected TEXT)')
 const mount=(root,round)=>{
  if(!path.isAbsolute(root)||root.startsWith('\\\\')||path.dirname(root)===root||root.replace(/^([a-z]:\\Users\\[^\\]+)\\AppData\\Local\\Temp\\/i,'$1\\Temp\\').split(path.sep).slice(1).some(name=>privateName.test(name)))throw Error('请选择本机普通项目文件夹')
  const dir=exists(root,true)
  if(!dir||!boundary.evaluatePathAccess({taskWorkspaceDir:root,targetPath:root}).allowed)throw linked()
  roots.set(round,{root,key:sha(root),ino:dir.ino,dev:dir.dev})
 }
 function authorize(round){
  const scope=roots.get(round)
  if(!scope)throw Error('请先选择项目文件夹')
  const dir=exists(scope.root,true)
  if(!dir||scope.ino!==dir.ino||scope.dev!==dir.dev)throw changed()
  return scope
 }
 function target(scope,rel,write=false,create=false){
  validName(rel,false)
  const {root}=scope
  const d=exists(root,true)
  if(!d||scope.ino!==d.ino||scope.dev!==d.dev)throw changed()
  const file=path.join(root,rel)
  let dir=root
  for(const name of rel.split('/').slice(0,-1)){
   dir=path.join(dir,name)
   if(!exists(dir,true)&&create){fs.mkdirSync(dir);exists(dir,true)}
  }
  const verdict=boundary.evaluatePathAccess({taskWorkspaceDir:root,targetPath:file,boundary:write?'task-only':'read-only',operation:write?'write':'read'})
  if(!verdict.allowed||verdict.realTarget!==file)throw linked()
  return {file,info:exists(file,false)}
 }
 function read(scope,rel,docs=false){
  validName(rel,docs)
  const {file,info}=target(scope,rel)
  if(!info)return null
  if(info.size>(docs?512*KB:8*MB))throw Error(docs?'每份文稿最多 512 KB':'快照仅支持单文件不超过 8 MB 的项目')
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
  let data
  try{
   const next=fs.fstatSync(fd)
   if(next.ino!==info.ino||next.dev!==info.dev||next.nlink!==1||next.size!==info.size)throw changed()
   data=Buffer.alloc(info.size)
   if(fs.readSync(fd,data)!==info.size||fs.fstatSync(fd).size!==info.size)throw changed()
  }finally{fs.closeSync(fd)}
  if(docs&&(data.includes(0)||!require('node:buffer').isUtf8(data)))throw Error('请选择 UTF-8 文本文件')
  return {data,hash:sha(data),bytes:data.length,mode:info.mode&0o777}
 }
 function scan(scope,docs){
  const map=new Map()
  let bytes=0,skipped=0,visited=0
  function walk(dir,prefix){
   if(!exists(dir,true))throw changed()
   for(const name of fs.readdirSync(dir).sort()){
    if(++visited>6000||prefix.length>970)throw Error('目录层级或文件过多，请选择更小的项目')
    const rel=prefix+name,file=path.join(dir,name)
    if(invalid(name)||file===home){skipped++;continue}
    const info=stat(file)
    if(!info)throw changed()
    if(info.isSymbolicLink()||info.isFile()&&info.nlink!==1){
     if(!docs)throw linked()
     skipped++;continue
    }
    if(info.isDirectory()){walk(file,rel+'/');continue}
    if(!document.test(name)&&(docs||!snapshot.test(name))||docs&&info.size>512*KB){skipped++;continue}
    if(map.size>=1000||!docs&&bytes+info.size>32*MB)throw Error('请选择更小的目录，每次最多 1000 份文件、32 MB')
    map.set(rel,docs?null:read(scope,rel))
    bytes+=info.size
   }
  }
  walk(scope.root,'')
  return {map,bytes,skipped}
 }
 const asHash=entry=>entry?.hash??null
 const manifest=map=>JSON.stringify(Array.from(map,([rel,item])=>[rel,item.hash,item.bytes,item.mode]))
 function capture(scope,label,current){
  const {map,bytes,skipped}=current
  const id=randomUUID(),at=Date.now(),body=manifest(map)
  transaction(()=>{
   if(db.prepare('SELECT count(*) n FROM vault_snapshots WHERE workspace=?').get(scope.key).n>=50)throw Error('每个项目最多 50 个快照，请先移除旧快照')
   const add=db.prepare('INSERT OR IGNORE INTO vault_blobs VALUES(?,?)')
   for(const item of map.values())add.run(item.hash,item.data)
   if(db.prepare('SELECT sum(length(data)) AS n FROM vault_blobs').get().n>512*MB)throw Error('快照总量已满，请先移除旧快照')
   db.prepare('INSERT INTO vault_snapshots VALUES(?,?,?,?,?,?,?)').run(id,scope.key,label,at,body,sha(body),bytes)
  })
  return {id,label,at,count:map.size,bytes,skipped}
 }
 function load(scope,id){
  const snap=db.prepare('SELECT * FROM vault_snapshots WHERE id=? AND workspace=?').get(id,scope.key)
  if(!snap)throw Error('快照不存在，请刷新项目')
  if(sha(snap.manifest)!==snap.digest)throw Error('快照清单校验未通过')
  const map=new Map()
  const get=db.prepare('SELECT data FROM vault_blobs WHERE hash=?')
  for(const [rel,hash,bytes,mode] of JSON.parse(snap.manifest)){
   validName(rel,false)
   const data=get.get(hash)?.data
   if(!data||data.length!==bytes||sha(data)!==hash)throw Error('快照内容缺失或校验未通过')
   map.set(rel,{hash,bytes,data:Buffer.from(data),mode})
  }
  return {map,label:snap.label}
 }
 const journal=scope=>db.prepare('SELECT backup FROM vault_journal WHERE workspace=?').get(scope.key)?.backup
 function state(round){
  if(!roots.has(round))return {root:'',files:[],snapshots:[]}
  const scope=authorize(round),{root,key}=scope
  if(round===4){
   const {map,skipped}=scan(scope,true)
   const undo=db.prepare('SELECT id,rel FROM vault_undo WHERE workspace=? ORDER BY rowid DESC LIMIT 1').get(key)
   return {root,files:[...map.keys()],skipped,undo}
  }
  const snapshots=db.prepare('SELECT id,label,at,bytes,json_array_length(manifest) AS count FROM vault_snapshots WHERE workspace=? ORDER BY rowid DESC').all(key)
  return {root,snapshots,recover:journal(scope)}
 }

 // Write a flushed sibling first. Before each replace, repeat all checks,
 // including a digest of the current bytes. Never follow a reparse point.
 function save(scope,rel,expected,next){
  const {file}=target(scope,rel,true,!!next)
  const verify=()=>{if(asHash(read(scope,rel))!==expected)throw changed()}
  verify()
  if(!next){fs.unlinkSync(file);return}
  const temp=path.join(path.dirname(file),'.vault-'+randomUUID()+'.tmp')
  fs.writeFileSync(temp,next.data,{flag:'wx',mode:next.mode||0o600,flush:true})
  try{
   if(!exists(temp,false)||sha(fs.readFileSync(temp))!==next.hash)throw changed()
   verify()
   if(expected===null){
    // Exclusive create even if someone races to claim the new filename.
    fs.linkSync(temp,file)
    fs.unlinkSync(temp)
   }else fs.renameSync(temp,file)
  }finally{
   if(exists(temp,false))fs.unlinkSync(temp)
  }
 }
 function changeList(current,next){
  const changes=[]
  for(const rel of new Set([...current.keys(),...next.keys()])){
   const a=current.get(rel),b=next.get(rel)
   if(asHash(a)!==asHash(b))changes.push({rel,kind:!a?'add':!b?'remove':'modify',before:a?.bytes,after:b?.bytes})
  }
  return changes
 }
 function diff(scope,id){
  const current=scan(scope,false),next=load(scope,id)
  const changes=changeList(current.map,next.map)
  const token=preview('restore',{id,key:scope.key,digest:sha(manifest(current.map)),count:changes.length})
  return {id,token,changes,skipped:current.skipped,label:next.label}
 }
 async function restore(scope,token){
  const plan=consume('restore',token)
  if(plan.key!==scope.key||!plan.count)throw Error('请先核对当前工作区差异')
  const {map:next,label}=load(scope,plan.id)
  await confirm('恢复「'+label+'」的 '+plan.count+' 份变更？',scope.root+'\n将先保存恢复前快照。当前新增的受管文件也会按清单移除。','备份并恢复')
  const current=scan(scope,false)
  if(sha(manifest(current.map))!==plan.digest)throw changed()
  const changes=changeList(current.map,next)
  if(!changes.length)throw changed()
  const backup=transaction(()=>{
   const copy=capture(scope,'恢复前 · '+new Date().toLocaleString('zh-CN'),current)
   db.prepare('INSERT OR REPLACE INTO vault_journal VALUES(?,?)').run(scope.key,copy.id)
   return copy
  })
  const clear=()=>db.prepare('DELETE FROM vault_journal WHERE workspace=?').run(scope.key)
  const completed=[]
  try{
   for(const {rel} of changes){
    save(scope,rel,asHash(current.map.get(rel)),next.get(rel))
    completed.push(rel)
   }
   if(changeList(scan(scope,false).map,next).length)throw changed()
   clear()
  }catch{
   try{
    // An external edit may block one rollback. Still undo unrelated changes.
    let incomplete=false
    for(const rel of completed.reverse()){
     try{save(scope,rel,asHash(next.get(rel)),current.map.get(rel))}
     catch{incomplete=true}
    }
    if(incomplete||changeList(scan(scope,false).map,current.map).length)throw changed()
    clear()
   }catch{throw Error('恢复未完成，已保留恢复前备份，请刷新并核对差异')}
   throw Error('恢复失败，已撤回本次改动并保留备份')
  }
  return {backup,count:changes.length}
 }
 async function snapshots(p,scope){
  if(p.action==='capture'){
   const label=typeof p.label==='string'?p.label.trim():''
   if(!label||label.length>64||/[\r\n]/.test(label))throw Error('快照名称请填写 1 到 64 个字')
   return capture(scope,label,scan(scope,false))
  }
  if(p.action==='diff')return diff(scope,p.id)
  if(p.action==='restore')return restore(scope,p.token)
  if(p.action==='forget'){
   if(journal(scope)===p.id)throw Error('请保留未完成恢复的备份')
   const {label}=load(scope,p.id)
   await confirm('移除快照「'+label+'」？','工作区文件保持原样。移除后无法再从此快照恢复。','移除快照')
   transaction(()=>{
    db.prepare('DELETE FROM vault_snapshots WHERE workspace=? AND id=?').run(scope.key,p.id)
    db.exec('DELETE FROM vault_blobs WHERE hash NOT IN (SELECT json_extract(value,\'$[1]\') FROM vault_snapshots,json_each(manifest))')
   })
   return state(18)
  }
  throw Error('未知快照操作')
 }
 function task(name,text){
  if(!['unique','sort','trim','count'].includes(name))throw Error('请选择内置任务')
  const start=Date.now()
  return new Promise((resolve,reject)=>{
   const worker=job=new Worker(path.join(__dirname,'vault-work.cjs'),{workerData:{task:name,text},env:{},resourceLimits:{maxOldGenerationSizeMb:48,maxYoungGenerationSizeMb:8,stackSizeMb:2}})
   const timer=setTimeout(()=>finish(null,'任务已超时，请缩小文稿后重试'),5000)
   function finish(data,error){
    if(job!==worker)return
    job=null
    clearTimeout(timer)
    void worker.terminate()
    if(error)reject(Error(error))
    else resolve({...data,ms:Date.now()-start})
   }
   worker.once('error',()=>finish(null,'任务运行失败，请检查文件大小'))
   worker.once('exit',()=>finish(null,'任务已停止'))
   worker.once('message',data=>finish(data))
  })
 }
 function propose(scope,rel,text,expected,undo=false){
  const before=read(scope,rel,true)
  if(asHash(before)!==expected)throw changed()
  if(!(undo&&text===null)&&(typeof text!=='string'||text.includes('\0')||!text.isWellFormed()||Buffer.byteLength(text)>512*KB))throw Error('文稿请使用 512 KB 以内的文本')
  const next=text===null?null:{data:Buffer.from(text),hash:sha(text),mode:before?.mode}
  if(asHash(next)===expected)throw Error('内容没有修改')
  const token=preview('write',{key:scope.key,rel,expected,next})
  return {token,rel,before:before?.data.toString('utf8')??null,after:text,bytes:next?.data.length||0}
 }
 async function files(p,scope){
  const {rel,action}=p
  if(action==='previewWrite')return propose(scope,rel,p.text,p.expected)
  if(action==='previewUndo'){
   const last=db.prepare('SELECT * FROM vault_undo WHERE workspace=? AND id=?').get(scope.key,p.id)
   if(!last)throw Error('没有可撤销的记录')
   return propose(scope,last.rel,last.previous===null?null:Buffer.from(last.previous).toString('utf8'),last.expected,true)
  }
  if(action==='commit'){
   const plan=consume('write',p.token)
   if(plan.key!==scope.key)throw changed()
   const {rel,expected,next}=plan
   const verb=next?(expected?'替换':'新建'):'移除'
   await confirm(verb+'「'+rel+'」？',path.join(scope.root,rel)+'\n'+(next?next.data.length+' 字节\n'+next.data.toString('utf8').slice(0,260):'撤销新建文件，将从磁盘移除。'),verb+'文件')
   const old=read(scope,rel,true)
   if(expected!==asHash(old))throw changed()
   const undoId=randomUUID()
   let saved=false
   try{
    transaction(()=>{
     db.prepare('DELETE FROM vault_undo WHERE workspace=?').run(scope.key)
     db.prepare('INSERT INTO vault_undo VALUES(?,?,?,?,?)').run(undoId,scope.key,rel,old?.data??null,asHash(next))
     save(scope,rel,expected,next)
     saved=true
    })
   }catch(error){
    // SQLite may fail to commit after the file was replaced. Respect newer edits.
    if(saved){
     try{save(scope,rel,asHash(next),old)}
     catch{throw Error('保存撤销记录失败，未能撤回写入，请核对磁盘上的文件')}
    }
    throw error
   }
   return {undoId,rel}
  }
  if(!['read','work'].includes(action))throw Error('未知文稿操作')
  const item=read(scope,rel,true)
  if(!item)throw Error('未找到文件，请刷新列表')
  const text=item.data.toString('utf8')
  if(action==='read')return {text,hash:item.hash}
  if(p.expected!==undefined&&p.expected!==item.hash)throw changed()
  return {...await task(p.task,text),hash:item.hash}
 }
 async function run(p){
  const {round,action}=p
  if(action==='choose'){
   const selected=await pick(round===4?'选择文稿工作区':'选择快照工作区')
   mount(selected,round)
   return state(round)
  }
  if(action==='release')roots.delete(round)
  if(action==='release'||action==='state')return state(round)
  const scope=authorize(round)
  return round===4?files(p,scope):snapshots(p,scope)
 }
 return {run,dispose:()=>job?.terminate()}
}
module.exports={createFiles}
