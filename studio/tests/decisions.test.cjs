'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createDesk}=require('../src/desk.cjs')
const repo='D:/project/demo',other='D:/other/demo'
const initial={action:'save',text:'保留原始素材，仅标注授权状态。',source:'分镜校对 · 第 6 条'}
function harness(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 for(const root of ['runtime','extensions'])for(const name of require('node:fs').readdirSync(root+'/out/main/db/p621Schema')){
  if(name!=='index.js')for(const sql of require('../'+root+'/out/main/db/p621Schema/'+name).sql)db.exec(sql)
 }
 const database={getRawDb:()=>db},desk=createDesk(database)
 const call=packet=>desk({domain:'decisions',repo,layer:'project',...packet})
 return {call,db,database}
}
test('项目规则 · 不回退到全局，拒绝相对路径和伪造范围，同名目录隔离',async t=>{
 const {call}=harness(t)
 for(const packet of [{layer:'global'},{scope:'global'},{repo:''},{repo:'项目'},{repo:'\\项目'},{repo:'\\\\?\\C:\\project'}])await assert.rejects(call({...initial,...packet}))
 const r=await call(initial)
 assert.equal(r.revision,1)
 assert.equal((await call({action:'list',repo:'d:\\PROJECT\\demo\\'})).total,1)
 assert.equal((await call({action:'list',repo:other})).total,0)
 for(const action of ['history','edit','revoke','verify'])await assert.rejects(call({...r,action,rows:[r],repo:other}))
})
test('项目规则 · 更新及撤销只追加版本，旧引用、伪造文本和重复项不得通过交接',async t=>{
 const {call,database}=harness(t)
 const first=await call(initial)
 const verify=rows=>call({action:'verify',rows})
 assert.equal(await verify([first]),true)
 await assert.rejects(verify([{...first,text:'改写正文'}]))
 await assert.rejects(verify([first,first]))
 const second=await call({...first,action:'edit',text:'输出 CSV 清单，不改动文件。',source:'第 2 次校对'})
 assert.equal(second.revision,2)
 await assert.rejects(verify([first]))
 await assert.rejects(call({...first,action:'revoke'}))
 assert.equal((await call({action:'list',query:'csv'})).total,1)
 assert.equal((await call({action:'list',query:'校对'})).total,1)
 assert.equal((await call({action:'list',query:'保留原始'})).total,0)
 const third=await call({...second,action:'revoke'})
 await assert.rejects(verify([second]))
 await assert.rejects(verify([third]))
 assert.equal((await call({action:'list'})).total,0)
 assert.equal((await call({action:'list',filter:'all'})).items[0].state,'revoked')
 const restored=await call({...third,action:'edit'})
 assert.equal(restored.revision,4)
 const history=await createDesk(database)({domain:'decisions',action:'history',id:first.id,layer:'project',repo})
 assert.deepEqual(history.items.map(item=>item.revision),[4,3,2,1])
 assert.equal(history.items[3].text,initial.text)
})
test('项目规则 · 仅接受当前项目已确认的来源，原文删除或修改后立即禁止引用',async t=>{
 const {call}=harness(t)
 const memory=(action,p)=>call({domain:'library',action,...p})
 const note=(await memory('save',{text:'内部资料标记'.repeat(400)})).items[0]
 const payload={...initial,memoId:note.id,memoUpdatedAt:note.updatedAt}
 await assert.rejects(call({...payload,repo:other}))
 const first=await call(payload)
 assert.ok(!(JSON.stringify(await call({action:'list'}))).includes('内部资料标记'))
 assert.equal((await call({action:'origin',id:first.id})).text.length,note.text.length)
 const revised=(await memory('edit',{...note,text:'修订版'})).items[0]
 assert.equal((await call({action:'list'})).total,0)
 assert.equal((await call({action:'list',filter:'all'})).items[0].state,'stale')
 await assert.rejects(call({action:'verify',rows:[first]}))
 await assert.rejects(call({action:'origin',id:first.id}))
 const second=await call({...first,action:'edit',memoUpdatedAt:revised.updatedAt})
 await memory('remove',{id:note.id})
 await assert.rejects(call({action:'verify',rows:[second]}))
 assert.equal((await call({action:'list'})).total,0)
})
test('项目规则 · 正文和来源限长，敏感字段被遮盖，查询使用字面量',async t=>{
 const {call}=harness(t)
 for(const values of [{source:''},{source:'a'.repeat(161)},{text:'a'.repeat(481)},{text:''},{text:'\0'},{text:'\ud800'}]){
  await assert.rejects(call({...initial,...values}))
 }
 const r=await call({...initial,text:'token=hideThisNow123',source:'password=hideThatNow123'})
 assert.doesNotMatch(r.text+r.source,/hide/)
 assert.equal((await call({action:'list',query:'%'})).total,0)
 await assert.rejects(call({action:'list',filter:'global'}))
 await assert.rejects(call({action:'list',offset:-1}))
})
test('项目规则 · 检索分页不遗漏历史决定和失效记录',async t=>{
 const {call}=harness(t)
 for(let i=0;i<55;i++)await call({...initial,source:'记录 '+i})
 const first=await call({action:'list'}),second=await call({action:'list',offset:first.items.length})
 assert.equal(first.total,55)
 assert.equal(first.items.length,50)
 assert.equal(new Set([...first.items,...second.items].map(item=>item.id)).size,55)
})
test('交接接口 · 严格的候选字段、作用域内通知与确认前重验',async t=>{
 const {call}=harness(t)
 const {requestDecisions,listDecisions,subscribeDecisions,verifyDecisions}=require('../src/decisions.cjs')
 const old=global.window
 global.window=new EventTarget()
 t.after(()=>{if(old===undefined)delete global.window;else global.window=old})
 let requests=0,notices=0
 window.patter={studioDesk:async p=>{
  requests++
  try{return {ok:true,data:await call(p)}}catch(e){return {ok:false,error:e.message}}
 }}
 assert.deepEqual(await listDecisions(''),[])
 assert.equal(requests,0)
 const off=subscribeDecisions(repo,()=>notices++)
 await requestDecisions(other,'save',initial)
 assert.equal(notices,0)
 await requestDecisions('d:\\PROJECT\\demo\\','save',initial)
 assert.equal(notices,1)
 const selected=await listDecisions(repo)
 assert.deepEqual(Object.keys(selected[0]).sort(),['id','revision','source','text','updatedAt'])
 assert.equal(await verifyDecisions(repo,selected),true)
 off()
 await requestDecisions(repo,'revoke',selected[0])
 assert.equal(notices,1)
 await assert.rejects(verifyDecisions(repo,selected))
 await assert.rejects(verifyDecisions('',selected))
})
