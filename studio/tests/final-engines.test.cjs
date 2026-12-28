'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const load = name => require('../extensions/out/main/p621/' + name)
const { createUnifiedGovernanceBus } = load('unifiedGovernanceBus800')
const { createLocalClusterRegistry } = load('localClusterRegistry810')
const { routeHybridRequest, createPowerThermalGuard } = load('hybridPowerRouter810')
const { createWorkspaceSnapshotManager } = load('workspaceSnapshot820')
const { createSharedBlackboard } = load('sharedBlackboard830')
const { createComplianceAuditLog } = load('complianceExport840')
const { createMemorySoakWatchdog } = load('memorySoakWatchdog850')
const { createChaosFaultInjector } = load('chaosFaultInjector850')

test('16 retained diagnostics omit user data and isolate subscriber mutation', () => {
  const bus = createUnifiedGovernanceBus()
  let seen
  bus.subscribe('demo', event => { event.payload.nested.state = 'changed'; throw new Error('private-input') })
  bus.subscribe('demo', event => { seen = event.payload })
  const result = bus.publish('demo', { keyboardInput: 'private-input', nested: { filePath: 'private-input', state: 'ok' } })
  assert.equal(seen.nested.state, 'ok')
  assert.doesNotMatch(JSON.stringify(result), /private-input/)
  bus.publish('demo', { content: 'private-input', nested: {} }, { contentCapture: true })
  bus.evaluatePolicy({ action: 'private-input' })
  const events = bus.getHistory()
  assert.doesNotMatch(JSON.stringify([events, bus.getPolicyDecisions()]), /private-input/)
  events[0].level = 'changed'
  assert.notEqual(bus.getHistory()[0].level, 'changed')
})

test('16 a disabled engine cannot execute or prevent peers from loading', async () => {
  const id = 'v710.browser'
  const bus = createUnifiedGovernanceBus({ disabledEngineIds: [id] })
  let invoked = false
  await assert.rejects(bus.executeWithBreaker(id, () => { invoked = true }), { code: 'ENGINE_DISABLED' })
  assert.equal(invoked, false)
  const rows = bus.inspectEngines()
  assert.equal(rows.find(r => r.id === id).status, 'disabled')
  assert.equal(rows.filter(r => r.status === 'loaded').length, 8)
})

function cluster(vramFreeMb = 10000) {
  const registry = createLocalClusterRegistry()
  registry.registerEndpoint({ endpointId: 'a', vramTotalMb: 12000, vramFreeMb, vramReserveMb: 0 })
  return registry
}

test('17 local preference survives high complexity and refuses invalid policies', () => {
  const registry = cluster()
  const request = { privacyLevel: 'local_preferred', prompt: 'analyze architecture', approxTokens: 9001, hasTools: true }
  assert.equal(routeHybridRequest({ registry, request }).targetType, 'local')
  for (const bad of [{ privacyLevel: 'strict-local' }, { modelSizeMb: NaN }, { modelSizeMb: -2 }, { modelSizeMb: null }]) {
    assert.equal(routeHybridRequest({ registry, request: bad }).targetType, 'rejected')
  }
  const powerGuard = createPowerThermalGuard({ powerState: 'unknown' })
  assert.equal(routeHybridRequest({ registry, powerGuard, request }).targetType, 'rejected')
})

test('17 invalid VRAM, stale residency and partial probes never make a model ready', () => {
  const registry = cluster(500)
  assert.throws(() => registry.registerEndpoint({
    endpointId: 'remote', vramFreeMb: 8000, baseUrl: 'https://example.invalid'
  }), /loopback/)
  for (const value of [NaN, -1, null, Infinity]) {
    assert.throws(() => registry.registerEndpoint({ endpointId: 'bad', vramFreeMb: value }))
  }
  const model = { modelName: 'model', sizeMb: 4800, vramMb: 4800 }
  registry.recordProbeResult('a', { ok: true, loadedModels: [model] })
  registry.getResidency('a', 'model').isWarm = false
  assert.equal(registry.getResidency('a', 'model').isWarm, true)
  registry.recordProbeResult('a', { ok: true, loadedModels: [] })
  assert.equal(registry.getResidency('a', 'model'), null)
  assert.equal(registry.planPrewarm({ modelName: 'model', modelSizeMb: 100 }).action, 'insufficient_vram')
  const request = { privacyLevel: 'strict_local', localModel: 'model', modelSizeMb: 100 }
  assert.equal(routeHybridRequest({ registry, request }).targetType, 'rejected')
  const fake = { listEndpoints: () => [{ endpointId: 'fake', status: 'healthy' }], getResidency: () => null }
  assert.equal(routeHybridRequest({ registry: fake, request }).targetType, 'rejected')
})

function scratch(t, options = {}) {
  const parent = path.join(fs.realpathSync(path.join(__dirname, '..')), 'build')
  fs.mkdirSync(parent, { recursive: true })
  assert.equal(fs.realpathSync.native(parent), parent)
  const root = fs.mkdtempSync(path.join(parent, 'snapshot-test-'))
  t.after(() => {
    assert.equal(path.dirname(root), parent)
    assert.match(path.basename(root), /^snapshot-test-[A-Za-z0-9]{6}$/)
    assert.equal(fs.realpathSync.native(root), root)
    for (const file of fs.readdirSync(root, { recursive: true })) {
      const absolute = path.join(root, file)
      assert.equal(fs.realpathSync.native(absolute), absolute)
      assert.equal(fs.lstatSync(absolute).isSymbolicLink(), false)
    }
    fs.rmSync(root, { recursive: true, maxRetries: 2 })
  })
  const file = name => path.join(root, name)
  return { manager: createWorkspaceSnapshotManager(root, { allowedRoot: parent, ...options }),
    root, file, write: (name, value) => fs.writeFileSync(file(name), value),
    read: name => fs.readFileSync(file(name), 'utf8') }
}

test('18 enforce snapshot file, byte and count limits before admitting a snapshot', t => {
  const { manager, write, root } = scratch(t, { maxBytes: 3, maxFiles: 1, maxSnapshots: 1 })
  write('a', 'four')
  assert.throws(() => manager.captureSnapshot(), /byte/i)
  write('a', 'a')
  write('b', 'b')
  assert.throws(() => manager.captureSnapshot(), /file/i)
  const { manager: one, write: writeOne } = scratch(t, { maxSnapshots: 1 })
  writeOne('a', 'ok')
  const first = one.captureSnapshot()
  assert.throws(() => one.captureSnapshot(), /snapshot/i)
  assert.equal(one.releaseSnapshot(first.snapshotId), true)
  assert.equal(one.releaseSnapshot(first.snapshotId), false)
  assert.equal(one.captureSnapshot().fileCount, 1)
  assert.throws(() => createWorkspaceSnapshotManager(root, { allowedRoot: root }), /root/i)
})

test('18 detect changed files, reject stale approval, restore only after fresh review', t => {
  const { manager, write, read, file } = scratch(t)
  write('a', 'original')
  const { snapshotId } = manager.captureSnapshot()
  write('a', 'user-change')
  const pending = manager.rollbackToSnapshot(snapshotId)
  assert.equal(pending.status, 'conflict_blocked')
  assert.equal(read('a'), 'user-change')
  write('b', 'newer')
  assert.equal(manager.rollbackToSnapshot(snapshotId, {
    expectedManifestSha256: pending.currentManifestSha256
  }).status, 'conflict_blocked')
  assert.equal(read('b'), 'newer')
  const plan = manager.planRollback(snapshotId)
  const restored = manager.rollbackToSnapshot(snapshotId, { expectedManifestSha256: plan.currentManifestSha256 })
  assert.equal(restored.status, 'rolled_back')
  assert.equal(read('a'), 'original')
  assert.equal(fs.existsSync(file('b')), false)
})

test('18 file staging failure recovers the exact pre-restore contents', t => {
  const { manager, write, read, root, file } = scratch(t)
  write('a', '1')
  write('b', '2')
  const { snapshotId } = manager.captureSnapshot()
  write('a', 'changed')
  write('b', 'other')
  write('c', 'extra')
  const plan = manager.planRollback(snapshotId)
  const rename = fs.renameSync
  let failOnce = true
  const mock = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file('b') && failOnce) {
      failOnce = false
      throw new Error('simulated write failure')
    }
    return rename(from, to)
  })
  try {
    assert.throws(() => manager.rollbackToSnapshot(snapshotId, {
      expectedManifestSha256: plan.currentManifestSha256
    }), /simulated write failure/)
  } finally {
    mock.mock.restore()
  }
  assert.equal(failOnce, false)
  assert.equal(read('a'), 'changed')
  assert.equal(read('b'), 'other')
  assert.equal(read('c'), 'extra')
  assert.deepEqual(fs.readdirSync(root).sort(), ['a', 'b', 'c'])
})

test('18 ignored project internals are not part of a reviewed restore', t => {
  const { manager, write, read, file } = scratch(t)
  fs.mkdirSync(file('nested'))
  fs.mkdirSync(file('.git'))
  write('nested/a', 'a')
  write('.git/ignored', 'before')
  const snap = manager.captureSnapshot()
  assert.equal(snap.fileCount, 1)
  write('.git/ignored', 'after')
  write('nested/a', 'latest')
  const plan = manager.planRollback(snap.snapshotId)
  assert.equal(plan.restoreCount, 1)
  manager.rollbackToSnapshot(snap.snapshotId, { expectedManifestSha256: plan.currentManifestSha256 })
  assert.equal(read('nested/a'), 'a')
  assert.equal(read('.git/ignored'), 'after')
})

test('19 blackboard detaches inputs, write results and reads, rejects stale writes', () => {
  const board = createSharedBlackboard()
  const value = { rows: [{ text: 'kept' }] }
  const req = { key: 'plan', agentId: 'a', value, ifGenerationMatch: 0 }
  const first = board.write(req)
  value.rows[0].text = 'replaced'
  assert.equal(board.read('plan').value.rows[0].text, 'kept')
  first.entry.value.rows.length = 0
  board.read('plan').value.rows[0].text = 'also replaced'
  assert.equal(board.read('plan').value.rows[0].text, 'kept')
  assert.equal(board.write(req).status, 412)
  assert.equal(board.write({ key: 'plan', agentId: 'a', value }).status, 412)
  assert.equal(board.write({ ...req, ifGenerationMatch: 1 }).ok, true)
  assert.equal(board.write({ ...req, ifGenerationMatch: 1 }).status, 412)
  assert.equal(board.read('plan').generation, 2)
})

test('19 discovery results cannot grant extra handoff capabilities', () => {
  const arb = load('handoffArbitrator830').createHandoffArbitrator()
  arb.registerAgentCard({ agentId: 'a', capabilities: ['review'] })
  arb.discoverByCapability('review')[0].capabilities.push('write')
  assert.equal(arb.createHandoff({ fromAgent: 'b', toAgent: 'a', capabilityTag: 'write' }).ok, false)
})

test('20 audit snapshots do not share nested fields, verification compares both serialized and visible fields', () => {
  const log = createComplianceAuditLog()
  const added = log.append({ actorId: 'studio', eventType: 'review', payload: { nested: { result: 1, password: 'private' } } })
  const original = log.exportJsonl()
  added.payload.nested.result = 9
  log.getEntries()[0].payload.nested.result = 2
  assert.equal(log.exportJsonl(), original)
  assert.doesNotMatch(original, /private/)
  const forged = log.getEntries()
  forged[0].payload.nested.result = 4
  assert.equal(log.verifyChain(forged).ok, false)
  assert.equal(log.verifyChain([null]).ok, false)
  assert.equal(log.verifyChain().ok, true)
  assert.throws(() => log.append({ eventType: 'test', actorId: null }))
  assert.equal(log.exportJsonl(), original)
})

test('20 CSV fields are escaped, private data omitted, review summary is stable', () => {
  const audit = createComplianceAuditLog()
  audit.append({ actorId: '=formula', eventType: 'check', payload: { status: 'a,b', token: 'private' } })
  const preview = audit.snapshot()
  const csv = audit.exportCsv()
  assert.ok(Object.isFrozen(preview))
  assert.equal(preview.count, 1)
  assert.equal(preview.sha256.length, 64)
  assert.ok(csv.includes("'=formula"))
  assert.ok(csv.includes('""a,b""'))
  assert.doesNotMatch(csv, /private/)
  assert.deepEqual(audit.snapshot(), preview)
  audit.append({ actorId: 'studio', eventType: 'pass' })
  assert.notEqual(audit.snapshot().sha256, preview.sha256)
  assert.equal(preview.count, 1)
})

test('21 memory alerts fire once per incident and ignore malformed samples', () => {
  const watchdog = createMemorySoakWatchdog({ maxHeapMb: 50, windowSize: 3 })
  let healed = 0
  watchdog.registerHealer('reset', () => healed++)
  for (const heapUsedMb of [51, 52, 53]) watchdog.recordSample({ heapUsedMb, rssMb: 65 })
  assert.equal(healed, 1)
  watchdog.getSamples()[0].heapUsedMb = 0
  assert.equal(watchdog.getSamples()[0].heapUsedMb, 51)
  for (const heapUsedMb of [NaN, -1, null, Infinity]) {
    assert.throws(() => watchdog.recordSample({ heapUsedMb, rssMb: 65 }))
  }
  assert.equal(watchdog.getSamples()[0].heapUsedMb, 51)
  watchdog.recordSample({ heapUsedMb: 15, rssMb: 65 })
  watchdog.recordSample({ heapUsedMb: 55, rssMb: 65 })
  assert.equal(healed, 2)
})

test('21 threshold jitter does not rearm and older samples cannot rewrite the window', () => {
  const watchdog = createMemorySoakWatchdog({ maxHeapMb: 50, clearHeapMb: 40 })
  const add = (heapUsedMb, nowMs) => watchdog.recordSample({ heapUsedMb, rssMb: 80, nowMs })
  assert.equal(add(50, 10).triggered, true)
  assert.equal(add(45, 11).state, 'alarmed')
  assert.equal(add(52, 12).triggered, false)
  assert.throws(() => add(10, 11), /out-of-order/)
  assert.equal(add(40, 13).cleared, true)
  assert.equal(add(55, 14).triggered, true)
})

test('21 failure plans reset on each run including concurrent invocations', async () => {
  const chaos = createChaosFaultInjector([{ attempt: 1, fault: 'timeout' }])
  const run = () => chaos.runWithChaos(async n => n)
  const pair = await Promise.all([run(), run()])
  assert.deepEqual(pair[0], pair[1])
  assert.equal(pair[0].value, 2)
  assert.equal(pair[0].injected, 1)
})
