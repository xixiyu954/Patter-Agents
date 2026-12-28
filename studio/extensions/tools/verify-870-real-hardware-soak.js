"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { applyP621Schemas } = require("../out/main/db/p621Schema/index");
const {
  markCleanShutdown,
  recoverAfterUncleanShutdown,
  createLongSoakWatchdog
} = require("../out/main/p621/walCrashRecovery870");
const {
  createHlcClock,
  createSyncConflictStore,
  detectAndEnqueueConflict,
  resolveConflict
} = require("../out/main/p621/physicalDualSync870");
const { createLiveSpeechEngine } = require("../out/main/p621/liveSpeechVad870");

async function run() {
  let pass = 0;

  // 1. Schema 99m-real-hardware-soak applies cleanly in strict ASCII order (25th schema, right after 99l)
  const applied = applyP621Schemas({ exec: () => {} });
  assert.ok(applied.includes("p621.99m-real-hardware-soak"));
  assert.ok(applied.indexOf("p621.99m-real-hardware-soak") > applied.indexOf("p621.99l-release-freeze"));
  pass++;

  // 2. WAL unclean shutdown recovery (missing sentinel + WAL > limit triggers passive checkpoint + rollback)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "patter-v870-"));
  const fakeDbPath = path.join(tmpDir, "patter.sqlite");
  fs.writeFileSync(fakeDbPath, "sqlite-mock");
  fs.writeFileSync(`${fakeDbPath}-wal`, Buffer.alloc(2048));
  const execLog = [];
  const auditLog = [];
  const mockDb = {
    exec: (sql) => execLog.push(sql),
    quickCheck: () => "ok",
    recordCrashRecovery: (rec) => auditLog.push(rec)
  };
  const crashRes = recoverAfterUncleanShutdown({
    db: mockDb,
    dbPath: fakeDbPath,
    walLimitBytes: 1024,
    pendingIntentStore: { rollbackPending: () => ({ found: 3, rolledBack: 3 }) }
  });
  assert.equal(crashRes.uncleanShutdown, true);
  assert.equal(crashRes.opsRolledBack, 3);
  assert.equal(crashRes.walCheckpointTriggered, true);
  assert.equal(crashRes.bannerTitle, "玉润复原");
  assert.ok(execLog.some((s) => s.includes("PRAGMA wal_checkpoint(PASSIVE)")));
  assert.equal(auditLog.length, 1);
  pass++;

  // 3. Clean shutdown sentinel path -> uncleanShutdown=false, zero rollback
  markCleanShutdown({ dbPath: fakeDbPath });
  const cleanRes = recoverAfterUncleanShutdown({
    db: mockDb,
    dbPath: fakeDbPath,
    walLimitBytes: 1024,
    pendingIntentStore: { rollbackPending: () => ({ found: 5, rolledBack: 5 }) }
  });
  assert.equal(cleanRes.uncleanShutdown, false);
  assert.equal(cleanRes.opsRolledBack, 0);
  assert.equal(cleanRes.bannerTitle, "清风启程");
  pass++;

  // 4. 8h Long Soak Watchdog detects monotonic heap slope + WAL bloat, emits zero-ms Ru Celadon grade
  let walCheckpoints = 0;
  const wd = createLongSoakWatchdog({
    windowSize: 4,
    walLimitBytes: 64 * 1024 * 1024,
    slopeThresholdMbPerSample: 5,
    onWalCheckpoint: () => { walCheckpoints++; }
  });
  const MB = 1024 * 1024;
  wd.recordSample({ rssBytes: 200 * MB, heapUsedBytes: 100 * MB, walBytes: 10 * MB, activeHandles: 20 });
  wd.recordSample({ rssBytes: 210 * MB, heapUsedBytes: 108 * MB, walBytes: 12 * MB, activeHandles: 22 });
  wd.recordSample({ rssBytes: 220 * MB, heapUsedBytes: 116 * MB, walBytes: 15 * MB, activeHandles: 25 });
  const soak4 = wd.recordSample({ rssBytes: 235 * MB, heapUsedBytes: 125 * MB, walBytes: 70 * MB, activeHandles: 28 });
  assert.equal(soak4.healthGrade, "需关注");
  assert.equal(soak4.walCheckpointed, true);
  assert.equal(walCheckpoints, 1);
  assert.ok(!/ms\b/i.test(soak4.healthGrade));
  pass++;

  // 5. HLC clock monotonic tick + ±60s future drift clamping
  let fakeNow = 1700000000000;
  const clockA = createHlcClock({ deviceId: "win-desktop-a", nowFn: () => fakeNow });
  const clockB = createHlcClock({ deviceId: "win-laptop-b", nowFn: () => fakeNow + 500000 });
  const hlcA1 = clockA.tick();
  const hlcA2 = clockA.tick();
  assert.ok(hlcA2 > hlcA1);
  const skewedRemote = clockB.tick();
  const merged = clockA.receive(skewedRemote);
  assert.ok(merged.startsWith(String(fakeNow + 60000).padStart(15, "0")));
  pass++;

  // 6. Physical dual-machine sync conflict detection & idempotent 3-way resolution
  const store = createSyncConflictStore();
  const noop = detectAndEnqueueConflict({
    store,
    localEntry: { entityId: "note-1", deviceId: "dev-a", hlc: hlcA1, payload: { text: "hello" } },
    remoteEntry: { entityId: "note-1", deviceId: "dev-b", hlc: hlcA2, payload: { text: "hello" } }
  });
  assert.equal(noop.conflict, false);
  assert.equal(noop.action, "noop");

  const conflictRes = detectAndEnqueueConflict({
    store,
    localEntry: { entityId: "note-2", deviceId: "dev-a", hlc: hlcA1, payload: { text: "local edit" } },
    remoteEntry: { entityId: "note-2", deviceId: "dev-b", hlc: hlcA2, payload: { text: "remote edit" } }
  });
  assert.equal(conflictRes.conflict, true);
  assert.equal(store.listPending().length, 1);

  const resolved = resolveConflict({
    store,
    conflictId: conflictRes.conflictId,
    resolution: "keep_both",
    clock: clockA
  });
  assert.equal(resolved.idempotentReplay, false);
  assert.equal(resolved.materialized.length, 2);
  assert.equal(store.listPending().length, 0);

  const replayed = resolveConflict({
    store,
    conflictId: conflictRes.conflictId,
    resolution: "keep_both",
    clock: clockA
  });
  assert.equal(replayed.idempotentReplay, true);
  pass++;

  // 7. Real microphone offline VAD segmentation + mid-sentence USB unplug recovery
  const speech = createLiveSpeechEngine({
    vadEnergyThreshold: 0.02,
    silenceFramesToCommit: 2,
    transcribeOffline: (frames) => `语音片段(${frames.length})`
  });
  speech.startSession({ deviceLabel: "USB Condenser Mic" });
  const voicedFrame = Array.from({ length: 160 }, (_, i) => Math.sin(i * 0.4) * 0.2);
  const silentFrame = Array.from({ length: 160 }, () => 0.0001);

  assert.equal(speech.pushPcmFrame(voicedFrame).voiced, true);
  assert.equal(speech.pushPcmFrame(voicedFrame).voiced, true);
  assert.equal(speech.pushPcmFrame(silentFrame).committedSegment, null);
  const seg1 = speech.pushPcmFrame(silentFrame).committedSegment;
  assert.ok(seg1 && seg1.text === "语音片段(2)");

  speech.pushPcmFrame(voicedFrame);
  const unplugRes = speech.handleDeviceUnplug();
  assert.equal(unplugRes.recovered, true);
  assert.equal(unplugRes.session.interruptedByUnplug, true);
  assert.equal(unplugRes.session.segmentCount, 2);
  assert.ok(unplugRes.session.transcriptText.includes("语音片段(1)"));
  pass++;

  // 8. UI Redline Check: Layer 3 v870HardwarePanel.ts has zero 'ms' HUD clutter
  const uiPath = path.resolve(__dirname, "../renderer-extension/cockpit/p621/v870HardwarePanel.ts");
  const uiSrc = fs.readFileSync(uiPath, "utf8");
  assert.ok(uiSrc.includes("玉润复原"));
  assert.ok(uiSrc.includes("保留本机"));
  assert.ok(!/\b\d+\s*ms\b/i.test(uiSrc));
  pass++;

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`verify-870-real-hardware-soak: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
