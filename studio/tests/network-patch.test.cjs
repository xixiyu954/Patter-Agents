'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs')
const {openLog,begin,guardedFetch,createCabin}=require('../src/live/cabin.cjs')
const url='https://fixture.invalid/v1/responses'
const request={method:'POST',body:JSON.stringify({model:'demo',stream:true,input:'do not store',reasoning:{effort:'max'}})}
const patches=require('../src/network-patch.cjs')
const once=(s,from,to)=>{assert.equal(s.split(from).length,2);return s.replace(from,()=>to)}
function transformed(file){
 return patches.patch(file,fs.readFileSync('runtime/'+file,'utf8'),once)
}
function createNetwork(t,fetchImpl){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const network=transformed('out/main/services/network/networkProxyService.js')
 const result={}
 const resolve=name=>name.endsWith('cabin.cjs')?require('../src/live/cabin.cjs'):require('../runtime/out/main/services/network/'+name)
 new Function('module','require',network)(result,resolve)
 const service=new result.exports.NetworkProxyService({getRawDb:()=>db,v3:{getNetworkSettings:()=>({requestTimeoutMs:20})}},{fetchImpl})
 return {db,service,log:openLog(db)}
}
test('Packaged network wrapper isolates normal request deadlines, keeps streaming past previous deadlines and passes the new idle bound to providers',async t=>{
 const data='data: {"type":"response.output_text.delta","delta":"中文片段"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n'
 const {service,log}=createNetwork(t,async (endpoint,params)=>{
  await new Promise(r=>setTimeout(r,50))
  params.signal.throwIfAborted()
  return new Response(data,{headers:{'content-type':'text/event-stream'}})
 })
 await assert.rejects(service.fetch('https://fixture.invalid/v1/models'))
 assert.equal(log.state().items.length,0)
 const resp=await service.fetch(url,request)
 assert.ok(resp.body.patterIdleMs>15*60*1000)
 const {consumeResponsesStream}=require('../runtime/out/main/services/responsesProtocol.js')
 const output=await consumeResponsesStream(resp,{startMs:Date.now()})
 assert.equal(output.status,'completed')
 assert.equal(output.content,'中文片段')
 assert.equal(log.state().items[0].state,'done')
})
test('Scaled header timer aborts a silent fetch and explicitly records no output',async t=>{
 const {db,log}=createNetwork(t)
 const job=begin({getRawDb:()=>db},url,request),ctrl=new AbortController()
 job.headerMs=35
 await assert.rejects(guardedFetch(job,()=>new Promise((_,fail)=>ctrl.signal.addEventListener('abort',()=>fail(Error('header')))),ctrl,()=>{}),/响应头/)
 assert.equal(log.read(job.id).state,'header')
 assert.equal(log.read(job.id).text,'')
})
test('Patch chain binds script and command upper limits at every validation and execution boundary and keeps user approval',()=>{
 const registry=transformed('out/main/services/agent/toolRegistry.js')
 for(const item of ['workspace.runCommand','script.run']){
  const chunk=registry.slice(registry.indexOf('name: "'+item+'"')).slice(0,1200)
  assert.match(chunk,/1800000/)
  assert.match(chunk,/1810000/)
  assert.match(chunk,/always_confirm/)
 }
 assert.match(transformed('out/stage12/main/workstation/localScriptRunner.js'),/min\(1_800_000,/)
 assert.match(transformed('out/stage12/main/services/workspaceEngineeringTools.js'),/MAX_COMMAND_TIMEOUT_MS = 1_800_000/)
 assert.match(transformed('out/main/services/productionAdapters.js'),/stream: true,\s+\.\.\.\(wireTools/)
 const gw=transformed('out/main/services/gatewayServer.js')
 assert.match(gw,/if \(res\.headersSent \|\| res\.destroyed\)/)
 for(const f of patches.files)assert.doesNotThrow(()=>new Function(transformed(f)))
})
test('A real shutdown between packets keeps committed text, interrupted state, visible-only export and cannot overwrite user files',async()=>{
 const path=require('node:path'),os=require('node:os'),cp=require('node:child_process')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'patter-stream-recover-')),file=path.join(dir,'store.db')
 const record=cp.spawnSync(process.execPath,['-e',[
  "const {DatabaseSync}=require('node:sqlite'),{openLog}=require('./src/live/cabin.cjs')",
  "const log=openLog(new DatabaseSync(process.argv[1]))",
  "const x=log.start({model:'fixture',protocol:'chat',source:'studio',retain:true})",
  "x.add('资料'.repeat(60000));x.progress(360000);process.exit(20)"
 ].join(';'),file])
 assert.equal(record.status,20)
 const db=new DatabaseSync(file)
 const service=createCabin({db,electron:{dialog:{showOpenDialog:async()=>({filePaths:[dir]})}},window:()=>null})
 const state=await service.run({action:'state'})
 const id=state.items[0].id
 assert.equal(state.items[0].state,'cut')
 const a=await service.run({action:'export',id,split:true})
 const b=await service.run({action:'export',id})
 assert.notEqual(a.path,b.path)
 const data=fs.readdirSync(a.path).filter(x=>x.endsWith('.txt')).sort().map(n=>fs.readFileSync(path.join(a.path,n),'utf8')).join('')
 assert.equal(data,'资料'.repeat(60000))
 assert.equal(data,fs.readFileSync(path.join(b.path,'part-001.txt'),'utf8'))
 for(const output of [a.path,b.path]){
  assert.equal(path.dirname(output),dir)
  for(const f of fs.readdirSync(output))fs.unlinkSync(path.join(output,f))
  fs.rmdirSync(output)
 }
 service.dispose();db.close();fs.unlinkSync(file);fs.rmdirSync(dir)
})

test('Virtual clock crosses the 5, 10 and 15 minute boundaries, then times out only on continuous silence',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()})
 let wire,upstream,calls=0,release
 const waiting=new Promise(resolve=>{release=resolve})
 const {log,service}=createNetwork(t,async (_,init)=>{
  calls++;upstream=init.signal
  await waiting
  upstream.throwIfAborted()
  return new Response(new ReadableStream({start(c){wire=c}}),{headers:{'Content-Type':'text/event-stream'}})
 })
 const task=service.fetch(url,request)
 const tick=ms=>t.mock.timers.tick(ms)
 for(const step of [300000,300000,300000]){
  tick(step)
  assert.equal(upstream.aborted,false)
  assert.equal(log.state().items[0].state,'waiting')
 }
 release()
 const response=await task,reader=response.body.getReader()
 const delta='data: '+JSON.stringify({type:'response.output_text.delta',delta:'中'.repeat(67000)})+'\n\n'
 wire.enqueue(Buffer.from(delta))
 await reader.read()
 const id=log.state().items[0].id
 assert.equal(log.read(id).chars,67000)
 tick(900000)
 assert.equal(upstream.aborted,false)
 wire.enqueue(Buffer.from(': heartbeat\n\n'))
 await reader.read()
 tick(959999)
 assert.equal(upstream.aborted,false)
 const end=assert.rejects(reader.read(),/空闲/)
 tick(1)
 await end
 assert.equal(log.read(id).state,'idle')
 assert.equal(log.read(id).text,'中'.repeat(67000))
 assert.equal(upstream.aborted,true)
 assert.equal(calls,1)
})
test('A provider severing a silent request at five minutes is surfaced once with no invented output',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()})
 let calls=0
 const {log,service}=createNetwork(t,async ()=>new Promise((_,reject)=>{
  calls++;setTimeout(()=>reject(Error('upstream closed')),300000)
 }))
 const rejected=assert.rejects(service.fetch(url,request),/upstream closed/)
 t.mock.timers.tick(300000)
 await rejected
 const row=log.state().items[0]
 assert.equal(row.state,'error')
 assert.equal(row.bytes,0)
 assert.equal(log.read(row.id).text,'')
 assert.equal(calls,1)
})
