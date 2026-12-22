'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {evaluatePathAccess, evaluateCommand} = require('../extensions/out/main/p621/sandboxGuard650')
const {evaluateBrowserActionSafety} = require('../extensions/out/main/p621/browserHybrid710')
const {createActionRecorder, replayRecording} = require('../extensions/out/main/p621/actionReplay710')
const {createMcpRegistryGuard} = require('../extensions/out/main/p621/mcpRegistryGuard720')
const {evaluateEvolutionProposal} = require('../extensions/out/main/p621/skillEvolution720')
const {reconcileMisfiresOnResume} = require('../extensions/out/main/p621/triggerScheduler780')
const {createPowerLifecycleGuard, evaluateBackgroundExecution} = require('../extensions/out/main/p621/proactiveGuard780')
const {createRemoteApprovalGate} = require('../extensions/out/main/p621/remoteApprovalHitl790')

test('task path preflight recognizes only known operations and scoped boundaries', () => {
  const taskWorkspaceDir = __dirname
  const targetPath = path.join(taskWorkspaceDir, 'sample.txt')
  const check = options => evaluatePathAccess({targetPath, taskWorkspaceDir, ...options}).allowed
  assert.equal(check({boundary:'unknown'}), false)
  assert.equal(check({operation:'unknown'}), false)
  assert.equal(check({boundary:'read-only',operation:'write'}), false)
  assert.equal(check({boundary:'read-only',operation:'read'}), true)
  assert.equal(check({targetPath:'sample.txt'}), true)
  assert.equal(check({targetPath:path.join(taskWorkspaceDir, '..', 'sample.txt')}), false)
  assert.equal(evaluateCommand({}).decision, 'blocked')
  assert.equal(evaluateCommand('unlisted-local-action').decision, 'needs_confirmation')
  assert.equal(evaluateCommand('npm run verify:621-b1').decision, 'allow')
})

test('browser preflight blocks unrecognized operations and invalid navigation', () => {
  assert.equal(evaluateBrowserActionSafety({type:'other'}).decision, 'blocked')
  assert.equal(evaluateBrowserActionSafety({type:'navigate',url:'bad address'}).decision, 'blocked')
  assert.equal(evaluateBrowserActionSafety({type:'navigate',url:'https://example.test'}).decision, 'allow')
  assert.equal(evaluateBrowserActionSafety({type:'upload_file'}).decision, 'needs_confirmation')
})

test('local replay stops before ambiguous, missing and low-confidence observations', async () => {
  const rec = createActionRecorder()
  const target = {role:'button', name:'Continue', x:5, y:8}
  rec.record({type:'click', target})
  rec.record({type:'click', target:{automationId:'finish'}})
  const recording = rec.exportRecording()
  for (const [candidates,reason] of [
    [[target, {...target,x:10}], 'ambiguous_target'],
    [[], 'target_not_found'], [null, 'target_not_found'], [{role:'link'}, 'target_not_found'],
    [{role:'button',x:7,y:7}, 'low_confidence']
  ]) {
    const result = await replayRecording(recording, {candidatesByStep:{0:candidates}})
    assert.equal(result.status, 'blocked')
    assert.equal(result.blockedAtIndex, 0)
    assert.equal(result.reason, reason)
    assert.deepEqual(result.trace.map(s => s.status), ['blocked'])
  }
  const ok = await replayRecording(recording, {candidatesByStep:{0:[{role:'link'},target],1:{automationId:'finish'}}})
  assert.equal(ok.status, 'succeeded')
  assert.equal(ok.trace[0].confidence, 0.85)
})

test('recorded targets are snapshots and absent parameters never count as replayed', async () => {
  const rec = createActionRecorder()
  const target = {automationId:'search'}
  rec.record({type:'fill',target,value:'{{term}}'})
  target.automationId = 'other'
  const recording = rec.exportRecording()
  assert.equal(recording.steps[0].target.automationId, 'search')
  assert.equal((await replayRecording(recording)).reason, 'unresolved_parameter')
  assert.equal((await replayRecording(recording, {params:{term:'local'}})).status, 'succeeded')
})

test('registered tool metadata and audit decisions remain isolated from later edits', () => {
  const guard = createMcpRegistryGuard()
  const namespace = 'io.patter/demo'
  const tools = [
    {name:'read',requiredScope:'read_only',inputSchema:{type:'object'}},
    {name:'save',requiredScope:'workspace_write'}
  ]
  const snapshot = structuredClone(tools)
  assert.equal(guard.registerServer({namespace,tools}).ok, true)
  tools[1].requiredScope = 'read_only'
  tools[0].inputSchema.type = 'string'
  const decision = guard.authorizeCall({namespace,toolName:'save',liveTools:snapshot})
  assert.equal(decision.decision, 'blocked_insufficient_scope')
  assert.equal(guard.authorizeCall({namespace,toolName:'read',liveTools:tools}).allowed, false)
  assert.equal(guard.registerServer({namespace, tools}).ok, false)
  assert.equal(guard.authorizeCall({namespace,toolName:'read',liveTools:snapshot}).allowed, true)
  assert.equal(guard.setEnabled(namespace, false), true)
  assert.equal(guard.setEnabled(namespace, 'false'), false)
  assert.equal(guard.authorizeCall({namespace,toolName:'read',liveTools:snapshot}).allowed, false)
  Reflect.set(decision, 'allowed', true)
  Reflect.set(guard.getAuditLog()[0], 'allowed', true)
  assert.equal(guard.getAuditLog()[0].allowed, false)
})

test('registration refuses empty or ambiguous metadata and unknown permissions', () => {
  for (const def of [
    {tools:[]}, {tools:[{name:' '}]}, {enabled:'true'},
    {scopes:['unknown']}, {tools:[{name:'local',requiredScope:'unknown'}]},
    {tools:[{name:'local'}, {name:'local'}]}, {tools:[{name:'local',inputSchema:'bad'}]}
  ]) {
    assert.equal(createMcpRegistryGuard().registerServer({namespace:'io.patter/demo', tools:[{name:'a'}], ...def}).ok, false)
  }
})

test('only finite holdout scores and explicit review allow a skill change', () => {
  const base = '---\nname: sample\ndescription: Local\n---\nA local note'
  const candidate = base + '\nMore detail'
  const row = {baseline:0.6,candidate:0.8}
  const evaluate = (humanApproved, last = row) => evaluateEvolutionProposal(base,candidate,[row,row,last],{humanApproved})
  assert.equal(evaluate('false').applyAllowed, false)
  for (const invalid of [null, {}, {baseline:0.6,candidate:NaN}, {baseline:0.6,candidate:Infinity}, {baseline:0,candidate:'1'}]) {
    assert.equal(evaluate(true, invalid).applyAllowed, false)
  }
  assert.equal(evaluate(true).applyAllowed, true)
})

test('wake reconciliation skips disabled and invalid schedules and bounds catch-up', () => {
  const trigger = {triggerId:'local', enabled:true, intervalMs:60000, nextFireAt:300000}
  const wake = {suspendedAtMs:240000, resumedAtMs:900000}
  for (const patch of [
    {enabled:'false'}, {enabled:false}, {intervalMs:0}, {intervalMs:-500}, {intervalMs:59999},
    {intervalMs:Infinity}, {nextFireAt:0}, {nextFireAt:'300000'}, {nextFireAt:NaN},
    {triggerId:''}, {misfirePolicy:'unknown'}
  ]) {
    assert.deepEqual(reconcileMisfiresOnResume([{...trigger, ...patch}], wake), [])
  }
  for (const bad of [{}, {resumedAtMs:Infinity}, {resumedAtMs:900000,suspendedAtMs:1000000}]) {
    assert.deepEqual(reconcileMisfiresOnResume([trigger], bad), [])
  }
  const result = reconcileMisfiresOnResume([null, {...trigger, misfirePolicy:'fire_all_capped'}], wake)
  assert.deepEqual(result, [{triggerId:'local',policy:'fire_all_capped',missedCount:11,firesToRun:3,nextScheduledAt:960000}])
  assert.equal(reconcileMisfiresOnResume([trigger], {resumedAtMs:300000})[0].firesToRun, 1)
  assert.equal(reconcileMisfiresOnResume([trigger,{...trigger}], wake).length, 1)
})

test('power and permission records cannot report a runnable job during suspend or at expiry', () => {
  const trigger = {enabled:true, permissionExpiresAt:2000}
  const power = createPowerLifecycleGuard()
  power.markAppReady()
  assert.equal(power.attachPowerMonitor(null).attached, false)
  assert.equal(power.getState().listenersAttached, false)
  power.updateState({suspended:true})
  assert.equal(evaluateBackgroundExecution(trigger,{...power.getState(),nowMs:1000}).decision, 'deferred')
  for (const [patch,nowMs] of [
    [{},2000], [{enabled:'true'},1000], [{permissionExpiresAt:0},1000],
    [{permissionExpiresAt:undefined},1000], [{permissionExpiresAt:'2000'},1000],
    [{},NaN], [{dailyBudgetUsd:NaN},1000], [{maxDailyRuns:-1},1000]
  ]) {
    assert.equal(evaluateBackgroundExecution({...trigger,...patch},{nowMs}).allowed, false)
  }
  assert.equal(evaluateBackgroundExecution(trigger,{nowMs:1999}).allowed, true)
})

const drill = {source:'drill',toolName:'local_review',allowedApprovers:['alice'],nowMs:1000,ttlMs:100}
const answer = req => ({approvalId:req.approvalId,responderId:'alice',expectedActionHash:req.actionHash,decision:'approve',nowMs:1050})

test('drill approvals expire at the exact deadline on read or response and stay expired', () => {
  const gate = createRemoteApprovalGate()
  const req = gate.requestApproval(drill)
  assert.equal(gate.getApproval(req.approvalId, 1099).status, 'pending')
  const expired = gate.getApproval(req.approvalId, 1100)
  assert.equal(expired.status, 'expired')
  assert.equal(expired.resolvedAt, 1100)
  assert.equal(gate.respondApproval(answer(req)).approved, false)
  const next = gate.requestApproval(drill)
  const late = gate.respondApproval({...answer(next), nowMs:1100})
  assert.equal(late.reason, 'approval_ttl_expired')
  assert.equal(late.status, 'expired')
})

test('invalid time, implicit decisions, live requests and repeats never grant approval', () => {
  const gate = createRemoteApprovalGate()
  for (const patch of [{source:'live'},{ttlMs:-1},{ttlMs:0},{ttlMs:Infinity},{nowMs:NaN},{allowedApprovers:[' ']}]) {
    assert.throws(() => gate.requestApproval({...drill,...patch}))
  }
  const req = gate.requestApproval(drill)
  for (const patch of [
    {decision:'unknown'}, {expectedActionHash:undefined}, {responderId:'bob'}, {nowMs:NaN}, {nowMs:999}
  ]) {
    const result = gate.respondApproval({...answer(req),...patch})
    assert.equal(result.approved, false)
    assert.equal(gate.getApproval(req.approvalId,1050).status,'pending')
  }
  assert.equal(gate.respondApproval(answer(req)).approved, true)
  assert.equal(gate.respondApproval(answer(req)).reason, 'already_resolved')
  assert.equal(gate.getApproval(req.approvalId,2000).status, 'approved')
  const denied = gate.requestApproval(drill)
  assert.equal(gate.respondApproval({...answer(denied),decision:'deny'}).status, 'denied')
  assert.equal(gate.respondApproval(answer(denied)).approved, false)
})
