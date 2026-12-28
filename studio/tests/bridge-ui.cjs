'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
module.exports=async function bridge(app,page,input,errors){
 const out=process.env.PATTER_TEST_REPORT||'build'
 fs.mkdirSync(out,{recursive:true})
 const by=id=>page.getByTestId(id), click=id=>by(id).click({timeout:5500})
 const q=s=>page.locator(s)
 const ready=()=>q('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
 // Install the gates before provisioning either localhost channel. No dispatch
 // can reach an agent, even if the renderer sends the wrong route.
 await app.evaluate(({ipcMain,session})=>{
  const handlers=ipcMain._invokeHandlers
  const fixture=globalThis.__bridgeFixture={actions:[],pending:null}
  // The disposable process uses Chromium for the renderer and proxy partition,
  // and Node fetch as a fallback. Refuse external requests on all three paths.
  const local=url=>['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname)
  for(const ses of [session.defaultSession,session.fromPartition('persist:patter-net')]){
   ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
    ({url},done)=>done({cancel:!local(url)}))
  }
  const fetch=globalThis.fetch
  globalThis.fetch=async(target,options)=>{
   if(!local(target?.url||target))throw Error('blocked non-local fetch')
   return fetch(target,{...options,redirect:'error'})
  }
  function intercept(name,handler){
   if(!handlers.has(name))throw Error('missing IPC '+name)
   handlers.set(name,handler)
  }
  for(const name of ['patter:ecosystem:fleetLaunch','patter:decompose:preview']){
   intercept(name,()=>{fixture.actions.push({name});throw Error('blocked by UI test')})
  }
  intercept('patter:chat:send',({sender},payload)=>{
   const {conversationId,content,workerKind,mode,model,siteId,keyId,reasoningEffort,contextBudgetK}=payload
   fixture.actions.push({name:'send',conversationId,content,workerKind,mode,model,siteId,keyId,reasoningEffort,contextBudgetK})
   if(fixture.pending)throw Error('duplicate send')
   const messageId='bridge-stream-'+fixture.actions.length
   return new Promise((resolve,reject)=>{
    fixture.pending={
     conversationId,
     emit:textDelta=>sender.send('patter:stream',{kind:'delta',conversationId,messageId,textDelta}),
     fail:message=>{fixture.pending=null;reject(Error(message))},
     finish:()=>{fixture.pending=null;resolve({})}
    }
   })
  })
  intercept('patter:chat:abort',(_event,conversationId)=>{
   fixture.actions.push({name:'abort',conversationId})
   if(fixture.pending?.conversationId!==conversationId)throw Error('wrong conversation stopped')
   return true
  })
 })
 await ready()
 const actions=()=>app.evaluate(()=>globalThis.__bridgeFixture.actions)
 const model='gpt-6.3-astra',siteName='本机回归通道',previewName='本机预选通道'
 const route=await page.evaluate(async({siteName,previewName})=>{
  const p=window.patter
  const add=(name,baseUrl)=>p.sites.add({name,baseUrl,panelKind:'generic-openai'})
  await add(previewName,'http://127.0.0.1:1/preview')
  const site=await add(siteName,'http://127.0.0.1:1/bridge')
  const key=await p.keys.add({siteId:site.id,label:'本机回归',groupId:null,apiKey:'synthetic-bridge-ui-only'})
  return {siteId:site.id,keyId:key.id}
 },{siteName,previewName})
 await page.reload()
 await ready()
 async function chooseChannel(name,button){
  await click('pt-channel-selector')
  await click('channel-tab-cloud')
  await by('channel-search').fill(model)
  await by('channel-result').filter({hasText:model}).first().click()
  await by('channel-route').filter({hasText:name}).getByTestId(button).click({timeout:6000})
  await by('pt-channel-popover').waitFor({state:'hidden'})
  assert.ok((await by('pt-channel-selector').innerText()).includes(model))
  assert.ok((await by('pt-channel-selector').getAttribute('aria-label')).includes(name))
 }
 async function checkParams(){
  assert.equal(await by('composer-effort').getAttribute('data-value'),'medium')
  assert.equal(await by('composer-budget').getAttribute('data-value'),'128')
 }
 async function setParams(){
  await click('composer-effort')
  await click('composer-effort-medium')
  await click('composer-budget')
  await click('composer-budget-128')
  await checkParams()
 }
 const resize=async (w,h)=>{
  await app.evaluate(({BrowserWindow},size)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...size)},[w,h])
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(300)
 }
 const snap=async name=>{
  await page.mouse.move(6,8)
  await page.waitForTimeout(290)
  await page.screenshot({path:path.join(out,'bridge-'+name+'.png')})
 }
 async function visible(id){
  const el=by(id)
  await el.waitFor({timeout:6600})
  const box=await el.evaluate(el=>{
   const r=el.getBoundingClientRect()
   return {bounds:[r.x,r.y,r.width,r.height],hit:r.width>0&&r.height>0&&r.y>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}
  })
  assert.ok(box.hit,id+' visible and clickable '+JSON.stringify(box))
 }
 async function check(name,w){
  await by('bridge-'+name).waitFor({timeout:5000})
  await snap(name+'-'+w)
  await visible('studio-return')
  await visible('br-settings')
  await visible('br-theme')
  const metrics=await page.evaluate(()=>({
   // The current shell intentionally has a small rail condensation canvas and
   // local glass layers. Count retired visual hosts by their old classes only.
   extras:document.querySelectorAll('.p6-shell .p6-conduit-canvas,.p6-shell .p6-header,.p6-shell .p6-bg-geometry,.p6-shell .p6-dock-wrap,.p6-shell .pt-eco-body').length,
   overflow:[...document.querySelectorAll('.br,.br-content,.br-work,.br-chat,.bf-page,.bp-root')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className),
   animations:document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.getTiming().iterations===Infinity).map(a=>a.animationName)
  }))
  assert.deepEqual(metrics,{extras:0,overflow:[],animations:[]})
  assert.deepEqual(errors,[])
 }
 const draft='按任务整理交付内容，保留工作区'
 await input.fill(draft)
 await click('studio-classic')
 await q('.br-chat[data-empty=true]').waitFor()
 assert.equal(await q('.br-thread article').count(),0,'新建资料库不生成模拟对话')
 await chooseChannel(previewName,'channel-preview')
 assert.equal(await by('pt-composer-send').innerText(),'配置密钥')
 assert.equal(await input.inputValue(),draft)
 await click('br-history')
 await q('.p6-history-drawer').waitFor({timeout:4000})
 await page.keyboard.press('Escape')
 await q('.p6-history-drawer').waitFor({state:'hidden',timeout:4000})
 await click('br-approvals')
 await by('p6-approval-drawer').getByRole('button',{name:'收起'}).click()
 await by('p6-approval-drawer').waitFor({state:'hidden',timeout:4000})
 for(const [w,h] of [[1440,900],[1024,660],[1280,720],[1536,864]]){
  await resize(w,h)
  await check('cockpit',w)
  assert.equal(await input.inputValue(),draft)
  for(const id of ['br-plan','pt-channel-selector','pt-composer-send','composer-effort','composer-budget'])await visible(id)
  await click('br-fleet')
  await check('fleet',w)
  for(const id of ['fleet-search','p6-open-fleet-launcher','fleet-plan'])await visible(id)
  await click('br-settings')
  await check('settings',w)
  for(const id of ['pref-search','pref-nav-data','pref-motion'])await visible(id)
  await click('br-cockpit')
 }

 await resize(1440,900)
 await click('br-new')
 await q('dialog[open]').waitFor()
 await page.keyboard.press('Escape')
 await q('dialog[open]').waitFor({state:'hidden',timeout:2000})
 assert.equal(await input.inputValue(),draft)
 await click('br-fold')
 await setParams()
 await click('pt-channel-selector')
 await q('#p6-channel-popover').waitFor()
 await snap('channels')
 await page.keyboard.press('Escape')
 await click('br-theme')
 await check('cockpit','night')
 await click('br-fleet')
 await check('fleet','night')
 await by('fleet-search').fill('[abc.*')
 await by('fleet-search').press('Escape')
 assert.equal(await by('fleet-search').inputValue(),'')
 await click('fleet-config')
 await by('pt-agent-refresh').waitFor({timeout:5000})
 await click('br-fleet')
 await click('fleet-ops')
 await by('pref-stop').waitFor({timeout:5000})
 await click('pref-fleet')
 await click('fleet-design')
 await click('fleet-back')
 await click('fleet-filter-review')
 await click('fleet-filter-all')
 await click('fleet-harness')
 await by('fleet-tools').waitFor()
 await snap('harness')
 await click('fleet-tasks')
 await click('p6-open-fleet-launcher')
 await by('p6-fleet-launch-modal').waitFor()
 await page.keyboard.press('Escape')
 await by('p6-fleet-launch-modal').waitFor({state:'hidden',timeout:5000})
 await click('br-settings')
 await check('settings','night')
 const search=by('pref-search')
 await page.keyboard.press('Control+f')
 assert.ok(await search.evaluate(el=>el===document.activeElement))
 await search.fill('[abc.*')
 await by('pref-empty').waitFor()
 await search.press('Escape')
 assert.equal(await search.inputValue(),'')
 await search.fill('网络代理')
 await by('pref-result-proxy').waitFor()
 await snap('find')
 await search.press('Enter')
 await by('pref-proxy').waitFor()
 await snap('proxy')
 const proxy=by('pref-proxy')
 const was=await proxy.inputValue()
 if(['system','direct'].includes(was)){
  const other=was==='system'?'direct':'system'
  await proxy.selectOption(other)
  await click('pref-save')
  await page.getByText('网络代理已保存',{exact:true}).waitFor({timeout:5000})
  await click('pref-nav-general')
  await click('pref-nav-network')
  assert.equal(await proxy.inputValue(),other)
  await proxy.selectOption(was)
  await click('pref-save')
  await page.waitForFunction(()=>document.querySelector('[data-testid=pref-save]')?.disabled)
 }
 await search.fill('减少动效')
 await search.dispatchEvent('keydown',{key:'Enter',keyCode:229,isComposing:true})
 assert.equal(await search.inputValue(),'减少动效')
 await search.press('Enter')
 await by('pref-motion').waitFor()
 assert.ok(await by('pref-motion').evaluate(el=>el===document.activeElement))
 await click('pref-motion')
 assert.equal(await page.evaluate(()=>localStorage.getItem('patter63.motion')),'reduced')
 for(const name of ['agents','network','station','archive','data','about','general']){
  await click('pref-nav-'+name);await snap('pref-'+name)
 }
 await click('br-fold')
 await click('br-theme')
 await click('br-cockpit')
 assert.equal(await q('.br').evaluate(el=>el.getAnimations({subtree:true}).length),0)
 await checkParams()
 assert.equal(await input.inputValue(),draft)
 await input.dispatchEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,keyCode:229})
 assert.equal(await by('pt-plan-dialog').count(),0)
 await click('br-plan')
 await by('pt-plan-dialog').waitFor()
 await click('pt-plan-back')
 assert.equal(await input.inputValue(),draft)
 await click('studio-fleet')
 await click('fleet-plan')
 await by('studio').waitFor()
 assert.equal(await input.inputValue(),draft)
 await click('studio-config')
 await by('bridge-settings').waitFor()
 await click('studio-return')
 await click('studio-classic')
 await checkParams()
 await chooseChannel(siteName,'channel-pick')
 assert.equal(await input.inputValue(),draft)
 assert.equal(await by('pt-composer-send').innerText(),'发送')
 await input.fill('')
 await click('br-new')
 await q('.br-chat[data-empty=true]').waitFor({timeout:6000})
 await snap('blank')
 assert.deepEqual(await actions(),[])
 await setParams()
 await input.fill(draft)
 const send=by('pt-composer-send'),stop=by('br-stop')
 const scroll=q('.br-scroll'),latest=q('.br-latest')
 const emit=part=>app.evaluate((_,text)=>globalThis.__bridgeFixture.pending.emit(text),part)
 const fail=message=>app.evaluate((_,text)=>globalThis.__bridgeFixture.pending.fail(text),message)
 const atBottom=()=>page.waitForFunction(()=>{
  const el=document.querySelector('.br-scroll')
  return el.scrollHeight>el.clientHeight&&el.scrollHeight-el.scrollTop-el.clientHeight<5
 },null,{timeout:5000})
 const expected=[]
 const problem=q('.br-error').getByRole('alert'),notice=q('.p6-cockpit-toast')
 async function checkProblem(reason,skin,scrolls=false){
  assert.equal(await problem.textContent(),reason,'retain the exact service diagnosis')
  assert.equal(await problem.getAttribute('aria-atomic'),'true')
  assert.equal(await input.getAttribute('aria-describedby'),await problem.getAttribute('id'))
  const result=await problem.evaluate(el=>{
   const style=getComputedStyle(el),box=el.closest('.br-error')
   // Computed color-mix values may serialize as color(srgb ...). Let the
   // browser resolve both color formats before measuring relative luminance.
   const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
   const rgba=color=>{
    ctx.clearRect(0,0,1,1)
    ctx.fillStyle=color
    ctx.fillRect(0,0,1,1)
    return [...ctx.getImageData(0,0,1,1).data]
   }
   const luminance=color=>{
    const [r,g,b]=color.map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b
   }
   const text=rgba(style.color),bg=rgba(getComputedStyle(box).backgroundColor)
   const [lo,hi]=[text,bg].map(luminance).sort((a,b)=>a-b)
   return {skin:el.closest('.p6-shell').dataset.studioSkin,text,bg,contrast:(hi+.05)/(lo+.05),
    select:style.userSelect,overflow:[box,el,box.parentElement].some(n=>n.scrollWidth>n.clientWidth+1),
    scrolls:el.scrollHeight>el.clientHeight+1,
    clear:box.getBoundingClientRect().bottom<=document.querySelector('.br-composer').getBoundingClientRect().top}
  })
  assert.equal(result.skin,skin)
  assert.ok(result.contrast>=4.5&&result.bg[3]===255&&result.text[3]===255,JSON.stringify(result))
  assert.ok(result.select==='text'&&!result.overflow&&result.clear&&result.scrolls===scrolls,JSON.stringify(result))
  await visible('pt-composer-send')
  console.log('PASS request error',skin,result.contrast.toFixed(2)+' : 1',scrolls?'scrollable':'inline')
 }
 async function submit(){
  assert.equal(await input.inputValue(),draft,'retry must use the restored draft')
  await click('pt-composer-send')
  await stop.waitFor({timeout:4500})
  await q('.br-user').filter({hasText:draft}).waitFor({timeout:4500})
  assert.equal(await input.inputValue(),'')
  assert.equal(await q('.br-error').count(),0)
  assert.equal(await input.getAttribute('aria-describedby'),null)
  assert.equal(await send.count(),0)
  for(const id of ['pt-channel-selector','composer-effort','composer-budget','br-plan'])assert.ok(await by(id).isDisabled(),id+' locked during send')
  const calls=await actions()
  const conversationId=calls[0]?.conversationId
  assert.ok(conversationId,'expected a direct send for the new conversation')
  expected.push({name:'send',conversationId,content:draft,workerKind:'api',mode:'direct',model,...route,reasoningEffort:'medium',contextBudgetK:128})
  assert.deepEqual(calls,expected)
 }
 async function rejectAndRecover(reason){
  await fail(reason)
  await problem.waitFor({timeout:5000})
  assert.equal(await problem.textContent(),reason)
  await notice.waitFor({timeout:4000})
  const status=await notice.innerText()
  assert.doesNotMatch(status,/Error invoking remote method|patter:chat:/)
  assert.ok(status.length<100,'toast must not cover the interaction area')
  await send.waitFor({timeout:4500})
  assert.ok(await send.isEnabled())
  assert.equal(await input.inputValue(),draft)
  assert.equal(await q('.br-thread [data-inflight=yes],.br-user,.br-progress').count(),0)
  await checkParams()
  assert.deepEqual(await actions(),expected)
 }

 // Hold the first invocation across a frame and the screenshot, then release
 // the error explicitly. No timing guess or live transport is involved.
 await submit()
 await snap('pending')
 const reason='本机回归 · 模拟发送失败'
 await rejectAndRecover(reason)
 await checkProblem(reason,'day')
 await snap('dispatch')
 await click('br-theme')
 await checkProblem(reason,'night')
 await snap('dispatch-night')
 await resize(1024,660)
 const detail='HTTP 503 · 服务暂不可用\nrequest_id='+'ABC123'.repeat(120)+'\n请稍后重试。'
 await submit()
 await rejectAndRecover(detail)
 await checkProblem(detail,'night',true)
 await problem.press('End')
 await page.waitForFunction(()=>{
  const el=document.querySelector('.br-error [role=alert]')
  return document.activeElement===el&&el.scrollTop>0&&el.scrollHeight-el.clientHeight-el.scrollTop<2
 },null,{timeout:3200})
 await snap('dispatch-long-night')
 await click('br-theme')
 await resize(1440,900)
 console.log('PASS delayed send, failure and restored retry draft with medium / 128K')
 await submit()
 await emit('**本机测试**\n\n'+('测试多段输出与换行。\n\n'.repeat(36)))
 await q('.br-md strong').filter({hasText:'本机测试'}).waitFor({timeout:4500})
 await atBottom()
 await scroll.press('Home')
 await latest.waitFor({timeout:4500})
 await page.waitForFunction(()=>document.querySelector('.br-scroll').scrollTop===0,null,{timeout:4500})
 await emit('最后一行')
 await scroll.getByText('最后一行',{exact:true}).waitFor({state:'attached',timeout:4500})
 await notice.waitFor({state:'hidden',timeout:10000})
 assert.equal(await scroll.evaluate(el=>el.scrollTop),0)
 await visible('br-stop')
 await snap('reading')
 await latest.click()
 await latest.waitFor({state:'hidden',timeout:4000})
 await atBottom()
 await emit('\n\n已恢复跟随新消息')
 await scroll.getByText('已恢复跟随新消息',{exact:true}).waitFor({timeout:4500})
 await atBottom()
 await snap('follow')
 await click('br-settings')
 await click('br-cockpit')
 await stop.waitFor({timeout:4000})
 await scroll.getByText('已恢复跟随新消息',{exact:true}).waitFor({timeout:4500})
 await rejectAndRecover('本机回归 · 模拟回复中断')
 console.log('PASS stream followed, manual reading held, resumed following and retry after interruption')

 await submit()
 await emit('本机回归 · 等待用户停止')
 await scroll.getByText('本机回归 · 等待用户停止',{exact:true}).waitFor({timeout:4500})
 const nextDraft='保留这段尚未发送的新草稿'
 await input.fill(nextDraft)
 await click('br-stop')
 await send.waitFor({timeout:4500})
 expected.push({name:'abort',conversationId:expected[0].conversationId})
 assert.deepEqual(await actions(),expected)
 // The previous invocation may still settle after the abort acknowledgement.
 // Its queued deltas and final result must not affect the new draft.
 await emit('不应写回的迟到片段')
 await app.evaluate(()=>globalThis.__bridgeFixture.pending.finish())
 await snap('stopped')
 assert.ok(await send.isEnabled())
 assert.equal(await stop.count(),0)
 assert.equal(await input.inputValue(),nextDraft)
 assert.equal(await scroll.getByText(/不应写回的迟到片段/).count(),0)
 assert.equal(await q('.br-thread [data-inflight=yes],.br-progress').count(),0)
 assert.deepEqual(await actions(),expected)
 console.log('PASS stop sent once for the active conversation, late events ignored, next draft preserved')
 assert.deepEqual(errors,[])
 console.log('Three workspaces, four viewport sizes, themes, IME, search, planning and navigation verified')
}
