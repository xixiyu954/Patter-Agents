'use strict'
// Windows production copy. Chromium retains normal GPU selection and vsync.
// No viewport recording during sampling. Measurements are renderer rAF intervals.
const {_electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [folder,output,tag,rounds='2']=process.argv.slice(2)
assert.match(tag,/^[a-zA-Z0-9_-]{1,64}$/)
assert.ok(Number.isSafeInteger(Number(rounds))&&Number(rounds)>0)
fs.mkdirSync(output,{recursive:true})
const file=path.resolve(output,tag+'.json')
const {dir,executablePath}=require('./preview-path.cjs').portableTest(folder,'perf')
const metrics={tag,samples:[],errors:[]},sleep=t=>new Promise(r=>setTimeout(r,t))
async function run(){

 const launched=Date.now()
 const app=await _electron.launch({executablePath,timeout:85000})
 try{
  const p=await app.firstWindow({timeout:85000});p.setDefaultTimeout(15000)
  p.on('pageerror',e=>metrics.errors.push(e.message))
  metrics.gpu=await app.evaluate(async({app,ipcMain,BrowserWindow,screen})=>{
   globalThis.probes=[]
   for(const name of ['chat:send','ecosystem:fleetLaunch'])ipcMain._invokeHandlers.set('patter:'+name,()=>{globalThis.probes.push(name);throw Error('Unexpected execution')})
   const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1440,900);w.show()
   const g=await app.getGPUInfo('complete'),a=g.auxAttributes
   return {version:app.getVersion(),type:a?.glRenderer,compositing:app.getGPUFeatureStatus().gpu_compositing,raster:app.getGPUFeatureStatus().rasterization,refresh:screen.getDisplayMatching(w.getBounds()).displayFrequency,devices:g.gpuDevice.map(d=>[d.active,d.deviceString,d.vendorId,d.deviceId])}
  })
  console.log('GPU',metrics.gpu)
  const q=s=>p.locator(s),b=t=>p.getByTestId(t),go=t=>b(t).click()
  await q('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
  const homeReady=Date.now()-launched
  await p.waitForFunction(()=>{const state=document.querySelector('[data-catalog-scan]')?.dataset.catalogScan;return !state||state==='ready'},null,{timeout:80000})
  const catalogReady=Date.now()-launched
  console.log('startup ms',{homeReady,catalogReady})
  await p.evaluate(()=>document.fonts.ready)

  metrics.startup={homeReady,catalogReady}
  metrics.scene=await p.evaluate(()=>document.documentElement.dataset.seascape)
  assert.equal(metrics.gpu.compositing,'enabled')
  const draft='工作台阅读和分栏拖动 · 输入法核对'
  await q('#goal').fill(draft);await q('#goal').blur()
  await sleep(800)
  await p.evaluate(()=>{
    window.tasks=[]
    const obs=new PerformanceObserver(list=>{for(const x of list.getEntries())window.tasks.push([x.startTime,x.duration])})
    obs.observe({entryTypes:['longtask']})
    // Observe the existing four clicks, without extra automation round trips,
    // layout reads or sleeps. DOM arrival is not proof of a presented frame.
    const targets=new Map([
     ['cockpit','.br-composer [data-testid=pt-channel-selector]'],
     ['fleet','.bf-page'],['settings','[data-testid=pref-motion]'],['agents','.bc-row']
    ])
    const steps=[],loads=[]
    let arrival
    const capture=entries=>{
     for(const e of entries){
      // Keep only start times and coarse kinds, never the URL or a local path.
      const kind=/\.(?:woff2?|ttf|otf)(?:[?#]|$)/i.test(e.name)?'font':
       e.initiatorType==='img'||/\.(?:png|jpe?g|svg|webp|avif|gif|ico)(?:[?#]|$)/i.test(e.name)?'image':
       /\.css(?:[?#]|$)/i.test(e.name)?'style':/\.m?js(?:[?#]|$)/i.test(e.name)?'script':'other'
      loads.push([e.startTime,kind])
     }
    }
    const resources=new PerformanceObserver(list=>capture(list.getEntries()))
    const click=e=>{
     const start=performance.now()
     const route=e.target.closest?.('[data-destination]')?.dataset.destination
     const selector=targets.get(route)
     if(!selector)return
     const step={route,start}
     steps.push(step)
     arrival?.disconnect()
     arrival=new MutationObserver(()=>{
      if(!document.querySelector(selector))return
      arrival.disconnect()
      step.dom=performance.now()
      requestAnimationFrame(()=>{
       step.frame=performance.now()
       requestAnimationFrame(()=>{step.next=performance.now()})
      })
     })
     arrival.observe(document.body,{childList:true,subtree:true})
    }
    window.startRoutes=()=>{
     steps.length=loads.length=0
     document.addEventListener('click',click,true)
     resources.observe({entryTypes:['resource']})
    }
    window.endRoutes=(stamps,tasks)=>{
     document.removeEventListener('click',click,true)
     arrival?.disconnect()
     capture(resources.takeRecords())
     resources.disconnect()
     const round=n=>Math.round(n*10)/10
     return steps.map(({route,start,dom,frame,next},i)=>{
      const end=steps[i+1]?.start??performance.now()
      const within=t=>t>=start&&t<end
      const delta=t=>t==null?null:round(t-start)
      // Attribute an interval by its ending rAF stamp. The first can span a click.
      const gaps=stamps.flatMap((t,j)=>j&&within(t)?[t-stamps[j-1]]:[])
      const long=tasks.filter(([t])=>within(t))
      const counts={}
      for(const [t,kind] of loads)if(within(t))counts[kind]=(counts[kind]||0)+1
      return {route,offset:round(start-stamps[0]),toDom:delta(dom),toFrame:delta(frame),toNextFrame:delta(next),
       max:gaps.length?round(Math.max(...gaps)):null,over32:gaps.filter(t=>t>32).length,
       long:long.length,longMs:Math.round(long.reduce((n,x)=>n+x[1],0)),resources:counts}
     })
    }
  })
  const cdp=await p.context().newCDPSession(p)
  await cdp.send('Performance.enable')
  const sample=async(name,fn)=>{
   await sleep(240)
   const cpu=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
   const a=await cpu()
   const navigation=name==='navigation'
   await p.evaluate(nav=>new Promise(done=>{
    if(nav)window.startRoutes()
    window.stamps=[];window.sampling=true
    requestAnimationFrame(function tick(t){if(!window.sampling)return;window.stamps.push(t);if(window.stamps.length===2)done();requestAnimationFrame(tick)})
   }),navigation)
   await fn();await sleep(220)
   const result=await p.evaluate(nav=>{
    window.sampling=false
    const s=window.stamps,d=s.slice(1).map((v,i)=>v-s[i]).sort((a,b)=>a-b)
    const tasks=window.tasks.filter(t=>t[0]>=s[0]&&t[0]<=s.at(-1))
    const stats={frames:d.length,span:+(s.at(-1)-s[0]).toFixed(1),p50:+d[Math.floor(d.length*.50)].toFixed(2),p95:+d[Math.floor(d.length*.95)].toFixed(2),max:+d.at(-1).toFixed(1),over16:d.filter(x=>x>16.8).length,over32:d.filter(x=>x>32).length,long:tasks.length,longMs:Math.round(tasks.reduce((s,v)=>s+v[1],0)),visible:document.visibilityState}
    if(nav)stats.routes=window.endRoutes(s,tasks)
    return stats
   },navigation)
   const z=await cpu()
   for(const key of ['LayoutCount','RecalcStyleCount','LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration'])result[key]=Math.round((z[key]-a[key])*(key.endsWith('Count')?1:1000))
   metrics.samples.push({name,...result})
   console.log(name,result.frames,'p95',result.p95,'max',result.max,'slow',result.over16,'long',result.long,'layout',result.LayoutCount,'task ms',result.TaskDuration)
   fs.writeFileSync(file,JSON.stringify(metrics,null,2))
  }
  const rect=async loc=>{const r=await loc.boundingBox();return [r.x+r.width/2,r.y+r.height/2]}
  const key=async k=>p.keyboard.press(k)
  for(let i=0;i<Number(rounds);i++){
   await sample('hover',async()=>{
     for(const id of ['studio-classic','studio-fleet','studio-cabin','studio-agents','studio-board','studio-classic','studio-command','studio-templates']){
       await p.mouse.move(...await rect(b(id)));await sleep(92)
     }
   })
   await sample('overlay',async()=>{
     for(let n=0;n<3;n++){await key('Control+k');await b('command-search').waitFor();await sleep(155);await key('Escape');await b('command-search').waitFor({state:'hidden'});await sleep(130)}
   })
   await sample('navigation',async()=>{
     await go('studio-classic');await q('.br-composer [data-testid=pt-channel-selector]').waitFor();await sleep(130)
     await go('br-fleet');await q('.bf-page').waitFor();await sleep(145)
     await go('br-settings');await b('pref-motion').waitFor();await sleep(135)
     await go('br-agents');await q('.bc-row').first().waitFor()
   })
   await sleep(430)
   const list=q('.bc-row').first()
   await p.mouse.move(...await rect(list))
   const pos=()=>list.evaluate(el=>el.parentNode.scrollTop)
   let moved=0
   await sample('scroll',async()=>{
    for(const dy of [75,-75]){
     for(let k=0;k<18;k++){await p.mouse.wheel(0,dy);await sleep(14)}
     moved=Math.max(moved,await pos())
    }
   })
   assert(moved>100)
   await go('br-cockpit');await q('.br-composer textarea').first().waitFor()
   if(await b('expand-details').isVisible())await go('expand-details')
   await q('.dt-inspector-grip').waitFor()
   await sleep(260)
   // The CLI does not expose reasoning segments. Test the live capability popover separately.
   const current=await rect(q('.dt-inspector-grip'))
   await p.mouse.move(...current)
   let displacement=0
   await sample('drag',async()=>{
    await p.mouse.down()
    for(let j=1;j<=60;j++){await p.mouse.move(current[0]+34*Math.sin(Math.PI*j/15),current[1]);await sleep(11);if(j===8||j===23)displacement=Math.max(displacement,Math.abs((await rect(q('.dt-inspector-grip')))[0]-current[0]))}
    await p.mouse.up()
   })
   assert.ok(displacement>8,'inspector divider actually moved')
   ;(metrics.dragPixels ||= []).push(displacement)
   await go('studio-return');await q('#goal').waitFor()
   assert.equal(await q('#goal').inputValue(),draft)
   await sleep(300)
  }
  metrics.sends=await app.evaluate(()=>globalThis.probes)
  metrics.idle=await p.evaluate(()=>document.getAnimations().length)
  assert.deepEqual(metrics.errors,[]);assert.deepEqual(metrics.sends,[])
  metrics.done=true
  console.log('PASS',metrics.samples.length,metrics.idle)
 }finally{
  fs.writeFileSync(file,JSON.stringify(metrics,null,2))
  await require('./preview-path.cjs').quitPreview(app,dir)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
