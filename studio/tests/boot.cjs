'use strict'
const assert=require('node:assert/strict')

// Exercise both bootstrap phases against the real renderer. The first screen
// has a model but no site yet. A named relay with the same model is a different
// destination and must not inherit preferences from the unconfigured screen.
module.exports=async function verifyFirstLoad(app,page,input){
 const by=id=>page.getByTestId(id),click=id=>by(id).click()
 const selector=by('pt-channel-selector'),controls=['composer-effort','composer-budget']
 const ready=()=>page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
 const scanned=()=>page.locator('[data-catalog-scan=ready]').waitFor({timeout:45000})
 const loaded=content=>page.locator('.br-scroll article').filter({hasText:content}).waitFor({timeout:45000})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await ready()
 await app.evaluate(({ipcMain})=>{
  const handlers=ipcMain._invokeHandlers
  const replace=(name,fn)=>{
   const key='patter:'+name,original=handlers.get(key)
   if(!original)throw Error('missing IPC '+key)
   handlers.set(key,fn)
   return original
  }
  const state=globalThis.__bootTest={blocked:[],phase:'pending'}
  for(const name of ['chat:send','ecosystem:fleetLaunch','decompose:preview']){
   replace(name,()=>{state.blocked.push(name);throw Error('Unexpected execution during startup test')})
  }
  const agent={id:'ext:antigravity',name:'Antigravity',enabled:true,installed:true}
  replace('extAgents:list',()=>[agent])
  replace('offers:list',()=>[])
  state.prepare=mode=>{
   state.mode=mode
   state.phase='pending'
   state.quick=new Promise(resolve=>{state.releaseQuick=resolve})
   state.scan=new Promise(resolve=>{state.releaseScan=resolve})
   if(mode==='relay')state.releaseQuick()
  }
  const desk=replace('studio:desk',async(event,packet)=>{
   const reply=await desk(event,packet)
   if(packet?.domain!=='startup')return reply
   const seed=reply.data?.conversations?.[0]
   if(!seed)throw Error('expected fresh profile with a conversation')
   const configured=state.mode!=='empty'
   const site={id:'boot-site',name:'启动验收站'}
   const first={...seed,title:'首个会话',workerKind:'api',model:'gpt-6.3-astra',
    siteId:configured?site.id:null,keyId:null,reasoningEffort:'high',contextBudgetK:128}
   const local={workerKind:'antigravity',model:'antigravity-local',siteId:null}
   const other={...first,...local,id:'boot-managed',title:'独立会话'}
   // Older first conversations can still carry a relay's model field while
   // the executor is a local CLI. Keep that field stale through both loads.
   if(state.mode==='managed')Object.assign(first,{workerKind:local.workerKind,siteId:null})
   state.data={...reply.data,sites:configured?[site]:[],groups:[],offers:[],apiKeys:[],keys:[],
    externalAgents:[],conversations:[first,other]}
   state.phase='quick'
   await state.quick
   state.phase='profile'
   return {...reply,data:state.data}
  })
  replace('bootstrap',async()=>{
   if(!state.data)throw Error('full scan started before profile')
   state.phase='scan'
   await state.scan
   state.phase='ready'
   return {...state.data,externalAgents:[agent]}
  })
  const messages=replace('chat:listMessages',async(event,id)=>{
   const row=state.data?.conversations.find(c=>c.id===id)
   if(!row)return messages(event,id)
   return [{id:'fixture-'+id,conversationId:id,sender:'user',content:'已载入'+row.title,createdAt:new Date().toISOString()}]
  })
 })
 async function choose(effort,budget){
  await click('composer-effort');await click('composer-effort-'+effort)
  await click('composer-budget');await click('composer-budget-'+budget)
 }
 async function check(effort,budget,draft){
  assert.match(await selector.innerText(),/gpt-6\.3-astra/i)
  for(const id of controls)assert.ok(await by(id).isVisible(),id+' must be visible on this channel')
  assert.equal(await by('composer-effort').getAttribute('data-value'),effort)
  assert.equal(await by('composer-budget').getAttribute('data-value'),String(budget))
  assert.equal(await input.inputValue(),draft)
 }
 async function managed(draft){
  assert.match(await selector.innerText(),/Antigravity/i)
  for(const attr of ['title','aria-label']){
   const label=await selector.getAttribute(attr)
   assert.match(label,/本机 Antigravity/)
   assert.doesNotMatch(label,/gpt-/i)
  }
  const identity=await by('channel-status').locator('.cs-identity').innerText()
  assert.match(identity,/本机 Antigravity/)
  assert.doesNotMatch(identity,/gpt-/i)
  assert.equal(await page.locator('.br-composer .cp-managed').innerText(),'由 CLI 管理')
  for(const id of controls)assert.equal(await by(id).count(),0,id+' is not supported by the managed CLI')
  assert.equal(await input.inputValue(),draft)
 }
 async function openSession(title){
  await click('br-history')
  await by('history-open').filter({hasText:title}).click()
  await loaded('已载入'+title)
 }
 async function returnToRelay(draft){
  await click('pt-channel-selector')
  await click('channel-tab-cloud')
  await by('channel-search').fill('gpt-6.3-astra')
  await by('channel-route').filter({hasText:'启动验收站'}).getByTestId('channel-preview').click()
  assert.match(await selector.getAttribute('title'),/启动验收站/)
  await check('medium',256,draft)
 }
 async function cockpit(mode){
  await app.evaluate((_,mode)=>globalThis.__bootTest.prepare(mode),mode)
  await page.reload()
  await input.waitFor({state:'attached',timeout:45000})
  await click('studio-classic')
  await by('bridge-cockpit').waitFor()
 }
 // Keep the route identical while the first conversation arrives. Both
 // selected values differ from the initial defaults and from the saved row.
 await cockpit('empty')
 const draft='启动时输入的草稿\n第二行'
 await input.fill(draft)
 await choose('low',32)
 await check('low',32,draft)
 assert.equal(await app.evaluate(()=>globalThis.__bootTest.phase),'quick')
 await app.evaluate(()=>globalThis.__bootTest.releaseQuick())
 await loaded('已载入首个会话')
 await check('low',32,draft)
 assert.equal(await app.evaluate(()=>globalThis.__bootTest.phase),'scan')
 await app.evaluate(()=>globalThis.__bootTest.releaseScan())
 await scanned()
 await check('low',32,draft)
 await openSession('独立会话')
 await managed('')
 await input.fill('另一个会话的草稿')
 await openSession('首个会话')
 await check('low',32,draft)
 console.log('PASS delayed profile and agent scan, isolated drafts and parameters')

 // Same conversation, different site. No live key, model call or CLI launch.
 await cockpit('relay')
 await loaded('已载入首个会话')
 assert.match(await selector.getAttribute('title'),/启动验收站/)
 await check('high',128,'')
 const relayDraft='中转台草稿，切换通道不发送'
 await input.fill(relayDraft)
 await choose('medium',256)
 await check('medium',256,relayDraft)
 assert.equal(await app.evaluate(()=>globalThis.__bootTest.phase),'scan')
 await app.evaluate(()=>globalThis.__bootTest.releaseScan())
 await scanned()
 await check('medium',256,relayDraft)
 await click('pt-channel-selector')
 await click('channel-tab-local')
 await by('channel-search').fill('Antigravity')
 await click('channel-use-local')
 await managed(relayDraft)
 await returnToRelay(relayDraft)
 await click('studio-return')
 await by('studio').waitFor()
 await check('medium',256,relayDraft)
 await click('studio-classic')
 await check('medium',256,relayDraft)
 await click('br-help')
 await by('sheet-help').waitFor()
 assert.doesNotMatch(await by('sheet-help').innerText(),/旧版布局|经典界面/)
 await page.keyboard.press('Escape')
 console.log('PASS relay → managed CLI → relay, Studio/Cockpit')

 // Restore a managed first conversation after an early edit. Even with the
 // same conversation ID, this edit must not overwrite the actual relay.
 await cockpit('managed')
 const earlyDraft='等待本机智能体时输入的草稿'
 await input.fill(earlyDraft)
 await choose('low',200)
 await check('low',200,earlyDraft)
 assert.equal(await app.evaluate(()=>globalThis.__bootTest.phase),'quick')
 await app.evaluate(()=>globalThis.__bootTest.releaseQuick())
 await loaded('已载入首个会话')
 await managed(earlyDraft)
 await click('pt-channel-selector')
 const current=page.locator('.cx-foot strong')
 const pending=await current.innerText()
 assert.match(pending,/本机 Antigravity/)
 assert.doesNotMatch(pending,/gpt-/i)
 assert.doesNotMatch(await current.getAttribute('title'),/gpt-/i)
 assert.equal(await app.evaluate(()=>globalThis.__bootTest.phase),'scan')
 await app.evaluate(()=>globalThis.__bootTest.releaseScan())
 await scanned()
 assert.equal(await current.innerText(),pending)
 await page.keyboard.press('Escape')
 await managed(earlyDraft)
 await returnToRelay(earlyDraft)
 assert.deepEqual(await app.evaluate(()=>globalThis.__bootTest.blocked),[])
 assert.deepEqual(errors,[])
 console.log('PASS delayed CLI restore and persisted relay parameters, no model requests')
}
