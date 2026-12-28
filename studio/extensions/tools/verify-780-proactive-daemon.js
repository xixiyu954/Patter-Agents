"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  canonicalizePayloadHash,
  createIdempotencyGate,
  computeBackoffMs,
  reconcileMisfiresOnResume
} = require("../out/main/p621/triggerScheduler780");
const {
  createPowerLifecycleGuard,
  evaluateBackgroundExecution,
  routeProactiveBriefing
} = require("../out/main/p621/proactiveGuard780");

function run() {
  let pass = 0;

  // 1. All 16 schemas (05 through 99d-proactive-daemon) pass real applyP621Schemas in strict order
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 16, `Expected >=16 schemas, got ${applied.length}`);
  const idx99c = applied.indexOf("p621.99c-local-graph-rag");
  const idx99d = applied.indexOf("p621.99d-proactive-daemon");
  assert.ok(idx99c >= 0 && idx99d > idx99c, "99d-proactive-daemon must apply strictly after 99c-local-graph-rag");
  pass++;

  // 2. Canonical JSON hash is key-order invariant; idempotency gate blocks duplicate webhook retries within TTL
  const h1 = canonicalizePayloadHash({ b: 2, a: { y: 9, x: 1 } });
  const h2 = canonicalizePayloadHash({ a: { x: 1, y: 9 }, b: 2 });
  assert.strictEqual(h1, h2, "Reordered webhook JSON keys must yield identical hash");

  const gate = createIdempotencyGate({ ttlMs: 60000 });
  const first = gate.claim(null, { event: "pr_opened", id: 42 }, 1000);
  assert.strictEqual(first.allowed, true);
  const dup = gate.claim(null, { id: 42, event: "pr_opened" }, 5000);
  assert.strictEqual(dup.allowed, false);
  assert.strictEqual(dup.reason, "duplicate_within_ttl");
  const afterTtl = gate.claim(null, { id: 42, event: "pr_opened" }, 62000);
  assert.strictEqual(afterTtl.allowed, true);
  pass++;

  // 3. Exponential backoff doubles cleanly, respects cap and bounded jitter
  const b0 = computeBackoffMs(0, { baseMs: 1000, maxMs: 10000, jitterRatio: 0.2, randFn: () => 0.5 });
  const b2 = computeBackoffMs(2, { baseMs: 1000, maxMs: 10000, jitterRatio: 0.2, randFn: () => 0.5 });
  const bCap = computeBackoffMs(10, { baseMs: 1000, maxMs: 10000, jitterRatio: 0.2, randFn: () => 0.9 });
  assert.strictEqual(b0, 1100);
  assert.strictEqual(b2, 4400);
  assert.strictEqual(bCap, 10000);
  pass++;

  // 4. Laptop wake-from-sleep misfire reconciler prevents thundering herd
  const actions = reconcileMisfiresOnResume(
    [
      { triggerId: "t_coalesce", enabled: true, intervalMs: 60000, nextFireAt: 100000, misfirePolicy: "coalesce_once" },
      { triggerId: "t_skip", enabled: true, intervalMs: 60000, nextFireAt: 100000, misfirePolicy: "skip_missed" },
      { triggerId: "t_capped", enabled: true, intervalMs: 60000, nextFireAt: 100000, misfirePolicy: "fire_all_capped" }
    ],
    { suspendedAtMs: 90000, resumedAtMs: 700000 }
  );
  assert.strictEqual(actions.find(a => a.triggerId === "t_coalesce").firesToRun, 1);
  assert.strictEqual(actions.find(a => a.triggerId === "t_skip").firesToRun, 0);
  assert.strictEqual(actions.find(a => a.triggerId === "t_capped").firesToRun, 3);
  pass++;

  // 5. Electron powerMonitor lifecycle guard blocks pre-ready attach (Electron #40694)
  const powerGuard = createPowerLifecycleGuard();
  assert.throws(() => powerGuard.attachPowerMonitor({ on: () => {} }), /app\.whenReady/i);
  powerGuard.markAppReady();
  const attached = powerGuard.attachPowerMonitor({ on: () => {} });
  assert.strictEqual(attached.attached, true);
  pass++;

  // 6. Background execution guardrails enforce permission TTL, screen lock GUI block, battery throttle & budget
  const baseTrig = {
    triggerId: "hb_1",
    enabled: true,
    permissionExpiresAt: 50000,
    requiresGui: true,
    heavyTask: true,
    maxDailyRuns: 10,
    dailyBudgetUsd: 2.0
  };
  assert.strictEqual(evaluateBackgroundExecution(baseTrig, { nowMs: 60000 }).reason, "permission_ttl_expired");
  assert.strictEqual(evaluateBackgroundExecution(baseTrig, { nowMs: 40000, screenLocked: true }).reason, "gui_blocked_while_screen_locked");
  assert.strictEqual(evaluateBackgroundExecution(baseTrig, { nowMs: 40000, onBattery: true }).reason, "power_or_thermal_throttle");
  assert.strictEqual(evaluateBackgroundExecution(baseTrig, { nowMs: 40000, spendTodayUsd: 2.0 }).reason, "daily_budget_exhausted");
  assert.strictEqual(evaluateBackgroundExecution(baseTrig, { nowMs: 40000, spendTodayUsd: 0.5 }).allowed, true);
  pass++;

  // 7. Quiet-hours briefing router defers normal briefings at 2 AM while allowing urgent alerts through
  const nightNormal = routeProactiveBriefing({ briefingId: "br_1", priority: "normal" }, { localHour: 2, quietStartHour: 23, quietEndHour: 7 });
  assert.strictEqual(nightNormal.deliverNow, false);
  assert.strictEqual(nightNormal.deferredQuietHours, true);

  const nightUrgent = routeProactiveBriefing({ briefingId: "br_2", priority: "urgent" }, { localHour: 2, quietStartHour: 23, quietEndHour: 7 });
  assert.strictEqual(nightUrgent.deliverNow, true);
  assert.strictEqual(nightUrgent.reason, "urgent_bypass_quiet_hours");
  pass++;

  console.log(`verify-780-proactive-daemon: ALL ${pass}/7 PASSED`);
}

run();
