'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const path=require('node:path')

function setup(t,{memory=()=>2**31,fail=false,visible=true,failAudit=false}={}){
 const children=[],events=[]
 const utilityProcess={fork(file,args,options){
  if(fail)throw Error('private path')
  const child=Object.assign(new EventEmitter(),{file,args,options,replies:[],kills:0,
   postMessage(value){this.replies.push(value)},
   spawn(){this.pid=900+children.length;this.emit('spawn')},
   sample(n,ms=1.23){this.emit('message',n);this.emit('message',[n,ms,10*1048576])},
   kill(){this.kills++;return true},
   exit(code=0){this.emit('exit',code);this.pid=undefined}
  })
  children.push(child)
  return child
 }}
 const {createJobs}=require('../src/live/job-host.cjs')
 const service=createJobs({electron:{utilityProcess},window:()=>({isVisible:()=>visible}),
  audit:(...a)=>{if(failAudit)throw Error('private db path');events.push(a)}},memory)
 const call=(action,params={})=>service.run({round:30,domain:'live',repo:'example',action,...params})
 t.after(async()=>{
  const finished=service.dispose()
  for(const child of children)child.exit()
  await finished
 })
 return {call,children,events,dispose:service.dispose}
}

test('诊断只在手动启动时创建单个自有进程；固定入口和最少环境，拒绝额外参数',async t=>{
 const {call,children}=setup(t)
 assert.equal((await call('state')).status,'idle')
 for(const extra of [{round:21},{action:'exec'},{cmd:'dir'},{file:'foo'},{env:{}},{pid:1},{scope:'all'},{jobId:'foo'},{seconds:1},{repo:{}},{repo:'x'.repeat(32769)}]){
  await assert.rejects(call('start',extra))
 }
 assert.equal(children.length,0)
 const task=await call('start')
 assert.equal(task.status,'starting')
 assert.equal(task.ownerPid,process.pid)
 assert.equal(task.pid,null)
 await assert.rejects(call('start'))
 assert.equal(children.length,1)
 const [child]=children
 assert.equal(child.file,path.resolve(__dirname,'../src/live/job-worker.cjs'))
 assert.deepEqual(child.args,[])
 assert.deepEqual(child.options.execArgv,[])
 assert.equal(child.options.stdio,'ignore')
 assert.equal(child.options.cwd,path.dirname(process.execPath))
 assert.ok(Object.keys(child.options.env).every(k=>['SystemRoot','WINDIR'].includes(k)))
 child.spawn()
 assert.equal((await call('state')).pid,child.pid)
 await assert.rejects(call('cancel',{jobId:'other'}))
 await assert.rejects(call('cancel',{jobId:task.jobId,pid:child.pid}))
 assert.equal(child.kills,0)
})

test('取消直到真正退出才释放归属；续测继承采样点，迟来的旧消息和取消不能影响新任务',async t=>{
 const {call,children}=setup(t)
 const a=await call('start'),first=children[0]
 first.spawn()
 first.sample(1)
 const progress=await call('state')
 assert.equal(progress.status,'running')
 assert.equal(progress.samples.length,1)
 assert.equal(progress.samples[0].childMiB,10)
 assert.equal(progress.samples[0].rttMs,1.23)
 assert.ok(progress.samples[0].mainMiB>0)
 progress.samples[0].rttMs=0
 const stopping=await call('cancel',{jobId:a.jobId})
 assert.equal(stopping.status,'stopping')
 assert.equal(stopping.active,true)
 assert.equal(first.kills,1)
 await assert.rejects(call('resume',{jobId:a.jobId}))
 first.sample(2)
 first.exit(1)
 const b=await call('state')
 assert.equal(b.status,'cancelled')
 assert.equal(b.pid,null)
 assert.equal(b.canResume,true)
 assert.equal(b.samples.length,1)
 assert.equal(b.samples[0].rttMs,1.23)
 const c=await call('resume',{jobId:a.jobId})
 assert.notEqual(c.jobId,a.jobId)
 assert.equal(c.attempt,2)
 const second=children[1]
 second.spawn()
 first.sample(3)
 first.exit(0)
 await assert.rejects(call('cancel',{jobId:a.jobId}))
 assert.equal(second.kills,0)
 second.sample(1)
 assert.deepEqual((await call('state')).samples.map(x=>x.pid),[901,902])
 for(let i=2;i<c.target;i++)second.sample(i)
 assert.equal(second.replies.at(-1),0)
 assert.equal((await call('state')).active,true)
 second.exit()
 const result=await call('state')
 assert.equal(result.samples.length,result.target)
 assert.equal(result.status,'complete')
 assert.equal(result.canResume,false)
 await assert.rejects(call('resume',{jobId:c.jobId}))
 const fresh=await call('restart',{jobId:c.jobId})
 assert.equal(fresh.samples.length,0)
 assert.equal(fresh.attempt,1)
})

test('取消早于 spawn 时仍需回收；关闭后拒绝一切启动，重复关闭不重复终止',async t=>{
 const {call,children,dispose}=setup(t)
 const {jobId}=await call('start')
 await call('cancel',{jobId})
 children[0].spawn()
 assert.equal(children[0].kills,1)
 children[0].exit(1)
 assert.equal((await call('state')).canResume,false)
 await call('restart',{jobId})
 children[1].spawn()
 const a=dispose(),b=dispose()
 assert.equal(children[1].kills,1)
 children[1].exit(1)
 await Promise.all([a,b])
 await assert.rejects(call('start'))
})

test('仅接受有序数字回报，防止假进度、任意日志、错误退出码或跨进程数据',async t=>{
 const {call,children}=setup(t)
 let id
 for(const msg of [[1,0,12],2,'secret',{},NaN]){
  const task=id?await call('restart',{jobId:id}):await call('start')
  id=task.jobId
  const child=children.at(-1)
  child.spawn()
  child.emit('message',msg)
  assert.equal(child.kills,1)
  child.exit()
  const state=await call('state')
  assert.equal(state.status,'failed')
  assert.equal(state.samples.length,0)
  assert.ok(!JSON.stringify(state).includes('secret'))
 }
 await call('restart',{jobId:id})
 const child=children.at(-1)
 child.spawn()
 child.sample(1)
 child.exit()
 const state=await call('state')
 assert.equal(state.status,'failed')
 assert.equal(state.canResume,true)
})

test('资源不足时拒绝启动，运行期间不足安全停止，保留已确认的结果',async t=>{
 let available=0
 const {call,children}=setup(t,{memory:()=>available})
 await assert.rejects(call('start'),/内存/)
 assert.equal(children.length,0)
 available=2**31
 await call('start')
 const [child]=children
 child.spawn()
 child.sample(1)
 available=0
 child.sample(2)
 assert.equal(child.kills,1)
 child.exit(1)
 assert.equal((await call('state')).status,'protected')
})

test('启动失败不泄露错误详情，不将任务标为运行中',async t=>{
 const {call}=setup(t,{fail:true})
 await assert.rejects(call('start'),/启动失败/)
 const state=await call('state')
 assert.equal(state.active,false)
 assert.equal(state.status,'idle')
 assert.ok(!JSON.stringify(state).includes('private path'))
})

test('无响应的自有进程有硬时限；不自动重试，审计不包含输出与项目',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {call,children,events}=setup(t)
 await call('start')
 const [child]=children
 child.spawn()
 t.mock.timers.tick(30000)
 assert.equal(child.kills,1)
 child.exit(1)
 const state=await call('state')
 assert.equal(state.status,'timeout')
 assert.equal(children.length,1)
 assert.deepEqual(events,[[30,'job-timeout','error']])
})

test('后台不可自行启动；退出时审计写入失败不影响释放并提示记录缺失',async t=>{
 const hidden=setup(t,{visible:false})
 await assert.rejects(hidden.call('start'),/可见/)
 assert.equal(hidden.children.length,0)
 const {call,children}=setup(t,{failAudit:true})
 const {jobId}=await call('start')
 children[0].spawn()
 await call('cancel',{jobId})
 children[0].exit(1)
 const state=await call('state')
 assert.equal(state.active,false)
 assert.equal(state.auditError,true)
 assert.ok(!JSON.stringify(state).includes('private db path'))
})
