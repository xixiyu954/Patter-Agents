"use strict";

const assert = require("assert");
const path = require("node:path");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  SQLITE_TUNING_PRAGMAS,
  tuneAndVerifySqlite,
  createBootProfiler,
  createLazyModuleLoader
} = require("../out/main/p621/perfHealth700");
const { runL3ConvergenceAudit } = require("../out/main/p621/l3Acceptance700");

async function run() {
  let pass = 0;

  // 1. Real p621Schema/index.js applies ALL schemas (05 through 80) without TypeError
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 8, `Expected >=8 schemas, got ${applied.length}`);
  assert.ok(applied.includes("p621.60-memory-store"));
  assert.ok(applied.includes("p621.70-workflows"));
  assert.ok(applied.includes("p621.80-perf-telemetry"));
  pass++;

  // 2. SQLite tuning PRAGMAs and quick_check / failure detection
  const db = new (require("node:sqlite").DatabaseSync)(":memory:");
  try {
    const okRes = tuneAndVerifySqlite(db);
    assert.strictEqual(okRes.appliedCount, SQLITE_TUNING_PRAGMAS.length);
    assert.strictEqual(okRes.integrityOk, true);
    assert.strictEqual(db.prepare("PRAGMA busy_timeout").get().timeout, 5000);
    db.exec("CREATE TABLE test(n INTEGER CHECK(n>0)); PRAGMA ignore_check_constraints=ON;");
    db.exec("INSERT INTO test VALUES(-1); PRAGMA ignore_check_constraints=OFF;");
    assert.strictEqual(tuneAndVerifySqlite(db).integrityOk, false);
  } finally {
    db.close();
  }
  pass++;

  // 3. Boot profiler records stages and evaluates performance budgets
  const profiler = createBootProfiler({ maxBootMs: 5000, maxIdleRssMb: 2048, maxHeapUsedMb: 1024 });
  profiler.mark("init");
  profiler.mark("ready");
  const snap = profiler.snapshot(4);
  assert.strictEqual(snap.marks.length, 2);
  assert.strictEqual(snap.ipcModulesLoaded, 4);
  assert.strictEqual(snap.withinBudget, true);
  pass++;

  // 4. Lazy module loader only instantiates on first get() and caches thereafter
  let calls = 0;
  const lazy = createLazyModuleLoader({
    heavy: () => { calls++; return { ready: true }; },
    unused: () => { throw new Error("should not load"); }
  });
  assert.strictEqual(lazy.isLoaded("heavy"), false);
  assert.strictEqual(lazy.get("heavy").ready, true);
  assert.strictEqual(lazy.get("heavy").ready, true);
  assert.strictEqual(calls, 1);
  assert.strictEqual(lazy.isLoaded("unused"), false);
  pass++;

  // 5. Full-chain L3 convergence audit passes all 4 gates
  const repoRoot = process.env.PATTER_STUDIO_ROOT || path.resolve(__dirname, "..");
  const audit = await runL3ConvergenceAudit({ repoRoot });
  assert.strictEqual(audit.ok, true, `L3 audit failed: ${JSON.stringify(audit.checks)}`);
  assert.strictEqual(audit.passed, 4);
  assert.strictEqual(audit.failed, 0);
  pass++;

  console.log(`verify-700-convergence: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
