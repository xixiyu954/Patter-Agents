'use strict'
// Hardware-accelerated portable acceptance. Always work with a disposable profile.
// Optional local quota checks are read-only. Never accept network refresh or switch accounts.
const {_electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const [source,output]=process.argv.slice(2)
const out=path.resolve(output)

fs.mkdirSync(out,{recursive:true})
const {dir,executablePath}=require('./preview-path.cjs').portableTest(source,'coast-ui')
const info={asar:createHash('sha256').update(fs.readFileSync(path.join(dir,'resources/app.asar'))).digest('hex'),errors:[],samples:[],passed:false}
const report=()=>fs.writeFileSync(path.join(out,'quotas.json'),JSON.stringify(info,null,2))
const start=Date.now()
async function run(){
 const app=await _electron.launch({executablePath,timeout:95000})
 try{
  const p=await app.firstWindow({timeout:85000})
  p.on('pageerror',e=>info.errors.push(e.name))
  p.setDefaultTimeout(13000)
  const by=id=>p.getByTestId(id),pause=t=>p.waitForTimeout(t)
  const size=(w,h)=>app.evaluate(({BrowserWindow},sz)=>{
   const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...sz);win.show();win.focus()
  },[w,h])
  const owned=await app.evaluate(({app,ipcMain})=>{
   globalThis.probes=[]
   const key='patter:studio:desk',original=ipcMain._invokeHandlers.get(key)
   globalThis.localQuota=[]
   ipcMain._invokeHandlers.set(key,(e,packet)=>{
    if(packet?.domain==='cockpit'){
     globalThis.localQuota.push(packet.action)
     if(packet.action==='refresh')return {ok:false,error:'No network during acceptance'}
    }
    return original(e,packet)
   })
   for(const name of ['chat:send','ecosystem:fleetLaunch'])ipcMain._invokeHandlers.set('patter:'+name,()=>{globalThis.probes.push(name);throw Error('Unexpected execution')})
   return app.getPath('userData')
  })
  assert.equal(owned,path.join(dir,'Preview-Data'))
  await size(1440,900)
  await p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
  info.homeReadyMs=Date.now()-start
  await p.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:90000})
  await p.evaluate(()=>document.fonts.ready)
  info.gpu=await app.evaluate(({app})=>app.getGPUFeatureStatus().gpu_compositing)
  const hit=id=>by(id).first().click()
  await hit('studio-classic')
  const field=p.locator('.br-composer textarea')
  await field.fill('核对本机快照，不发送。')
  await hit('access-open')
  await hit('connections-local')
  await by('connections-search').fill('codex')
  await by('connections-row').filter({hasText:'OpenAI Codex'}).click()
  if(await by('connections-choose').isEnabled()){
   await hit('connections-choose')
   await hit('connections-confirm')
   await by('access-center').waitFor({state:'hidden'})
  }else await hit('access-close')
  const dock=p.locator('.sk-brief-wrap')
  await dock.waitFor()
  assert.match(await p.locator('.sk-route b').innerText(),/codex/i)
  const btn=by('cockpit-quota-refresh').first()
  assert.equal((await btn.innerText()).trim(),'读取额度')
  await btn.click()
  await p.waitForFunction(()=>!document.querySelector('[data-testid=cockpit-quota-refresh]')?.disabled,null,{timeout:25000})
  await pause(420)
  info.windows=await dock.locator('progress').count()
  info.resets=await dock.locator('.sk-reset').count()
  info.expired=(await dock.innerText()).includes('已过期')
    await p.locator('.p6-cockpit-toast').waitFor({state:'hidden',timeout:7000})
  console.log('Compact view',info.windows,info.resets,info.expired)
  assert.equal((await btn.innerText()).trim(),'刷新额度')
  await p.screenshot({path:path.join(out,'codex-compact.png'),mask:[p.locator('.sk-next')],maskColor:'#254754'})
  const reread=by('cockpit-quota-reread').first()
  assert.equal(await reread.innerText(),'重读本机')
  assert.match(await dock.locator('.cs-snapshot').innerText(),/更新于|更新时间未知/)
  if(info.expired)assert.equal(info.windows,0)
  const query=await btn.boundingBox()
  await btn.click()
  await pause(250)
  const position=[query.x+query.width/2,query.y+query.height/2]
  info.secondHit=await p.evaluate(pos=>document.elementFromPoint(...pos)?.closest('button')?.innerText,position)
  assert.notEqual(info.secondHit,'确认联网')
  await p.keyboard.press('Escape')
  assert.equal((await btn.innerText()).trim(),'刷新额度')
  assert.ok(await btn.evaluate(el=>el===document.activeElement))
  await reread.click()
  await reread.waitFor({timeout:30000})
  info.localActions=await app.evaluate(()=>globalThis.localQuota)
  assert.ok(info.localActions.filter(action=>action==='quota').length>=2)
  assert.ok(!info.localActions.includes('refresh'))
  await hit('expand-details');await by('channel-status').waitFor();await pause(480)
  info.expanded=await by('channel-status').locator('progress').count()
  assert.equal(info.windows,info.expanded)
  if(!info.expired)assert.ok(info.windows>0,'local quota adapter returned no windows')
  await p.screenshot({path:path.join(out,'codex-expanded.png'),mask:[p.locator('.cs-cockpit-copy>span')],maskColor:'#6c8397'})
  assert.equal((await btn.innerText()).trim(),'刷新额度')
  await btn.click()
  assert.equal((await btn.innerText()).trim(),'确认联网')
  await by('cockpit-quota-panel').getByRole('button',{name:'取消'}).click()
  await hit('collapse-details')
  assert.equal(await dock.locator('progress').count(),info.windows)
  assert.equal(await field.inputValue(),'核对本机快照，不发送。')
  // Only now substitute a deterministic reply, isolated to this disposable instance.
  await app.evaluate(({ipcMain})=>{
   const key='patter:studio:desk',previous=ipcMain._invokeHandlers.get(key)
   globalThis.simulated=[]
   ipcMain._invokeHandlers.set(key,(e,x)=>{
    if(x?.domain!=='cockpit')return previous(e,x)
    globalThis.simulated.push(x.action)
    if(x.action==='accounts')return {ok:true,data:{accounts:[{id:'fixture',label:'示例账号 · 模拟数据',current:true}]}}
    const now=Date.now()
    if(x.action==='quota')return {ok:true,data:{status:'available',updatedAt:now,windows:[
     {label:'5 小时',remaining:0,resetAt:now+3600000},{label:'周额度',remaining:84,resetAt:now+172800000}]}}
    return {ok:false}
   })
  })
  await reread.click()
  await dock.locator('progress').nth(1).waitFor()
  await pause(320)
  info.simulated=await app.evaluate(()=>globalThis.simulated)
  assert.deepEqual(info.simulated,['accounts','quota'])
  info.fixturePercent=await dock.locator('progress').evaluateAll(nodes=>nodes.map(n=>n.value))
  assert.deepEqual(info.fixturePercent,[0,84])
  assert.equal(await dock.locator('.sk-reset').count(),2)
  await p.screenshot({path:path.join(out,'fixture-only.png')})
  await hit('expand-details')
  await by('channel-status').locator('progress').nth(1).waitFor()
  assert.deepEqual(await by('channel-status').locator('progress').evaluateAll(nodes=>nodes.map(n=>n.value)),[0,84])
  assert.equal(await field.inputValue(),'核对本机快照，不发送。')
  info.probes=await app.evaluate(()=>globalThis.probes)
  assert.deepEqual(info.probes,[])
  assert.deepEqual(info.errors,[])
  info.passed=true
 }catch(error){
  const page=app.windows()[0]
  if(page)info.modal=await page.locator('dialog[open]').evaluateAll(list=>list.map(e=>[e.className,e.dataset.testid])).catch(()=>[])
  throw error
 }finally{
  report()
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
run().then(()=>console.log('pass',info.passed)).catch(e=>{console.error(e.stack.slice(0,1024));process.exitCode=1})
