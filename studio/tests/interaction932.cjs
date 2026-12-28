'use strict'
const {_electron}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const [source,out,tag]=process.argv.slice(2)
const dir=fs.mkdtempSync(path.resolve('build/latency-'))
fs.cpSync(source,dir,{recursive:true,filter:f=>path.basename(f)!=='Preview-Data'})
async function main(){
 const launched=Date.now()
 const app=await _electron.launch({executablePath:path.join(dir,'Patter-Studio.exe'),timeout:80000})
 try{
  const p=await app.firstWindow({timeout:75000}),errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const gpu=await app.evaluate(async({BrowserWindow,app})=>{
   const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1440,900);w.show()
   const renderer=(await app.getGPUInfo('complete')).auxAttributes.glRenderer;return {gpu:app.getGPUFeatureStatus().gpu_compositing,renderer,version:app.getVersion()}
  })
  console.log(gpu);assert.equal(gpu.gpu,'enabled')
  await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:70000})
  const homeReady=Date.now()-launched
  await p.waitForFunction(()=>{const state=document.querySelector('[data-catalog-scan]')?.dataset.catalogScan;return !state||state==='ready'},null,{timeout:80000})
  const catalogReady=Date.now()-launched
  console.log('startup ms',{homeReady,catalogReady})
  await p.evaluate(()=>document.fonts.ready)
  await p.waitForTimeout(850)
  const samples=await p.evaluate(async()=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(r)),wait=ms=>new Promise(r=>setTimeout(r,ms))
   const q=id=>document.querySelector('[data-testid="'+id+'"]')
   let log=[],long=[]
   const obs=new PerformanceObserver(r=>long.push(...r.getEntries().map(e=>[e.startTime,e.duration])))
   obs.observe({entryTypes:['longtask']})
   const check=async (trigger,target,name,n)=>{
    await frame();const start=performance.now()
    trigger()
    do{await frame();if(performance.now()-start>4500)throw Error(name+' target missing')}while(!target())
    await frame()
    const elapsed=performance.now()-start
    log.push({name,n,elapsed:+elapsed.toFixed(2)})
    await wait(195)
   }
   for(let i=0;i<31;i++){
    await check(()=>q('studio-command').click(),()=>q('command-search'),'palette',i)
    document.querySelector('.wk-find button').click();await wait(70)
    await check(()=>q('studio-classic').click(),()=>document.querySelector('.br-composer [data-testid=pt-channel-selector]'),'cockpit',i)
    await check(()=>q('br-fleet').click(),()=>document.querySelector('.bf-page'),'fleet',i)
    await check(()=>q('br-settings').click(),()=>q('pref-motion'),'settings',i)
    await check(()=>q('br-agents').click(),()=>document.querySelector('.bc-row'),'agents',i)
    await check(()=>q('studio-return').click(),()=>q('studio-command'),'home',i)
   }
   obs.disconnect();return {log,long}
  })
  assert.deepEqual(errors,[])
  const stats=Array.from(new Set(samples.log.map(r=>r.name)),name=>{
    const rows=samples.log.filter(r=>r.name===name),vals=rows.slice(1).map(r=>r.elapsed).sort((a,b)=>a-b)
    return {name,initial:rows[0].elapsed,warmMedian:vals[14],warmP95:vals[28],warmMax:vals[29]}
  })
  fs.writeFileSync(path.join(out,tag+'.json'),JSON.stringify({gpu,homeReady,catalogReady,errors,stats,...samples},null,2))
  console.table(stats);console.log('long tasks',samples.long.length)
 }finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
}
main().catch(e=>{console.error(e);process.exitCode=1})