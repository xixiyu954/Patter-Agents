'use strict'
// Hardware-accelerated portable acceptance. Always work with a disposable profile.
// Optional local quota checks are read-only. Never accept network refresh or switch accounts.
const {_electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const [source,output,ffmpeg,mode='check']=process.argv.slice(2)
const out=path.resolve(output)
const before=mode==='before'
fs.mkdirSync(out,{recursive:true})
const {dir,executablePath}=require('./preview-path.cjs').portableTest(source,'coast-ui')
const info={asar:createHash('sha256').update(fs.readFileSync(path.join(dir,'resources/app.asar'))).digest('hex'),errors:[],samples:[],passed:false}
const report=()=>fs.writeFileSync(path.join(out,'observation.json'),JSON.stringify(info,null,2))
const start=Date.now()
async function run(){
 const app=await _electron.launch({executablePath,timeout:95000})
 try{
  const p=await app.firstWindow({timeout:85000})
  p.on('pageerror',e=>info.errors.push(e.name))
  p.setDefaultTimeout(13000)
  const by=id=>p.getByTestId(id),pause=t=>p.waitForTimeout(t)
  const size=(w,h)=>app.evaluate(({BrowserWindow},sz)=>{
   const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...sz);win.show();win.focus()
  },[w,h])
  const owned=await app.evaluate(({app,ipcMain})=>{
   globalThis.probes=[]
   for(const name of ['chat:send','ecosystem:fleetLaunch'])ipcMain._invokeHandlers.set('patter:'+name,()=>{globalThis.probes.push(name);throw Error('Unexpected execution')})
   return app.getPath('userData')
  })
  assert.equal(owned,path.join(dir,'Preview-Data'))
  await size(1440,900)
  await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
  info.homeReadyMs=Date.now()-start
  await p.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:90000})
  await p.evaluate(()=>document.fonts.ready)
  info.gpu=await app.evaluate(({app})=>app.getGPUFeatureStatus().gpu_compositing)
  await p.bringToFront()
  await size(1440,900)
  await p.mouse.move(438,26)
  const shot=async name=>{
   await pause(420)
   // Capture one content view with Electron itself, no desktop pixels.
   const capture=await app.evaluate(async({BrowserWindow})=>{
    const w=BrowserWindow.getAllWindows()[0]
    const data=await w.webContents.capturePage()
    return data.toPNG().toString('base64')
   })
   const bytes=Buffer.from(capture,'base64')
   assert.ok(bytes.length>8000,'empty electron content capture')
   fs.writeFileSync(path.join(out,name+'.png'),bytes)
  }
  const state=()=>p.evaluate(()=>{
   const v=document.querySelector('.pt-ocean video'),c=document.querySelector('.pt-condensation canvas')
   return {ms:performance.now(),focused:document.hasFocus(),native:document.documentElement.dataset.studioWindow,play:document.documentElement.dataset.seaMotion,
    time:v?.currentTime,total:v?.duration,paused:v?.paused,error:v?.error?.code,width:v?.videoWidth,height:v?.videoHeight,
    decoded:v?.getVideoPlaybackQuality().totalVideoFrames,dropped:v?.getVideoPlaybackQuality().droppedVideoFrames,state:c?.dataset.state,drops:c?.rainStats}
  })
  if(!before)assert.ok(await p.locator('.p6-shell').first().evaluate(el=>getComputedStyle(el,'::before').content==='none'||getComputedStyle(el,'::before').display==='none'))
  if(mode==='probe'){
   info.visualLayers=await p.evaluate(()=>{
    const list=[]
    for(const el of document.querySelectorAll('*')){
     const r=el.getBoundingClientRect()
     if(r.width<500||r.height<220)continue
     for(const pseudo of [null,'::before','::after']){
      const c=getComputedStyle(el,pseudo)
      if(pseudo&&c.content==='none')continue
      list.push([el.tagName+'.'+String(el.className).slice(0,68),pseudo,c.backgroundColor,c.backgroundImage.slice(0,190),c.maskImage.slice(0,90),c.transform,c.zIndex,c.clipPath])
     }
    }
    return list
   })
  }
  info.initial=await state()
  info.window=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];return [w.isVisible(),w.isFocused(),w.isMinimized(),w.getContentSize()]})
  console.log('initial scene',info.initial.play,info.initial.native,info.window)
  report()
  await shot('studio')
  console.log('studio',info.gpu)
  report()
  if(before){
   await by('studio-classic').click();await by('br-folder').waitFor();await shot('cockpit')
   await by('parallel-toggle').click();await p.locator('.pa-stage').waitFor();await shot('split')
   info.passed=true;return
  }
  // Watch an uninterrupted seam independently from the interaction video.
  // A CDP target can keep DOM focus while the native window is backgrounded.
  // Use the real minimize/restore path to start a fresh foreground interval.
  const restoreWindow=async()=>{
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize())
   await pause(410)
   await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.restore();w.show();w.focus()})
   await pause(550)
  }
  info.cycle=[]
  const cycleStart=Date.now()
  while(Date.now()-cycleStart<60000){
   const entry=await state(),prev=info.cycle.at(-1)
   info.cycle.push(entry)
   if(entry.native==='idle'&&info.cycle.filter(s=>s.native==='idle').length<=2)await restoreWindow()
   if(entry.play==='playing'&&prev?.play==='playing'&&entry.time<prev.time-10&&entry.decoded>prev.decoded){info.loop=true;break}
   await pause(410)
  }
  console.log('cycle',info.loop,info.cycle.length)
  report()
  await restoreWindow()
  let finish
  if(ffmpeg&&ffmpeg!=='-')finish=await require('./record932.cjs')(p,out,ffmpeg,'interaction.mp4')
  // In a shared desktop focus can move to another program during a capture.
  // Record that pause and return to the preview using the real window API.
  // Do not override focus signals or alter the player clock.
  const sample=async()=>{
   const s=await state()
   info.samples.push(s)
   if(s.native==='idle'){
    if(!info.recordingRestore){info.recordingRestore=true;await restoreWindow()}
    info.samples.push(await state())
   }
   report()
  }
  for(let i=0;i<10;i++){await sample();await pause(720)}
  await shot('studio-later')
  await p.locator('#goal').fill('整理本周交付清单，保留待确认的事项。')
  await pause(680)
  await shot('draft')
  await sample()
  await by('expand-details').click();await by('collapse-details').waitFor();await pause(900)
  await by('collapse-details').click();await pause(560)
  await by('studio-classic').click();await by('br-folder').waitFor()
  await shot('cockpit')
  await sample()
  assert.equal(await p.locator('.br-composer textarea').inputValue(),'整理本周交付清单，保留待确认的事项。')
  await p.locator('.br-composer textarea').press('Control+End')
  await p.keyboard.insertText('把验收记录按项目分类。')
  await pause(730)
  await by('parallel-toggle').click();await p.locator('.pa-stage').waitFor();await shot('split')
  await pause(710)
  await by('parallel-exit').click()
  await pause(650)
  await by('studio-return').click()
  await p.locator('#goal').waitFor()
  assert.equal(await p.locator('#goal').inputValue(),'整理本周交付清单，保留待确认的事项。把验收记录按项目分类。')
  await sample()
  for(let i=0;i<5;i++){await pause(550);await sample()}
  if(finish)await finish()
  const frames=info.samples.filter(x=>x.play==='playing')
  assert.equal(info.cycle[0].total,12)
  info.maxBreakers=Math.max(...frames.map(x=>x.drops?.breakers||0),0)
  console.log('movie',frames.length,info.loop,info.maxBreakers,JSON.stringify(frames.at(-1)))
  await restoreWindow()
  info.beforeReduce=await state()
  await p.emulateMedia({reducedMotion:'reduce'});await pause(550);info.reduced=await state()
  await pause(600);info.still=await state()
  await p.emulateMedia({reducedMotion:'no-preference'});await pause(500)
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize());await pause(750);info.minimized=await state()
  info.nativeMinimized=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized())
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.restore();win.focus()})
  await pause(710);info.resumed=await state()
  await size(1024,720);await pause(360);await shot('narrow')
  await by('studio-theme').click();await shot('narrow-night')
  await by('studio-theme').click();await size(1440,900);await pause(400)
  if(mode==='local'||mode==='probe'){
   const read=by('cockpit-quota-refresh').first(),account=by('cockpit-quota-account').first()
   info.local={}
   if(await read.isVisible()&&(await read.innerText()).includes('读取额度')){
    await read.click()
    await p.waitForFunction(()=>!document.querySelector('[data-testid=cockpit-quota-refresh]')?.disabled,null,{timeout:26000})
    if(await account.isVisible()){
     info.local.choices=await account.locator('option:enabled').count()
     if(info.local.choices===1&&await account.inputValue()==='-1')await account.selectOption('0')
     await p.waitForFunction(()=>!document.querySelector('[data-testid=cockpit-quota-refresh]')?.disabled,null,{timeout:26000})
    }
    info.local.progress=await p.locator('.sk-brief progress').count()
    info.local.refreshAvailable=(await read.innerText()).trim()==='刷新额度'
    if(info.local.refreshAvailable){
     await read.click()
     assert.equal((await read.innerText()).trim(),'确认联网')
     await p.locator('.sk-foot').getByRole('button',{name:'取消'}).click()
     info.local.cancelled=true
    }
   }
   report()
   await by('access-open').click();await by('access-accounts').click()
   await by('cta-load').waitFor()
   await by('cta-platform').selectOption('codex')
   await by('cta-load').click()
   await by('cta-row').first().waitFor({timeout:25000})
   info.local.codexRows=await by('cta-row').count()
   await by('cta-codex-status').click()
   await by('cta-codex-result').waitFor({timeout:25000})
   info.local.bound=await p.locator('.cta-card-current[data-default=yes]').count()
   const match=p.locator('.cta-account-card:has(.cta-card-current[data-default=yes])')
   if(info.local.bound===1){
    await match.getByTestId('cta-quota').click()
    await by('cta-windows').waitFor({timeout:26000})
    info.local.codexWindows=await by('cta-windows').locator('progress').count()
   }
   console.log('read-only',info.local)
  }
  info.dispatch=await app.evaluate(()=>globalThis.probes)
  assert.deepEqual(info.dispatch,[])
  assert.deepEqual(info.errors,[])
  assert.ok(frames.length>8&&frames.every(f=>f.total===12&&f.width===3840&&f.height===2160&&!f.error&&!f.paused))
  assert.ok(info.loop)
  assert.ok(info.maxBreakers>0&&frames.some(f=>f.drops?.film&&f.drops?.slips&&f.drops?.joins))
  assert.ok(info.nativeMinimized&&info.reduced.paused&&info.minimized.paused&&!info.resumed.paused)
  assert.equal(info.minimized.state,'still')
  assert.equal(info.resumed.state,'live')
  assert.equal(info.beforeReduce.play,'playing')
  assert.equal(info.still.time,info.reduced.time)
  assert.equal(info.reduced.state,'still')
  info.passed=true
 }catch(error){
  const page=app.windows()[0]
  if(page)info.modal=await page.locator('dialog[open]').evaluateAll(list=>list.map(e=>[e.className,e.dataset.testid])).catch(()=>[])
  throw error
 }finally{
  report()
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
run().then(()=>console.log('pass',info.passed)).catch(e=>{console.error(e.stack.slice(0,1024));process.exitCode=1})
