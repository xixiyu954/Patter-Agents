'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {mergeCrdtOps} = require('../extensions/out/main/p621/crdtSyncEngine750')
const {
  evaluateReleaseGate, auditJudgeCalibration, evaluatePairwiseWithSwapGuard, computeCohenKappa
} = require('../extensions/out/main/p621/evalJudgeGate760')

function edit(opId, deviceId, clock, value) {
  return {
    opId, deviceId, entityType:'assistant_config', entityId:'editor', fieldKey:'tone',
    hlc:clock + ':' + deviceId, value, tombstone:value === null
  }
}

test('a delete wins equal logical timestamps even on the lexically earlier device', () => {
  const removed = edit('remove', 'a', '100:2', null)
  const live = edit('edit', 'z', '100:2', '失效内容')
  const stale = edit('old', 'z', '100:1', '旧值')
  const merged = mergeCrdtOps([live], [removed, stale])
  assert.deepEqual(merged.winners, [removed])
  assert.equal(merged.entities['assistant_config::editor'].tombstones.tone, '100:2:a')
  assert.equal(merged.entities['assistant_config::editor'].fields.tone, undefined)
  assert.deepEqual(mergeCrdtOps([removed], [stale, live, removed]).entities, merged.entities)
  assert.deepEqual(mergeCrdtOps(merged.winners, [live]).winners, [removed])
  const later = edit('restore', 'a', '100:3', '明确恢复')
  assert.deepEqual(mergeCrdtOps([later], merged.winners).winners, [later])
})

test('reordered and replayed edits yield one review of current values, retaining local orientation', () => {
  const old = edit('old', 'a', '99:1', '旧版本')
  const local = edit('local', 'a', '100:1', '本地版本')
  const remote = edit('remote', 'b', '101:1', '远端版本')
  const merged = mergeCrdtOps([old, local], [remote])
  assert.deepEqual(mergeCrdtOps([local, old], [remote, old, local, remote]), merged)
  assert.equal(merged.conflicts.length, 1)
  assert.equal(merged.conflicts[0].localSnapshot, '本地版本')
  assert.equal(merged.conflicts[0].remoteSnapshot, '远端版本')
  const reversed = mergeCrdtOps([remote], [local, old])
  assert.deepEqual(reversed.winners, [remote])
  assert.equal(reversed.conflicts.length, 1)
  assert.equal(reversed.conflicts[0].localSnapshot, '远端版本')
  assert.equal(reversed.conflicts[0].remoteSnapshot, '本地版本')
})

test('equal HLCs have stable winners and conflicting payloads cannot reuse one operation ID', () => {
  const left = edit('a', 'd', '123:5', '甲')
  const right = edit('b', 'd', '123:5', '乙')
  assert.deepEqual(mergeCrdtOps([left], [right]).winners, [right])
  assert.deepEqual(mergeCrdtOps([right], [left]).winners, [right])
  assert.throws(() => mergeCrdtOps([left], [{...right, opId:'a'}]), /opId/)
  assert.throws(() => mergeCrdtOps([], [{...left, hlc:'not a clock'}]), /HLC/)
})

test('ambiguous clocks and non-boolean delete strings cannot silently change a field', () => {
  const current = edit('ok', 'a', '123:4', '保留')
  for (const hlc of ['::a', '1:1.5:a', '1:-1:a', '1:0:wrong']) {
    assert.throws(() => mergeCrdtOps([], [{...current, hlc}]), /HLC/)
  }
  assert.throws(() => mergeCrdtOps([], [{...current, tombstone:'false'}]), /tombstone/)
})

test('fifty interleaved edits and deletes converge after serialization and stale replay', () => {
  const left = [], right = []
  for (let i = 0; i < 50; i++) {
    left.push({...edit('a'+i, 'a', '100:1', '记录'+i), entityId:String(i)})
    right.push({...edit('b'+i, 'b', '101:0', i % 2 ? '新版'+i : null), entityId:String(i)})
  }
  const first = mergeCrdtOps(left, right)
  const second = mergeCrdtOps(right.toReversed(), left.toReversed())
  assert.deepEqual(first.winners, second.winners)
  assert.deepEqual(first.entities, second.entities)
  assert.equal(first.conflicts.length, 25)
  const replay = mergeCrdtOps(JSON.parse(JSON.stringify(first.winners)), left)
  assert.equal(Object.keys(replay.entities).length, 50)
  for (let i = 0; i < 50; i++) {
    const record = replay.entities['assistant_config::' + i]
    if (i % 2) assert.equal(record.fields.tone.value, '新版'+i)
    else {
      assert.equal(record.fields.tone, undefined)
      assert.equal(record.tombstones.tone, '101:0:b')
    }
  }
})

test('pass^k uses a common trial count and rejects missing trials, including sparse arrays', () => {
  const ok = {passed:true}
  const trialsByCase = [
    {caseId:'full', trials:[ok, ok, ok]},
    {caseId:'short', trials:[ok]},
    {caseId:'hole', trials:[ok, , ok]}
  ]
  const gate = evaluateReleaseGate({trialsByCase})
  assert.equal(gate.kTrials, 3)
  assert.equal(gate.passAt1, 1)
  assert.equal(gate.passPowK, 0.3333)
  assert.equal(gate.incompleteCells, 2)
  assert.equal(gate.gateStatus, 'rejected_incomplete')
  const relaxed = evaluateReleaseGate({trialsByCase, requireCompleteTelemetry:false, baselinePassPowK:1})
  assert.equal(relaxed.passPowK, 0.3333)
  assert.equal(relaxed.gateStatus, 'failed_regression')
})

test('an errored trial is a failure even when it carries a stale passed flag', () => {
  const trialsByCase = [
    {caseId:'error', trials:[{passed:true, errored:true}, {passed:true}]},
    {caseId:'valid', trials:[{passed:true}, {passed:true}]}
  ]
  const result = evaluateReleaseGate({trialsByCase, baselinePassPowK:1, maxErrorRate:0.25})
  assert.equal(result.passAt1, 0.5)
  assert.equal(result.passPowK, 0.5)
  assert.equal(result.errorRate, 0.25)
  assert.equal(result.gateStatus, 'failed_regression')
  assert.equal(evaluateReleaseGate({trialsByCase}).gateStatus, 'failed_error_budget')
})

test('invalid trial flags, duplicate cases and non-finite thresholds cannot approve a release', () => {
  for (const bad of [{passed:'false'}, {}, null, {passed:true, errored:'false'}]) {
    const result = evaluateReleaseGate({trialsByCase:[{caseId:'bad', trials:[bad]}]})
    assert.equal(result.gateStatus, 'rejected_incomplete')
    assert.equal(result.passPowK, 0)
    assert.equal(result.passAt1, 0)
  }
  const c = {caseId:'one', trials:[{passed:true}]}
  assert.throws(() => evaluateReleaseGate({trialsByCase:[c,c]}), /caseId/)
  for (const options of [{maxDrop:NaN}, {baselinePassPowK:Infinity}, {maxErrorRate:1.5}]) {
    assert.throws(() => evaluateReleaseGate({trialsByCase:[c], ...options}))
  }
})

test('an allowed two-point change at the exact decimal threshold passes', () => {
  const trialsByCase = Array.from({length:25}, (_,i) => ({caseId:String(i), trials:[{passed:i < 22}]}))
  const result = evaluateReleaseGate({trialsByCase, baselinePassPowK:0.90, maxDrop:0.02})
  assert.equal(result.passPowK, 0.88)
  assert.equal(result.approved, true)
  assert.equal(evaluateReleaseGate({trialsByCase, baselinePassPowK:0.9001, maxDrop:0.02}).approved, false)
})

test('missing labels or one-class samples cannot establish perfect calibration', () => {
  const pairVerdicts = [{pairId:'p', forward:'A', swapped:'A'}]
  for (const labels of [[1, null, 0], [1, , 0], ['yes', ' ', 'no'], [1, 1]]) {
    const result = auditJudgeCalibration({humanLabels:labels, judgeLabels:labels, pairVerdicts})
    assert.equal(result.calibratedOk, false)
    assert.equal(result.cohenKappa, null)
    assert.equal(result.calibrationStatus, 'unverified')
  }
  const valid = auditJudgeCalibration({humanLabels:[1,0], judgeLabels:[1,0], pairVerdicts})
  assert.equal(valid.cohenKappa, 1)
  assert.equal(valid.calibratedOk, true)
  assert.equal(valid.calibrationStatus, 'passed')
  assert.equal(computeCohenKappa([1,'1'], ['1',1]), -1)
  assert.throws(() => computeCohenKappa([NaN,1], [0,1]))
})

test('unknown verdicts and duplicate pairs cannot pass the position bias check', () => {
  for (const verdict of ['win', undefined, 0, false]) {
    assert.throws(() => evaluatePairwiseWithSwapGuard([{pairId:'a', forward:verdict, swapped:verdict}]))
  }
  const pair = {pairId:'a', forward:'tie', swapped:'tie'}
  assert.throws(() => evaluatePairwiseWithSwapGuard([pair, pair]))
  assert.throws(() => evaluatePairwiseWithSwapGuard([pair], {maxPositionFlipRate:NaN}))
})
