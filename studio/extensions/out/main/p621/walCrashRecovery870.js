"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_WAL_LIMIT_BYTES = 64 * 1024 * 1024; // 64 MB

/**
 * Atomically writes the clean-shutdown sentinel marker on graceful app exit
 * (temp file + rename avoids half-written sentinels during sudden power loss).
 */
function markCleanShutdown({ dbPath }) {
  if (!dbPath || typeof dbPath !== "string") {
    throw new TypeError("dbPath is required");
  }
  const markerPath = `${dbPath}.clean-shutdown`;
  const tmpPath = `${markerPath}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  fs.writeFileSync(tmpPath, JSON.stringify({ closedAt: new Date().toISOString() }), "utf8");
  fs.renameSync(tmpPath, markerPath);
  return markerPath;
}

/**
 * Runs on cold boot before normal Studio/agent traffic:
 * 1. Enforces WAL + synchronous=FULL + wal_autocheckpoint=1000
 * 2. Detects unclean shutdown (power loss / SIGKILL / taskkill /F) via missing/corrupt sentinel
 * 3. Runs PRAGMA quick_check (flags safeModeRecommended if not 'ok')
 * 4. Rolls back pending intent operations and triggers passive WAL checkpoint if WAL > limit
 * 5. Records an immutable crash recovery audit entry
 */
function recoverAfterUncleanShutdown({
  db,
  dbPath,
  bootSessionId = crypto.randomUUID(),
  walLimitBytes = DEFAULT_WAL_LIMIT_BYTES,
  firstBoot = false,
  pendingIntentStore = null
}) {
  if (!db || typeof db.exec !== "function") {
    throw new TypeError("Valid sqlite db handle with exec() is required");
  }

  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=1000;");

  let quickCheck = "ok";
  if (typeof db.quickCheck === "function") {
    quickCheck = String(db.quickCheck());
  } else if (typeof db.prepare === "function") {
    try {
      const row = db.prepare("PRAGMA quick_check").get();
      if (row && typeof row === "object") {
        quickCheck = String(Object.values(row)[0] || "ok");
      }
    } catch (_) {
      quickCheck = "error";
    }
  }

  const markerPath = dbPath ? `${dbPath}.clean-shutdown` : null;
  let hadValidCleanMarker = false;
  if (markerPath && fs.existsSync(markerPath)) {
    try {
      const raw = fs.readFileSync(markerPath, "utf8");
      const parsed = JSON.parse(raw);
      hadValidCleanMarker = Boolean(parsed && typeof parsed.closedAt === "string" && Number.isFinite(Date.parse(parsed.closedAt)));
    } catch (_) {
      hadValidCleanMarker = false;
    } finally {
      try { fs.unlinkSync(markerPath); } catch (_) { /* ignore */ }
    }
  }
  const unclean = !firstBoot && !hadValidCleanMarker;

  const walPath = dbPath ? `${dbPath}-wal` : null;
  const walSizeBytes = walPath && fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;

  let pendingOpsFound = 0;
  let opsRolledBack = 0;
  let walCheckpointTriggered = false;
  let walSizeAfterBytes = walSizeBytes;
  const safeModeRecommended = quickCheck !== "ok";

  if (unclean && !safeModeRecommended) {
    if (pendingIntentStore && typeof pendingIntentStore.rollbackPending === "function") {
      const r = pendingIntentStore.rollbackPending();
      pendingOpsFound = Number(r.found || 0);
      opsRolledBack = Number(r.rolledBack || 0);
    } else if (typeof db.prepare === "function") {
      // Stop interrupted work without claiming a remote action was undone.
      const changes=db.prepare("UPDATE p880_dispatch_execution_runs SET phase='blocked', block_reason='INTERRUPTED_REVIEW', updated_at=? WHERE phase='executing'").run(new Date().toISOString());
      pendingOpsFound=Number(changes.changes);
    }

    if (walSizeBytes > walLimitBytes) {
      db.exec("PRAGMA wal_checkpoint(PASSIVE);");
      walCheckpointTriggered = true;
      walSizeAfterBytes = walPath && fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;
    }
  }

  const record = {
    id: crypto.randomUUID(),
    bootSessionId,
    uncleanShutdown: unclean,
    quickCheckResult: quickCheck,
    safeModeRecommended,
    pendingOpsFound,
    opsReplayed: 0,
    opsRolledBack,
    walSizeBytes,
    walSizeAfterBytes,
    walCheckpointTriggered,
    bannerTitle: safeModeRecommended ? "需先复核" : (unclean ? "玉润复原" : "清风启程"),
    bannerTone: safeModeRecommended ? "需关注" : (unclean ? "稳定" : "极速"),
    recoveredAt: new Date().toISOString()
  };

  if (typeof db.recordCrashRecovery === "function") {
    db.recordCrashRecovery(record);
  }

  return record;
}

/**
 * Computes Ordinary Least Squares slope (MB per sample) for leak detection.
 */
function computeLinearSlope(values) {
  const n = values.length;
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = Number.isFinite(values[i]) ? values[i] : 0;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

function sanitizeNonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * 8-hour continuous soak watchdog with zero-ms Ru Celadon health grading.
 */
function createLongSoakWatchdog({
  runId = crypto.randomUUID(),
  windowSize = 6,
  walLimitBytes = DEFAULT_WAL_LIMIT_BYTES,
  slopeThresholdMbPerSample = 4.0,
  rssSlopeThresholdMbPerSample = 8.0,
  maxHandleDelta = 80,
  onWalCheckpoint = null
} = {}) {
  const samples = [];
  let totalSamples = 0;
  let totalCheckpoints = 0;
  let worstGrade = "极速";
  const gradeRank = { "极速": 0, "畅通": 1, "稳定": 2, "需关注": 3 };

  function recordSample({
    rssBytes,
    heapUsedBytes,
    externalBytes = 0,
    walBytes = 0,
    activeHandles = 0,
    sampledAt = new Date().toISOString()
  }) {
    const entry = {
      runId,
      sampledAt,
      rssBytes: sanitizeNonNegative(rssBytes),
      heapUsedBytes: sanitizeNonNegative(heapUsedBytes),
      externalBytes: sanitizeNonNegative(externalBytes),
      walBytes: sanitizeNonNegative(walBytes),
      activeHandles: sanitizeNonNegative(activeHandles)
    };
    totalSamples++;
    samples.push(entry);
    if (samples.length > windowSize) {
      samples.shift();
    }

    const heapMbSeries = samples.map((s) => s.heapUsedBytes / (1024 * 1024));
    const rssMbSeries = samples.map((s) => s.rssBytes / (1024 * 1024));
    const slopeMb = Number(computeLinearSlope(heapMbSeries).toFixed(3));
    const rssSlopeMb = Number(computeLinearSlope(rssMbSeries).toFixed(3));
    const handleDelta = samples.length >= 2
      ? samples[samples.length - 1].activeHandles - samples[0].activeHandles
      : 0;

    let walCheckpointed = false;
    if (entry.walBytes > walLimitBytes && typeof onWalCheckpoint === "function") {
      onWalCheckpoint(entry);
      walCheckpointed = true;
      totalCheckpoints++;
    }

    let healthGrade = "极速";
    if (
      slopeMb >= slopeThresholdMbPerSample ||
      rssSlopeMb >= rssSlopeThresholdMbPerSample ||
      handleDelta >= maxHandleDelta ||
      entry.walBytes > walLimitBytes
    ) {
      healthGrade = "需关注";
    } else if (
      slopeMb >= slopeThresholdMbPerSample * 0.5 ||
      rssSlopeMb >= rssSlopeThresholdMbPerSample * 0.5 ||
      handleDelta >= maxHandleDelta * 0.5
    ) {
      healthGrade = "稳定";
    } else if (samples.length >= 2 && slopeMb > 0.5) {
      healthGrade = "畅通";
    }

    if (gradeRank[healthGrade] > gradeRank[worstGrade]) {
      worstGrade = healthGrade;
    }

    return {
      ...entry,
      heapSlopeMbPerSample: slopeMb,
      rssSlopeMbPerSample: rssSlopeMb,
      handleDelta,
      walCheckpointed,
      healthGrade
    };
  }

  function getReport() {
    return {
      runId,
      totalSamples,
      windowSamples: samples.length,
      totalCheckpoints,
      worstGrade
    };
  }

  return {
    runId,
    recordSample,
    getSamples: () => samples.slice(),
    getReport
  };
}

module.exports = {
  DEFAULT_WAL_LIMIT_BYTES,
  markCleanShutdown,
  recoverAfterUncleanShutdown,
  computeLinearSlope,
  createLongSoakWatchdog
};
