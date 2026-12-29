'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function setup(t){
 const {createJobsModel}=require('../src/features/tools/jobs-vm.cjs')
 t.mock.timers.enable({apis:['setTimeout']})
 const pending=[],views=[]
 const vm=createJobsModel((action,p)=>new Promise((resolve,reject)=>pending.push({action,p,resolve,reject})),v=>views.push(v))
 t.after(()=>vm.dispose())
 return {pending,views,vm,view:()=>views.at(-1)}
}
test('只读打开不自动启动；仅有活动任务时轮询，窗口不可见或离开即停止轮询',async t=>{
 const {vm,pending,view}=setup(t)
 const read=vm.request()
 assert.equal(pending[0].action,'state')
 pending[0].resolve({status:'idle',active:false})
 await read
 t.mock.timers.tick(5000)
 assert.equal(pending.length,1)
 const start=vm.request('start')
 assert.deepEqual(pending[1].p,{})
 assert.ok(view().pending)
 await vm.request('start')
 assert.equal(pending.length,2)
 pending[1].resolve({jobId:'a',active:true})
 await start
 vm.visible(false)
 t.mock.timers.tick(5000)
 assert.equal(pending.length,2)
 vm.visible(true)
 assert.equal(pending[2].action,'state')
 pending[2].resolve({jobId:'a',active:true})
 await tick()
 t.mock.timers.tick(1000)
 assert.equal(pending[3].action,'state')
 vm.dispose()
 pending[3].resolve({jobId:'stale',active:true})
 await tick()
 t.mock.timers.tick(5000)
 assert.equal(pending.length,4)
 assert.equal(view().state.jobId,'a')
})

test('手动操作优先于旧轮询；取消与续测只传面板当前任务编号；失败需刷新后继续',async t=>{
 const {vm,pending,view}=setup(t)
 const read=vm.request()
 pending[0].resolve({jobId:'a',active:true})
 await read
 t.mock.timers.tick(1000)
 const cancel=vm.request('cancel')
 assert.deepEqual(pending[2].p,{jobId:'a'})
 pending[2].resolve({jobId:'a',status:'cancelled',active:false})
 await cancel
 pending[1].resolve({jobId:'b',active:true})
 await tick()
 assert.equal(view().state.status,'cancelled')
 const resume=vm.request('resume')
 assert.deepEqual(pending[3].p,{jobId:'a'})
 pending[3].reject(Error('任务已变化'))
 await resume
 assert.equal(view().problem,'任务已变化')
 assert.equal(view().pending,false)
 await vm.request('resume')
 assert.equal(pending.length,4)
 const refresh=vm.request()
 pending[4].resolve({jobId:'b',active:false})
 await refresh
 assert.equal(view().problem,'')
 assert.equal(view().state.jobId,'b')
})
