'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createHandoff}=require('../src/handoff-store.cjs')
const {balance,compose,routePick}=require('../src/handoff-model.cjs')
const route={siteId:'s',keyId:'k',model:'demo',workerKind:'api'}
function setup(){
 const sql=new DatabaseSync(':memory:')
 const conv=[{id:'a',workspacePath:'D:\\demo',title:'测试'}],messages=[{id:'m1',sender:'user',content:'private-marker',conversationId:'a'}]
 const site={name:'本机模拟',id:'s',openaiBase:'http://127.0.0.1:8010/v1'}
 let key='test',sent=[]
 const db={getRawDb:()=>sql,listApiKeys:()=>[{id:'k',enabled:true,siteId:'s'}],getSite:()=>site,getApiKeyPlain:()=>({plainKey:key}),getConversation:id=>conv.find(c=>c.id===id),listMessages:id=>messages.filter(m=>m.conversationId===id),createConversation:v=>{const c={...v,id:'c'+conv.length};conv.push(c);return c},updateConversation(id,patch){Object.assign(this.getConversation(id),patch)}}
 const chat={sendMessage:async args=>{sent.push(args);return {assistantMessage:{content:'done'}}}}
 const make=()=>createHandoff(db,chat)
 const run=make()
 async function preview(extra={}){
 const snap=await run({action:'snapshot',sourceId:'a'})
 return run({action:'preview',sourceId:'a',sourceRevision:snap.revision,repo:conv[0].workspacePath,route,body:'可见文本',rules:[],...extra})
 }
 return {run,make,preview,sql,conv,sent,site,messages,db,rotate(){key='changed'}}
}
test('no dispatch on preview, one isolated send after confirmation, durable two-way links',async()=>{
 const {run,make,preview,conv,sent}=setup(),p=await preview()
 assert.equal(conv.length,1);assert.equal(sent.length,0)
 const start={action:'reserve',token:p.token}
 const {child}=await run(start);assert.equal(sent.length,0)
 await assert.rejects(run(start))
 const execute={action:'execute',token:p.token}
 await Promise.allSettled([run(execute),run(execute)])
 assert.equal(sent.length,1);assert.equal(sent[0].content,'可见文本')
 assert.equal(sent[0].conversationId,child.id);assert.equal(sent[0].permissionMode,'ask')
 assert(!JSON.stringify(sent).includes('private-marker'))
 const restored=make();assert.equal((await restored({action:'links',sourceId:'a'}))[0].other,child.id)
 assert.equal((await restored({action:'links',sourceId:child.id}))[0].other,'a')
 await assert.rejects(restored(execute))
})
test('stale source, changed credential or destination never execute',async()=>{
 for(const change of [s=>s.rotate(),s=>s.site.openaiBase+='x',s=>s.messages[0].content+='x',s=>s.conv[0].workspacePath='D:\\other']){
  const s=setup(),p=await s.preview();change(s)
  await assert.rejects(s.run({action:'reserve',token:p.token}));assert.equal(s.conv.length,1)
 }
 const s=setup(),p=await s.preview()
 await s.run({action:'reserve',token:p.token});s.rotate()
 await assert.rejects(s.run({action:'execute',token:p.token}));assert.equal(s.sent.length,0)
})
test('pane creation and dispatch reject a Codex gateway and never fall back to a paid route',async t=>{
 const {sql,run,conv,db,sent}=setup()
 t.after(()=>sql.close())
 const config={gatewayConnected:true}
 db.v5={listExternalAgentConfigs:()=>new Map([['ext:codex',config]])}
 const scope={parentId:'a',repo:conv[0].workspacePath}
 const local={workerKind:'codex',model:'demo',siteId:null,keyId:null}
 const create=()=>run({...scope,action:'paneCreate',title:'独立会话',route:local})
 await assert.rejects(create(),/网关/)
 assert.equal(conv.length,1)
 config.gatewayConnected=false
 const row=await create()
 assert.equal(row.workerKind,'codex')
 assert.equal(row.siteId,null)
 const pane={...scope,sourceId:row.id}
 const {stamp}=await run({...pane,action:'paneRead'})
 assert.ok(stamp)
 config.gatewayConnected=true
 assert.equal((await run({...pane,action:'paneRead'})).readonly,true)
 await assert.rejects(run({...pane,action:'paneSend',stamp,text:'test'}),/通道已变化/)
 assert.equal(sent.length,0)
})
test('explicit route, no implicit local, context, secrets or wide scope',async()=>{
 const s=setup()
 for(const o of [{body:''},{body:'x'.repeat(24001)},{body:'Authorization: Bearer abcdefghijklmnopqrstuvwxyz'},{repo:'D:\\outside'},{route:{...route,keyId:null}},{route:{...route,workerKind:'antigravity'}}]) await assert.rejects(s.preview(o))
 assert.equal(routePick([{...route,callable:false}],[]).length,0)
})
test('quota labels and selected excerpts',()=>{
 assert.match(balance({balanceUsd:0}),/0\.00/);assert.match(balance({}),/未知/)
 assert.match(balance({balanceUsd:8,balanceUpdatedAt:'2000-01-01'}),/过期/)
 const text=compose('交付目标',[{sender:'user',content:'指定原话'}],[{text:'保持只读',source:'do-not-include'}])
 assert.match(text,/指定原话/);assert.match(text,/保持只读/);assert.doesNotMatch(text,/do-not-include/)
})
test('repeated handoffs without an active draft preserve a previous sealed draft until explicit deletion',async()=>{
 const s=setup(),req=(action)=>s.run({action,sourceId:'a'})
 const reserve=async saveDraft=>s.run({action:'reserve',token:(await s.preview()).token,saveDraft})
 await assert.rejects(reserve('draft'),/安全存储/)
 s.db.vault={isEncryptionAvailable:()=>true,encrypt:()=> 'plain-b64:x'}
 await assert.rejects(reserve('draft'),/另存/)
 s.db.vault={isEncryptionAvailable:()=>true,encrypt:()=> 'sealed',decrypt:b=>b==='sealed'?'draft':''}
 await reserve('draft');await reserve('')
 assert.equal((await req('getDraft')),'draft')
 assert.equal(s.sql.prepare('SELECT encrypted FROM studio_handoff_drafts').get().encrypted,'sealed')
 assert.equal(await req('clearDraft'),true);assert.equal(await req('hasDraft'),false)
})
test('JSONL import keeps a bounded selectable transcript and omits commands, file paths and internal records',()=>{
 const {importTurns}=require('../src/handoff-model.cjs')
 const log=a=>a.map(r=>JSON.stringify(r)).join('\n')
 const codex=log([{type:'response_item',payload:{type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd:'secret'})}},
  ...Array.from({length:18},(_,i)=>({type:'response_item',payload:{type:'message',role:'assistant',content:[{text:'item-'+i}]}}))])
 const cut=importTurns(codex)
 assert.equal(cut.count,18);assert.equal(cut.rows.length,16);assert.equal(cut.rows[0].content,'item-2')
 assert(!JSON.stringify(cut).includes('secret'))
 const other=importTurns(log([{type:'assistant',message:{content:[{type:'tool_use',name:'Edit',input:{file_path:'secret'}}]}},
 {type:'user',message:{content:'<system-reminder>secret</system-reminder>真实内容'}}]))
 assert.equal(other.files,1);assert.equal(other.rows[0].content,'真实内容');assert(!JSON.stringify(other).includes('secret'))
 assert.throws(()=>importTurns('{}'));assert.throws(()=>importTurns('a'.repeat(8*1024*1024+1)))
})
test('parallel display separates a ledger-confirmed stop without rewriting a user quote or a successful model reply',async()=>{
 const {messages,db,conv}=setup()
 const note='已停止接收。请核实已执行的操作。',original='保留内容\n\n> '+note
 conv.push({...conv[0],id:'b',...route})
 for(const [id,sender] of [['u','user'],['v','assistant'],['w','assistant']])messages.push({id,conversationId:'b',sender,content:original})
 const run=createHandoff(db,{routeLedger:{hydrate:(id,rows)=>{
   assert.equal(id,'b')
   return rows.map(row=>row.id==='w'?{...row,routeError:{code:'CANCELLED',partial:true}}:row)
 }}})
 const pane=await run({action:'paneRead',parentId:'a',sourceId:'b',repo:conv[0].workspacePath})
 assert.deepEqual(pane.messages.map(m=>m.content),[original,original,'保留内容'])
 assert.equal(pane.messages[2].note,note)
 assert.equal(messages.at(-1).content,original)
})

// The UI shows 60 rows, but even the oldest row must invalidate a stale send.
function parallelContext(t){
 const ctx=setup()
 t.after(()=>ctx.sql.close())
 ctx.conv.push({id:'b',workspacePath:ctx.conv[0].workspacePath,...route,mode:'direct'})
 ctx.messages.length=0
 for(const id of ['a','b']){
  for(let i=1;i<=1000;i++)ctx.messages.push({conversationId:id,id:id+i,sender:'user',content:'row '+i,createdAt:i})
 }
 const reads=[],list=ctx.db.listMessages
 ctx.db.listMessages=id=>{reads.push(id);return list(id)}
 const scope={parentId:'a',sourceId:'b',repo:ctx.conv[0].workspacePath}
 return {...ctx,reads,
  read:()=>ctx.run({...scope,action:'paneRead'}),
  send:(stamp,extra={})=>ctx.run({...scope,action:'paneSend',text:'单独发送',stamp,...extra})}
}

test('opening a pane materializes the side history once and never queries the parent history',async t=>{
 const ctx=parallelContext(t)
 const pane=await ctx.read()
 assert.equal(pane.count,1000)
 assert.deepEqual(pane.messages.map(m=>m.id),Array.from({length:60},(_,i)=>'b'+(941+i)))
 assert.ok(pane.stamp)
 assert.deepEqual(ctx.reads,['b'])
 assert.equal(ctx.sent.length,0)
})

test('a pane send reads the current history, ignores packet snapshots and does not reuse the preview',async t=>{
 const ctx=parallelContext(t)
 const pane=await ctx.read()
 ctx.reads.length=0
 ctx.messages.find(m=>m.id==='b1').content='更正了第一条'
 await assert.rejects(ctx.send(pane.stamp,{snapshot:pane,sourceRevision:pane.stamp}),/已变化/)
 assert.ok(ctx.reads.includes('b'))
 assert.equal(ctx.sent.length,0)
 const fresh=await ctx.read()
 assert.notEqual(fresh.stamp,pane.stamp)
 assert.deepEqual(fresh.messages,pane.messages)
 await ctx.send(fresh.stamp)
 assert.equal(ctx.sent.length,1)
 assert.equal(ctx.sent[0].conversationId,'b')
 assert.equal(ctx.sent[0].content,'单独发送')
})

for(const [name,change,reason] of [
 ['parent changed workspace',ctx=>{ctx.conv[0].workspacePath='D:\\another'},/同一工作区/],
 ['side changed workspace',ctx=>{ctx.conv[1].workspacePath='D:\\another'},/同一工作区/],
 ['credential rotated',ctx=>ctx.rotate(),/已变化/],
 ['parent deleted',ctx=>ctx.conv.shift(),/不存在/],
 ['side deleted',ctx=>ctx.conv.pop(),/不存在/]
]){
 test('pane send never dispatches after '+name,async t=>{
  const ctx=parallelContext(t)
  const pane=await ctx.read()
  assert.ok(pane.stamp)
  change(ctx)
  await assert.rejects(ctx.send(pane.stamp),reason)
  assert.equal(ctx.sent.length,0)
 })
}

test('invalid and cross-project parents are rejected before materializing any history',async t=>{
 const ctx=parallelContext(t)
 for(const parentId of ['',null,'x'.repeat(201),'b','missing']){
  await assert.rejects(ctx.run({action:'paneRead',parentId,sourceId:'b',repo:ctx.conv[1].workspacePath}),/请选择原会话|同一工作区|不存在/)
 }
 ctx.conv[0].workspacePath='D:\\another'
 await assert.rejects(ctx.read(),/同一工作区/)
 assert.deepEqual(ctx.reads,[])
})

for(const stage of ['reserve','execute']){
 test('handoff '+stage+' rechecks the source after the previous action',async t=>{
  const ctx=setup()
  t.after(()=>ctx.sql.close())
  const {token}=await ctx.preview()
  if(stage==='execute')await ctx.run({action:'reserve',token})
  ctx.messages[0].content='原始会话已变化'
  await assert.rejects(ctx.run({action:stage,token}),/已变化/)
  assert.equal(ctx.sent.length,0)
 })
}

for(const [stage,change] of [['reserve','edit'],['execute','revoke']]){
 test('handoff '+stage+' refuses a stale project rule after '+change,async t=>{
  const ctx=setup()
  t.after(()=>ctx.sql.close())
  for(const sql of require('../extensions/out/main/db/p621Schema/60-memory-store.js').sql)ctx.sql.exec(sql)
  const desk=require('../src/desk.cjs').createDesk(ctx.db)
  const decisions=packet=>desk({domain:'decisions',repo:ctx.conv[0].workspacePath,layer:'project',...packet})
  const rule=await decisions({action:'save',text:'只核对素材。',source:'项目规则'})
  const {token}=await ctx.preview({body:'请继续\n'+rule.text,rules:[rule]})
  if(stage==='execute')await ctx.run({action:'reserve',token})
  await decisions({action:change,id:rule.id,revision:rule.revision,text:'仅处理授权的素材。',source:'修订'})
  await assert.rejects(ctx.run({action:stage,token}),/规则已变更|已变化/)
  assert.equal(ctx.sent.length,0)
 })
}
