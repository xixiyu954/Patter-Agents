'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { templates } = require('../src/plan')
const squad = require('../src/squad-model.cjs')
const { executionIssue, createReviewFlow, createReviewReceipts, assessReview, assessSquad } = require('../src/features/review/review-flow.cjs')

function tasksFor({activeRows, goal, mode, racePrompt}) {
  return activeRows.map(({id,title,prompt,modelId,engine,dependsOn})=>({
    id, engine, dispatchMode:mode, ...(modelId?{modelId}:{}),
    title:mode==='race'?title+' · '+(modelId||'CLI 默认'):title,
    prompt:mode==='race'?racePrompt||goal:goal+'\n\n[本 Worker 专属分工：'+title+']\n'+prompt,
    ...(mode==='race'?{raceGroupId:'race_1'}:dependsOn.length?{dependsOn} : {})
  }))
}

function request() {
  const goal = '测试分工'
  const activeRows = templates('dev').map(row => ({...row, uid:row.id}))
  const review = { studio:true, initialRows:activeRows, activeRows, mode:'split', goal, repoRoot:'D:/fixture', workLimit:'2', eachMinutes:'30' }
  const payload = { goal, repoRoot:'D:/fixture', dispatchMode:'split', tasks:tasksFor(review) }
  return { review, payload, confirmed:true }
}

// A restart creates a new flow, keeping only the opaque main-process marker.
function fixture(launch = async () => ({accepted:true, fleetId:'f1'})) {
  const calls = [], packets = []
  let marker = ''
  const bridge = { async studioDesk(packet) {
    packets.push(packet)
    if (packet.action === 'begin') {
      if (marker) return {ok:false, error:'上次审批结果待核对'}
      marker = 'receipt'
    } else if (packet.action === 'finish') {
      if (!marker || packet.id !== marker) return {ok:false,error:'审批状态发生变化'}
      marker = ''
    }
    return {ok:true,data:{pending:!!marker,id:marker}}
  }}
  const restart = () => createReviewFlow({
    receipts:createReviewReceipts(bridge),
    launch(payload) { calls.push(payload); return launch(payload) }
  })
  return {calls, packets, restart, flow:restart(), bridge}
}

test('等额仅可送审，未确认、超额、工时非整分钟和循环依赖均不记录或派发', async () => {
  const {flow, calls, packets} = fixture()
  const input = request()
  assert.equal(assessReview(input.review).issue, '')
  await assert.rejects(flow.submit({...input, confirmed:false}), /确认/)
  await assert.rejects(flow.submit({...input, confirmed:'false'}), /确认/)
  for (const [patch, error] of [[{workLimit:'1'}, /超出计划预算/], [{eachMinutes:'30.5'}, /工时/]]) {
    const review = {...input.review, ...patch}
    assert.match(assessReview(review).issue, error)
    await assert.rejects(flow.submit({...input, review}), error)
  }
  input.review.activeRows[0].dependsOn = ['review']
  await assert.rejects(flow.submit(input), /循环/)
  assert.deepEqual([calls.length,packets.length], [0,0])
})

test('两次确认跨过异步审批时只提交一次，标记不含任务正文或仓库', async () => {
  const gate = Promise.withResolvers()
  const {flow, calls, packets} = fixture(() => gate.promise)
  const input = request()
  const first = flow.submit(input)
  await assert.rejects(flow.submit(input), /审批中/)
  assert.equal(await flow.recovery.peek(), null)
  await assert.rejects(flow.recovery.acknowledge('receipt'), /审批中/)
  gate.resolve({accepted:true, session:{fleetId:'f2'}})
  assert.equal((await first).fleetId,'f2')
  await assert.rejects(flow.submit(input),/重复/)
  assert.deepEqual(calls, [input.payload])
  assert.deepEqual(packets, [{domain:'review',action:'begin'}, {domain:'review',action:'peek'}, {domain:'review',action:'finish',id:'receipt'}])
})

test('任务数量、依赖关系、仓库、执行内容或共享范围与复核内容不一致时不提交', async () => {
  const {flow, calls, packets} = fixture()
  for (const change of [
    payload => payload.tasks.pop(),
    payload => { payload.repoRoot='D:/other' },
    ...['title','prompt','modelId','dispatchMode','raceGroupId'].map(key=>payload=>{payload.tasks[0][key]='other'}),
    payload => { payload.tasks[1].dependsOn = [] },
    payload => { payload.shareResults = true }
  ]) {
    const input = request()
    input.payload = structuredClone(input.payload)
    change(input.payload)
    await assert.rejects(flow.submit(input),/核对/)
  }
  assert.deepEqual([calls.length, packets.length],[0,0])
})

test('等待本机回执期间，后续编辑不会改变已确认的派发内容', async () => {
  const {flow,calls} = fixture()
  const input=request(), expected=structuredClone(input.payload)
  const pending=flow.submit(input)
  input.payload.tasks[0].title='late edit'
  input.payload.repoRoot='D:/replaced'
  await pending
  assert.deepEqual(calls,[expected])
})

test('标记写入失败则零派发，已成功时清理失败不重试', async () => {
  const {flow, bridge, calls} = fixture()
  bridge.studioDesk = async () => ({ok:true,data:{pending:true,id:''}})
  await assert.rejects(flow.submit(request()),/核对/)
  assert.equal(calls.length,0)
  let attempts = 0
  bridge.studioDesk = async ({action}) => {
    if (action==='begin') return {ok:true,data:{pending:true,id:'held'}}
    attempts++
    throw Error('IPC disconnected')
  }
  assert.equal((await flow.submit(request())).fleetId,'f1')
  assert.equal(attempts,1)
  assert.equal(calls.length,1)
})

test('启动时只核对未完成标记，旧编号和重复确认均不能重放', async () => {
  const {restart, bridge, calls} = fixture()
  await bridge.studioDesk({domain:'review',action:'begin'})
  const next = restart()
  assert.equal(await next.recovery.peek(),'receipt')
  await assert.rejects(next.recovery.acknowledge('old'),/变化/)
  await assert.rejects(next.submit(request()),/核对/)
  await next.recovery.acknowledge('receipt')
  assert.equal(await restart().recovery.peek(), null)
  assert.deepEqual(calls,[])
})

test('明确拒绝时结束本次审批，缺少派发回执或通信中断时保留核对提醒', async () => {
  const denied = fixture(async () => { throw Error("Error invoking remote method 'patter:ecosystem:fleetLaunch': Error: APPROVAL_DENIED: fleet.launch 未获批准") })
  await assert.rejects(denied.flow.submit(request()),/APPROVAL_DENIED/)
  assert.equal(await denied.restart().recovery.peek(),null)
  for (const run of [async () => undefined, async () => ({accepted:true}), async () => {throw Error('IPC disconnected')}]) {
    const {flow, calls, restart} = fixture(run)
    await assert.rejects(flow.submit(request()),/核对/)
    const next = restart()
    assert.equal(await next.recovery.peek(),'receipt')
    await assert.rejects(next.submit(request()), /核对/)
    assert.equal(calls.length,1)
  }
})

test('快速启动、赛马和旧版复核保持原有审批入口，不占工作室的未完成标记', async () => {
  for (const patch of [{initialRows:null}, {initialRows:null,mode:'race'}, {studio:false}]) {
    const {flow, calls, packets} = fixture()
    const input = request()
    Object.assign(input.review,patch)
    input.payload.dispatchMode = input.review.mode
    if (patch.mode === 'race') {
      input.review.racePrompt='指定同一项测试'
      for (const row of input.review.activeRows) Object.assign(row,{modelId:'model-a',prompt:''})
    }
    input.payload.tasks=tasksFor(input.review)
    await flow.submit(input)
    assert.equal(calls.length,1)
    assert.equal(packets.length,0)
  }
})

test('看板按整组及已用工时计算，在提交前重新读取预算并保留前置任务约束', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const store = new Map()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key => store.get(key) ?? null, setItem:(key,value) => store.set(key,value)
  }})
  t.after(() => { if (original) Object.defineProperty(globalThis,'localStorage',original); else delete globalThis.localStorage })
  const tasks = ['a','b'].map(id => ({id,title:'任务'+id,updatedAt:'v1',status:'todo'}))
  const group = squad.draft(tasks)
  group.goal = '复核'
  group.items[1].deps = ['a']
  group.items[0].spent = 1
  const over = assessSquad(group,tasks,[])
  assert.match(over.validation,/超过工时预算/)
  assert.equal(over.budget.planned,61)
  group.items[0].spent = 0
  const {ready,validation} = assessSquad(squad.save(group),tasks,[])
  assert.equal(validation,'')
  assert.equal(ready.length,1)
  const input = request()
  Object.assign(input.review,{initialRows:ready,activeRows:ready.map(r => ({...r,uid:r.id})),goal:group.goal})
  input.payload.tasks = tasksFor(input.review)
  input.payload.goal = group.goal
  const {flow, calls, restart} = fixture()
  const bridge = {tasks:{list:async()=>tasks},ecosystem:{fleetList:async()=>({sessions:[]})}}
  const [[key,before]] = store
  const changed = JSON.parse(before)
  changed[0].items[1].minutes++
  store.set(key,JSON.stringify(changed))
  await assert.rejects(flow.submit(input,{bridge}), /超过工时预算/)
  assert.equal(squad.load()[0].items.some(i=>i.pending),false)
  assert.equal(await restart().recovery.peek(),null)
  assert.equal(calls.length,0)
  store.set(key,before)
  const result = await flow.submit(input,{bridge})
  assert.ok(result.squadTicket.pending)
  assert.equal(calls.length,1)
  assert.deepEqual(squad.load()[0].items.filter(i => i.pending).map(i => i.id),['a'])
})

test('复核阻止已失效、同名换模、未就绪的通道与未经检测的 CLI', () => {
  const row={id:'one', title:'整理', engine:'native', channelId:'a', modelId:'m'}
  const option={id:'a',modelId:'m'}
  const check=(patch,options,live,agents={})=>executionIssue([{...row,...patch}],()=>options,live,agents)
  assert.equal(check({},[option],[option]),'')
  assert.match(check({},[],[option]),/重新选择/)
  assert.match(check({},[{id:'a',modelId:'other'}],[option]),/重新选择/)
  assert.match(check({},[option],[{id:'b',modelId:'m'}]),/不可用/)
  const local={engine:'codex_cli'}
  assert.match(check(local,[option],[]),/CLI/)
  assert.match(check(local,[option],[],{codex_cli:{installed:true,enabled:false}}),/CLI/)
  assert.equal(check(local,[option],[],{codex_cli:{installed:true}}),'')
})

test('并行比较时不能换题、改变执行组或添加隐藏前置任务', async () => {
  const {flow,calls,packets}=fixture()
  for (const change of [{prompt:'different'},{raceGroupId:'other'},{dependsOn:['hidden']}]) {
    const input=request()
    Object.assign(input.review,{mode:'race',racePrompt:'相同问题',initialRows:null})
    for (const r of input.review.activeRows) Object.assign(r,{modelId:'race-model'})
    input.payload.dispatchMode='race'
    input.payload.tasks=tasksFor(input.review)
    Object.assign(input.payload.tasks[1],change)
    await assert.rejects(flow.submit(input),/重新核对/)
  }
  assert.deepEqual([calls.length,packets.length],[0,0])
})
