'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
module.exports=async function verify(app,page,input,mode){
 const q=s=>page.locator(s),by=id=>page.getByTestId(id),click=id=>by(id).click()
 const key=k=>page.keyboard.press(k),wait=id=>by(id).waitFor({timeout:12000})
 const close=async id=>{await key('Escape');await by(id).waitFor({state:'hidden',timeout:4500})}
 const out=process.env.PATTER_TEST_REPORT||'build'
 fs.mkdirSync(out,{recursive:true})
 const snap=async name=>{await page.mouse.move(6,14);await page.waitForTimeout(220);await page.screenshot({path:path.join(out,mode+'-'+name+'.png')})}
 const resize=async(w,h)=>{
  await app.evaluate(({BrowserWindow},wh)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...wh)},[w,h])
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(300)
 }
 const hit=async el=>assert.ok(await el.evaluate(node=>{
  const r=node.getBoundingClientRect()
  return r.width>0&&r.height>0&&r.x>=0&&r.y>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
 }),String(el)+' must be visible and unobstructed')
 const send=type=>app.evaluate(({BrowserWindow},type)=>BrowserWindow.getAllWindows()[0].webContents.send('patter:desktop:action',{type}),type)
 const single=async()=>{
  assert.equal(await q('.p6-shell').count(),1)
  assert.equal(await q('.br-rail').count(),1)
  assert.equal(await q('.p6-header,.p6-dock-wrap,.pt-dock,.pt-classic,.p6-tier-box,.p6-col-left,.p6-water-tank,[data-testid=br-legacy]').count(),0)
  assert.equal(await q('.pt-ocean video').count(),1)
  assert.equal(await page.evaluate(()=>typeof window.__patterAccept),'undefined')
 }
 await q('.ps-ready[data-ready=yes]').waitFor({timeout:60000})
 await app.evaluate(({ipcMain})=>{
  globalThis.__unexpected=[]
  for(const name of ['patter:chat:send','patter:ecosystem:fleetLaunch','patter:decompose:preview']){
   if(!ipcMain._invokeHandlers.has(name))throw Error('missing IPC '+name)
   ipcMain._invokeHandlers.set(name,()=>{globalThis.__unexpected.push(name);throw Error('Request blocked by local test')})
  }
 })
 for(const [w,h] of [[1440,900],[1024,660],[1280,720],[1536,864]]){
  await resize(w,h)
  await single()
  for(const el of [input,by('pt-channel-selector'),by('studio-templates'),by('pt-home-plan'),by('pt-composer-send')])await hit(el)
  await input.fill('复核测试')
  await input.press('Shift+Enter');await page.keyboard.insertText('第二行')
  assert.equal(await input.inputValue(),'复核测试\n第二行')
  await input.dispatchEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,keyCode:229})
  assert.equal(await by('pt-plan-dialog').count(),0)
  await snap('studio-'+w)
  await click('pt-channel-selector');await wait('pt-channel-popover')
  await by('channel-search').fill('没有对应通道-12345')
  await click('channel-reset')
  assert.equal(await by('channel-search').inputValue(),'')
  await close('pt-channel-popover')
  assert.equal(await input.inputValue(),'复核测试\n第二行')
  await click('studio-classic');await wait('bridge-cockpit');await single()
  assert.equal(await input.inputValue(),'复核测试\n第二行')
  await hit(input);await hit(by('br-new'));await hit(by('br-plan'))
  await snap('cockpit-'+w)
  await click('studio-return');await wait('studio')
 }
 await click('studio-help');await wait('sheet-help')
 assert.doesNotMatch(await by('sheet-help').innerText(),/旧版布局|经典界面/)
 await close('sheet-help')
 await by('studio-home').focus()
 await key('Alt+z');await key('Alt+m');await single()
 await send('open-settings');await wait('pref-motion')
 await by('pref-search').fill('经典界面')
 await wait('pref-empty')
 await send('focus-composer')
 await page.waitForFunction(()=>document.activeElement===document.querySelector('#goal'),null,{timeout:6000})
 await send('new-task');await wait('sheet-new');await close('sheet-new')
 assert.equal(await input.inputValue(),'复核测试\n第二行')
 await click('studio-classic');await send('new-task')
 const dialog=page.getByRole('dialog',{name:'新建会话'})
 await dialog.waitFor();await key('Escape');await dialog.waitFor({state:'hidden'})
 await click('studio-return')
 await input.fill('为桌面端新增会话搜索与标签筛选')
 if(mode==='all')await require('./studio-plan.cjs')({app,page,input,q,by,resize,snap,hit})
 await page.evaluate(()=>{localStorage.setItem('ui_night_mode','night');localStorage.setItem('ui_memory_nebula','on')})
 assert.equal(await page.evaluate(()=>window.patter.studioChrome('classic')),false)
 await page.reload()
 await q('.ps-ready[data-ready=yes]').waitFor({timeout:60000})
 await single()
 assert.equal(await q('.p6-shell').getAttribute('data-studio-skin'),'day')
 assert.deepEqual(await app.evaluate(()=>globalThis.__unexpected),[])
}
