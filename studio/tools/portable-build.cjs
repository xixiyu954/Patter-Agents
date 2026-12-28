'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')

const exists=file=>fs.lstatSync(file,{throwIfNoEntry:false})!==undefined
const fresh='Choose a fresh build directory. Never package an existing profile.'

// A real path alone cannot detect a directory replaced at the same name.
function directory(dir,original){
 const stat=fs.lstatSync(dir,{bigint:true})
 assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'Expected a local directory: '+dir)
 assert.equal(fs.realpathSync.native(dir),dir,'Redirected directory: '+dir)
 if(original)assert.ok(stat.dev===original.dev&&stat.ino===original.ino,'Replaced directory: '+dir)
 return stat
}

function checkContents(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name)
  assert.ok(!entry.isSymbolicLink()&&(entry.isFile()||entry.isDirectory()),'Unexpected portable entry: '+file)
  if(entry.isDirectory()){
   directory(file)
   checkContents(file)
  }
 }
}

async function packagePortable(build,slot,assemble){
 assert.match(slot,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
 assert.doesNotMatch(slot,/^(pristine|Patter-Preview|CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$/i)
 const base=path.resolve(build),baseId=directory(base)
 const folder=path.join(base,slot),target=path.join(folder,'Patter-Preview')
 const folderId=exists(folder)?directory(folder):null
 assert.ok(!exists(target),fresh)

 // Prepare both the unpacked app and the distributable on the destination volume.
 const temp=fs.mkdtempSync(path.join(base,'.patter-pack-')),tempId=directory(temp)
 const owned=new Map()
 function checkOwner(cleanup=false){
  directory(base,baseId)
  assert.equal(path.dirname(temp),base)
  directory(temp,tempId)
  for(const [dir,id] of owned){
   if(cleanup&&!exists(dir))continue // Moved successfully, or already absent.
   directory(dir,id)
  }
 }
 try{
  const stage=path.join(temp,'app'),payload=path.join(temp,'package')
  const root=path.join(payload,'Patter-Preview')
  for(const dir of [stage,payload,root]){
   fs.mkdirSync(dir)
   owned.set(dir,directory(dir))
  }
  await assemble(root,stage)
  checkOwner()
  assert.deepEqual(fs.readdirSync(payload),['Patter-Preview'])
  checkContents(root)
  for(const name of ['Patter-Studio.exe','resources/app.asar']){
   const file=fs.lstatSync(path.join(root,name))
   assert.ok(file.isFile()&&file.size>0,'Incomplete package: '+name)
  }
  // A fresh slot appears in one rename. Older slots may contain unrelated backups.
  const dest=folderId?target:folder
  // Windows may briefly hold the new executable open. Re-validate the source
  // and destination after every wait. Never fall back to copy-and-replace.
  for(let attempt=0;;attempt++){
   checkOwner()
   if(folderId)directory(folder,folderId)
   assert.ok(!exists(dest),fresh)
   if(attempt)checkContents(root)
   try{
    fs.renameSync(folderId?root:payload,dest)
    return target
   }catch(error){
    if(attempt>=21||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error
    await new Promise(resolve=>setTimeout(resolve,Math.min(1250,70*2**attempt)))
   }
  }
 }finally{
  checkOwner(true)
  fs.rmSync(temp,{recursive:true,maxRetries:4,retryDelay:100})
 }
}

module.exports={packagePortable}
