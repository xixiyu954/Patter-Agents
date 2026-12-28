'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const hud=require('../src/agent-hud-model.cjs')
const {createSessionState}=require('../src/features/session/state.cjs')

test('Agent HUD groups real sessions by runtime state and keeps the current one first',()=>{
 const rows=hud.sessions({session:'run',streaming:true,pending:0,repo:'D:/Work/Patter',conversations:[
  {id:'old',title:'已结束',workerKind:'codex',status:'ended',updatedAt:10,workspacePath:'D:/Work/Patter'},
  {id:'run',title:'正在执行',workerKind:'codex',updatedAt:9,workspacePath:'D:/Work/Patter'},
  {id:'other',title:'已完成',workerKind:'claude',status:'completed',updatedAt:20,workspacePath:'D:/Work/Patter'}
 ]})
 assert.equal(rows[0].id,'run')
 assert.equal(rows[0].state,'running')
 assert.equal(rows.at(-1).state,'ended')
 assert.equal(rows[0].project,'Patter')
})

test('Agent HUD never invents quota, token or cost values',()=>{
 const data=hud.snapshot({repo:'D:/Work/Patter',session:'s',conversations:[{id:'s',title:'新会话'}],channel:{source:'Codex',model:'gpt-test'}},{source:'Codex',windows:[{id:'short',label:'5 小时额度',amount:null,text:'未提供',reset:''}],observed:''})
 assert.equal(data.quota[0].known,false)
 assert.equal(data.usage.tokens,null)
 assert.equal(data.usage.costCny,null)
 assert.equal(data.project,'Patter')
})

test('Agent HUD redacts missing project and keeps capability flags explicit',()=>{
 const data=hud.snapshot({channel:{},conversations:[],pending:2},{})
 assert.equal(data.project,'个人空间')
 assert.equal(data.agent,'未选择智能体')
 assert.equal(data.pending,2)
 assert.equal(data.hasApproval,false)
 assert.equal(data.canDraft,false)
})

function workspace(){
 const repo='D:/Patter',sessionState=createSessionState()
 const p={repo,sessionState,session:'a',draft:'当前草稿',plan:{goal:'当前草稿'},stage:'plan',
  setDraft:text=>{p.draft=text},setPlan:plan=>{p.plan=plan},setStage:stage=>{p.stage=stage},
  send:()=>assert.fail('appending must never send'),selectConv:()=>assert.fail('appending must never navigate'),
  conversations:[{id:'a',workspacePath:repo},{id:'b',workspacePath:repo,title:'目标'},
   {id:'c',workspacePath:'D:/Other'},{id:'d',workspacePath:repo,status:'running'},
   {id:'e',workspacePath:repo,status:'ended'}]}
 const dest=sessionState.scope(repo,'b')
 dest.setDraft('旧草稿\n')
 return {p,dest}
}
test('HUD appends to only the requested slot and leaves unrelated drafts, plans and routes alone',()=>{
 const {p,dest}=workspace()
 assert.equal(hud.appendMessage(p,'b','补充说明'),'目标')
 assert.equal(dest.getDraft(),'旧草稿\n\n补充说明')
 assert.equal(p.sessionState.scope('D:/Other','b').getDraft(),'')
 assert.equal(p.draft,'当前草稿')
 assert.equal(p.stage,'plan')
 assert.equal(hud.appendMessage(p,'','当前补充'),'当前会话')
 assert.equal(p.draft,'当前草稿\n\n当前补充')
 assert.equal(p.plan,null)
 assert.equal(p.stage,'compose')
 assert.equal(dest.getDraft(),'旧草稿\n\n补充说明')
})
test('cross-session append rejects a lost or reassigned source, stale targets and pending parallel sends',()=>{
 const {p,dest}=workspace()
 for(const target of ['a','c','d','e','removed'])assert.throws(()=>hud.appendMessage(p,target,'x'))
 for(const change of [{streaming:true},{disabled:true},{creating:true},{ready:false},{workspaceMismatch:true},
  {session:''},{session:'missing'},{handoffHost:{active:()=>false}},{conversations:p.conversations.slice(1)},
  {conversations:p.conversations.map(row=>row.id==='a'?{...row,workspacePath:'D:/Other'}:row)}]){
  assert.throws(()=>hud.appendMessage({...p,...change},'b','x'),JSON.stringify(change))
 }
 assert.throws(()=>hud.appendMessage(p,'b','x',true),/分屏/)
 dest.setTask({})
 assert.throws(()=>hud.appendMessage(p,'b','x'),/运行/)
 dest.setTask(null)
 for(const text of [' ','x'.repeat(65536),'\0','\ud800'])assert.throws(()=>hud.appendMessage(p,'b',text))
 assert.equal(dest.getDraft(),'旧草稿\n')
 assert.equal(p.draft,'当前草稿')
})

test('unknown, invalid, expired and genuinely zero quotas stay distinct, including non-percent balances',()=>{
 const {snapshot,project}=require('../src/cockpit-quota.cjs')
 const now=Date.now()
 const data=snapshot({status:'available',updatedAt:now,windows:[{amount:1350},{remaining:0}]},now)
 const rows=hud.quotaRows({windows:[...project(data,now,()=>null).windows,
  ...[null,'0',false,NaN,-1,101,Infinity].map(amount=>({amount,text:'92% 剩余'})),
  {expires:now-1,amount:77,text:'77% 剩余',reset:'已过期'}]})
 assert.equal(rows[0].text,'余额 1,350')
 assert.equal(rows[0].amount,null)
 assert.equal(rows[1].amount,0)
 assert.equal(rows[1].known,true)
 for(const r of rows.slice(2)){
  assert.equal(r.known,false)
  assert.equal(r.text,'未提供')
  assert.equal(r.amount,null)
 }
 assert.equal(hud.fmt(null),'未提供')
 assert.equal(hud.fmt(0),'0')
 assert.equal(hud.validTab('removed'),'overview')
})
test('HUD usage counts only completed replies bound to this session, model, account and profile',()=>{
 const {p}=workspace()
 const channel={local:true,id:'local:codex',workerKind:'codex',agentId:'ext:codex',model:'m',accountId:'one',profileId:'primary'}
 const reply={sender:'assistant',conversationId:'a',model:'m',authorWorker:'codex',usage:{total_tokens:12},costCny:.004}
 Object.assign(p,{channel,analytics:{calls:22,tokens:800,costCny:10},channelStatusSource:m=>m.sent,
  messages:[{...reply,sent:channel},{...reply,sent:channel,streaming:true},{...reply,sent:channel,conversationId:'b'},
   {...reply,sent:{...channel,accountId:'two'}},{...reply,sent:{...channel,profileId:'other'}},reply]})
 const metrics=props=>{const {calls,tokens,costCny}=hud.usage(props);return [calls,tokens,costCny]}
 assert.deepEqual(metrics(p),[1,12,.004])
 for(const change of [{mustHandoff:true},{workspaceMismatch:true},{session:'b',messages:[p.messages[0]]},{channelStatusSource:undefined},
  {channel:{...channel,model:'different'}},{repo:'D:/Other'}])assert.deepEqual(metrics({...p,...change}),[null,null,null])
})
