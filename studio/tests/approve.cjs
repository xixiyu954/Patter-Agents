'use strict'
// Approval & real Git integration, inside a fresh Electron copy only.
// Install a deterministic test executor in this temporary archive before boot.
// The product, approval service, Git bridge and user's repository are never edited.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const asar=require('@electron/asar')
const {execFileSync}=require('node:child_process')
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true}).trim()
function useLocalWorker(runner,options) {
 const fs=require('node:fs'),path=require('node:path')
 const profile=require('electron').app.getPath('userData')
 const calls=[]
 globalThis.__ptTestFleet={calls,runner}
 return {...options,executorBridge:{executeWorkerTask:async({taskId,worktreePath,engine})=>{
   const target=fs.realpathSync(worktreePath)
   if(!target.startsWith(fs.realpathSync(profile)+path.sep)||!target.includes(path.sep+'worktrees'+path.sep)||
      engine!=='codex_cli'||!['design','build','tests','review'].includes(taskId))throw Error('Unexpected worktree or task')
   if(fs.readFileSync(path.join(target,'fixture.js'),'utf8').trim()!=='module.exports = 0')throw Error('Wrong test base')
   fs.writeFileSync(path.join(target,'fixture.js'),'module.exports = '+JSON.stringify(taskId)+'\n')
   calls.push({taskId,target})
   return {ok:true,summary:'Local fixture '+taskId}
 }}}
}
exports.prepare=async dir=>{
 assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync('build'))
 assert.match(path.basename(dir),/^ui-sandbox-[A-Za-z0-9]{6}$/)
 const pack=path.join(dir,'resources','app.asar')
 const stage=path.join(dir,'temp-test')
 assert.ok(fs.existsSync(pack),'use PATTER_TEST_PORTABLE=1 for this test')
 assert.ok(!fs.existsSync(path.join(dir,'Preview-Data')))
 asar.extractAll(pack,stage)
 const scheduler=path.join(stage,'out/stage12/main/ecosystem/agentFleetOrchestrator.js')
 const js=fs.readFileSync(scheduler,'utf8')
 const needle='this.options = options;'
 assert.equal(js.split(needle).length,2)
 fs.writeFileSync(scheduler,js.replace(needle,()=>'this.options = ('+useLocalWorker.toString()+')(this,options);'))
 await asar.createPackage(stage,pack)
}
exports.check=async(app,page,input,dir)=>{
 const by=id=>page.getByTestId(id)
 const folder=path.join(dir,'sample')
 fs.mkdirSync(folder)
 git(folder,'init','--quiet','-b','main')
 fs.writeFileSync(path.join(folder,'fixture.js'),'module.exports = 0\n')
 git(folder,'add','fixture.js')
 git(folder,'-c','user.name=Test','-c','user.email=test@localhost','-c','commit.gpgsign=false','commit','--quiet','-m','Sample')
 const start=git(folder,'rev-parse','HEAD')
 const read=()=>app.evaluate(()=>{
   if(!globalThis.__ptTestFleet)throw Error('Test executor absent')
   const {calls,runner}=globalThis.__ptTestFleet
   if(!runner.options.executorBridge.executeWorkerTask.toString().includes('Local fixture'))throw Error('Unexpected executor')
   return {calls,workers:runner.listSessions().at(-1)?.workers.map(w=>({id:w.taskId,status:w.status,files:w.changedFiles,summary:w.summary}))||[]}
 })
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},folder)
 await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
 assert.deepEqual(await read(),{calls:[],workers:[]})
 await input.fill('本地演练独立分工与代码审阅')
 await by('pt-home-plan').click()
 await by('pt-plan-transfer').click()
 const fleet=by('p6-fleet-launch-modal')
 await fleet.waitFor()
 await fleet.getByRole('button',{name:'选择 Git 仓库'}).click()
 await page.waitForFunction(folder=>document.querySelector('[placeholder^="选择 Git 仓库"]')?.value===folder, folder)
 await fleet.getByRole('button',{name:'全用 Codex',exact:true}).click()
 assert.equal(await fleet.locator('[placeholder^="选择 Git 仓库"]').inputValue(),folder)
 await by('p6-confirm-launch-fleet').click()
 const decisions=page.getByRole('button',{name:'批准执行',exact:true})
 try{
   for(let i=0;i<5;i++){
     const decision=decisions.first()
     await decision.waitFor({timeout:12000})
     const card=await decision.evaluate(el=>{
       let p=el
       while(p&&!p.innerText.includes('拒绝本次'))p=p.parentElement
       return p?.parentElement?.innerText||''
     })
     if(i===0){
       await decision.evaluate(el=>Promise.all(document.getAnimations()
         .filter(a=>a.effect?.target?.contains?.(el)&&Number.isFinite(a.effect.getComputedTiming().endTime))
         .map(a=>a.finished.catch(()=>{}))))
       await page.screenshot({path:require('./preview-path.cjs').evidence('surfaces-approval-request.png'),animations:'disabled'})
     }
     if(i===0)assert.match(card,/启动 分工舰队 · 4 个 Worker/)
     else assert.match(card,/创建隔离 Worktree/)
     assert.ok(card.includes(folder),'approval must target temporary repo only')
     const now=await read()
     if(i<=1)assert.equal(now.calls.length,0)
     if(i===0)assert.equal(now.workers.length,0)
     if(i===1)assert.equal((git(folder,'worktree','list','--porcelain').match(/^worktree /gm)||[]).length,1)
     await decision.click()
     await page.waitForTimeout(580)
   }
   let status
   for(let i=0;i<40;i++){
     status=await read()
     if(status.workers.length===4&&status.workers.every(w=>w.status==='awaiting_review'))break
     await page.waitForTimeout(300)
   }
   const {calls,workers}=status
   assert.equal(calls.length,4)
   assert.equal(workers.length,4)
   assert.equal(calls[0].taskId,'design')
   assert.equal(calls[3].taskId,'review')
   assert.deepEqual(calls.slice(1,3).map(c=>c.taskId).sort(),['build','tests'])
   assert.equal(new Set(calls.map(c=>c.target)).size,4)
   assert.equal((git(folder,'worktree','list','--porcelain').match(/^worktree /gm)||[]).length,5)
   for(const {target,taskId} of calls){
     assert.equal(git(target,'rev-parse','HEAD'),start)
     assert.deepEqual(git(target,'diff','--name-only'),'fixture.js')
     assert.equal(fs.readFileSync(path.join(target,'fixture.js'),'utf8').trim(),'module.exports = '+JSON.stringify(taskId))
     const worker=workers.find(w=>w.id===taskId)
     assert.equal(worker.status,'awaiting_review')
     assert.deepEqual(worker.files,['fixture.js'])
   }
   assert.equal(git(folder,'rev-parse','HEAD'),start)
   assert.equal(git(folder,'status','--porcelain'),'')
   assert.equal(git(folder,'branch','--show-current'),'main')
   assert.equal(await page.evaluate(async()=>(await window.patter.studioDesk({domain:'review',action:'peek'})).data.pending),false)
   await by('p6-approval-drawer').waitFor({state:'hidden',timeout:6000})
   await by('bridge-fleet').waitFor()
   await by('fleet-worker').first().waitFor({timeout:8000})
   await by('fleet-filter-review').click()
   assert.equal(await by('fleet-worker').count(),4)
   await by('fleet-search').fill('fixture.js')
   assert.equal(await by('fleet-worker').count(),4)
   await by('fleet-worker').nth(1).click()
   await by('fleet-diff').click()
   const review=by('p6-diff-reviewer')
   await review.waitFor({timeout:7000})
   assert.ok((await review.innerText()).includes('fixture.js'))
   await page.locator('.p6-cockpit-toast').waitFor({state:'hidden',timeout:7000})
   await page.waitForTimeout(310)
   await page.screenshot({path:require('./preview-path.cjs').evidence('approval-fixture.png')})
   await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1024,660)})
   await by('br-theme').click()
   await page.waitForTimeout(350)
   await page.screenshot({path:require('./preview-path.cjs').evidence('approval-compact.png')})
   await by('fleet-search').fill('[not-in-this-worktree]')
   assert.equal(await review.count(),0)
   assert.equal(await by('fleet-worker').count(),0)
   await by('fleet-clear').click()
   await by('fleet-worker').nth(2).click()
   await review.waitFor()
   assert.ok((await review.innerText()).includes('fixture.js'))
   await by('fleet-output').click()
   for(const [label,total] of [['单屏',1],['双屏',2],['四宫格',4]]){
     await page.getByRole('button',{name:label,exact:true}).click()
     assert.equal(await page.locator('.bf-pane').count(),total)
   }
   await page.screenshot({path:require('./preview-path.cjs').evidence('fleet-compact.png')})
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900))
   await page.waitForTimeout(300)
   await page.screenshot({path:require('./preview-path.cjs').evidence('fleet-panes.png')})
   await by('fleet-report').click()
   await by('fleet-design').click()
   assert.equal((await read()).calls.length,4)
   assert.equal(git(folder,'status','--porcelain'),'')
   console.log('PASS approval + four worktree approvals, 4 real isolated Git diffs awaiting review, main clean, simulated workers only')
 }catch(e){console.log(JSON.stringify(await read()).slice(0,1150));throw e}
}
