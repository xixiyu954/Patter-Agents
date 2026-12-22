'use strict'
const {randomUUID} = require('node:crypto')
const {basename} = require('node:path')
const {isDeepStrictEqual} = require('node:util')
const {analyze, kinds, engines} = require('./plan')
// The packaged adapter lives alongside the extensions in out/main/p621.
const modules = basename(__dirname) === 'src' ? '../extensions/out/main/p621' : '.'
const {validateAndScheduleDag} = require(modules + '/dagEngine630')
const {DSL_VERSION, validateWorkflowDsl} = require(modules + '/workflowContracts660')
const {executeWorkflow} = require(modules + '/workflowRuntime660')
const FLOW_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const taskId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(value)

function checkText(value, field, max) {
  if (typeof value !== 'string' || value.length > max || !value.trim() || value.includes('\0')) {
    throw Error(field + '需要 1–' + max + ' 个有效字符')
  }
}

function readPlan({goal, kind, rows}) {
  checkText(goal, '总目标', 32000)
  if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) throw Error('分工模板无效')
  if (!Array.isArray(rows) || !rows.length || rows.length > 12) throw Error('请保留 1–12 项分工')
  const clean = Array.from(rows, row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('分工格式无效')
    const {id, title, prompt, engine, enabled, dependsOn} = row
    if (!taskId(id)) throw Error('分工编号无效')
    if (typeof enabled !== 'boolean') throw Error('分工启用状态无效')
    if (typeof engine !== 'string' || !Object.hasOwn(engines, engine)) throw Error('分工执行端无效')
    checkText(title, '分工名称', 256)
    checkText(prompt, '分工说明', engine === 'native' ? 20000 : 64000)
    if (!Array.isArray(dependsOn) || dependsOn.length > 11 || ![...dependsOn].every(taskId)) {
      throw Error('分工依赖格式无效')
    }
    if (new Set(dependsOn).size !== dependsOn.length) throw Error('分工依赖重复')
    return {id, title, prompt, engine, enabled, dependsOn:[...dependsOn]}
  })
  const {error, count} = analyze(clean, goal)
  if (error) throw Error(error)
  // A dormant cycle or a dangling reference would break the plan on re-enable.
  if (count !== clean.length) validateAndScheduleDag(clean)
  return {goal, kind, rows:clean}
}

// Studio IDs can contain hyphens or be named "start". The DSL uses private,
// generated IDs and reads literal task text as data, never as an expression.
function compile(rows) {
  const active = rows.filter(row => row.enabled)
  const schedule = validateAndScheduleDag(active.map(({id,title,engine,dependsOn}) =>
    ({id, title, agent:engine, dependsOn})))
  const keys = new Map(active.map((row, i) => [row.id, 'task_' + i]))
  const parents = new Set(active.flatMap(row => row.dependsOn))
  const nodes = [{id:'start', kind:'start', config:{triggerMode:'manual'}}]
  const edges = []
  const outputs = []
  for (const row of active) {
    const id = keys.get(row.id)
    const config = {agentId:row.engine, taskPrompt:'{{#start.query#}}\n{{#start.payload.' + id + '#}}', sandboxMode:'task-only'}
    nodes.push({id, kind:'agent', label:row.title, config})
    if (!row.dependsOn.length) edges.push({source:'start', target:id})
    for (const parent of row.dependsOn) edges.push({source:keys.get(parent), target:id})
    if (!parents.has(row.id)) {
      edges.push({source:id, target:'end'})
      outputs.push({variable:id, selector:id + '.result'})
    }
  }
  nodes.push({id:'end', kind:'end', config:{outputs}})
  const graph = {nodes, edges}
  if (!validateWorkflowDsl({version:DSL_VERSION, graph}).valid) throw Error('工作流结构无效')
  return {graph, schedule, keys, active}
}

async function preview(goal, {graph, schedule, keys, active}) {
  const payload = Object.fromEntries(active.map(row => [keys.get(row.id), row.prompt]))
  const checked = new Set()
  const run = await executeWorkflow({version:DSL_VERSION, graph}, {query:goal, payload}, {
    // This hook only checks the local traversal. No model, tool or fleet is bound.
    onExecuteNode(node, text) {
      const row = active.find(r => keys.get(r.id) === node.id)
      if (!row || text !== goal + '\n' + row.prompt || !row.dependsOn.every(id => checked.has(id))) {
        throw Error('工作流分工校验失败')
      }
      checked.add(row.id)
      return {result:null}
    }
  })
  if (run.status !== 'succeeded' || checked.size !== active.length || run.trace.some(n => n.status !== 'succeeded')) {
    throw Error('本地预演未通过，请检查分工和依赖')
  }
  // The DAG sorts IDs lexically. Keep Studio's visual order inside each wave.
  const batches = schedule.waves.map(wave => active.filter(r => wave.includes(r.id)).map(r => r.id))
  return {dryRun:true, count:schedule.nodeCount, maxParallelism:schedule.maxParallelism, batches}
}

function createFlows(db) {
  const list = db.prepare(`SELECT id, name AS goal,
    CASE WHEN json_valid(variables_json) THEN json_extract(variables_json,'$.kind') ELSE '' END AS kind,
    CASE WHEN json_valid(graph_json) AND json_valid(variables_json)
      THEN max(0,coalesce(json_array_length(graph_json,'$.nodes') - 2,0)) ELSE 0 END AS count,
    updated_at AS updatedAt
    FROM studio_workflows WHERE category=? AND is_template=0 ORDER BY updated_at DESC, rowid DESC`)
  const open = db.prepare(`SELECT name, variables_json, graph_json, dsl_version
    FROM studio_workflows WHERE id=? AND category=? AND is_template=0`)
  const insert = db.prepare(`INSERT INTO studio_workflows
    (id, category, name, dsl_version, graph_json, variables_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
  // This surface edits drafts only. Protect a linked run and its source atomically.
  const draft = `WHERE id=? AND category=? AND is_template=0
    AND NOT EXISTS (SELECT 1 FROM studio_workflow_runs WHERE workflow_id=studio_workflows.id)`
  const update = db.prepare(`UPDATE studio_workflows SET name=?, dsl_version=?, graph_json=?, variables_json=?, updated_at=? ` + draft)
  const remove = db.prepare('DELETE FROM studio_workflows ' + draft)

  function edit(statement, id, category, fields = []) {
    if (statement.run(...fields, id, category).changes) return
    if (open.get(id, category)) throw Error('已有运行记录，请另存为新工作流')
    throw Error('未找到工作流')
  }

  function run(request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw Error('工作流操作无效')
    const {action, scope, id, goal, kind} = request
    if (typeof scope !== 'string' || !/^(?:global|[a-f0-9]{32})$/.test(scope)) throw Error('工作区无效')
    if (action === 'open' || action === 'remove' || id !== undefined) {
      if (typeof id !== 'string' || !FLOW_ID.test(id)) throw Error('工作流编号无效')
    }
    const category = 'studio:v1:' + scope
    if (action === 'open') {
      const record = open.get(id, category)
      if (!record) throw Error('未找到工作流')
      if (record.dsl_version !== DSL_VERSION) throw Error('工作流版本不兼容')
      try {
        const {kind, rows} = JSON.parse(record.variables_json)
        const plan = readPlan({goal:record.name, kind, rows})
        if (isDeepStrictEqual(compile(plan.rows).graph, JSON.parse(record.graph_json))) return plan
      } catch { /* Avoid exposing serialized draft content from a parse error. */ }
      throw Error('工作流数据损坏，无法打开')
    }
    if (action === 'remove') {
      edit(remove, id, category)
    } else if (action === 'save' || action === 'preview') {
      const {rows} = readPlan(request)
      const compiled = compile(rows)
      if (action === 'preview') return preview(goal, compiled)
      const now = Date.now()
      const fields = [goal, DSL_VERSION, JSON.stringify(compiled.graph), JSON.stringify({kind, rows}), now]
      if (id === undefined) insert.run(randomUUID(), category, ...fields, now)
      else edit(update, id, category, fields)
    } else if (action !== 'list') throw Error('不支持此工作流操作')
    const items = list.all(category).map(item => ({...item}))
    return {items, total:items.length}
  }

  return {run}
}

module.exports = {createFlows}
