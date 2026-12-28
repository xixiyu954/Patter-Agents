'use strict'
// Cross-build visual and keyboard check. All interactions take place in a clean
// portable copy. No test uses a configured project, a provider or user credentials.
const {_electron}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const [source,output,scale='1']=process.argv.slice(2)
assert.ok(['1','1.25','1.5'].includes(scale))
const out=path.resolve(output)
fs.mkdirSync(out,{recursive:true})
const {dir,executablePath}=require('./preview-path.cjs').portableTest(source,'visual-check')
const data={scale,sha256:createHash('sha256').update(fs.readFileSync(path.join(dir,'resources/app.asar'))).digest('hex'),errors:[],pages:[]}
async function run(){
 const start=Date.now()
 const app=await _electron.launch({executablePath,args:scale==='1'?[]:['--force-device-scale-factor='+scale],timeout:95000})
 try{
  const page=await app.firstWindow({timeout:85000})
  data.host=await app.evaluate(async({app,BrowserWindow},dir)=>{
   if(app.getPath('userData')!==dir)throw Error('Unexpected data directory')
   const w=BrowserWindow.getAllWindows()[0]
   w.unmaximize();w.setContentSize(1440,900);w.show()
   const info=await app.getGPUInfo('complete')
   return {version:app.getVersion(),renderer:info.auxAttributes.glRenderer,gpu:app.getGPUFeatureStatus().gpu_compositing}
  },path.join(dir,'Preview-Data'))
  assert.equal(data.host.gpu,'enabled')
  page.on('pageerror',e=>data.errors.push(e.message))
  page.setDefaultTimeout(11000)
  const by=id=>page.getByTestId(id),click=id=>by(id).click()
  const field=page.locator('.p6-composer-textarea').first()
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:90000})
  data.readyMs=Date.now()-start
  await field.focus()
  await field.press('a')
  assert.equal(await field.inputValue(),'a')
  data.firstInputMs=Date.now()-start
  await page.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:80000})
  data.scanObservedMs=Date.now()-start
  await page.evaluate(()=>document.fonts.ready)
  await field.fill('只核对交付清单，保留原会话的草稿。')
  const expected=await field.inputValue()
  const snap=async(name,selector,theme)=>{
   await page.locator(selector).first().waitFor()
   await page.mouse.move(3,6)
   await page.waitForTimeout(310)
   const details=await page.evaluate(()=>{
    const el=document.querySelector('.ps,.br')
    const top=[...document.querySelectorAll('.br,.br-content,.br-work,.ps,.lv-shell,.ds,.tx-shell,.ah-shell,.bp-root')].filter(x=>x.getClientRects().length)
    return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,theme:el?.classList.contains('night')?'night':'day',
     overflow:top.filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>x.className),
     infinite:document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.getTiming().iterations===Infinity).length,
     broken:[...document.querySelectorAll('img[src*="marks/"]')].filter(x=>x.getClientRects().length&&x.complete&&!x.naturalWidth).length}
   })
   data.pages.push({name,...details})
   await page.screenshot({path:path.join(out,theme+'-'+name+'-'+scale+'.png')})
   assert.equal(details.theme,theme,name+' theme')
   assert.deepEqual(details.overflow,[],name+' outer overflow')
   assert.equal(details.broken,0,name+' brand assets')
   assert.equal(details.infinite,0,name+' idle animations')
  }
  const dismiss=async id=>{await page.keyboard.press('Escape');await by(id).waitFor({state:'hidden'})}
  for(const theme of ['day','night']){
   if(theme==='night')await click('studio-theme')
   await snap('home','.ps-ready',theme)
   assert.equal(await by('cover-open').count(),0,'removed background picker')
   assert.equal(await page.locator('.pt-ocean video').count(),1,'single scenic layer')
   await click('studio-tools');await snap('tools','[data-testid="tool-search"]',theme)
   await dismiss('sheet-tools')
   await click('studio-desk');await snap('library','[data-testid="memo-new"]',theme)
   await dismiss('sheet-desk')
   await click('studio-hub');await snap('hub','[data-testid="hub-goal"]',theme)
   await click('studio-home')
   await click('studio-cabin')
   await snap('relay','[data-testid="tx-search"]',theme)
   const search=by('tx-search')
   await search.fill('Auto-Code')
   const t=await search.evaluate(el=>new Promise(resolve=>{
    const start=performance.now()
    const onFocus=e=>{if(e.target.dataset.testid==='command-search'){
     window.removeEventListener('focusin',onFocus,true)
     resolve(performance.now()-start)
    }}
    window.addEventListener('focusin',onFocus,true)
    setTimeout(()=>{window.removeEventListener('focusin',onFocus,true);resolve(null)},3000)
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'k',code:'KeyK',ctrlKey:true,bubbles:true,cancelable:true}))
   }))
   assert.notEqual(t,null)
   await snap('commands','[data-testid="command-search"]',theme)
   await dismiss('command-search')
   assert.ok(await search.evaluate(el=>document.activeElement===el))
   data[theme+'ShortcutMs']=t
   await click('studio-home')
   await click('studio-classic');await snap('cockpit','[data-testid="pt-channel-selector"]',theme)
   await click('br-fleet');await snap('fleet','.bf-page',theme)
   await click('br-agents');await snap('agents','.bc-row',theme)
   await click('br-settings');await snap('settings','[data-testid="pref-motion"]',theme)
   if(theme==='day'){
    if(!await by('pref-motion').isChecked())await click('pref-motion')
    await page.locator('[data-studio][data-reduced="yes"]').first().waitFor()
   }else assert.equal(await by('pref-motion').isChecked(),true)
   await click('studio-return')
   await field.waitFor()
   assert.equal(await field.inputValue(),expected)
  }
  assert.deepEqual(data.errors,[])
  data.pass=true
 }finally{
  fs.writeFileSync(path.join(out,'views-'+scale+'.json'),JSON.stringify(data,null,2))
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
run().then(()=>console.log('PASS',data.pages.length,data.readyMs,data.firstInputMs,data.scanObservedMs)).catch(e=>{console.error(e);process.exitCode=1})
