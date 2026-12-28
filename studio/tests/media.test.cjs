'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

function fixture(t, custom={}) {
  const db = new DatabaseSync(':memory:')
  for (const migration of ['90-browser-agent','99-voice-companion','99g-local-cluster-hybrid']) {
    for (const sql of require('../extensions/out/main/db/p621Schema/'+migration).sql) db.exec(sql)
  }
  t.after(()=>db.close())
  const engine=name=>require('../extensions/out/main/p621/'+name)
  assert.ok(fs.existsSync(path.resolve(__dirname,'../src/live/media.cjs')), 'Missing local media service')
  const {createMedia}=require('../src/live/media.cjs')
  const open=()=>{
    const unit=createMedia({db,engine,audit:()=>{},window:()=>null,electron:{},...custom})
    t.after(()=>unit.dispose?.())
    return unit
  }
  return {db,open,...open()}
}

async function loopback(t,reply) {
  const server=http.createServer(async(req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk
    const result=await reply(req.url,raw && JSON.parse(raw),res)
    if(result!==undefined)res.end(typeof result==='string'?result:JSON.stringify(result))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.closeAllConnections();server.close()})
  return 'http://127.0.0.1:'+server.address().port
}

test('17 lists actual OpenAI-compatible models and keeps the chosen endpoint across restarts, requiring a fresh probe before inference',async t=>{
  const {run,db,open}=fixture(t)
  const requests=[]
  const endpoint=await loopback(t,(url,body)=>{
    requests.push({url,body})
    if(url==='/v1/models')return {data:[{id:'one'},{id:'two'},{id:'one'},{id:''}]}
    if(url==='/v1/chat/completions')return {choices:[{message:{content:'local answer'}}],usage:{completion_tokens:3}}
    return {}
  })
  const base={round:17,protocol:'openai',endpoint}
  const call=(action,params={})=>run({...base,action,...params})
  const prompt='private prompt'
  const model='two'
  assert.deepEqual((await call('probe')).models,['one','two'])
  await assert.rejects(call('choose',{model:'unknown'}),/模型|探测/)
  await assert.rejects(call('infer',{model,prompt}),/选择|探测/)
  await call('choose',{model})
  await assert.rejects(call('infer',{model:'one',prompt}),/选择|探测/)
  await assert.rejects(call('infer',{model,prompt,endpoint:endpoint+'1'}))
  const out=await call('infer',{model,prompt,repo:'private-repo',key:'private-key'})
  assert.equal(out.text,'local answer')
  assert.equal(out.model,'two')
  assert.equal(requests.length,2)
  assert.equal(requests[1].url,'/v1/chat/completions')
  assert.equal(requests[1].body.stream,false)
  assert.equal(requests[1].body.model,model)
  assert.deepEqual(requests[1].body.messages,[{role:'user',content:prompt}])
  assert.doesNotMatch(JSON.stringify(requests),/private-repo|private-key/)
  const reopened=open()
  const state=await reopened.run({round:17,action:'state'})
  assert.equal(state.endpoint,endpoint)
  assert.equal(state.model,model)
  assert.deepEqual(state.models,[])
  await assert.rejects(reopened.run({...base,action:'infer',model,prompt}),/探测/)
  for (const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()){
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM '+name).all()),/private prompt|local answer/)
  }
})

test('17 Ollama only accepts installed local models and reports a missing model or an empty response',async t=>{
  const {run}=fixture(t)
  let models=[],payload
  const endpoint=await loopback(t,(url,body)=>{
    if(url==='/api/tags')return {models}
    if(url==='/api/chat'){
      payload=body
      return {done:true,message:{content:body.messages[0].content==='hello'?'你好':''}}
    }
    return {}
  })
  const model='small:latest'
  const call=(action,params={})=>run({round:17,protocol:'ollama',endpoint,action,model,...params})
  await assert.rejects(call('probe'),/模型/)
  models=[{name:model},{name:'big:cloud'},{name:'remote-cloud'},{name:'shadow',remote_host:'https://example.test'}]
  assert.deepEqual((await call('probe')).models,[model])
  await call('choose')
  assert.equal((await call('infer',{prompt:'hello'})).text,'你好')
  assert.equal(payload.stream,false)
  await assert.rejects(call('infer',{prompt:'bad'}),/空|内容|输出/)
  models=[]
  await assert.rejects(call('probe'),/模型/)
  await assert.rejects(call('infer',{prompt:'hello'}),/探测/)
})

test('17 only accepts literal loopback endpoints, never follows redirects and keeps error responses private',async t=>{
  const {run}=fixture(t)
  const probe=(endpoint)=>run({round:17,action:'probe',protocol:'openai',endpoint})
  for(const bad of [
    'https://example.test','http://127.0.0.1:8080/v1?key=x','http://u:p@localhost:8888',
    'http://localhost.evil:8080','http://127.1:8000','file:///C:/tmp','http://[::2]:9000',
    'http://127.0.0.1:8080/some/path','http://localhost:8080#x','http://127.0.0.1:0'
  ])await assert.rejects(probe(bad),/本机|地址|端口/)
  let hit=false
  const forbidden=await loopback(t,()=>{hit=true;return {data:[{id:'x'}]}})
  const redirect=await loopback(t,(url,body,res)=>{
    res.writeHead(307,{Location:forbidden})
    return {}
  })
  await assert.rejects(probe(redirect),/跳转|重定向/)
  assert.equal(hit,false)
  const failed=await loopback(t,(url,body,res)=>{res.statusCode=503;return 'private report'})
  await assert.rejects(probe(failed),e=>!e.message.includes('private')&&e.message.includes('503'))
  await assert.rejects(probe(await loopback(t,()=>'{')), /响应|格式/)
  await assert.rejects(probe(await loopback(t,()=>'a'.repeat(2*1024*1024))),/过大|上限/)
})

test('17 cancel interrupts pending model requests without leaving the service busy',async t=>{
  const {run}=fixture(t)
  let started
  const ready=new Promise(resolve=>{started=resolve})
  let hold=true
  const endpoint=await loopback(t,()=>{
    if(hold){started();return}
    return {data:[{id:'back'}]}
  })
  const call=action=>run({round:17,action,endpoint,protocol:'openai'})
  const pending=assert.rejects(call('probe'),/取消|停止/)
  await ready
  await assert.rejects(call('probe'),/进行|稍候/)
  await call('cancel')
  await pending
  hold=false
  assert.deepEqual((await call('probe')).models,['back'])
})
test('10 local speech rejects invalid recordings, with no access to a default recording device or storage',async t=>{
 const {run}=fixture(t)
 const voice=(action,opts={})=>run({round:10,action,...opts})
 await assert.rejects(voice('transcribe',{pcm:'A'.repeat(1280004)}), /录音|音频/)
 await assert.rejects(voice('transcribe',{pcm:'zz='}), /录音|音频/)
 await assert.rejects(voice('synthesize',{text:' '}), /朗读|文字/)
 await assert.rejects(voice('protect',{enabled:true}), /窗口/)
})
test('10 known Chinese synthetic speech round-trips through installed Windows offline packages',
 {skip:process.platform!=='win32',timeout:60000},async t=>{
 const {run,db}=fixture(t)
 const voice=(action,opts={})=>run({round:10,action,...opts})
 const info=await voice('info')
 if(!info.voices.some(v=>v.culture==='zh-CN')||!info.languages.includes('zh-CN'))return t.skip('Windows Chinese speech packs unavailable')
 const {pcm}=await voice('synthesize',{text:'今天天气很好。',language:'zh-CN'})
 assert.ok(Buffer.from(pcm,'base64').length>8000)
 const result=await voice('transcribe',{pcm,language:'zh-CN'})
 assert.match(result.text,/天|气|好/)
 assert.equal(db.prepare('SELECT count(*) n FROM voice_turns').get().n,0)
 const stopped=assert.rejects(voice('synthesize',{text:'取消这句话。',language:'zh-CN'}),/停止|取消/)
 await voice('interrupt')
 await stopped
})
test('10 privacy switch reflects the active window and can be turned back off',async t=>{
 let on=false
 const {run}=fixture(t,{window:()=>({isDestroyed:()=>false,isContentProtected:()=>on,setContentProtection:enabled=>{on=enabled}})})
 for(const enabled of [true,false]){
  assert.equal((await run({round:10,action:'protect',enabled})).protected,enabled)
  assert.equal(on,enabled)
 }
})
test('07 refuses renderer URLs, unsolicited steps and playback without preview',async t=>{
 const {run}=fixture(t)
 const browser=(action,opts={})=>run({round:7,action,...opts})
 await assert.rejects(browser('record',{source:'file',path:'C:/private.html',url:'https://example.test'}),/本地|选择/)
 await assert.rejects(browser('save',{name:'工作流',steps:[{type:'click'}]}),/录制|保存/)
 await assert.rejects(browser('replay',{id:'unknown',confirm:true}),/确认|预览/)
 assert.deepEqual((await browser('state')).items,[])
})
