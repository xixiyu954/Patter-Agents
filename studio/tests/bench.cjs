const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const { _electron }=require('playwright')
const label=process.argv[2]
if(!/^[a-z0-9_-]+$/.test(label)) throw Error('label')
const source=path.resolve(process.argv[3]||'build/portable/Patter-Preview')
const dir=fs.mkdtempSync(path.resolve('build','isolated-ui-'))
fs.cpSync(source,dir,{recursive:true,filter:f=>path.basename(f)!=='Preview-Data'})
const exe=fs.readdirSync(dir).find(n=>/^Patter.*\.exe$/.test(n))
async function measure(){
 const start=Date.now()
 const app=await _electron.launch({executablePath:path.join(dir,exe),args:['--disable-gpu'],timeout:35000})
 try{
  const page=await app.firstWindow({timeout:30000})
  page.setDefaultTimeout(24000)
  const profile=await app.evaluate(({app})=>app.getPath('userData'))
  assert.equal(profile,path.join(dir,'Preview-Data'))
  const field=page.locator('.p6-composer-textarea').first()
  await field.waitFor({state:'visible'})
  const first=Date.now()-start
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(1440,900)})
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(4000)
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const read=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
  const a=await read()
  await page.waitForTimeout(3600)
  const b=await read()
  const idle={};for(const key of ['TaskDuration','ScriptDuration','RecalcStyleDuration','LayoutDuration','LayoutCount','RecalcStyleCount'])idle[key]=+((key.endsWith('Count')?1:1000)*(b[key]-a[key])/(b.Timestamp-a.Timestamp)).toFixed(2)
  const ui=await page.evaluate(()=>{
   const area=document.querySelector('.p6-composer-textarea').getBoundingClientRect()
   return {isVisible:document.visibilityState,nodes:document.querySelectorAll('*').length,canvases:document.querySelectorAll('canvas').length,loops:document.getAnimations().filter(a=>a.effect?.getTiming().iterations===Infinity&&a.playState==='running').length,composeSize:[area.width,area.height].map(Math.round),buttons:[...document.querySelectorAll('button')].filter(e=>e.checkVisibility()&&e.offsetHeight>0&&e.getBoundingClientRect().bottom<=innerHeight).length}
  })
  await field.click()
  const input=await field.evaluate(async field=>{
   const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
   const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
   await next()
   let samples=[]
   for(const letter of '请帮我规划首页工作流，设计一个优雅且好用的桌面编辑工具'){
    const t=performance.now()
    setter.call(field,field.value+letter)
    field.dispatchEvent(new InputEvent('input',{bubbles:true,data:letter,inputType:'insertText'}))
    await next();await next()
    samples.push(+(performance.now()-t).toFixed(1))
   }
   samples=samples.slice(2).sort((a,b)=>a-b)
   return {n:samples.length,median:samples[Math.floor(samples.length*0.5)],p95:samples[Math.floor(samples.length*0.95)]}
  })
  const report={label,first,ui,idle,input}
  fs.writeFileSync('build/bench-'+label+'.json',JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
 }finally{await app.evaluate(({app})=>app.quit()).catch(()=>{}); await app.close().catch(()=>{})}
}
measure().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 const root=fs.realpathSync('build')
 if(path.dirname(fs.realpathSync(dir))===root&&/^isolated-ui-[A-Za-z0-9]{6}$/.test(path.basename(dir))&&!fs.lstatSync(dir).isSymbolicLink())fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:400})
})
