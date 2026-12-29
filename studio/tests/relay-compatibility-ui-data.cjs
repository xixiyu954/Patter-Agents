'use strict'
// Exercise two verified portable hosts against one disposable project. The installed user profile is never loaded.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const asar=require('@electron/asar')
const {createWorkbench}=require('../src/live/workbench.cjs')
function sha(f){return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'Patter-R14-R15-')),root=path.join(tmp,'Atlas')
function load(dir){
 const res=path.resolve(dir,'resources'),deploy=path.join(res,'relay')
 const main=asar.extractFile(path.join(res,'app.asar'),path.normalize('out/main/index.js')).toString().toLowerCase()
 const pins={}
 for(const file of ['RelayHost.exe','LibGit2Sharp.dll','git2-5853918.dll']){
  const hash=sha(path.join(deploy,file))
  assert.ok(main.includes(JSON.stringify(file.toLowerCase())+':'+JSON.stringify(hash)))
  pins[file]=hash
 }
 const dialog={showOpenDialog:async()=>({filePaths:[root]}),showMessageBox:async()=>({response:0})}
 const run=createWorkbench({app:{getPath:()=>tmp},dialog},()=>({}),pins,res)
 let d
 return async(action,params={})=>d=await run({action,key:d?.key,revision:d?.revision,...params})
}
async function main(){
 const old=load(process.argv[2]),now=load(process.argv[3])
 fs.mkdirSync(root)
 await old('choose')
 await old('start',{agent:'Antigravity',body:'旧项目升级'})
 await old('pass',{body:'已核对旧项目'})
 await old('decision',{body:'保留列顺序'})
 await old('memory',{body:'样本 A'})
 const one=await old('message',{agent:'Codex',body:'亲自检查分页'})
 const msg=one.messages[0]
 await old('handoff',{body:'## 已完成\n已检查字段\n## 改动文件\n无\n## 未解决\n分页\n## 下一步\n检查样本',expected:one.handoff})
 const before=await old('transfer',{agent:'Codex',summary:'核对字段',steps:'核分页',evidence:'样本 A',reason:'stage'})
 const files=()=>Object.fromEntries(fs.readdirSync(path.join(root,'.workbench'),{recursive:true}).filter(f=>fs.statSync(path.join(root,'.workbench',f)).isFile()).map(f=>[f,sha(path.join(root,'.workbench',f))]))
 const original=files(),after=await now('choose')
 assert.deepEqual(files(),original)
 for(const field of ['snapshot','revision','history','nodes','events','handoff','packet','active','decisions','memory','phase','pendingCount'])assert.deepEqual(after[field],before[field],field)
 assert.equal(after.reviewChanged,false)
 await now('confirm',{hash:after.active.PacketHash})
 await now('start',{agent:'Codex'})
 await now('pass',{body:'沿用旧包并核对'})
 await now('memory',{body:'跨版本核验长表分页',refId:msg.Id})
 const resumed=await now('message',{agent:msg.From,body:'我的答复',refId:msg.Id})
 assert.equal(resumed.messages[0].ReplyTo,msg.Id)
 assert.equal(resumed.messages[0].ThreadCount,2)
 assert.equal(resumed.messages[1].Payload,msg.Payload)
 const again=await old('status')
 assert.ok(again.memory.includes('跨版本核验长表分页'))
 assert.equal(again.messages[0].Payload,'我的答复')
 console.log(JSON.stringify({initialFiles:Object.keys(original).length,reviewHash:before.active.PacketHash,readOnlyOpen:true,oldFreezeApproved:true,oldMessageParent:true,oldReadBack:true}))
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 if(path.dirname(fs.realpathSync(tmp))===fs.realpathSync(os.tmpdir())&&path.basename(tmp).startsWith('Patter-R14-R15-')&&!fs.lstatSync(tmp).isSymbolicLink())fs.rmSync(tmp,{recursive:true,maxRetries:4})
})
