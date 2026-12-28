'use strict'
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const digest=s=>crypto.createHash('sha256').update(s).digest('hex')
function check(cancelled){if(cancelled?.())throw Error('已取消，两个来源均未改动')}
// Resolve 8.3 aliases at the directory boundary. Later checks compare that
// fixed path to the current filesystem, never two fresh resolutions of it.
const samePath=(a,b)=>path.relative(a,b)===''
function assertOrdinaryPath(dir,mayCreate=false){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||/^[/\\]{2}/.test(dir))throw Error('请选择本机独立资料目录')
 const full=path.resolve(dir)
 if(samePath(full,path.parse(full).root))throw Error('请选择本机独立资料目录')
 let existing=full
 if(mayCreate&&!fs.existsSync(existing))existing=path.dirname(existing)
 if(!fs.lstatSync(existing).isDirectory())throw Error('请选择本机独立资料目录')
 // A Node permission sandbox can grant a directory without granting its
 // parents. Start at the highest readable ancestor. A grant must itself be
 // canonical, so no hidden ancestor can redirect us to another directory.
 let current=path.parse(existing).root
 if(process.permission){
  current=existing
  while(path.dirname(current)!==current&&process.permission.has('fs.read',path.dirname(current)))current=path.dirname(current)
 }
 let real=fs.realpathSync.native(current)
 if(!samePath(real,current)||fs.lstatSync(current).isSymbolicLink())throw Error('资料目录不允许经过联接或符号链接')
 const relative=path.relative(current,existing)
 for(const part of relative.split(path.sep).filter(Boolean)){
  const next=path.join(current,part),st=fs.lstatSync(next)
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('资料目录不允许经过联接或符号链接')
  const resolved=fs.realpathSync.native(next)
  if(!samePath(path.dirname(resolved),real))throw Error('资料目录不允许经过联接或符号链接')
  current=next;real=resolved
 }
 return existing===full?real:path.join(real,path.basename(full))
}
function sha256File(file,cancelled){
 const fd=fs.openSync(file,'r'),block=Buffer.allocUnsafe(128*1024),hash=crypto.createHash('sha256')
 try{let n;while((n=fs.readSync(fd,block,0,block.length,null))){check(cancelled);hash.update(block.subarray(0,n))}}
 finally{fs.closeSync(fd)}
 return hash.digest('hex')
}
function ordinary(dir,mayCreate=false){
 return assertOrdinaryPath(dir,mayCreate)
}
function separate(...dirs){
 for(const a of dirs)for(const b of dirs){
  if(a===b)continue
  const rel=path.relative(a,b)
  if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('目录不能重叠或互相包含')
 }
 if(new Set(dirs).size!==dirs.length)throw Error('请选择不同的资料目录')
}
function listRelativeFiles(root,cancelled){
 const all=[]
 function walk(dir,depth){
  check(cancelled)
  if(depth>42)throw Error('资料目录层级过深')
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   const full=path.join(dir,e.name)
   if(e.isDirectory())walk(full,depth+1)
   else if(e.isFile())all.push(path.relative(root,full))
   else throw Error('目录中有链接或特殊文件，已停止')
  }
 }
 walk(root,0)
 return all.sort()
}
function inspectJunctionReadOnly(junctionPath,expectedTarget=null){
 if(!junctionPath)return {configured:false,intact:true,isLink:false,matchesExpected:true,resolvedTarget:null}
 try{
  const isLink=fs.lstatSync(junctionPath).isSymbolicLink(),resolvedTarget=fs.realpathSync.native(junctionPath)
  const matchesExpected=!expectedTarget||samePath(resolvedTarget,fs.realpathSync.native(expectedTarget))
  return {configured:true,intact:isLink&&matchesExpected,isLink,matchesExpected,resolvedTarget}
 }catch{return {configured:true,intact:false,isLink:false,matchesExpected:false,resolvedTarget:null}}
}
function scan(dir,cancelled){
 return listRelativeFiles(dir,cancelled).map(rel=>{
  check(cancelled)
  const file=path.join(dir,rel),st=fs.lstatSync(file)
  if(!st.isFile()||!samePath(file,fs.realpathSync.native(file)))throw Error('文件路径已变化，请重新预检')
  return {rel,size:st.size,sha:sha256File(file,cancelled)}
 })
}
const key=s=>process.platform==='win32'?s.toLowerCase():s
function plan(previewDir,prodDir,junctionPath,cancelled){
 const a=ordinary(previewDir),b=ordinary(prodDir,true)
 separate(a,b)
 const incoming=scan(a,cancelled),base=fs.existsSync(b)?scan(b,cancelled):[]
 const targets=new Map(base.map(e=>[key(e.rel),e.sha]))
 const taken=new Set([...targets.keys(),...incoming.map(e=>key(e.rel))])
 const rows=incoming.map(({rel,size,sha})=>{
  const hash=targets.get(key(rel)),kind=!hash?'new':sha===hash?'identical':'conflict'
  let dest=rel
  if(kind==='conflict'){
   dest=rel+'.preview-copy'
   let i=0
   while(taken.has(key(dest))&&targets.get(key(dest))!==sha){
    dest=rel+'.'+sha.slice(0,8)+(i?'.'+i:'')+'.preview-copy';i++
   }
   taken.add(key(dest))
  }
  return {rel,size,sha,kind,dest,copy:targets.get(key(dest))!==sha}
 })
 const junction=inspectJunctionReadOnly(junctionPath,b)
 const count=k=>rows.filter(r=>r.kind===k).length
 const fingerprint=digest(JSON.stringify({a,b,base,incoming,junction}))
 const info={migrationId:crypto.randomUUID(),sourceDir:a,targetDir:b,mode:'dry_run',junction,
  previewFileCount:rows.length,prodFileCount:base.length,previewBytes:rows.reduce((s,r)=>s+r.size,0),
  newFiles:count('new'),conflictFiles:count('conflict'),identicalFiles:count('identical'),
  status:junction.intact?'passed':'failed',fingerprint,ranAt:new Date().toISOString(),
  conflicts:rows.filter(r=>r.kind==='conflict').slice(0,60).map(({rel,dest})=>({rel,dest}))}
 return {info,base,rows}
}
function runMigrationDryRun({previewDir,prodDir,junctionPath,cancelled}){return plan(previewDir,prodDir,junctionPath,cancelled).info}
function copy(src,dst,sha,created){
 fs.mkdirSync(path.dirname(dst),{recursive:true})
 if(!samePath(path.dirname(dst),fs.realpathSync.native(path.dirname(dst))))throw Error('输出目录已变化')
 if(!fs.lstatSync(src).isFile()||!samePath(src,fs.realpathSync.native(src)))throw Error('源文件已变化，请重新预检')
 fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL)
 const actual=sha256File(dst)
 if(created)created.push({dst,sha:actual})
 if(actual!==sha)throw Error('源文件已变更，请重新预检')
}
function executeAtomicMigration({previewDir,prodDir,backupRootDir,junctionPath,expectedFingerprint,failAfterCopyForTest=false}){
 const {info,base,rows}=plan(previewDir,prodDir,junctionPath)
 if(!info.junction.intact)throw Error('资料联接发生变化')
 if(expectedFingerprint&&expectedFingerprint!==info.fingerprint)throw Error('预检后资料有变化，请重新核对')
 const backup=ordinary(backupRootDir,true)
 separate(info.sourceDir,info.targetDir,backup)
 fs.mkdirSync(backup,{recursive:true})
 const snapshotDir=fs.mkdtempSync(path.join(backup,'pre-v890-'))
 for(const f of base)copy(path.join(info.targetDir,f.rel),path.join(snapshotDir,f.rel),f.sha)
 const result={...info,backupDir:snapshotDir,backupManifestSha256:digest(JSON.stringify(base)),junctionIntact:true,mode:'execute'}
 const created=[]
 let filesMerged=0,conflictsPreserved=0
 try{
  fs.mkdirSync(info.targetDir,{recursive:true})
  for(const r of rows){
   if(!r.copy)continue
   copy(path.join(info.sourceDir,r.rel),path.join(info.targetDir,r.dest),r.sha,created)
   if(r.kind==='new')filesMerged++
   else conflictsPreserved++
  }
  if(failAfterCopyForTest)throw Error('INJECTED_MIGRATION_FAULT')
  if(!inspectJunctionReadOnly(junctionPath,info.targetDir).intact)throw Error('资料联接发生变化')
  return {...result,status:'completed',rolledBack:false,filesMerged,conflictsPreserved}
 }catch(e){
  // The base files are never overwritten. Undo only writes still owned by this attempt.
  let clean=true
  for(const {dst,sha} of created.reverse()){
   try{
    if(!fs.lstatSync(dst).isFile()||!samePath(dst,fs.realpathSync.native(dst))||sha256File(dst)!==sha){clean=false;continue}
    fs.unlinkSync(dst)
   }catch{clean=false}
  }
  return {...result,mode:'rollback',rolledBack:clean,error:e.message,status:clean?'rolled_back':'failed',filesMerged:0,conflictsPreserved:0}
 }
}
// Desktop workflow never uses an existing folder as a write target. Prepare an
// isolated staging directory, verify the preview again, then expose one new folder.
function exportMergedCopy({previewDir,prodDir,parent,expectedFingerprint,cancelled}){
 const {info,base,rows}=plan(previewDir,prodDir,null,cancelled)
 if(!expectedFingerprint||expectedFingerprint!==info.fingerprint)throw Error('资料已发生变化，请重新预检')
 const output=ordinary(parent)
 const stage=path.join(output,'.patter-'+info.migrationId),dest=path.join(output,'Patter-Merged-'+info.migrationId)
 separate(stage,info.sourceDir,info.targetDir);separate(dest,info.sourceDir,info.targetDir)
 if([...base,...rows].some(f=>/-(wal|shm|journal)$/i.test(f.rel)))throw Error('检测到数据库日志，请先正常退出源应用并使用离线副本')
 fs.mkdirSync(stage)
 const owned=[]
 try{
  for(const f of base){
   check(cancelled)
   copy(path.join(info.targetDir,f.rel),path.join(stage,f.rel),f.sha,owned)
  }
  for(const f of rows)if(f.copy){
   check(cancelled)
   copy(path.join(info.sourceDir,f.rel),path.join(stage,f.dest),f.sha,owned)
  }
  if(plan(previewDir,prodDir,null,cancelled).info.fingerprint!==expectedFingerprint)throw Error('复制期间资料有变化，未提交副本')
  check(cancelled)
  if(fs.existsSync(dest))throw Error('目标已存在，请重新导出')
  fs.renameSync(stage,dest)
 }catch(error){
  // Never recursively remove a user-selected path. Remove only verified files
  // created for this operation, then remove empty subdirectories bottom-up.
  const dirs=new Set([stage])
  for(const {dst,sha} of owned.reverse()){
   try{
    if(fs.lstatSync(dst).isFile()&&samePath(dst,fs.realpathSync.native(dst))&&sha256File(dst)===sha)fs.unlinkSync(dst)
    for(let dir=path.dirname(dst);dir!==stage&&dir.startsWith(stage+path.sep);dir=path.dirname(dir))dirs.add(dir)
   }catch{}
  }
  for(const dir of [...dirs].sort((a,b)=>b.length-a.length)){
   try{if(fs.lstatSync(dir).isDirectory()&&samePath(dir,fs.realpathSync.native(dir)))fs.rmdirSync(dir)}catch{}
  }
  if(fs.existsSync(stage))throw Error('未提交副本，临时目录有未能清理的内容，请核对 '+stage)
  throw error
 }
 return {...info,mode:'execute',status:'completed',output:dest,filesMerged:info.newFiles,conflictsPreserved:info.conflictFiles}
}
module.exports={runMigrationDryRun,executeAtomicMigration,inspectJunctionReadOnly,exportMergedCopy}
