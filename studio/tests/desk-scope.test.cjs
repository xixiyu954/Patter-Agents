'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createDeskApi,createCollectionVM}=require('../src/features/desk/api.cjs')
test('library, workflow and lab have separate action sets',async()=>{
 const calls=[],api=createDeskApi({studioDesk:async p=>{calls.push(p);return {ok:true,data:'ok'}}})
 assert.equal(await api.quote({domain:'review',action:'begin',price:1}),'ok')
 assert.equal(await api.inspect(18),'ok')
 for(const [domain,action] of [['live','infer'],['library','open'],['flows','edit'],['lab','save']]){
  await assert.rejects(api.collection(domain,{action,layer:'global'}))
 }
 assert.deepEqual(calls,[{domain:'lab',action:'quote',price:1},{domain:'lab',action:'inspect',id:18}])
})
test('late search and late open after workspace change never update the current project',async()=>{
 const deferred=[],api={collection:()=>{const d=Promise.withResolvers();deferred.push(d);return d.promise}}
 const vm=createCollectionVM(api,'library','A'),updates=[]
 const view=value=>updates.push(value)
 const first=vm.read({query:'old'},view)
 const next=vm.read({query:'new'},view)
 deferred[1].resolve('new');await next
 deferred[0].reject(Error('late'));await first
 const op=vm.perform('save',{text:'x'},view)
 await vm.perform('save',{text:'y'},view)
 assert.equal(deferred.length,3)
 vm.invalidate()
 deferred[2].resolve('stale');await op
 assert.deepEqual(updates,['new'])
})
test('explicit collection scope cannot be replaced by packet values',async()=>{
 const rows=[],api=createDeskApi({studioDesk:async p=>{rows.push(p);return {ok:true,data:[]}}})
 const vm=createCollectionVM(api,'flows','X')
 await vm.read({repo:'Y',domain:'review',layer:'project',query:'',action:'begin'},()=>{})
 assert.deepEqual(rows,[{domain:'flows',repo:'X',layer:'project',query:'',action:'list'}])
})
