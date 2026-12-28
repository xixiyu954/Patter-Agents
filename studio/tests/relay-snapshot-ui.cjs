'use strict'
// node tests/relay-snapshot-ui.cjs build/<slot>/Patter-Preview <fresh-report-dir> [rounds]
// Reproduce the recorded tour with a disposable preview, real demo and real CDP pointer input.
const { _electron }=require('playwright'),fs=require('node:fs'),path=require('node:path')
const {monitorEventLoopDelay}=require('node:perf_hooks')
const assert=require('node:assert/strict')
const {portableTest,quitPreview}=require('./preview-path.cjs')
const [root,report,rounds='20']=process.argv.slice(2)
assert.ok(Number.isInteger(+rounds)&&+rounds>0&&+rounds<=100)
const out=path.resolve(report)
fs.mkdirSync(out,{recursive:true})
assert.deepEqual(fs.readdirSync(out),[],'Keep previous evidence')
const {dir,executablePath}=portableTest(root,'snapshot')
const base=fs.realpathSync.native(require('node:os').tmpdir())
const projects=fs.mkdtempSync(path.join(base,'patter-snapshot-'))
const identity=fs.lstatSync(projects,{bigint:true})
process.once('exit',()=>{
 const stat=fs.lstatSync(projects,{bigint:true})
 assert.ok(!stat.isSymbolicLink()&&stat.isDirectory()&&identity.dev===stat.dev&&identity.ino===stat.ino)
 assert.equal(path.dirname(fs.realpathSync.native(projects)),base)
 fs.rmSync(projects,{recursive:true,maxRetries:4,retryDelay:200})
})
function observe(){
 const info=window.snapshotProbe={events:[],long:[],switches:[],mounts:0,absent:0}
 const tab=()=>document.querySelector('[data-testid=relay-tab-history]')
 const selected=()=>document.querySelector('.rw-nav [aria-pressed=true]')?.dataset.testid
 let last=null,pressed,clickAt
 new PerformanceObserver(list=>{for(const x of list.getEntries())info.long.push([x.startTime,x.duration])}).observe({type:'longtask'})
 new MutationObserver(()=>{
  const node=tab()
  if(last!==node){
   if(last)info.absent++
   if(node)info.mounts++
   last=node
   info.events.push([performance.now(),node?'mount':'removed',document.querySelector('dialog[open]')?.dataset.view])
  }
  const key=selected()
  if(pressed!==key){
   pressed=key
   info.events.push([performance.now(),key])
   if(pressed==='relay-tab-history'&&clickAt){
    const row={commit:performance.now()-clickAt,at:clickAt}
    info.switches.push(row)
    requestAnimationFrame(()=>{row.nextFrame=performance.now()-row.at})
    clickAt=null
   }
  }
 }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-busy']})
 for(const name of ['pointerover','pointerdown','click','visibilitychange','focus','blur','cancel','close']){
  window.addEventListener(name,e=>{
   const target=e.target?.closest?.('button')
   if(e.target!==window&&e.target!==document&&!target?.closest('.rw-nav')&&e.target?.tagName!=='DIALOG')return
   const t=performance.now()
   info.events.push([t,name,target?.dataset.testid||document.visibilityState])
   if(name==='click'&&target===tab())clickAt=t
  },true)
 }
}
async function run(){
 const app=await _electron.launch({executablePath,timeout:60000,args:['--disable-background-networking']})
 const log={root,rounds:+rounds,errors:[],trials:[],frames:0,bytes:0}
 const delay=monitorEventLoopDelay({resolution:10})
 let page,cdp
 try{
  page=await app.firstWindow({timeout:60000})
  page.on('pageerror',e=>log.errors.push(String(e)))
  page.setDefaultTimeout(6500)
  const profile=await app.evaluate(({app,BrowserWindow,ipcMain},projects)=>{
   app.setPath('documents',projects)
   globalThis.snapshotIpc=[]
   const handlers=ipcMain._invokeHandlers,s='patter:studio:desk',prior=handlers.get(s)
   handlers.set(s,async(e,p)=>{
    if(p?.domain!=='workbench')return prior(e,p)
    const row={action:p.action,time:Date.now()}
    globalThis.snapshotIpc.push(row)
    try{
     const result=await prior(e,p)
     row.elapsed=Date.now()-row.time
     if(globalThis.pendingAction===p.action){
      globalThis.pendingAction=null
      await new Promise(resolve=>{globalThis.resumeRead=resolve})
     }
     return result
    }finally{row.withBarrier=Date.now()-row.time}
   })
   for(const k of ['chat:send','ecosystem:fleetLaunch','decompose:preview'])handlers.set('patter:'+k,()=>{globalThis.snapshotIpc.push({action:k});throw Error('Unexpected submission')})
   const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1360,800)
   return app.getPath('userData')
  },projects)
  assert.equal(profile,path.join(dir,'Preview-Data'))
  const by=id=>page.getByTestId('relay-'+id),ready=()=>page.locator('.rw fieldset[aria-busy=false]').waitFor({timeout:45000})
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await page.evaluate(()=>document.fonts.ready)
  await page.locator('[data-catalog-scan=ready]').first().waitFor({state:'attached',timeout:75000})
  await page.evaluate(observe)
  cdp=await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame',ev=>{
   cdp.send('Page.screencastFrameAck',{sessionId:ev.sessionId}).catch(()=>{})
   const jpeg=Buffer.from(ev.data,'base64')
   log.frames++;log.bytes+=jpeg.length
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:93,everyNthFrame:1})
  delay.enable()
  await page.getByTestId('agent-hud-open').first().click()
  await page.getByTestId('agent-hud-relay').click()
  await by('demo').click();await ready()
  await by('find-branch').pressSequentially('Codex',{delay:115})
  await by('find-branch').press('Escape')
  await by('node-N-002').click();await by('node-N-002').click()
  await by('clients').click()
  await by('window-client').selectOption('Codex')
  await by('clients').click()
  const note='请接手导出验证，先检查大文件的最后一页。'
  for(let i=0;i<+rounds;i++){
   if(i%4===0){
    const zoom=[1,1,1.25,1.5,1.75][Math.floor(i/4)%5]
    await app.evaluate(({BrowserWindow},[zoom,regular])=>{
     const w=BrowserWindow.getAllWindows()[0]
     w.setContentSize(...(regular?[1360,800]:[1024,680]))
     w.webContents.setZoomFactor(zoom)
    },[zoom,i%20===0])
   }
   await by('tab-messages').click()
   await by('input-message').fill(note)
   await by('tab-memory').click()
   await by('tab-messages').click()
   assert.equal(await by('input-message').inputValue(),note)
   await by('clear').click()
   if(i%4===2||i%4===3)await page.locator('#agent-hud-panel').evaluate(el=>el.scrollTop=el.scrollHeight)
   const history=by('tab-history')
   await history.hover()
   if(i%2===0)await page.waitForTimeout(140) // dwell from the original tour
   const trial=await history.evaluate(el=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return {x,y,width,height,scale:devicePixelRatio,viewport:[innerWidth,innerHeight],hit:el.contains(document.elementFromPoint(x+width/2,y+height/2)),disabled:el.matches(':disabled'),scrollTop:el.closest('.pp-scroll').scrollTop}
   })
   log.trials.push(trial)
   assert.ok(trial.hit&&!trial.disabled)
   const start=performance.now()
   await history.click()
   trial.clickMs=performance.now()-start
   assert.equal(await history.getAttribute('aria-pressed'),'true')
   await by('archive-0').waitFor()
   trial.rss=process.memoryUsage().rss
   if(i===0||i===+rounds-1){
    await by('archive-0').click();await ready()
    await by('compare').click()
    await by('compare-result').waitFor()
    if(!i)await page.screenshot({path:path.join(out,'compare.png')})
   }
   console.log(i+1,Math.round(trial.clickMs),'ms',log.frames,'frames')
  }
  // Hold only the delivery of a real response. Navigation should not depend
  // on disk or host timing. Edits, folder changes and duplicate reads stay off.
  await app.evaluate(({BrowserWindow})=>{
   const w=BrowserWindow.getAllWindows()[0]
   w.webContents.setZoomFactor(1)
   w.setContentSize(1360,800)
  })
  await page.waitForFunction(()=>innerWidth===1360&&innerHeight===800)
  await by('tab-messages').click()
  await by('input-message').fill(note)
  log.barriers=[]
  for(const [action,trigger,target] of [['status','refresh','tab-history'],['snapshot','archive-0','tab-messages']]){
   await app.evaluate(({},key)=>{globalThis.pendingAction=key},action)
   await by(trigger).click()
   await page.locator('.rw fieldset[aria-busy=true]').waitFor()
   const trial={action,target,disabled:await by(target).isDisabled(),controlsLocked:await by('choose').isDisabled()}
   log.barriers.push(trial)
   assert.ok(trial.controlsLocked)
   if(!trial.disabled){
    await by(target).hover()
    const t=performance.now()
    if(action==='status')await by(target).click()
    else{
     await by('tab-history').focus()
     await page.keyboard.press('ArrowLeft')
     await page.keyboard.press('ArrowLeft')
    }
    trial.clickMs=performance.now()-t
    assert.equal(await by(target).getAttribute('aria-pressed'),'true')
    assert.ok(await by(action==='status'?'archive-0':'input-message').isDisabled())
    trial.focused=await by(target).evaluate(el=>document.activeElement===el)
    assert.ok(trial.focused)
   }
   const frame=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'))
   fs.writeFileSync(path.join(out,'pending-'+action+'.png'),Buffer.from(frame,'base64'))
   // Also handle a click that beats the native host response.
   await app.evaluate(()=>{
    globalThis.pendingAction=null
    globalThis.resumeRead?.()
    globalThis.resumeRead=null
   })
   await ready()
   if(trial.disabled)await by(target).click()
   assert.equal(await by(target).getAttribute('aria-pressed'),'true')
  }
  assert.equal(await by('input-message').inputValue(),note)
  await cdp.send('Page.stopScreencast')
  log.ipc=await app.evaluate(()=>globalThis.snapshotIpc)
  assert.deepEqual(log.ipc.map(i=>i.action),['status','demo','snapshot',...(+rounds>1?['snapshot']:[]),'status','snapshot'])
  log.probe=await page.evaluate(()=>window.snapshotProbe)
  assert.equal(log.probe.switches.length,+rounds+1)
  assert.ok(log.barriers.every(row=>!row.disabled),'reading locked local navigation')
  assert.equal(log.probe.absent,0)
  assert.deepEqual(log.errors,[])
  assert.ok(log.frames>0)
  log.passed=true
 }catch(e){
  log.errors.push(e.stack)
  await app.evaluate(()=>{globalThis.pendingAction=null;globalThis.resumeRead?.()}).catch(()=>{})
  await cdp?.send('Page.stopScreencast').catch(()=>{})
  log.ipc=await app.evaluate(()=>globalThis.snapshotIpc).catch(()=>null)
  log.probe=await page?.evaluate(()=>window.snapshotProbe).catch(()=>null)
  await page?.screenshot({path:path.join(out,'failed.png')}).catch(()=>{})
  throw e
 }finally{
  delay.disable()
  log.nodeDelayMs={max:delay.max/1e6,p99:delay.percentile(99)/1e6}
  fs.writeFileSync(path.join(out,'snapshot.json'),JSON.stringify(log,null,2))
  await quitPreview(app,dir)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})

