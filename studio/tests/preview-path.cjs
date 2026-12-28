'use strict'
const path=require('node:path'),fs=require('node:fs')
const assert=require('node:assert/strict')
const asar=require('@electron/asar')

function locate(root=process.env.PATTER_TEST_ROOT,slot=process.env.PATTER_PORTABLE_SLOT){
 if(slot)assert.match(slot,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
 const source=fs.realpathSync.native(root||path.join('build',slot||(process.env.PATTER_TEST_PORTABLE?'portable':''),'Patter-Preview'))
 const candidates=['Patter-Studio.exe','Patter-Preview.exe'].filter(name=>fs.existsSync(path.join(source,name)))
 assert.equal(candidates.length,1,'Expected a single Patter preview executable in '+source)
 const executable=candidates[0],portable=executable==='Patter-Studio.exe'
 const pack=path.join(source,'resources/app.asar'),app=path.join(source,'resources/app')
 assert.equal(fs.existsSync(pack),portable,'Unexpected application archive for '+executable)
 assert.notEqual(fs.existsSync(app),portable,'Unexpected unpacked app for '+executable)
 const meta=JSON.parse(portable?asar.extractFile(pack,'package.json'):fs.readFileSync(path.join(app,'package.json')))
 assert.ok(meta.patterPreview===true&&meta.name==='patter-studio','Refusing to run on a non-preview build')
 return {source,executable,portable}
}
function cleanCopy(selected,dir){
 const real=fs.realpathSync.native(dir)
 assert.equal(path.dirname(real),fs.realpathSync.native('build'))
 assert.deepEqual(fs.readdirSync(real),[])
 assert.ok(!real.startsWith(selected.source+path.sep),'Refusing recursive profile copy')
 fs.cpSync(selected.source,dir,{recursive:true,filter:f=>{
  if(/^(preview-data|patter-data\.json|patter\.db(?:-.*)?|app-update\.yml)$/i.test(path.basename(f)))return false
  assert.ok(!fs.lstatSync(f).isSymbolicLink(),'Unexpected redirected copy source')
  return true
 }})
 return path.join(real,selected.executable)
}
// Only this invocation's own temporary directory may be removed. Retain
// evidence outside the app copy, including on thrown setup/launch errors.
function scratch(prefix) {
 assert.match(prefix,/^[a-z][a-z0-9-]{1,32}$/)
 const parent=path.resolve('build')
 const identify=dir=>{
  const stat=fs.lstatSync(dir,{bigint:true})
  assert.ok(!stat.isSymbolicLink()&&stat.isDirectory())
  assert.equal(fs.realpathSync.native(dir),dir)
  return [stat.dev,stat.ino]
 }
 const owner=identify(parent)
 const dir=fs.mkdtempSync(path.join(parent,prefix+'-'))
 const identity=identify(dir)
 function close(){
  process.removeListener('exit',close)
  assert.equal(path.dirname(dir),parent)
  assert.deepEqual(identify(parent),owner)
  assert.deepEqual(identify(dir),identity)
  fs.rmSync(dir,{recursive:true,maxRetries:5,retryDelay:250})
 }
 process.once('exit',close)
 return {dir,close}
}
function portableTest(source,prefix){
 const selected=locate(source)
 assert.ok(selected.portable,'Expected a portable preview')
 const temp=scratch(prefix)
 try{return {...temp,executablePath:cleanCopy(selected,temp.dir)}}
 catch(error){temp.close();throw error}
}
function evidence(name) {
 assert.equal(path.basename(name),name)
 const root=path.resolve(process.env.PATTER_TEST_REPORT||'build')
 fs.mkdirSync(root,{recursive:true})
 return path.join(root,name)
}

// Only for isolated test copies. Never let a successful assertion hide a
// desktop process that failed to terminate, or affect another open profile.
async function quitPreview(app,dir) {
 if(app.process().exitCode!==null)return
 const expected=path.join(dir,'Preview-Data')
 const confirmed=await app.evaluate(({app},profile)=>app.getPath('userData')===profile,expected)
 assert.ok(confirmed,'Unexpected profile on app exit')
 const closed=app.waitForEvent('close',{timeout:15000})
 try{
  await app.evaluate(({app})=>{setTimeout(()=>app.quit(),10)})
  await closed
 }catch(error){
  await app.evaluate(({app},profile)=>{if(app.getPath('userData')===profile)app.exit(2)},expected).catch(()=>{})
  await closed.catch(()=>{})
  throw error
 }
}
module.exports={locate,cleanCopy,scratch,portableTest,evidence,quitPreview}
