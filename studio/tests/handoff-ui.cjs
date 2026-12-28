'use strict'
const {_electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http')
const out=path.resolve(process.argv[2]||'build')
const portable=process.argv[3]==='portable',scale=process.argv[4]||'1'
const baseline=!!process.env.PATTER_BASELINE
const dir=fs.mkdtempSync(path.resolve('build/ui-932-'))
fs.cpSync(process.env.PATTER_BASELINE||(portable?'build/portable/Patter-Preview':'build/Patter-Preview'),dir,{recursive:true,filter:f=>path.basename(f)!=='Preview-Data'})
const calls=[],errors=[]
const server=http.createServer(async(req,res)=>{
 let body='';for await(const b of req)body+=b
 if(req.method!=='POST'){res.writeHead(404);return res.end()}
 const n=calls.length
 calls.push({url:req.url,body:JSON.parse(body)})
 const text=n?'已接手清单。请先检查第 21 段音乐的授权范围，再交付更新后的表格。':'已核对 18 段素材，尚有 6 段待复核。原文件均未改动。'
 res.writeHead(200,{'Content-Type':'text/event-stream'})
 const emit=obj=>res.write('data: '+JSON.stringify(obj)+'\n\n')
 if(req.url.includes('responses')){
  emit({type:'response.output_text.delta',delta:text})
  if(n!==2)emit({type:'response.completed',response:{status:'completed',output:[]}})
 }else{
  emit({choices:[{index:0,delta:{content:text}}]})
  if(n!==2)emit({choices:[{index:0,delta:{},finish_reason:'stop'}]})
 }
 if(n===2)return setTimeout(()=>res.destroy(),350)
 res.end('data: [DONE]\n\n')
})
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const startup=Date.now()
 const launch=()=>_electron.launch({executablePath:path.join(dir,portable?'Patter-Studio.exe':'Patter-Preview.exe'),args:scale==='1'?[]:['--force-device-scale-factor='+scale],timeout:85000})
 let app=await launch()
 let page
 try{
  page=await app.firstWindow({timeout:44000});page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  const resize=async(w,h)=>app.evaluate(({BrowserWindow},d)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...d);win.show()},[w,h])
  const test=id=>page.getByTestId(id),go=async id=>test(id).click()
  const snap=async id=>{await page.mouse.move(6,8);await page.waitForTimeout(245);await page.screenshot({path:path.join(out,id+'-'+scale+'.png')})}
  await resize(1440,900)
  const ready=()=>page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await ready()
  console.log('launch to home ready (ms)',Date.now()-startup)
  const folder=path.join(dir,'fixture');fs.mkdirSync(folder)
  const result=await page.evaluate(async({port,folder,baseline})=>{
   const p=window.patter
   const site=await p.sites.add({name:'本机验收站',baseUrl:'http://127.0.0.1:'+port,panelKind:'generic-openai'})
   const key=await p.keys.add({siteId:site.id,label:'隔离验证',groupId:null,apiKey:'fixture-932-demo'})
   const r=baseline?{ok:true}:await p.studioDesk({domain:'decisions',layer:'project',repo:folder,action:'save',text:'只标记授权状态，不移动原文件。',source:'项目交付约定'})
   const route={siteId:site.id,keyId:key.id,model:'gpt-6.3-astra',workerKind:'api'}
   const c=await p.chat.createConversation({...route,title:'春季影像 · 授权复核',workspacePath:folder})
   const t=await p.chat.sendMessage({...route,permissionMode:'ask',mode:'direct',conversationId:c.id,content:'整理春季影像的 24 段素材，输出 CSV 清单。'})
   return {key:!!key?.id,rule:r?.ok,conv:c.id,answer:t?.assistantMessage?.content?.slice(0,95),issue:t?.routeError}
  },{port:server.address().port,folder,baseline})
  console.log('source',result,'calls',calls.length)
  assert.equal(result.rule,true);assert.equal(calls.length,1);assert(!result.issue)
  await page.reload();await ready()
  if(scale==='1'){
   const pair=name=>snap((baseline?'before-':'after-')+name)
   await page.evaluate(()=>document.fonts.ready);await pair('home')
   await go('studio-classic');await test('br-effort-high').waitFor()
   await page.locator('.br-thread').filter({hasText:'已核对 18 段素材'}).waitFor()
   await pair('cockpit')
   await go('br-agents');await page.locator('.bc-row').first().waitFor({timeout:75000});await pair('agents')
   await go('br-board');await test('board-new').waitFor();await pair('board')
   await go('studio-return');await go('studio-cabin');await page.locator('.tx-shell').waitFor();await pair('cabin')
   if(baseline){assert.equal(calls.length,1);assert.deepEqual(errors,[]);console.log('PASS baseline');return}
   await page.reload();await ready()
  }
  await snap('home')
  if(await test('check-handoff').isVisible())await go('check-handoff')
  else {await page.keyboard.press('Control+k');await test('command-search').fill('交接会话');await test('command-search').press('Enter')}
  await test('hf-goal').waitFor()
  await page.keyboard.press('Escape');await test('hf-open').waitFor()
  const draft=page.getByRole('textbox',{name:'任务消息'});await draft.fill('保留这条未发草稿')
  await snap('cockpit')
  for(let i=0;i<20;i++){
   await go('hf-open');await page.mouse.move(3,3);await page.mouse.move(410,390)
   await page.keyboard.press('Escape');await test('hf-sheet').waitFor({state:'hidden'})
  }
  await draft.focus();await page.keyboard.insertText('。');assert.match(await draft.inputValue(),/。$/)
  const rec=scale==='1'&&process.env.PATTER_RECORD?await require('./record932.cjs')(page,out,process.env.PATTER_RECORD):null
  const rest=async()=>{if(rec)await page.waitForTimeout(970)}
  await rest();await go('hf-open');await rest();await test('hf-goal').fill('请接手剩余 6 段素材，先检查第 21 段音乐的授权范围，输出 CSV 清单。')
  await test('hf-target').filter({hasText:'本机验收站'}).first().click()
  const rule=page.locator('label.hf-check').filter({hasText:'只标记授权状态'})
  await rest();await rule.click();await rest()
  await page.locator('label.hf-check').filter({hasText:'已核对 18'}).click()
  await snap('handoff')
  await rest()
  if(!rec){await resize(1024,660);await snap('narrow')
  assert(await test('hf-next').evaluate(b=>b.getBoundingClientRect().bottom<innerHeight))
  await resize(1440,900)}
  await go('hf-next')
  const visible=await test('hf-body').innerText()
  assert(!visible.includes('未发草稿')&&!visible.includes('24 段素材'))
  assert(visible.includes('只标记授权状态')&&visible.includes('已核对 18'))
  await snap('preview');await rest();assert.equal(calls.length,1)
  await go('hf-next');await page.getByText('已接手清单。',{exact:false}).first().waitFor()
  await test('hf-link').waitFor()
  const actual=JSON.stringify(calls[1].body)
  console.log('request',calls[1].url,Object.keys(calls[1].body))
  assert.equal(calls.length,2);assert(actual.includes(JSON.stringify(visible).slice(1,-1))&&!actual.includes('24 段素材')&&!actual.includes('未发草稿'))
  assert.equal(await draft.inputValue(),'');assert.equal(await page.locator('.br-thread').count(),1);assert(!(await page.locator('.br-thread').innerText()).includes('24 段素材'));await snap('child');await rest()
  await go('hf-link');await page.waitForFunction(()=>document.querySelector('.br-composer textarea')?.value.includes('保留'))
  await rest();await go('hf-link');await page.waitForFunction(()=>document.querySelector('.br-composer textarea')?.value==='')
  await draft.fill('继续核对，保留中间输出');await rest();await go('pt-composer-send')
  await page.locator('.hf-bar [role=status]').waitFor()
  assert.equal(await page.locator('.br-thread').count(),1);await snap('interrupted')
  assert.equal(calls.length,3)
  const status=await page.locator('.hf-bar [role=status]').innerText()
  assert.match(status,/部分内容/);if(rec)await rec()
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})
  app=await launch();page=await app.firstWindow({timeout:50000});page.setDefaultTimeout(11000)
  page.on('pageerror',e=>errors.push(e.message))
  await ready();await go('studio-classic')
  await page.locator('.hf-bar [role=status]').waitFor()
  await go('hf-link');await go('hf-recover');assert.equal(await page.locator('.br-composer textarea').inputValue(),'保留这条未发草稿。')
  if(scale==='1'){
   await resize(1440,900)
   await go('studio-return');await go('studio-desk');await go('tab-decisions');await test('rule-item').first().waitFor()
   await snap('decisions');await page.keyboard.press('Escape')
   await go('studio-tools');await go('live-round-12')
   const get=id=>test('video-'+id)
   await get('mode').click()
    const videos=process.env.PATTER_COMPARE?.split(';')
    if(videos?.length===2)await page.locator('[data-testid=live-panel-12] input[type=file]').setInputFiles(videos)
    else await page.evaluate(async()=>{
  const make=async(color,name)=>{
   const canvas=document.createElement('canvas');canvas.width=352;canvas.height=198
   const ctx=canvas.getContext('2d'),stream=canvas.captureStream(16),rec=new MediaRecorder(stream,{mimeType:'video/webm'})
   const data=[];rec.ondataavailable=e=>data.push(e.data)
   const done=new Promise(r=>rec.onstop=r)
   rec.start()
   ctx.fillStyle=color
   for(let i=0;i<24;i++){ctx.fillRect(0,0,352,198);await new Promise(r=>setTimeout(r,75))}
   rec.stop();await done
   stream.getTracks().forEach(t=>t.stop())
   return new File(data,name,{type:'video/webm'})
  }
  const pair=await Promise.all([make('#336666','first.webm'),make('#226688','second.webm')])
  const dt=new DataTransfer()
  pair.forEach(f=>dt.items.add(f))
  const input=document.querySelector('[data-testid=live-panel-12] input[type=file]')
  input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
 })
 const play=get('play')
 await play.waitFor()
 const states=()=>page.evaluate(()=>[...document.querySelectorAll('video')].map(v=>[v.duration,v.currentTime,v.paused,v.readyState,v.error?.message]))
  assert.doesNotMatch(await page.locator('body').innerText(),/first\.webm|second\.webm/)
  if(process.argv.includes('--preview'))console.log('preview:'+(await page.screenshot()).toString('base64'))
  await play.click()
  await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>!v.paused&&v.currentTime>.2))
  await play.click()
  const [a,b]=await states()
  assert.ok(a[2]&&b[2]&&Math.abs(a[1]-b[1])<.25)
  const atPause=Number(await page.getByRole('slider',{name:'同步进度'}).inputValue())
  console.log('video pause (s)',JSON.stringify({primary:a[1],secondary:b[1],slider:atPause}))
  assert.ok(a[1]>.2&&Math.abs(atPause-a[1])<.02,`Paused video at ${a[1]}s, slider at ${atPause}s`)
   await snap('videos');await go('tool-close')
   await go('studio-board')
   for(const label of ['核验素材授权','导出可交付的 CSV 清单']){
    await go('board-new');await test('board-title').fill(label)
    await test('board-description').fill('请保留原文件并提供验收记录。')
    await go('board-create');await page.getByText(label,{exact:true}).first().waitFor()
   }
   await test('squad-pick').first().check();await test('squad-pick').last().check()
   await test('board-detail').first().press('g')
   await test('squad-goal').fill('整理并交付影像清单')
   await test('squad-item').last().click();await test('squad-dependency').check()
   assert.equal(await test('squad-review').innerText(),'交给舰队复核 · 1')
   await snap('squad')
  }
  assert.equal(calls.length,3)
  assert.deepEqual(errors,[])
  console.log('PASS',JSON.stringify({scale,calls:calls.length,clicks:20,errors,status}))
 }catch(e){
  console.log('failure diagnostics',errors,await page?.evaluate(()=>document.body.innerText.slice(-480)).catch(()=>{}))
  await page?.screenshot({path:path.join(out,'failure-'+scale+'.png')}).catch(()=>{})
  throw e
 }finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
