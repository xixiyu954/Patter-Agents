'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {loadBootstrap,startBoot}=require('../src/features/startup.cjs')
test('start uses the lightweight local snapshot only for initial hydration',async()=>{
 const requests=[]
 const bridge={studioDesk:async packet=>{requests.push(packet);return {ok:true,data:'base'}},bootstrap:async()=>{requests.push('full');return 'all'}}
 assert.equal(await loadBootstrap(bridge,true),'base')
 assert.equal(await loadBootstrap(bridge,false),'all')
 assert.deepEqual(requests,[{domain:'startup'},'full'])
})
test('never start a late scan after window cleanup or re-enable polling while pending',async()=>{
 const d=Promise.withResolvers(),calls=[]
 const job=startBoot(quick=>{calls.push(quick);return d.promise},assert.fail)
 assert.equal(job.canPoll(),false);job.dispose();d.resolve();await job.done
 assert.deepEqual(calls,[true]);assert.equal(job.canPoll(),false)
})
test('finish recovery through a single full refresh and surface scan failure',async()=>{
 for(const fail of [false,true]){
  const events=[]
  const job=startBoot(async quick=>{events.push(quick);if(quick||fail)throw Error('scan')},()=>events.push('error'))
  await job.done
  assert.deepEqual(events,fail?[true,false,'error']:[true,false])
  assert.equal(job.canPoll(),true)
 }
})
