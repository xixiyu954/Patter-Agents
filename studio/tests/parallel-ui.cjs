'use strict'
// Isolated Electron build and two independently held loopback providers.
// Do not contact live agents, use user credentials, or touch the actual clipboard.
const {_electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const assert=require('node:assert/strict'),{createHash,randomBytes}=require('node:crypto')
const [evidence='build/parallel-evidence',type='portable',scale='1']=process.argv.slice(2)
assert.ok(['portable','preview'].includes(type))
assert.ok(['1','1.25','1.5'].includes(scale))
const portable=type==='portable',out=path.resolve(evidence)
fs.mkdirSync(out,{recursive:true})
const {dir}=require('./preview-path.cjs').scratch('parallel')
const dest=n=>path.join(out,'parallel-'+n+'-'+scale)
const working=path.join(dir,'fixture'),other=path.join(dir,'outside')
const names=['春季影像 · 交付清单','春季影像 · 授权核验']
const sites=['交付专线','核验专线'],keys=sites.map(()=>randomBytes(22).toString('hex'))
const prompts=['请整理 24 段短片的交付顺序。','核实第 21 段音乐的授权期限。']
const answers=['已按场景排好 24 段短片，等待最终确认。','授权资料已收到，待核对授权书。']
const draft='请按场次导出交付文件名，保留原扩展名。'
const sideDraft='我只想核对第 21 段音乐的授权范围。'
const first='请先确认授权材料里有什么。',firstReply='有一份许可书和两份补充说明。'
const deltas=['正在整理交付文件名。','正在核查许可书的使用范围。']
const ending='已完成核对，交付文件名与原扩展名均已保留。'
const errors=[],trials=[],layout=[],held=[null,null]
let releaseFirst
const log={type,scale,errors,trials,layout}
const server=http.createServer(async(req,res)=>{
 let raw=''
 for await(const chunk of req)raw+=chunk
 if(req.method!=='POST'||!/^\/[01]\/v1\/(responses|chat\/completions)$/.test(req.url)){res.writeHead(404);return res.end()}
 const index=Number(req.url[1]),responses=req.url.endsWith('responses')
 const valid=req.headers.authorization==='Bearer '+keys[index]
 if(!valid){res.writeHead(401);return res.end()}
 const payload=JSON.stringify(JSON.parse(raw))
 const round=trials.filter(t=>t.index===index).length
 const own=index===0?[prompts[0],draft]:[prompts[1],first,sideDraft]
 const forbidden=index===0?[prompts[1],answers[1],first,firstReply,sideDraft,deltas[1]]:[prompts[0],answers[0],draft,deltas[0],ending]
 const ownHistory=!round||[prompts[index],answers[index],...(round===2?[first,firstReply]:[])].every(v=>payload.includes(v))
 const event={index,round,valid,ownHistory,expected:!!own[round]&&payload.includes(own[round]),mixed:forbidden.some(v=>payload.includes(v)),closed:false}
 trials.push(event)
 if(event.mixed||!event.expected){res.writeHead(400);return res.end()}
 res.writeHead(200,{'Content-Type':'text/event-stream','cache-control':'no-cache'})
 const emit=v=>res.write('data: '+JSON.stringify(v)+'\n\n')
 const send=s=>emit(responses?{type:'response.output_text.delta',delta:s}:{choices:[{index:0,delta:{content:s}}]})
 const finish=()=>{
  emit(responses?{type:'response.completed',response:{status:'completed',output:[]}}:{choices:[{index:0,delta:{},finish_reason:'stop'}]})
  res.end('data: [DONE]\n\n')
 }
 res.on('close',()=>{event.closed=true;event.finished=res.writableFinished})
 if(!round){send(answers[index]);return finish()}
 if(index===1&&round===1){send(firstReply);releaseFirst=finish;return}
 send(deltas[index])
 held[index]={event,send,finish}
})
async function main(){
 const {locate,cleanCopy}=require('./preview-path.cjs')
 const build=locate(process.env.PATTER_TEST_ROOT||(portable?'build/portable/Patter-Preview':'build/Patter-Preview'))
 assert.equal(build.portable,portable)
 cleanCopy(build,dir)
 if(portable)log.sha256=createHash('sha256').update(fs.readFileSync(path.join(dir,'resources/app.asar'))).digest('hex')
 fs.mkdirSync(working);fs.mkdirSync(other)
 await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)})
 const origin='http://127.0.0.1:'+server.address().port
 const launch=async()=>{
  const app=await _electron.launch({executablePath:path.join(dir,portable?'Patter-Studio.exe':'Patter-Preview.exe'),args:scale==='1'?[]:['--force-device-scale-factor='+scale],timeout:95000})
  return app
 }
 let app=await launch(),page
 const ready=()=>page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
 const attach=async()=>{
  const info=await app.evaluate(({app})=>({version:app.getVersion(),profile:app.getPath('userData')}))
  assert.equal(info.profile,path.join(dir,'Preview-Data'));log.version=info.version
  page=await app.firstWindow({timeout:75000})
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(15000)
  await ready()
 }
 const quit=async()=>{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
 try{
  await attach()
  const test=id=>page.getByTestId(id),go=id=>test(id).click()
  const pane=test('parallel-pane'),draftA=page.getByRole('textbox',{name:'任务消息',exact:true}),draftB=test('parallel-draft')
  const resize=async(w,h)=>{
   await app.evaluate(({BrowserWindow},d)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...d);win.show()},[w,h])
   await page.evaluate(()=>document.fonts.ready)
   await page.waitForTimeout(290)
  }
  const snap=async stage=>{
   await page.mouse.move(7,8);await page.waitForTimeout(280)
   const result=await page.evaluate(()=>{
    const controls=[...document.querySelectorAll('.pa-stage button,.pa-stage select,.pa-stage textarea')].filter(el=>el.getClientRects().length)
    const bad=controls.filter(el=>{const r=el.getBoundingClientRect();return r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1}).map(el=>el.dataset.testid||el.className||el.tagName)
    const overflow=[...document.querySelectorAll('.pa-stage,.pa-main,.pa-frame,.pa-pane,.pa-slot,.pa-pane footer,.br-chat,.br-heading')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth])
    const wrappedFees=[...document.querySelectorAll('.br-author small')].filter(el=>el.offsetHeight>1.5*parseFloat(getComputedStyle(el).lineHeight)).length
    return {width:innerWidth,height:innerHeight,scale:devicePixelRatio,bad,overflow,wrappedFees}
   })
   layout.push({stage,...result})
   const text=await page.locator('body').innerText()
   assert.ok(keys.every(k=>!text.includes(k)))
   await page.screenshot({path:dest(stage)+'.png'})
  }
  await resize(1440,900)
  const ids=await page.evaluate(async({origin,working,other,names,sites,keys,prompts})=>{
   const p=window.patter,ids=[]
   ids[2]=(await p.chat.createConversation({title:'不在当前项目中',workspacePath:other})).id
   for(const i of [1,0]){
    const site=await p.sites.add({name:sites[i],baseUrl:origin+'/'+i,panelKind:'generic-openai'})
    const key=await p.keys.add({siteId:site.id,label:'验收样例 '+(i+1),groupId:null,apiKey:keys[i]})
    const route={siteId:site.id,keyId:key.id,model:'gpt-6.3-astra',workerKind:'api'}
    const c=await p.chat.createConversation({...route,title:names[i],workspacePath:working})
    const t=await p.chat.sendMessage({...route,permissionMode:'ask',mode:'direct',conversationId:c.id,content:prompts[i]})
    if(t.routeError)throw Error(t.routeError.code)
    ids[i]=c.id
   }
   return ids
  },{origin,working,other,names,sites,keys,prompts})
  assert.equal(trials.length,2)
  await page.reload();await ready()
  await go('studio-classic')
  const thread=page.locator('.br-thread')
  await thread.filter({hasText:answers[0]}).waitFor()
  await draftA.fill(draft);await go('parallel-toggle')
  const add=test('parallel-choice')
  await add.first().waitFor();const choices=await add.evaluateAll(list=>list.map(o=>o.dataset.session))
  assert(!choices.includes(ids[0])&&!choices.includes(ids[2]))
  assert(choices.includes(ids[1]))
  const denied=await page.evaluate(async({ids,working})=>(await window.patter.studioDesk({domain:'handoff',action:'paneRead',parentId:ids[0],sourceId:ids[2],repo:working})).ok,{ids,working})
  assert.equal(denied,false)
  log.workspaceGuard=true
  const initialStamp=await page.evaluate(async({ids,working})=>(await window.patter.studioDesk({domain:'handoff',action:'paneRead',parentId:ids[0],sourceId:ids[1],repo:working})).data.stamp,{ids,working})
  assert.ok(initialStamp)
  await add.filter({hasText:names[1]}).click()
  await pane.filter({hasText:answers[1]}).waitFor()
  await draftB.fill(first);await go('parallel-send')
  await pane.filter({hasText:firstReply}).waitFor()
  // Close and reopen mid-stream. A submitted prompt must not reappear as an unsent draft.
  if(await test('parallel-close').isEnabled()){
   await go('parallel-close');await pane.waitFor({state:'hidden'})
   await add.filter({hasText:names[1]}).click();await test('parallel-stop').waitFor()
   log.reopenedMidStream=true
  }
  releaseFirst()
  await test('parallel-stop').waitFor({state:'hidden'})
  await pane.filter({hasText:firstReply}).waitFor()
  assert.equal(await draftA.inputValue(),draft)
  log.sentDraftCleared=await draftB.inputValue()===''
  if(!log.sentDraftCleared)await snap('reopened')
  // The pre-send snapshot is now stale. A replay must never reach the provider.
  const replay=await page.evaluate(async({ids,working,stamp})=>(await window.patter.studioDesk({domain:'handoff',action:'paneSend',parentId:ids[0],sourceId:ids[1],repo:working,stamp,text:'请勿转发过期请求'})).ok,{ids,working,stamp:initialStamp})
  assert.equal(replay,false)
  assert.equal(trials.length,3)
  log.staleSendDenied=true
  await draftB.fill(sideDraft)
  await go('parallel-focus');await thread.waitFor({state:'hidden'})
  await go('parallel-focus');await thread.waitFor()
  await go('parallel-close');await pane.waitFor({state:'hidden'})
  await add.filter({hasText:names[1]}).click();await pane.filter({hasText:firstReply}).waitFor()
  assert.equal(await draftA.inputValue(),draft)
  assert.equal(await draftB.inputValue(),sideDraft)
  log.draftsRetained=true
  await snap('two')
  await resize(1024,660);await snap('compact');await resize(1440,900)
  const grip=page.locator('.pa-grip').first()
  const width=()=>pane.evaluate(el=>el.getBoundingClientRect().width)
  const normal=await width()
  await grip.press('ArrowLeft');assert.ok(await width()>normal+5)
  await grip.press('Enter');assert.ok(Math.abs(await width()-normal)<3)
  const bounds=await grip.boundingBox()
  const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2
  await page.mouse.move(x,y);await page.mouse.down()
  await page.mouse.move(x+64,y,{steps:9})
  assert.ok(Math.abs(await width()-normal)<3)
  await page.mouse.up()
  await page.waitForFunction(n=>document.querySelector('.pa-pane').getBoundingClientRect().width<n-45,normal)
  await grip.press('Enter');assert.ok(Math.abs(await width()-normal)<3)
  log.mouseAndKeyboardResize=true
  await go('pt-composer-send');await thread.filter({hasText:deltas[0]}).waitFor()
  await go('parallel-send');await pane.filter({hasText:deltas[1]}).waitFor()
  assert.ok(held[0]&&held[1]&&!held[0].event.closed&&!held[1].event.closed)
  assert(!(await pane.innerText()).includes(deltas[0]))
  assert(!(await thread.innerText()).includes(deltas[1]))
  await snap('streaming')
  await go('parallel-stop')
  await test('parallel-stop').waitFor({state:'hidden'})
  for(let i=0;i<100&&!held[1].event.closed;i++)await page.waitForTimeout(30)
  assert.ok(held[1].event.closed&&!held[1].event.finished)
  assert.ok(!held[0].event.closed)
  await test('br-stop').waitFor()
  held[0].send(ending);held[0].finish()
  await thread.filter({hasText:ending}).waitFor()
  await test('br-stop').waitFor({state:'hidden'})
  await snap('complete')
  const stoppedText=await pane.innerText()
  log.stoppedNotice=stoppedText.includes('已停止接收')&&!stoppedText.includes('> 已停止接收')&&!stoppedText.includes('CANCELLED')
  const records=()=>page.evaluate(async ids=>Promise.all(ids.map(id=>window.patter.chat.listMessages(id))),ids)
  const verify=([a,b,c])=>{
   assert.equal(a.length,4);assert.equal(b.length,6);assert.equal(c.length,0)
   const ta=JSON.stringify(a),tb=JSON.stringify(b)
   for(const item of [prompts[0],answers[0],draft,deltas[0],ending])assert(ta.includes(item)&&!tb.includes(item))
   for(const item of [prompts[1],answers[1],first,firstReply,sideDraft,deltas[1]])assert(tb.includes(item)&&!ta.includes(item))
   assert(!a.at(-1).routeError)
   assert.equal(b.at(-1).routeError?.code,'CANCELLED')
   assert.equal(b.at(-1).routeError?.partial,true)
  }
  verify(await records())
  await quit();app=await launch();await attach()
  verify(await records())
  log.restart=true;log.persistedRowCounts=(await records()).map(rows=>rows.length)
  assert.deepEqual(errors,[])
  assert.equal(trials.length,5)
  assert(trials.every(t=>!t.mixed&&t.expected&&t.valid&&t.ownHistory))
  log.concurrent=true;log.abortedOnlySecond=true
  assert.deepEqual(layout.flatMap(l=>[...l.bad,...l.overflow]),[])
  assert(log.stoppedNotice,'Expected a readable stop notice without a raw Markdown quote or a route code')
  assert(log.sentDraftCleared,'Resuming a pane must not allow sending a stale duplicate')
  assert(layout.every(l=>l.wrappedFees===0),'Currency amounts should stay on one line')
  log.pass=true
  console.log('PASS',JSON.stringify(log))
 }catch(e){
  if(page)await page.screenshot({path:dest('failure')+'.png'}).catch(()=>{})
  throw e
 }finally{await quit()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 server.closeAllConnections();server.close()
 fs.writeFileSync(dest('run')+'.json',JSON.stringify(log,null,2))
})
