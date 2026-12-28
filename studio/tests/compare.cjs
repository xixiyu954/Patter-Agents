'use strict'
// All runs use the program's Windows executable. A new profile isolates each run.
const { _electron }=require('playwright'), path=require('node:path'), fs=require('node:fs')
const assert=require('node:assert/strict')
const [root,label='after',dest='build/comparisons',study]=process.argv.slice(2)
const out=path.resolve(dest),build=path.resolve('build')
fs.mkdirSync(build,{recursive:true});fs.mkdirSync(out,{recursive:true})
const dir=fs.mkdtempSync(path.join(build,'screen-'))
const draft='整理春季影像项目的素材清单\n\n按拍摄日期归档，标出缺少授权的片段。交付一份可编辑的剪辑表，保留原始文件。'
const files=[]
async function run(){
 const packaged=!!root
 fs.cpSync(path.resolve(root||'build/Patter-Preview'),dir,{recursive:true,filter:f=>path.basename(f)!=='Preview-Data'})
 const executablePath=path.join(dir,packaged?'Patter-Studio.exe':'Patter-Preview.exe')
 const app=await _electron.launch({executablePath,timeout:60000})
 try {
  const page=await app.firstWindow({timeout:50000}), errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.setDefaultTimeout(9000)
  const test=id=>page.getByTestId(id),go=id=>test(id).click(),view=s=>page.locator(s)
  const size=async(w=1440,h=900)=>{
    await app.evaluate(({BrowserWindow},wh)=>{const b=BrowserWindow.getAllWindows()[0];b.unmaximize();b.setContentSize(...wh)},[w,h])
    await page.waitForTimeout(290)
    assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight]),[w,h])
  }
  const paths=await app.evaluate(({app,ipcMain})=>{
    for(const k of ['chat:send','ecosystem:fleetLaunch'])ipcMain._invokeHandlers.set('patter:'+k,()=>{throw Error('test forbids dispatch')})
    return [app.getPath('userData'),app.getVersion()]
  })
  assert.equal(paths[0],path.join(dir,'Preview-Data'))
  const snap=async(name,prototype=false)=>{
    await page.mouse.move(2,4)
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(380)
    const record=await page.evaluate(()=>({size:[innerWidth,innerHeight],text:document.querySelector('#goal,.br-composer textarea')?.value??'',overflow:[...document.querySelectorAll('.br-column,.br-rail,.br-inspector,.br-cockpit,.tx-wrap,.tx-split,.tx-list,.tx-details,.tx-frame,.ps>.paper,.wk-grid,.wk-write,.tools,.ps header,.tx-top')].filter(el=>el.offsetWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.scrollWidth,el.clientWidth])}))
    const file=(prototype?'study':label)+'-'+name+'.png'
    const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'))
    fs.writeFileSync(path.join(out,file),Buffer.from(png,'base64'))
    console.log(file,JSON.stringify(record.overflow));files.push({file,...record})
    if(study&&!prototype&&['home','cockpit','cabin'].includes(name)){
     const css=await page.addStyleTag({path:study});await snap(name,true);await css.evaluate(e=>e.remove())
    }
  }
  await view('.ps-ready[data-ready=yes]').waitFor({timeout:65000});await size()
  if(process.env.PATTER_PROFILES==='1'){
    await go('studio-agents')
    await view('.bc-row').first().waitFor()
    await page.mouse.move(1,1)
    await page.evaluate(()=>document.fonts.ready)
    const rows=view('.bc-row'),block=view('.bc-profile')
    assert.equal(await rows.count(),24)
    for(const mode of ['day','night']){
     if(mode==='night'){await go('br-theme');await page.waitForTimeout(360)}
     for(let i=0;i<24;i++){
       const row=rows.nth(i),title=await row.locator('.bc-label b').innerText()
       await row.evaluate(el=>el.click())
       await block.getByText(title,{exact:true}).first().waitFor()
       await block.evaluate(el=>Promise.all([...el.querySelectorAll('img')].map(img=>img.decode())))
       await block.screenshot({path:path.join(out,label+'-'+mode+'-'+i+'.png'),animations:'disabled'})
     }
     console.log(paths[1],mode,24,'agent profiles verified')
    }
    assert.deepEqual(errors,[])
    return
  }
  await snap('empty')
  await view('#goal').fill(draft);await view('#goal').blur()
  await snap('home')
  await go('studio-classic');await view('.br-composer').waitFor()
  assert.equal(await view('.br-composer textarea').inputValue(),draft)
  await snap('cockpit')
  await go('studio-return');await view('#goal').waitFor()
  await go('studio-cabin');await test('tx-search').waitFor()
  await snap('cabin')
  await go('tx-history');await view('.tx-history').first().waitFor();await snap('records')
  await go('studio-home');await view('#goal').waitFor()
  await go('studio-templates');await test('starter-search').waitFor();await snap('templates')
  await page.keyboard.press('Escape');await view('#goal').waitFor()
  await page.keyboard.press('Control+k');await test('command-search').waitFor();await snap('command')
  await page.keyboard.press('Escape')
  await go('studio-theme');await snap('night')
  await go('studio-theme');await size(1024,660);await snap('compact')
  await size();
  await go('pt-channel-selector')
  await test('channel-result').first().waitFor();await snap('channels')
  await go('channel-close')
  await go('studio-agents');await view('.bc-row').first().waitFor()
  await page.waitForTimeout(400)
  const agents=await view('.bc-row .bc-label b').allTextContents()
  assert.equal(agents.length,24)
  fs.writeFileSync(path.join(out,label+'-agents.json'),JSON.stringify(agents))
  for(const [part,i] of [['agents',0],['agents-2',8],['agents-3',16]]){
   await view('.bc-row').nth(i).evaluate(el=>{el.click();el.parentNode.scrollTop+=el.getBoundingClientRect().top-el.parentNode.getBoundingClientRect().top})
   await snap(part)
  }
  if(label!=='before'){
   const marks=[]
   for(let i=0;i<24;i++){
    await view('.bc-row').nth(i).evaluate(el=>el.click())
    await page.waitForTimeout(55)
    const item=await view('.bc-profile .dt-mark').first().evaluate(async el=>{
     const images=Array.from(el.querySelectorAll('img'))
     await Promise.all(images.map(im=>im.decode()))
     return {brand:el.dataset.brand,kind:el.dataset.kind,images:images.map(im=>[im.naturalWidth,im.naturalHeight])}
    })
    marks.push({agent:agents[i],...item})
   }
   fs.writeFileSync(path.join(out,label+'-marks.json'),JSON.stringify(marks,null,2))
   assert.equal(marks.filter(m=>m.kind!=='type').length,13)
  }
  await go('br-theme')
  await view('.bc-row').first().evaluate(el=>{el.click();el.parentNode.scrollTop=0});await snap('agents-dark')
  await go('br-theme');await go('studio-return');await view('#goal').waitFor()
  await go('studio-fleet');await view('[data-view=fleet]').waitFor();await snap('fleet')
  await go('br-settings');await view('[data-view=settings]').waitFor();await snap('settings')
  assert.deepEqual(errors,[])
  fs.writeFileSync(path.join(out,label+'.json'),JSON.stringify({version:paths[1],files},null,2))
  if(label==='after')assert.deepEqual(files.flatMap(f=>f.overflow),[])
 } finally {await app.evaluate(({app})=>app.quit()).catch(()=>{});await app.close().catch(()=>{})}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(dir.startsWith(path.join(build,'screen-')))fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})})
