'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createController,derive}=require('../src/features/workbench/view-model.cjs')
const project={key:'A',revision:'r1',root:'D:\\A',phase:'working',active:{Id:'N-001',Status:'working',Agent:'Codex'},owner:'Codex'}
const snapshot={sha:'b'.repeat(40),docs:['before','notes','memory']}
async function fixture(){
 const calls=[]
 let finish
 const vm=createController({call(action){
  calls.push(action)
  if(calls.length===1)return project
  return new Promise(resolve=>{finish=resolve})
 }})
 await vm.run('status')
 vm.move('messages')
 vm.edit('message','保留草稿')
 return {vm,calls,reply:r=>finish(r)}
}
test('during refresh a click can open history immediately without starting another request',async()=>{
 const {vm,calls,reply}=await fixture()
 const pending=vm.run('status')
 vm.move('history')
 assert.equal(vm.read().page,'history')
 vm.edit('message','不能在读取时修改')
 await vm.run('snapshot',{sha:snapshot.sha})
 assert.deepEqual(calls,['status','status'])
 reply(project);await pending
 assert.equal(vm.read().page,'history')
 assert.equal(vm.read().draft.message,'保留草稿')
 assert.ok(!vm.read().busy)
})
test('a late snapshot result updates the archive without overriding the latest tab or its draft',async()=>{
 const {vm,calls,reply}=await fixture()
 vm.move('history')
 const pending=vm.run('snapshot',{sha:snapshot.sha})
 vm.move('memory')
 vm.move('messages')
 assert.equal(vm.read().page,'messages')
 vm.clearPage()
 await vm.run('message',{body:'勿提交'})
 assert.deepEqual(calls,['status','snapshot'])
 reply({...project,archive:snapshot});await pending
 assert.equal(vm.read().page,'messages')
 assert.equal(vm.read().draft.message,'保留草稿')
 assert.equal(vm.read().data.archive,snapshot)
})
test('a refresh after moving tabs still protects a draft on external edits',async()=>{
 const {vm,reply}=await fixture()
 const pending=vm.run('status')
 vm.move('history')
 reply({...project,revision:'r2'});await pending
 assert.equal(vm.read().stale,true)
 assert.equal(vm.read().draft.message,'保留草稿')
 assert.ok(derive(vm.read()).dirty)
})
test('writes still lock the tab and consume the matching draft only on success',async()=>{
 const {vm,reply}=await fixture()
 const pending=vm.run('message',{body:'保留草稿'})
 vm.move('history')
 assert.equal(vm.read().page,'messages')
 reply({...project,revision:'r2'});await pending
 assert.equal(vm.read().page,'messages')
 assert.equal(vm.read().draft.message,undefined)
})

