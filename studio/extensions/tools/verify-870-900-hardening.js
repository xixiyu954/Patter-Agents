"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { applyP621Schemas } = require("../out/main/db/p621Schema/index");
const { recoverAfterUncleanShutdown, createLongSoakWatchdog } = require("../out/main/p621/walCrashRecovery870");
const { createHlcClock, createSyncConflictStore, detectAndEnqueueConflict } = require("../out/main/p621/physicalDualSync870");
const { createLiveSpeechEngine } = require("../out/main/p621/liveSpeechVad870");
const { sha256Hex, createLiveDispatchGuard } = require("../out/main/p621/liveDispatchGuard880");
const { indexComplexDocument, queryWithProvenance } = require("../out/main/p621/docProvenanceParser880");
const { executeAtomicMigration, inspectJunctionReadOnly } = require("../out/main/p621/safeDataMigration890");
const { FROZEN_IDENTITY, auditMainMergeReadiness } = require("../out/main/p621/mainBranchConvergence890");
const { buildAzureSignConfig, verifyAuthenticodeReport } = require("../out/main/p621/azureSigningPipeline900");
const { isValidUserSignoffToken, runL6GaReleaseGate } = require("../out/main/p621/gaReleaseGate900");

async function run() {
  let pass = 0;

  // 1. Corrupt sentinel + quick_check failure recommends safe mode without destructive rollback
  const tmpDir = process.env.PATTER_LINK_FIXTURE || fs.mkdtempSync(path.join(os.tmpdir(), "patter-hardening-"));
  const dbPath = path.join(tmpDir, "db.sqlite");
  fs.writeFileSync(`${dbPath}.clean-shutdown`, "{corrupt-json");
  const corruptRes = recoverAfterUncleanShutdown({
    db: { exec: () => {}, quickCheck: () => "row 4 missing from index" },
    dbPath,
    pendingIntentStore: { rollbackPending: () => { throw new Error("Must not mutate corrupt DB"); } }
  });
  assert.equal(corruptRes.uncleanShutdown, true);
  assert.equal(corruptRes.safeModeRecommended, true);
  assert.equal(corruptRes.bannerTitle, "需先复核");
  pass++;

  // 2. RSS leak slope & worstGrade tracking in long soak watchdog
  const wd = createLongSoakWatchdog({ windowSize: 4, rssSlopeThresholdMbPerSample: 10 });
  const MB = 1024 * 1024;
  wd.recordSample({ rssBytes: 100 * MB, heapUsedBytes: 50 * MB });
  wd.recordSample({ rssBytes: 120 * MB, heapUsedBytes: 51 * MB });
  wd.recordSample({ rssBytes: 140 * MB, heapUsedBytes: 52 * MB });
  const s4 = wd.recordSample({ rssBytes: 160 * MB, heapUsedBytes: 53 * MB });
  assert.equal(s4.healthGrade, "需关注");
  assert.equal(wd.getReport().worstGrade, "需关注");
  pass++;

  // 3. Deterministic conflictId deduplication on repeated dual-machine scans
  const clock = createHlcClock({ deviceId: "dev-a", nowFn: () => 1700000000000 });
  const h1 = clock.tick();
  const h2 = clock.tick();
  const store = createSyncConflictStore();
  const c1 = detectAndEnqueueConflict({
    store,
    localEntry: { entityId: "doc-9", deviceId: "dev-a", hlc: h1, payload: { v: 1 } },
    remoteEntry: { entityId: "doc-9", deviceId: "dev-b", hlc: h2, payload: { v: 2 } }
  });
  const c2 = detectAndEnqueueConflict({
    store,
    localEntry: { entityId: "doc-9", deviceId: "dev-a", hlc: h1, payload: { v: 1 } },
    remoteEntry: { entityId: "doc-9", deviceId: "dev-b", hlc: h2, payload: { v: 2 } }
  });
  assert.equal(c1.conflictId, c2.conflictId);
  assert.equal(c2.action, "deduplicated");
  assert.equal(store.listPending().length, 1);
  pass++;

  // 4. Bounded VAD segment buffer forces flush under continuous noise (prevents 8h OOM) + safe restart
  const speech = createLiveSpeechEngine({ vadEnergyThreshold: 0.01, maxFramesPerSegment: 3 });
  speech.startSession({ deviceLabel: "Mic 1" });
  const loud = Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.5) * 0.3);
  speech.pushPcmFrame(loud);
  speech.pushPcmFrame(loud);
  const forced = speech.pushPcmFrame(loud);
  assert.ok(forced.committedSegment && forced.committedSegment.reason === "max_duration");
  assert.equal(forced.committedSegment.frameCount, 3);
  // NaN samples never poison RMS calculation
  const nanCheck = speech.pushPcmFrame([NaN, Infinity, -Infinity]);
  assert.equal(Number.isFinite(nanCheck.rms), true);
  pass++;

  // 5. Live dispatch replay / double-spend prevention + plugin verifier exception safety
  const guard = createLiveDispatchGuard({
    dailyCapCents: 200,
    verifyPluginSignature: () => { throw new Error("Ed25519 parse crash"); }
  });
  const grant = guard.issueScopeGrant({ workspaceRoot: "/tmp/ws", allowedTools: ["run"], maxSpendCents: 100 });
  const plan = guard.planDispatch({ taskSummary: "once", targetPaths: ["/tmp/ws/a.txt"], tools: ["run"], estimatedCents: 20 });
  const first = await guard.executeDispatch({ runId: plan.runId, grantId: grant.grantId, executorFn: async () => ({ actualCents: 20 }) });
  assert.equal(first.ok, true);
  const replay = await guard.executeDispatch({ runId: plan.runId, grantId: grant.grantId, executorFn: async () => ({ actualCents: 20 }) });
  assert.equal(replay.ok, false);
  assert.equal(replay.code, "INVALID_STATE_TRANSITION");
  assert.equal(guard.getDailyBudgetStatus().remainingCents, 180);

  const crashPluginPlan = guard.planDispatch({
    taskSummary: "throwing verifier",
    targetPaths: ["/tmp/ws/a.txt"],
    tools: ["run"],
    plugins: [{ id: "bad-sig", permissions: [], declaredPermissionsHash: sha256Hex([]) }],
    estimatedCents: 10
  });
  const blockedThrow = await guard.executeDispatch({
    runId: crashPluginPlan.runId,
    grantId: grant.grantId,
    executorFn: async () => ({ actualCents: 10 })
  });
  assert.equal(blockedThrow.ok, false);
  assert.equal(blockedThrow.code, "PLUGIN_SUPPLY_CHAIN_BLOCKED");
  pass++;

  // 6. Weighted document provenance scoring deduplicates identical hashes & boosts verbatim phrase
  const idx = indexComplexDocument({
    docId: "spec.pdf",
    pages: [
      { pageNumber: 1, text: "系统支持离线语音听写与断电自愈。\n\n系统支持离线语音听写与断电自愈。" },
      { pageNumber: 2, text: "系统仅讨论云端语音。" }
    ]
  });
  const hits = queryWithProvenance({ index: idx, query: "离线语音听写", topK: 5 });
  assert.equal(hits.length, 2); // duplicate paragraph on p.1 deduplicated
  assert.equal(hits[0].pageNumber, 1);
  assert.ok(hits[0].score > hits[1].score);
  pass++;

  // 7. Migration junction target mismatch check + hash-suffixed preview-copy preservation
  const pPrev = path.join(tmpDir, "prev");
  const pProd = path.join(tmpDir, "prod");
  const pOther = path.join(tmpDir, "other");
  const pBack = path.join(tmpDir, "bak");
  const pLink = path.join(tmpDir, "link");
  fs.mkdirSync(pPrev, { recursive: true });
  fs.mkdirSync(pProd, { recursive: true });
  fs.mkdirSync(pOther, { recursive: true });
  if (!process.env.PATTER_LINK_FIXTURE) fs.symlinkSync(pOther, pLink, "dir");
  assert.equal(inspectJunctionReadOnly(pLink, pProd).matchesExpected, false);
  assert.equal(inspectJunctionReadOnly(pLink, pProd).intact, false);

  fs.writeFileSync(path.join(pProd, "a.json"), '{"v":"prod"}');
  fs.writeFileSync(path.join(pProd, "a.json.preview-copy"), '{"v":"older-preview"}');
  fs.writeFileSync(path.join(pPrev, "a.json"), '{"v":"newer-preview"}');
  const mig = executeAtomicMigration({ previewDir: pPrev, prodDir: pProd, backupRootDir: pBack });
  assert.equal(mig.status, "completed");
  assert.equal(mig.conflictsPreserved, 1);
  const prodFiles = fs.readdirSync(pProd);
  assert.ok(prodFiles.some((n) => /^a\.json\.[a-f0-9]{8}\.preview-copy$/.test(n)));
  pass++;

  // 8. Main merge gate catches duplicate schema IDs & GA gate enforces HTTPS, sha256, non-placeholder token, & digest
  const schemas = applyP621Schemas({ exec: () => {} });
  const dupGate = auditMainMergeReadiness({
    identity: FROZEN_IDENTITY,
    schemaIds: [...schemas, schemas[0]],
    touchedFiles: []
  });
  assert.equal(dupGate.readyToMerge, false);
  assert.ok(dupGate.violations.some((v) => v.includes("DUPLICATE")));

  assert.throws(() => buildAzureSignConfig({
    endpoint: "http://insecure.example.com",
    codeSigningAccountName: "acct",
    certificateProfileName: "prof",
    publisherName: "CN=Test"
  }));
  assert.equal(verifyAuthenticodeReport([
    { file: "a.exe", status: "Valid", timestamped: true, digestAlgorithm: "sha1" }
  ]).ok, false);
  assert.equal(isValidUserSignoffToken("placeholder"), false);
  assert.equal(isValidUserSignoffToken("short"), false);
  assert.equal(isValidUserSignoffToken("SIGNOFF-2026-12-22-OK"), true);

  const ga = runL6GaReleaseGate({
    version: "9.0.0",
    schemaIds: schemas,
    authenticodeEntries: [{ file: "Patter-9.0.0-Setup-x64.exe", status: "Valid", timestamped: true, digestAlgorithm: "sha256" }],
    smartAppControlPassed: true
  });
  assert.equal(ga.gaBuildReady, true);
  assert.equal(ga.attestationDigest.length, 64);
  pass++;

  if (!process.env.PATTER_LINK_FIXTURE) fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`verify-870-900-hardening: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
