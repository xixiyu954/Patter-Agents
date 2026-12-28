'use strict'
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
const {createLive}=require('../src/live/index.cjs')
const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'studio-usage-'))
const file=path.join(home,'test.db')
const db=new DatabaseSync(file)
for(const root of ['runtime','extensions'])for(const name of fs.readdirSync(root+'/out/main/db/p621Schema')){
 if(name!=='index.js')for(const sql of require('../'+root+'/out/main/db/p621Schema/'+name).sql)db.exec(sql)
}
db.exec("CREATE TABLE usage_logs(cost_cny REAL,prompt_tokens INTEGER,completion_tokens INTEGER,ok INTEGER,created_at TEXT)")
;(async()=>{
 const session=createLive({db,home,electron:{app:{getVersion:()=> '9.3.1-local.1'}},window:()=>null})
 const request=(round,action,object={})=>session.run({round,action,...object})
 try{
  session.start()
  assert.equal((await request(23,'state')).session.firstBoot,true)
  const report=await request(16,'check')
  assert.equal(report.ready,true,JSON.stringify(report.items))
  const endpoint=process.env.PATTER_LOCAL_LLM
  if(endpoint){
   assert.equal(endpoint,'http://127.0.0.1:18937')
   const config={protocol:'openai',endpoint}
   const {models}=await request(17,'probe',config)
   assert.ok(models.includes('Qwen2.5-0.5B-Instruct'))
   const saved={...config,model:models[0]}
   await request(17,'choose',saved)
   const result=await request(17,'infer',{...saved,prompt:'只输出 2 加 3 的结果。'})
   assert.ok(result.text.includes('5'))
   const stats=await request(9,'state')
   assert.equal(stats.localCalls,1)
   assert.equal(stats.localTokens,result.tokens)
   console.log('PASS local CPU inference through production service, model',models[0],result.tokens,'output tokens,',result.ms,'ms')
   const pending=request(17,'infer',{...saved,prompt:'用诗的形式描写一整年从春天到冬天的景色，写一百行。'})
   await new Promise(r=>setTimeout(r,90));await request(17,'cancel')
   await assert.rejects(pending)
   assert.equal((await request(9,'state')).localCalls,1)
   console.log('PASS cancel does not count as a completed inference')
  }
  const log=await request(20,'audit')
  assert.ok(log.ok)
  assert.ok(log.items.some(x=>x.round===16))
  assert.doesNotMatch(JSON.stringify(log),/只输出|诗的形式|Qwen/)
  console.log('PASS service registration, live SQLite health, audit ledger')
 }finally{
  await session.dispose();db.close()
  for(const suffix of ['','-wal','-shm','.clean-shutdown']){
   const name=file+suffix
   if(fs.lstatSync(name,{throwIfNoEntry:false})?.isFile())fs.unlinkSync(name)
  }
  fs.rmdirSync(home)
 }
})().catch(e=>{console.error(e);process.exitCode=1})
