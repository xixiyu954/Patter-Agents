'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createHub}=require('../src/live/hub.cjs')
const {analyze,toFleet}=require('../src/plan')
const {stage,preview,handoff}=require('../src/live/hub-core.cjs')
const repo='D:/team/one'
function fixture(t,model){
 const db=new DatabaseSync(':memory:')
 const make=()=>createHub({db,model})
 const hub=make()
 t.after(()=>{hub.dispose();db.close()})
 const run=(action,p={},room)=>hub.run({repo,action,...(room?{id:room.id,rev:room.rev}:{}),...p})
 const create=async(template='product')=>run('create',{template,title:'讨论桌面交互',goal:'对照两个设计方案'})
 return {db,run,create,make}
}
test('Independent rooms survive service reconstruction and reject stale or cross-project edits',async t=>{
 const {create,run,make}=fixture(t)
 const a=await create(),b=await run('note',{text:'需要一个轻巧的窗口'},a)
 assert.equal(a.rev+1,b.rev)
 assert.equal((await make().run({repo:'d:\\TEAM\\One',action:'read',id:a.id})).notes[0].text,'需要一个轻巧的窗口')
 await assert.rejects(run('note',{text:'覆盖'},a),/更新/)
 await assert.rejects(run('read',{repo:'D:/team/two'},b),/房间/)
 assert.equal((await run('list',{repo:''})).length,0)
 assert.equal((await run('list')).length,1)
 await assert.rejects(run('create',{title:' ',template:'product',goal:'123'}))
 await assert.rejects(run('create',{template:'unlisted',goal:'123',title:'不合法'}))
})
test('Parallel tracks, handoff, review and revision comparison feed only the adopted text to downstream',async t=>{
 const {create,run}=fixture(t)
 let a=await create()
 const [x,y,z]=a.tasks
 assert.equal(stage(a,x),'ready')
 assert.equal(stage(a,z),'waiting')
 await assert.rejects(run('start',{task:z.id},a),/前置/)
 a=await run('assign',{task:x.id,role:'产品主理人',engine:'claude_cli'},a)
 a=await run('start',{task:x.id},a)
 a=await run('submit',{task:x.id,text:'旧版本内容'},a)
 await assert.rejects(run('accept',{task:x.id,version:99},a))
 a=await run('revise',{task:x.id,text:'补齐说明'},a)
 a=await run('submit',{task:x.id,text:'新版本内容'},a)
 a=await run('accept',{task:x.id,version:2},a)
 assert.equal(a.tasks[0].results.length,2)
 assert.equal(stage(a,a.tasks[2]),'waiting')
 await assert.rejects(run('assign',{task:x.id,role:'任意',engine:'native'},a))
 a=await run('start',{task:y.id},a)
 a=await run('submit',{task:y.id,text:'复核清单'},a)
 a=await run('accept',{task:y.id,version:1},a)
 assert.equal(stage(a,a.tasks[2]),'ready')
 const prompt=handoff(a,a.tasks[2])
 assert.match(prompt,/新版本内容/)
 assert.doesNotMatch(prompt,/旧版本内容/)
 const p=preview(a)
 assert.equal(p.rows.length,1)
 assert.deepEqual(p.rows[0].dependsOn,[])
 assert.match(p.rows[0].prompt,/新版本内容/)
 assert.equal(analyze(p.rows,p.goal).error,'')
 assert.equal(toFleet(p.rows,p.goal).length,1)
})
test('A blank project can add and edit tasks, reject cycles, restore archive, duplicate structure without content',async t=>{
 const {create,run}=fixture(t)
 let a=await create('blank')
 assert.throws(()=>preview(a),/分工/)
 const row={title:'设计',prompt:'写出两种替代方案',engine:'native',role:'设计师',dependsOn:[]}
 a=await run('task',{row},a)
 const root=a.tasks[0].id
 a=await run('task',{row:{...row,title:'验证',dependsOn:[root]}},a)
 await assert.rejects(run('task',{task:root,row:{...row,dependsOn:[a.tasks[1].id]}},a),/循环/)
 await assert.rejects(run('remove',{task:root},a),/依赖/)
 await assert.rejects(run('task',{row:{...row,engine:'bad'}} ,a))
 a=await run('note',{text:'本机私有文本'},a)
 const twin=await run('clone',{title:'新议题',goal:'目标二'},a)
 assert.equal(twin.tasks.length,2)
 assert.doesNotMatch(JSON.stringify(twin),/本机私有文本/)
 assert.deepEqual(twin.tasks[1].dependsOn,[twin.tasks[0].id])
 a=await run('archive',{archived:true},a)
 await assert.rejects(run('note',{text:'禁止'},a))
 a=await run('archive',{archived:false},a)
 assert.equal(a.archived,false)
})
test('Model preview makes no call. Confirmation is bound to task, room revision and saved local endpoint',async t=>{
 let calls=0
 const picked={model:'tiny',protocol:'openai',endpoint:'http://127.0.0.1:12111',chosen:true}
 const {create,run}=fixture(t,async p=>{
  if(p.action==='state')return {...picked}
  assert.equal(p.action,'infer')
  assert.ok(p.prompt.includes('对照两个设计方案'))
  calls++
  return {model:'tiny',text:'真实响应'}
 })
 let a=await create(),task=a.tasks[0].id
 let info=await run('prepare',{task},a)
 assert.equal(calls,0)
 assert.equal(info.model,'tiny')
 await assert.rejects(run('infer',{task,token:'fake'},a))
 picked.model='changed'
 await assert.rejects(run('infer',{task,token:info.token},a))
 assert.equal(calls,0)
 info=await run('prepare',{task},a)
 a=await run('infer',{task,token:info.token,prompt:'篡改内容'},a)
 assert.equal(calls,1)
 assert.equal(a.tasks[0].results[0].text,'真实响应')
 assert.equal(a.tasks[0].status,'review')
 await assert.rejects(run('infer',{task,token:info.token},a))
})

test('Cancelling an outstanding call leaves no version, and notes stay opt-in',async t=>{
 let entered,respond,cancelled=0
 const called=new Promise(r=>entered=r)
 const {create,run}=fixture(t,async p=>{
  if(p.action==='state')return {chosen:true,model:'test',endpoint:'http://127.0.0.1:15151',protocol:'openai'}
  if(p.action==='infer'){entered();return new Promise(r=>respond=r)}
  if(p.action==='cancel'){cancelled++;respond({text:'迟到的响应'})}
 })
 const a=await create(),b=await run('note',{text:'保留意见'},a),task=b.tasks[0].id
 assert.doesNotMatch((await run('prepare',{task},b)).prompt,/保留意见/)
 const {token,prompt}=await run('prepare',{task,notes:true},b)
 assert.match(prompt,/保留意见/)
 const pending=run('infer',{task,token},b)
 await called
 await assert.rejects(run('note',{text:'并发'},b))
 await assert.rejects(run('cancel',{token:'wrong'},b))
 assert.equal(cancelled,0)
 await run('cancel',{token},b)
 await assert.rejects(pending,/取消/)
 assert.equal(cancelled,1)
 assert.deepEqual((await run('read',{},b)).tasks[0].results,[])
 await assert.rejects(run('infer',{task,token},b))
})
test('Cannot double-dispatch in-flight reviews or lose history when picking an earlier result',async t=>{
 const {create,run}=fixture(t)
 let a=await create(),task=a.tasks[0].id
 assert.equal((await run('preview',{},a)).rows.length,3)
 a=await run('submit',{task,text:'一版'},a)
 await assert.rejects(run('preview',{},a))
 await assert.rejects(run('remove',{task},a))
 a=await run('revise',{task,text:'润色'},a)
 assert.match(handoff(a,a.tasks[0]),/润色/)
 a=await run('submit',{task,text:'二版'},a)
 a=await run('accept',{task,version:1},a)
 const plan=preview(a)
 assert.equal(plan.rows.length,2)
 assert.match(plan.rows.at(-1).prompt,/一版/)
 assert.doesNotMatch(plan.rows.at(-1).prompt,/二版/)
 const b=await run('clone',{title:'复制结构',goal:'其他目标'},a)
 assert.equal(b.tasks[0].results.length,0)
 assert.equal(b.tasks[0].status,'ready')
})
test('Room API works through the existing live service and has an independent audit trail',async t=>{
 const db=new DatabaseSync(':memory:'),events=[]
 const live=require('../src/live/index.cjs').createLive({db},{trail:{append:(...args)=>events.push(args)}})
 t.after(async()=>{await live.dispose();db.close()})
 const p={round:27,repo:'',domain:'live'}
 const room=await live.run({...p,action:'create',template:'blank',title:'项目一',goal:'目标一'})
 assert.equal((await live.run({...p,action:'read',id:room.id})).title,'项目一')
 assert.deepEqual(events,[[27,'create','ok']])
 await assert.rejects(live.run({...p,action:'list',scope:'workspace'}))
})
test('Selected recipients and deadlines gate handoff. Reusing a room copies optional notes, not outputs',async t=>{
 const {create,run}=fixture(t)
 let a=await create()
 const [x,y,z]=a.tasks
 a=await run('note',{text:'看原型',target:z.id},a)
 assert.equal(a.notes[0].target,z.id)
 for(const t of [x,y]){
  a=await run('submit',{task:t.id,text:'审核完成'},a)
  a=await run('accept',{task:t.id,version:1,targets:t===x?[]:[z.id]},a)
 }
 assert.equal(stage(a,a.tasks[2]),'waiting')
 await assert.rejects(run('preview',{},a))
 await assert.rejects(run('handover',{task:x.id,targets:[y.id]},a))
 a=await run('handover',{task:x.id,targets:[z.id],deadline:'2030-11-10'},a)
 assert.equal(stage(a,a.tasks[2]),'ready')
 assert.equal(a.tasks[0].handover[z.id].deadline,'2030-11-10')
 a=await run('template',{saved:true},a)
 assert.ok((await run('list'))[0].saved)
 const b=await run('clone',{title:'复用',goal:'新目标',notes:true},a)
 assert.equal(b.notes[0].text,'看原型')
 assert.deepEqual(b.tasks[0].handover,{})
 assert.equal(b.tasks[0].results.length,0)
 assert.ok(!b.saved)
})
test('Explicit private notes excluded and private results stay outside model and planner',async t=>{
 const {create,run}=fixture(t,async()=>({chosen:true,protocol:'ollama',endpoint:'http://127.0.0.1:11434',model:'local'}))
 let a=await create()
 const [x,y,z]=a.tasks
 a=await run('note',{text:'私人备注',private:true},a)
 a=await run('note',{text:'项目公开备注'},a)
 for(const task of [x.id,y.id]){
  a=await run('submit',{task,text:'不应外发',private:true},a)
  a=await run('accept',{task,version:1},a)
 }
 const {prompt}=await run('prepare',{task:z.id,notes:true},a)
 assert.doesNotMatch(prompt,/私人备注|不应外发/)
 assert.match(prompt,/项目公开备注/)
 assert.doesNotMatch(JSON.stringify(await run('preview',{notes:true},a)),/私人备注|不应外发/)
})
test('A recipient can return a delivery. The old snapshot stays locked and a receipt cannot be replayed',async t=>{
 const {create,run}=fixture(t)
 let a=await create()
 const [x,y,z]=a.tasks
 for(const task of [x.id,y.id]){
  a=await run('submit',{task,text:'已采用内容'},a)
  await assert.rejects(run('revise',{task,text:'  '},a))
  a=await run('accept',{task,version:1},a)
 }
 assert.equal(a.tasks[0].handover[z.id].version,1)
 await assert.rejects(run('decline',{task:z.id,from:x.id,text:'  '},a))
 a=await run('decline',{task:z.id,from:x.id,text:'缺少文件清单'},a)
 assert.equal(stage(a,a.tasks[2]),'waiting')
 assert.equal(a.tasks[0].returns[0].version,1)
 assert.equal(a.tasks[0].returns[0].text,'缺少文件清单')
 await assert.rejects(run('start',{task:z.id},a))
 await assert.rejects(run('preview',{},a))
 a=await run('handover',{task:x.id,targets:[z.id]},a)
 a=await run('receipt',{task:z.id,from:x.id},a)
 await assert.rejects(run('receipt',{task:z.id,from:x.id},a))
 await assert.rejects(run('decline',{task:z.id,from:x.id,text:'再试'},a))
 a=await run('start',{task:z.id},a)
 assert.ok(a.tasks[0].handover[z.id].received)
 assert.ok(a.tasks[1].handover[z.id].received)
})
test('Concurrent submits preserve the first version, conflicts can append a distinct second version only explicitly',async t=>{
 const {create,run}=fixture(t)
 const a=await create(),task=a.tasks[0].id
 const res=await Promise.allSettled([run('submit',{task,text:'第一份'},a),run('submit',{task,text:'第二份'},a)])
 assert.equal(res.filter(x=>x.status==='fulfilled').length,1)
 const b=await run('read',{},a)
 await assert.rejects(run('submit',{task,text:'第二份'},b))
 const c=await run('alternative',{task,text:'第二份'},b)
 assert.deepEqual(c.tasks[0].results.map(x=>x.text),['第一份','第二份'])
 await assert.rejects(run('alternative',{task,text:'第二份'},c))
})
test('An old model confirmation cannot send after the room changes, or follow another task',async t=>{
 let calls=0
 const {create,run}=fixture(t,async p=>{
  if(p.action==='state')return {chosen:true,protocol:'ollama',endpoint:'http://127.0.0.1:11434',model:'local'}
  calls++
 })
 const a=await create(),task=a.tasks[0].id
 const {token}=await run('prepare',{task},a)
 const b=await run('note',{text:'更新内容'},a)
 await assert.rejects(run('infer',{task,token},b))
 const fresh=await run('prepare',{task},b)
 await assert.rejects(run('infer',{task:b.tasks[1].id,token:fresh.token},b))
 assert.equal(calls,0)
})
test('On-disk SQLite close and reopen retains explicit receipts, scoped templates and archives only',async()=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'patter-hub-'))
 const file=path.join(folder,'hub.sqlite')
 const withRoom=async fn=>{
  const db=new DatabaseSync(file),hub=createHub({db})
  try{return await fn((action,p={},room)=>hub.run({repo,action,id:room?.id,rev:room?.rev,...p}))}
  finally{hub.dispose();db.close()}
 }
 try{
  const room=await withRoom(async run=>{
   let a=await run('create',{title:'校对项目',template:'review',goal:'核对交接存档'})
   const [x,y]=a.tasks
   a=await run('submit',{task:x.id,text:'评审意见'},a)
   a=await run('accept',{task:x.id,version:1},a)
   a=await run('receipt',{task:y.id,from:x.id},a)
   a=await run('template',{saved:true},a)
   return run('archive',{archived:true},a)
  })
  await withRoom(async run=>{
   assert.deepEqual(await run('list',{repo:''}),[])
   const a=await run('read',{},room)
   assert.deepEqual(a,room)
   const restored=await run('archive',{archived:false},a)
   assert.ok(restored.tasks[0].handover.lead.received)
   assert.equal(restored.saved,true)
   assert.equal(stage(restored,restored.tasks[1]),'ready')
  })
 }finally{fs.unlinkSync(file);fs.rmdirSync(folder)}
})
test('Private results and private notes do not enter model revisions, shared previews, or template notes',async t=>{
 const {create,run}=fixture(t)
 const a=await create(),task=a.tasks[0].id
 const b=await run('submit',{task,text:'私密初稿',private:true},a)
 const c=await run('revise',{task,text:'私密意见'},b)
 assert.doesNotMatch(handoff(c,c.tasks[0]),/私密/)
 const d=await run('note',{text:'私密笔记',private:true},c)
 const e=await run('clone',{title:'套用模板',goal:'新项目',notes:true},d)
 assert.doesNotMatch(JSON.stringify(e),/私密/)
})
