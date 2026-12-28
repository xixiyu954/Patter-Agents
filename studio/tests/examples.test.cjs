'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {createVault}=require('../src/live/vault.cjs')
const examples=path.resolve(__dirname,'../examples')
test('08 / 20 · supplied loopback tools, skill, plugin, upgrade and rollback work in an empty profile',async t=>{
 const db=new DatabaseSync(':memory:')
 const queue=['SKILL.md','publisher.pub','review-1.json','review-2.json'].map(name=>path.join(examples,name))
 const dialog={showOpenDialog:async()=>({filePaths:[queue.shift()]}),showMessageBox:async()=>({response:0})}
 const client=createVault({electron:{dialog},home:examples,db,window:()=>null,engine:n=>require('../extensions/out/main/p621/'+n)})
 t.after(()=>{client.dispose();db.close()})
 const use=(round,action,p={})=>client.run({round,action,...p})
 const service=require('../examples/text-tools.cjs').createServer()
 await new Promise((resolve,reject)=>service.once('error',reject).listen(0,'127.0.0.1',resolve))
 t.after(()=>service.close())
 const url='http://127.0.0.1:'+service.address().port+'/mcp'
 const {id}=await use(8,'add',{url})
 const {tools}=await use(8,'discover',{id})
 assert.equal(tools.length,2)
 const text='今晚整理笔记\n今晚整理笔记\n复查文稿'
 const call=name=>use(8,'call',{id,name,args:JSON.stringify({text})})
 assert.equal((await call('unique_lines')).text,'今晚整理笔记\n复查文稿')
 assert.match((await call('text_counts')).text,/非空行 3/)
 const skill=await use(8,'skillPreview')
 await use(8,'skillSave',{token:skill.token})
 assert.match((await use(8,'skillRead',{name:skill.name})).body,/行动项/)
 const key=await use(20,'trustPreview')
 await use(20,'trust',{token:key.token})
 const args={id:'studio.review',input:'明日交付'}
 const read=async()=>(await use(20,'render',args)).text
 for(let i=1;i<=2;i++){
  const {token}=await use(20,'inspect')
  await use(20,'install',{token})
  assert.match(await read(),/明日交付/)
 }
 assert.match(await read(),/回退方案/)
 await use(20,'rollback',args)
 assert.doesNotMatch(await read(),/回退方案/)
 await use(20,'revoke',{fingerprint:key.fingerprint})
 await assert.rejects(read())
 assert.equal(queue.length,0)
})
