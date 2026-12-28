'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {packagePortable}=require('../tools/portable-build.cjs')

function fixture(t){
 const parent=fs.realpathSync.native(os.tmpdir())
 const dir=fs.mkdtempSync(path.join(parent,'patter-pack-test-'))
 const original=fs.lstatSync(dir,{bigint:true})
 t.after(()=>{
  const stat=fs.lstatSync(dir,{bigint:true})
  assert.ok(stat.isDirectory()&&!stat.isSymbolicLink())
  assert.equal(fs.realpathSync.native(dir),dir)
  assert.equal(path.dirname(dir),parent)
  assert.equal(stat.dev,original.dev)
  assert.equal(stat.ino,original.ino)
  fs.rmSync(dir,{recursive:true,maxRetries:3})
 })
 return dir
}
function writePackage(root,stage,body='complete'){
 fs.writeFileSync(path.join(stage,'intermediate'),'scratch')
 fs.writeFileSync(path.join(root,'Patter-Studio.exe'),'exe')
 fs.mkdirSync(path.join(root,'resources'))
 fs.writeFileSync(path.join(root,'resources','app.asar'),body)
}

test('只有装配完成后才出现便携版，失败时不留半成品或解包目录',async t=>{
 const build=fixture(t)
 for(const name of ['pristine','pack-stage-legacy'])fs.mkdirSync(path.join(build,name))
 const target=path.join(build,'test','Patter-Preview')
 const write=async(root,stage)=>{
  assert.equal(fs.statSync(stage).dev,fs.statSync(build).dev)
  writePackage(root,stage)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(fs.existsSync(target),false)
 }
 await assert.rejects(packagePortable(build,'test',async(...args)=>{
  await write(...args)
  throw Error('archive failed')
 }),/archive failed/)
 await assert.rejects(packagePortable(build,'test',(root,stage)=>writePackage(root,stage,'')),/Incomplete package/)
 assert.deepEqual(fs.readdirSync(build).sort(),['pack-stage-legacy','pristine'])
 assert.equal(await packagePortable(build,'test',write),target)
 assert.equal(fs.readFileSync(path.join(target,'resources/app.asar'),'utf8'),'complete')
 assert.deepEqual(fs.readdirSync(build).sort(),['pack-stage-legacy','pristine','test'])
 assert.deepEqual(fs.readdirSync(path.dirname(target)),['Patter-Preview'])
})

test('同一目标并行打包只有先完成者生效，既有备份和空目录都不覆盖',async t=>{
 const build=fixture(t)
 const slot=path.join(build,'current'),target=path.join(slot,'Patter-Preview')
 fs.mkdirSync(slot)
 fs.writeFileSync(path.join(slot,'backup'),'original')
 await assert.rejects(packagePortable(build,'current',async(root,stage)=>{
  writePackage(root,stage,'late')
  await packagePortable(build,'current',writePackage)
 }),/fresh build directory/)
 assert.equal(fs.readFileSync(path.join(target,'resources/app.asar'),'utf8'),'complete')
 assert.equal(fs.readFileSync(path.join(slot,'backup'),'utf8'),'original')
 const empty=path.join(build,'empty','Patter-Preview')
 fs.mkdirSync(empty,{recursive:true})
 await assert.rejects(packagePortable(build,'empty',writePackage),/fresh build directory/)
 assert.deepEqual(fs.readdirSync(empty),[])
 const broken=path.join(build,'broken','Patter-Preview')
 fs.mkdirSync(path.dirname(broken))
 fs.symlinkSync(path.join(build,'missing'),broken,'junction')
 await assert.rejects(packagePortable(build,'broken',writePackage),/fresh build directory/)
 assert.ok(fs.lstatSync(broken).isSymbolicLink())
 assert.deepEqual(fs.readdirSync(build).sort(),['broken','current','empty'])
})

test('禁止重定向打包目录、侵入基线或在装配期间替换目标父目录',async t=>{
 const build=fixture(t),data=path.join(build,'userdata'),slot=path.join(build,'out')
 fs.mkdirSync(data)
 fs.symlinkSync(data,slot,'junction')
 await assert.rejects(packagePortable(slot,'test',writePackage))
 for(const name of ['out','../'+path.basename(build)+'/unsafe','PRISTINE','Patter-Preview','NUL']){
  await assert.rejects(packagePortable(build,name,writePackage))
 }
 await assert.rejects(packagePortable(build,'later',async(root,stage)=>{
  writePackage(root,stage)
  fs.symlinkSync(data,path.join(build,'later'),'junction')
 }))
 assert.deepEqual(fs.readdirSync(data),[])
 assert.deepEqual(fs.readdirSync(build).sort(),['later','out','userdata'])
})

test('装配目录中的链接不得带入成品或被跟随清理',async t=>{
 const build=fixture(t),data=path.join(build,'userdata')
 fs.mkdirSync(data)
 fs.writeFileSync(path.join(data,'record'),'saved')
 await assert.rejects(packagePortable(build,'test',async(root,stage)=>{
  writePackage(root,stage)
  fs.symlinkSync(data,path.join(root,'link'),'junction')
 }))
 assert.equal(fs.readFileSync(path.join(data,'record'),'utf8'),'saved')
 assert.deepEqual(fs.readdirSync(build),['userdata'])
})

for(const part of ['temp','stage','root'])test('即使路径名称没变，清理也不会删除替换后的目录 '+part,async t=>{
 const build=fixture(t)
 let saved
 await assert.rejects(packagePortable(build,'test',async(root,stage)=>{
  writePackage(root,stage)
  const dir={temp:path.dirname(stage),stage,root}[part],original=path.join(build,'original')
  assert.equal(fs.realpathSync.native(dir),dir)
  assert.ok(dir.startsWith(build+path.sep))
  assert.equal(fs.realpathSync.native(path.dirname(original)),build)
  assert.equal(fs.lstatSync(original,{throwIfNoEntry:false}),undefined)
  fs.renameSync(dir,original)
  fs.mkdirSync(dir)
  saved=path.join(dir,'record')
  fs.writeFileSync(saved,'untouched')
 }),/Replaced directory/)
 assert.equal(fs.readFileSync(saved,'utf8'),'untouched')
 assert.equal(fs.existsSync(path.join(build,'test')),false)
})

test('短暂文件占用后可重试，重试时发现外来目标则保留对方的目录',async t=>{
 const build=fixture(t),rename=fs.renameSync
 let count=0
 t.mock.method(fs,'renameSync',(src,dest)=>{
  count++
  if(count===1 || count===3){
   if(count===3)fs.mkdirSync(dest)
   throw Object.assign(Error('busy'),{code:'EPERM'})
  }
  return rename(src,dest)
 })
 const target=await packagePortable(build,'retry',writePackage)
 assert.equal(count,2)
 assert.ok(fs.existsSync(path.join(target,'Patter-Studio.exe')))
 await assert.rejects(packagePortable(build,'lost',writePackage),/fresh build/)
 assert.equal(count,3)
 assert.deepEqual(fs.readdirSync(path.join(build,'lost')),[])
 assert.deepEqual(fs.readdirSync(build).sort(),['lost','retry'])
})
