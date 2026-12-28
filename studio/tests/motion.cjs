'use strict'
// Record the isolated app renderer, never the user's desktop. Preserve CDP timestamps.
const { _electron }=require('playwright'),fs=require('node:fs'),path=require('node:path')
const {spawn}=require('node:child_process'),{once}=require('node:events'),assert=require('node:assert/strict')
const [location,output,ffmpeg]=process.argv.slice(2), folder=path.resolve(location),dest=path.resolve(output)
const {dir,executablePath}=require('./preview-path.cjs').portableTest(folder,'motion')
const video=path.join(dest,'Patter-9.3.2-workflow.mp4')
const log={steps:[],events:[],errors:[]}
async function run(){
 fs.mkdirSync(dest,{recursive:true})
 const app=await _electron.launch({executablePath,timeout:60000})
 const frames=[]
 try{
  const page=await app.firstWindow({timeout:60000})
  page.on('pageerror',e=>log.errors.push(String(e)))
  page.setDefaultTimeout(14000)
  const info=await app.evaluate(({app,BrowserWindow,ipcMain})=>{
   globalThis.probes=[]
   for(const k of ['chat:send','ecosystem:fleetLaunch','decompose:preview'])ipcMain._invokeHandlers.set('patter:'+k,()=>{globalThis.probes.push(k);throw Error('Unexpected submission')})
   const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1360,800);w.show();w.focus()
   return {profile:app.getPath('userData'),version:app.getVersion()}
  })
  assert.equal(info.profile,path.join(dir,'Preview-Data'));log.version=info.version
  const q=s=>page.locator(s),by=id=>page.getByTestId(id),go=id=>by(id).click()
  await q('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await page.evaluate(()=>document.fonts.ready)
  assert.equal(await by('pt-composer-send').isDisabled(),true)
  assert.equal(await by('pt-home-plan').isDisabled(),true)
  assert.equal(await by('cover-open').count(),0)
  await q('[data-catalog-scan=ready]').first().waitFor({state:'attached',timeout:75000})
  log.empty={sendDisabled:true,planDisabled:true,fixedOcean:true}
  const draft='为桌面端新增会话搜索与标签筛选'
  await q('#goal').fill(draft);await q('#goal').blur()
  await page.waitForTimeout(440)
  await page.evaluate(()=>{
   window.motionLog=[]
   for(const name of ['transitionstart','animationstart'])document.addEventListener(name,e=>{
    if(!e.target.closest('.p6-shell'))return
    window.motionLog.push([Math.round(performance.now()),e.target.dataset.control||e.target.className?.toString().slice(0,50),e.propertyName||e.animationName,e.pseudoElement])
   },true)
  })
  const cdp=await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame',ev=>{
   cdp.send('Page.screencastFrameAck',{sessionId:ev.sessionId}).catch(()=>{})
   frames.push({time:ev.metadata.timestamp??Date.now()/1000,buf:Buffer.from(ev.data,'base64')})
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:93,everyNthFrame:1})
  const pause=ms=>page.waitForTimeout(ms)
  const chapter=name=>log.steps.push({name,time:Date.now()})
  const escape=()=>page.keyboard.press('Escape')
  const sample=()=>page.evaluate(()=>{
   const v=document.querySelector('.pt-ocean video'),c=document.querySelector('.pt-condensation canvas')
   return {time:v.currentTime,width:v.videoWidth,height:v.videoHeight,paused:v.paused,glass:c?.dataset.state,water:c?.rainStats?.slips}
  })
  chapter('海浪与工作室草稿')
  log.begin=await sample()
  await pause(1000)
  await by('pt-channel-selector').hover()
  await pause(260)
  await go('pt-channel-selector')
  await by('channel-search').waitFor()
  await pause(820)
  await escape()
  await by('pt-channel-popover').waitFor({state:'hidden'})
  await pause(420)
  log.sea=await sample()
  assert.equal(log.sea.width,3840)
  assert.ok(Math.abs(log.sea.time-log.begin.time)>.18,'Ocean did not advance')
  chapter('分工与依赖检查')
  await go('pt-home-plan')
  await by('pt-plan-dialog').waitFor()
  await pause(880)
  await go('pt-plan-node-build')
  await pause(440)
  await go('pt-plan-dep-tests')
  await pause(820)
  await go('pt-plan-undo')
  await pause(500)
  await go('pt-plan-node-design')
  await go('pt-plan-dep-review')
  await pause(640)
  assert.ok(await by('pt-plan-transfer').isDisabled())
  await go('pt-plan-locate')
  await pause(660)
  await go('pt-plan-undo')
  await pause(450)
  chapter('复核与修改工时')
  await go('pt-plan-transfer')
  const first=q('#receipt summary').first()
  await first.waitFor()
  await pause(600)
  await first.click()
  await pause(740)
  await by('fleet-minutes').fill('40')
  await pause(830)
  await by('fleet-hours').fill('3')
  await pause(840)
  await escape()
  await by('pt-plan-dialog').waitFor()
  await pause(400)
  await go('pt-plan-back')
  await pause(800)
  chapter('切到驾驶舱并保留草稿')
  await go('studio-classic')
  await by('bridge-cockpit').waitFor()
  assert.equal(await q('.br-composer textarea').first().inputValue(),draft)
  await pause(1100)
  await go('studio-return')
  await q('#goal').waitFor()
  assert.equal(await q('#goal').inputValue(),draft)
  await pause(800)
  await cdp.send('Page.stopScreencast')
  log.events=await page.evaluate(()=>window.motionLog)
  log.sends=await app.evaluate(()=>globalThis.probes)
  assert.deepEqual(log.sends,[])
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForFunction(()=>document.querySelector('.pt-ocean video').paused)
  await go('pt-home-plan')
  await pause(350)
  log.reduced=await sample()
  assert.ok(log.reduced.paused)
  log.idle=await page.evaluate(()=>document.querySelector('.ps-stage').getAnimations({subtree:true}).filter(a=>a.playState==='running').length)
  assert.equal(log.idle,0)
  assert.deepEqual(log.errors,[])
 }finally{
  fs.writeFileSync(path.join(dest,'motion.json'),JSON.stringify(log,null,2))
  await require('./preview-path.cjs').quitPreview(app,dir)
 }
 assert.ok(frames.length>12)
 const t0=frames[0].time, duration=frames.at(-1).time-t0+.7
 const args=['-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg','-r','30','-i','pipe:0','-an','-c:v','libx264','-threads','4','-preset','veryfast','-crf','16','-movflags','+faststart','-pix_fmt','yuv420p',video]
 const proc=spawn(ffmpeg,args,{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close');let i=0
 for(let n=0;n<duration*30;n++){
  const ms=n/30
  while(i+1<frames.length&&frames[i+1].time-t0<=ms)i++
  if(!proc.stdin.write(frames[i].buf))await once(proc.stdin,'drain')
 }
 proc.stdin.end();assert.equal((await done)[0],0)
 log.frames=frames.length;log.duration=duration
 log.steps=log.steps.map(s=>({...s,time:Math.max(0,+(s.time/1000-t0).toFixed(2))}))
 fs.writeFileSync(path.join(dest,'motion.json'),JSON.stringify(log,null,2))
 console.log('PASS',log.frames,'CDP frames',duration,'seconds',fs.statSync(video).size,'bytes')
}
run().catch(e=>{console.error(e);process.exitCode=1})
