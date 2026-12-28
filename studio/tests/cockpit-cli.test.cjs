'use strict'
// All process calls (including the version check) are simulated.
const test=require('node:test')
const assert=require('node:assert/strict')
const {createCockpit}=require('../src/cockpit-cli.cjs')
function fixture(reply,params={}){
 const calls=[],opens=[]
 const run=createCockpit({
  exists:async()=>true,
  execute:async(file,args,options)=>{
   calls.push({file,args,options})
   if(args[0]==='--version')return 'cockpit-cli 1.6.9\n'
   assert.equal(args.at(-1),'--json')
   const x=await reply(args.slice(0,-1))
   return typeof x==='string'?x:JSON.stringify(x)
  },
  launch:async(...args)=>{opens.push(args)},
  ...params
 })
 return {run,calls,opens}
}
const rawId='codex-unique-138291'
const account={id:rawId,email:'alice@example.org',name:'secret-person',tags:['已确认','private-value','sensitive@example.com'],plan:'PLUS',token:'redacted-secret'}
const accountList=async(run,platform='codex')=>(await run({action:'accounts',platform})).accounts[0]
function clean(obj){
 assert.doesNotMatch(JSON.stringify(obj),/unique-138291|alice|@|example|secret|private|personal|redacted|sensitive|raw-data|payload/i)
}

test('status is isolated, doctor and platforms project strictly known properties',async()=>{
 const {run,calls,opens}=fixture(([action])=>action==='doctor'
  ?{connected:true,protocolVersion:1,targets:[{id:'codex',launch:'optional'},{id:'personal'}],token:'secret'}
  :['codex','cursor','personal','codex','--launch'])
 const state=await run({action:'status',domain:'cockpit'})
 assert.deepEqual(state,{installed:true,version:'1.6.9',path:String.raw`C:\Program Files\Cockpit Tools\cockpit-cli-bundled.exe`,desktop:true})
 assert.deepEqual(calls.map(x=>x.args),[['--version']])
 assert.deepEqual(await run({action:'doctor'}),{connected:true,version:'1',capabilities:['codex']})
 assert.deepEqual(await run({action:'platforms'}),{platforms:['codex','cursor']})
 for(const {file,options} of calls){
  assert.equal(file,state.path)
  assert.equal(options.shell,false);assert.ok(options.windowsHide)
  assert.ok(options.timeout>0&&options.timeout<=45000&&options.maxBuffer<=2097152)
  assert.equal(options.env.PATH,undefined)
 }
 assert.equal(opens.length,0)
 await run({action:'open'})
 assert.equal(opens.length,1);assert.ok(opens[0][0].endsWith('\\cockpit-tools.exe'));assert.deepEqual(opens[0][1],[])
 const missing=fixture(null,{exists:async()=>false})
 assert.deepEqual(await missing.run({action:'status'}),{installed:false,version:'',desktop:false,path:''})
 await assert.rejects(missing.run({action:'open'}));assert.equal(missing.opens.length,0)
})

test('handles are local, kind- and platform-bound, stable on reload and stale on removal',async()=>{
 let list=[account]
 const {run,calls}=fixture(()=>list)
 const row=await accountList(run)
 assert.equal(row.id,(await accountList(run)).id)
 assert.notEqual(row.id,(await accountList(run,'cursor')).id)
 assert.notEqual(row.id,rawId);assert.equal(row.plan,'Plus');clean(row)
 const packet={action:'switch',platform:'codex',id:row.id,confirm:true}
 await assert.rejects(fixture(()=>list).run(packet))
 await assert.rejects(run({...packet,platform:'cursor'}))
 await assert.rejects(run({...packet,id:rawId}))
 list=[];assert.equal(await accountList(run),undefined)
 await assert.rejects(run(packet));assert.equal(calls.length,4)
})

test('safe cached quota vs explicitly confirmed refresh, no guesses for missing windows',async()=>{
 const data={hourly:{remainingPercent:0,windowMinutes:300,resetAt:1800000123},weekly:{remainingPercent:78.5,windowMinutes:10080},untrusted:'secret'}
 const {run,calls}=fixture(([,verb,platform,accountId])=>verb==='list'?[account]:
  {platform,accountId,quota:{status:'available',updatedAt:1800000100000,data}})
 const {id}=await accountList(run)
 const q={action:'quota',platform:'codex',id}
 const result=await run(q)
 assert.equal(result.updatedAt,1800000100000)
 assert.deepEqual(result.windows.map(w=>[w.remaining,w.resetAt]),[[0,1800000123000],[78.5,null]])
 clean(result)
 await assert.rejects(run({...q,action:'refresh'}))
 await run({...q,action:'refresh',confirm:true})
 assert.deepEqual(calls[1].args,['account','quota','codex',rawId,'--json'])
 assert.deepEqual(calls[2].args,['account','quota','codex',rawId,'--refresh','--json'])
 data.hourly=null;data.weekly={remainingPercent:101}
 assert.deepEqual((await run(q)).windows,[])
})

test('quota projection respects the platform and direction, including a stale snapshot',async()=>{
 const examples=[
  ['claude_manager',{fiveHour:{usedPercent:11},sevenDay:{usedPercent:56.1}},[89,43.9]],
  ['cursor',{plan:{usedPercent:71},hourly:{remainingPercent:80}},[29]],
  ['antigravity',{models:[{name:'secret',percentage:85,reset_time:'2030-05-20T06:30:00Z'}]},[85]],
  ['github-copilot',{windows:{chat:{remainingPercent:25},completions:{unlimited:true}}},[25]],
  ['kiro',{credits:{total:200,used:70}},[65]],
  ['codebuddy_cn',{remainingCredits:401,packages:[{total:40,remaining:10}]},[null,25]],
  ['workbuddy',{remainingCredits:0},[null]],
  ['windsurf',{plan:{weeklyRemainingPercent:12}},[12]],
  ['minimaxcode',{remaining:7.5},[null]],
  ['t3code',{used:5,total:20},[75]],
  ['grok',{weeklyUsed:4,weeklyTotal:10},[60]]
 ]
 for(const [platform,data,percentages] of examples){
  const {run}=fixture(([,verb,,accountId])=>verb==='list'?[account]:{platform,accountId,quota:{status:'stale',data}})
  const {id}=await accountList(run,platform)
  const reply=await run({action:'quota',platform,id})
  assert.equal(reply.status,'stale');clean(reply)
  assert.deepEqual(reply.windows.map(w=>w.remaining),percentages,platform)
 }
})

test('Codex membership matches source handles, removes only the resolved service member',async()=>{
 const service={accountId:'service-id',sourceAccountId:rawId,paused:true}
 const {run,calls}=fixture(([,verb])=>({
  list:[account],members:[service],
  add:{members:[service],addedAccountIds:['service-id'],skippedAccounts:[]},
  remove:{members:[],removedAccountIds:['service-id']}
 })[verb])
 const {id}=await accountList(run)
 await run({action:'add',id,confirm:true})
 const {members}=await run({action:'members'})
 assert.equal(members[0].id,id);assert.equal(members[0].paused,true);clean(members)
 await run({action:'remove',id,confirm:true})
 assert.deepEqual(calls[1].args,['api-service','add',rawId,'--json'])
 assert.deepEqual(calls.at(-1).args,['api-service','remove','service-id','--json'])
 await assert.rejects(run({action:'remove',id,confirm:true}))
})

test('group, tag and switch actions always require explicit boolean confirmation',async()=>{
 const rows=[{id:'g-from',name:'secret group',accountIds:[rawId]},{id:'g-to',name:'other',accountIds:[]}]
 const {run,calls}=fixture(([,verb,op])=>{
  if(verb==='list')return [account]
  if(verb==='tags')return {accounts:[{id:rawId,tags:['测试']}]}
  if(verb==='switch')return {platform:'codex',accountId:rawId,effect:'client_credentials_applied',warnings:[]}
  if(op==='move'){rows[0].accountIds=[];rows[1].accountIds=[rawId]}
  return {groups:rows}
 })
 const {id}=await accountList(run)
 const {groups}=await run({action:'groups'})
 assert.equal(groups[0].ids[0],id);clean(groups)
 const group=groups[0].id,to=groups[1].id
 for(const packet of [{action:'tag',mode:'add',tag:'测试'},{action:'groupAdd',group:to},{action:'groupRemove',group},{action:'groupMove',group,to},{action:'add'},{action:'remove'},{action:'switch',platform:'codex'}]){
  for(const confirm of [undefined,0,1,'true',false])await assert.rejects(run({...packet,id,confirm}))
 }
 assert.equal(calls.length,2)
 await run({action:'tag',mode:'add',tag:'测试',id,confirm:true})
 await run({action:'groupMove',id,group,to,confirm:true})
 await run({action:'switch',id,platform:'codex',confirm:true})
 assert.deepEqual(calls[2].args,['account','tags',rawId,'--add','测试','--json'])
 assert.deepEqual(calls[3].args,['account','group','move','--from','g-from','--to','g-to',rawId,'--json'])
 assert.deepEqual(calls[4].args,['account','switch','codex',rawId,'--json'])
})

test('T3 and Pelican summaries never return prompts, paths, identities, payloads or free text',async()=>{
 const batch={id:'raw-data',status:'completed',createdAt:1800000000000,mode:'benchmark',prompt:'secret',items:[
  {status:'completed',accountEmail:'private@example.com',replyPreview:'secret',quota:{remainingPercent:52}},
  {status:'failed',error:'private'}
 ]}
 const {run,calls}=fixture(([,verb])=>({
  instances:[{id:'instance-id',name:'personal',running:true,isDefault:true}],
  providers:{running:true,providers:[{driver:'codex',accounts:[account],instances:[{enabled:true,boundAccountId:rawId}]}]},
  active:batch,history:{items:[batch],hasMore:true},get:batch
 })[verb])
 const {instances}=await run({action:'instances'})
 const providers=await run({action:'providers',instance:instances[0].id})
 assert.deepEqual(calls[1].args,['t3code','providers','--instance','instance-id','--json'])
 assert.deepEqual(providers.providers,[{driver:'codex',accounts:1,instances:1,enabled:1,bound:1}])
 const {history,hasMore}=await run({action:'history',offset:20})
 assert.ok(hasMore)
 const {active}=await run({action:'active'})
 const {result}=await run({action:'testResult',id:history[0].id})
 assert.equal(result.id,active.id)
 assert.equal(result.count,2);assert.equal(result.completed,1);assert.equal(result.failed,1)
 assert.equal(result.items[0].remaining,52)
 clean({instances,providers,active,history,result})
 await assert.rejects(run({action:'testResult',id:instances[0].id}))
})

test('no arbitrary arguments, untrusted paths, automatic launch or unconfirmed operations',async()=>{
 const {run,calls}=fixture(()=>[account])
 const {id}=await accountList(run,'codebuddy_cn_cli')
 const other=await accountList(run)
 for(const packet of [
  {action:'switch',platform:'codebuddy_cn_cli',id,confirm:true},
  {action:'open',path:'other.exe'},{action:'accounts',platform:'--help'},
  {action:'pelican start'},{action:'start'},{action:'toString'},{action:'status',domain:'other'},
  {action:'history',offset:-1},{action:'history',offset:'2'},
  {action:'quota',platform:'codex',id:other.id,refresh:true},
  {action:'switch',platform:'codex',id:other.id,launch:true,confirm:true},
  ...['--launch','x'.repeat(21),'x\ny','name@email','..\0','one & two','', 'sk-abcdefghijklm'].map(tag=>({action:'tag',tag,id:other.id,mode:'add',confirm:true}))
 ])await assert.rejects(run(packet))
 assert.equal(calls.length,2)
 const malformed=fixture(()=>[{id:'--launch'}])
 await assert.rejects(accountList(malformed.run))
})

test('single flight, bounded output, safe errors and no failed write fallback',async()=>{
 let unblock
 const pending=new Promise(r=>{unblock=r})
 const {run,calls}=fixture(async()=>pending)
 const inFlight=run({action:'accounts',platform:'codex'})
 await assert.rejects(run({action:'status'}))
 unblock([account]);await inFlight
 assert.equal(calls.length,1)
 for(const reply of [()=>{throw Error('private@example.org')},()=>'{secret',()=>['private'],()=>(' '.repeat(2097152)+'[]')]){
  await assert.rejects(accountList(fixture(reply).run),e=>{clean(e.message);return true})
 }
 const skipped=fixture(([,v])=>v==='list'?[account]:{members:[],skippedAccounts:[{reason:'secret'}],addedAccountIds:[]})
 const {id}=await accountList(skipped.run)
 await assert.rejects(skipped.run({action:'add',id,confirm:true}),e=>{clean(e.message);return true})
 assert.equal(skipped.calls.length,2)
})

test('Codex group and tag writes confirm the requested state, never trust a successful exit alone',async()=>{
 const {run,calls}=fixture(([,verb,op])=>{
  if(verb==='list')return [account]
  if(verb==='tags')return {accounts:[{id:rawId,tags:[]}]}
  return {groups:[{id:'group-demo',name:'demo',accountIds:op==='add'?[rawId]:[]}]}
 })
 const {id}=await accountList(run),{groups}=await run({action:'groups'})
 const p={id,confirm:true,group:groups[0].id}
 await run({...p,action:'groupAdd'})
 await run({...p,action:'groupRemove'})
 const tag={action:'tag',tag:'测试',id,confirm:true}
 await run({...tag,mode:'remove'})
 await assert.rejects(run({...tag,mode:'add'}),/标签变更/)
 assert.deepEqual(calls.slice(2,5).map(c=>c.args),[
  ['account','group','add','group-demo',rawId,'--json'],
  ['account','group','remove','group-demo',rawId,'--json'],
  ['account','tags',rawId,'--remove','测试','--json']
 ])
})

test('reply mismatch, unknown fields and stale handles cannot reveal another identity',async()=>{
 let list=[{...account,plan:'private@example.org',tags:['private-value'],email:null,name:'private-name'}]
 const {run}=fixture(([,verb])=>{
  if(verb==='list')return list
  if(verb==='quota')return {platform:'codex',accountId:'another',quota:{status:'available',data:{hourly:{remainingPercent:40}}}}
  if(verb==='switch')return {platform:'codex',accountId:rawId,effect:'client_credentials_applied',warnings:['secret']}
 })
 const row=await accountList(run)
 assert.equal(row.plan,'');clean(row)
 await assert.rejects(run({action:'quota',platform:'codex',id:row.id}))
 await assert.rejects(run({action:'switch',platform:'codex',id:row.id,confirm:true}),e=>{clean(e.message);return true})
 list=[];await accountList(run)
 list=[account];assert.notEqual(row.id,(await accountList(run)).id)
})
