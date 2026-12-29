'use strict'
function phase(worker) {
  if (['merged','discarded'].includes(worker.reviewStatus)) return 'done'
  if (['awaiting_review','waiting_user'].includes(worker.status)) return 'review'
  if (['completed','failed','aborted'].includes(worker.status)) return 'done'
  return 'active'
}

function searchFleet(sessions, query = '', filter = 'all') {
  const term = query.trim().toLowerCase()
  const match = value => typeof value === 'string' && value.toLowerCase().includes(term)
  const rows = []
  for (const session of sessions) {
    const whole = !term || [session.goal, session.repoRoot, session.fleetId].some(match)
    const workers = (session.workers || []).filter(w =>
      (filter === 'all' || phase(w) === filter) &&
      (whole || [w.title, w.taskId, w.workerId, w.branchName, w.engine, w.modelId,
        w.resolvedModelId, w.siteName, w.groupName].some(match) || w.changedFiles?.some(match)))
    if (workers.length || (whole && filter === 'all')) rows.push({session,workers})
  }
  return rows
}

// Structured clones never preserve reference identity. Compare the actual
// snapshots, including changed annotations even if the timestamp didn't move.
function same(a,b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item,i)=>same(item,b[i]))
  }
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k]))
}

function observeFleet(api, page, setSessions, setHarness, setStale = () => {}) {
  let fleet, harness, pending, timer, unsubscribe, closed = false
  let version = 0, fleetRev = 0, harnessRev = 0
  const visible = () => !closed && !page.hidden

  // Pushes keep the view current. Poll only as a fallback for missed events,
  // using a shorter timeout during execution and on older hosts without push.
  function schedule() {
    clearTimeout(timer)
    if (!visible()) return
    const active = fleet?.some(s => s.workers?.some(w => phase(w) === 'active'))
    timer = setTimeout(refresh, active || !api?.onState ? 4000 : 30000)
    timer.unref?.()
  }

  function apply(state) {
    if (!visible()) return
    const next = state?.fleet?.sessions
    if (Array.isArray(next)) {
      fleetRev++
      setStale(false)
      if (!same(fleet,next)) {
        fleet = next
        setSessions([...fleet].reverse())
      }
    }
    if (state && 'harness' in state) {
      harnessRev++
      if (!same(harness,state.harness)) {
        harness = state.harness ?? null
        setHarness(harness)
      }
    }
  }

  // A completed action may need fresher data than a pending read. Independent
  // revisions keep a late pull from overwriting a push for either channel.
  function refresh(force = false) {
    if (!visible() || !api) return
    if (pending && !force) return pending
    clearTimeout(timer)
    const current = ++version, f = fleetRev, h = harnessRev
    pending = Promise.allSettled([
      (async()=>api.fleetList?.())(), (async()=>api.harnessGet?.())()
    ]).then(([list, gate])=>{
      if (!visible() || current !== version) return
      if (f === fleetRev && api.fleetList) {
        if (list.status === 'fulfilled' && Array.isArray(list.value?.sessions)) apply({fleet:list.value})
        else setStale(true)
      }
      if (h === harnessRev && gate.status === 'fulfilled') apply({harness:gate.value})
      pending = null
      schedule()
    })
    return pending
  }
  function stop() {
    version++
    clearTimeout(timer)
    pending = null
    try { unsubscribe?.() } catch {}
    unsubscribe = null
  }
  function visibility() {
    stop()
    if (!visible()) return
    unsubscribe = api?.onState?.(apply)
    void refresh()
  }
  function close() {
    closed = true
    page.removeEventListener('visibilitychange', visibility)
    stop()
  }
  page.addEventListener('visibilitychange', visibility)
  visibility()
  return {refresh,close}
}
function visiblePanes(workers, focused, layout) {
  const count = layout === '1up' ? 1 : layout === '2up' ? 2 : 4
  if (workers.length <= count) return workers
  const others = workers.filter(w => w.workerId !== focused?.workerId)
  return (others.length === workers.length ? workers : [focused,...others]).slice(0,count)
}
module.exports = {searchFleet,observeFleet,visiblePanes}
