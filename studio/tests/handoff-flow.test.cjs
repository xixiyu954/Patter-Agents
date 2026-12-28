'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const hooks=require('../src/handoff-hooks.cjs')
const deferred=()=>Promise.withResolvers()

function fixture(){
 const {createHandoffFlow}=require('../src/features/handoff/flow.cjs')
 const calls=[],issues=[]
 const input={sourceId:'parent',repo:'D:\\demo',sourceRevision:'v1',body:'接手说明',
  route:{id:'s-k',siteId:'s',keyId:'k',model:'demo',workerKind:'api'},
  rules:[{id:'r1',revision:1,text:'只读'}]}
 let edit={goal:input.body},clock=10,active='parent',run=null
 const session={getEdit:()=>edit,setEdit:v=>{edit=v}}
 const api={
  verify:async()=>true,
  preview:async p=>({token:'memory-only',model:p.route.model,body:p.body}),
  reserve:async(token,draft)=>{
   calls.push('reserve')
   assert.equal(token,'memory-only')
   assert.equal(draft,'原草稿')
   return {child:{id:'child',workspacePath:input.repo}}
  },
  execute:async token=>{
   assert.equal(token,'memory-only')
   assert.equal(active,'child','early replies must reach the installed destination')
   calls.push('execute')
   return {routeError:null}
  },
  discard:async token=>calls.push('discard '+token)
 }
 const host={
  input,draft:'原草稿',
  active:p=>p.sourceId===active&&p.repo===input.repo,
  begin:p=>{
   assert.equal(run,null)
   run={text:p.body,channel:p.route}
   calls.push('begin')
   return run
  },
  install:(task,child)=>{
   assert.equal(task,run)
   active=task.conversationId=child.id
   calls.push('install')
  },
  finish:async(task,issue)=>{
   assert.equal(task,run)
   run=null
   if(issue)issues.push(issue)
   calls.push('finish')
  }
 }
 const open=()=>createHandoffFlow({api,host:()=>host,session,now:()=>clock})
 return {flow:open(),open,api,input,calls,issues,session,host,advance:n=>{clock+=n},switchTo:id=>{active=id}}
}

test('window host creates a single scoped state and delegates all booking IPC',()=>{
 const blocks=[]
 hooks((needle,replace)=>blocks.push(replace))
 const code=blocks.join('\n')
 assert.ok(code.includes('PatterHome.createSessionState()'))
 assert.doesNotMatch(code,/sessionDrafts|beginHandoff|domain:\s*["']handoff/)
})

test('the injected host switches drafts by both records and accepts an unlisted child with no project',async()=>{
 const {runInNewContext}=require('node:vm')
 const {createSessionState}=require('../src/features/session/state.cjs')
 let state,host
 hooks((needle,replacement)=>{
  if(needle.startsWith('const [draft, setDraft]'))state=replacement
  if(needle.startsWith('const studioShared='))host=replacement.split('const studioShared=')[0]
 })
 const sessionRef={current:null},drafts=[],warnings=[],restored=[]
 const context={
  React:{useRef:()=>sessionRef,useState:()=>['未发草稿',text=>drafts.push(text)]},
  PatterHome:{createSessionState},workspacePath:'C',conversations:[{id:'old',workspacePath:'A'},{id:'new',workspacePath:'B'}],
  activeConvRef:{current:'old'},mounted:{current:true},runRef:{current:null},runSeq:{current:0},streaming:false,
  setStreamError:value=>warnings.push(value),showToast:()=>{},loadAllData:()=>{},
  loadMessages:id=>restored.push(id),messageSeq:{current:0},conversationChannels:{current:new Map()}
 }
 for(const key of ['Conversations','Selection','AssemblyPlan','ActiveConvId','Messages','StudioPlan',
  'StudioStage','CenterView','Streaming','RealVisual','PhaseIndex'])context['set'+key]=()=>{}
 const render=()=>runInNewContext('(()=>{'+state+host+'return {moveDraft,sessionState,handoffHost}})()',context)
 const {moveDraft,sessionState,handoffHost}=render()
 assert.equal(render().sessionState,sessionState)
 sessionState.scope('B','new').setDraft('切换目标')
 sessionState.scope('','child').setDraft('无项目')
 moveDraft('old','new')
 assert.equal(sessionState.scope('A','old').getDraft(),'未发草稿')
 assert.equal(sessionState.scope('C','old').getDraft(),'')
 assert.deepEqual(drafts,['切换目标'])
 const input={sourceId:'old',route:{id:'route'},body:'只发送正文'}
 const first=handoffHost.begin(input)
 assert.throws(()=>handoffHost.begin(input))
 await handoffHost.finish(first,'结果待核对')
 assert.equal(warnings.at(-1),'结果待核对','refresh links on the source when reserve loses its reply')
 const run=handoffHost.begin(input)
 handoffHost.install(run,{id:'child',workspacePath:null})
 assert.deepEqual(drafts,['切换目标','无项目'])
 assert.equal(context.activeConvRef.current,'child')
 assert.equal(context.runRef.current.conversationId,'child')
 assert.equal(context.conversationChannels.current.get('child'),input.route)
 await handoffHost.finish(run)
 assert.deepEqual(restored,['child'])
 assert.equal(context.runRef.current,null)
})

test('preview never dispatches or gives the view a grant, double confirm installs before the first delta',async()=>{
 const f=fixture(),hold=deferred(),entered=deferred(),execute=f.api.execute
 f.api.execute=async token=>{const result=await execute(token);entered.resolve();await hold.promise;return result}
 const view=await f.flow.preview(f.input)
 assert.equal(view.body,f.input.body)
 assert.ok(!JSON.stringify(view).includes('memory-only'))
 assert.deepEqual(f.calls,[])
 const first=f.flow.confirm(),second=f.flow.confirm()
 await entered.promise
 f.flow.discard() // destination mounted, source sheet unmounted
 hold.resolve()
 await Promise.all([first,second])
 assert.deepEqual(f.calls,['begin','reserve','install','execute','finish'])
 assert.equal(f.session.getEdit(),null)
 await assert.rejects(f.flow.confirm())
 await assert.rejects(f.open().confirm())
})

test('late preview for a changed source is discarded, including when the sheet closed',async()=>{
 for(const change of [f=>f.switchTo('other'),f=>f.flow.discard()]){
  const f=fixture(),entered=deferred(),reply=deferred()
  f.api.preview=()=>{entered.resolve();return reply.promise}
  const pending=f.flow.preview(f.input)
  await entered.promise
  change(f)
  reply.resolve({token:'stale',body:f.input.body})
  await assert.rejects(pending)
  await assert.rejects(f.flow.confirm())
  assert.deepEqual(f.calls,['discard stale'])
 }
})

test('a different workspace, source revision, body, rule, destination or credential invalidates the grant',async()=>{
 for(const change of [p=>p.repo='D:\\new',p=>p.sourceRevision='v2',p=>p.body+='x',
  p=>p.rules[0].revision++,p=>p.route.model='other',p=>p.route.keyId='other',p=>p.route.siteId='new']){
  const f=fixture()
  await f.flow.preview(f.input)
  change(f.input)
  await assert.rejects(f.flow.confirm())
  assert.deepEqual(f.calls,['discard memory-only'])
 }
})

test('five minute expiry and rule changes during verification prevent reservation',async()=>{
 for(const change of [f=>f.advance(300000),f=>f.flow.discard(),f=>f.switchTo('other')]){
  const f=fixture(),entered=deferred(),checked=deferred()
  await f.flow.preview(f.input)
  f.api.verify=()=>{entered.resolve();return checked.promise}
  const pending=f.flow.confirm()
  await entered.promise
  change(f)
  checked.resolve(true)
  await assert.rejects(pending)
  assert.deepEqual(f.calls,['discard memory-only'])
  assert.equal(f.session.getEdit().goal,'接手说明')
 }
})

test('reservation interrupted before install and lost execution replies only prompt for review',async()=>{
 for(const stage of ['reserve','switch','discard','execute']){
  const f=fixture(),reserve=f.api.reserve
  f.api.reserve=async(...args)=>{
   const result=await reserve(...args)
   if(stage==='reserve')throw Error('IPC closed')
   if(stage==='switch')f.switchTo('other')
   if(stage==='discard')f.flow.discard()
   return result
  }
  f.api.execute=async()=>{f.calls.push('execute');throw Error('IPC closed')}
  await f.flow.preview(f.input)
  await assert.rejects(f.flow.confirm(),/待核对/)
  assert.match(f.issues[0],/待核对/)
  await assert.rejects(f.flow.confirm())
  assert.equal(f.calls.filter(c=>c==='reserve').length,1)
  assert.equal(f.calls.filter(c=>c==='execute').length,Number(stage==='execute'))
  assert.equal(f.calls.at(-1),'finish')
 }
})

test('adapter keeps the desk protocol and preserves an explicit reservation rejection',async()=>{
 const {createHandoffApi}=require('../src/features/handoff/api.cjs')
 const f=fixture(),packets=[]
 const api=createHandoffApi({studioDesk:async p=>{
  packets.push(p)
  if(p.action==='reserve')return {ok:false,error:'请先另存草稿再交接'}
  if(p.action==='preview')return {ok:true,data:{body:f.input.body,token:'single'}}
  return {ok:true,data:true}
 }})
 Object.assign(f.api,{preview:api.preview,reserve:api.reserve,discard:api.discard})
 await f.flow.preview(f.input)
 await assert.rejects(f.flow.confirm(),/另存草稿/)
 assert.deepEqual(packets.map(p=>p.action),['preview','reserve','discard'])
 assert.ok(packets.every(p=>p.domain==='handoff'))
 assert.deepEqual(packets[1],{domain:'handoff',action:'reserve',token:'single',saveDraft:'原草稿'})
 assert.deepEqual(f.issues,[])
 assert.equal(f.session.getEdit().goal,f.input.body)
})

test('an incomplete execution reply never counts as a confirmed result',async()=>{
 const f=fixture()
 f.api.execute=async()=>({})
 await f.flow.preview(f.input)
 await assert.rejects(f.flow.confirm(),/待核对/)
 assert.match(f.issues[0],/待核对/)
 await assert.rejects(f.flow.confirm())
})

test('the adapter sends only the selected route and rule fields without renderer metadata',async()=>{
 const {createHandoffApi}=require('../src/features/handoff/api.cjs')
 const packets=[]
 const api=createHandoffApi({studioDesk:async p=>{packets.push(p);return {ok:true}}})
 const {input}=fixture()
 await api.preview({...input,action:'execute',saveDraft:'私有文字',
  route:{...input.route,displayOnly:'local'},rules:input.rules.map(r=>({...r,source:'private'}))})
 assert.deepEqual(packets,[{domain:'handoff',action:'preview',...input,
  route:{workerKind:'api',model:'demo',siteId:'s',keyId:'k'}}])
})
