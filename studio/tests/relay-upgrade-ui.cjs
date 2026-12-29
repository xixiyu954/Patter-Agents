'use strict'
const { _electron }=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {portableTest,quitPreview}=require('./preview-path.cjs')
const [root,report,only='all']=process.argv.slice(2)
const out=path.resolve(report),projects=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'review-'))
fs.mkdirSync(out,{recursive:true});assert.deepEqual(fs.readdirSync(out),[])
const {dir,executablePath}=portableTest(root,'review')
const result={errors:[],checks:[],failures:[],screens:[]}
async function run(){
 const app=await _electron.launch({executablePath,timeout:70000,args:['--disable-background-networking']})
 let page
 try{
  page=await app.firstWindow({timeout:60000})
  page.on('pageerror',e=>result.errors.push(String(e)))
  page.setDefaultTimeout(11500)
  const profile=await app.evaluate(({app,ipcMain,dialog},projects)=>{
   app.setPath('documents',projects)
   globalThis.forbidden=[];globalThis.dialogs=[]
   for(const k of ['chat:send','ecosystem:fleetLaunch','decompose:preview'])ipcMain._invokeHandlers.set('patter:'+k,()=>{globalThis.forbidden.push(k);throw Error('Unexpected submission')})
   dialog.showOpenDialog=async()=>globalThis.projectChoice?{filePaths:[globalThis.projectChoice]}:{canceled:true,filePaths:[]}
   dialog.showMessageBox=async(...a)=>{
    const d=a.at(-1);globalThis.dialogs.push(d.title)
    return {response:['初始化项目','淅语 · 请复核'].includes(d.title)?0:1}
   }
   return app.getPath('userData')
  },projects)
  assert.equal(profile,path.join(dir,'Preview-Data'))
  const setDir=async name=>{
   const folder=path.join(projects,name)
   fs.mkdirSync(folder)
   await app.evaluate((_,folder)=>{globalThis.projectChoice=folder},folder)
   return folder
  }
  const by=id=>page.getByTestId(id),at=id=>by('relay-'+id),loc=s=>page.locator(s)
  const ready=()=>loc('.rw fieldset[aria-busy=false]').waitFor({timeout:45000})
  const click=async id=>{await at(id).click();await ready()}
  const size=async(w,h)=>{
   await app.evaluate(({BrowserWindow},[w,h])=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(w,h)},[w,h])
   await page.waitForTimeout(250)
  }
  async function shot(name){
   await page.waitForTimeout(200)
   const info=await page.evaluate(()=>({width:innerWidth,height:innerHeight,
    overflow:[...document.querySelectorAll('.rw-journal,.rw-diff-rows,.rw-file-choices,.rw-brief,.rw-pin-item,.jobs942,.u24-trend,.sync942,.lv-body,.bf-scroll,.rw')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3).map(e=>[e.className,e.scrollWidth-e.clientWidth])}))
   await page.screenshot({path:path.join(out,name+'.png')})
   result.screens.push({name,...info})
   if(info.overflow.length)result.failures.push({name,overflow:info.overflow})
  }
  async function test(name,fn){
   if(only!=='all'&&!only.split(',').includes(name))return
   try{await fn();console.log('OK',name);result.checks.push(name)}
   catch(e){
    console.error(name,String(e));result.failures.push({name,error:String(e)})
    await shot('failed-'+name)
    fs.writeFileSync(path.join(out,name+'.txt'),await page.locator('body').innerText())
   }
  }
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await page.evaluate(()=>document.fonts.ready)
  await size(1440,900)
  if(only==='all'||/journal|brief|notes|pins|reader/.test(only)){
   await loc('.br-rail [data-destination=fleet]').first().click()
   await ready();await click('demo');await at('node-N-003').waitFor()
   await test('brief',async()=>{
    await click('tab-handoff');await at('brief').locator('summary').click()
    assert.match(await at('brief').innerText(),/README\.md/)
    await at('brief').scrollIntoViewIfNeeded();await shot('brief')
    await click('brief-open');await at('compare').waitFor()
   })
   await test('journal',async()=>{
    await click('tab-flow');await click('view-time')
    await at('journal-kind').selectOption('approval')
    assert.match(await at('journal').innerText(),/审核确认/)
    await at('journal-kind').selectOption('snapshot')
    await at('journal-search').fill('Codex')
    await at('journal-snap-0').waitFor()
    await at('journal-search').fill('')
    await at('journal').scrollIntoViewIfNeeded();await shot('timeline')
    await size(1030,715);await at('journal-kind').scrollIntoViewIfNeeded();await shot('timeline-small')
    await click('journal-snap-0');await at('compare').waitFor()
   })
   await test('notes',async()=>{
    await click('tab-history');await click('archive-0')
    if(await at('compare').getAttribute('aria-pressed')!=='true')await click('compare')
    await at('line-0').press('Enter');await at('line-note').fill('复核交接文字')
    await click('doc-1');await click('doc-0')
    assert.equal(await at('line-note').inputValue(),'复核交接文字')
    await click('line-save')
    await at('note-0').waitFor()
    const data=await page.evaluate(async()=>(await window.patter.studioDesk({domain:'workbench',action:'status'})).data)
    const actual=fs.realpathSync.native(data.root)
    assert(data.demo&&[profile,projects].some(dir=>actual.startsWith(dir+path.sep)))
    const src=path.join(actual,'README.md'),before=fs.readFileSync(src,'utf8')
    const write=body=>fs.writeFileSync(src,before+'\n'+body+'\n')
    write('检查批量导出')
    await click('source-list');await at('source-file').selectOption('README.md');await click('source-open')
    await at('line-0').click();await at('line-note').fill('确认导出顺序及总行数。')
    write('新内容\n检查批量导出')
    await click('line-save')
    await loc('.rw-diff-review [role=alert]').waitFor()
    assert.equal(await at('line-note').inputValue(),'确认导出顺序及总行数。')
    await at('line-1').click();await click('line-save')
    await loc('[data-location=exact]').waitFor()
    await at('note-0').scrollIntoViewIfNeeded();await shot('review-small')
    await size(1440,900)
    await click('note-remove-0');assert.equal(await at('note-0').count(),0)
    await click('line-undo');await loc('[data-location=exact]').waitFor()
    write('又一处\n新内容\n检查批量导出');await click('source-open')
    await loc('[data-location=moved]').waitFor()
    await at('note-jump-0').click()
    await page.waitForFunction(()=>document.activeElement.dataset.testid==='relay-line-2')
    const stacked=await at('compare-result').evaluate(el=>Array.from(el.children).every((row,i)=>!i||row.offsetTop>=el.children[i-1].offsetTop+el.children[i-1].offsetHeight-1))
    assert(stacked)
    await at('note-0').scrollIntoViewIfNeeded();await shot('review')
    write('其他内容');await click('source-open');await loc('[data-location=stale]').waitFor()
    await click('back-doc');assert.match(await at('note-0').innerText(),/复核交接文字/)
    await click('tab-flow');await click('tab-history');await click('archive-0')
    if(await at('compare').getAttribute('aria-pressed')!=='true')await click('compare')
    assert.match(await at('note-0').innerText(),/复核交接文字/)
    assert(fs.readFileSync(src,'utf8').endsWith('其他内容\n'))
    await click('tab-handoff');await click('freeze')
    await at('reviewed').waitFor()
    assert(await at('confirm').isDisabled())
    await click('artifact-file-0');await at('unchanged').waitFor()
    await click('source-history')
    await at('source-file').selectOption('README.md')
    await click('source-open')
    assert.match(await at('compare-result').innerText(),/其他内容/)
    const lines=await at('compare-result').locator('button').all()
    assert(lines.length>0)
    await shot('frozen')
    await click('tab-handoff');assert(await at('confirm').isDisabled())
    await click('revise')
   })
   await test('reader',async()=>{
    await click('tab-history');await click('archive-0');await at('compare').waitFor()
    await loc('.br-rail [data-destination=home]').first().click()
    await by('studio-tools').click();await by('live-round-30').click()
    await by('jobs-free').waitFor()
    assert.match(await by('jobs-reader').innerText(),/PID/)
    await shot('reader')
    await by('jobs-free').click()
    await by('jobs-free').waitFor({state:'detached'})
    await by('tool-close').click()
    await loc('.br-rail [data-destination=fleet]').first().click()
    await ready();await click('tab-history');await click('archive-0');await at('compare').waitFor()
   })
   await test('pins',async()=>{
    await size(1440,900)
    for(const name of ['样本甲','项目乙']){
     await setDir(name);await click('choose')
     if(await at('allow').isVisible())await click('allow')
     await click('favorites');await click('pin')
     if(name==='样本甲'){
      await click('favorites');await click('start');await click('edit-progress');await click('show-block')
      await at('input-block').fill('等待确认交付数据');await click('block')
     }
    }
    await click('refresh-pin-1')
    assert.match(await at('pin-status-1').innerText(),/接力阻塞/)
    await shot('attention')
    await loc('.br-rail [data-destination=home]').first().click()
    const next=by('project-attention')
    await next.waitFor();assert.match(await next.innerText(),/项目待办/);await next.click();await ready()
    await at('pin-status-1').waitFor()
   })
   await loc('.br-rail [data-destination=home]').first().click()
  }
  if(only==='all'||/usage|jobs|sync/.test(only)){
   await size(1440,900);await by('studio-tools').click()
   const tool=async n=>{await by('live-round-'+n).click();await by('live-panel-'+n).waitFor()}
   await test('usage',async()=>{
    await tool(9);await by('usage24-dashboard').waitFor()
    await by('usage24-hour-23').press('Home');await page.keyboard.press('ArrowRight')
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.testid),'usage24-hour-1')
    await by('usage24-metric-cacheRate').click()
    await by('usage24-source').locator('summary').click()
    await by('usage24-dashboard').scrollIntoViewIfNeeded();await shot('usage')
    // Seed only this disposable test profile, after capturing the real empty state.
    const files=fs.readdirSync(profile,{recursive:true}).filter(f=>path.basename(f)==='patter.db')
    assert.equal(files.length,1)
    const file=fs.realpathSync.native(path.join(profile,files[0]))
    assert(file.startsWith(dir+path.sep))
    const db=new (require('node:sqlite').DatabaseSync)(file)
    try{
     db.exec('PRAGMA busy_timeout=1500;BEGIN IMMEDIATE')
     assert.equal(db.prepare('SELECT count(*) n FROM usage_logs').get().n,0)
     const usage=db.prepare('INSERT INTO usage_logs(id,source,site_name,model,prompt_tokens,completion_tokens,cost_cny,ok,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
     const route=db.prepare('INSERT INTO model_routing_logs(id,tier,selected_model,cache_hit,created_at) VALUES(?,?,?,?,?)')
     const now=Date.now()
     for(let i=0;i<24;i++)for(let j=0;j<i%8+1;j++){
      const when=now-(23-i)*3600000-1800000
      usage.run('sample-'+i+'-'+j,j%2?'chat':'gateway','isolated','test',270+i,33+j,0.02,1,new Date(when).toISOString())
      route.run('route-'+i+'-'+j,'test','local',Number(j%3!==0),when)
     }
     db.exec('COMMIT')
    }finally{db.close()}
    await by('usage24-refresh').click()
    await page.waitForFunction(()=>document.querySelector('[data-testid=usage24-metric-calls] strong')?.innerText==='108')
    assert.match(await by('usage24-metric-cacheRate').innerText(),/%/)
    await by('usage24-hour-23').click()
    await by('usage24-dashboard').scrollIntoViewIfNeeded()
    await shot('usage-fixture')
   })
   await test('jobs',async()=>{
    await tool(30);await by('jobs-start').click()
    await by('jobs-log').locator('tbody tr').first().waitFor()
    await by('jobs-cancel').click()
    await loc('[data-testid=jobs-status][data-status=cancelled]').waitFor()
    await by('jobs-resume').click()
    await loc('[data-testid=jobs-status][data-status=running]').waitFor()
    await size(1030,715);await shot('jobs')
    await by('jobs-cancel').click();await by('jobs-resume').waitFor()
   })
   await test('sync',async()=>{
    await size(1440,900)
    const target=await setDir('清单'),file=path.join(target,'patter-tools.json')
    const sample=JSON.stringify({schema:'patter.tools/1',skills:['---\nname: notes\ndescription: 会议整理\n---\n整理会议记录。'],mcp:['http://127.0.0.1:8777/mcp']})
    fs.writeFileSync(file,sample)
    await tool(8);await by('vault-sync').click();await by('sync-import').click()
    await by('sync-diff').waitFor();assert.match(await by('sync-diff').innerText(),/2 项变更/)
    await by('sync-diff').locator('summary').first().click()
    await by('sync-commit').scrollIntoViewIfNeeded();await shot('sync')
    await by('sync-commit').click();await by('sync-restore').first().click()
    await by('sync-commit').click();await by('sync-diff').waitFor({state:'hidden'})
    await page.waitForFunction(()=>document.querySelector('[data-testid=live-notice]')?.innerText.includes('已恢复'))
    assert.equal(fs.readFileSync(file,'utf8'),sample)
   })
  }
  Object.assign(result,await app.evaluate(()=>({forbidden:globalThis.forbidden,dialogs:globalThis.dialogs})))
  assert.deepEqual(result.forbidden,[]);assert.deepEqual(result.errors,[]);assert.deepEqual(result.failures,[])
 }finally{
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(result,null,2))
  await quitPreview(app,dir)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
