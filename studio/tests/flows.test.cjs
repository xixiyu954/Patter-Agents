'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const {templates} = require('../src/plan')
const {validateWorkflowDsl} = require('../extensions/out/main/p621/workflowContracts660')
const {executeWorkflow, WORKFLOW_TEMPLATES} = require('../extensions/out/main/p621/workflowRuntime660')
const {validateAndScheduleDag, reviseDraft} = require('../extensions/out/main/p621/dagEngine630')
const A = 'a'.repeat(32)
const B = 'b'.repeat(32)

test('DAG uses one canonical ID for uniqueness, edges, waves and critical path', () => {
  assert.throws(() => validateAndScheduleDag([{id:'A'}, {id:' A '}]), /重复/)
  assert.throws(() => validateAndScheduleDag([{id:' \t '}]), /id/)
  assert.throws(() => validateAndScheduleDag([{id:' A ', dependsOn:['A']}]), /自依赖/)
  const input = [{id:' A '}, {id:' B', dependsOn:['A ', ' A']}]
  const dag = validateAndScheduleDag(input)
  assert.deepEqual(dag.waves, [['A'],['B']])
  assert.deepEqual(dag.criticalPath, ['A','B'])
  assert.deepEqual(dag.nodes[1].dependsOn, ['A'])
  assert.equal(input[0].id, ' A ')
})

test('draft revisions use canonical IDs to prune dependencies and reassign nodes', () => {
  const draft = {nodes:[{id:' A '}, {id:' B ', dependsOn:['A']}]}
  const updated = reviseDraft(draft, {
    removeNodeIds:['A '], reassign:{' B':'codex_cli'},
    addNodes:[{id:' C ', dependsOn:[' A', 'B ']}]
  })
  assert.deepEqual(updated.schedule.waves, [['B'],['C']])
  assert.equal(updated.nodes[0].agent, 'codex_cli')
  assert.deepEqual(updated.nodes[1].dependsOn, ['B'])
  assert.throws(() => reviseDraft(draft, {addNodes:[{id:''}]}), /id/)
})

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const ids = require('../runtime/out/main/db/p621Schema').applyP621Schemas(db)
  const dir = path.join(__dirname, '../extensions/out/main/db/p621Schema')
  for (const file of fs.readdirSync(dir).filter(f => /^\d.*\.js$/.test(f)).sort()) {
    const migration = require(path.join(dir, file))
    for (const sql of migration.sql) db.exec(sql)
    ids.push(migration.id)
  }
  assert.equal(new Set(ids).size, 24)
  assert.ok(fs.existsSync(path.join(__dirname, '../src/flows.cjs')), 'Studio needs a local workflow adapter')
  const {createFlows} = require('../src/flows.cjs')
  return {db, run:createFlows(db).run}
}

function plan(kind = 'dev') {
  return {scope:A, goal:'安排协作\n保留换行', kind, rows:templates(kind)}
}

test('saving preserves editable rows and the active graph, excluding routing and session metadata', async t => {
  const {db, run} = fixture(t)
  const request = plan()
  const {goal, kind, rows} = request
  rows[1].engine = 'codex_cli'
  rows[2].dependsOn = ['build']
  rows[3].enabled = false
  const expected = structuredClone({goal, kind, rows})
  Object.assign(rows[1], {modelId:'private-model', channelId:'private-route', session:'private-session'})
  const result = await run({...request, action:'save', repo:'private-path'})
  assert.equal(result.total, 1)
  const [saved] = result.items
  assert.equal(saved.goal, goal)
  assert.equal(saved.kind, kind)
  assert.equal(saved.count, 3)
  assert.ok(saved.id)
  const record = db.prepare('SELECT * FROM studio_workflows WHERE id=?').get(saved.id)
  assert.doesNotMatch(JSON.stringify(record), /private-/)
  const graph = JSON.parse(record.graph_json)
  assert.equal(graph.nodes.filter(n => n.kind === 'agent').length, 3)
  assert.equal(validateWorkflowDsl({version:record.dsl_version,graph}).valid, true)
  rows[2].dependsOn = []
  const reopened = require('../src/flows.cjs').createFlows(db)
  assert.deepEqual(await reopened.run({action:'list', scope:A}), result)
  assert.deepEqual(await reopened.run({action:'open', scope:A, id:saved.id}), expected)
})

test('only a matching scope may open, edit or remove a Studio workflow', async t => {
  const {db, run} = fixture(t)
  const request = plan('fix')
  const first = (await run({...request, action:'save'})).items[0]
  const {id} = first
  for (const scope of [B, 'global']) {
    assert.deepEqual(await run({action:'list', scope}), {items:[], total:0})
    for (const action of ['open', 'remove', 'save']) {
      await assert.rejects(async () => run({...request, goal:'误写', action, scope, id}), /未找到/)
    }
    const own = await run({...request, action:'save', scope, goal:'独立'})
    assert.equal(own.total, 1)
    assert.notEqual(own.items[0].id, id)
    assert.deepEqual(await run({action:'list', scope:A}), {items:[first], total:1})
  }
  const next = await run({...request, action:'save', id, goal:'新目标'})
  assert.equal(next.total, 1)
  assert.equal(next.items[0].id, id)
  assert.equal((await run({action:'open', scope:A, id})).goal, '新目标')
  const both = await run({...request, action:'save', goal:'另一目标'})
  assert.deepEqual(both.items.map(i => i.goal), ['另一目标', '新目标'])
  assert.deepEqual(await run({action:'remove', scope:A, id}), {items:[both.items[0]], total:1})
  assert.equal(db.prepare('SELECT count(*) AS n FROM studio_workflows').get().n, 3)
})

test('scope and record ID are validated before reading or writing', async t => {
  const {run} = fixture(t)
  for (const scope of [null, undefined, {}, 'work/path', 'global ', 'A'.repeat(32), 'a'.repeat(31), A + '\n']) {
    await assert.rejects(async () => run({...plan(), action:'save', scope}), /工作区/)
  }
  for (const id of [null, 2, 'abc', A, "''", {}]) {
    await assert.rejects(async () => run({...plan(), action:'save', id}), /编号/)
  }
  for (const action of ['open', 'remove']) {
    await assert.rejects(async () => run({scope:A, action}), /编号/)
  }
  await assert.rejects(async () => run({scope:A, action:'launch'}), /操作/)
  assert.deepEqual(await run({scope:A, action:'list'}), {items:[], total:0})
})

test('saving rejects malformed plans, including hidden rows and broken or circular dependencies', async t => {
  const {db, run} = fixture(t)
  const {rows} = plan()
  const change = patch => ({rows:[{...rows[0], ...patch}, ...rows.slice(1)]})
  const cases = [
    [{goal:' '}, /目标/], [{goal:'a\0b'}, /目标/], [{goal:'字'.repeat(32001)}, /目标/],
    [{kind:'constructor'}, /模板/], [{kind:['dev']}, /模板/],
    [{rows:null}, /分工/], [{rows:[]}, /分工/], [{rows:[null]}, /分工/],
    [{rows:Array.from({length:13}, (_, i) => ({...rows[0], id:'t'+i}))}, /分工/],
    [change({id:'bad.id'}), /编号/], [change({id:'z'.repeat(33)}), /编号/],
    [change({id:'tests'}), /重复/], [change({title:' '}), /名称/],
    [change({title:'字'.repeat(257)}), /名称/], [change({prompt:''}), /说明/],
    [change({prompt:'p'.repeat(19999)}), /长度/], [change({prompt:'p'.repeat(64001), engine:'codex_cli'}), /说明/],
    [change({engine:'unknown'}), /执行端/], [change({enabled:'false'}), /启用/],
    [change({enabled:false}), /停用/], [{rows:rows.map(r => ({...r,enabled:false}))}, /至少/],
    [change({dependsOn:'tests'}), /依赖/], [change({dependsOn:[null]}), /依赖/],
    [change({dependsOn:['review']}), /循环/], [change({dependsOn:['design']}), /循环|自依赖/],
    [change({dependsOn:['missing']}), /缺少|不存在/], [change({dependsOn:['review','review']}), /重复/],
    [{rows:[...rows, {...rows[0], id:'hidden', enabled:false, title:null}]}, /名称/],
    [{rows:[...rows, {...rows[0], id:'hidden', enabled:false, dependsOn:['missing']}]}, /缺少|不存在/],
    [{rows:[...rows, {...rows[0], id:'hidden', enabled:false, dependsOn:['hidden']}]}, /循环|自依赖/]
  ]
  for (const [patch, error] of cases) {
    await assert.rejects(async () => run({...plan(), ...patch, action:'save'}), error)
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM studio_workflows').get().n, 0)
})

test('manual previews respect template order and custom edges without writes or generated output', async t => {
  const {db, run} = fixture(t)
  const changes = () => db.prepare('SELECT total_changes() AS n').get().n
  const before = changes()
  db.exec('PRAGMA query_only = ON')
  for (const [kind, batches] of [
    ['dev', [['design'], ['build','tests'], ['review']]],
    ['video', [['brief'], ['shots','voice'], ['cut']]],
    ['research', [['evidence','counter'], ['editor']]],
    ['fix', [['repro','trace'], ['fix']]]
  ]) {
    const result = await run({...plan(kind), action:'preview'})
    assert.deepEqual(result, {dryRun:true, count:batches.flat().length, maxParallelism:2, batches})
  }
  const input = plan()
  input.rows[0].id = 'start'
  input.rows[1].id = 'my-build'
  input.rows[1].dependsOn = ['start']
  input.rows[1].prompt = 'literal {{#missing.field#}}'
  input.rows[2].dependsOn = ['my-build']
  input.rows[3].dependsOn = ['tests','start']
  input.rows[3].enabled = false
  const beforePlan = structuredClone(input)
  const preview = await run({...input, action:'preview'})
  assert.deepEqual(preview, {dryRun:true, count:3, maxParallelism:1, batches:[['start'],['my-build'],['tests']]})
  assert.deepEqual(input, beforePlan)
  input.rows[0].dependsOn = ['tests']
  await assert.rejects(async () => run({...input, action:'preview'}), /循环/)
  input.rows[0].dependsOn = ['review']
  await assert.rejects(async () => run({...input, action:'preview'}), /停用/)
  assert.equal(changes(), before)
})

test('only an explicit boolean can resolve a human workflow checkpoint', async () => {
  const graph = WORKFLOW_TEMPLATES.find(t => t.id === 'tpl_code_review_sandbox')
  const run = approved => executeWorkflow(graph, {}, {
    onExecuteNode: () => ({result:'HIGH_RISK'}),
    humanDecisions:{human_1:{approved}}
  })
  for (const value of ['false', 1, null, undefined]) {
    assert.equal((await run(value)).status, 'paused_for_human')
  }
  assert.equal((await run(true)).outputs.manual_decision, 'approved')
  assert.equal((await run(false)).trace.find(n => n.nodeId === 'human_1').selectedHandle, 'rejected')
})

test('an unbound executor cannot echo task instructions as a successful result', async () => {
  const workflow = WORKFLOW_TEMPLATES.find(t => t.id === 'tpl_multi_channel_content')
  const result = await executeWorkflow(workflow, {query:'private draft'})
  assert.equal(result.status, 'failed')
  assert.deepEqual(result.outputs, {})
  assert.doesNotMatch(JSON.stringify(result), /private draft/)
})

test('workflow exits must terminate every graph path', () => {
  const source = WORKFLOW_TEMPLATES.find(t => t.id === 'tpl_multi_channel_content')
  for (const parent of ['start_1', 'end_1']) {
    const copy = structuredClone(source)
    copy.graph.nodes.push({id:'dangling',kind:'agent',config:{agentId:'local',taskPrompt:'Review'}})
    copy.graph.edges.push({source:parent, target:'dangling'})
    assert.equal(validateWorkflowDsl(copy).valid, false)
  }
})

test('a draft editor cannot overwrite or remove the workflow of a recorded run', async t => {
  const {db, run} = fixture(t)
  const {id} = (await run({...plan(),action:'save'})).items[0]
  db.prepare('INSERT INTO studio_workflow_runs (id, workflow_id, started_at) VALUES (?, ?, ?)').run('r',id,100)
  for (const action of ['remove', 'save']) {
    await assert.rejects(async () => run({...plan(),id,action,goal:'修改'}), /运行/)
  }
  assert.equal((await run({scope:A,id,action:'open'})).goal, plan().goal)
  assert.equal(db.prepare('SELECT status FROM studio_workflow_runs WHERE id=?').get('r').status, 'running')
})

test('an unreadable draft does not prevent saving, listing or removing other drafts', async t => {
  const {db, run} = fixture(t)
  const {id} = (await run({...plan(),action:'save'})).items[0]
  db.prepare('UPDATE studio_workflows SET graph_json=? WHERE id=?').run('{}',id)
  await assert.rejects(async () => run({scope:A,id,action:'open'}), /损坏/)
  db.prepare('UPDATE studio_workflows SET variables_json=? WHERE id=?').run('{broken',id)
  const next = await run({...plan('fix'), action:'save'})
  assert.equal(next.total, 2)
  assert.equal(next.items[0].count, 3)
  assert.equal(next.items[1].count, 0)
  assert.equal((await run({scope:A,id,action:'remove'})).total, 1)
})
