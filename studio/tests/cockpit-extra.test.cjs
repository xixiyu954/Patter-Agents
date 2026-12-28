'use strict'
// No desktop process, real account data or external requests in these tests.
const test=require('node:test')
const assert=require('node:assert/strict')
const {createCockpit}=require('../src/cockpit-cli.cjs')

const account={id:'private-account',email:'alice@example.test',tags:['secret']}
const provider={providerId:'private-provider',apiKeyId:'private-key',model:'gpt-5.1',providerName:'Alice',apiKeyName:'secret',baseUrl:'https://example.test'}
const target={...provider,models:['gpt-5.1','private-alias','--unsafe','sk-example','../bad']}
function running(useProvider=true){
 return {id:'private-batch',mode:'fingerprint',concurrency:1,model:provider.model,status:'running',
  createdAt:1812345678123,finishedAt:null,prompt:'secret',items:[{id:'private-item',status:'queued',
   accountId:useProvider?'provider-generated':account.id,provider:useProvider?provider:undefined,accountEmail:account.email}]}
}
function mock(handler){
 const calls=[]
 const run=createCockpit({
  exists:async()=>true,
  execute:async(file,args,opts)=>{
   calls.push(args)
   assert.equal(opts.shell,false)
   assert.equal(args.at(-1),'--json')
   assert.ok(file.endsWith('\\cockpit-cli-bundled.exe'))
   return JSON.stringify(handler(args[1],args))
  }
 })
 return {calls,run}
}
function clean(value){
 assert.doesNotMatch(JSON.stringify(value),/private|secret|alice|@|example|https|sk-|unsafe|provider-generated/i)
}
async function needsConfirmation(run,packet){
 for(const confirm of [undefined,'true',1,false])await assert.rejects(run({...packet,confirm}),/确认/)
 await assert.rejects(run({...packet,extra:'--launch'}))
}

test('Codex runtime state never discloses the raw profile, process or unlisted identity',async()=>{
 let boundAccountId=account.id
 const {calls,run}=mock(v=>v==='list'?[account]:{running:true,boundAccountId,profileKey:'private-profile',launchMode:'secret'})
 const get=()=>run({action:'codexStatus'})
 assert.deepEqual(await get(),{running:true,bound:true,account:null})
 assert.deepEqual(calls[0],['account','codex-status','--json'])
 const {accounts:[{id,label}]}=await run({action:'accounts',platform:'codex'})
 assert.deepEqual(await get(),{running:true,bound:true,account:{id,label}})
 clean(await get())
 boundAccountId=null
 assert.deepEqual(await get(),{running:true,bound:false,account:null})
 await assert.rejects(run({action:'codexStatus',platform:'codex'}))
})

function t3Fixture(){
 const data={t3InstanceId:'private-instance',running:true,providers:['codex','claudeAgent','bogus'].map(driver=>({
  driver,defaultProviderId:driver,accounts:[{accountId:account.id,email:account.email},{accountId:'next-account',name:'secret'}],
  instances:[{id:driver,name:'secret',enabled:true,boundAccountId:account.id}]
 }))}
 const result={t3InstanceId:data.t3InstanceId,driver:'codex',providerInstanceId:'codex',accountId:'next-account',
  effect:'default_selection_queued',appliedLive:false,restartRequired:true,warnings:['secret']}
 return {data,result,...mock(v=>({instances:[{id:'private-instance'},{id:'another-instance'}],providers:data,switch:result})[v])}
}
test('T3 grants require an enumerated instance, provider, and eligible account in the same driver',async()=>{
 const {calls,run}=t3Fixture()
 const {instances:[first,second]}=await run({action:'instances'})
 assert.deepEqual((await run({action:'providers'})).bindings,[])
 const {bindings}=await run({action:'providers',instance:first.id})
 clean(bindings)
 assert.equal(bindings.length,2)
 const entry=bindings[0]
 assert.equal(entry.accountId,entry.accounts[0].id)
 assert.equal(entry.isDefault,true)
 const p={action:'providerSwitch',instance:first.id,provider:entry.id,id:entry.accounts[1].id,confirm:true}
 await needsConfirmation(run,p)
 for(const x of [{instance:second.id},{provider:'codex'},{provider:bindings[1].id},{id:account.id},{id:entry.accountId},{id:bindings[1].accounts[1].id}]){
  await assert.rejects(run({...p,...x}))
 }
 assert.equal(calls.length,3)
 assert.deepEqual(await run(p),{ok:true,queued:true,appliedLive:false,restartRequired:true})
 assert.deepEqual(calls.at(-1),['t3code','switch','codex','next-account','--instance','private-instance','--provider','codex','--json'])
 await assert.rejects(run(p))
 assert.equal(calls.length,4)
})
test('T3 does not allow writes to a disabled provider or a driver without an existing binding slot',async()=>{
 const {run,calls,data}=t3Fixture()
 data.providers[0].instances[0].enabled=false
 data.providers[1].instances=[]
 const {instances:[{id:instance}]}=await run({action:'instances'})
 const {bindings}=await run({action:'providers',instance})
 assert.equal(bindings.length,1)
 const [entry]=bindings
 assert.equal(entry.enabled,false)
 await assert.rejects(run({action:'providerSwitch',instance,provider:entry.id,id:entry.accounts[1].id,confirm:true}))
 assert.equal(calls.length,2)
})
test('T3 refuses a different instance, stale selection or mismatched acknowledgement',async()=>{
 const {run,result}=t3Fixture()
 const {instances:[first,second]}=await run({action:'instances'})
 await assert.rejects(run({action:'providers',instance:second.id}))
 const packet=async()=>{
  const {bindings:[entry]}=await run({action:'providers',instance:first.id})
  return {action:'providerSwitch',instance:first.id,provider:entry.id,id:entry.accounts[1].id,confirm:true}
 }
 const old=await packet(),current=await packet()
 await assert.rejects(run(old))
 result.providerInstanceId='other'
 await assert.rejects(run(current),/绑定/)
})

test('Pelican exposes only masked, supported targets and requests one confirmed fingerprint',async()=>{
 const job=running()
 const {calls,run}=mock(v=>({providers:[target],start:job,active:job,get:job,history:{items:[job]},
  cancel:{...job,status:'cancelled',finishedAt:1812345679999}})[v])
 const {targets}=await run({action:'testTargets'})
 clean(targets)
 assert.equal(targets.length,2)
 assert.match(targets[0].label,/gpt-5\.1/)
 const p={action:'startTest',id:targets[0].id,confirm:true}
 await needsConfirmation(run,p)
 await assert.rejects(run({...p,id:provider.providerId}))
 await assert.rejects(run({...p,model:'other'}))
 assert.equal(calls.length,1)
 const {result}=await run(p)
 clean(result)
 assert.equal(result.canCancel,true)
 assert.deepEqual(calls[1],['pelican','start','--mode','fingerprint','--concurrency','1','--provider-target','private-provider:private-key:gpt-5.1','--json'])
 assert.deepEqual((await run({action:'active'})).active,result)
 assert.deepEqual((await run({action:'history'})).history[0],result)
 assert.deepEqual((await run({action:'testResult',id:result.id})).result,result)
 const cancel={action:'cancelTest',id:result.id,confirm:true}
 await needsConfirmation(run,cancel)
 await assert.rejects(run({...cancel,id:job.id}))
 const reply=await run(cancel)
 assert.equal(reply.result.canCancel,false)
 assert.equal(reply.result.status,'cancelled')
 assert.equal(reply.result.id,result.id)
 assert.deepEqual(calls.slice(-2),[['pelican','active','--json'],['pelican','cancel',job.id,'--json']])
 await assert.rejects(run(cancel))
 job.status='cancelled'
 const refreshed=(await run({action:'active'})).active
 assert.equal(refreshed.id,result.id)
 assert.equal(refreshed.canCancel,false)
})

test('Pelican account tests require an explicitly selected Codex handle and safe model',async()=>{
 const job=running(false)
 const {calls,run}=mock(v=>v==='list'?[account]:job)
 const {accounts:[{id}]}=await run({action:'accounts',platform:'codex'})
 const {accounts:[other]}=await run({action:'accounts',platform:'cursor'})
 const p={action:'startAccountTest',model:job.model,id,confirm:true}
 await needsConfirmation(run,p)
 for(const model of [null,'','foo..bar','x/'.repeat(101),'x//bar','test/','--prompt','test/secret','a b','a@b','a:b','a\nb','sk-test']){
  await assert.rejects(run({...p,model}))
 }
 await assert.rejects(run({...p,id:other.id}))
 await assert.rejects(run({...p,prompt:'x'}))
 assert.equal(calls.length,2)
 const {result}=await run(p)
 assert.equal(result.canCancel,true)
 assert.deepEqual(calls.at(-1),['pelican','start','--mode','fingerprint','--concurrency','1','--model',job.model,account.id,'--json'])
 job.items[0].id='elsewhere'
 await assert.rejects(run({action:'cancelTest',id:result.id,confirm:true}))
 assert.equal(calls.at(-1)[1],'active')
})
test('Foreign active and historical batches never grant cancellation, incorrect start cannot convey ownership',async()=>{
 const job=running()
 job.items[0].provider={...provider,apiKeyId:'unexpected'}
 const {run,calls}=mock(v=>({providers:[target],active:job,history:{items:[job]},start:job})[v])
 const list=async()=>(await run({action:'testTargets'})).targets[0].id
 const old=await list(),id=await list()
 await assert.rejects(run({action:'startTest',id:old,confirm:true}))
 await assert.rejects(run({action:'startTest',id,confirm:true}))
 for(const other of [(await run({action:'active'})).active,(await run({action:'history'})).history[0]]){
  assert.equal(other.canCancel,false)
  await assert.rejects(run({action:'cancelTest',id:other.id,confirm:true}))
 }
 assert.equal(calls.filter(a=>a[1]==='start').length,1)
 assert.equal(calls.filter(a=>a[1]==='cancel').length,0)
})
