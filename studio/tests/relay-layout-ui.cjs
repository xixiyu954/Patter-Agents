'use strict'
const { _electron }=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {portableTest,quitPreview}=require('./preview-path.cjs')
const [root,report,mode='check',scale='1']=process.argv.slice(2)
const out=path.resolve(report),projects=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'atlas-'))
fs.mkdirSync(out,{recursive:true});assert.deepEqual(fs.readdirSync(out),[])
const {dir,executablePath}=portableTest(root,'triage')
const result={errors:[],checks:[],failures:[],samples:[],motion:[]}
const check=(ok,label)=>{(ok?result.checks:result.failures).push(label);if(!ok)console.log('FAIL',label)}
const draft='复核批量导出的筛选条件与分页，保留独立草稿，核对验收证据。'
async function run(){
 const app=await _electron.launch({executablePath,timeout:70000,args:['--disable-background-networking','--force-device-scale-factor='+scale]})
 let page
 try{
  page=await app.firstWindow({timeout:60000})
  page.on('pageerror',e=>result.errors.push(String(e)))
  page.setDefaultTimeout(11000)
  const profile=await app.evaluate(({app,ipcMain},projects)=>{
   app.setPath('documents',projects)
   globalThis.forbidden=[]
   for(const k of ['chat:send','ecosystem:fleetLaunch','decompose:preview'])ipcMain._invokeHandlers.set('patter:'+k,()=>{globalThis.forbidden.push(k);throw Error('Unexpected submission')})
   return app.getPath('userData')
  },projects)
  assert.equal(profile,path.join(dir,'Preview-Data'))
  const by=id=>page.getByTestId(id),at=id=>by('relay-'+id),fleet=id=>by('fleet-'+id),loc=s=>page.locator(s)
  const ready=()=>loc('.rw fieldset[aria-busy=false]').waitFor({timeout:45000})
  const key=k=>page.keyboard.press(k),nav=id=>loc('.br-rail [data-destination='+id+']').first().click()
  const size=async(w,h,z=1)=>{
   await app.evaluate(({BrowserWindow},[w,h,z])=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.webContents.setZoomFactor(z);win.setContentSize(w,h)},[w,h,z])
   await page.waitForTimeout(260)
  }
  const shot=async name=>{
   await page.waitForTimeout(240)
   const data=await page.evaluate(()=>{
    const selectors='.sk-commands,.br-header,.bf-board,.bf-scroll,.ft-overview,.ft-node,.rw,.bf-rail,.ft-content,.br-heading,.br-actions,.br-composer,.pt-input-tools,.wk-grid,.wk-write,#planning,#planning .actions,#planning .work,.paper textarea,.paper .tools,.pa-grid,.pa-picker'
    const visible=e=>e.getBoundingClientRect().width>0
    const overflow=[...document.querySelectorAll(selectors)].filter(e=>visible(e)&&e.scrollWidth-e.clientWidth>2).map(e=>[e.className||e.id,e.scrollWidth-e.clientWidth])
    const top=[...document.querySelectorAll('.sk-commands button')].filter(visible).map(e=>{
     const b=e.getBoundingClientRect();return [e.dataset.testid,Math.round(b.left),Math.round(b.right),e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),e.title]
    })
    return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,overflow,top}
   })
   result.samples.push({name,...data});check(!data.overflow.length,name+' layout '+JSON.stringify(data.overflow))
   check(data.top.every((t,i,a)=>t[3]&&(!i||t[1]>=a[i-1][2]-1)&&t[2]<=data.width-100/data.dpr),name+' titlebar targets')
   if(!name.startsWith('plan'))check(['access-open','agent-hud-open','command','approvals','theme'].every(id=>data.top.some(t=>t[0]?.endsWith(id))),name+' all toolbar actions')
   check(data.top.every(t=>t[4]),name+' action hints')
   const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'))
   fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png,'base64'))
  }
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await page.evaluate(()=>document.fonts.ready)
  const wide=()=>size(1440,900),narrow=()=>size(1030,715),zoom=()=>size(1030,715,1.5)
  await wide()
  await loc('#goal').fill(draft)
  await by('pt-home-plan').waitFor();await page.waitForFunction(()=>!document.querySelector('#plan')?.disabled);await shot('studio')
  await narrow();await shot('studio-narrow')
  await zoom();await shot('studio-zoom')
  await loc('#goal').press('Control+Enter')
  await loc('#planning').waitFor()
  await shot('plan-zoom')
  await wide();await shot('plan')
  await by('pt-plan-back').click()
  assert.equal(await loc('#goal').inputValue(),draft)
  await nav('cockpit')
  await by('bridge-cockpit').waitFor()
  await shot('cockpit')
  await narrow();await shot('cockpit-narrow')
  await zoom();await shot('cockpit-zoom')
  const heading=await loc('.br-heading h1').boundingBox(), quick=await loc('.br-quick').boundingBox()
  check(heading.x+heading.width<=quick.x+1||heading.y+heading.height<=quick.y+1,'cockpit action separation')
  check(await loc('.br-actions [data-testid=pt-composer-send]').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),'cockpit send in viewport')
  if(await by('parallel-toggle').isVisible()){
   await by('parallel-toggle').click()
   await by('parallel-picker').waitFor()
   await shot('split-zoom');check(await by('parallel-search').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),'picker visible in stacked mode');await wide();await shot('split')
   await by('parallel-exit').click()
  }
  await wide()
  if(mode==='check'){
   // Hold the first read in this temporary instance only. Fail it once to
   // exercise the UI's own retry without simulating a successful state.
   await app.evaluate(({ipcMain})=>{
    const id='patter:studio:desk',handlers=ipcMain._invokeHandlers,real=handlers.get(id)
    handlers.set(id,async(event,payload)=>{
     if(payload?.domain==='workbench'&&payload.action==='status'){
      handlers.set(id,real)
      await new Promise(resolve=>{globalThis.resumeList=resolve})
      return {ok:false,error:'项目读取超时，请检查目录后刷新。'}
     }
     return real(event,payload)
    })
   })
   await nav('fleet')
   await loc('.rw-blank').waitFor()
   const unknown=async name=>{
    check(await fleet('attention').locator('b').innerText()==='—',name+' no false zero')
    check(await loc('.ft-empty').count()===0,name+' no premature empty state')
   }
   await shot('loading')
   await unknown('loading')
   await app.evaluate(()=>globalThis.resumeList())
   await at('retry').waitFor()
   check((await loc('.rw [role=alert]').innerText()).includes('超时'),'IPC error visible')
   await shot('retry')
   await unknown('read error')
   await at('retry').click()
   await ready();await at('demo').waitFor()
   await shot('empty')
   check(await fleet('attention').locator('b').innerText()==='0'&&await loc('.ft-empty').isVisible(),'confirmed empty')
  }else{await nav('fleet');await ready()}
  await at('demo').click();await at('node-N-003').waitFor();await ready()
  await shot('fleet')
  const current=at('node-N-003')
  const inspect=async tag=>{
   const text=await current.innerText()
   check(text.includes('验证大文件导出')&&text.includes('Claude Code')&&text.includes('68%')&&text.includes('阻塞'),tag+' node status, title, worker and actual progress')
   check(await current.evaluate(el=>[...el.querySelectorAll('strong,span,b,small')].every(e=>e.scrollWidth-e.clientWidth<=2)),tag+' node wraps')
   check((await loc('.ft-overview').innerText()).includes('已交付'),tag+' totals visible')
  }
  await inspect('normal')
  await narrow();await shot('fleet-narrow')
  if(mode==='check'){
   await size(1200,845,1.5)
   await shot('fleet-800')
   check(Math.abs(result.samples.at(-1).width-800)<=1,'800 CSS px')
  }
  await zoom()
  if(await fleet('tree').isVisible())await fleet('tree').click()
  await current.waitFor();await shot('fleet-zoom')
  await inspect('zoom')
  await by('br-theme').click();await shot('fleet-dark')
  await by('br-theme').click()
  await wide()
  if(mode==='check')await interactions({page,app,shot,check,by,at,fleet,ready,key,nav,loc,wide,zoom,narrow,current})
  result.forbidden=await app.evaluate(()=>globalThis.forbidden)
  assert.deepEqual(result.forbidden,[]);assert.deepEqual(result.errors,[])
  assert.deepEqual(result.failures,[])
  result.passed=true
 }catch(e){
  result.error=e.stack;await page?.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e
 }finally{
  fs.writeFileSync(path.join(out,'layout.json'),JSON.stringify(result,null,2))
  await quitPreview(app,dir)
 }
}
run().then(()=>console.log('PASS',result.checks.length,'checks')).catch(e=>{console.error(e);process.exitCode=1})

async function interactions({page,app,shot,check,by,at,fleet,ready,key,nav,loc,wide,zoom,narrow,current}){
 const wait=n=>page.waitForTimeout(n)
 const active=el=>el.evaluate(e=>e===document.activeElement)
 const click=async id=>{await at(id).click();await ready()}
 const handle=async(selector,dx)=>{
  const grip=loc(selector)
  await grip.waitFor()
  const value=async()=>Number(await grip.getAttribute('aria-valuenow'))
  const start=await value()
  await grip.hover()
  const {x,y,width,height}=await grip.boundingBox()
  const sample=async()=>grip.evaluate(el=>{
   const pane=el.classList.contains('ft-grip')?el.previousElementSibling:el.nextElementSibling
   return {width:pane?.getBoundingClientRect().width,cls:pane?.className,value:Number(el.getAttribute('aria-valuenow'))}
  })
  const trace={selector,initial:await sample()}
  ;(result.grips??=[]).push(trace)
  await page.mouse.move(x+width/2,y+height/2)
  await page.mouse.down()
  await page.mouse.move(x+width/2+dx,y+height/2,{steps:6})
  await page.mouse.up()
  await wait(220)
  trace.pointer=await sample()
  check(Math.abs(await value()-start-Math.abs(dx))<2,selector+' drag')
  await grip.press(dx>0?'ArrowLeft':'ArrowRight')
  await wait(190)
  trace.arrow=await sample()
  check(Math.abs(await value()-start-Math.abs(dx)+16)<2,selector+' arrow')
  await grip.press('Enter')
  await wait(190)
  trace.reset=await sample()
  check(await value()===start,selector+' reset')
  check(Object.values(trace).filter(v=>typeof v==='object').every(v=>Math.abs(v.value-v.width)<2),selector+' visible pane follows separator')
 }
 const attention=by('project-attention')
 await nav('home')
 await loc('#goal').waitFor()
 check(await attention.isVisible(),'studio local handoff alert')
 if(await attention.isVisible()){
  check(await attention.evaluate(b=>b.textContent.includes('示例')&&getComputedStyle(b).backgroundColor!=='rgba(0, 0, 0, 0)'),'demo labeled and alert not transparent')
  await shot('attention')
  await zoom();await shot('attention-zoom')
  check((await attention.getAttribute('title')).includes('上次查看'),'attention scope')
  await attention.press('Enter');await current.waitFor({state:'attached'});await ready()
 }else await nav('fleet')
 await wide();await ready()
 await nav('cockpit');await by('bridge-cockpit').waitFor()
 check(await attention.isVisible(),'cockpit local handoff alert')
 if(await attention.isVisible()){
  await shot('cockpit-alert')
  await attention.click()
 }else await nav('fleet')
 await ready()
 await current.waitFor()
 check((await current.innerText()).includes('阻塞')&&await current.getAttribute('aria-pressed')==='true','returns to blocked branch')
 await handle('.ft-grip',44)
 await zoom()
 if(await fleet('tree').getAttribute('aria-expanded')!=='true')await fleet('tree').press('Enter')
 if(!await active(fleet('search'))){await fleet('tree').click();await fleet('tree').press('Enter')}
 check(await active(fleet('search')),'focus inside task drawer')
 await fleet('search').fill('复核行数');await key('Escape')
 check(await fleet('search').inputValue()===''&&await fleet('search').isVisible(),'first Escape clears search')
 await key('Escape')
 check(!await fleet('search').isVisible()&&await active(fleet('tree')),'second Escape closes and returns focus')
 await wide()
 for(const [button,panel] of [['access-open','access-center'],['agent-hud-open','agent-hud'],['br-command','sheet-command']]){
  await by(button).focus();await key('Enter');await by(panel).waitFor()
  await key('Escape');await by(panel).waitFor({state:'hidden'})
  check(await active(by(button)),button+' key and focus restoration')
 }
 await key('Control+k');await by('sheet-command').waitFor();await key('Escape')
 await by('br-approvals').press('Enter')
 await by('p6-approval-drawer').getByRole('button',{name:'收起'}).click()
 await by('p6-approval-drawer').waitFor({state:'hidden'})
 await page.emulateMedia({reducedMotion:'no-preference'})
 await page.evaluate(()=>{
  window.branchMotion=[]
  for(const type of ['transitionstart','transitionend','animationstart','animationend']){
   document.addEventListener(type,e=>{
    const leaf=e.target.closest('.ft-leaf')
    if(!leaf)return
    window.branchMotion.push({type,node:leaf.querySelector('.ft-node')?.id,part:e.target.className,effect:e.animationName||e.propertyName,t:performance.now()})
   },true)
  }
 })
 const stop=process.env.PATTER_TEST_FFMPEG?await require('./record932.cjs')(page,out,process.env.PATTER_TEST_FFMPEG,'fleet.webm'):null
 await page.evaluate(()=>{
  window.intervals=[]
  let prev
  function frame(now){
   if(prev)window.intervals.push(now-prev)
   prev=now
   window.nextFrame=requestAnimationFrame(frame)
  }
  window.nextFrame=requestAnimationFrame(frame)
 })
 await wait(450)
 const root=at('node-N-001')
 await root.press('ArrowLeft');await wait(400)
 check(await loc('.ft-node').count()===1,'fold from keyboard')
 await root.press('ArrowRight');await wait(390)
 await root.press('ArrowRight')
 check(await active(at('node-N-002')),'branch keyboard focus')
 await at('node-N-002').press('Enter');await at('follow').waitFor()
 await wait(360);await click('follow')
 await click('resolve')
 await wait(360)
 check((await current.innerText()).includes('进行中'),'resolve updates actual status')
 const update=async n=>{
  if(!await at('input-percent').isVisible())await at('edit-progress').click()
  await at('input-percent').fill(String(n))
  await at('input-note').fill('依据本地样本复核导出总数，完成批次 '+n)
  await click('progress')
  await current.locator('[role=progressbar][aria-valuenow="'+n+'"]').waitFor()
  await wait(420)
  const meter=await current.locator('.ft-meter i').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)
  check(Math.abs(meter-n/100)<.001,'saved progress '+n)
 }
 await update(87)
 await wait(460)
 result.frameIntervals=await page.evaluate(()=>{cancelAnimationFrame(window.nextFrame);return window.intervals})
 if(stop)await stop()
 result.motion=await page.evaluate(()=>window.branchMotion)
 check(result.motion.some(v=>v.type==='transitionend'&&v.effect==='transform'&&v.node==='branch-N-003'),'real progress motion')
 check(result.motion.some(v=>v.type==='animationend'&&v.effect==='ft-status'&&v.node==='branch-N-003'),'status feedback')
 await shot('progress')
 const long='等待补齐去标识化的批量导出样本，以便校验多语言字符和分页。'+'样本编号'.repeat(12)+'AB203-'.repeat(22)+'需核对最后一行。'
 await at('show-block').click()
 await at('input-block').fill(long);await click('block')
 const details=fleet('details-N-003')
 await details.press('Enter')
 check((await current.textContent()).includes(long),'complete long blocker')
 check(await current.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'long token wrapping')
 await shot('long')
 await details.press('Enter')
 await fleet('search').fill('最后一行')
 check(await current.isVisible(),'search within collapsed text')
 await fleet('clear').click()
 await page.emulateMedia({reducedMotion:'reduce'})
 await wait(360)
 await page.evaluate(()=>{window.branchMotion=[]})
 await root.press('ArrowLeft');await root.press('ArrowRight')
 await click('resolve')
 await update(92)
 result.reduced=await page.evaluate(()=>window.branchMotion)
 check(!result.reduced.length,'system reduced motion')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await nav('settings')
 await by('pref-motion').click()
 await nav('fleet');await ready();await current.waitFor()
 await wait(390)
 await page.evaluate(()=>{window.branchMotion=[]})
 await root.press('ArrowLeft');await root.press('ArrowRight')
 await wait(300)
 result.localReduced=await page.evaluate(()=>window.branchMotion)
 check(!result.localReduced.length&&await loc('.p6-shell[data-reduced=yes] .ft-page').isVisible(),'app reduced motion')
 await nav('settings');await by('pref-motion').click()
 await nav('cockpit');await by('bridge-cockpit').waitFor()
 check(!await attention.count(),'no old alert after resolution')
 await handle('.dt-inspector-grip',-40)
 const main=loc('.br-chat textarea[aria-label="任务消息"]')
 check(await main.inputValue()===draft,'shared draft retained')
 await main.fill(draft.repeat(12))
 await main.evaluate(el=>el.setSelectionRange(2,6))
 await by('parallel-toggle').click()
 await by('parallel-new').click()
 await by('parallel-title').fill('核对导出结果与验收条件'.repeat(5))
 await by('parallel-create').click()
 await by('parallel-draft').fill('独立草稿')
 await shot('split-two')
 await by('parallel-focus').click()
 await by('parallel-focus').click()
 await by('parallel-exit').click()
 await wait(180)
 check(await main.inputValue()===draft.repeat(12)&&await main.evaluate(el=>el.selectionStart===2&&el.selectionEnd===6),'split draft caret')
 await main.fill(draft)
 await nav('home')
 check(await loc('#goal').inputValue()===draft,'studio draft retained')
 await loc('#goal').fill(draft.repeat(10));await loc('#goal').press('Control+Enter')
 await loc('#planning').waitFor()
 await zoom();await shot('plan-long')
 check(await loc('#summary').evaluate(el=>el.scrollWidth<=el.clientWidth+2&&getComputedStyle(el).overflowY==='auto'),'multi-line review requirement')
 await by('pt-plan-back').click()
 check(await loc('#goal').inputValue()===draft.repeat(10),'long draft after review')
}
