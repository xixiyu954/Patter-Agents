'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {begin,openLog,createCabin}=require('../src/live/cabin.cjs')
const {batchPlan,continuation,jobStatus,waiting}=require('../src/cabin-model.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
test('Relay persists only public text and metadata, including in the on-disk DB, WAL and exported artifacts',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'patter-privacy-'))
 const db=new DatabaseSync(path.join(dir,'audit.db'))
 db.exec('PRAGMA journal_mode=WAL')
 const service=createCabin({db,electron:{dialog:{showOpenDialog:async()=>({filePaths:[dir]})}},window:()=>null})
 const request=(action,more)=>service.run({action,...more})
 try{
  const packet={method:'POST',headers:{Authorization:'Bearer private-auth-8493'},patterGateway:true,body:JSON.stringify({model:'demo',messages:[{role:'system',content:'private-instruction-7145'}]})}
  const log=openLog(db)
  const run=async(text)=>{
   const job=begin({getRawDb:()=>db},'https://fixture.invalid/v1/chat/completions',packet)
   const delta={content:text,reasoning_content:'private-thinking-3261',tool_calls:[{function:{arguments:'private-args-4883'}}]}
   const wire='data: '+JSON.stringify({unknown:'private-extra-6753',choices:[{delta}]})+'\n\ndata: [DONE]\n\n'
   const r=job.track(new Response(wire,{headers:{'content-type':'text/event-stream'}}),new AbortController(),()=>{})
   assert.equal(await r.text(),wire)
   return log.read(job.id)
  }
  assert.equal((await run('private-disabled-2568')).text,'')
  await request('preferences',{patch:{captureGateway:true}})
  const result=await run('visible-output-1967')
  assert.equal(result.text,'visible-output-1967')
  const output=await request('export',{id:result.id,format:'md'})
  assert.equal(fs.readFileSync(path.join(output.path,'part-001.md'),'utf8'),result.text)
  const names=fs.readdirSync(dir,{recursive:true}).map(f=>path.join(dir,f)).filter(f=>fs.statSync(f).isFile())
  assert.ok(names.some(f=>f.endsWith('-wal')))
  for(const f of names)assert.doesNotMatch(fs.readFileSync(f).toString(),/private-(disabled|extra|args|auth|instruction|thinking)-/)
  assert.doesNotMatch(JSON.stringify(await request('state')),/visible-output|private-/)
  assert.deepEqual(db.prepare('PRAGMA table_info(studio_transit_chunks)').all().map(r=>r.name),['seq','id','part'])
 }finally{
  await service.dispose();db.close()
  for(const entry of fs.readdirSync(dir,{recursive:true}).reverse()){
   const p=path.join(dir,entry)
   if(fs.statSync(p).isFile())fs.unlinkSync(p);else fs.rmdirSync(p)
  }
  fs.rmdirSync(dir)
 }
})
test('Force-killed writer recovers all complete WAL checkpoints including 8192-unit and timer flushes',async()=>{
 const {spawn}=require('node:child_process'),{once}=require('node:events')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'patter-crash-')),file=path.join(dir,'store.db')
 const writer=spawn(process.execPath,['-e',[
  "const {DatabaseSync}=require('node:sqlite'),{openLog}=require('./src/live/cabin.cjs')",
  "const db=new DatabaseSync(process.argv[1]);db.exec('PRAGMA journal_mode=WAL')",
  "const log=openLog(db),x=log.start({model:'fixture',protocol:'chat',source:'studio',retain:true})",
  "for(let i=0;i<12;i++){x.add('文'.repeat(8192));x.progress(8192*3)}",
  "x.add('尾');x.progress(3);setTimeout(()=>process.stdout.write('saved'),760);setInterval(()=>{},1000)"
 ].join(';'),file],{windowsHide:true})
 const done=once(writer,'exit')
 let timer
 try{
  const result=await Promise.race([once(writer.stdout,'data'),done,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture startup')),10000)})])
  assert.equal(String(result[0]),'saved')
 }finally{
  clearTimeout(timer);writer.kill('SIGKILL');await done
 }
 const db=new DatabaseSync(file)
 try{
  const log=openLog(db),r=log.read(log.state().items[0].id)
  assert.equal(r.text,'文'.repeat(8192*12)+'尾')
  assert.equal(r.state,'cut')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM studio_transit_chunks').get().n,13)
 }finally{db.close();fs.unlinkSync(file);fs.rmdirSync(dir)}
})
test('Timeouts warn before expiry and diagnostics distinguish auth, throttling and server errors',()=>{
 for(const sec of [30,60,1080,3600]){
  for(const r of [{state:'waiting',first:null},{state:'stream',first:1}]){
   const prefs={headerSec:sec,idleSec:sec}
   assert.equal(waiting({...r,updated:10},prefs,1000),false)
   assert.equal(waiting({...r,updated:10},prefs,sec*1000-100),true)
  }
 }
 assert.match(jobStatus({state:'error',http:429}),/限流/)
 assert.match(jobStatus({state:'error',http:401}),/鉴权/)
 assert.match(jobStatus({state:'error',http:503}),/上游/)
})
test('Batch input guards and continuation preserve complete characters and fenced code context',()=>{
 for(const n of [1,9,0,1.5])assert.throws(()=>batchPlan('设计场景',n))
 for(const n of [2,8])assert.equal(batchPlan('设计场景',n).rows.length,n)
 const t=continuation({text:'背景\n~~~python\n'+('🛶hello\n'.repeat(440))+'最后一行'})
 assert.ok(t.includes('最后一行')&&t.includes('未闭合'))
 assert.ok(t.length<2670)
 assert.ok(t.isWellFormed())
})
test('Close prompt is limited to active requests, keeps default cancel and only offers background when tray is available',t=>{
 const {closeDecision}=require('../src/live/cabin.cjs')
 const db=new DatabaseSync(':memory:'),owner={getRawDb:()=>db},log=openLog(db)
 t.after(()=>db.close())
 let pick=0,last
 const choose=tray=>closeDecision({dialog:{showMessageBoxSync:(_,opts)=>{last=opts;return pick}}},owner,{},tray)
 assert.equal(choose(true),'')
 const job=log.start({model:'m',source:'studio',protocol:'chat',retain:true})
 job.add('尾段')
 assert.equal(choose(false),'cancel')
 assert.equal(last.defaultId,0)
 assert.equal(last.buttons.length,2)
 pick=1
 assert.equal(choose(true),'tray')
 assert.equal(log.pending.size,1)
 assert.equal(choose(false),'exit')
 assert.equal(log.read(job.id).text,'尾段')
 assert.equal(log.read(job.id).state,'cut')
 assert.equal(choose(false),'')
})
