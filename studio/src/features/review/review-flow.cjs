'use strict'
const {analyze, validatePlan} = require('../../plan')
const squad = require('../../squad-model.cjs')
const budget = require('../../fleet-budget.cjs')

// The board charges the whole group, including earlier attempts. Only its
// ready subset is reviewed in the launch dialog.
function assessSquad(group, tasks, sessions) {
  let statuses = [], ready = [], validation = '', estimate
  try {
    statuses = squad.inspect(group, tasks, sessions)
    ready = squad.batch(group, tasks, sessions)
    if (ready.length) validation = analyze(ready.map(row => ({...row, enabled:true})), group.goal).error
  } catch (error) { validation = error.message }
  try {
    estimate = budget.estimate(group)
    if (estimate.remaining < 0) budget.validate(group)
  } catch (error) { validation = error.message }
  return {statuses, ready, validation, budget:estimate}
}

function assessReview({initialRows, activeRows, mode, goal, shareResults, workLimit, eachMinutes}) {
  const teamPlan = initialRows?.[0]?.squad
  const minutes = Number(eachMinutes)
  const limit = teamPlan ? teamPlan.hours * 60 : workLimit === '' ? Math.max(1, activeRows.length) * 30 : Number(workLimit) * 60
  const minuteLimit = Math.round(limit)
  const planned = teamPlan ? teamPlan.planned : activeRows.length * minutes
  let issue = ''
  if (!Number.isFinite(limit) || limit < 15 || limit > 57600 || Math.abs(minuteLimit - limit) > .000001 ||
      !Number.isSafeInteger(planned) || planned < 1 || (!teamPlan && (!Number.isInteger(minutes) || minutes < 1))) {
    issue = '请设置有效的工时预算与预计分钟数'
  } else if (planned > minuteLimit) {
    issue = '超出计划预算，请减少任务工时或调整预算'
  } else if (initialRows && mode === 'split') {
    issue = validatePlan(activeRows, goal, shareResults)
  }
  return {teamPlan, minuteLimit, planned, issue}
}

// A saved choice may become unavailable between editing and confirming.
// Native execution routes by model. A site label is not a routing guarantee.
function executionIssue(rows, choices, callable, agents) {
  for (const row of rows) {
    const name = '「' + (row.title.trim() || row.id) + '」'
    const local = row.engine !== 'native'
    if (local && (!agents[row.engine]?.installed || agents[row.engine].enabled === false))
      return name + '所选 CLI 未检测到或已停用，请更换执行端'
    const model = choices(row).find(option => option.id === row.channelId)
    if (!model || (model.modelId || '') !== (row.modelId || ''))
      return name + '所选模型已变化，请展开任务重新选择'
    if (!local && !callable.some(option => option.id === model.id && option.modelId === model.modelId))
      return name + '所选通道不可用，请重新选择或改用本机 CLI'
  }
  return ''
}

// Validate the exact wire format, not just the names of the reviewed rows.
// Edges in the editor use immutable UIDs. The launcher uses editable IDs.
function matchesReview({activeRows, mode, goal, repoRoot, racePrompt, shareResults}, payload) {
  if (!['split','race'].includes(mode) || !Array.isArray(payload?.tasks) ||
      !repoRoot?.trim() || payload.repoRoot !== repoRoot.trim() ||
      payload.tasks.length !== activeRows.length || payload.dispatchMode !== mode ||
      payload.goal !== goal.trim() || !!payload.shareResults !== (mode === 'split' && !!shareResults)) return false
  const ids = new Map(activeRows.map(row => [row.uid, row.id.trim()]))
  if (ids.size !== activeRows.length || new Set(ids.values()).size !== activeRows.length) return false
  return activeRows.every((row, i) => {
    const task = payload.tasks[i], id = ids.get(row.uid)
    if (!task || !id || task.id !== id || task.engine !== row.engine ||
        task.dispatchMode !== mode || (task.modelId ?? '') !== (row.modelId ?? '')) return false
    if (mode === 'race') {
      return typeof task.raceGroupId === 'string' && !!task.raceGroupId &&
        task.raceGroupId === payload.tasks[0].raceGroupId && task.dependsOn === undefined &&
        task.title === row.title + ' · ' + (row.modelId || (row.engine === 'native' ? '自动' : 'CLI 默认')) &&
        task.prompt === (racePrompt?.trim() || goal.trim())
    }
    const title = row.title.trim() || id
    const prompt = goal.trim() + '\n\n[本 Worker 专属分工：' + title + ']\n' + (row.prompt.trim() || goal.trim())
    if (task.raceGroupId !== undefined || task.title !== title || task.prompt !== prompt) return false
    const deps = task.dependsOn ?? []
    return Array.isArray(deps) && deps.length === row.dependsOn.length &&
      row.dependsOn.every((uid, n) => ids.has(uid) && ids.get(uid) === deps[n])
  })
}

// Only marker IDs cross this boundary. No launch payload or approval grant
// is saved, and recovery does not have a launch action.
function createReviewReceipts(bridge) {
  async function send(action, id) {
    const response = await bridge.studioDesk({domain:'review', action, ...(id ? {id} : {})})
    if (!response?.ok) throw Error(response?.error || '无法记录审批状态，请检查本机资料')
    const data = response.data
    if (data?.pending === false && action !== 'begin') return null
    if (data?.pending === true && typeof data.id === 'string' && data.id && action !== 'finish') return data.id
    throw Error('审批状态发生变化，请重新核对')
  }
  return {peek:() => send('peek'), begin:() => send('begin'), finish:id => send('finish', id)}
}

function createReviewFlow({receipts, launch}) {
  // One render's submit handler can outlive its dialog. Never retain its
  // contents, or reuse that confirmation after a successful or unknown launch.
  const consumed = new WeakSet()
  let submitting = false
  const recovery = {
    async peek() {
      const id = await receipts.peek()
      return submitting ? null : id
    },
    async acknowledge(id) {
      if (!id || submitting) throw Error('审批中，请稍后核对')
      await receipts.finish(id)
    }
  }

  async function submit({confirmed, review, payload}, context = {}) {
    if (confirmed !== true) throw Error('请先确认提交审批')
    if (submitting) throw Error('审批中，请勿重复提交')
    if (consumed.has(review)) throw Error('本次复核已提交，请勿重复提交')
    // Snapshot before any wait. Keep the original object for single-submit identity.
    const confirmation = review
    review = structuredClone(review)
    payload = structuredClone(payload)
    const {issue, teamPlan} = assessReview(review)
    if (issue) throw Error(issue)
    if (!matchesReview(review, payload)) throw Error('分工已变化，请重新核对')

    submitting = true
    let marker, submitted = false, resolved = false
    try {
      if (review.studio && review.initialRows) marker = await receipts.begin()
      const squadTicket = teamPlan ? await squad.beforeLaunch(review.initialRows, payload, context.bridge) : undefined
      // The host still routes this single request through withApprovalOp.
      // Only the main process can approve the exact plan and each worktree.
      submitted = true
      consumed.add(confirmation)
      const result = await launch(payload, context)
      const fleetId = result?.fleetId || result?.session?.fleetId
      if (result?.accepted !== true || typeof fleetId !== 'string' || !fleetId) throw Error('缺少舰队回执')
      resolved = true
      return {fleetId, squadTicket}
    } catch (error) {
      // Only an explicit refusal from the fleet.launch gate proves no start.
      // A broken connection can also mean the request already succeeded.
      if (!submitted || /\bAPPROVAL_DENIED: fleet\.launch\b/.test(error?.message)) {
        resolved = true
        throw error
      }
      throw Error('启动结果待核对，请先查看舰队进度，勿重复提交', {cause:error})
    } finally {
      if (marker && resolved) {
        // A lost cleanup response must never turn a confirmed launch into a retry.
        try { await receipts.finish(marker) } catch {}
      }
      submitting = false
    }
  }
  return {submit, recovery}
}

module.exports = {executionIssue, assessReview, assessSquad, createReviewFlow, createReviewReceipts}
