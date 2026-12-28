'use strict'
// Use a local-only worker in a temporary copy for approve.cjs. In reject.cjs
// the real approval UI stops before any worker starts. Wait for asynchronous
// discovery before looking for a local engine or claiming the check passed.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {_electron}=require('playwright')
const asar=require('@electron/asar')
const approval=require('./approve.cjs')
async function run(){
 const [mode='budget',out='build']=process.argv.slice(2)
 assert(['approve','reject','budget'].includes(mode))
 const portable=process.env.PATTER_TEST_PORTABLE==='1'
 const build=fs.realpathSync('build')
 const source=path.join(build,portable?'portable/Patter-Preview':'Patter-Preview')
 const dir=fs.mkdtempSync(path.join(build,'isolated-ui-'))
 const executablePath=path.join(dir,portable?'Patter-Studio.exe':'Patter-Preview.exe')
 let app,page
 try{
  const unpacked=path.join(source,'resources','app')
  fs.cpSync(source,dir,{recursive:true,filter:f=>path.basename(f)!=='Preview-Data'&&f!==unpacked})
  if(!portable)await asar.createPackage(unpacked,path.join(dir,'resources','app.asar'))
  await approval.prepare(dir)
  app=await _electron.launch({executablePath,timeout:75000})
  page=await app.firstWindow({timeout:70000})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(15000)
  const profile=await app.evaluate(({app})=>app.getPath('userData'))
  assert.equal(profile,path.join(dir,'Preview-Data'))
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:60000})
  await page.locator('[data-catalog-scan=ready]').waitFor({timeout:75000})
  const by=id=>page.getByTestId(id)
  const input=page.locator('.ps .p6-composer-textarea').first()
  const calls=()=>app.evaluate(()=>globalThis.__ptTestFleet.calls.length)
  assert.equal(await calls(),0)
  if(mode==='approve')await approval.check(app,page,input,dir)
  else if(mode==='reject'){
   await require('./reject.cjs')(app,page,input)
   assert.equal(await calls(),0)
  }else{
   const folder=path.join(dir,'empty')
   fs.mkdirSync(folder)
   await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},folder)
   await input.fill('核对独立分工与代码审阅')
   await by('pt-home-plan').click()
   await by('pt-plan-transfer').click()
   const modal=by('p6-fleet-launch-modal')
   await modal.getByRole('button',{name:'选择 Git 仓库'}).click()
   await page.waitForFunction(folder=>document.querySelector('[placeholder^="选择 Git 仓库"]')?.value===folder,folder)
   await modal.getByRole('button',{name:'全用 Codex',exact:true}).click()
   await by('fleet-hours').fill('1')
   await by('fleet-minutes').fill('30')
   assert(await by('p6-confirm-launch-fleet').isDisabled())
   assert.match(await modal.innerText(),/超出计划预算/)
   await page.screenshot({path:path.join(out,'fleetcheck-launch-over.png')})
   await by('fleet-hours').fill('2')
   assert(await by('p6-confirm-launch-fleet').isEnabled())
   await page.screenshot({path:path.join(out,'fleetcheck-launch-equal.png')})
   await by('fleet-minutes').fill('30.5')
   assert(await by('p6-confirm-launch-fleet').isDisabled())
   assert.equal(await calls(),0)
   assert.deepEqual(fs.readdirSync(folder),[])
   console.log('PASS · 本机预览复核窗口，超额阻断、等额可审、分钟精度，无派发')
  }
  assert.deepEqual(errors,[])
 }catch(e){
  await page?.screenshot({path:path.join(out,'fleetcheck-launch-'+mode+'-error.png')}).catch(()=>{})
  throw e
 }finally{
  await app?.evaluate(({app})=>app.quit()).catch(()=>{})
  await app?.close().catch(()=>{})
  if(path.dirname(fs.realpathSync(dir))===build&&/^isolated-ui-[A-Za-z0-9]{6}$/.test(path.basename(dir))){
   fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:500})
  }
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
