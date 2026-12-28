'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createHubApi,createRoomVM}=require('../src/features/hub/api.cjs')
test('room actions cannot escape the selected workspace or start a different live tool',async()=>{
 const rows=[],call=createHubApi('A',{studioDesk:async p=>{rows.push(p);return {ok:true,data:[]}}})
 await call('read',{repo:'B',domain:'lab',round:28,action:'infer',id:'x'})
 assert.deepEqual(rows,[{repo:'A',domain:'live',round:27,action:'read',id:'x'}])
 await assert.rejects(call('launch'));assert.equal(rows.length,1)
})
test('room load drops late results and avoids a stale follow-up read',async()=>{
 const calls=[],load=createRoomVM((action,p)=>{const d=Promise.withResolvers();calls.push({action,p,...d});return d.promise})
 const first=load.initial('one');load.invalidate()
 calls[0].resolve([{id:'one'}]);assert.equal(await first,null);assert.equal(calls.length,1)
 const next=load.initial('other')
 calls[1].resolve([{id:'arch',archived:true},{id:'second'}]);await Promise.resolve()
 assert.deepEqual(calls[2].p,{id:'second'})
 load.invalidate();calls[2].resolve({id:'second'})
 assert.equal(await next,null)
})
test('a cancelled inference is scoped to its owning room and one use only',async()=>{
 const calls=[],d=Promise.withResolvers()
 const vm=createRoomVM((action,p)=>{calls.push({action,p});return action==='infer'?d.promise:Promise.resolve()})
 const packet={id:'one',task:'t',rev:2,token:'test-only'}
 const result=vm.infer(packet)
 await assert.rejects(vm.infer(packet))
 await vm.cancel();await vm.cancel()
 assert.deepEqual(calls,[{action:'infer',p:packet},{action:'cancel',p:packet}])
 d.resolve({id:'one'});await result
 await vm.cancel();assert.equal(calls.length,2)
})
