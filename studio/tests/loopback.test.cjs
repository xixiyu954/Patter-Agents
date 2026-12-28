'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {createCabin,begin,guardedFetch}=require('../src/live/cabin.cjs')
const env={model:'demo',siteId:'site',keyId:'demo-a'}
async function fixture(t){
 const db=new DatabaseSync(':memory:')
 let calls=0,clip='',received=[],writes=[],auth='',allowed=true
 const upstream=http.createServer(async(req,res)=>{
  calls++
  auth=req.headers.authorization
  let s='';for await(const data of req)s+=data
  const data=JSON.parse(s)
  received.push(data)
  if(data.fake==='limited'){res.writeHead(429,{'Retry-After':'18'});res.end('provider diagnostic');return}
  if(data.fake==='empty'){res.writeHead(402);res.end('provider diagnostic');return}
  if(data.fake==='notice'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'provider diagnostic'}}));return}
  if(data.fake==='nested'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({response:{status:'failed',output_text:'provider diagnostic'}}));return}
  if(data.fake==='json'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'visible'}}],usage:{completion_tokens:11}}));return}
  if(data.fake==='http'){res.writeHead(503);res.end('not safe');return}
  if(data.fake==='slow'){await new Promise(r=>setTimeout(r,120))}
  res.writeHead(200,{'content-type':'text/event-stream'})
  const add=s=>res.write('data: '+JSON.stringify({choices:[{delta:{content:s}}]})+'\n\n')
  if(data.fake==='lines'){
   res.write('event: chunk\r\ndata: {"choices":[\r\n')
   res.end('data: {"delta":{"content":"跨行"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\n')
   return
  }
  if(data.fake==='cut'){
   add('保留未完成的代码')
   setTimeout(()=>res.destroy(),80)
   return
  }
  if(data.fake==='wait'){add('active');return}
  add('第一段')
  res.end('data: {"choices":[{"delta":{"content":"第二段"},"finish_reason":"stop"}],"usage":{"completion_tokens":17,"prompt_tokens":9}}\n\ndata: [DONE]\n\n')
 })
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r))
 const base='http://127.0.0.1:'+upstream.address().port
 const owner={getRawDb:()=>db,listSites:()=>[{id:'site',name:'示例',openaiBase:base+'/v1',anthropicBase:base}],
  listApiKeys:()=>[{id:'demo-a',siteId:'site',enabled:allowed}],getApiKeyPlain:()=>({plainKey:'upstream-fixture'}),
  recordUsage:x=>writes.push(x)}
 const network={fetch:async(url,init)=>{
  const ctrl=new AbortController(),job=begin(owner,url,init)
  init.signal.addEventListener('abort',()=>ctrl.abort(),{once:true})
  return guardedFetch(job,()=>fetch(url,{...init,signal:ctrl.signal,body:job.body}),ctrl,()=>{})
 }}
 const app=createCabin({owner,network,db,electron:{clipboard:{writeText:t=>clip=t,readText:()=>clip,clear:()=>clip=''}}})
 const call=(action,extra)=>app.run({action,...extra})
 await call('preferences',{patch:{captureGateway:true}})
 const status=await call('start',env)
 await call('copy')
 const post=(fake='',p={})=>fetch(status.url+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+clip,...p.headers},body:JSON.stringify({model:'demo',messages:[],stream:true,fake,...p.body})})
 t.after(async()=>{await app.dispose();upstream.closeAllConnections();upstream.close();db.close()})
 return {call,post,db,owner,received,writes,status,info:()=>({calls,auth,clip}),disable:()=>allowed=false}
}
test('Loopback has a fresh local secret, model and route binding, origin checks, upstream auth isolation and live token usage',async t=>{
 const {post,info,call,disable,writes}=await fixture(t)
 const old=info().clip
 assert.ok(old.length>32)
 assert.equal((await post('',{headers:{authorization:'Bearer invalid'}})).status,401)
 assert.equal((await post('',{headers:{origin:'https://fixture.invalid'}})).status,403)
 assert.equal((await post('',{body:{model:'unexpected'}})).status,400)
 assert.equal(info().calls,0)
 const res=await post()
 assert.equal(res.status,200)
 assert.match(await res.text(),/第二段/)
 assert.equal(info().auth,'Bearer upstream-fixture')
 assert.equal(writes.at(-1).completionTokens,17)
 assert.equal(writes.at(-1).ok,true)
 const state=await call('state')
 assert.ok(!JSON.stringify(state).includes(old))
 assert.equal(state.gateway.total,1)
 await call('rotate')
 assert.equal((await post('',{headers:{authorization:'Bearer '+old}})).status,401)
 await call('copy')
 assert.notEqual(info().clip,old)
 disable()
 assert.equal((await post()).status,409)
 assert.equal(info().calls,1)
 await call('stop')
 assert.equal((await call('state')).gateway.running,false)
})
test('A dropped upstream after visible bytes is not replayed, hidden as complete or counted as success',async t=>{
 const {post,info,call,writes}=await fixture(t)
 const res=await post('cut')
 await assert.rejects(res.text())
 const home=await call('state')
 assert.equal(info().calls,1)
 assert.equal(writes.at(-1).ok,false)
 assert.equal(home.items[0].state,'cut')
 assert.equal((await call('read',{id:home.items[0].id})).text,'保留未完成的代码')
})
test('Explicit output budget never enlarges a smaller caller cap. HTTP errors are sanitized',async t=>{
 const {post,call,received}=await fixture(t)
 await call('preferences',{patch:{limit:4096}})
 await (await post('slow')).text()
 assert.equal(received[0].max_tokens,4096)
 await (await post('',{body:{max_tokens:512}})).text()
 assert.equal(received[1].max_tokens,512)
 const res=await post('http')
 assert.equal(res.status,503)
 assert.doesNotMatch(await res.text(),/not safe/)
})
test('Disconnecting the external client cancels its own pending upstream request',async t=>{
 const {post,call}=await fixture(t)
 const res=await post('wait')
 const reader=res.body.getReader()
 await reader.read()
 await reader.cancel()
 for(let i=0;i<50&&(await call('state')).gateway.active;i++)await new Promise(r=>setTimeout(r,20))
 assert.equal((await call('state')).gateway.active,0)
 assert.equal((await call('state')).items[0].state,'cancelled')
})

test('Opt-in plain Chat JSON mode requests streaming, returns one JSON completion on success and a recoverable 502 on cutoff',async t=>{
 const {call,post,received,info,writes}=await fixture(t)
 await call('preferences',{patch:{streamChat:true}})
 const plain={body:{stream:false}}
 const res=await post('',plain)
 assert.match(res.headers.get('content-type'),/application\/json/)
 const output=await res.json()
 assert.equal(output.choices[0].message.content,'第一段第二段')
 assert.equal(output.choices[0].finish_reason,'stop')
 assert.equal(output.usage.completion_tokens,17)
 assert.equal(received[0].stream,true)
 assert.equal(writes[0].completionTokens,17)
 const cut=await post('cut',plain)
 assert.equal(cut.status,502)
 assert.doesNotMatch(await cut.text(),/未完成的代码/)
 const [row]=(await call('state')).items
 assert.equal(row.state,'cut')
 assert.equal((await call('read',{id:row.id})).text,'保留未完成的代码')
 assert.equal(info().calls,2)
 await (await post('',{body:{stream:false,tools:[{type:'function'}]}})).text()
 assert.equal(received[2].stream,false)
 await call('preferences',{patch:{streamChat:false}})
 await (await post('',plain)).text()
 assert.equal(received[3].stream,false)
})
test('Gateway accepts JSON UTF-8 and preserves model and content across chat, responses and messages',async t=>{
 const {post,status,info,received}=await fixture(t)
 const chat=await post('',{headers:{'Content-Type':'Application/JSON; charset=UTF-8'},body:{messages:[{role:'user',content:'雨水'}]}})
 assert.equal(chat.status,200)
 await chat.text()
 assert.equal(received[0].messages[0].content,'雨水')
 for(const path of ['responses','messages']){
  const payload={model:env.model,stream:true,...(path==='responses'?{input:'one'}:{messages:[{role:'user',content:'two'}]})}
  const res=await fetch(status.url+'/'+path,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':info().clip},body:JSON.stringify(payload)})
  assert.equal(res.status,200)
  await res.text()
  assert.deepEqual(received.at(-1),payload)
 }
 assert.equal((await post('',{headers:{'Content-Type':'text/plain'}})).status,415)
 assert.equal((await post('',{body:{stream:'yes'}})).status,400)
 assert.equal(info().calls,3)
})
test('Changing a site endpoint or credential invalidates the grant, even when the original data is restored',async t=>{
 for(const field of ['address','credential','group']){
  const {owner,call,post,info,status}=await fixture(t)
  const before={...owner},local=info().clip
  if(field==='address')owner.listSites=()=>before.listSites().map(s=>({...s,openaiBase:s.openaiBase+'/changed'}))
  if(field==='credential')owner.getApiKeyPlain=()=>({plainKey:'replacement-fixture'})
  if(field==='group')owner.listApiKeys=()=>before.listApiKeys().map(k=>({...k,groupId:'new-group'}))
  const r=await post()
  assert.equal(r.status,409)
  assert.doesNotMatch(await r.text(),/fixture/)
  assert.equal(info().calls,0)
  assert.equal(info().clip,'')
  assert.equal((await call('state')).gateway.needsRebind,true)
  Object.assign(owner,before)
  assert.equal((await fetch(status.url+'/models',{headers:{Authorization:'Bearer '+local}})).status,401)
  await assert.rejects(call('copy'),/重新绑定/)
  await assert.rejects(call('rotate'),/重新绑定/)
  await call('stop')
  const restart=await call('start',env)
  await call('copy')
  assert.notEqual(info().clip,local)
  assert.equal((await fetch(restart.url+'/models',{headers:{Authorization:'Bearer '+info().clip}})).status,200)
 }
})
test('Ordinary balance updates preserve access and responses do not return provider diagnostics',async t=>{
 const {post,owner,writes,info}=await fixture(t)
 const sites=owner.listSites
 owner.listSites=()=>sites().map(s=>({...s,balanceUsd:5,balanceUpdatedAt:new Date().toISOString()}))
 const limited=await post('limited')
 assert.equal(limited.status,429)
 assert.equal(limited.headers.get('retry-after'),'18')
 assert.doesNotMatch(await limited.text(),/provider diagnostic/)
 const empty=await post('empty')
 assert.equal(empty.status,402)
 assert.match(await empty.text(),/额度/)
 const notice=await post('notice')
 assert.equal(notice.status,502)
 assert.doesNotMatch(await notice.text(),/provider diagnostic/)
 const success=await post('json',{body:{stream:false}})
 assert.equal((await success.json()).choices[0].message.content,'visible')
 assert.equal(writes.at(-1).completionTokens,11)
 assert.equal(info().calls,4)
})

test('gateway, history and request log agree on a nested failed response in an HTTP 200',async t=>{
 const {post,call,writes}=await fixture(t)
 const res=await post('nested',{body:{stream:false}})
 assert.equal(res.status,502)
 assert.doesNotMatch(await res.text(),/provider diagnostic/)
 const {gateway,items}=await call('state')
 assert.equal(items[0].state,'error')
 assert.equal(items[0].chars,0)
 assert.equal(gateway.requests[0].reason,'failed')
 assert.equal(writes.at(-1).ok,false)
})
test('sidebar status only needs gateway liveness, even if the client usage ledger is unavailable',async t=>{
 const {call,db}=await fixture(t)
 await call('clientAdd',{name:'离线',daily:2,rpm:2,concurrency:1})
 db.exec('ALTER TABLE studio_client_usage RENAME TO unavailable_ledger')
 assert.equal((await call('peek')).gateway,true)
 await call('stop')
 assert.equal((await call('peek')).gateway,false)
})
test('Normal multi-line SSE frames preserve event framing and terminal event',async t=>{
 const {post,info}=await fixture(t)
 const res=await post('lines')
 assert.equal(res.status,200)
 assert.equal(await res.text(),'event: chunk\r\ndata: {"choices":[\r\ndata: {"delta":{"content":"跨行"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\n')
 assert.equal(info().calls,1)
})
test('Copy rechecks the current credential before issuing a local token',async t=>{
 const {owner,call,info}=await fixture(t)
 owner.getApiKeyPlain=()=>({plainKey:'new-local-fixture'})
 await assert.rejects(call('copy'),/重新绑定/)
 assert.equal(info().clip,'')
 assert.equal(info().calls,0)
})
