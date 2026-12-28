'use strict'
// All account packets and IPC replies below are in-process fixtures. No CLI,
// application window, account files, upstream network or provider are used.
const test=require('node:test')
const assert=require('node:assert/strict')
const {scope,routePlatform,createQuotaStore,snapshot,project}=require('../src/cockpit-quota.cjs')
const {createCockpit}=require('../src/cockpit-cli.cjs')
const vm=require('../src/cockpit-accounts-model.cjs')
const local={local:true,id:'local:codex',workerKind:'codex',agentId:'ext:codex',source:'本机 Codex CLI',model:'codex-local'}
const props={repo:'D:/A',session:'fixture',channel:local}
const key=scope(props)
const reply={status:'available',windows:[{label:'7 天',remaining:0}]}
const examples=[{id:'A',label:'账号 一'},{id:'B',label:'账号 二'}]

test('local quota scope includes project, session, credentials and agent, with no Gemini to Antigravity fallback',()=>{
 assert.equal(routePlatform(local),'codex')
 for(const [id,expected] of [['local:claude-code','claude_manager'],['ext:antigravity','antigravity'],['cursor-cli','cursor'],
  ['gemini',''],['gemini_cli',''],['unknown',''],['__proto__',''],['minimax-code','minimaxcode']]){
  assert.equal(routePlatform({...local,agentId:id}),expected,id)
 }
 for(const changes of [{repo:'D:/B'},{session:'another'},{mustHandoff:true}])assert.notEqual(scope({...props,...changes}),key)
 for(const field of ['id','agentId','model','workerKind','profileId','accountId','siteId','keyId','groupName','groupId']){
  assert.notEqual(scope({...props,channel:{...local,[field]:'changed'}}),key)
 }
 assert.equal(scope({...props,channel:{...local,local:false}}),'')
 assert.equal(scope({...props,workspaceMismatch:true}),'')
})

test('retrying a failed manual read or refresh never falls back to another current account',async()=>{
 for(const failure of ['accounts','quota','refresh']){
  let current='',fail=''
  const reads=[]
  const store=createQuotaStore(async(action,params)=>{
   if(action===fail)throw Error('private failure')
   if(action==='accounts')return {accounts:examples.map(a=>({...a,current:a.id===current}))}
   reads.push(params.id)
   return reply
  })
  const load=options=>store.load('scope','antigravity',options)
  await load()
  if(failure==='refresh')await load({index:1})
  current='A'
  fail=failure
  await load(failure==='refresh'?{refresh:true}:{index:1})
  const failed=store.view('scope')
  assert.equal(failed.data,null)
  assert.equal(failed.manual,true,failure)
  assert.equal(failed.selected,1)
  assert.doesNotMatch(failed.error,/private/)
  fail=''
  await load()
  assert.equal(reads.at(-1),'B')
  assert.equal(store.view('scope').label,'账号 二')
 }
})

test('a stale refresh confirmation cannot authorize refreshing a different selection',async()=>{
 const calls=[]
 const store=createQuotaStore(async(action,params)=>{
  calls.push(action)
  return action==='accounts'?{accounts:examples}:reply
 })
 const load=options=>store.load('scope','antigravity',options)
 await load()
 const first=await load({index:0})
 const second=await load({index:1})
 await load({refresh:true,expected:first})
 assert.equal(calls.includes('refresh'),false)
 assert.equal(store.view('scope').data,second)
 await load({refresh:true,expected:second})
 assert.equal(calls.at(-1),'refresh')
})

test('CLI exposes strictly typed safe flags and subscription date only, no login expiry or raw identity',async()=>{
 const accounts=[{id:'first',email:'alice@example.test',isCurrent:true,isPaused:false,subscriptionExpiresAt:1800000000},
  {id:'other',current:'true',paused:1,expiresAt:1800000000,secret:'do-not-allow'}]
 const cli=createCockpit({exists:async()=>true,execute:async()=>JSON.stringify(accounts)})
 const list=await cli({action:'accounts',platform:'codex'})
 assert.equal(list.accounts[0].current,true)
 assert.equal(list.accounts[0].paused,false)
 assert.equal(list.accounts[0].expiresAt,1800000000000)
 for(const k of ['current','paused','expiresAt'])assert.equal(list.accounts[1][k],undefined)
 assert.doesNotMatch(JSON.stringify(list),/alice|example|first|other|do-not-allow/)
 const s={...vm.initial(),platform:'codex',accounts:list.accounts,quotas:new Map([['old',reply]])}
 const next=await vm.apply(async()=>({ok:true}),s,vm.prepare(s,'switch',s.accounts[1]))
 assert.equal(next.accounts,null)
 assert.equal(next.quotas.size,0)
})

test('default Codex binding is resolved through opaque handles and checked again before refresh',async()=>{
 const calls=[]
 let id='B'
 const store=createQuotaStore(async(action,params)=>{
  calls.push([action,params])
  if(action==='accounts')return {accounts:examples}
  if(action==='codexStatus')return {bound:true,account:{id}}
  return reply
 })
 await store.load(key,'codex',{refresh:true})
 assert.equal(calls.length,0)
 await store.load(key,'codex')
 assert.equal(store.view(key).label,'账号 二')
 assert.deepEqual(calls[2],['quota',{platform:'codex',id:'B'}])
 await store.load(key,'codex',{refresh:true})
 assert.deepEqual(calls[5],['refresh',{platform:'codex',id:'B',confirm:true}])
 id='A'
 await store.load(key,'codex',{refresh:true})
 assert.equal(calls.length,8)
 assert.match(store.view(key).error,/账号已变化/)
 assert.equal(store.view(key).data,null)
})

test('unknown or ambiguous account needs explicit selection, which tracks handle across reordering',async()=>{
 for(const accounts of [examples.slice(0,1),examples,examples.map(a=>({...a,current:true}))]){
  const calls=[]
  let list=accounts
  const store=createQuotaStore(async(action,params)=>{
   calls.push([action,params])
   return action==='accounts'?{accounts:list}:reply
  })
  await store.load('scope','antigravity')
  assert.equal(calls.length,1)
  assert.match(store.view('scope').error,/选择/)
  list=[...accounts].reverse()
  await store.load('scope','antigravity',{index:0})
  assert.deepEqual(calls[2],['quota',{platform:'antigravity',id:'A'}])
  assert.equal(store.view('scope').manual,true)
  list=[]
  await store.load('scope','antigravity',{refresh:true})
  assert.equal(store.view('scope').data,null)
  assert.equal(calls.length,4)
 }
})

test('double click, invalidation and route unmount cannot publish stale snapshots or repeat an action',async()=>{
 let resolve,count=0
 const store=createQuotaStore(async action=>{
  if(action==='accounts'){count++;return new Promise(done=>{resolve=done})}
  assert.fail('stale account lookup must not issue quota command')
 })
 const pending=store.load(key,'codex')
 await store.load(key,'codex')
 assert.equal(count,1)
 store.clear('codex')
 resolve({accounts:[{...examples[1],current:true}]})
 await pending
 assert.equal(store.view(key).data,null)
 const unmount=store.subscribe(key,()=>{})
 const next=store.load(key,'codex')
 unmount()
 await Promise.resolve()
 resolve({accounts:[{...examples[0],current:true}]})
 await next
 assert.equal(store.view(key).data,null)
 assert.equal(store.view(key).busy,false)
})

test('percent progress, balance, stale reset, unknown values and freshness timestamps stay separate',()=>{
 const now=1800000000000
 const data=snapshot({status:'available',updatedAt:now,windows:[
  {label:'5 小时',remaining:0,amount:97,total:1000,resetAt:now+1000},
  {label:'余额',amount:3000},{label:'已过期',remaining:100,resetAt:now-1},
  {label:'user@invalid.test',remaining:22.5},{label:'无效',remaining:500}
 ]},now)
 const read=(time=now)=>project(data,time,vm.stamp)
 assert.deepEqual(read().windows.map(x=>x.amount),[0,null,22.5])
 assert.equal(read().windows[0].text,'0% 剩余')
 assert.match(read().windows[1].text,/余额/)
 assert.doesNotMatch(JSON.stringify(read()),/@|invalid/)
 assert.equal(read(now+1000).windows.length,2)
 assert.equal(read().stale,false)
 assert.equal(read(now+1800000).stale,true)
 assert.match(read(now+1800000).message,/过期/)
 for(const status of ['stale','unavailable','failed','other']){
  assert.equal(project(snapshot({...reply,status},now),now,vm.stamp).windows.length,0)
 }
})

test('single 7-day quota renders in the weather dock without a scene dependency or fabricated second window',async()=>{
 const {transformSync}=require('esbuild'),fs=require('node:fs'),{createRequire}=require('node:module')
 const filename=require.resolve('../src/WeatherDock.jsx'),localRequire=createRequire(filename)
 const source=transformSync(fs.readFileSync(filename,'utf8'),{loader:'jsx',target:'chrome130'}).code
 const mod={exports:{}}
 const labels=[]
 const React={useState:x=>[x,()=>{}],useLayoutEffect:()=>{},useRef:x=>({current:x}),
  createElement(type,attrs,...children){
   if(typeof type==='function')return type({...attrs,children})
   if(attrs?.['aria-label'])labels.push(attrs['aria-label'])
   return children.flat(Infinity).filter(Boolean).join(' ')
  }}
 const status={source:local.source,windows:[{label:'7 天',text:'0% 剩余'}]}
 const fakeRequire=path=>{
  if(path==='./use-channel-status.cjs')return ()=>()=>status
  if(path==='./CockpitQuotaActions.jsx')return ()=>()=> '读取额度'
  return localRequire(path)
 }
 new Function('require','module',source)(fakeRequire,mod)
 const render=mod.exports(React,()=>null,()=>null)
 assert.match(render({p:props}),/读取额度/)
 assert.match(labels[0],/7 天 0% 剩余/)
 assert.doesNotMatch(labels[0],/5 小时|本周/)
 status.windows.push({label:'5 小时',text:'未提供'})
 assert.doesNotMatch(render({p:props}),/查看全部/)
 status.windows=[]
 status.cockpitStale=true
 assert.match(render({p:props}),/快照已过期/)
 status.cockpitStale=false
 status.balance={label:'$4.00',stale:true}
 assert.match(render({p:{...props,channel:{...local,local:false}}}),/已过期/)
})
