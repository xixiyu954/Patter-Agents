'use strict'
// Exercise the same cabin IPC surface as the window. Synthetic creds, in-memory
// SQLite, fake clipboard, and one HTTP server bound to an ephemeral local port.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const {createCabin,begin,guardedFetch}=require('../src/live/cabin.cjs')

const main={siteId:'s-a',keyId:'key-a',model:'demo'}
const spare={siteId:'s-b',keyId:'key-b',model:'demo'}
const today={daily:10,rpm:5,concurrency:1}
async function fixture(t){
 const db=new DatabaseSync(':memory:')
 const calls=[],usage=[],secrets={'key-a':'fake-upstream-credential-A','key-b':'fake-upstream-credential-B'}
 let clip='',hold
 const release=()=>{hold?.();hold=undefined}
 const upstream=http.createServer(async(req,res)=>{
  let encoded=''
  for await(const bytes of req)encoded+=bytes
  const body=JSON.parse(encoded)
  calls.push({path:req.url,auth:req.headers.authorization,anthropic:req.headers['x-api-key'],headers:req.headers,body})
  if(body.scenario==='wait'){
   await new Promise(resolve=>{hold=resolve;res.once('close',resolve)})
   if(res.destroyed)return
  }
  if(body.scenario==='limited'){
   res.writeHead(429,{'Retry-After':'35'})
   return res.end('fake-provider-diagnostic')
  }
  if(body.scenario==='failure'){
   res.writeHead(503);return res.end('fake-provider-diagnostic')
  }
  if(body.stream){
   res.writeHead(200,{'content-type':'text/event-stream'})
   res.write('data: {"choices":[{"delta":{"content":"part"}}]}\n\n')
   if(body.scenario==='wrapped-usage')return res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}],\r\ndata: "usage":{"prompt_tokens":6,"completion_tokens":9}}\r\n\r\ndata: [DONE]\r\n\r\n')
   if(body.scenario==='silent')return res.end()
   if(body.scenario==='cancel')return
   return res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":6,"completion_tokens":9}}\n\ndata: [DONE]\n\n')
  }
  res.writeHead(200,{'content-type':'application/json'})
  if(req.url.endsWith('/messages'))return res.end(JSON.stringify({type:'message',role:'assistant',content:[{type:'text',text:'ok'}],usage:{input_tokens:6,output_tokens:9}}))
  if(req.url.endsWith('/responses'))return res.end(JSON.stringify({status:'completed',output_text:'ok',usage:{input_tokens:6,output_tokens:9}}))
  res.end(JSON.stringify({choices:[{message:{content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:6,completion_tokens:9}}))
 })
 await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+upstream.address().port
 const sites=[main,spare].map((r,i)=>({id:r.siteId,name:'测试站'+i,openaiBase:origin+'/'+i+'/v1',anthropicBase:origin+'/'+i}))
 const owner={getRawDb:()=>db,listSites:()=>sites,
  listApiKeys:()=>[main,spare].map(r=>({id:r.keyId,siteId:r.siteId,enabled:true})),
  getApiKeyPlain:id=>({plainKey:secrets[id]}),recordUsage:row=>usage.push(row)}
 const network={fetch:async(url,init)=>{
  assert.equal(new URL(url).origin,origin)
  assert.equal(init.redirect,'error')
  const job=begin(owner,url,init),ctrl=new AbortController()
  if(init.signal.aborted)ctrl.abort()
  else init.signal.addEventListener('abort',()=>ctrl.abort(),{once:true})
  return guardedFetch(job,()=>fetch(url,{...init,signal:ctrl.signal,body:job.body}),ctrl,()=>{})
 }}
 const launch=()=>createCabin({db,owner,network,electron:{clipboard:{writeText:t=>{clip=t},clear:()=>{clip=''},readText:()=>clip}}})
 let app=launch()
 t.after(async()=>{release();await app.dispose();upstream.closeAllConnections();upstream.close();db.close()})
 const call=(action,args={})=>app.run({action,...args})
 let status=await call('start',main)
 const restart=async()=>{await app.dispose();app=launch();status=await call('start',main)}
 const state=async()=>(await call('state')).gateway
 const client=id=>state().then(s=>s.clients.find(c=>c.id===id))
 const copy=async id=>{await call('clientCopy',{id});assert.ok(clip?.length>=32);return clip}
 const add=async(name,options={})=>{
  const args={name,...today,...options}
  const st=await call('clientAdd',args)
  const row=st.clients.find(c=>c.name===name)
  assert.ok(row?.id)
  for(const k of ['daily','rpm','concurrency'])assert.equal(row[k],args[k])
  assert.equal(row.today,0);assert.equal(row.active,0)
  return {id:row.id,token:await copy(row.id)}
 }
 const get=token=>fetch(status.url+'/models',{headers:{Authorization:'Bearer '+token}})
 const post=(token,scenario='',more={},endpoint='chat/completions')=>{
  const headers={'content-type':'application/json',...(endpoint==='messages'?{'x-api-key':token}:{Authorization:'Bearer '+token})}
  const content=endpoint==='responses'?{input:'private-user-body'}:{messages:[{role:'user',content:'private-user-body'}]}
  return fetch(status.url+'/'+endpoint,{method:'POST',headers,body:JSON.stringify({model:'demo',...content,scenario,...more})})
 }
 const request=async(res,id,reason,code)=>{
  assert.equal(res.status,code)
  const requestId=res.headers.get('x-patter-request-id')
  assert.ok(requestId)
  const rows=(await state()).requests
  const row=rows.find(r=>r.id===requestId)
  assert.ok(row)
  assert.equal(row.reason,reason);assert.equal(row.clientId,id);assert.equal(row.code,code)
  assert.ok(Number.isFinite(row.ms)&&row.ms>=0)
  assert.ok(row.started>0)
  return row
 }
 return {add,call,state,client,copy,get,post,request,calls,usage,readClip:()=>clip,writeClip:text=>{clip=text},secrets,sites,release,restart}
}

test('multiline SSE usage is charged once, including when the gateway joins a stream into JSON',async t=>{
 const x=await fixture(t)
 for(const stream of [true,false]){
  if(!stream)await x.call('preferences',{patch:{streamChat:true}})
  const a=await x.add(stream?'逐段':'合并',{dailyTokens:15})
  const res=await x.post(a.token,'wrapped-usage',{stream})
  const output=await res.text()
  assert.equal(x.calls.at(-1).body.stream,true)
  if(stream)assert.match(output,/\r\ndata: "usage"/)
  else assert.equal(JSON.parse(output).usage.completion_tokens,9)
  assert.equal((await x.request(res,a.id,'ok',200)).tokens,15)
  assert.equal((await x.client(a.id)).tokens,15)
  assert.deepEqual([x.usage.at(-1).promptTokens,x.usage.at(-1).completionTokens],[6,9])
  await x.request(await x.post(a.token),a.id,'tokens',429)
 }
 assert.equal(x.calls.length,2)
})

function ledger(t){
 const {createClients}=require('../src/live/gateway-clients.cjs')
 const db=new DatabaseSync(':memory:')
 let copied
 const store=createClients({db,route:()=>({digest:Buffer.alloc(32)}),electron:{clipboard:{
  writeText:value=>{copied=value},readText:()=>copied,clear:()=>{copied=''}
 }}})
 t.after(()=>{store.stop();db.close()})
 store.run({action:'clientAdd',...today,name:'并发',concurrency:2,route:main,fallback:spare})
 store.run({action:'clientCopy',id:store.status().clients[0].id})
 const client=store.match(copied)
 const select=()=>store.bound(client).target
 const admit=()=>store.admit(client,select(),'/v1/messages',{setHeader(){}})
 return {store,db,select,admit,status:()=>store.status().clients[0]}
}
test('concurrent 429s keep the longest cooldown and each grant settles exactly once',t=>{
 const {admit,status,select}=ledger(t)
 const a=admit(),b=admit()
 a.limited(120)
 const first=status().until
 b.limited(5)
 assert.equal(status().until,first)
 assert.deepEqual(select(),spare)
 a.finish(429,'upstream',0)
 a.finish(200,'ok',99)
 assert.equal(status().active,1)
 assert.equal(status().tokens,0)
 b.finish(429,'upstream',0)
 assert.equal(status().active,0)
})
test('failed trace persistence rolls back admission without consuming the daily allowance',t=>{
 const {admit,status,db,store}=ledger(t)
 db.exec("CREATE TRIGGER reject_trace BEFORE INSERT ON studio_client_trace BEGIN SELECT RAISE(ABORT,'fixture write failed'); END;")
 assert.throws(admit,/fixture write failed/)
 assert.equal(status().today,0)
 assert.equal(status().active,0)
 assert.equal(store.status().requests.length,0)
 db.exec('DROP TRIGGER reject_trace')
 admit().finish(200,'ok',2)
 assert.equal(status().today,1)
 assert.equal(status().tokens,2)
})

test('a client token is scoped and independent. Usage and request IDs match actual traffic',async t=>{
 const x=await fixture(t)
 const a=await x.add('美术',{daily:2}),b=await x.add('分镜',{daily:2})
 assert.notEqual(a.token,b.token)
 const modelList=await x.get(a.token)
 assert.equal(modelList.status,200)
 assert.deepEqual((await modelList.json()).data.map(m=>m.id),['demo'])
 assert.equal((await x.post(a.token,'',{model:'other'})).status,400)
 assert.equal((await x.client(a.id)).today,0);assert.equal(x.calls.length,0)
 for(let i=0;i<2;i++){
  const res=await x.post(a.token,'',{stream:i===1})
  assert.match(await res.text(),i?/part/:/ok/)
  const row=await x.request(res,a.id,'ok',200)
  assert.equal(row.siteId,main.siteId);assert.equal(row.keyId,main.keyId)
  assert.equal(row.model,main.model);assert.equal(row.tokens,15)
 }
 const blocked=await x.post(a.token)
 assert.equal((await x.request(blocked,a.id,'daily',429)).tokens,0)
 assert.equal(x.calls.length,2)
 const bill=await x.client(a.id)
 assert.equal(bill.today,2);assert.equal(bill.tokens,30);assert.equal(bill.active,0)
 assert.equal((await x.client(b.id)).today,0)
 const next=await x.post(b.token)
 await next.text()
 const latest=await x.request(next,b.id,'ok',200)
 const status=await x.state()
 assert.equal(status.requests[0].id,latest.id)
 assert.equal(new Set(status.requests.map(r=>r.id)).size,status.requests.length)
 assert.equal(x.calls.length,3);assert.equal(x.usage.length,3)
 assert.ok(x.calls.every(c=>c.auth==='Bearer '+x.secrets[main.keyId]&&!c.anthropic))
 const visible=JSON.stringify([status,x.usage])
 for(const text of [a.token,b.token,...Object.values(x.secrets),'private-user-body'])assert.ok(!visible.includes(text))
 assert.ok(!JSON.stringify(x.calls).includes(a.token)&&!JSON.stringify(x.calls).includes(b.token))
})
test('client edit and secret rotation do not reset the per-minute counter or affect another client',async t=>{
 const x=await fixture(t)
 const a=await x.add('交付'),b=await x.add('策划')
 const first=await x.post(a.token)
 await first.text();await x.request(first,a.id,'ok',200)
 await x.call('clientEdit',{id:a.id,daily:8,rpm:1,concurrency:2})
 const edited=await x.client(a.id)
 assert.equal(edited.daily,8);assert.equal(edited.rpm,1);assert.equal(edited.concurrency,2)
 assert.equal(edited.today,1)
 await x.request(await x.post(a.token),a.id,'rpm',429)
 await x.copy(a.id)
 await x.call('clientRotate',{id:a.id})
 assert.notEqual(x.readClip(),a.token)
 assert.equal((await x.get(a.token)).status,401)
 const replacement=await x.copy(a.id)
 assert.notEqual(replacement,a.token)
 await x.request(await x.post(replacement),a.id,'rpm',429)
 assert.equal((await x.get(b.token)).status,200)
 await x.call('clientRevoke',{id:a.id})
 assert.notEqual(x.readClip(),replacement)
 await assert.rejects(x.copy(a.id))
 assert.equal((await x.post(replacement)).status,401)
 const other=await x.post(b.token)
 await other.text();await x.request(other,b.id,'ok',200)
 assert.equal(x.calls.length,2)
})
test('a 429 never replays the original body. Only the next explicit request may use the selected backup',async t=>{
 const x=await fixture(t)
 const a=await x.add('视频',{fallback:spare})
 const b=await x.add('平面')
 const first=await x.post(a.token,'limited')
 assert.equal(first.headers.get('retry-after'),'35')
 assert.doesNotMatch(await first.text(),/fake-provider-diagnostic/)
 const limited=await x.request(first,a.id,'upstream',429)
 assert.equal(limited.keyId,main.keyId);assert.equal(x.calls.length,1)
 assert.equal((await x.client(a.id)).today,1)
 const next=await x.post(a.token,'another',{messages:[{role:'user',content:'next task'}]})
 await next.text()
 const onSpare=await x.request(next,a.id,'ok',200)
 assert.equal(onSpare.keyId,spare.keyId);assert.equal(onSpare.siteId,spare.siteId)
 assert.equal(x.calls[1].body.messages[0].content,'next task')
 assert.equal(x.calls[1].auth,'Bearer '+x.secrets[spare.keyId])
 assert.equal(x.calls[1].path,'/1/v1/chat/completions')
 assert.equal((await x.client(a.id)).today,2)
 const other=await x.post(b.token)
 await other.text();assert.equal((await x.request(other,b.id,'ok',200)).keyId,main.keyId)
 assert.equal(x.calls.length,3)
})
test('an explicit client route uses its own provider on Chat, Responses and Anthropic Messages',async t=>{
 const x=await fixture(t)
 const a=await x.add('文字',{route:spare})
 for(const path of ['chat/completions','responses','messages']){
  const res=await x.post(a.token,'',{},path)
  await res.text()
  const r=await x.request(res,a.id,'ok',200)
  assert.equal(r.siteId,spare.siteId);assert.equal(r.keyId,spare.keyId)
  assert.equal(x.calls.at(-1).path,'/1/v1/'+path)
  const auth=x.calls.at(-1)
  assert.equal(auth.auth,path==='messages'?undefined:'Bearer '+x.secrets[spare.keyId])
  assert.equal(auth.anthropic,path==='messages'?x.secrets[spare.keyId]:undefined)
 }
 assert.equal((await x.client(a.id)).today,3)
})
test('a 503 does not trigger a route switch. HTTP failures count as forwarded traffic',async t=>{
 const x=await fixture(t),a=await x.add('运维',{fallback:spare,daily:2})
 const err=await x.post(a.token,'failure')
 assert.equal(err.status,503)
 assert.doesNotMatch(await err.text(),/fake-provider-diagnostic/)
 assert.equal(x.calls.length,1)
 const next=await x.post(a.token)
 await next.text()
 assert.equal((await x.request(next,a.id,'ok',200)).keyId,main.keyId)
 await x.request(await x.post(a.token),a.id,'daily',429)
 assert.equal((await x.client(a.id)).today,2)
 assert.equal(x.calls.length,2)
})
test('active admissions are per-client, blocked concurrency does not consume today or RPM',async t=>{
 const x=await fixture(t)
 const a=await x.add('配音',{rpm:2,daily:2}),b=await x.add('调色')
 const pending=x.post(a.token,'wait')
 try{
  for(let i=0;i<100&&!x.calls.length;i++)await new Promise(r=>setTimeout(r,10))
  assert.equal(x.calls.length,1)
  assert.equal((await x.client(a.id)).active,1)
  await x.request(await x.post(a.token),a.id,'concurrency',429)
  assert.equal((await x.client(a.id)).today,1)
  const other=await x.post(b.token)
  await other.text();await x.request(other,b.id,'ok',200)
  assert.equal(x.calls.length,2)
 }finally{x.release()}
 const first=await pending
 await first.text();await x.request(first,a.id,'ok',200)
 const last=await x.post(a.token)
 await last.text();await x.request(last,a.id,'ok',200)
 assert.equal((await x.client(a.id)).active,0)
 assert.equal(x.calls.length,3)
})
test('cancelled streaming releases only its own slot and keeps one forwarded request',async t=>{
 const x=await fixture(t),a=await x.add('资料')
 const res=await x.post(a.token,'cancel',{stream:true})
 assert.equal(res.status,200)
 const reader=res.body.getReader()
 await reader.read();await reader.cancel()
 for(let i=0;i<100&&(await x.client(a.id)).active;i++)await new Promise(r=>setTimeout(r,10))
 const bill=await x.client(a.id)
 assert.equal(bill.active,0);assert.equal(bill.today,1)
 const row=(await x.state()).requests.find(r=>r.id===res.headers.get('x-patter-request-id'))
 assert.equal(row?.reason,'cancelled');assert.equal(row?.clientId,a.id)
 const retry=await x.post(a.token)
 await retry.text();await x.request(retry,a.id,'ok',200)
 assert.equal(x.calls.length,2)
})
test('credentials and endpoints are pinned for both selected routes before forwarding',async t=>{
 for(const changed of ['credential','endpoint','primary']){
  const x=await fixture(t)
  await assert.rejects(x.call('clientAdd',{name:'无效目标',...today,fallback:{...spare,model:'other'}}))
  await assert.rejects(x.call('clientAdd',{name:'无效凭据',...today,route:{...spare,keyId:main.keyId}}))
  const a=await x.add('文案',{fallback:spare})
  if(changed==='endpoint')x.sites[1].anthropicBase+='/updated'
  else x.secrets[changed==='primary'?main.keyId:spare.keyId]='changed-for-test'
  const stale=await x.post(a.token)
  assert.ok([401,409].includes(stale.status))
  assert.equal(x.calls.length,0)
  assert.equal(x.usage.length,0)
 }
})
test('stopping the gateway invalidates all local keys and clears a copied token',async t=>{
 const x=await fixture(t)
 const a=await x.add('验收')
 await x.call('stop')
 assert.notEqual(x.readClip(),a.token)
 const again=await x.call('start',main)
 const res=await fetch(again.url+'/models',{headers:{authorization:'Bearer '+a.token}})
 assert.equal(res.status,401)
 assert.equal(x.calls.length,0)
})
test('after the upstream Retry-After interval the next request returns to the selected primary',async t=>{
 const x=await fixture(t),a=await x.add('限流',{fallback:spare})
 let stamp=Date.now()
 t.mock.method(Date,'now',()=>stamp)
 const limited=await x.post(a.token,'limited');await limited.text()
 await x.request(limited,a.id,'upstream',429)
 stamp+=34000
 const early=await x.post(a.token);await early.text()
 assert.equal((await x.request(early,a.id,'ok',200)).keyId,spare.keyId)
 stamp+=2000
 const restored=await x.post(a.token);await restored.text()
 assert.equal((await x.request(restored,a.id,'ok',200)).keyId,main.keyId)
 assert.equal(x.calls.length,3)
})
test('new local day clears the daily count and a new minute releases the RPM limit',async t=>{
 const x=await fixture(t)
 const now=new Date()
 now.setHours(23,57,0,0)
 t.mock.timers.enable({apis:['Date'],now:now.getTime()})
 const a=await x.add('日用',{daily:2,rpm:1})
 const first=await x.post(a.token);await first.text()
 await x.request(first,a.id,'ok',200)
 await x.request(await x.post(a.token),a.id,'rpm',429)
 t.mock.timers.tick(61000)
 const next=await x.post(a.token);await next.text()
 await x.request(next,a.id,'ok',200)
 assert.equal((await x.client(a.id)).today,2)
 t.mock.timers.tick(61000)
 await x.request(await x.post(a.token),a.id,'daily',429)
 t.mock.timers.tick(61000)
 assert.equal((await x.client(a.id)).today,0)
 const tomorrow=await x.post(a.token);await tomorrow.text()
 await x.request(tomorrow,a.id,'ok',200)
 assert.equal((await x.client(a.id)).today,1)
 assert.equal(x.calls.length,3)
})
test('simultaneous requests cannot overrun the last available daily grant',async t=>{
 const x=await fixture(t),a=await x.add('项目',{daily:1,rpm:5,concurrency:2})
 const responses=await Promise.all([x.post(a.token),x.post(a.token)])
 await Promise.all(responses.map(r=>r.text()))
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,429])
 assert.equal(x.calls.length,1)
 assert.equal((await x.client(a.id)).today,1)
})
test('daily Token admission counts reported JSON and SSE usage and resets at local midnight',async t=>{
 const x=await fixture(t)
 const now=new Date();now.setHours(23,58,0,0)
 t.mock.timers.enable({apis:['Date'],now:now.getTime()})
 const a=await x.add('创作',{dailyTokens:30}),b=await x.add('核对',{dailyTokens:15})
 for(const stream of [false,true]){
  const res=await x.post(a.token,'',{stream})
  await res.text()
  assert.equal((await x.request(res,a.id,'ok',200)).tokens,15)
 }
 const blocked=await x.post(a.token)
 assert.equal(blocked.headers.get('retry-after'),'120')
 assert.equal((await x.request(blocked,a.id,'tokens',429)).tokens,0)
 assert.equal((await x.client(a.id)).tokens,30)
 assert.equal((await x.client(a.id)).today,2)
 const separate=await x.post(b.token,'',{},'messages')
 await separate.text()
 assert.equal((await x.request(separate,b.id,'ok',200)).tokens,15)
 assert.equal((await x.client(b.id)).tokens,15)
 assert.equal(x.calls.length,3)
 t.mock.timers.tick(120001)
 assert.equal((await x.client(a.id)).tokens,0)
 const fresh=await x.post(a.token,'',{},'responses')
 await fresh.text()
 assert.equal((await x.request(fresh,a.id,'ok',200)).tokens,15)
 assert.equal((await x.client(a.id)).tokens,15)
 assert.equal((await x.client(b.id)).tokens,0)
 assert.equal(x.calls.length,4)
})
test('one response may exceed the reported usage threshold, subsequent admissions stop until the allowance changes',async t=>{
 const x=await fixture(t)
 const a=await x.add('限额确认',{dailyTokens:10})
 const res=await x.post(a.token)
 await res.text()
 assert.equal((await x.request(res,a.id,'ok',200)).tokens,15)
 await x.request(await x.post(a.token),a.id,'tokens',429)
 for(const value of [-1,0.25,Number.NaN,Number.POSITIVE_INFINITY,1000000001,'123']){
  await assert.rejects(x.call('clientEdit',{id:a.id,dailyTokens:value}))
  assert.equal((await x.client(a.id)).dailyTokens,10)
 }
 await x.call('clientEdit',{id:a.id,dailyTokens:0})
 const resumed=await x.post(a.token)
 await resumed.text()
 assert.equal((await x.request(resumed,a.id,'ok',200)).tokens,15)
 assert.equal((await x.client(a.id)).tokens,30)
 assert.equal(x.calls.length,2)
})
test('revoking and re-creating the same trimmed client preserves daily allowance and never reuses a credential',async t=>{
 const x=await fixture(t)
 const name='按日验收',a=await x.add(name,{daily:1})
 await assert.rejects(x.call('clientAdd',{...today,name:' '+name+' '}))
 const res=await x.post(a.token)
 await res.text()
 await x.request(res,a.id,'ok',200)
 await x.call('clientRevoke',{id:a.id})
 const st=await x.call('clientAdd',{...today,name:' '+name+' ',daily:1})
 const b=st.clients.find(c=>c.name===name)
 assert.notEqual(a.id,b.id)
 assert.equal(b.today,1);assert.equal(b.tokens,15)
 const next=await x.copy(b.id)
 assert.notEqual(a.token,next)
 assert.equal((await x.get(a.token)).status,401)
 await x.request(await x.post(next),b.id,'daily',429)
 assert.equal(x.calls.length,1)
 assert.equal((await x.state()).requests.filter(r=>r.name===name).length,2)
})
test('clipboard lease is tied to the most recent copy and preserves later human edits',async t=>{
 const x=await fixture(t)
 t.mock.timers.enable({apis:['setTimeout']})
 const a=await x.add('画面')
 t.mock.timers.tick(40000)
 assert.equal(x.readClip(),a.token)
 const b=await x.add('文案')
 await x.call('clientRevoke',{id:a.id})
 t.mock.timers.tick(20001)
 assert.equal(x.readClip(),b.token)
 t.mock.timers.tick(39999)
 assert.equal(x.readClip(),'')
 await x.copy(b.id)
 x.writeClip('用户自己的文字')
 t.mock.timers.tick(60000)
 assert.equal(x.readClip(),'用户自己的文字')
 await x.copy(b.id)
 x.writeClip('保留本句')
 await x.call('clientRotate',{id:b.id})
 assert.equal(x.readClip(),'保留本句')
 await x.copy(b.id)
 x.writeClip('保留此处内容')
 await x.call('stop')
 assert.equal(x.readClip(),'保留此处内容')
})
test('reopening on the same SQLite store restores today and metadata without resurrecting old grants',async t=>{
 const x=await fixture(t),name='工作台'
 const a=await x.add(name,{dailyTokens:15})
 const res=await x.post(a.token)
 await res.text()
 const row=await x.request(res,a.id,'ok',200)
 await x.restart()
 assert.equal(x.readClip(),'')
 assert.equal((await x.get(a.token)).status,401)
 const after=await x.state()
 assert.equal(after.clients.length,0)
 assert.deepEqual(after.requests,[row])
 for(const text of [a.token,...Object.values(x.secrets),'private-user-body'])assert.ok(!JSON.stringify(after).includes(text))
 const st=await x.call('clientAdd',{...today,name,dailyTokens:15})
 const b=st.clients.find(c=>c.name===name)
 assert.notEqual(a.id,b.id)
 assert.equal(b.today,1);assert.equal(b.tokens,15)
 await x.request(await x.post(await x.copy(b.id)),b.id,'tokens',429)
 assert.equal(x.calls.length,1)
})
test('normal EOF after a partial SSE without a completion marker cannot become a successful trace',async t=>{
 const x=await fixture(t),a=await x.add('断流验收')
 const res=await x.post(a.token,'silent',{stream:true})
 await res.text().catch(()=>{})
 const trace=(await x.state()).requests.find(r=>r.id===res.headers.get('x-patter-request-id'))
 assert.equal(trace.reason,'failed')
 assert.equal(x.usage[0].ok,false)
 assert.equal(x.calls.length,1)
 assert.equal((await x.client(a.id)).active,0)
})
test('same-name client recreation cannot bypass concurrency while an earlier grant still has active work',async t=>{
 const x=await fixture(t),name='并发设计'
 const original=await x.add(name,{concurrency:1})
 const first=x.post(original.token,'wait')
 let token,renewed
 try{
  for(let i=0;i<100&&!x.calls.length;i++)await new Promise(r=>setTimeout(r,10))
  assert.equal((await x.client(original.id)).active,1)
  await x.call('clientRevoke',{id:original.id})
  const st=await x.call('clientAdd',{...today,name,concurrency:1})
  renewed=st.clients.find(c=>c.name===name)
  token=await x.copy(renewed.id)
  assert.notEqual(original.id,renewed.id)
  await x.request(await x.post(token),renewed.id,'concurrency',429)
  assert.equal(renewed.active,1)
  assert.equal((await x.client(renewed.id)).today,1)
  assert.equal(x.calls.length,1)
 }finally{x.release();await(await first).text()}
 assert.equal((await x.client(renewed.id)).active,0)
 const next=await x.post(token)
 await next.text();await x.request(next,renewed.id,'ok',200)
 assert.equal((await x.client(renewed.id)).today,2)
 assert.equal(x.calls.length,2)
})

// A synthetic parent environment exercises the deployed launcher code without
// reading any real credential, invoking a CLI, or modifying the host process.
function isolatedLauncher(){
 const path=require('node:path'),fs=require('node:fs'),vm=require('node:vm')
 const {createRequire}=require('node:module')
 const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream')
 const kept={SystemRoot:'fake-system',Path:'fake-path',USERPROFILE:'fake-home',TEMP:'fake-temp'}
 const denied=['OPENAI_API_KEY','OPENAI_BASE_URL','ANTHROPIC_API_KEY','Claude_Config_Dir',
  'ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','NODE_OPTIONS','NODE_PATH','HTTPS_PROXY',
  'GIT_ASKPASS','SSH_AUTH_SOCK','PATTER_RELAY_SECRET','ELECTRON_RUN_AS_NODE']
 const env=Object.freeze({...kept,...Object.fromEntries(denied.map(k=>[k,'secret-fixture']))})
 const isolated={env,pid:process.pid,platform:process.platform,execPath:process.execPath}
 const calls=[]
 const children={spawn:(bin,argv,options)=>{
  const info={bin,argv,options,input:'',existed:!!options.cwd&&fs.existsSync(options.cwd)}
  if(info.existed&&path.dirname(options.cwd)===path.resolve(require('node:os').tmpdir()))info.entries=fs.readdirSync(options.cwd)
  calls.push(info)
  const child=new EventEmitter()
  for(const k of ['stdin','stdout','stderr'])child[k]=new PassThrough()
  child.stdin.on('data',b=>{info.input+=b.toString()})
  process.nextTick(()=>{child.stdout.write('本地桩');child.emit('close',0)})
  return child
 }}
 function load(name){
  const file=path.resolve(__dirname,'../src/chat932',name)
  const runtime=path.resolve(__dirname,'../runtime/out/main/services',name)
  const base=createRequire(runtime),mod={exports:{}}
  const get=dep=>dep==='node:child_process'||dep==='child_process'?children:
    dep.startsWith('./chat')&&fs.existsSync(path.resolve(path.dirname(file),dep))?load(dep):base(dep)
  const factory=vm.compileFunction(fs.readFileSync(file,'utf8'),
   ['require','module','exports','process','__filename','__dirname'],{filename:file})
  factory(get,mod,mod.exports,isolated,runtime,path.dirname(runtime))
  return mod.exports
 }
 const tools={detectEnvironment:async()=>({codex:{installed:true,binaryPath:process.execPath},
   antigravity:{cliPath:process.execPath,cliVersion:'test'}})}
 return {load,tools,kept,calls}
}
test('native CLI allowlist keeps required Windows paths and drops relay keys, Node injection and proxy credentials',()=>{
 const {load,kept}=isolatedLauncher()
 const {minimalEnv}=load('chatRoute932.js')
 assert.deepEqual(minimalEnv(),kept)
})
test('simultaneous Codex calls use distinct empty temporary directories and remove them afterwards',async()=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const {load,tools,kept,calls}=isolatedLauncher()
 const {runCodex}=load('chatRoute932.js')
 const results=await Promise.all(['第一条','第二条'].map(prompt=>runCodex({},tools,{
  prompt,model:'demo',signal:new AbortController().signal,onDelta:()=>{},handoff:true
 })))
 assert.equal(calls.length,2)
 assert.ok(results.every(r=>r.ok&&r.text==='本地桩'))
 assert.equal(new Set(calls.map(c=>c.options.cwd)).size,2)
 assert.deepEqual(calls.map(c=>c.input).sort(),['第一条','第二条'].sort())
 for(const c of calls){
  assert.deepEqual(c.options.env,kept)
  assert.equal(c.options.shell,false)
  assert.equal(c.existed,true)
  assert.equal(path.dirname(c.options.cwd),path.resolve(os.tmpdir()))
  assert.deepEqual(c.entries,[])
  assert.equal(fs.existsSync(c.options.cwd),false)
  assert.ok(c.argv.includes('--ignore-user-config')&&c.argv.includes('--ephemeral'))
  assert.ok(!c.argv.includes(c.input))
 }
})
test('Antigravity uses a fresh local working directory and the same filtered child environment',async()=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const {load,tools,kept,calls}=isolatedLauncher()
 const {ChatService}=load('chatService.js')
 const result=await ChatService.prototype.streamAntigravityCli.call({tools},'本机演练',new AbortController().signal,()=>{})
 assert.equal(result.ok,true)
 assert.equal(calls.length,1)
 const c=calls[0]
 assert.deepEqual(c.options.env,kept)
 assert.ok(!c.options.shell)
 assert.equal(c.existed,true)
 assert.equal(path.dirname(c.options.cwd),path.resolve(os.tmpdir()))
 assert.deepEqual(c.entries,[])
 assert.equal(fs.existsSync(c.options.cwd),false)
})

test('a local limit during backup cooldown shows no visited provider and counts exactly two forwards',async t=>{
 const {selectRequestRow,requestRows}=require('../src/features/relay/client-state.cjs')
 const x=await fixture(t)
 const a=await x.add('路由核对',{daily:2,fallback:spare})
 const records=[]
 for(const [scenario,reason,code] of [['limited','upstream',429],['','ok',200],['','daily',429]]){
  const res=await x.post(a.token,scenario)
  await res.text()
  records.push(await x.request(res,a.id,reason,code))
 }
 assert.equal(x.calls.length,2)
 assert.equal((await x.client(a.id)).today,2)
 assert.equal(records[2].backup,true)
 assert.deepEqual(records.map(r=>selectRequestRow(r,x.sites).destination),['测试站0','后备 · 测试站1','本机已拦截'])
 assert.equal(selectRequestRow(records[2],x.sites).detail,'未访问上游')
 assert.deepEqual(requestRows(records,x.sites,'测试站1').map(r=>r.id),[records[1].id])
})
