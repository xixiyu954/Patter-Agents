'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const Module=require('node:module')
const {EventEmitter}=require('node:events')
const {PassThrough}=require('node:stream')

// Exercise exactly the overlay that the build installs, while resolving unchanged
// dependencies relative to the locked runtime. No build or live credentials needed.
const dir=path.resolve(__dirname,'../src/chat932')
function overlay(name) {
  const file=path.join(dir,name)
  const runtime=path.resolve(__dirname,'../runtime/out/main/services',name)
  const mod=new Module(runtime,module)
  mod.filename=runtime
  mod.paths=Module._nodeModulePaths(path.dirname(runtime))
  const load=mod.require.bind(mod)
  mod.require=p=>p.startsWith('./')&&fs.existsSync(path.resolve(dir,p))?overlay(p):load(p)
  mod._compile(fs.readFileSync(file,'utf8'),runtime)
  return mod.exports
}
const {ChatService}=overlay('chatService.js')
const basic={conversationId:'destination',mode:'direct',workerKind:'api',model:'plain-model',siteId:'a',keyId:'A',permissionMode:'plan',content:'chosen only'}
function hand(p={}) {
  const {workerKind,siteId,keyId,model}={...basic,...p}
  return {...basic,...p,handoff:{sourceId:'source',requestId:'123',sourceRevision:'v1',workerKind,siteId,keyId,model,workspaceId:null}}
}
function fixture(reply=()=>Response.json({choices:[{message:{content:'ok'},finish_reason:'stop'}]})) {
  const rows=[],fetched=[],events=[],reads=[]
  const db={
    getConversation:id=>({id,title:'test',...db.current}),listMessages:()=>rows.slice(),
    addMessage:v=>{const r={...v,id:String(rows.length)};rows.push(r);return r},
    updateMessage:(id,v)=>{const {routeError,...rest}=v;return rows[id]={...rows[id],...rest}},
    updateConversation(id,patch){db.current={...db.current,...patch}},recordUsage(){},
    listRoles:()=>[{id:'role',name:'planner',workerKind:'api',preferredModel:'other'}],
    listApiKeys:()=>[['A','a'],['B','b'],['C','a']].map(([id,siteId])=>({id,siteId,enabled:true})),
    getApiKeyPlain:id=>{reads.push(id);return {plainKey:'test-'+id}},
    listSites:()=>['a','b'].map(id=>({id,name:id,openaiBase:'https://'+id+'.invalid/v1'})),
    listGroups:()=>[],listPurchaseLots:()=>[],listOfficialPrices:()=>[],
    v5:{listAccounts:()=>[],listExternalAgentConfigs:()=>new Map(),
      getQuotaPoolSettings:()=>({autoRelayFailover:true,autoKeyFailover:true,maxAttempts:3,maxPriceIncreasePercent:100})}
  }
  const tools={detectEnvironment:async()=>({codex:{installed:false}})}
  const chat=new ChatService(db,tools,e=>events.push(e),{fetch:async(url,init)=>{fetched.push({url,init});return reply()}})
  return {db,rows,fetched,events,reads,chat,tools}
}
test('missing local Codex, disabled Codex and invalid model never inspect relay credentials',async()=>{
 for(const cause of ['missing','disabled','invalid']){
   const x=fixture()
   if(cause==='disabled')x.db.v5.listExternalAgentConfigs=()=>new Map([['ext:codex',{enabled:false}]])
   const result=await x.chat.sendMessage({...basic,workerKind:'codex',siteId:null,keyId:null,model:cause==='invalid'?'--bad':'model'})
   assert.equal(result.routeError.code,'ROUTE_UNAVAILABLE')
   assert.equal(x.fetched.length+x.reads.length,0)
   assert.equal(x.events.at(-1).finalMessage.routeError.code,'ROUTE_UNAVAILABLE')
 }
})
test('Codex launches without a shell using stdin, only an isolated handoff prompt, no relay',async t=>{
 const x=fixture()
 // Stub both detection and process creation, never spawn any actual model here.
 const fakeExe=process.execPath
 const cp=require('node:child_process')
 x.tools.detectEnvironment=async()=>({codex:{installed:true,binaryPath:fakeExe}})
 let input,options,args
 t.mock.method(cp,'spawn',(bin,argv,opts)=>{
   assert.equal(bin,fakeExe)
   args=argv; options=opts
   const child=new EventEmitter()
   for(const k of ['stdin','stdout','stderr'])child[k]=new PassThrough()
   child.stdin.on('data',b=>{input=b.toString()})
   process.nextTick(()=>{child.stdout.write('reply');child.emit('close',0)})
   return child
 })
 const res=await x.chat.sendMessage(hand({workerKind:'codex',siteId:null,keyId:null,content:'<选中文本> & $HOME'}))
 assert.equal(res.routeError,null)
 assert.equal(input,'<选中文本> & $HOME')
 assert.ok(args.includes('--ignore-user-config')&&args.includes('read-only')&&args.includes('--no-read-memories'))
 assert.equal(args.at(-1),'-')
 assert.ok(!args.includes(input))
 assert.equal(options.shell,false)
 assert.equal(options.env.OPENAI_API_KEY,undefined)
 await x.chat.sendMessage({...basic,workerKind:'codex',siteId:null,keyId:null,content:'followup'})
 assert.match(input,/选中文本/)
 assert.match(input,/followup/)
 x.rows.push({sender:'user',content:'not included'},{sender:'assistant',content:'external',authorWorker:'api'})
 await x.chat.sendMessage({...basic,workerKind:'codex',siteId:null,keyId:null,content:'fresh'})
 assert.equal(input,'fresh')
 assert.equal(x.fetched.length+x.reads.length,0)
})
test('explicit Codex relay stays on selected site and credential',async()=>{
 const x=fixture()
 const r=await x.chat.sendMessage(hand({workerKind:'codex'}))
 assert.equal(r.routeError,null)
 assert.equal(x.fetched.length,1)
 assert.match(x.fetched[0].url,/^https:\/\/a\.invalid\//)
 assert.equal(x.fetched[0].init.redirect,'error')
 assert.deepEqual(x.reads,['A'])
 assert.deepEqual(JSON.parse(x.fetched[0].init.body).messages,[{role:'user',content:basic.content}])
})
test('handoff refuses history, attachments, @ delegation and changed route before any write',async()=>{
 const h=hand()
 for(const change of [{siteId:'b'},{keyId:'B'},{model:'other'},{content:'hello @planner'},{mode:'arena'},{delegatedRoleId:'role'},
      {attachedFiles:[{relPath:'x',content:'no'}]},{permissionMode:'auto-edit'},{history:true}]){
   const x=fixture()
   if(change.history)x.rows.push({sender:'user',content:'secret'})
   const count=x.rows.length
   await assert.rejects(x.chat.sendMessage({...h,...change}))
   assert.equal(x.fetched.length+x.reads.length,0)
   assert.equal(x.rows.length,count)
 }
})
test('ordinary role may not replace local Codex with relay',async()=>{
 const x=fixture()
 await assert.rejects(x.chat.sendMessage({...basic,workerKind:'codex',siteId:null,keyId:null,content:'@planner explain'}))
 assert.equal(x.fetched.length,0)
})
test('structured rejection and unknown transport outcomes do not trigger alternate credentials or echo secrets',async()=>{
 for(const [status,code,reason] of [[402,'QUOTA_EXHAUSTED'],[429,'RATE_LIMITED'],[429,'QUOTA_EXHAUSTED','insufficient_quota'],[401,'AUTH_REQUIRED'],[500,'RESULT_UNKNOWN'],[0,'RESULT_UNKNOWN']]){
   const x=fixture(()=>{if(!status)throw Error('CANARY')
     return Response.json({error:{code:reason,message:'CANARY'}},{status,headers:{'retry-after':'17'}})})
   const res=await x.chat.sendMessage(basic)
   assert.equal(res.routeError.code,code)
   if(code==='RATE_LIMITED')assert.equal(res.routeError.retryAfterSec,17)
   assert.ok(!JSON.stringify(res).includes('CANARY'))
   assert.equal(x.fetched.length,1)
 }
})
test('interrupted stream persists the first delta before termination and never replays',async()=>{
 let source,seen
 const checkpoint=new Promise(r=>{seen=r})
 const x=fixture(()=>new Response(new ReadableStream({start(c){source=c
   c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'))
 }}),{headers:{'content-type':'text/event-stream'}}))
 const emit=x.chat.rawEmitStream
 x.chat.rawEmitStream=e=>{emit(e); if(e.kind==='delta')seen()}
 const pending=x.chat.sendMessage(basic)
 await checkpoint
 assert.match(x.rows[1].content,/partial/)
 source.close()
 const r=await pending
 assert.equal(r.routeError.code,'INCOMPLETE')
 assert.equal(r.routeError.partial,true)
 assert.match(r.assistantMessage.content,/partial/)
 assert.equal(x.fetched.length,1)
})
test('Antigravity remains a normal direct route but cannot take a privileged handoff',async()=>{
 const x=fixture()
 let ordinary=''
 x.chat.streamAntigravityCli=async prompt=>{ordinary=prompt;return {ok:true,text:'ok',mode:'live',siteName:'agy'}}
 const route={workerKind:'antigravity',siteId:null,keyId:null}
 await assert.rejects(x.chat.sendMessage(hand(route)),/无法保证/)
 assert.equal(x.rows.length,0)
 await x.chat.sendMessage({...basic,...route})
 assert.equal(ordinary,basic.content)
 assert.equal(x.fetched.length,0)
})
test('Codex custom gateway cannot be mistaken for direct login',async()=>{
 const x=fixture()
 x.tools.detectEnvironment=async()=>({codex:{installed:true,currentBaseUrl:'https://other.invalid',binaryPath:process.execPath}})
 const r=await x.chat.sendMessage(hand({workerKind:'codex',siteId:null,keyId:null}))
 assert.equal(r.routeError.code,'ROUTE_UNAVAILABLE')
 assert.equal(x.fetched.length+x.reads.length,0)
})
test('ledger survives reopen without replay and never stores raw payload or secret fields',()=>{
 const {DatabaseSync}=require('node:sqlite')
 const {routeLedger}=overlay('chatCheckpoints932.js')
 const sql=new DatabaseSync(':memory:')
 try{
  sql.exec("PRAGMA foreign_keys=ON;CREATE TABLE messages(id TEXT PRIMARY KEY,conversation_id TEXT); INSERT INTO messages VALUES('a','c'),('b','c'),('z','d');")
  const adapter={getRawDb:()=>sql}
  const records=[{id:'a',content:'partial'},{id:'b',content:'blocked'}]
  const ledger=routeLedger(adapter)
  ledger.begin('a');ledger.begin('b')
  ledger.end('b',{code:'RATE_LIMITED',status:429,retryAfterSec:10,extra:'SECRET'})
  assert.equal(ledger.hydrate('c',records)[0].routeError,undefined)
  const loaded=routeLedger(adapter).hydrate('c',records)
  assert.equal(loaded[0].routeError.code,'INCOMPLETE')
  assert.equal(loaded[1].routeError.code,'RATE_LIMITED')
  assert.ok(loaded[1].routeError.retryAfterSec<=10)
  assert.equal(ledger.hydrate('d',records)[1].routeError,undefined)
  assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM studio_chat_route_errors').all()).includes('SECRET'))
  ledger.end('a',null);sql.exec("DELETE FROM messages WHERE id='b'")
  assert.deepEqual(sql.prepare('SELECT * FROM studio_chat_route_errors').all(),[])
 }finally{sql.close()}
})
test('cancel after first delta preserves content and terminates just once',async()=>{
 const x=fixture(()=>new Response(new ReadableStream({start(c){
   c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"part"}}]}\n\n'))
 }}),{headers:{'content-type':'text/event-stream'}}))
 const emit=x.chat.rawEmitStream
 x.chat.rawEmitStream=e=>{emit(e);if(e.kind==='delta')x.chat.abort(basic.conversationId)}
 const r=await x.chat.sendMessage(basic)
 assert.equal(r.routeError.code,'CANCELLED')
 assert.equal(r.routeError.partial,true)
 assert.match(r.assistantMessage.content,/part/)
 assert.equal(x.events.filter(e=>e.kind==='aborted').length,1)
 assert.equal(x.fetched.length,1)
})
test('fresh Responses API handoff contains no context or extra request after success',async()=>{
 const x=fixture(()=>Response.json({status:'completed',output_text:'answer'}))
 const r=await x.chat.sendMessage(hand({model:'gpt-6.3-astra'}))
 assert.equal(r.routeError,null)
 const b=JSON.parse(x.fetched[0].init.body)
 assert.equal(x.fetched.length,1)
 assert.equal(b.input.length,1)
 assert.equal(b.input[0].content[0].text,basic.content)
 assert.equal(b.tools,undefined)
})

test('direct send refuses stale renderer routes even with the transcript still loading',async()=>{
 for(const patch of [{workerKind:'codex'},{siteId:'b'},{keyId:'C'},{keyId:null}]){
  const x=fixture()
  x.db.current={...basic};x.rows.push({sender:'user',content:'unselected'})
  await assert.rejects(x.chat.sendMessage({...basic,...patch}),/交接/)
  assert.equal(x.rows.length,1);assert.equal(x.fetched.length,0);assert.equal(x.reads.length,0)
 }
})
test('Codex handoff rechecks custom paths after delayed detection', async t=>{
 const x=fixture()
 let started=false
 t.mock.method(require('node:child_process'),'spawn',()=>{started=true;throw Error('never launch')})
 x.tools.detectEnvironment=async()=>{
  x.db.v5.listExternalAgentConfigs=()=>new Map([['ext:codex',{customPath:process.execPath}]])
  return {codex:{installed:true,binaryPath:process.execPath}}
 }
 await x.chat.sendMessage(hand({workerKind:'codex',siteId:null,keyId:null}))
 assert.equal(started,false)
})
test('a pinned reply supplies its own bounded quota without new calls or persisting headers',async()=>{
 for(const status of [200,429,401]){
  const headers={'x-codex-primary-window-minutes':'300','x-codex-primary-used-percent':'25',
    'x-codex-secondary-window-minutes':'10080','x-codex-secondary-used-percent':'95',
    'set-cookie':'private-header','x-auth-token':'private-token'}
  const x=fixture(()=>Response.json(status===200?{choices:[{message:{content:'ok'},finish_reason:'stop'}]}:
    {error:{code:'rejected'}},{headers,status}))
  await x.chat.sendMessage(basic)
  const reply=x.chat.listMessagesWithErrors(basic.conversationId).at(-1)
  if(status===401)assert.equal(reply.channelQuota,undefined)
  else {
   assert.equal(reply.channelQuota.short.remaining,75)
   assert.equal(reply.channelQuota.week.remaining,5)
  }
  assert.doesNotMatch(JSON.stringify(reply),/private-header|private-token|x-codex|test-A/)
  assert.doesNotMatch(JSON.stringify(x.rows),/channelQuota|private-header|private-token/)
  x.db.current.keyId='C'
  assert.equal(x.chat.listMessagesWithErrors(basic.conversationId).at(-1).channelQuota,undefined)
  assert.deepEqual(x.reads,['A'])
  assert.equal(x.fetched.length,1)
 }
})
