'use strict'
const assert=require('node:assert/strict')
module.exports=async function checkStudio(app,page,input,errors,mode){
 const q=s=>page.locator(s),by=id=>page.getByTestId(id)
 assert.equal(await by('studio').count(),1,'new studio is the default surface')
 const resize=async(w,h)=>{
  await app.evaluate(({BrowserWindow},wh)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...wh)},[w,h])
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(370)
 }
 const snap=async label=>{await page.mouse.move(8,144);await page.waitForTimeout(310);await page.screenshot({path:'build/studio-'+label+'.png'})}
 const hit=async loc=>assert.ok(await loc.evaluate(el=>{
  const r=el.getBoundingClientRect()
  return r.width>0&&r.y>=0&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
 }),String(loc)+' must be visible and clickable')
 const actions=['patter:chat:send','patter:ecosystem:fleetLaunch','patter:decompose:preview']
 await app.evaluate(({ipcMain},names)=>{
   globalThis.__studioCalls=[]
   for(const name of names){
     if(!ipcMain._invokeHandlers.has(name))throw Error('missing IPC '+name)
     ipcMain._invokeHandlers.set(name,()=>{globalThis.__studioCalls.push(name);throw Error('blocked by test')})
   }
 },actions)
 await q('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
 for(const [w,h] of [[1024,660],[1280,720],[1536,864],[1440,900]]){
  await resize(w,h)
  await hit(input)
  await hit(by('pt-home-plan'))
  await hit(by('pt-channel-selector'))
  await hit(by('seed-video'))
  assert.ok(await input.evaluate(e=>e.clientWidth>innerWidth*.46))
  assert.ok(await page.evaluate(()=>document.querySelector('[data-testid=studio]').scrollWidth<=innerWidth+1))
  const art=await q('.ps .scene img').evaluateAll(els=>els.map(e=>[e.complete,e.naturalWidth,getComputedStyle(e).opacity,e.clientWidth,e.clientHeight]))
  console.log('Illustration',w,art)
  assert.ok(art.every(a=>a[0]&&a[1]>0)&&art[0][2]==='1','art must be visible')
  await snap('home-'+w)
 }
 await by('studio-theme').click()
 await snap('night')
 await by('studio-theme').click()
 assert.ok(await by('pt-home-plan').isDisabled())
 await input.fill('保留开头。中间。保留结尾。')
 await input.evaluate(e=>{e.focus();e.setSelectionRange(5,8)})
 await by('seed-video').click()
 assert.match(await input.inputValue(),/^保留开头。.*短片[\s\S]*保留结尾。$/)
 await input.press('Control+z')
 assert.equal(await input.inputValue(),'保留开头。中间。保留结尾。')
 await input.press('End')
 await input.press('Enter')
 assert.ok((await input.inputValue()).includes('\n'))
 await input.fill('为桌面端新增会话搜索与标签筛选')
 await input.dispatchEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,keyCode:229})
 assert.equal(await by('pt-plan-dialog').count(),0)
 await by('pt-channel-selector').click()
 await q('#p6-channel-popover').waitFor()
 await page.keyboard.press('Escape')
 await by('studio-settings').click()
 await by('effort-xhigh').click()
 await by('budget-32').click()
 await page.keyboard.press('Escape')
 assert.match(await by('studio-settings').innerText(),/32K/)
 await page.keyboard.press('Control+k')
 await by('command-search').fill('模板')
 await page.keyboard.press('Enter')
 await by('sheet-templates').waitFor()
 await page.keyboard.press('Escape')
 assert.equal(await input.inputValue(),'为桌面端新增会话搜索与标签筛选')
 await snap('compose')
 if(mode==='studio')await require('./studio-plan.cjs')({app,page,input,q,by,resize,snap,hit})
 assert.deepEqual(await app.evaluate(()=>globalThis.__studioCalls),[])
 if(mode==='studio'){
  await hit(by('pt-composer-send'))
  await by('pt-composer-send').click()
  await page.waitForTimeout(1200)
  const calls=await app.evaluate(()=>globalThis.__studioCalls)
  console.log('Direct send intercepted:',calls)
  assert.deepEqual(calls,['patter:chat:send'])
 }
 assert.deepEqual(errors,[])
 console.log('PASS studio',mode,'with 4 sizes, keyboard, themes and no execution')
}
