'use strict'
// Only the fixed, inert project manifest is ever a sync target. A renderer
// path, a file name from JSON and an old backup path confer no authority.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {isUtf8}=require('node:buffer')
const limit=512*1024
const changed=()=>Error('项目或内容有变化，已停止同步。请重新预览')
const blocked=()=>Error('请选择本机普通项目目录，不可使用链接、私有目录或系统文件夹')
const invalidPart=/^(?:\.|patter$|patter-data$|preview-data$|patter-bootstrap$|node_modules$|windows$|program files(?: \(x86\))?$|programdata$|appdata$|credentials?$|secrets?$|keychain$)|[<>:"|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]|[. ]$/i
function inside(root,file){
 if(!root||!path.isAbsolute(root))return false
 const rel=path.relative(root,file)
 return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
}
const identity=s=>String(s.dev)+':'+String(s.ino)
function createProject({home,engine}){
 const boundary=engine('sandboxGuard650')
 function bind(root){
  if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||root.startsWith('\\\\')||root.startsWith('//')||
    path.dirname(root)===root||root===os.homedir()||[home,process.env.CODEX_HOME,process.env.CLAUDE_CONFIG_DIR].some(d=>inside(d,root)))throw blocked()
  const parts=root.slice(path.parse(root).root.length).split(path.sep)
  if(parts.some(name=>invalidPart.test(name)))throw blocked()
  const stat=fs.lstatSync(root,{bigint:true,throwIfNoEntry:false})
  if(!stat?.isDirectory()||stat.isSymbolicLink()||fs.realpathSync.native(root)!==root)throw blocked()
  const file=path.join(root,'patter-tools.json')
  // Inspect the leaf before asking the boundary service to resolve it.
  const leaf=fs.lstatSync(file,{throwIfNoEntry:false})
  if(leaf&&(!leaf.isFile()||leaf.isSymbolicLink()||leaf.nlink!==1||fs.realpathSync.native(file)!==file))throw blocked()
  const check=boundary.evaluatePathAccess({taskWorkspaceDir:root,targetPath:file})
  if(!check.allowed||check.realTarget!==file)throw blocked()
  return {root,file,dirId:identity(stat)}
 }
 function read(scope){
  if(bind(scope.root).dirId!==scope.dirId)throw changed()
  const stat=fs.lstatSync(scope.file,{bigint:true,throwIfNoEntry:false})
  if(!stat)return null
  if(!stat.isFile()||stat.nlink!==1n)throw blocked()
  if(stat.size>limit)throw Error('项目清单超过 512 KB')
  const fd=fs.openSync(scope.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
  try{
   const same=()=>{
    const info=fs.fstatSync(fd,{bigint:true})
    if(identity(info)!==identity(stat)||info.nlink!==1n||info.size!==stat.size||info.mtimeNs!==stat.mtimeNs)throw changed()
   }
   same()
   const data=Buffer.alloc(Number(stat.size))
   if(fs.readSync(fd,data)!==data.length)throw changed()
   same()
   if(!isUtf8(data)||data.includes(0))throw Error('项目清单必须是 UTF-8 文本')
   return data.toString('utf8')
  }finally{fs.closeSync(fd)}
 }
 function write(scope,expected,next){
  const check=()=>{if(read(scope)!==expected)throw changed()}
  check()
  if(next===null){fs.unlinkSync(scope.file);return}
  if(Buffer.byteLength(next)>limit)throw Error('项目清单超过 512 KB')
  const temp=path.join(scope.root,'.patter-sync-'+randomUUID()+'.tmp')
  const fd=fs.openSync(temp,'wx',0o600)
  const owner=identity(fs.fstatSync(fd,{bigint:true}))
  function owned(){
   const info=fs.lstatSync(temp,{bigint:true,throwIfNoEntry:false})
   return info?.isFile()&&identity(info)===owner&&info.nlink===1n&&fs.realpathSync.native(temp)===temp
  }
  try{
   try{fs.writeFileSync(fd,next);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
   if(!owned()||fs.readFileSync(temp,'utf8')!==next)throw changed()
   check()
   // Exclusive publish for a new file; same-directory atomic replace for
   // existing data only after the final comparison with the reviewed bytes.
   if(expected===null)fs.linkSync(temp,scope.file)
   else fs.renameSync(temp,scope.file)
   if(expected===null)fs.unlinkSync(temp)
  }finally{if(owned())fs.unlinkSync(temp)}
 }
 return {bind,read,write}
}
module.exports={createProject,changed,limit}
