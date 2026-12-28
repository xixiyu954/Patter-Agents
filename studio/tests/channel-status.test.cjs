'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {readQuota,quotaMemory}=require('../src/chat932/chatQuota932.js')
const {channelStatus}=require('../src/channel-status-model.cjs')
const now=1800000000000
const channel={id:'route-a',workerKind:'api',siteId:'site-a',keyId:'credential-a',model:'plain-model',groupId:'g',groupName:'优先 2x',multiplier:2,source:'内置灵枢 Agent',siteName:'站点甲',callable:true,local:false}
const codexHeaders={
 'x-codex-primary-window-minutes':'300',
 'x-codex-primary-used-percent':'30.5',
 'x-codex-primary-reset-at':String(now/1000+60),
 'x-codex-secondary-window-minutes':'10080',
 'x-codex-secondary-used-percent':'100',
 'x-codex-secondary-reset-at':String(now/1000+3600)
}
const props=()=>{
 const conv={...channel,id:'session-a',workspacePath:'project-a'}
 return {channel,sites:[{id:'site-b',balanceUsd:150},{id:'site-a',balanceUsd:0,balanceUpdatedAt:new Date(now-60000).toISOString()}],
  conversations:[conv],session:conv.id,repo:conv.workspacePath,channelStatusSource:()=>channel,
  messages:[{id:'msg',conversationId:conv.id,sender:'assistant',authorWorker:'api',model:channel.model,channelQuota:readQuota(new Headers(codexHeaders),now)}]}
}
const amounts=(p,at=now)=>channelStatus(p,at).windows.map(w=>w.amount)

test('only explicit 300/10080 minute windows are admitted, regardless of slot order',()=>{
 const q=readQuota(new Headers(codexHeaders),now)
 assert.deepEqual(q,{at:now,short:{remaining:69.5,until:now+60000},week:{remaining:0,until:now+3600000}})
 const swapped=readQuota(new Headers({'x-codex-secondary-window-minutes':'300','x-codex-secondary-used-percent':'0'}),now)
 assert.deepEqual(swapped,{at:now,short:{remaining:100,until:null}})
 const ratio=readQuota(new Headers({'anthropic-ratelimit-unified-5h-utilization':'0.42','anthropic-ratelimit-unified-7d-utilization':'1'}),now)
 assert.deepEqual([ratio.short.remaining,ratio.week.remaining],[58,0])
 const reset=readQuota(new Headers({'anthropic-ratelimit-unified-7d-reset':String(now/1000+300)}),now)
 assert.deepEqual(reset.week,{remaining:null,until:now+300000})
})
test('no guessed resets, percentages or progress for rejected or ambiguous input',()=>{
 for(const bad of [
  {'retry-after':'30','x-ratelimit-remaining-tokens':'8400','x-codex-primary-used-percent':'0'},
  {'x-codex-primary-window-minutes':'1440','x-codex-primary-used-percent':'85'},
  {'x-codex-primary-window-minutes':'300','x-codex-primary-used-percent':'-3'},
  {'x-codex-primary-window-minutes':'300','x-codex-primary-used-percent':'100.1'},
  {'x-codex-primary-window-minutes':'300','x-codex-primary-used-percent':'75','x-codex-primary-reset-at':'1'},
  {'x-codex-primary-window-minutes':'300','x-codex-primary-used-percent':'75','anthropic-ratelimit-unified-5h-utilization':'0.3'},
  {'anthropic-ratelimit-unified-5h-utilization':'8'},
  {'anthropic-ratelimit-unified-5h-utilization':'0.6','anthropic-ratelimit-unified-5h-reset':String(now/1000+24*3600)}
 ])assert.equal(readQuota(new Headers(bad),now),null)
 assert.equal(readQuota({get(){throw Error('not supported')}},now),null)
 assert.deepEqual(amounts({...props(),messages:[]}),[null,null])
})
test('a new route, group, workspace, session, executor or message immediately hides prior quota',()=>{
 const p=props()
 assert.deepEqual(amounts(p),[69.5,0])
 assert.equal(channelStatus(p,now).target,'站点甲 · 优先 · 2×')
 for(const k of ['id','groupId','groupName','model','workerKind','keyId','siteId','agentId','profileId','accountId'])
  assert.deepEqual(amounts({...p,channel:{...channel,[k]:'other'}}),[null,null],k)
 for(const change of [{session:'other'},{repo:'other'},{mustHandoff:true},{workspaceMismatch:true},{channelStatusSource:null},{conversations:[]},
  {messages:[...p.messages,{...p.messages[0],id:'later',channelQuota:null}]},
  {channel:{...channel,local:true}},{channel:{...channel,keyId:''}}])
  assert.deepEqual(amounts({...p,...change}),[null,null])
 assert.equal(channelStatus({...p,channel:{...channel,local:true}},now).balance,null)
 assert.equal(channelStatus({...p,channel:{...channel,siteId:'other'}},now).balance,null)
 assert.equal(channelStatus(p,now).balance.label,'$0.00')
 assert.equal(channelStatus({...p,sites:[{id:channel.siteId,balanceUsd:null}]},now).balance.label,'未知')
})
test('expire windows individually at reset and withhold older observations without resets',()=>{
 const p=props()
 assert.equal(channelStatus(p,now).next,now+60000)
 assert.deepEqual(amounts(p,now+60000),[null,0])
 assert.deepEqual(amounts(p,now+3600000),[null,null])
 p.messages[0].channelQuota.week.until=null
 assert.deepEqual(amounts(p,now+1800000),[null,null])
 assert.equal(channelStatus(p,now+1800000).balance.stale,true)
 assert.deepEqual(amounts(p,now-1),[null,null])
})
test('quota metadata stays in memory and is unavailable for other conversations or changed credentials',()=>{
 const p=props(),conv=p.conversations[0],db={getConversation:()=>conv},cache=quotaMemory()
 const {channelQuota,...msg}=p.messages[0]
 cache.remember(conv,msg,channel,channelQuota)
 assert.equal(cache.attach(db,conv.id,[msg])[0].channelQuota,channelQuota)
 assert.equal(msg.channelQuota,undefined)
 for(const field of ['workspacePath','keyId','siteId','workerKind','model']){
  const changed={getConversation:()=>({...conv,[field]:'other'})}
  assert.equal(cache.attach(changed,conv.id,[msg])[0].channelQuota,undefined,field)
 }
 assert.equal(cache.attach(db,'other',[msg])[0].channelQuota,undefined)
 assert.equal(cache.attach(db,conv.id,[msg,{...msg,id:'later'}])[0].channelQuota,undefined)
 assert.equal(quotaMemory().attach(db,conv.id,[msg])[0].channelQuota,undefined)
})
test('no automatic balance request, sensitive labels and identifiers never enter the view',()=>{
 const useStatus=require('../src/use-channel-status.cjs')({useReducer:()=>[],useEffect:()=>{}})
 const calls=[]
 const p={...props(),syncSite:id=>calls.push(id)}
 const vm=useStatus({...p,channel:{...channel,model:'sk-sensitive',siteName:'https://example.invalid/?token=test',groupName:'Bearer example'}})
 assert.doesNotMatch(JSON.stringify(vm),/credential-a|site-a|sk-sensitive|example|Bearer|token=/i)
 assert.deepEqual(calls,[])
 useStatus({...p,disabled:true}).sync()
 useStatus({...p,channel:{...channel,local:true}}).sync()
 assert.deepEqual(calls,[])
 vm.sync()
 assert.deepEqual(calls,['site-a'])
})
test('the shared inspector renders accessible percentages only for known windows',t=>{
 const fs=require('node:fs'),{transformSync}=require('esbuild'),{createRequire}=require('node:module')
 const filename=require.resolve('../src/ChannelStatus.jsx'),compiled={exports:{}}
 const read=name=>fs.readFileSync(name,'utf8')
 const jsx=transformSync(read(filename),{loader:'jsx',target:'chrome130'}).code
 new Function('require','module',jsx)(createRequire(filename),compiled)
 const controls=[]
 const React={useReducer:()=>[],useEffect:()=>{},createElement:(type,props,...children)=>{
  if(type==='progress')controls.push(props)
  return children.flat(Infinity).filter(Boolean).join(' ')
 }}
 t.mock.method(Date,'now',()=>now)
 const View=compiled.exports(React,()=>null,()=>null)
 const p=props()
 assert.match(View({p:{...p,messages:[]}}),/重置时间未提供/)
 assert.equal(controls.length,0)
 assert.match(View({p}),/69\.5% 剩余/)
 assert.deepEqual(controls.map(x=>[x['aria-label'],x.value]),[['5 小时额度剩余',69.5],['周额度剩余',0]])
 const css=read(require.resolve('../src/channel-status.css'))
 assert.deepEqual(transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
})

test('A pending local scan cannot present the previous relay model as the local agent',()=>{
 const {identity}=require('../src/brand-map.cjs')
 const local={...channel,local:true,source:'本机 antigravity',model:'gpt-4',workerKind:'antigravity',siteId:null,keyId:null}
 for(const agentId of [undefined,'antigravity','ext:antigravity','local:antigravity']){
  const status=channelStatus({channel:{...local,agentId}},now)
  assert.equal(identity(status.brand)[0],'antigravity')
  assert.equal(status.balance,null)
 }
 assert.equal(identity(channelStatus({channel:{...channel,model:'gpt-4'}},now).brand)[0],'openai')
})
