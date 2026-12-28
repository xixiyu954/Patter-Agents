'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('../src/cockpit-accounts-model.cjs')

function fixture(data={}){
 const steps=[]
 const call=async(action,values)=>{
  steps.push([action,values])
  const result=data[action]
  if(result instanceof Error)throw result
  if(!result)throw Error('Unexpected action '+action)
  return result
 }
 return {steps,call}
}
const device={
 status:{installed:true,desktop:true,version:'1.6.9',path:'D:\\private\\tools.exe'},
 doctor:{connected:true,capabilities:['codex','cursor']},
 platforms:{platforms:['codex','cursor','codex','unknown']}
}
const one={id:'1',label:'账号 01',tags:['工•••'],plan:'Plus'}
const two={id:'2',label:'账号 02',tags:[],plan:''}
const state=()=>({...vm.initial(),info:{desktop:true},platform:'codex',accounts:[one,two]})

test('initial probe never enumerates accounts, opens apps or invokes quota endpoints',async()=>{
 const {call,steps}=fixture(device)
 assert.deepEqual(await vm.detect(call),{installed:true,desktop:true,version:'1.6.9',connected:true,platforms:['codex','cursor']})
 assert.deepEqual(steps.map(x=>x[0]),['status','doctor','platforms'])
 const missing=fixture({status:{installed:false,desktop:true}})
 assert.equal((await vm.detect(missing.call)).desktop,true)
 assert.equal(missing.steps.length,1)
 const offline=fixture({...device,doctor:{connected:false,capabilities:['codex']}})
 assert.equal((await vm.detect(offline.call)).connected,false)
 assert.equal(offline.steps.length,2)
 const bad=fixture({...device,doctor:Error('D:\\private\\secret')})
 assert.doesNotMatch(JSON.stringify(await vm.detect(bad.call)),/private|secret/)
})

test('manual list excludes private fields, quota belongs to the chosen row and platform only',async()=>{
 const {call,steps}=fixture({
  accounts:{accounts:[one,{id:'b',label:'user@example.org',plan:'sk-test',tags:['sensitive@example.org'],secret:'hidden-field'}]},
  quota:{status:'available',windows:[{label:'5 小时',remaining:0}]}
 })
 const s={...state(),...await vm.read(call,state(),'accounts')}
 assert.doesNotMatch(JSON.stringify(s.accounts),/@|sk-test|hidden-field/)
 const {quotas}=await vm.read(call,s,'quota',s.accounts[0])
 assert.equal(quotas.get('1').windows[0].remaining,0)
 assert.equal(quotas.has('b'),false)
 await assert.rejects(vm.read(call,s,'quota',one))
 await assert.rejects(vm.read(call,s,'switch',s.accounts[0]))
 assert.deepEqual(steps,[['accounts',{platform:'codex'}],['quota',{platform:'codex',id:'1'}]])
})

test('unknown, exhausted, monetary-only and stale values remain distinct',async()=>{
 assert.deepEqual(vm.windowSummary({remaining:null}),{n:null,text:'未提供',note:'重置时间未知'})
 assert.equal(vm.windowSummary({remaining:0}).text,'剩余 0%')
 assert.equal(vm.windowSummary({remaining:0,amount:0,total:20}).note,'余额 0 / 20 · 重置时间未知')
 assert.equal(vm.windowSummary({remaining:null,amount:6.25}).text,'余额 6.25')
 assert.equal(vm.windowSummary({remaining:101}).n,null)
 assert.equal(vm.windowSummary({remaining:50}).text,'剩余 50%')
 assert.match(vm.windowSummary({remaining:null,resetAt:1800000020000}).note,/重置 .*\d/)
 const {call,steps}=fixture({refresh:{status:'stale',windows:[]}})
 const s=state(),prompt=vm.prepare(s,'refresh',one)
 assert.equal(steps.length,0)
 const ret=await vm.apply(call,s,prompt)
 assert.match(ret.notice,/过期/)
 assert.deepEqual(steps,[['refresh',{platform:'codex',id:'1',confirm:true}]])
})

test('account cards discard expired windows without losing active zeroes or balances on refresh',async()=>{
 const s=state()
 const now=Date.now()
 const packet={status:'available',updatedAt:now,windows:[
  {remaining:100,resetAt:now-1},{remaining:0,amount:0,total:20,resetAt:now+60000},{amount:21}]}
 for(const result of [await vm.read(async()=>packet,s,'quota',one),await vm.apply(async()=>packet,s,vm.prepare(s,'refresh',one))]){
  const quota=result.quotas.get(one.id)
  const read=at=>vm.accountQuota(quota,at)
  const initial=read(now)
  assert.equal(initial.windows.length,2)
  assert.equal(initial.next,now+60000)
  assert.equal(vm.windowSummary(initial.windows[0]).note.startsWith('余额 0 / 20'),true)
  assert.equal(read(now+60000).windows.length,1)
  assert.equal(read(now+60000).next,now+1800000)
  assert.deepEqual(read(now+1800000),{status:'stale',windows:[],next:null})
 }
})

test('stale and failed account replies never show percentages, undated snapshots expire from receipt',async()=>{
 const s=state()
 for(const status of ['stale','failed','unavailable']){
  const {quotas}=await vm.read(async()=>({status,windows:[{remaining:90}]}),s,'quota',one)
  assert.equal(quotas.get(one.id).windows.length,0)
 }
 const {quotas}=await vm.read(async()=>({status:'available',windows:[{remaining:0}]}),s,'quota',one)
 const data=quotas.get(one.id)
 assert.equal(vm.accountQuota(data,Date.now()).windows.length,1)
 assert.equal(vm.accountQuota(data,Date.now()+1800001).status,'stale')
 const old=await vm.apply(async()=>({status:'available',updatedAt:Date.now()-1800001,windows:[{remaining:90}]}),s,vm.prepare(s,'refresh',one))
 assert.match(old.notice,/过期/)
})

test('subscription and reset dates accept bounded ISO values without accepting arbitrary text',()=>{
 // Midday UTC stays on December 31 in both UTC and the supported Windows
 // time zones, so this assertion does not depend on the runner's locale.
 const iso='2026-12-31T12:00:00Z'
 const parsed=vm.dateValue(iso)
 assert.equal(Number.isFinite(parsed),true)
 assert.match(vm.stamp(iso),/12\/31|12月31日/)
 assert.equal(Number.isFinite(vm.dateValue('2026-12-31')),true)
 assert.equal(vm.dateValue('not-a-date'),null)
 assert.equal(vm.dateValue('https://example.invalid/secret'),null)
})

test('open, switch and tag only after confirmation, never a terminal action or unsupported tag',async()=>{
 const {call,steps}=fixture({open:{ok:true},switch:{ok:true},tag:{ok:true}})
 const s=state()
 const open=vm.prepare(s,'open')
 const change=vm.prepare(s,'switch',one)
 assert.match(change.detail,/重启/)
 assert.throws(()=>vm.prepare({...s,platform:'codebuddy_cn_cli'},'switch',one))
 assert.throws(()=>vm.prepare({...s,platform:'cursor'},'tag',one,{tag:'新组',mode:'add'}))
 assert.throws(()=>vm.prepare({...s,info:{desktop:false}},'open'))
 for(const t of ['','-test','a;rm','token','authorization','密钥',' 1','abcd ','测试'.repeat(11)])assert.equal(vm.validTag(t),false,t)
 const tag=vm.prepare(s,'tag',one,{tag:'剪辑 01_甲',mode:'remove'})
 await assert.rejects(vm.apply(call,s,{...tag,values:{...tag.values,confirm:false}}))
 assert.equal(steps.length,0)
 await vm.apply(call,s,open)
 await vm.apply(call,s,change)
 assert.equal((await vm.apply(call,s,tag)).accounts,null)
 assert.deepEqual(steps,[['open',{}],['switch',{id:'1',platform:'codex',confirm:true}],['tag',{id:'1',tag:'剪辑 01_甲',mode:'remove',confirm:true}]])
})

test('Codex API pool and group actions are bound to enumerated rows and distinct destinations',async()=>{
 const member={id:'1',label:'账号 01',paused:true}
 const group={id:'home',label:'分组 01',ids:['1'],count:1}
 const to={id:'other',label:'分组 02',ids:[],count:0}
 const {steps,call}=fixture({
  accounts:{accounts:[one,two]},members:{members:[member]},groups:{groups:[group,to]},groupMove:{ok:true}
 })
 const s={...state(),platform:'cursor',...await vm.read(call,{...state(),platform:'cursor'},'pool')}
 assert.deepEqual(steps,[['accounts',{platform:'codex'}],['members',{}],['groups',{}]])
 const [a,b]=s.pool.accounts
 assert.throws(()=>vm.prepare(s,'add',a))
 assert.throws(()=>vm.prepare(s,'remove',a))
 assert.equal(vm.prepare(s,'remove',member).values.id,member.id)
 assert.equal(vm.prepare(s,'add',b).values.id,b.id)
 assert.equal(vm.prepare(s,'groupAdd',b,{group}).values.group,'home')
 assert.equal(vm.prepare(s,'groupRemove',a,{group}).values.id,'1')
 assert.throws(()=>vm.prepare(s,'groupMove',a,{group,to:group}))
 const move=vm.prepare(s,'groupMove',a,{group,to})
 assert.equal((await vm.apply(call,s,move)).pool,null)
 assert.deepEqual(steps.at(-1),['groupMove',{id:'1',group:'home',to:'other',confirm:true}])
})

test('instance statistics and paged test results cannot create, start or launch jobs',async()=>{
 const instance={id:'i',label:'实例 01'},batch={id:'z',status:'completed',mode:'benchmark'}
 const {steps,call}=fixture({
  instances:{instances:[instance]},providers:{running:true,providers:[]},
  history:{history:[batch],hasMore:false},active:{active:null},testResult:{result:batch}
 })
 const s=state()
 Object.assign(s,await vm.read(call,s,'instances'))
 await vm.read(call,s,'providers',instance)
 await assert.rejects(vm.read(call,s,'providers',{id:'i'}))
 await assert.rejects(vm.read(call,s,'history',10000))
 Object.assign(s,await vm.read(call,s,'history',20))
 assert.equal((await vm.read(call,s,'active')).active,null)
 assert.equal((await vm.read(call,s,'testResult',batch)).result,batch)
 await assert.rejects(vm.read(call,s,'testResult',{id:'z'}))
 assert.deepEqual(steps,[['instances',{}],['providers',{instance:'i'}],['history',{offset:20}],['active',{}],['testResult',{id:'z'}]])
})

test('T3 instance switch and one-target tests require current rows and explicit review',async()=>{
 const a={id:'a',label:'账号 1'},t={id:'m',label:'模型 A'},b={id:'b',label:'服务方',accounts:[a],enabled:true}
 const s={...vm.initial(),platform:'codex',providers:{instance:{id:'i'},data:{bindings:[b]}},accounts:[a],targets:[t]}
 for(const model of ['../x','sk-secret','-m','x//y','abc;xyz'])assert.equal(vm.validModel(model),false)
 assert.throws(()=>vm.prepare(s,'providerSwitch',{...a},{binding:b}))
 assert.throws(()=>vm.prepare(s,'startTest',{...t}))
 assert.throws(()=>vm.prepare(s,'startAccountTest',a,{model:''}))
 const switched=vm.prepare(s,'providerSwitch',a,{binding:b})
 assert.deepEqual(switched.values,{instance:'i',id:'a',provider:'b',confirm:true})
 const result=await vm.apply(async()=>({ok:true,restartRequired:true}),s,switched)
 assert.match(result.notice,/重启/)
 assert.equal(result.providers,null)
 for(const event of [vm.prepare(s,'startTest',t),vm.prepare(s,'startAccountTest',a,{model:'ok/demo-1'})]){
  assert.match(event.detail,/费用/)
  await assert.rejects(vm.apply(async()=>{},s,{...event,values:{...event.values,confirm:false}}))
  const started=await vm.apply(async()=>({result:{id:'new',canCancel:true}}),s,event)
  assert.throws(()=>vm.prepare(s,'cancelTest',started.active))
  assert.equal(vm.prepare({...s,...started},'cancelTest',started.active).values.id,'new')
 }
})
