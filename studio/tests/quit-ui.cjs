'use strict'
// Exercise the real Windows tray + quit handlers in a disposable app profile.
const {_electron}=require('playwright')
const {portableTest}=require('./preview-path.cjs')
const path=require('node:path'),assert=require('node:assert/strict')
async function verify() {
 const {dir,executablePath}=portableTest(process.argv[2],'close-check')
 for(const tray of [true,false]){
  const app=await _electron.launch({executablePath,timeout:65000})
  try {
   const p=await app.firstWindow({timeout:55000})
   assert.deepEqual(await app.evaluate(({app})=>[process.execPath,app.getPath('userData')]),[executablePath,path.join(dir,'Preview-Data')])
   await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:65000})
   await p.evaluate(tray=>window.patter.desktop.setPrefs({closeToTray:tray}),tray)
   const prefs=await p.evaluate(()=>window.patter.desktop.getPrefs())
   assert.equal(prefs.closeToTray,tray)
   const win=await app.browserWindow(p)
   if(tray) {
    await win.evaluate(w=>w.close())
    await p.waitForTimeout(300)
    assert.equal(await win.evaluate(w=>!w.isDestroyed()&&!w.isVisible()),true)
    await win.evaluate(w=>w.show())
    assert.equal(await win.evaluate(w=>w.isVisible()),true)
    console.log('PASS close to tray, window restored')
   }
   const started=Date.now()
   const closed=app.waitForEvent('close',{timeout:9000})
   if(tray)await app.evaluate(({app})=>{setTimeout(()=>app.quit(),100)})
   else await win.evaluate(w=>{setTimeout(()=>w.close(),100)})
   await closed
   console.log('PASS',tray?'explicit quit after restore':'window close with tray disabled',Date.now()-started,'ms')
  }catch(err){
   // A timeout is a failure even if the isolated test process can be released.
   await app.evaluate(({app})=>app.exit(2)).catch(()=>{})
   await app.close().catch(()=>{})
   throw err
  }
 }
}
verify().catch(err=>{console.error(err);process.exitCode=1})
