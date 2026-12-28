'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createDesk,workspaceScope}=require('../src/desk.cjs')
const {templates}=require('../src/plan')
const setup=()=>{
 const db=new DatabaseSync(':memory:')
 for(const root of ['runtime','extensions'])for(const name of require('node:fs').readdirSync(root+'/out/main/db/p621Schema')){
  if(name!=='index.js')for(const sql of require('../'+root+'/out/main/db/p621Schema/'+name).sql)db.exec(sql)
 }
 return {desk:createDesk({getRawDb:()=>db}),db}
}
test('IPC · 主进程限制项目边界，不能由页面直传数据库键',async()=>{
 const {desk,db}=setup()
 const a=String.raw`C:\Example Project`,b='C:/Second'
 assert.equal(workspaceScope(a),workspaceScope('c:/EXAMPLE PROJECT/'))
 assert.notEqual(workspaceScope(a),workspaceScope(b))
 await assert.rejects(desk({domain:'library',action:'list',layer:'project',repo:''}))
 await assert.rejects(desk({domain:'library',action:'list',scope:'global'}))
 await assert.rejects(desk({domain:'retired',action:'send'}))
 await desk({domain:'library',action:'save',repo:a,layer:'project',text:'下周再聊'})
 const list=repo=>desk({domain:'library',action:'list',repo,layer:'project'})
 assert.equal((await list(b)).total,0)
 assert.equal((await list(a)).total,1)
 assert.equal((await desk({domain:'library',action:'list',layer:'global'})).total,0)
 db.close()
})
test('工作流 · 本地预演无写入，真实保存后可重开修改',async()=>{
 const {desk,db}=setup()
 const item={domain:'flows',layer:'global',kind:'dev',goal:'加一个筛选框',rows:templates('dev')}
 const r=await desk({...item,action:'preview'})
 assert.equal(r.dryRun,true);assert.equal(r.batches.length,3)
 assert.equal((await desk({domain:'flows',action:'list',layer:'global'})).total,0)
 const saved=await desk({...item,action:'save'})
 const req={domain:'flows',layer:'global',id:saved.items[0].id}
 assert.equal((await desk({...req,action:'open'})).goal,item.goal)
 assert.equal((await desk({...req,action:'remove'})).total,0)
 db.close()
})
test('09 · 报价由用户输入，空报价和非法金额不产生预测',async()=>{
 const {desk,db}=setup()
 const req={domain:'lab',action:'quote',units:2000,price:3,limit:5}
 assert.deepEqual(await desk(req),{estimated:6,allowed:false})
 await assert.rejects(desk({...req,price:''}))
 await assert.rejects(desk({...req,limit:-1}))
 db.close()
})
test('每轮均有可执行的检查，演练和诊断不写入主库',async()=>{
 const {desk,db}=setup()
 const count=()=>db.prepare('SELECT total_changes() AS n').get().n
 const before=count()
 for(let id=1;id<=22;id++){
  const result=await desk({domain:'lab',action:'inspect',id})
  assert.ok(result.detail.length>4,String(id))
 }
 assert.equal(count(),before)
 await assert.rejects(desk({domain:'lab',action:'inspect',id:23}))
 db.close()
})
test('审批中断只保留不含内容的标记，重启不重试，旧回执不会清理新请求',async()=>{
 const values=new Map()
 const db={getSetting:(k,d)=>values.get(k)??d,setSetting:(k,v)=>values.set(k,v)}
 const invoke=(action,id)=>createDesk(db)({domain:'review',action,id,goal:'私密目标'})
 const a=await invoke('begin')
 assert.ok(a.pending)
 assert.equal((await invoke('peek')).id,a.id)
 await assert.rejects(invoke('begin'))
 assert.doesNotMatch(JSON.stringify([...values]),/私密目标/)
 await invoke('finish',a.id)
 const b=await invoke('begin')
 assert.notEqual(a.id,b.id)
 await assert.rejects(invoke('finish',a.id))
 assert.equal((await invoke('peek')).id,b.id)
 assert.equal((await invoke('finish',b.id)).pending,false)
})
test('中断核对 · 只在重启遇到未结束的舰队时标记，保留已有回执，不读取目标或改写快照',async()=>{
 const {recordInterrupted}=require('../src/desk.cjs')
 const snapshot='stage67.fleetSessions',key='studio860.unfinished'
 const saved=new Map()
 const db={getSetting:(k,d)=>saved.get(k)??d,setSetting:(k,v)=>saved.set(k,v)}
 const load=status=>JSON.stringify([{fleetId:'f1',goal:'不要复制',workers:[{status}]}])
 for(const raw of ['null','{','{}','[]','[{}]',...['awaiting_review','failed','completed','aborted'].map(load)]){
  saved.set(snapshot,raw)
  recordInterrupted(db)
  assert.equal(saved.has(key),false)
  assert.equal(saved.get(snapshot),raw)
 }
 for(const s of ['queued','running']){
  saved.set(snapshot,load(s))
  recordInterrupted(db)
  const id=saved.get(key)
  assert.match(id,/^[a-f0-9-]{36}$/)
  recordInterrupted(db)
  assert.equal(saved.get(key),id)
  assert.equal(saved.get(snapshot),load(s))
  assert.equal(saved.size,2)
  await createDesk(db)({domain:'review',action:'finish',id})
  saved.set(snapshot,load('aborted'))
  recordInterrupted(db)
  assert.equal((await createDesk(db)({domain:'review',action:'peek'})).pending,false)
 }
})
