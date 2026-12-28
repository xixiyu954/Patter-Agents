'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const s=require('../src/squad-model.cjs')
const tasks=['a','b','c','d'].map(id=>({id,title:'任务'+id,updatedAt:'v1',status:'todo',description:'测试'}))
function start(){
 const g=s.draft(tasks);g.goal='整理素材'
 g.items[1].deps=['a'];g.items[2].deps=['b']
 return g
}
function started(g,i,db){
 const item=g.items[i]
 item.run={fleetId:'f'+i,taskId:item.uid}
 const w={taskId:item.uid,workerId:'w'+i,revisionNumber:1,diffHash:'d'+i,engine:item.engine,reviewStatus:'pending',status:'awaiting_review'}
 db.push({fleetId:item.run.fleetId,workers:[w]})
 return w
}
test('预览只含已解锁的任务，循环、任务变化与混合工作区拒绝送审',()=>{
 const g=start()
 assert.deepEqual(s.batch(g,tasks,[]).map(r=>r.title),['任务a','任务d'])
 g.items[0].deps=['c'];assert.throws(()=>s.batch(g,tasks,[]),/循环/)
 assert.throws(()=>s.batch(start(),tasks.map(t=>({...t,updatedAt:'v2'})),[]),/变化/)
 assert.throws(()=>s.draft(tasks.map(t=>({...t,workspacePath:t.id}))),/工作区/)
})
test('证据必须具有内容并绑定当前成员、差异、修订和上游版本',()=>{
 const g=start(),db=[],w=started(g,0,db)
 assert.throws(()=>s.accept(g,'a',tasks,db,' ','x'),/证据/)
 s.accept(g,'a',tasks,db,'报告.pdf 第3页','核对通过')
 assert.deepEqual(s.batch(g,tasks,db).map(r=>r.title),['任务b','任务d'])
 started(g,1,db)
 s.accept(g,'b',tasks,db,'产物截图','复核完成')
 assert.deepEqual(s.batch(g,tasks,db).map(r=>r.title),['任务c','任务d'])
 for(const key of ['workerId','revisionNumber','diffHash','reviewStatus','status']){
   const changed=structuredClone(db)
   changed[0].workers[0][key]=key==='reviewStatus'?'discarded':'changed'
   assert.deepEqual(s.batch(g,tasks,changed).map(r=>r.title),['任务d'])
 }
 w.diffHash='new';s.accept(g,'a',tasks,db,'新证据','重审')
 assert.deepEqual(s.batch(g,tasks,db).map(r=>r.title),['任务d'])
 assert.equal(g.items[0].history.length,1)
})
test('空结果、执行中、失败与退回均不放行，保留历史',()=>{
 const g=start(),db=[],w=started(g,0,db)
 for(const status of ['queued','running','failed','aborted']){
  w.status=status
  assert.throws(()=>s.accept(g,'a',tasks,db,'录屏','OK'))
 }
 w.status='completed'
 s.accept(g,'a',tasks,db,'录屏','OK')
 s.revoke(g,'a','重做')
 assert.equal(g.items[0].history[0].reason,'重做')
 assert.deepEqual(s.batch(g,tasks,db).map(r=>r.title),['任务d'])
})
