'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')

const sessions = [
  { fleetId:'f2', goal:'实现部署', repoRoot:'D:/Dev/Tools', workers:[
    { workerId:'api', title:'API [v2]', status:'running', engine:'codex_cli', changedFiles:[] },
    { workerId:'test', title:'测试', status:'awaiting_review', changedFiles:['src/index.js'] }
  ] },
  { fleetId:'f1', goal:'完成旧版', repoRoot:'D:/Dev/App', workers:[
    { workerId:'api', title:'API [v1]', status:'awaiting_review', reviewStatus:'merged' },
    { workerId:'docs', title:'文档', status:'failed' }
  ] },
  { fleetId:'f0', goal:'规划中', workers:[] }
]

test('舰队搜索按任务和成员过滤，接受标点、路径和任意大小写', () => {
  const { searchFleet } = require('../src/fleet-state.cjs')
  const rows = (term, filter) => searchFleet(sessions, term, filter).map(({ session, workers }) =>
    [session.fleetId, workers.map(w=>w.workerId)])
  assert.deepEqual(rows('  Api [V2] '), [['f2',['api']]])
  assert.deepEqual(rows('.*'), [])
  assert.deepEqual(rows('INDEX.JS'), [['f2',['test']]])
  assert.deepEqual(rows('tools'), [['f2',['api','test']]])
  assert.deepEqual(rows('部', 'review'), [['f2',['test']]])
  assert.deepEqual(rows(''), [['f2',['api','test']], ['f1',['api','docs']], ['f0',[]]])
})

test('舰队筛选避免把已合并任务放入待审阅，不修改调度器状态', () => {
  const { searchFleet } = require('../src/fleet-state.cjs')
  const rows = filter => searchFleet(sessions,'',filter).flatMap(r=>r.workers.map(w=>[r.session.fleetId,w.workerId]))
  assert.deepEqual(rows('review'), [['f2','test']])
  assert.deepEqual(rows('active'), [['f2','api']])
  assert.deepEqual(rows('done'), [['f1','api'],['f1','docs']])
  assert.equal(sessions[0].workers.length,2)
})

test('重复快照不触发渲染，隐藏页停止同步，恢复后拉取最新数据', async t => {
  const { observeFleet } = require('../src/fleet-state.cjs')
  const page = new EventTarget(), rendered = [], harness = []
  let push, pulls = 0
  const api = {
    onState(fn) { push = fn; return () => { push = null } },
    async fleetList() { pulls++; return {sessions:structuredClone(sessions)} },
    async harnessGet() { return {phase:'CODE_REVIEW'} }
  }
  const monitor = observeFleet(api, page, s=>rendered.push(s), h=>harness.push(h))
  t.after(monitor.close)
  await monitor.refresh()
  assert.equal(pulls, 1)
  assert.deepEqual(rendered[0].map(s=>s.fleetId),['f0','f1','f2'])
  push({fleet:{sessions:structuredClone(sessions)}, harness:{phase:'CODE_REVIEW'}})
  assert.equal(rendered.length,1)
  assert.equal(harness.length,1)
  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  if(push) push({fleet:{sessions:[]},harness:null})
  await monitor.refresh()
  assert.equal(rendered.length,1)
  assert.equal(pulls,1)
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  await monitor.refresh()
  assert.equal(pulls,2)
  const next = structuredClone(sessions)
  next[0].workers[1].diffText = 'updated'
  push({fleet:{sessions:next}})
  assert.equal(rendered.length,2)
  assert.equal(rendered.at(-1).at(-1).workers[1].diffText,'updated')
  monitor.close()
  assert.equal(push,null)
})

test('同步期间收到推送时旧的舰队列表不得覆盖新数据，工程状态仍能更新', async t => {
  const { observeFleet } = require('../src/fleet-state.cjs')
  const page = new EventTarget(), rendered = [], harness = []
  let push, finish
  const api = {
    onState(fn) { push = fn },
    fleetList() { return new Promise(resolve=>{finish = resolve}) },
    async harnessGet() { return {phase:'COMPLETED'} }
  }
  const monitor = observeFleet(api,page,s=>rendered.push(s),h=>harness.push(h))
  t.after(monitor.close)
  const pending = monitor.refresh()
  push({fleet:{sessions:[sessions[0]]}})
  finish({sessions:[]})
  await pending
  assert.deepEqual(rendered, [[sessions[0]]])
  assert.deepEqual(harness, [{phase:'COMPLETED'}])
})

test('分屏仅呈现筛选出的成员，超出屏数时保留焦点', () => {
  const { visiblePanes } = require('../src/fleet-state.cjs')
  const workers = sessions[0].workers
  assert.deepEqual(visiblePanes(workers, workers[1], '1up'), [workers[1]])
  assert.deepEqual(visiblePanes(workers, workers[1], '2up'), workers)
  const result = require('../src/fleet-state.cjs').searchFleet(sessions,'','review')[0]
  assert.deepEqual(visiblePanes(result.workers, workers[1], '2x2'), [workers[1]])
})
