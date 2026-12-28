'use strict'
const assert=require('node:assert/strict')
const {writeFileSync}=require('node:fs')

module.exports=async function startersUI(app,page,input,errors){
 const by=id=>page.getByTestId(id),click=id=>by('starter-'+id).click()
 const shelf=by('sheet-templates')
 const goal=by('starter-goal'),search=by('starter-search'),use=by('starter-apply')
 const open=async()=>{await by('studio-templates').click();await shelf.waitFor()}
 async function resize(w,h){
  await app.evaluate(({BrowserWindow},wh)=>{
   const win=BrowserWindow.getAllWindows()[0]
   win.unmaximize();win.setContentSize(...wh)
  },[w,h])
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(300)
 }
 async function snap(label){
  await page.mouse.move(5,120)
  await page.waitForTimeout(260)
  const broken=await shelf.evaluate(root=>{
   const r=root.getBoundingClientRect()
   const check=[root,...root.querySelectorAll('.sl-library,.sl-options,.sl-stage,.sl-edit,.sl-actions')]
   return {
    clipped:r.left<0||r.top<0||r.bottom>innerHeight+1||r.right>innerWidth+1,
    overflow:check.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className),
    overlap:[...root.querySelectorAll('.sl-field')].some(el=>{
     const field=el.querySelector('textarea'),box=field.getBoundingClientRect()
     return box.bottom>el.getBoundingClientRect().bottom+1||Number.parseFloat(getComputedStyle(field).lineHeight)!==22
    }),
    hiddenButton:[...root.querySelectorAll('button:not([hidden])')].some(el=>{
     if(!el.checkVisibility())return false
     const b=el.getBoundingClientRect()
     return b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1
    })
   }
  })
  assert.deepEqual(broken,{clipped:false,overflow:[],overlap:false,hiddenButton:false})
  // Capture the native renderer surface even when another window covers it.
  const png=await app.evaluate(async({BrowserWindow})=>{
   const win=BrowserWindow.getAllWindows()[0]
   const shot=await win.webContents.capturePage()
   if(shot.isEmpty())throw Error('Empty starter library screenshot')
   return shot.toPNG().toString('base64')
  })
  writeFileSync('build/starters-'+label+'.png',Buffer.from(png,'base64'))
 }
 page.setDefaultTimeout(15000)
 await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:55000})
 await app.evaluate(({ipcMain})=>{
  globalThis._starterCalls=[]
  for(const k of ['chat:send','ecosystem:fleetLaunch','decompose:preview']){
   const key='patter:'+k
   ipcMain._invokeHandlers.set(key,()=>{globalThis._starterCalls.push(key);throw Error('blocked by isolated template test')})
  }
 })
 await resize(1440,900)
 assert.equal(await page.locator('#ideas,[data-seed]').count(),0)
 const original='保留开头。中间。保留结尾。'
 const select=async()=>input.evaluate(el=>{el.focus();el.setSelectionRange(5,8)})
 await input.fill(original);await select();await open()
 assert.ok(await search.evaluate(el=>document.activeElement===el))
 assert.ok(await use.isDisabled())
 assert.equal(await goal.inputValue(),'')
 await search.fill('123不存在')
 await by('starter-empty').waitFor()
 assert.equal(await goal.count(),0)
 await snap('empty');await click('clear')
 await search.press('ArrowDown')
 assert.equal(await by('starter-dev').getAttribute('aria-pressed'),'true')
 await search.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,keyCode:229})
 assert.ok(await search.evaluate(el=>document.activeElement===el))
 await search.fill('ＢＵＧ')
 await search.press('Enter')
 await page.locator('[data-testid=starter-goal]:focus').waitFor()
 assert.equal(await by('starter-fix').getAttribute('aria-pressed'),'true')
 assert.ok(await goal.evaluate(el=>document.activeElement===el))
 const issue='排查导出后窗口无响应的问题。'
 await goal.fill(issue)
 await by('starter-delivery').fill('记录重现条件和耗时。\n给出修复与回归用例。')
 await by('starter-notes').fill('保留已有导出文件。')
 await snap('edit')
 await search.fill('')
 await click('video');await click('example')
 assert.match(await goal.inputValue(),/短片/)
 await click('fix')
 assert.equal(await goal.inputValue(),issue)
 assert.equal(await input.inputValue(),original)
 await page.keyboard.press('Escape')
 await shelf.waitFor({state:'hidden'})
 assert.equal(await input.inputValue(),original)
 await select();await open()
 assert.equal(await goal.inputValue(),issue)
 const text=issue+'\n记录重现条件和耗时。\n给出修复与回归用例。\n保留已有导出文件。'
 const expected='保留开头。'+text+'保留结尾。'
 await click('preview')
 assert.equal(await by('starter-preview-text').textContent(),expected)
 assert.equal(await by('starter-preview-text').locator('mark').textContent(),text)
 await snap('preview')
 await click('apply');await shelf.waitFor({state:'hidden'})
 assert.equal(await input.inputValue(),expected)
 await input.press('Control+z')
 assert.equal(await input.inputValue(),original)
 await page.waitForFunction(()=>{const el=document.querySelector('#goal');return el.selectionStart===5&&el.selectionEnd===8})
 await by('studio-theme').click()
 await resize(1024,660);await open()
 assert.equal(await goal.inputValue(),'')
 await click('video')
 assert.match(await goal.inputValue(),/短片/)
 await snap('compact')
 await click('cancel');await shelf.waitFor({state:'hidden'})
 assert.equal(await input.inputValue(),original)
 assert.deepEqual(await app.evaluate(()=>globalThis._starterCalls),[])
 assert.deepEqual(errors,[])
 console.log('PASS starter library, four starters removed from home, keyboard/IME, explicit example, isolated edits, preview, exact selection, cancel, undo and no dispatch')
}
