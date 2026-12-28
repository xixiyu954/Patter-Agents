"use strict";

const crypto = require("node:crypto");

const DEFAULT_MAX_DRIFT_MS = 60 * 1000; // ±60s physical clock drift clamp

function sha256Hex(payload) {
  const normalized = typeof payload === "string" ? payload : JSON.stringify(payload);
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function deterministicConflictId(entityId, localHash, remoteHash) {
  const ordered = [localHash, remoteHash].sort();
  return "cnf_" + sha256Hex(`${entityId}|${ordered[0]}|${ordered[1]}`).slice(0, 24);
}

function formatHlc(physicalMs, logicalCounter, deviceId) {
  const ts = String(Math.max(0, Math.floor(physicalMs))).padStart(15, "0");
  const cnt = String(Math.max(0, Math.floor(logicalCounter))).padStart(6, "0");
  return `${ts}-${cnt}-${deviceId}`;
}

function parseHlc(hlcString) {
  const parts = String(hlcString || "").split("-");
  if (parts.length < 3) {
    throw new TypeError(`Invalid HLC string: ${hlcString}`);
  }
  const physicalMs = Number(parts[0]);
  const logicalCounter = Number(parts[1]);
  const deviceId = parts.slice(2).join("-");
  if (
    !Number.isInteger(physicalMs) || physicalMs < 0 ||
    !Number.isInteger(logicalCounter) || logicalCounter < 0 ||
    !deviceId
  ) {
    throw new TypeError(`Malformed HLC string: ${hlcString}`);
  }
  return { physicalMs, logicalCounter, deviceId };
}

function createHlcClock({ deviceId, nowFn = () => Date.now(), maxDriftMs = DEFAULT_MAX_DRIFT_MS }) {
  if (!deviceId || typeof deviceId !== "string") {
    throw new TypeError("deviceId is required");
  }
  let lastPhysical = 0;
  let counter = 0;

  function tick() {
    const now = Math.max(0, Math.floor(Number(nowFn())));
    if (now > lastPhysical) {
      lastPhysical = now;
      counter = 0;
    } else {
      counter += 1;
    }
    return formatHlc(lastPhysical, counter, deviceId);
  }

  function receive(remoteHlcString) {
    const now = Math.max(0, Math.floor(Number(nowFn())));
    const remote = parseHlc(remoteHlcString);
    const clampedRemoteMs = Math.min(remote.physicalMs, now + maxDriftMs);
    const nextPhysical = Math.max(now, lastPhysical, clampedRemoteMs);

    if (nextPhysical === lastPhysical && nextPhysical === clampedRemoteMs) {
      counter = Math.max(counter, remote.logicalCounter) + 1;
    } else if (nextPhysical === lastPhysical) {
      counter += 1;
    } else if (nextPhysical === clampedRemoteMs) {
      counter = remote.logicalCounter + 1;
    } else {
      counter = 0;
    }
    lastPhysical = nextPhysical;
    return formatHlc(lastPhysical, counter, deviceId);
  }

  return {
    deviceId,
    tick,
    receive,
    current: () => formatHlc(lastPhysical, counter, deviceId)
  };
}

function createSyncConflictStore() {
  const conflicts = new Map();

  return {
    insert(conflict) {
      if (conflicts.has(conflict.conflictId)) {
        return { ...conflicts.get(conflict.conflictId), deduplicated: true };
      }
      conflicts.set(conflict.conflictId, { ...conflict });
      return { ...conflict, deduplicated: false };
    },
    get(conflictId) {
      return conflicts.get(conflictId) || null;
    },
    listPending() {
      return Array.from(conflicts.values()).filter((c) => c.resolution === "pending");
    },
    updateResolution(conflictId, resolution, resolvedAt) {
      const existing = conflicts.get(conflictId);
      if (!existing) return null;
      existing.resolution = resolution;
      existing.resolvedAt = resolvedAt;
      return { ...existing };
    }
  };
}

function detectAndEnqueueConflict({ store, localEntry, remoteEntry }) {
  const localHash = localEntry.sha256 || sha256Hex(localEntry.payload);
  const remoteHash = remoteEntry.sha256 || sha256Hex(remoteEntry.payload);

  if (localHash === remoteHash) {
    return { conflict: false, action: "noop" };
  }

  if (remoteEntry.parentSha256 === localHash && remoteEntry.hlc > localEntry.hlc) {
    return { conflict: false, action: "fast_forward", winner: remoteEntry };
  }

  if (localEntry.parentSha256 === remoteHash && localEntry.hlc > remoteEntry.hlc) {
    return { conflict: false, action: "keep_local_ahead", winner: localEntry };
  }

  const conflictId = deterministicConflictId(localEntry.entityId, localHash, remoteHash);
  const existing = store.get(conflictId);
  if (existing) {
    return {
      conflict: true,
      action: "deduplicated",
      conflictId,
      deduplicated: true,
      record: existing
    };
  }

  const conflict = {
    conflictId,
    entityType: localEntry.entityType || "note",
    entityId: localEntry.entityId,
    localDeviceId: localEntry.deviceId,
    remoteDeviceId: remoteEntry.deviceId,
    localHlc: localEntry.hlc,
    remoteHlc: remoteEntry.hlc,
    localSha256: localHash,
    remoteSha256: remoteHash,
    localSnapshotJson: JSON.stringify(localEntry.payload),
    remoteSnapshotJson: JSON.stringify(remoteEntry.payload),
    resolution: "pending",
    detectedAt: new Date().toISOString(),
    resolvedAt: null
  };

  store.insert(conflict);
  return { conflict: true, action: "enqueued", conflictId, deduplicated: false, record: conflict };
}

function resolveConflict({ store, conflictId, resolution, clock }) {
  const allowed = new Set(["keep_local", "keep_remote", "keep_both"]);
  if (!allowed.has(resolution)) {
    throw new TypeError(`Unsupported conflict resolution: ${resolution}`);
  }
  const existing = store.get(conflictId);
  if (!existing) {
    throw new Error(`Conflict not found: ${conflictId}`);
  }
  if (existing.resolution !== "pending") {
    return {
      idempotentReplay: true,
      conflictId,
      resolution: existing.resolution,
      resolvedAt: existing.resolvedAt
    };
  }

  const localPayload = JSON.parse(existing.localSnapshotJson);
  const remotePayload = JSON.parse(existing.remoteSnapshotJson);
  const resolvedAt = new Date().toISOString();
  const updated = store.updateResolution(conflictId, resolution, resolvedAt);
  const nextHlc = clock ? clock.receive(existing.remoteHlc) : existing.localHlc;

  let materialized;
  if (resolution === "keep_local") {
    materialized = [{ entityId: existing.entityId, payload: localPayload, hlc: nextHlc }];
  } else if (resolution === "keep_remote") {
    materialized = [{ entityId: existing.entityId, payload: remotePayload, hlc: nextHlc }];
  } else {
    materialized = [
      { entityId: existing.entityId, payload: localPayload, hlc: nextHlc },
      {
        entityId: `${existing.entityId}__conflict_${existing.remoteDeviceId}`,
        payload: remotePayload,
        hlc: nextHlc
      }
    ];
  }

  return {
    idempotentReplay: false,
    conflictId: updated.conflictId,
    resolution: updated.resolution,
    resolvedAt: updated.resolvedAt,
    watermarkHlc: nextHlc,
    materialized
  };
}

module.exports = {
  DEFAULT_MAX_DRIFT_MS,
  sha256Hex,
  deterministicConflictId,
  formatHlc,
  parseHlc,
  createHlcClock,
  createSyncConflictStore,
  detectAndEnqueueConflict,
  resolveConflict
};
