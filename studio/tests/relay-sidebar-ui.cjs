'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const { _electron }=require('playwright')
const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3])
fs.mkdirSync(out,{recursive:true})
assert.ok(fs.existsSync(path.join(root,'resources/app.asar')))
assert.ok(!fs.existsSync(path.join(root,'resources/relay/RelayWorkbench.exe')),'No second interactive application')
const {dir:temp,executablePath}=require('./preview-path.cjs').portableTest(root,'relay-ui')
// The application itself is under the source checkout. Both kinds of projects
// must be outside that Git tree, including the Documents fallback for examples.
const tempBase=fs.realpathSync.native(require('node:os').tmpdir())
const projects=fs.mkdtempSync(path.join(tempBase,'patter-relay-ui-'))
const identity=fs.lstatSync(projects,{bigint:true})
process.once('exit',()=>{
 const stat=fs.lstatSync(projects,{bigint:true})
 assert.ok(!stat.isSymbolicLink()&&stat.isDirectory()&&identity.dev===stat.dev&&identity.ino===stat.ino)
 assert.equal(path.dirname(fs.realpathSync.native(projects)),tempBase)
 fs.rmSync(projects,{recursive:true,maxRetries:4,retryDelay:200})
})
const errors=[]
const result={passed:false,errors,steps:[],sizes:[],temp}
async function test(){
 const app=await _electron.launch({executablePath,timeout:70000,args:['--disable-background-networking']})
 let page
 try{
  page=await app.firstWindow({timeout:60000})
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message.slice(0,300)))
  const profile=await app.evaluate(({app})=>app.getPath('userData'))
  await app.evaluate(({app},dir)=>app.setPath('documents',dir),projects)
  assert.equal(fs.realpathSync(profile),fs.realpathSync(path.join(temp,'Preview-Data')))
  const size=async(w,h)=>{
   await app.evaluate(({BrowserWindow},[w,h])=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(w,h)},[w,h])
   await page.waitForTimeout(280)
  }
  const action=async label=>{console.log(label);result.steps.push(label)}
  const by=id=>page.getByTestId('relay-'+id)
  const ready=async()=>{
   await page.locator('.rw fieldset[aria-busy=false]').waitFor({timeout:45000})
   if(await page.locator('.rw [role=alert]').count())throw Error(await page.locator('.rw [role=alert]').innerText())
  }
  const click=async id=>{await by(id).click();await ready()}
  const fill=(id,value)=>by('input-'+id).fill(value)
  await size(1440,900)
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:60000})
  await page.evaluate(()=>document.fonts.ready)
  const entry=page.getByTestId('nav-project-relay')
  const press=key=>page.keyboard.press(key)
  const shotPage=async name=>{
   await page.waitForTimeout(280)
   const d=await page.locator('#agent-hud-surface').evaluate(s=>{
    const targets=[s,...s.querySelectorAll('.hud-body,.hud-tabs,.rw,.rw-nav,.rw-node,.rw-project,.rw-actions,.rw-meta')]
    return {width:s.clientWidth,height:s.clientHeight,overflow:Math.max(...targets.map(n=>n.scrollWidth-n.clientWidth))}
   })
   result.sizes.push({name,...d})
   const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'))
   fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png,'base64'))
   assert.ok(d.overflow<=2,'overflow '+name+' '+d.overflow)
   assert.equal(await entry.getAttribute('aria-current'),'page')
   assert.equal(await page.locator('dialog[open]').count(),0)
  }
  const outer=async id=>page.locator('#agent-hud-surface [data-tab='+id+']').click()
  await page.locator('#goal').fill('工作室尚未保存的草稿')
  await entry.click()
  await ready()
  await shotPage('01-welcome')
  await click('demo')
  await shotPage('02-project')
  await click('tab-messages')
  await fill('message','核对交付材料和错误处理')
  await shotPage('03-inbox')
  await click('tab-handoff')
  await shotPage('04-handoff')
  await click('tab-history')
  await click('archive-0')
  await click('compare')
  await shotPage('05-history')
  await click('tab-memory')
  await shotPage('06-memory')
  for(const tab of ['sessions','usage','requests','overview']){
   await outer(tab)
   await shotPage('07-'+tab)
  }
  await page.locator('button.hud-stat').first().click()
  assert.equal(await page.getByTestId('agent-hud-filter').inputValue(),'running')
  await outer('workbench')
  await ready()
  await click('tab-memory')
  await press('Control+f')
  assert.equal(await by('find-memory').evaluate(el=>document.activeElement===el),true)
  await by('find-memory').fill('项目')
  await press('Escape')
  assert.equal(await by('find-memory').inputValue(),'')
  await click('tab-messages')
  assert.equal(await by('input-message').inputValue(),'核对交付材料和错误处理')
  await press('Alt+ArrowLeft')
  await page.locator('#goal').waitFor()
  assert.equal(await page.locator('#goal').inputValue(),'工作室尚未保存的草稿')
  await press('Control+6')
  await ready()
  await click('tab-messages')
  assert.equal(await by('input-message').inputValue(),'核对交付材料和错误处理')
  await press('Control+b')
  await size(1030,715)
  await click('tab-flow')
  await shotPage('08-small')
  await page.getByTestId('studio-theme').click()
  await shotPage('09-night')
  await page.getByTestId('studio-theme').click()
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.5))
  await shotPage('10-zoom')
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1))
  await press('Control+b')
  await size(1440,900)
  await page.getByTestId('studio-classic').first().click()
  await page.getByTestId('bridge-cockpit').waitFor()
  await entry.click()
  await ready()
  await click('tab-messages')
  assert.equal(await by('input-message').inputValue(),'核对交付材料和错误处理')
  await press('Alt+ArrowLeft')
  await page.getByTestId('bridge-cockpit').waitFor()
  await action('Full page navigation, active rail, studio/relay drafts, cockpit back and accessible zoom verified')
  assert.deepEqual(errors,[])
  result.passed=true
 }catch(e){
  if(page)await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{})
  throw e
 }finally{
  fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(result,null,2))
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
test().then(()=>console.log('PASS packaged UI')).catch(e=>{console.error(e);process.exitCode=1})
