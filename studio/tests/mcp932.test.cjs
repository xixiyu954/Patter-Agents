'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const engine=name=>require('../extensions/out/main/p621/'+name)
async function waitFor(fn){
 const deadline=Date.now()+3000
 while(!fn()){if(Date.now()>deadline)throw Error('等待本机服务超时');await delay(5)}
}
async function fixture(t){
 const sockets=new Set(),mapping=new Map(),faults=[]
 const stats={connections:0,requests:0,calls:0,active:0,peak:0,initialized:0,answers:[],authHeaders:0}
 let description='返回输入编号'
 const server=http.createServer(async(req,res)=>{
  stats.requests++
  if(req.headers.authorization||req.headers.cookie)stats.authHeaders++
  const raw=[]
  for await(const c of req)raw.push(c)
  const {id,method,params}=JSON.parse(Buffer.concat(raw))
  const sid=req.headers['mcp-session-id']
  const reply=result=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({jsonrpc:'2.0',id,result}))}
  if(method==='initialize'){
   if(sid)faults.push('initializer forwarded session')
   const session=randomUUID()
   stats.initialized++
   mapping.set(session,{path:req.url,socket:req.socket})
   res.setHeader('Mcp-Session-Id',session)
   return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}}})
  }
  const current=mapping.get(sid)
  if(!current||current.path!==req.url){faults.push('wrong session or service');res.writeHead(400);return res.end()}
  if(method==='notifications/initialized'){res.writeHead(202);return res.end()}
  if(method==='tools/list')return reply({tools:[{name:'echo',description,inputSchema:{type:'object',properties:{value:{type:'integer'}},required:['value']}}]})
  if(method!=='tools/call'){res.writeHead(400);return res.end()}
  if(current.called)faults.push('duplicate call')
  current.called=true
  const n=params.arguments.value
  stats.calls++;stats.active++;stats.peak=Math.max(stats.peak,stats.active)
  res.once('close',()=>stats.active--)
  if(n===-1)return // Hold this connection for cancellation and timeout tests.
  if(n===-2){res.writeHead(503);return res.end()}
  if(n===-3){req.socket.destroy();return}
  if(n===-4){res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: '+JSON.stringify({jsonrpc:'2.0',id,result:{content:[{type:'text',text:'ok SSE'}]}})+'\n\n');return}
  if(n===-5){res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(': waiting\n\n');return}
  await delay(45+Math.abs(4-n)*2)
  stats.answers.push(n)
  reply({content:[{type:'text',text:'ok '+n}]})
 })
 server.on('connection',s=>{stats.connections++;sockets.add(s);s.once('close',()=>sockets.delete(s))})
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const prefix='http://127.0.0.1:'+server.address().port
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r))})
 async function app(module='../src/live/vault.cjs'){
  const db=new DatabaseSync(':memory:')
  const confirms=[]
  const dialog={async showMessageBox(){return {response:await (confirms.shift()?.()??0)}}}
  const vault=require(module).createVault({db,engine,electron:{dialog},window:()=>null})
  t.after(()=>{vault.dispose();db.close()})
  const repo='D:/test-sandbox'
  const run=(action,params={})=>vault.run({round:8,repo,action,...params})
  async function add(name){
   const {id}=await run('add',{url:prefix+'/'+name})
   await run('discover',{id})
   return id
  }
  const call=(id,value,params={})=>run('call',{id,name:'echo',args:JSON.stringify({value}),operationId:randomUUID(),timeout:3,...params})
  return {vault,db,run,add,call,confirms}
 }
 return {app,stats,sockets,faults,change:text=>description=text}
}
test('MCP · 1/3/5 isolated logical sessions, transport reuse, abort, manifest changes and recovery',async t=>{
 const {app,stats,sockets,faults,change}=await fixture(t)
 const {add,run,call,confirms,vault}=await app()
 const id=await add('mcp'),other=await add('other')
 await waitFor(()=>!sockets.size)
 const result={runtime:process.version,platform:process.platform,measurement:'In-memory SQLite + loopback Streamable HTTP fixture. No remote model, stdio process or real credentials. One initialize, notification, list, call per operation. Synthetic 45–53 ms endpoint. Wall time includes fixture delay. Setup and teardown excluded.',batches:[]}
 async function measure(n,invoke,mode){
  const initial={...stats}
  stats.peak=0
  const rssStart=process.memoryUsage().rss
  const start=performance.now()
  const work=Array.from({length:n},(_,i)=>i)
  const values=[]
  if(mode==='legacy-serial'){for(const k of work)values.push(await invoke(k))}
  else values.push(...await Promise.all(work.map(invoke)))
  const durationMs=+(performance.now()-start).toFixed(2)
  assert.deepEqual(values.map(v=>v.text),work.map(k=>'ok '+k))
  await waitFor(()=>!sockets.size)
  const diff=key=>stats[key]-initial[key]
  const row={mode,n,requests:diff('requests'),tcpConnections:diff('connections'),logicalSessions:diff('initialized'),maxActiveCalls:stats.peak,completed:diff('calls'),openSocketsAfter:sockets.size,durationMs,rssBeforeBytes:rssStart,rssAfterBytes:process.memoryUsage().rss}
  assert.equal(row.logicalSessions,n)
  assert.equal(row.requests,n*4)
  assert.equal(row.tcpConnections,mode==='legacy-serial'?n*4:n)
  assert.equal(row.completed,n)
  assert.equal(row.maxActiveCalls,mode==='legacy-serial'?1:n)
  result.batches.push(row)
 }
 if(process.env.PATTER_MCP_BASELINE){
  const older=await app(path.resolve(process.env.PATTER_MCP_BASELINE,'src/live/vault.cjs'))
  const legacy=await older.add('legacy')
  await waitFor(()=>!sockets.size)
  for(const n of [1,3,5])await measure(n,i=>older.call(legacy,i),'legacy-serial')
 }
 for(const n of [1,3,5])await measure(n,i=>call(id,i),'isolated-keepalive')
 const active=randomUUID()
 const hanging=assert.rejects(call(id,-1,{operationId:active}),/停止/)
 await waitFor(()=>stats.active===1)
 await assert.rejects(call(id,1,{operationId:active}),/编号/)
 await assert.rejects(run('discover',{id}),/等待/)
 await assert.rejects(vault.run({round:18,action:'choose'}),/等待/)
 assert.equal((await run('cancel',{id:other,operationId:active})).stopped,false)
 assert.equal((await run('cancel',{id,operationId:active,repo:'D:/different'})).stopped,false)
 const remaining=call(id,7)
 await waitFor(()=>stats.active===2)
 assert.equal((await run('cancel',{id,operationId:active})).stopped,true)
 await hanging
 assert.equal((await remaining).text,'ok 7')
 const prev=stats.calls
 await assert.rejects(call(id,-2),/503/)
 await assert.rejects(call(id,-3))
 assert.equal(stats.calls-prev,2)
 assert.equal((await call(id,-4)).text,'ok SSE')
 await assert.rejects(call(id,-5,{timeout:1}),/超时/)
 assert.equal((await call(id,4)).text,'ok 4')
 change('修订后的清单')
 const before=stats.calls
 await assert.rejects(call(id,2),/变化/)
 assert.equal(stats.calls,before)
 await run('discover',{id})
 const onHold=assert.rejects(call(id,-1),/停止/)
 await waitFor(()=>stats.active===1)
 await run('discover',{id:other})
 const independent=call(other,3)
 await run('disable',{id})
 await onHold
 assert.equal((await independent).text,'ok 3')
 await assert.rejects(call(id,2),/启用/)
 await run('discover',{id})
 assert.equal((await call(id,1)).text,'ok 1')
 let release
 confirms.push(()=>new Promise(r=>{release=r}))
 const pending=assert.rejects(call(id,5),/停止/)
 await waitFor(()=>release)
 const beforeRemove=stats.requests
 await run('remove',{id})
 release(0)
 await pending
 assert.equal(stats.requests,beforeRemove)
 const onExit=assert.rejects(call(other,-1),/停止/)
 await waitFor(()=>stats.active===1)
 vault.dispose()
 await onExit
 await waitFor(()=>!sockets.size)
 assert.deepEqual(faults,[])
 assert.equal(stats.authHeaders,0)
 result.checks={wrongServerCancelRejected:true,wrongWorkspaceCancelRejected:true,writeBlockedDuringCalls:true,independentCancel:true,changedManifestBlocked:true,staleApprovalBlocked:true,disableDoesNotCancelOthers:true,timeoutRecovered:true,ambiguousFailureNotReplayed:true,sse:true,exitReleasedAllSockets:true,sessionViolations:faults.length,credentialsForwarded:stats.authHeaders}
 console.log(JSON.stringify(result.batches))
 if(process.env.PATTER_MCP_EVIDENCE)fs.writeFileSync(process.env.PATTER_MCP_EVIDENCE,JSON.stringify(result,null,2)+'\n')
})
