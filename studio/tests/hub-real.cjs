'use strict'
const {DatabaseSync}=require('node:sqlite')
const assert=require('node:assert/strict')
const {createLive}=require('../src/live/index.cjs')
async function run(){
 const db=new DatabaseSync(':memory:')
 const service=createLive({db},{trail:{append:()=>{}}})
 const req=(round,action,args)=>service.run({round,action,repo:'',...args})
 try{
  const node={protocol:'openai',endpoint:'http://127.0.0.1:18937'}
  const {models}=await req(17,'probe',node)
  const model=models.find(x=>x==='Qwen2.5-0.5B-Instruct')
  assert.ok(model)
  await req(17,'choose',{...node,model})
  const a=await req(27,'create',{title:'试写',template:'blank',goal:'用一个短句描写湖边清晨'})
  const b=await req(27,'task',{id:a.id,rev:a.rev,row:{title:'只写一句',role:'作者',prompt:'仅输出一句十字以内的中文短句。',engine:'native',dependsOn:[]}})
  const target={id:b.id,rev:b.rev,task:b.tasks[0].id}
  const info=await req(27,'prepare',target)
  assert.ok(info.chosen)
  const c=await req(27,'infer',{...target,token:info.token})
  assert.equal(c.tasks[0].status,'review')
  const x=c.tasks[0].results[0]
  assert.ok(x.text.length>0)
  console.log('PASS real loopback, one reviewed candidate, no auto-approval',x.source,x.text.slice(0,48))
 }finally{await service.dispose();db.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
