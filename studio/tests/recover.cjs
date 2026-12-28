'use strict'
// Simulate the main process exiting after initial approval and before any
// worktree grant. This fixture is an isolated copy with the dummy executor.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {_electron}=require('playwright')
module.exports=async function recover(app,page,input,dir,executablePath){
 const root=fs.realpathSync(dir)
 assert.equal(path.dirname(root),fs.realpathSync('build'))
 assert.match(path.basename(root),/^ui-sandbox-[a-z0-9]{6}$/i)
 assert.equal(executablePath,path.join(root,'Patter-Studio.exe'))
 const folder=path.join(root,'recovery-test')
 fs.mkdirSync(folder)
 const git=(...args)=>execFileSync('git',args,{cwd:folder,encoding:'utf8',windowsHide:true}).trim()
 git('init','--quiet','-b','main')
 fs.writeFileSync(path.join(folder,'fixture.js'),'module.exports = 0\n')
 git('add','fixture.js')
 git('-c','user.name=Test','-c','user.email=test@localhost','-c','commit.gpgsign=false','commit','--quiet','-m','Sample')
 const calls=instance=>instance.evaluate(()=>{
  const {calls,runner}=globalThis.__ptTestFleet
  if(!runner.options.executorBridge.executeWorkerTask.toString().includes('Local fixture'))throw Error('missing local executor')
  return calls.length
 })
 const ready=p=>p.locator('.ps-ready[data-ready=yes]').waitFor({timeout:50000})
 await ready(page)
 assert.equal(await calls(app),0)
 const by=n=>page.getByTestId(n)
 await input.fill('恢复测试 · 只保存本地分工')
 await by('pt-home-plan').click()
 await by('open-flows').click()
 await by('flow-save').click()
 await by('flow-load').first().waitFor()
 await page.keyboard.press('Escape')
 await by('pt-plan-transfer').click()
 const modal=by('p6-fleet-launch-modal')
 await modal.locator('[placeholder^="选择 Git 仓库"]').fill(folder)
 await modal.getByRole('button',{name:'全用 Codex',exact:true}).click()
 await by('p6-confirm-launch-fleet').click()
 const approve=page.getByRole('button',{name:'批准执行',exact:true}).first()
 await approve.waitFor()
 const read=()=>approve.evaluate(el=>{let p=el;while(p&&!p.innerText.includes('拒绝本次'))p=p.parentElement;return p?.parentElement?.innerText||''})
 const initial=await read()
 assert.match(initial,/启动 分工舰队/);assert.ok(initial.includes(folder))
 const peek=p=>p.evaluate(async()=>(await window.patter.studioDesk({domain:'review',action:'peek'}))?.data?.pending)
 assert.equal(await peek(page),true)
 await approve.click()
 await page.getByText(/创建隔离 Worktree/).first().waitFor()
 assert.equal(await calls(app),0)
 const clean=()=>{
  assert.equal((git('worktree','list','--porcelain').match(/^worktree /gm)||[]).length,1)
  assert.equal(git('status','--porcelain'),'')
 }
 clean()
 // On Windows Playwright may return a launcher PID. Exit only from the
 // identified isolated main process itself, without touching any other PID.
 const identity=await app.evaluate(({app})=>[process.execPath,app.getPath('userData')])
 assert.deepEqual(identity,[executablePath,path.join(root,'Preview-Data')])
 const closed=app.waitForEvent('close',{timeout:20000})
 const scheduled=await app.evaluate(({app},identity)=>{
  if(process.execPath!==identity[0]||app.getPath('userData')!==identity[1]||!globalThis.__ptTestFleet)throw Error('Wrong fixture')
  setTimeout(()=>process.exit(23),150)
  return true
 },identity)
 assert.equal(scheduled,true)
 await closed
 await new Promise(resolve=>setTimeout(resolve,1300))
 const reopened=await _electron.launch({executablePath,args:process.env.PATTER_TEST_SOFTWARE==='1'?['--disable-gpu']:[],timeout:50000})
 try{
  const w=await reopened.firstWindow({timeout:45000})
  w.setDefaultTimeout(14000)
  await ready(w)
  assert.equal(await calls(reopened),0)
  assert.equal(await peek(w),true)
  await w.getByTestId('review-recovery').waitFor({timeout:5000})
  await w.screenshot({path:require('./preview-path.cjs').evidence('local-recovery.png')})
  await w.getByTestId('ack-recovery').click()
  await w.getByTestId('review-recovery').waitFor({state:'hidden'})
  assert.equal(await peek(w),false)
  await w.getByTestId('studio-desk').click()
  await w.getByTestId('tab-flows').click()
  await w.getByText('恢复测试 · 只保存本地分工',{exact:true}).first().waitFor()
  assert.equal(await calls(reopened),0)
  clean()
  console.log('PASS interrupted after fleet approval: recovery warning, explicit acknowledgement, saved workflow, zero writes or worker invocations')
 }finally{await require('./preview-path.cjs').quitPreview(reopened,dir)}
}
