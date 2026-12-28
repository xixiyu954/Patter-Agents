'use strict'
const fs=require('node:fs')
const test=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const guard=require('../src/session-guard-hooks.cjs')
const read=file=>fs.readFileSync('runtime/out/'+file,'utf8').replaceAll('\r','')
function once(text,anchor,value){
 assert.ok(anchor.length>0&&text.includes(anchor)&&text.indexOf(anchor)===text.lastIndexOf(anchor),anchor.slice(0,100))
 return text.replace(anchor,()=>value)
}
function slice(text,start,end){
 const begin=text.indexOf(start),stop=text.indexOf(end,begin+start.length)
 assert.ok(begin>=0&&stop>begin,start)
 return text.slice(begin,stop)
}
// Apply the session hooks to the same unbundled host as the desktop build.
// Ignore unrelated hooks for generated JSX fragments. No window or Electron.
let ui=read('renderer-v55/assets/extension-v55.js')
for(const file of ['studio-hooks','handoff-hooks','composer-hooks']){
 require('../src/'+file+'.cjs')((find,replace)=>{if(ui.includes(find))ui=once(ui,find,replace)})
}
ui=require('../src/branch-hooks.cjs').patchRenderer(ui,once)
const main=guard.patchMain(read('main/index.js'),once)
const assemble=(code,scope)=>Function(...Object.keys(scope),'"use strict";\n'+code)(...Object.values(scope))
const first='D:\\Studio\\clips',second='D:\\Studio\\letters'
function fixture(t,seed){
 const sql=new DatabaseSync(':memory:')
 t.after(()=>sql.close())
 sql.exec('CREATE TABLE messages(conversation_id TEXT)')
 if(seed)sql.prepare('INSERT INTO messages VALUES(?)').run('a')
 const row={id:'a',workspacePath:first,title:'原始会话'}
 const db={
  getConversation:id=>id===row.id?{...row}:undefined,
  getRawDb:()=>sql,
  updateConversation:(id,patch)=>{assert.equal(id,row.id);Object.assign(row,patch);return {...row}}
 }
 const calls={},sent=[]
 const names=['CHAT_UPDATE_CONV','CHAT_DELETE_CONV','CHAT_EXPORT_MD','CHAT_SEND']
 const scope={db,handleIpc:(k,fn)=>{calls[k]=fn},IPC_CHANNELS:Object.fromEntries(names.map(v=>[v,v])),
   sendMessageSchema:{parse:v=>v},chatService:{sendMessage:payload=>sent.push(payload)}}
 assemble(slice(main,'function sameStudioRoot','handleIpc(IPC_CHANNELS.CHAT_APPROVE_ENSEMBLE'),scope)
 return {row,sent,db,update:patch=>calls.CHAT_UPDATE_CONV(null,'a',patch),send:v=>calls.CHAT_SEND(null,{conversationId:'a',...v})}
}
test('main rejects a gateway change after local selection before any message reaches the service',t=>{
 const {db,send,sent}=fixture(t,false)
 const state={enabled:true,gatewayConnected:true}
 db.v5={listExternalAgentConfigs:()=>new Map([['ext:codex',state]])}
 const local={expectedWorkspacePath:first,workerKind:'codex',siteId:null,keyId:null}
 assert.throws(()=>send(local),/网关/)
 assert.deepEqual(sent,[])
 send({...local,siteId:'site',keyId:'key'})
 state.gatewayConnected=false
 send(local)
 assert.equal(sent.length,2)
})
test('desktop IPC keeps an existing history in its original workspace, including while messages are loading',t=>{
 const {row,update}=fixture(t,true)
 assert.throws(()=>update({workspacePath:second,title:'不应保存'}),/已有历史/)
 assert.throws(()=>update({workspacePath:null}),/已有历史/)
 assert.throws(()=>update({workspacePath:{}}),/目录无效/)
 assert.equal(row.title,'原始会话')
 assert.equal(update({workspacePath:'d:/STUDIO/Clips/'}).workspacePath,first)
 assert.equal(update({title:'改名'}).title,'改名')
})
test('empty conversation may change folders; a late send must match the new owner',t=>{
 const {row,sent,update,send}=fixture(t,false)
 update({workspacePath:second})
 assert.equal(row.workspacePath,second)
 assert.throws(()=>send({expectedWorkspacePath:first}),/工作区已变化/)
 assert.equal(sent.length,0)
 send({expectedWorkspacePath:second})
 send({})
 assert.deepEqual(sent,[{conversationId:'a'},{conversationId:'a'}])
 update({workspacePath:null})
 send({expectedWorkspacePath:''})
 assert.equal(sent.length,3)
})
test('renderer blocks sending during a folder mismatch, restores the prior root, and allows loaded empty conversations',()=>{
 const code=slice(ui,'function sameStudioRoot','const [composerPrefs]')
 const state={priorConversation:{id:'a',workspacePath:first},activeConvId:'a',workspacePath:second,
  messages:[],activeConvRef:{current:'a'},runRef:{current:null},setStudioPlan:()=>{},setStudioStage:()=>{}}
 let loaded=null,restored=''
 state.React={useState:()=>[loaded],useRef:current=>({current})}
 state.setWorkspacePath=v=>{restored=v}
 const view=()=>assemble(code+';return {workspaceMismatch,restoreWorkspace}',state)
 assert.equal(view().workspaceMismatch,true)
 loaded='a'
 assert.equal(view().workspaceMismatch,false)
 state.messages.push({conversationId:'a'})
 assert.equal(view().workspaceMismatch,true)
 view().restoreWorkspace()
 assert.equal(restored,first)
 const start=slice(ui,'const handleSend = async () => {','if(priorConversation?.workerKind==="branch"')
 assert.ok(start.includes('if(workspaceMismatch)'))
 assert.ok(ui.includes('expectedWorkspacePath: workspacePath || ""'))
 assert.ok(ui.includes('setLoadedHistory(null);moveDraft('))
})
function creator(selectedChannel={workerKind:'codex',local:true,callable:true,model:'demo'}){
 const events=[],creation=Promise.withResolvers(),draft='请保留尚未完成的草稿。'
 const writes=[],conversations=[{id:'a'}]
 const env={
  draft,activeConvId:'a',activeConvRef:{current:'a'},workspacePath:first,
  runRef:{current:null},mounted:{current:true},sessionEpoch:{current:1},creationLock:{current:false},
  conversationChannels:{current:new Map()},messageSeq:{current:0},selectedModel:selectedChannel.model,selectedSiteId:selectedChannel.siteId,selectedChannel,
  reasoningEffort:'high',contextBudgetK:128,showToast:s=>events.push(['toast',s]),p6StatusText:e=>String(e),
  p6Bridge:()=>({chat:{createConversation:config=>{events.push(['create',config]);return creation.promise}}}),
  conversationScope:id=>({setDraft:value=>writes.push([id,value])}),
  setConversations:fn=>{events.push(['list',fn(conversations)])},
  loadAllData:()=>events.push(['refresh'])
 }
 for(const name of ['setCreating','setDraft','setActiveConvId','setCenterView','setRealVisual','setVisualPreview','setPhaseIndex',
  'setStreamError','setMessages','setStudioPlan','setStudioStage','setAssemblyPlan','setLoadedHistory','navigate']){
  env[name]=v=>events.push([name,v])
 }
 const code=slice(ui,'const handleNewTask = async (mode="carry") => {','const handleSelectConv = async (convId, branchRow=null)')
 return {env,draft,events,writes,creation,run:assemble(code+';return handleNewTask',env)}
}
test('new tasks round-trip exact API, local and unbound destinations before first dispatch',async t=>{
 const source=require('../src/initial-session.cjs').blankConversation(read('main/db/database.js'),once)
 const sql=new DatabaseSync(':memory:')
 t.after(()=>sql.close())
 const cols=source.match(/INSERT INTO conversations \(\s*(id, title, project_name,[^)]*permission_mode_v3[^)]*)\)/)
 assert.ok(cols)
 sql.exec('CREATE TABLE conversations ('+cols[1]+')')
 const store=assemble('return new class { '+slice(source,'mapConversation(row) {','updateConversation(id, patch) {')+' }',{node_crypto:require('node:crypto')})
 store.db=sql;store.v3={getDefaultPermissionMode:()=>'ask'}
 const detached={workerKind:'branch',siteId:null,keyId:null,model:'待选通道'}
 const local={workerKind:'codex',siteId:null,keyId:null,model:'demo'}
 const cloud={workerKind:'api',siteId:'site',keyId:'key',model:'demo'}
 for(const [selection,expected] of [
  [{...local,local:true,callable:true},local],
  [{...local,local:true,callable:true,workerKind:'antigravity',model:'antigravity-local'},{...local,workerKind:'antigravity',model:'antigravity-local'}],
  [{...cloud,callable:true},cloud],
  [{...cloud,workerKind:'codex',callable:true},{...cloud,workerKind:'codex'}],
  [{...cloud,callable:true,keyId:null},detached],
  [{...cloud,callable:false,previewOnly:true},detached]
 ]){
  const {run,events,creation}=creator(selection)
  const pending=run('blank')
  const payload=events.find(e=>e[0]==='create')[1]
  const row=store.createConversation(payload)
  creation.resolve(row)
  assert.equal(await pending,true)
  const {workerKind,siteId,keyId,model}=store.getConversation(row.id)
  assert.deepEqual({workerKind,siteId,keyId,model},expected)
 }
 assert.equal(store.createConversation({}).siteId,'site-autocode')
})
test('the shared local selector rejects an intercepted Codex without disabling relay routes',()=>{
 const code=slice(ui,'function p6AgentKind(agent) {','function p6DescribeSource(')
 const [local,relay]=assemble(code+';return [p6LocalChannel,p6CodexRelay]',{})
 const agent={id:'ext:codex',name:'Codex',installed:true,enabled:true,gatewayConnected:true}
 assert.equal(local(agent,'demo').callable,false)
 assert.match(local(agent,'demo').hint,/网关/)
 assert.equal(local({...agent,gatewayConnected:false},'demo').callable,true)
 assert.equal(relay({siteId:'s',groupId:'g',groupName:'',callable:true,model:'demo'},agent).callable,true)
})
test('failed create is single flight, releases the lock, and never wipes draft or plan',async()=>{
 const {env,events,writes,creation,run}=creator()
 const pending=run('blank')
 assert.equal(await run('blank'),false)
 assert.equal(events.filter(x=>x[0]==='create').length,1)
 creation.reject(Error('测试写入失败'))
 assert.equal(await pending,false)
 assert.equal(env.creationLock.current,false)
 assert.equal(env.activeConvRef.current,'a')
 assert.deepEqual(writes,[])
 assert.deepEqual(events.map(x=>x[0]),['setCreating','create','toast','setCreating'])
})
test('late completion after typing, route change or a different conversation cannot mutate the live composer',async()=>{
 for(const change of [e=>e.sessionEpoch.current++,e=>e.activeConvRef.current='b',e=>e.mounted.current=false]){
  const {env,events,writes,creation,run}=creator()
  const pending=run('blank');change(env)
  creation.resolve({id:'created'})
  assert.equal(await pending,false)
  assert.ok(!events.some(x=>['setDraft','setActiveConvId','setMessages','setStudioPlan','navigate'].includes(x[0])))
  assert.deepEqual(writes,[])
  assert.equal(env.creationLock.current,false)
 }
})
test('both new conversation modes preserve the original draft; only blank clears the destination',async()=>{
 for(const mode of ['blank','carry']){
  const {env,events,writes,creation,run,draft}=creator()
  const pending=run(mode)
  assert.deepEqual(writes,[])
  assert.equal(events.some(e=>e[0]==='setDraft'),false)
  creation.resolve({id:'created',workspacePath:first})
  assert.equal(await pending,true,JSON.stringify(events))
  assert.deepEqual(writes,[['a',draft]])
  assert.equal(env.activeConvRef.current,'created')
  assert.deepEqual(events.filter(x=>x[0]==='setDraft'),mode==='blank'?[['setDraft','']]:[])
  assert.ok(events.some(x=>x[0]==='setStudioPlan'&&x[1]===null))
  assert.equal(env.creationLock.current,false)
 }
})

test('an in-flight split send cannot be opened from history and a stale second switch cannot copy the first draft',async()=>{
 const {createSessionState}=require('../src/features/session/state.cjs')
 const session=createSessionState(),next=session.scope(first,'b')
 const rows=['a','b','c'].map(id=>({id,workspacePath:first}))
 const drafts=[],reads=[],notices=[]
 const env={
  activeConvId:'a',activeConvRef:{current:'a'},mounted:{current:true},runRef:{current:null},creationLock:{current:false},
  conversationScope:id=>session.scope(first,id),conversations:rows,conversationChannels:{current:new Map()},
  draft:'主会话未发',setDraft:text=>drafts.push(text),showToast:text=>notices.push(text),
  p6RouteForRecord:()=>null,channels:[],agents:[],loadMessages:async id=>reads.push(id),loadAllData:async()=>{}
 }
 for(const key of ['setSelection','setLoadedHistory','setActiveConvId','setAssemblyPlan','setStreamError','setVisualPreview',
  'setRealVisual','setPhaseIndex','navigate','setCenterView','setMessages','loadEffort','loadBudget','setWorkspacePath'])env[key]=()=>{}
 const move=slice(ui,'const moveDraft=(from,to,destination)=>{','\n        };')+'\n        };'
 const change=slice(ui,'const handleSelectConv = async (convId, branchRow=null) => {','const runAction = async (')
 const select=assemble(move+'\n'+change+';return handleSelectConv',env)
 next.setTask({partial:'尚在继续'})
 await select('b')
 assert.equal(env.activeConvRef.current,'a')
 assert.deepEqual(drafts,[]);assert.deepEqual(reads,[])
 assert.match(notices.at(-1),/分屏/)
 next.setTask(null);next.setDraft('副屏未发')
 const opened=select('b')
 await select('c');await opened
 assert.equal(env.activeConvRef.current,'b')
 assert.equal(next.getDraft(),'副屏未发')
 assert.equal(session.scope(first,'a').getDraft(),'主会话未发')
 assert.deepEqual(drafts,['副屏未发']);assert.deepEqual(reads,['b'])
})

test('late archive queries cannot hide a new conversation, even if the lookup failed',async()=>{
 const archive=slice(ui,'// BP4: archived tasks','if (!initialBoot.current')
 for(const rejected of [false,true])for(const mode of ['newer','split','unmounted','ok']){
  const pending=Promise.withResolvers(),published=[]
  const env={p6Bridge:()=>({archive:{list:()=>pending.promise}}),mounted:{current:true},seq:3,refreshSeq:{current:3},
   listRevision:1,conversationRevision:{current:1},nextConvs:[{id:'a'},{id:'b'}],setConversations:rows=>published.push(rows)}
  assemble(archive,env)
  if(mode==='newer')env.refreshSeq.current++
  if(mode==='split')env.conversationRevision.current++
  if(mode==='unmounted')env.mounted.current=false
  if(rejected)pending.reject(Error('归档服务暂时不可用'))
  else pending.resolve({items:[{id:'b'}]})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(published,mode!=='ok'?[]:[rejected?env.nextConvs:[{id:'a'}]])
 }
})

test('direct send waits for the selected history and preserves text edited while workspace confirmation is pending',async()=>{
 const code=slice(ui,'const handleSend = async () => {','const handleAbort = async () => {')
 for(const loaded of [false,true]){
  const gate=Promise.withResolvers(),updates=[],posts=[],notices=[]
  let current='第一条'
  const bridge={chat:{updateConversation:async id=>{updates.push(id);await gate.promise},sendMessage:async payload=>{posts.push(payload);return {}}}}
  const env={activeConvId:'a',activeConvRef:{current:'a'},runRef:{current:null},creationLock:{current:false},workspaceMismatch:false,
   priorConversation:{id:'a',workerKind:'codex'},selectedChannel:{local:true,workerKind:'codex',callable:true},loadedHistory:loaded?'a':null,
   messages:[],streaming:false,draft:current,p6Bridge:()=>bridge,showToast:text=>notices.push(text),mustHandoff:false,
   runSeq:{current:0},messageSeq:{current:0},userLockedMirrorRef:{current:false},conversationChannels:{current:new Map()},
   selectedWorkerKind:'codex',selectedModel:'demo',reasoningEffort:'high',contextBudgetK:128,workspacePath:first,
   setDraft:value=>{current=typeof value==='function'?value(current):value},p6StatusText:e=>String(e)}
  for(const key of ['setStreaming','setMessages','setPhaseIndex','setStreamError','setChannelAnchor','setRealVisual','setCenterView',
   'setVisualPreview','loadMessages','loadAllData'])env[key]=()=>{}
  const run=assemble(code+';return handleSend',env)
  const task=run()
  current='刚开始编辑的下一条';gate.resolve();await task
  assert.deepEqual(updates,loaded?['a']:[])
  assert.deepEqual(posts.map(p=>p.content),loaded?['第一条']:[])
  assert.equal(current,'刚开始编辑的下一条')
  if(!loaded)assert.match(notices.at(-1),/会话记录/)
 }
})
