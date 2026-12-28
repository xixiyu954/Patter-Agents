"use strict";

const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const { isSyncEligible } = require("./e2eeCrypto750");

const DEFAULT_MAX_DRIFT_MS = 60000;
const DEFAULT_CONFLICT_WINDOW_MS = 5000;

const CONFLICT_PROTECTED_ENTITIES = new Set([
  "task_checkpoint",
  "assistant_config"
]);

function formatHlc(hlc) {
  const wallStr = String(hlc.wallMs).padStart(15, "0");
  const cntStr = String(hlc.counter).padStart(6, "0");
  return `${wallStr}:${cntStr}:${hlc.deviceId}`;
}

function parseHlc(hlcStr) {
  const parts = String(hlcStr || "").split(":");
  if (parts.length < 3 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
    throw new TypeError(`Invalid HLC string: ${hlcStr}`);
  }
  const wallMs = Number(parts[0]);
  const counter = Number(parts[1]);
  const deviceId = parts.slice(2).join(":");
  if (!Number.isSafeInteger(wallMs) || !Number.isSafeInteger(counter) || !deviceId) {
    throw new TypeError(`Malformed HLC string: ${hlcStr}`);
  }
  return { wallMs, counter, deviceId };
}

function compareHlc(aStr, bStr) {
  const a = typeof aStr === "string" ? parseHlc(aStr) : aStr;
  const b = typeof bStr === "string" ? parseHlc(bStr) : bStr;
  if (a.wallMs !== b.wallMs) return a.wallMs < b.wallMs ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1;
  return 0;
}

function createHlcClock(deviceId, options = {}) {
  if (!deviceId || typeof deviceId !== "string") {
    throw new TypeError("deviceId is required for HLC clock");
  }
  const maxDriftMs = options.maxDriftMs || DEFAULT_MAX_DRIFT_MS;
  const nowFn = typeof options.nowFn === "function" ? options.nowFn : () => Date.now();
  let state = { wallMs: nowFn(), counter: 0, deviceId };

  function tick() {
    const phys = nowFn();
    if (phys > state.wallMs) {
      state = { wallMs: phys, counter: 0, deviceId };
    } else {
      state = { wallMs: state.wallMs, counter: state.counter + 1, deviceId };
    }
    return formatHlc(state);
  }

  function receive(remoteHlcStr) {
    const remote = parseHlc(remoteHlcStr);
    const phys = nowFn();
    if (remote.wallMs - phys > maxDriftMs) {
      throw new Error(`Remote HLC drift exceeds limit (${remote.wallMs - phys}ms > ${maxDriftMs}ms)`);
    }
    const maxWall = Math.max(phys, state.wallMs, remote.wallMs);
    let nextCounter = 0;
    if (maxWall === state.wallMs && maxWall === remote.wallMs) {
      nextCounter = Math.max(state.counter, remote.counter) + 1;
    } else if (maxWall === state.wallMs) {
      nextCounter = state.counter + 1;
    } else if (maxWall === remote.wallMs) {
      nextCounter = remote.counter + 1;
    }
    state = { wallMs: maxWall, counter: nextCounter, deviceId };
    return formatHlc(state);
  }

  function current() {
    return formatHlc(state);
  }

  return { tick, receive, current };
}

// Physical and logical time take precedence. At equal time, delete beats
// live, then device and operation IDs break ties independently of arrival.
function compareEdits(a, b) {
  return a.clock.wallMs - b.clock.wallMs ||
    a.clock.counter - b.clock.counter ||
    Number(Boolean(a.op.tombstone)) - Number(Boolean(b.op.tombstone)) ||
    compareHlc(a.clock, b.clock) ||
    (a.op.opId < b.op.opId ? -1 : a.op.opId > b.op.opId ? 1 : 0);
}

function mergeCrdtOps(localOps, remoteOps, options = {}) {
  const conflictWindowMs = options.conflictWindowMs ?? DEFAULT_CONFLICT_WINDOW_MS;
  const replay = new Map();
  const byField = new Map();
  const winners = [];
  const conflicts = [];

  // Collapse replays and superseded operations before deciding which edits
  // still need review. Otherwise a stale replay creates another conflict.
  for (const [ops, local] of [[localOps, true], [remoteOps, false]]) {
    for (const op of ops || []) {
      if (!op || typeof op.opId !== "string" || !op.opId) throw new TypeError("Missing opId");
      if (replay.has(op.opId)) {
        if (!isDeepStrictEqual(replay.get(op.opId), op)) throw new TypeError("Conflicting opId");
        continue;
      }
      const clock = parseHlc(op.hlc);
      if (clock.deviceId !== op.deviceId) throw new TypeError("Invalid HLC for operation");
      if (![undefined, false, true, 0, 1].includes(op.tombstone)) {
        throw new TypeError("Invalid tombstone flag");
      }
      replay.set(op.opId, op);
      const key = JSON.stringify([op.entityType, op.entityId, op.fieldKey]);
      if (!byField.has(key)) byField.set(key, new Map());
      const devices = byField.get(key);
      const candidate = { op, clock, local };
      const previous = devices.get(op.deviceId);
      if (!previous || compareEdits(candidate, previous) > 0) devices.set(op.deviceId, candidate);
    }
  }

  for (const key of [...byField.keys()].sort()) {
    const contenders = [...byField.get(key).values()].sort(compareEdits);
    const winner = contenders.pop();
    const { op } = winner;
    winners.push(op);
    if (op.tombstone || !CONFLICT_PROTECTED_ENTITIES.has(op.entityType)) continue;
    for (const other of contenders) {
      if (other.op.tombstone || winner.clock.wallMs - other.clock.wallMs > conflictWindowMs ||
          isDeepStrictEqual(op.value, other.op.value)) continue;
      const [local, remote] = winner.local && !other.local ? [op, other.op] : [other.op, op];
      conflicts.push({
        entityType: op.entityType,
        entityId: op.entityId,
        fieldKey: op.fieldKey,
        localHlc: local.hlc,
        remoteHlc: remote.hlc,
        localSnapshot: local.value,
        remoteSnapshot: remote.value,
        resolutionStrategy: "pending_review"
      });
    }
  }

  const entities = new Map();
  for (const op of winners) {
    const entKey = `${op.entityType}::${op.entityId}`;
    if (!entities.has(entKey)) {
      entities.set(entKey, {
        entityType: op.entityType,
        entityId: op.entityId,
        fields: {},
        tombstones: {}
      });
    }
    const ent = entities.get(entKey);
    if (op.tombstone) {
      ent.tombstones[op.fieldKey] = op.hlc;
    } else {
      ent.fields[op.fieldKey] = {
        value: op.value,
        hlc: op.hlc,
        deviceId: op.deviceId
      };
    }
  }

  return {
    winners,
    entities: Object.fromEntries(entities.entries()),
    conflicts
  };
}

function buildEncryptedDeltaBundle(ops, encryptor, options = {}) {
  const sourceDeviceId = options.sourceDeviceId;
  if (!sourceDeviceId) {
    throw new TypeError("sourceDeviceId is required");
  }
  const encryptedOps = [];
  const skipped = [];

  for (const op of ops || []) {
    const check = isSyncEligible(op, options);
    if (!check.eligible) {
      skipped.push({ opId: op.opId, reason: check.reason });
      continue;
    }
    const envelope = encryptor.encryptPayload(
      { value: op.value, tombstone: Boolean(op.tombstone) },
      {
        entityType: op.entityType,
        entityId: op.entityId,
        fieldKey: op.fieldKey,
        hlc: op.hlc,
        deviceId: op.deviceId
      }
    );
    encryptedOps.push({
      opId: op.opId,
      entityType: op.entityType,
      entityId: op.entityId,
      fieldKey: op.fieldKey,
      hlc: op.hlc,
      deviceId: op.deviceId,
      tombstone: Boolean(op.tombstone),
      envelope
    });
  }

  const manifestHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(encryptedOps))
    .digest("hex");

  return {
    bundleVersion: 1,
    sourceDeviceId,
    createdAt: Date.now(),
    opCount: encryptedOps.length,
    manifestHash,
    ops: encryptedOps,
    skipped
  };
}

function applyEncryptedDeltaBundle(bundle, encryptor, options = {}) {
  const revokedDevices = new Set(options.revokedDevices || []);
  if (!bundle || !Array.isArray(bundle.ops)) {
    throw new TypeError("Invalid encrypted delta bundle");
  }
  if (revokedDevices.has(bundle.sourceDeviceId)) {
    return {
      accepted: false,
      reason: "source_device_revoked",
      decryptedOps: []
    };
  }
  const computedHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(bundle.ops))
    .digest("hex");
  if (computedHash !== bundle.manifestHash) {
    return {
      accepted: false,
      reason: "manifest_integrity_mismatch",
      decryptedOps: []
    };
  }

  const decryptedOps = [];
  for (const item of bundle.ops) {
    if (revokedDevices.has(item.deviceId)) {
      continue;
    }
    const plain = encryptor.decryptPayload(item.envelope, {
      entityType: item.entityType,
      entityId: item.entityId,
      fieldKey: item.fieldKey
    });
    decryptedOps.push({
      opId: item.opId,
      entityType: item.entityType,
      entityId: item.entityId,
      fieldKey: item.fieldKey,
      hlc: item.hlc,
      deviceId: item.deviceId,
      tombstone: Boolean(plain.tombstone),
      value: plain.value
    });
  }

  return {
    accepted: true,
    decryptedOps
  };
}

function computeCheckpointStateHash(checkpointState) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(checkpointState))
    .digest("hex");
}

function createResumeHandoff(params) {
  const { taskId, sessionId, sourceDeviceId, dagWaveIndex, completedNodes, pendingNodes, contextSummary, hlc } = params;
  const state = {
    taskId,
    sessionId,
    dagWaveIndex,
    completedNodes: [...(completedNodes || [])].sort(),
    pendingNodes: [...(pendingNodes || [])].sort(),
    contextSummary: String(contextSummary || "")
  };
  return {
    checkpointId: `ckpt_${taskId}_w${dagWaveIndex}`,
    sourceDeviceId,
    hlc,
    stateHash: computeCheckpointStateHash(state),
    state
  };
}

function validateResumeHandoff(handoff, targetDeviceId) {
  if (!handoff || !handoff.state || !handoff.stateHash) {
    return { resumable: false, reason: "malformed_handoff" };
  }
  const expectedHash = computeCheckpointStateHash(handoff.state);
  if (expectedHash !== handoff.stateHash) {
    return { resumable: false, reason: "state_hash_corrupted" };
  }
  return {
    resumable: true,
    resumedByDeviceId: targetDeviceId,
    resumeAtWave: handoff.state.dagWaveIndex,
    skipCompletedNodes: handoff.state.completedNodes,
    nextPendingNodes: handoff.state.pendingNodes
  };
}

module.exports = {
  DEFAULT_MAX_DRIFT_MS,
  DEFAULT_CONFLICT_WINDOW_MS,
  CONFLICT_PROTECTED_ENTITIES,
  formatHlc,
  parseHlc,
  compareHlc,
  createHlcClock,
  mergeCrdtOps,
  buildEncryptedDeltaBundle,
  applyEncryptedDeltaBundle,
  computeCheckpointStateHash,
  createResumeHandoff,
  validateResumeHandoff
};
