"use strict";

const assert = require("node:assert/strict");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const { checkNodeRuntimeSecurityFloor, createChaosFaultInjector } = require("../out/main/p621/chaosFaultInjector850");
const { createMemorySoakWatchdog } = require("../out/main/p621/memorySoakWatchdog850");

async function run() {
  let pass = 0;

  // 1. Schema 99k applies cleanly
  const { applied } = auditSchemas();
  assert.ok(applied.includes("p621.99k-chaos-soak-guard"));
  pass++;

  // 2. Node.js 2026-10-21 security baseline check
  assert.equal(checkNodeRuntimeSecurityFloor("v24.22.1").ok, true);
  assert.equal(checkNodeRuntimeSecurityFloor("v22.23.4").ok, true);
  assert.equal(checkNodeRuntimeSecurityFloor("v20.20.2").status, "eol");
  assert.equal(checkNodeRuntimeSecurityFloor("v22.10.0").status, "vulnerable");
  pass++;

  // 3. Chaos fault injector recovers transient faults via retry
  const chaos = createChaosFaultInjector([
    { attempt: 1, fault: "timeout" },
    { attempt: 2, fault: "rate_limit" }
  ]);
  const res = await chaos.runWithChaos(async (n) => `recovered_on_${n}`, { maxRetries: 3 });
  assert.equal(res.ok, true);
  assert.equal(res.injected, 2);
  assert.equal(res.value, "recovered_on_3");
  pass++;

  // 4. Memory soak watchdog detects monotonic heap leak & invokes self-healing callbacks
  const wd = createMemorySoakWatchdog({ windowSize: 4, maxHeapMb: 500, leakSlopeThresholdMb: 20 });
  let evicted = 0;
  wd.registerHealer("evict_semantic_cache", () => { evicted++; });

  wd.recordSample({ heapUsedMb: 100, rssMb: 200 });
  wd.recordSample({ heapUsedMb: 110, rssMb: 210 });
  wd.recordSample({ heapUsedMb: 120, rssMb: 220 });
  const r4 = wd.recordSample({ heapUsedMb: 135, rssMb: 240 });
  assert.equal(r4.leakSuspected, true);
  assert.equal(evicted, 1);
  assert.deepEqual(r4.healedActions, ["evict_semantic_cache"]);
  pass++;

  console.log(`verify-850-chaos-soak: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
