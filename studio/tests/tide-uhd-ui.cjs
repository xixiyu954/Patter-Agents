'use strict'
// node tests/tide-uhd-ui.cjs <Patter-Preview> <fresh evidence dir> [ffmpeg.exe]
// Keep the test window in front. All captures are of this window's content only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto'),{spawnSync}=require('node:child_process')
const {_electron}=require('playwright'),asar=require('@electron/asar')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function timed(promise,ms,what){
 let timer
 try{
  return await Promise.race([promise,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Timed out during '+what)),ms)
  })])
 }finally{clearTimeout(timer)}
}
const foregroundError=what=>Object.assign(Error('Foreground unavailable during '+what),{code:'INTERRUPTED'})

// Runs entirely in the renderer. rVFC observes compositor submissions. A JS callback can
// miss a submission, so use presentedFrames and the independent playback counters too.
function foregroundSample(){
 return new Promise(resolve=>{
  const video=document.querySelector('.pt-ocean video'),canvas=document.querySelector('.pt-condensation canvas')
  const root=document.documentElement,rows=[],drops=[],tasks=[]
  let callback,timeout,finished=false
  const observer=new MutationObserver(entries=>{
   if(root.dataset.studioWindow!=='visible'||entries.some(e=>e.oldValue==='idle'))interrupt()
  })
  const long=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>[e.startTime,e.duration])))
  function finish(reason){
   if(finished)return
   finished=true
   clearTimeout(timeout)
   video.cancelVideoFrameCallback(callback)
   observer.disconnect()
   long.disconnect()
   window.removeEventListener('blur',interrupt)
   document.removeEventListener('visibilitychange',interrupt)
   resolve({reason,rows,drops,tasks})
  }
  function interrupt(){finish('interrupted')}
  function frame(now,meta){
   if(document.hidden||!document.hasFocus()||root.dataset.studioWindow!=='visible')return interrupt()
   if(!video.isConnected||!canvas.isConnected||video.error||video.paused||canvas.dataset.state!=='live')return finish('inactive')
   const q=video.getVideoPlaybackQuality()
   rows.push({ms:now,display:meta.expectedDisplayTime,time:meta.mediaTime,presented:meta.presentedFrames,
    total:q.totalVideoFrames,dropped:q.droppedVideoFrames})
   if(canvas.rainStats&&canvas.rainStats.frame!==drops.at(-1)?.frame){
    drops.push({ms:now,time:meta.mediaTime,...canvas.rainStats})
   }
   // 14 s covers a natural 12 s seam plus a 5 s interval that excludes the seam.
   if(now-rows[0].ms>=14000)return finish('complete')
   callback=video.requestVideoFrameCallback(frame)
  }
  observer.observe(root,{attributes:true,attributeFilter:['data-studio-window'],attributeOldValue:true})
  window.addEventListener('blur',interrupt)
  document.addEventListener('visibilitychange',interrupt)
  long.observe({entryTypes:['longtask']})
  timeout=setTimeout(()=>finish('stalled'),20000)
  callback=video.requestVideoFrameCallback(frame)
 })
}

function summarize({rows,drops,tasks}){
 const seams=[]
 for(let i=1;i<rows.length;i++){
  const prev=rows[i-1],cur=rows[i]
  if(prev.time>11&&cur.time<1){
   seams.push({i,from:prev.time,to:cur.time,gapMs:cur.display-prev.display})
  }
 }
 // Select by media boundaries only, never pick the fastest interval.
 const start=rows.findIndex(r=>r.time>=.6&&r.time<6.1)
 assert.ok(start>=0,'No suitable foreground start')
 const end=rows.findIndex((r,i)=>i>start&&r.ms-rows[start].ms>=5000)
 assert.ok(end>start&&rows[end].time>rows[start].time,'No continuous foreground sample')
 const a=rows[start],b=rows[end],seconds=(b.ms-a.ms)/1000
 const total=b.total-a.total,dropped=b.dropped-a.dropped,presented=b.presented-a.presented
 assert.ok(total>0&&dropped>=0&&dropped<=total&&presented>0,'Invalid playback counter deltas')
 const spans=rows.slice(start+1,end+1).map((r,i)=>r.display-rows[start+i].display).sort((x,y)=>x-y)
 const changes=Object.fromEntries(['breakers','impacts','joins','slips','shed','frame']
  .map(k=>[k,(drops.at(-1)?.[k]??0)-(drops[0]?.[k]??0)]))
 const peakTrails=Math.max(0,...drops.map(r=>r.trails||0))
 return {seams,start:a,end:b,seconds,total,dropped,presented,callbacks:end-start,
  totalFps:total/seconds,nonDroppedFps:(total-dropped)/seconds,submittedFps:presented/seconds,
  mediaRate:(b.time-a.time)/seconds,dropRatio:dropped/total,
  callbackDisplayGapMs:{p50:spans[Math.floor(spans.length*.5)],p95:spans[Math.floor(spans.length*.95)],max:spans.at(-1)},
  longTasksMs:tasks.filter(([t])=>t>=a.ms&&t<=b.ms).map(([,d])=>d),
  changes,peakTrails,film:drops.length>0&&drops.every(r=>r.film&&r.count>0)}
}
function readState(){
 const v=document.querySelector('.pt-ocean video'),c=document.querySelector('.pt-condensation canvas')
 const root=document.documentElement.dataset
 return {ms:performance.now(),focused:document.hasFocus()&&!document.hidden,native:root.studioWindow,
  play:root.seaMotion,optics:root.optics,glass:root.glass,state:c?.dataset.state,drops:c?.rainStats,
  width:v?.videoWidth,height:v?.videoHeight,duration:v?.duration,time:v?.currentTime,loop:v?.loop,
  paused:v?.paused,rate:v?.playbackRate,muted:v?.muted,error:v?.error?.code}
}
function encode(ffmpeg,out,frames){
 // Preserve capture timing. No invented frames and no claim of a 60 fps recording.
 const lines=frames.flatMap(({file,t},i)=>['file '+file,...(i+1<frames.length?['duration '+((frames[i+1].t-t)/1000).toFixed(6)]:[])])
 fs.writeFileSync(path.join(out,'capture.txt'),lines.join('\n')+'\n')
 const result=spawnSync(ffmpeg,['-loglevel','error','-n','-f','concat','-safe','1','-i','capture.txt',
  '-an','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-fps_mode','vfr','-pix_fmt','yuv420p','-c:v','libx264',
  '-crf','16','-preset','veryfast','-movflags','+faststart','interaction.mp4'],{cwd:out,windowsHide:true,timeout:75000})
 if(result.error)throw result.error
 assert.equal(result.status,0,result.stderr?.toString().slice(-500))
}

async function verify(app,dir,out,info,report,record){
 const p=await app.firstWindow({timeout:85000})
 p.setDefaultTimeout(14000)
 p.on('pageerror',e=>info.errors.push(e.name))
 const win=await app.browserWindow(p)
 const owned=await app.evaluate(({app,ipcMain})=>{
  globalThis.tideProbes=[]
  for(const channel of ['chat:send','ecosystem:fleetLaunch']){
   ipcMain._invokeHandlers.set('patter:'+channel,()=>{
    globalThis.tideProbes.push(channel)
    throw Error('Unexpected agent dispatch')
   })
  }
  return app.getPath('userData')
 })
 assert.equal(path.resolve(owned),path.join(dir,'Preview-Data'))
 await win.evaluate(w=>{w.unmaximize();w.setContentSize(1440,900);w.show();w.focus()})
 await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
 await p.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:90000})
 await p.evaluate(()=>document.fonts.ready)
 info.gpu=await app.evaluate(async({app,screen},w)=>{
  const gpu=await app.getGPUInfo('complete'),display=screen.getDisplayMatching(w.getBounds())
  const f=app.getGPUFeatureStatus()
  return {renderer:gpu.auxAttributes?.glRenderer,compositing:f.gpu_compositing,decode:f.video_decode,
   displayHz:display.displayFrequency,scale:display.scaleFactor,displaySize:display.size,window:w.getContentSize()}
 },win)
 const state=()=>timed(p.evaluate(readState),5000,'reading scene')
 const focused=()=>win.evaluate(w=>w.isFocused()&&w.isVisible()&&!w.isMinimized())
 async function waitFor(label,test,ms=8000,background=false){
  const until=Date.now()+ms
  do{
   const s=await state()
   if(test(s))return s
   info.last=s
   if(s.error)throw Error('Media error '+s.error)
   await sleep(180)
  }while(Date.now()<until)
  if(!background&&!await focused())throw foregroundError(label)
  throw Error('Timed out waiting for '+label)
 }
 async function live(){
  return waitFor('live video and water',s=>s.focused&&s.native==='visible'&&s.play==='playing'&&
   !s.paused&&s.state==='live'&&s.drops?.film,15000)
 }
 async function restore(){
  await win.evaluate(w=>{if(w.isMinimized())w.restore();w.show();w.focus()})
  await p.bringToFront()
  await live()
 }
 await restore()
 await sleep(1600)
 info.initial=await live()
 const v=info.initial
 assert.equal(v.width,3840)
 assert.equal(v.height,2160)
 assert.ok(Math.abs(v.duration-12)<.03&&v.loop&&v.muted&&v.rate===1,'Unexpected loop settings')
 report()
 // No capture or polling across the process boundary during the 14 s observation.
 for(let n=0;n<3;n++){
  if(n){await restore();await sleep(1100)}
  const sample=await timed(p.evaluate(foregroundSample),24000,'uninterrupted observation')
  if(sample.reason==='interrupted'||!await focused()){
   info.discarded.push({reason:'interrupted',callbacks:sample.rows.length})
   report()
   continue
  }
  fs.writeFileSync(path.join(out,'foreground.json'),JSON.stringify(sample))
  assert.equal(sample.reason,'complete')
  info.playback=summarize(sample)
  console.log('Foreground playback',info.playback)
  break
 }
 report()
 if(!info.playback)throw foregroundError('playback sample')
 const frames=info.frames
 const grab=async file=>{
  const shot=await timed(win.evaluate(async(w,png)=>{
   const t=performance.now()
   const im=await w.webContents.capturePage()
   return {t,focused:w.isFocused(),data:(png?im.toPNG():im.toJPEG(94)).toString('base64')}
  },file.endsWith('.png')),5000,'content capture')
  if(!shot.focused)throw foregroundError('capture')
  const bytes=Buffer.from(shot.data,'base64')
  assert.ok(bytes.length>8000,'Empty content capture')
  fs.writeFileSync(path.join(out,file),bytes)
  return shot.t
 }
 await grab('studio.png')
 // A separate, timestamped sequence allows visual inspection of wave -> glass -> navigation.
 fs.mkdirSync(path.join(out,'frames'))
 async function film(duration,view){
  const until=performance.now()+duration
  do{
   const at=performance.now(),file='frames/'+String(frames.length).padStart(5,'0')+'.jpg'
   const t=await grab(file),s=await state()
   if(!s.focused||s.native!=='visible')throw foregroundError('sequence')
   frames.push({t,file,view,mediaTime:s.time,state:s.state,breakers:s.drops?.breakers,slips:s.drops?.slips,trails:s.drops?.trails})
   await sleep(Math.max(0,85-(performance.now()-at)))
  }while(performance.now()<until)
 }
 await film(12750,'studio')
 report()
 await p.getByTestId('studio-classic').click()
 await p.getByTestId('br-folder').waitFor()
 info.cockpit=await live()
 await film(1400,'cockpit')
 await grab('cockpit.png')
 await p.getByTestId('studio-return').click()
 await p.locator('#goal').waitFor()
 await live()
 report()
 await win.evaluate(w=>w.minimize())
 info.minimized=await waitFor('minimized pause',s=>s.native==='idle'&&s.paused&&s.state==='still',8000,true)
 assert.ok(await win.evaluate(w=>w.isMinimized()))
 await sleep(650)
 info.minimizedLater=await state()
 await restore()
 info.resumed=await live()
 await sleep(550)
 info.resumedLater=await live()
 await p.emulateMedia({reducedMotion:'reduce'})
 info.reduced=await waitFor('reduced motion',s=>s.paused&&s.state==='still'&&s.play==='paused'&&s.native==='visible')
 await sleep(650)
 info.reducedLater=await state()
 if(!info.reducedLater.focused||info.reducedLater.native!=='visible'||!await focused())throw foregroundError('reduced motion')
 await p.emulateMedia({reducedMotion:'no-preference'})
 info.motionRestored=await live()
 info.dispatch=await app.evaluate(()=>globalThis.tideProbes)
 if(record)encode(record,out,frames)
 const m=info.playback
 info.checks={
  seam:m.seams.length>0,
  // Playback tolerance is explicit. Raw counters above remain the source for reporting.
  playback60:Math.abs(m.totalFps-60)<=1&&m.nonDroppedFps>=59&&m.submittedFps>=59&&m.dropRatio<=.01,
  impacts:m.film&&m.changes.breakers>0&&m.changes.impacts>0,
  droplets:m.changes.joins>0&&m.changes.slips>0&&m.peakTrails>0,
  sequence:frames.length>=20&&frames.some(f=>f.view==='cockpit')&&frames.some(f=>f.view==='studio'),
  minimized:info.minimizedLater.native==='idle'&&info.minimizedLater.paused&&info.minimizedLater.time===info.minimized.time&&info.minimizedLater.state==='still',
  resumed:Math.abs(info.resumedLater.time-info.resumed.time)>.15,
  reduced:info.reducedLater.paused&&info.reducedLater.time===info.reduced.time&&info.reducedLater.state==='still',
  dispatch:!info.dispatch.length,errors:!info.errors.length
 }
 assert.deepEqual(Object.keys(info.checks).filter(k=>!info.checks[k]),[],'See observation.json for failed checks')
}

async function main([folder,output,ffmpeg]){
 assert.ok(folder&&output,'Usage: node tests/tide-uhd-ui.cjs <portable folder> <fresh output dir> [ffmpeg.exe]')
 const source=fs.realpathSync(folder),out=path.resolve(output)
 const pack=path.join(source,'resources','app.asar')
 assert.equal(JSON.parse(asar.extractFile(pack,'package.json')).patterPreview,true)
 const record=ffmpeg&&ffmpeg!=='-'?fs.realpathSync(ffmpeg):null
 const relative=path.relative(source,out)
 assert.ok(relative&&(relative.startsWith('..'+path.sep)||path.isAbsolute(relative)),'Keep evidence outside portable')
 fs.mkdirSync(out,{recursive:true})
 assert.equal(fs.readdirSync(out).length,0,'Choose an empty evidence folder')
 const build=fs.realpathSync(path.join(__dirname,'..','build'))
 const dir=fs.mkdtempSync(path.join(build,'tide-ui-'))
 const info={passed:false,errors:[],frames:[],discarded:[]}
 const report=()=>fs.writeFileSync(path.join(out,'observation.json'),JSON.stringify(info,null,2))
 let app,proc
 try{
  fs.cpSync(source,dir,{recursive:true,filter:f=>!['preview-data','patter-data.json'].includes(path.basename(f).toLowerCase())})
  info.asar=createHash('sha256').update(fs.readFileSync(path.join(dir,'resources','app.asar'))).digest('hex')
  app=await _electron.launch({executablePath:path.join(dir,'Patter-Studio.exe'),timeout:95000})
  proc=app.process()
  await timed(verify(app,dir,out,info,report,record),330000,'portable verification')
  info.passed=true
 }catch(error){
  info.failure=error.message
  info.inconclusive=error.code==='INTERRUPTED'
  throw error
 }finally{
  if(app){
   await timed(app.evaluate(({app})=>app.exit(0)),4000,'exit').catch(()=>{})
   await timed(app.close(),6000,'close').catch(()=>{})
   if(proc&&proc.exitCode===null&&proc.signalCode===null)proc.kill()
  }
  // Remove only our own freshly created runtime copy, never the package or evidence.
  if(fs.existsSync(dir)&&fs.realpathSync(dir)===dir&&path.dirname(dir)===build&&/^tide-ui-[\w-]+$/.test(path.basename(dir))){
   try{fs.rmSync(dir,{recursive:true,maxRetries:3,retryDelay:350})}
   catch{info.cleanupPending=dir}
  }
  report()
  console.log(path.join(out,'observation.json'),info.passed?'PASS':info.inconclusive?'INTERRUPTED':'FAIL')
 }
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=e.code==='INTERRUPTED'?2:1})
