'use strict'
// A fresh profile and a second renderer load separate shell startup from view initialization.
const {_electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [src,out]=process.argv.slice(2)
const dir=fs.mkdtempSync(path.resolve('build/boot-trace-'))
fs.cpSync(src,dir,{recursive:true,filter:f=>!['Preview-Data','patter-data.json'].includes(path.basename(f))})
async function run(){
 const start=Date.now(),time=()=>Date.now()-start,log={}
 const app=await _electron.launch({executablePath:path.join(dir,'Patter-Studio.exe'),timeout:95000})
 log.connection=time()
 try{
  const p=await app.firstWindow({timeout:90000})
  log.firstWindow=time()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  async function sample(){
   const result={}
   await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:90000})
   result.ready=time()
   const input=p.locator('.p6-composer-textarea').first()
   await input.press('a')
   assert.equal(await input.inputValue(),'a')
   result.input=time()
   result.navigation=await p.evaluate(()=>{
    const n=performance.getEntriesByType('navigation')[0]
    return {origin:performance.timeOrigin,dom:n?.domContentLoadedEventEnd,loaded:n?.loadEventEnd,
     paint:performance.getEntriesByType('paint').map(e=>[e.name,e.startTime]),observed:performance.now()}
   })
   result.navigation.origin-=start
   await p.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:90000})
   result.catalog=time()
   return result
  }
  log.launch=await sample()
  log.reloadStart=time()
  await p.reload({waitUntil:'domcontentloaded',timeout:90000})
  log.reload=await sample()
  log.gpu=await app.evaluate(({app})=>app.getGPUFeatureStatus().gpu_compositing)
  assert.deepEqual(errors,[])
  fs.writeFileSync(out,JSON.stringify(log,null,2))
  console.log(JSON.stringify(log))
 }finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
}
run().catch(e=>{console.error(e);process.exitCode=1})
