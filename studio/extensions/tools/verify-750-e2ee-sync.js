"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  generateMasterKey,
  wrapMasterKey,
  unwrapMasterKey,
  createRecordEncryptor,
  isSyncEligible
} = require("../out/main/p621/e2eeCrypto750");
const {
  compareHlc,
  createHlcClock,
  mergeCrdtOps,
  buildEncryptedDeltaBundle,
  applyEncryptedDeltaBundle,
  createResumeHandoff,
  validateResumeHandoff
} = require("../out/main/p621/crdtSyncEngine750");

function run() {
  let pass = 0;

  // 1. All 13 schemas (05 through 99a-e2ee-sync) pass real applyP621Schemas in strict order
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 13, `Expected >=13 schemas, got ${applied.length}`);
  const idx99 = applied.indexOf("p621.99-voice-companion");
  const idx99a = applied.indexOf("p621.99a-e2ee-sync");
  assert.ok(idx99 >= 0 && idx99a > idx99, "99a-e2ee-sync must apply strictly after 99-voice-companion");
  pass++;

  // 2. AES-256-GCM Master Key wrap/unwrap + per-record HKDF + AAD tamper detection + IV uniqueness
  const masterKey = generateMasterKey();
  const wrapped = wrapMasterKey(masterKey, "Patter-Strong-Pass-2026!", { iterations: 20000 });
  const unwrapped = unwrapMasterKey(wrapped, "Patter-Strong-Pass-2026!");
  assert.ok(masterKey.equals(unwrapped), "Unwrapped master key must match original");
  assert.throws(() => unwrapMasterKey(wrapped, "Wrong-Passphrase-999"), /Unsupported state|unable to authenticate/i);

  const enc = createRecordEncryptor(masterKey);
  const env1 = enc.encryptPayload({ text: "双层记忆密文" }, {
    entityType: "memory_entry",
    entityId: "mem_01",
    fieldKey: "content",
    hlc: "000176639000000:000000:devA",
    deviceId: "devA"
  });
  const env2 = enc.encryptPayload({ text: "双层记忆密文" }, {
    entityType: "memory_entry",
    entityId: "mem_01",
    fieldKey: "content",
    hlc: "000176639000001:000000:devA",
    deviceId: "devA"
  });
  assert.notStrictEqual(env1.ivB64, env2.ivB64, "Each encryption must use a fresh 96-bit IV");
  assert.strictEqual(enc.getNonceCount(), 2);

  const dec = enc.decryptPayload(env1, { entityType: "memory_entry", entityId: "mem_01", fieldKey: "content" });
  assert.strictEqual(dec.text, "双层记忆密文");

  // Tamper AAD entityId -> must fail loudly
  const tamperedAad = { ...env1, aadJson: env1.aadJson.replace("mem_01", "mem_99") };
  assert.throws(() => enc.decryptPayload(tamperedAad), /Unsupported state|unable to authenticate/i);
  pass++;

  // 3. HLC monotonic tick, remote receive advance, and excessive clock-drift rejection
  let fakeNow = 1766390000000;
  const clkA = createHlcClock("devA", { nowFn: () => fakeNow, maxDriftMs: 60000 });
  const t1 = clkA.tick();
  const t2 = clkA.tick();
  assert.strictEqual(compareHlc(t1, t2), -1);

  const remoteFutureOk = `${String(fakeNow + 10000).padStart(15, "0")}:000002:devB`;
  const t3 = clkA.receive(remoteFutureOk);
  assert.strictEqual(compareHlc(remoteFutureOk, t3), -1);

  const remoteDriftTooFar = `${String(fakeNow + 120000).padStart(15, "0")}:000000:devBad`;
  assert.throws(() => clkA.receive(remoteDriftTooFar), /drift exceeds limit/i);
  pass++;

  // 4. Per-field CRDT lossless merge + tombstone deletion prevents stale-edit resurrection
  const opTitleA = {
    opId: "op1", entityType: "workflow_dsl", entityId: "wf_1", fieldKey: "title",
    hlc: "000176639000100:000000:devA", deviceId: "devA", tombstone: false, value: "研报流水线 v2"
  };
  const opStatusB = {
    opId: "op2", entityType: "workflow_dsl", entityId: "wf_1", fieldKey: "status",
    hlc: "000176639000105:000000:devB", deviceId: "devB", tombstone: false, value: "published"
  };
  const opDeleteNote = {
    opId: "op3", entityType: "memory_entry", entityId: "mem_del", fieldKey: "body",
    hlc: "000176639000200:000000:devA", deviceId: "devA", tombstone: true, value: null
  };
  const opStaleEdit = {
    opId: "op4", entityType: "memory_entry", entityId: "mem_del", fieldKey: "body",
    hlc: "000176639000150:000000:devB", deviceId: "devB", tombstone: false, value: "stale text"
  };

  const mergedAB = mergeCrdtOps([opTitleA, opDeleteNote], [opStatusB, opStaleEdit]);
  const mergedBA = mergeCrdtOps([opStatusB, opStaleEdit], [opTitleA, opDeleteNote]);
  assert.strictEqual(mergedAB.entities["workflow_dsl::wf_1"].fields.title.value, "研报流水线 v2");
  assert.strictEqual(mergedAB.entities["workflow_dsl::wf_1"].fields.status.value, "published");
  assert.strictEqual(mergedAB.entities["memory_entry::mem_del"].fields.body, undefined, "Stale edit must not resurrect tombstone");
  assert.strictEqual(mergedAB.entities["memory_entry::mem_del"].tombstones.body, opDeleteNote.hlc);
  assert.deepStrictEqual(mergedAB.entities, mergedBA.entities, "CRDT merge must be commutative");
  pass++;

  // 5. Concurrent same-field edit on protected assistant_config surfaces explicit conflict
  const cfgA = {
    opId: "op5", entityType: "assistant_config", entityId: "agent_coder", fieldKey: "systemPrompt",
    hlc: "000176639001000:000000:devA", deviceId: "devA", tombstone: false, value: "严格模式 Prompt A"
  };
  const cfgB = {
    opId: "op6", entityType: "assistant_config", entityId: "agent_coder", fieldKey: "systemPrompt",
    hlc: "000176639001500:000000:devB", deviceId: "devB", tombstone: false, value: "创意模式 Prompt B"
  };
  const conflictRes = mergeCrdtOps([cfgA], [cfgB], { conflictWindowMs: 5000 });
  assert.strictEqual(conflictRes.conflicts.length, 1);
  assert.strictEqual(conflictRes.conflicts[0].resolutionStrategy, "pending_review");
  pass++;

  // 6. Selective sync filter blocks bulky binaries / local traces + revoked device rejection
  const bigRes = isSyncEligible({
    entityType: "memory_entry",
    fieldKey: "blob",
    value: "x".repeat(600000)
  });
  assert.strictEqual(bigRes.eligible, false);
  assert.strictEqual(bigRes.reason, "payload_exceeds_sync_limit");

  const traceRes = isSyncEligible({
    entityType: "task_checkpoint",
    sourcePath: "raw_tool_trace_99.json",
    value: { ok: true }
  });
  assert.strictEqual(traceRes.eligible, false);
  assert.strictEqual(traceRes.reason, "blocked_local_only_artifact");

  const bundleFromRevoked = buildEncryptedDeltaBundle([opTitleA], enc, { sourceDeviceId: "devStolen" });
  const rejected = applyEncryptedDeltaBundle(bundleFromRevoked, enc, { revokedDevices: ["devStolen"] });
  assert.strictEqual(rejected.accepted, false);
  assert.strictEqual(rejected.reason, "source_device_revoked");
  pass++;

  // 7. End-to-end encrypted WebDAV/local delta sync + cross-device checkpoint handoff resume
  const handoff = createResumeHandoff({
    taskId: "task_q4_report",
    sessionId: "sess_88",
    sourceDeviceId: "devA",
    dagWaveIndex: 2,
    completedNodes: ["node_fetch", "node_clean"],
    pendingNodes: ["node_analyze", "node_export"],
    contextSummary: "已完成波次 0–1 数据清洗，待执行波次 2 汇总",
    hlc: t3
  });
  const ckptOp = {
    opId: "op7", entityType: "task_checkpoint", entityId: handoff.checkpointId, fieldKey: "handoff",
    hlc: t3, deviceId: "devA", tombstone: false, value: handoff
  };
  const bundle = buildEncryptedDeltaBundle([ckptOp], enc, { sourceDeviceId: "devA" });
  const encB = createRecordEncryptor(unwrapped);
  const imported = applyEncryptedDeltaBundle(bundle, encB, { revokedDevices: [] });
  assert.strictEqual(imported.accepted, true);
  assert.strictEqual(imported.decryptedOps.length, 1);

  const resumed = validateResumeHandoff(imported.decryptedOps[0].value, "devB");
  assert.strictEqual(resumed.resumable, true);
  assert.strictEqual(resumed.resumedByDeviceId, "devB");
  assert.strictEqual(resumed.resumeAtWave, 2);
  assert.deepStrictEqual(resumed.skipCompletedNodes, ["node_clean", "node_fetch"]);
  assert.deepStrictEqual(resumed.nextPendingNodes, ["node_analyze", "node_export"]);
  pass++;

  console.log(`verify-750-e2ee-sync: ALL ${pass}/7 PASSED`);
}

run();
