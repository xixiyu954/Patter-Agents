'use strict'
// node tests/guard-ui-r2.cjs <portable directory> <evidence directory>
const {_electron}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const [input,output]=process.argv.slice(2)
assert.ok(input&&output,'Expected a portable build and an evidence directory')
const source=path.resolve(/Patter-Studio\.exe$/i.test(input)?path.dirname(input):input)
const out=path.resolve(output)
assert.ok(fs.existsSync(path.join(source,'Patter-Studio.exe')))
fs.mkdirSync(out,{recursive:true})
fs.mkdirSync('build',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('build/guard-ui-r2-'))
assert.ok(!dir.startsWith(source+path.sep))
fs.cpSync(source,dir,{recursive:true,filter:f=>!/^(preview-data|patter-data|patter-data\.json)$/i.test(path.basename(f))})
const owned=path.join(dir,'Preview-Data')
const report={passed:false,checks:[],errors:[],media:[]}
const mark=s=>{report.checks.push(s);console.log(s)}

async function run(){
 let app,page,isolated=false
 try{
  app=await _electron.launch({executablePath:path.join(dir,'Patter-Studio.exe'),timeout:95000})
  page=await app.firstWindow({timeout:85000})
  page.on('pageerror',e=>report.errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.route(/^https?:\/\//,route=>route.abort())
  const profile=await app.evaluate(({app})=>app.getPath('userData'))
  assert.equal(path.resolve(profile),owned,'The launched app must own its throwaway profile')
  isolated=true
  const q=s=>page.locator(s),by=id=>page.getByTestId(id),go=id=>by(id).click()
  const goal=q('#goal'),chat=q('.br-composer textarea')
  const shot=async name=>{
   await page.mouse.move(8,8)
   await page.waitForTimeout(260)
   await page.screenshot({path:path.join(out,name+'.png')})
   report.media.push(name+'.png')
  }
  await app.evaluate(({BrowserWindow,ipcMain})=>{
   const win=BrowserWindow.getAllWindows()[0]
   win.unmaximize();win.setContentSize(1440,900);win.show();win.focus()
   const handlers=ipcMain._invokeHandlers
   const state=globalThis.__guardR2={blocked:[],calls:0,ids:[],rejected:0,hold:false,waiting:[]}
   for(const name of ['patter:chat:send','patter:ecosystem:fleetLaunch','patter:decompose:preview']){
    if(!handlers.has(name))throw Error('Missing execution handler '+name)
    handlers.set(name,()=>{state.blocked.push(name);throw Error('Dispatch forbidden during composer test')})
   }
   const key='patter:chat:createConv',create=handlers.get(key)
   if(!create)throw Error('Missing conversation handler')
   handlers.set(key,async(...args)=>{
    state.calls++
    // A manual gate holds both clicks in the same pending interval. Successful
    // retries use the real handler and the isolated local database.
    if(state.hold){
     await new Promise(resolve=>state.waiting.push(resolve))
     state.rejected++
     throw Error('R2 测试：模拟新建延迟失败')
    }
    const row=await create(...args)
    if(!row?.id)throw Error('Conversation was not created')
    state.ids.push(row.id)
    return row
   })
  })
  const counts=()=>app.evaluate(()=>{
   const s=globalThis.__guardR2
   return {calls:s.calls,created:s.ids.length,distinct:new Set(s.ids).size,
    rejected:s.rejected,pending:s.waiting.length,blocked:s.blocked}
  })
  await q('.ps-ready[data-ready=yes]').waitFor({timeout:85000})
  await page.evaluate(()=>document.fonts.ready)
  const original='请保留这段原稿。\n还有第二行。'
  const file={name:'摘录.md',mimeType:'text/markdown',buffer:Buffer.from('第一行\r\n第二行\r\n','utf8')}
  await goal.fill(original)
  await goal.evaluate(el=>{el.focus();el.setSelectionRange(3,3)})
  const chooser=page.waitForEvent('filechooser')
  await go('local-files')
  await (await chooser).setFiles(file)
  await by('local-file-preview').waitFor()
  assert.equal(await goal.inputValue(),original,'Preview cannot alter the draft')
  await go('local-file-apply')
  await by('local-file-remove').waitFor()
  const text=await goal.inputValue()
  assert.equal(text,original.slice(0,3)+'\n\n【文件 · 摘录.md】\n第一行\n第二行\n\n【文件结束】\n\n'+original.slice(3))
  await shot('studio-attachment')
  for(const [id,field] of [['studio-classic',chat],['studio-return',goal],['studio-classic',chat]]){
   await go(id);await field.waitFor()
   await by('local-file-remove').waitFor()
   assert.equal(await by('local-file-status').innerText(),file.name)
   assert.equal(await field.inputValue(),text,'No duplicates while switching the view')
  }
  await shot('cockpit-attachment')
  await chat.fill(text+'补')
  await go('local-file-remove')
  await by('local-files').waitFor()
  assert.equal(await chat.inputValue(),original+'补')
  await go('studio-return');await goal.waitFor()
  assert.equal(await goal.inputValue(),original+'补')
  assert.equal(await by('local-file-remove').count(),0)
  mark('Windows CRLF excerpt survives view switches once; undo preserves the original and later edits')

  async function newConversation(entry,field,label,expected,tag){
   const before=await counts(),draft=await field.inputValue()
   assert.ok(draft)
   await app.evaluate(()=>{globalThis.__guardR2.hold=true})
   await entry.click()
   const dialog=q('dialog[open]')
   const action=dialog.getByRole('button',{name:label,exact:true})
   await action.waitFor()
   await action.dblclick({delay:35})
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('dialog[open] button:disabled'))
     .some(el=>/正在新建/.test(el.innerText)))
   assert.equal(await field.inputValue(),draft)
   await shot(tag+'-pending')
   const pending=await counts()
   assert.equal(pending.calls,before.calls+1,'A double click must start one IPC')
   assert.equal(pending.pending,1)
   assert.equal(pending.created,before.created)
   await app.evaluate(()=>{
    const state=globalThis.__guardR2
    state.hold=false
    for(const release of state.waiting.splice(0))release()
   })
   await action.waitFor()
   assert.ok(await action.isEnabled())
   assert.equal(await field.inputValue(),draft,'Failure must preserve the unsent draft')
   const failed=await counts()
   assert.equal(failed.rejected,before.rejected+1)
   assert.equal(failed.created,before.created)
   assert.equal(failed.calls,before.calls+1)
   await shot(tag+'-failure')
   await action.click()
   await dialog.waitFor({state:'hidden'})
   const active=q('#goal:visible, .br-composer textarea:visible')
   await active.waitFor()
   assert.equal(await active.inputValue(),expected)
   await shot(tag+'-created')
   const after=await counts()
   assert.equal(after.calls,before.calls+2,'Exactly one real retry')
   assert.equal(after.created,before.created+1)
   assert.equal(after.created,after.distinct)
   assert.equal(after.pending,0)
   assert.deepEqual(after.blocked,[])
   mark(tag+' double click made one failed request; retry created one conversation with the intended draft')
  }
  await newConversation(q('#blank'),goal,'确认新建','','studio-blank')
  if(await goal.isVisible())await go('studio-classic')
  await chat.waitFor()
  assert.equal(await chat.inputValue(),'')
  const carry='保留这条新草稿。\n不会发送。'
  await chat.fill(carry)
  await newConversation(by('br-new'),chat,'保留并新建',carry,'cockpit-carry')
  if(await chat.isVisible())await go('studio-return')
  await goal.waitFor()
  assert.equal(await goal.inputValue(),carry)
  report.ipc=await counts()
  assert.deepEqual(report.ipc,{calls:4,created:2,distinct:2,rejected:2,pending:0,blocked:[]})
  assert.deepEqual(report.errors,[])
  report.passed=true
 }catch(error){
  report.failure=String(error)
  if(page&&isolated)await page.screenshot({path:path.join(out,'interrupted.png')}).catch(()=>{})
  throw error
 }finally{
  if(app){
   await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
   await app.close().catch(()=>{})
  }
  fs.writeFileSync(path.join(out,'guard.json'),JSON.stringify(report,null,2))
 }
}
run().then(()=>console.log('PASS')).catch(error=>{console.error(error);process.exitCode=1})
