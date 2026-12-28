'use strict'
const assert=require('node:assert/strict')
module.exports=async function workbench(mode,app,page,dir,errors){
 const by=name=>page.getByTestId(name)
 const click=name=>by(name).click()
 const invoke=async (round,action,params={})=>{
  const result=await page.evaluate(p=>window.patter.studioDesk(p),{...params,domain:'live',round,action,repo:''})
  if(!result?.ok)throw Error(result?.error||'empty result')
  return result.data
 }
 const snap=async label=>{await page.mouse.move(6,6);await page.waitForTimeout(230);await page.screenshot({path:'build/live-'+label+'.png'})}
 const size=async(w,h)=>{await app.evaluate(({BrowserWindow},wh)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(...wh)},[w,h]);await page.waitForTimeout(320)}
 const open=async round=>{
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
  if(!await by('sheet-tools').isVisible())await click('studio-tools')
  if(!await by('live-panel-'+round).isVisible()){
   await by('tool-search').fill('')
   await click(round===0?'tool-home':'live-round-'+round)
  }
  await by('live-panel-'+round).waitFor()
 }
 await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
 await size(1440,900)
 await app.evaluate(({ipcMain})=>{
  globalThis.__liveCalls=[]
  for(const name of ['patter:chat:send','patter:ecosystem:fleetLaunch','patter:decompose:preview']){
   if(!ipcMain._invokeHandlers.has(name))throw Error('missing IPC '+name)
   ipcMain._invokeHandlers.set(name,()=>{globalThis.__liveCalls.push(name);throw Error('Unexpected dispatch')})
  }
 })
 if(mode==='media'){
  await app.evaluate(({app,dialog})=>{
   if(!app.commandLine.hasSwitch('use-fake-device-for-media-stream'))throw Error('No synthetic device')
   const orig=dialog.showMessageBox.bind(dialog)
   dialog.showMessageBox=(win,o)=>o?.title==='语音输入'&&o?.buttons?.[1]==='允许本次录音'?Promise.resolve({response:1}):orig(win,o)
  })
 }
 const kit={app,page,dir,open,by,invoke,assert,snap,size}
 if(mode==='live')await verify(kit)
 else if(mode==='layout')await layout(kit)
 else await require('./'+mode+'-ui.cjs')(kit)
 assert.deepEqual(await app.evaluate(()=>globalThis.__liveCalls),[])
 assert.deepEqual(errors,[])
 console.log('PASS '+mode+' · desktop integration, no unexpected dispatch')
}
async function verify({app,page,by,invoke,open,snap,size}){
 const click=n=>by(n).click()
 const field=page.locator('#goal').first()
 await field.fill('新版目标')
 await click('studio-desk')
 await by('memo-new').fill('上一次记录')
 await click('memo-save');await click('memo-edit')
 await by('memo-new').fill('第二次修订')
 await click('memo-save')
 await page.locator('article').getByText('第二次修订',{exact:true}).waitFor()
 await by('memo-filter').fill('上一次')
 await by('empty-library').waitFor()
 await page.keyboard.press('Escape')
 await click('studio-tools')
 await by('live-panel-0').waitFor({timeout:3800})
 await snap('overview')
 await by('route-4').click()
 await by('live-panel-4').waitFor()
 await by('tool-home').click()
 await by('live-panel-0').waitFor()
 await by('tool-search').fill('Ollama')
 await by('tool-search').press('Enter')
 await by('live-panel-17').waitFor()
 await by('tool-close').click()
 await page.keyboard.press('Control+k')
 await by('command-search').fill('构建检查');await page.keyboard.press('Enter')
 await by('live-panel-22').waitFor()
 await page.getByText('暂无评测，请先完成一次结果对照').waitFor()
 await open(12)
 await click('tool-pin')
 await by('eval-name').fill('上线说明校对')
 await by('case-name-0').fill('开放日期')
 await by('expected-0').fill('6 月 1 日')
 await by('before-0').fill('开放时间待定')
 await by('after-0').fill('6 月 1 日开放新版测试')
 await click('eval-run')
 await by('eval-verdict').getByText('全部通过').waitFor()
 await snap('compare')
 await open(9);await by('usage-amount').fill('12.35');await click('usage-save');await by('live-notice').waitFor()
 assert.equal((await invoke(9,'state')).amount,12.35)
 await open(16);await page.getByText('本机检查通过',{exact:true}).waitFor()
 await snap('health')
 await open(22);await page.getByText('本机检查通过',{exact:true}).waitFor()
 await snap('freeze')
 await open(21);await by('watch-stats').waitFor();await click('watch-start')
 await by('watch-pause').waitFor();await page.waitForTimeout(1120);await click('watch-pause')
 await page.getByText('已暂停',{exact:true}).waitFor()
 await click('tool-theme');await snap('watch')
 await click('watch-pause');await page.getByText('运行中',{exact:true}).waitFor()
 await click('watch-stop');await page.getByText('已取消',{exact:true}).waitFor()
 if(process.env.PATTER_LONG_TEST==='1'){
  const [latest]=await invoke(12,'history')
  const kept=await invoke(12,'read',{id:latest.id})
  const t=Date.now()
  await invoke(21,'start',{mb:32,seconds:60})
  assert.equal((await invoke(22,'check')).ready,false,'active load blocks the release check')
  let state
  do{
   await page.waitForTimeout(800)
   state=await invoke(21,'state')
  }while(state.active&&Date.now()-t<115000)
  assert.equal(state.job.status,'complete')
  assert.equal(state.job.cycles,480)
  assert.equal(state.job.mb,32)
  assert.ok(state.samples.length>=25)
  assert.deepEqual(await invoke(12,'read',{id:latest.id}),kept)
  assert.equal((await invoke(22,'check')).ready,true)
  console.log('PASS 21 full 32 MiB run, 480 cycles in',Date.now()-t,'ms,',state.samples.length,'samples, evaluation unchanged and release gate restored')
 }
 await click('tool-theme')
 await open(12);await click('eval-open')
 await by('after-0').fill('7 月开放')
 await click('eval-run');await by('eval-verdict').getByText('仍需复核').waitFor()
 await open(22)
 await page.getByText(/0 \/ 1 通过/).waitFor()
 await open(12);await by('eval-delete').first().click();await click('eval-confirm')
 await page.waitForFunction(()=>document.querySelectorAll('[data-testid=eval-open]').length===1)
 await click('eval-open')
 await by('eval-verdict').getByText('把结论插入草稿').click()
 await by('sheet-tools').waitFor({state:'detached'})
 assert.match(await field.inputValue(),/上线说明校对/)
 await field.press('Control+z')
 assert.equal(await field.inputValue(),'新版目标')
 await page.reload();await open(12)
 assert.equal(await by('tool-pin').getAttribute('aria-pressed'),'true')
 await by('eval-open').waitFor()
 await by('tool-search').fill('内存');await by('tool-search').press('Enter')
 await by('live-panel-21').waitFor()
 await page.keyboard.press('Escape')
 assert.equal((await invoke(21,'state')).active,false)
 await assert.rejects(invoke(123,'run'))
}
async function layout({page,open,by,size,snap}){
 const ids=[0,4,7,8,9,10,11,12,14,15,16,17,18,19,20,21,22,23,24,25,26]
 const failures=[]
 for(const [w,h] of [[1440,900],[1024,660],[1280,720],[1536,864]]){
  await size(w,h);await open(4)
  for(const theme of ['day','night']){
   if(!await page.locator('.ps.'+theme).count())await by('tool-theme').click()
   await page.locator('.ps.'+theme).waitFor()
  for(const id of ids){
   await open(id)
   await page.waitForTimeout(210)
   const bad=await page.locator('.ps-tools').evaluate(el=>{
    const q=s=>el.querySelector(s)
    const parts=[el,q('.lv-stage'),q('.lv-index-pane'),q('.lv-body'),q('.live-pane')]
    const errors=parts.filter(x=>!x||x.scrollWidth>x.clientWidth+3).map(x=>x?.className||'missing')
    const r=el.getBoundingClientRect()
    if(q('[data-testid=live-panel-0]')&&q('nav').scrollTop>1)errors.push('overview scroll')
    if(r.x<0||r.y<0||r.right>innerWidth+1||r.bottom>innerHeight+1)errors.push('outside screen')
    if(q('.pz [role=alert]'))errors.push(q('.pz [role=alert]').innerText);if(q('.live-pane')?.innerText.includes('这项工具暂时无法显示'))errors.push('render error')
    return errors
   })
   if(bad.length)failures.push({w,theme,id,bad})
   if(w===1440&&theme==='day'||w===1024&&theme==='night')await snap('layout-'+id+'-'+w)
   if(w===1440&&theme==='night'&&id===0)await snap('overview-night')
   }
  }
 }
 assert.deepEqual(failures,[])
 console.log('Checked 168 combinations of 21 panels, 4 sizes and 2 themes')
}
