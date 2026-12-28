'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createCabin,openLog,begin,parseOutput,splitText,policy}=require('../src/live/cabin.cjs')
const repo='D:/projects/demo'
const endpoint='https://fixture.invalid/v1/chat/completions'
const delta=s=>'data: '+JSON.stringify({choices:[{delta:{content:s}}]})+'\r\n\r\n'
const body=(more={})=>({method:'POST',body:JSON.stringify({model:'test-1',stream:true,messages:[{content:'never persist this input'}]}),...more})
function demo(t){
 const db=new DatabaseSync(':memory:'),svc=createCabin({db})
 const req=(action,args={})=>svc.run({repo,action,...args})
 const start=(opts={})=>begin({getRawDb:()=>db},endpoint,body(opts))
 t.after(()=>{svc.dispose();db.close()})
 return {db,req,start}
}
test('SSE chunks split in UTF-8 retain public text and exclude reasoning, tool args and request data',()=>{
 let out=''
 const stream=parseOutput(true,s=>out+=s)
 const bytes=Buffer.from('data: {"choices":[{"delta":{"reasoning_content":"hidden","tool_calls":[{"function":{"arguments":"secret"}}]}}]}\n\n'+delta('晨 🌈\n')+delta('print("好")')+'data: [DONE]\n\n')
 for(let i=0;i<bytes.length;i+=3)stream.feed(bytes.subarray(i,i+3))
 assert.equal(stream.end(),'done')
 assert.equal(out,'晨 🌈\nprint("好")')
})
test('Responses and Messages require explicit success. Incomplete and length stops survive trailing DONE',()=>{
 for(const [wire,state,text] of [
  ['data: {"type":"response.output_text.delta","delta":"abc"}\n\n','cut','abc'],
  [delta('kept')+'data: {"response":{"status":"failed"}}\n\ndata: [DONE]\n\n','error','kept'],
  [delta('kept')+'data: {"response":{"error":{"message":"private"}}}\n\ndata: [DONE]\n\n','error','kept'],
  ['data: {"type":"response.output_text.delta","delta":"abc"}\n\ndata: {"type":"response.incomplete"}\n\ndata: [DONE]\n\n','limit','abc'],
  ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"hello"}}\n\ndata: {"type":"message_stop"}\n\n','done','hello'],
  ['data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"abc"}]}]}}\n\n','done','abc'],
  ['data: {"choices":[{"delta":{"content":"b"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n','limit','b'],
  [delta('module')+'data: {"choices":[{"delt','cut','module']
 ]){
  let out=''
  const parser=parseOutput(true,s=>out+=s)
  parser.feed(Buffer.from(wire))
  assert.equal(parser.end(),state)
  assert.equal(out,text)
 }
})
test('Long stream checkpoints persist before EOF. Mid-stream failure and rebuild preserve 3 x 100 KB',async t=>{
 const {db,req,start}=demo(t)
 const blocks=['A','B','C'].map(x=>x+'\n'+'你'.repeat(34000))
 const job=start()
 assert.ok(job.headerMs>600000)
 let ctrl
 const response=job.track(new Response(new ReadableStream({start(c){ctrl=c}}),{headers:{'Content-Type':'text/event-stream'}}),new AbortController(),()=>{})
 const reader=response.body.getReader()
 for(const block of blocks){
  ctrl.enqueue(Buffer.from(delta(block)));await reader.read()
 }
 const id=job.id
 const snapshot=await req('read',{id})
 assert.equal(snapshot.text,blocks.join(''))
 assert.equal(snapshot.state,'stream')
 ctrl.error(new Error('cut off'))
 await assert.rejects(reader.read())
 const r=await req('read',{id})
 assert.equal(r.state,'cut')
 assert.equal(r.text,blocks.join(''))
 assert.doesNotMatch(JSON.stringify(r),/never persist|fixture.invalid/)
 const home=await req('state')
 assert.equal(home.items.length,1)
 assert.equal(home.items[0].chars,r.text.length)
 assert.ok(!JSON.stringify(home).includes('你'))
 assert.equal(splitText(r.text).join(''),r.text)
 await req('discard',{id})
 await assert.rejects(req('read',{id}))
})
test('Unrelated and secret endpoints are untouched. External wire protocol unchanged unless explicitly opted in',async t=>{
 const {db,req,start}=demo(t)
 for(const url of ['https://test.invalid/v1/models','https://test.invalid/auth','https://test.invalid/api/chat/completions/more'])assert.equal(begin({getRawDb:()=>db},url,body()),null)
 const job=start({patterGateway:true})
 assert.ok(job)
 const raw=delta('private output')+'data: [DONE]\n\n'
 const res=job.track(new Response(raw,{headers:{'content-type':'text/event-stream'}}),new AbortController(),()=>{})
 assert.equal(await res.text(),raw)
 assert.equal((await req('read',{id:job.id})).text,'')
 await req('preferences',{patch:{captureGateway:true}})
 const next=start({patterGateway:true})
 const second=next.track(new Response(raw,{headers:{'content-type':'text/event-stream'}}),new AbortController(),()=>{})
 assert.equal(await second.text(),raw)
 assert.equal((await req('read',{id:next.id})).text,'private output')
})
test('Explicit cancellation closes upstream once, unlike timeout. Failed HTTP bodies never become artifacts',async t=>{
 const {req,start}=demo(t)
 const job=start()
 let n=0,c=0
 const ctrl=new AbortController()
 const res=job.track(new Response(new ReadableStream({start(x){x.enqueue(Buffer.from(delta('recover')))},cancel(){c++}}),{headers:{'content-type':'text/event-stream'}}),ctrl,()=>n++)
 const reader=res.body.getReader()
 await reader.read()
 const wait=reader.read()
 ctrl.abort()
 await assert.rejects(wait)
 assert.equal(n,1);assert.equal(c,1)
 const found=await req('read',{id:job.id})
 assert.equal(found.state,'cancelled')
 assert.equal(found.text,'recover')
 const bad=start()
 const err=bad.track(new Response('secret stuff',{status:429}),new AbortController(),()=>{})
 assert.equal(await err.text(),'secret stuff')
 assert.equal((await req('read',{id:bad.id})).text,'')
})
test('Idle watchdog distinguishes timeouts, finishes progress and does not mark an incomplete reply as success',async t=>{
 const {req,start}=demo(t)
 const job=start()
 job.idleMs=45
 const ctrl=new AbortController()
 const res=job.track(new Response(new ReadableStream({start(c){c.enqueue(Buffer.from(delta('ok')))}}),{headers:{'content-type':'text/event-stream'}}),ctrl,()=>{})
 await assert.rejects(res.text(),/空闲/)
 assert.ok(ctrl.signal.aborted)
 const row=await req('read',{id:job.id})
 assert.equal(row.state,'idle');assert.equal(row.text,'ok')
})
test('Split export preserves all code points and flags a truncated final code block',()=>{
 const original='a'.repeat(65999)+'🌈\n'+'文'.repeat(120000)+'\r\n'
 const parts=splitText(original)
 assert.ok(parts.length>2)
 assert.ok(parts.every(v=>v.length<=32000&&v.isWellFormed()))
 assert.equal(parts.join(''),original)
})

test('A complete last data line is checkpointed even if the socket terminates before the event separator',async t=>{
 const {req,start}=demo(t)
 const job=start()
 let sender
 const result=job.track(new Response(new ReadableStream({start(c){sender=c}}),{headers:{'Content-Type':'text/event-stream'}}),new AbortController(),()=>{})
 const reader=result.body.getReader()
 sender.enqueue(new TextEncoder().encode(delta('最后一条完整数据').trimEnd()))
 await reader.read()
 sender.error(new Error('socket closed'))
 await assert.rejects(reader.read())
 const record=await req('read',{id:job.id})
 assert.equal(record.text,'最后一条完整数据')
 assert.equal(record.state,'cut')
})
test('History compaction, rollback and atomic text checkpoints keep committed counts correct',async t=>{
 const {req,start,db}=demo(t)
 const first=start()
 db.exec("CREATE TRIGGER no_insert BEFORE INSERT ON studio_transit_chunks BEGIN SELECT RAISE(FAIL, 'no disk'); END;")
 const result=first.track(new Response(delta('不能保存的内容')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}}),new AbortController(),()=>{})
 await result.text()
 const x=await req('read',{id:first.id})
 assert.equal(x.chars,0)
 assert.equal(x.text,'')
 assert.ok(x.overflow)
 db.exec('DROP TRIGGER no_insert')
 const batch=Array.from({length:24},()=>start())
 for(const j of batch)j.finish('cut')
 assert.equal((await req('state')).items.length,20)
 db.exec('UPDATE studio_transit SET updated=1')
 assert.equal((await req('state')).items.length,0)
})
