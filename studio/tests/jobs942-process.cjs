'use strict'
// Windowless Electron smoke. Only run inside the disposable profile provided
// by the local acceptance harness, with --user-data-dir set to that profile.
const {app,utilityProcess}=require('electron')
process.on('uncaughtException',error=>{console.error(error);app.exit(1)})
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {setTimeout:wait}=require('node:timers/promises')
const home=process.env.PATTER_TEST_REPORT
assert.equal(process.env.PATTER_TEST_PORTABLE,'1')
assert.ok(home&&fs.existsSync(home))
assert.equal(path.resolve(app.getPath('userData')),path.resolve(home,'jobs-electron'))
const {DatabaseSync}=require('node:sqlite')
const {createLive}=require('../src/live/index.cjs')
const {createToolCall}=require('../src/features/tools/api.cjs')
const db=new DatabaseSync(':memory:')
let launchOptions
process.env.PATTER_JOB_FIXTURE='isolation-test-only'
const service=createLive({db,window:()=>({isVisible:()=>true}),electron:{utilityProcess:{fork(file,args,options){
 launchOptions=options
 return utilityProcess.fork(file,args,options)
}}}})
const tool=createToolCall(30,'fixture-repository',{studioDesk:async packet=>({ok:true,data:await service.run(packet)})})
const call=(action,jobId)=>tool(action,jobId?{jobId}:{})
async function until(predicate){
 for(let i=0;i<320;i++){
  const state=await call('state')
  if(predicate(state))return state
  if(!state.active)throw Error(JSON.stringify(state))
  await wait(50)
 }
 throw Error('Timed out')
}
async function main(){
 assert.equal((await call('state')).status,'idle')
 assert.equal(launchOptions,undefined)
 const early=await call('start')
 await call('cancel',early.jobId)
 assert.equal((await until(s=>!s.active)).status,'cancelled')
 const first=await call('restart',early.jobId)
 const part=await until(s=>s.samples.length>=2)
 assert.ok(part.pid>0&&part.pid!==process.pid)
 console.log('running',JSON.stringify(part))
 await call('cancel',first.jobId)
 const stopped=await until(s=>!s.active)
 assert.equal(stopped.pid,null)
 assert.equal(stopped.status,'cancelled')
 assert.ok(stopped.canResume)
 console.log('cancelled',stopped.samples.length)
 const next=await call('resume',first.jobId)
 await assert.rejects(call('cancel',first.jobId))
 const completed=await until(s=>!s.active)
 assert.equal(completed.status,'complete')
 assert.equal(completed.samples.length,completed.target)
 assert.deepEqual(completed.samples.slice(0,stopped.samples.length),stopped.samples)
 assert.ok(completed.samples.every(s=>s.childMiB>0&&s.mainMiB>0&&s.rttMs>=0))
 console.log('complete',JSON.stringify(completed))
 await call('restart',next.jobId)
 const third=await until(s=>s.samples.length>0)
 const done=service.dispose()
 await assert.rejects(call('state'))
 await done
 console.log('disposed',third.pid)
 const rows=db.prepare('SELECT event_type AS event,payload_redacted_json AS payload FROM p840_compliance_audit_chain ORDER BY seq').all()
 assert.ok(rows.every(row=>JSON.parse(row.payload).round===30))
 assert.ok(rows.some(row=>row.event==='job-complete'))
 assert.ok(!rows.some(row=>row.event==='state'))
 assert.ok(!JSON.stringify(rows).includes('fixture-repository'))
 console.log('audit',rows.map(row=>row.event))
 db.close()
 const code=await new Promise(resolve=>{
  const probe=utilityProcess.fork(path.join(__dirname,'jobs942-env.cjs'),[],launchOptions)
  probe.once('exit',resolve)
 })
 assert.equal(code,0,'test environment marker propagated to the utility process')
 console.log('isolated environment')
}
app.whenReady().then(main).then(()=>app.exit(0)).catch(async error=>{
 console.error(error)
 await service.dispose()
 app.exit(1)
})
