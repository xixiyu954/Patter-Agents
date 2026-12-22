"use strict";

const assert = require("node:assert/strict");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  computeRequiredVramMb,
  inspectModelResidency,
  createLocalClusterRegistry
} = require("../out/main/p621/localClusterRegistry810");
const {
  PRIVACY_LEVELS,
  POWER_PROFILES,
  createPowerThermalGuard,
  routeHybridRequest
} = require("../out/main/p621/hybridPowerRouter810");

async function run() {
  let pass = 0;

  // 1. Full 19-schema ASCII chain applies cleanly (05 through 99g)
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 19, `Expected >=19 schemas, got ${applied.length}`);
  assert.ok(applied.includes("p621.99g-local-cluster-hybrid"));
  pass++;

  // 2. Backend VRAM headroom modeling (vLLM > Ollama > llama.cpp) & prewarm planner
  assert.ok(computeRequiredVramMb(8000, "vllm") > computeRequiredVramMb(8000, "ollama"));
  assert.ok(computeRequiredVramMb(8000, "ollama") > computeRequiredVramMb(8000, "llamacpp"));
  const reg = createLocalClusterRegistry();
  reg.registerEndpoint({ endpointId: "gpu-vllm", backendType: "vllm", vramTotalMb: 12000, vramFreeMb: 10500, vramReserveMb: 1000 });
  reg.registerEndpoint({ endpointId: "gpu-llama", backendType: "llamacpp", vramTotalMb: 12000, vramFreeMb: 10500, vramReserveMb: 1000 });
  // 8500MB model: vLLM needs 10625MB (>9500 usable), llama.cpp needs 8925MB (<=9500 usable)
  const prewarm = reg.planPrewarm({ modelName: "qwen2.5:14b-q4", modelSizeMb: 8500 });
  assert.equal(prewarm.action, "prewarm");
  assert.equal(prewarm.endpointId, "gpu-llama");
  pass++;

  // 3. Partial-offload detection (<90% VRAM residency -> evictRecommended + keep_alive: 0)
  const partial = inspectModelResidency({
    endpointId: "gpu-ollama",
    modelName: "llama3:70b",
    sizeMb: 10000,
    vramMb: 7500,
    isWarm: true
  });
  assert.equal(partial.partiallyOffloaded, true);
  assert.equal(partial.evictRecommended, true);
  assert.equal(partial.evictPayload.keep_alive, 0);

  const healthyWarm = inspectModelResidency({
    endpointId: "gpu-ollama",
    modelName: "qwen2.5:7b",
    sizeMb: 5000,
    vramMb: 4800,
    isWarm: true
  });
  assert.equal(healthyWarm.partiallyOffloaded, false);
  pass++;

  // 4. Liveness vs readiness separation (ollama-herd trap)
  const reg2 = createLocalClusterRegistry({ maxInferenceFailures: 2 });
  reg2.registerEndpoint({ endpointId: "local-ollama", backendType: "ollama", vramTotalMb: 16000, vramFreeMb: 14000 });
  reg2.recordInferenceOutcome("local-ollama", { ok: false, error: "timeout" });
  reg2.recordInferenceOutcome("local-ollama", { ok: false, error: "timeout" });
  // Fast /api/ps probe succeeds, but endpoint MUST stay degraded until real inference succeeds
  const afterProbe = reg2.recordProbeResult("local-ollama", { ok: true, vramFreeMb: 14000 });
  assert.equal(afterProbe.status, "degraded");
  const afterRecovery = reg2.recordInferenceOutcome("local-ollama", { ok: true });
  assert.equal(afterRecovery.status, "healthy");
  pass++;

  // 5. Electron powerMonitor battery & thermal speed-limit guard
  const guard = createPowerThermalGuard({ onBattery: false, batteryPercent: 100, cpuSpeedLimitPct: 100 });
  assert.equal(guard.evaluate().profile, POWER_PROFILES.AC_FULL);
  assert.equal(guard.update({ onBattery: true, batteryPercent: 60 }).profile, POWER_PROFILES.BATTERY_BALANCED);
  assert.equal(guard.update({ batteryPercent: 20 }).profile, POWER_PROFILES.POWER_SAVER_THROTTLE);
  assert.equal(guard.update({ onBattery: false, batteryPercent: 100, cpuSpeedLimitPct: 65 }).profile, POWER_PROFILES.POWER_SAVER_THROTTLE);
  pass++;

  // 6. STRICT_LOCAL hard privacy invariant (never leaks to cloud when throttled/unavailable)
  const strictRes = routeHybridRequest({
    registry: reg2,
    powerGuard: guard, // currently POWER_SAVER_THROTTLE
    request: {
      prompt: "Analyze confidential HR payroll spreadsheet",
      privacyLevel: PRIVACY_LEVELS.STRICT_LOCAL,
      localModel: "qwen2.5:7b",
      modelSizeMb: 4800
    }
  });
  assert.equal(strictRes.targetType, "rejected");
  assert.ok(strictRes.fallbackReason.startsWith("STRICT_LOCAL_NO_ELIGIBLE_ENDPOINT"));
  pass++;

  // 7. LOCAL_PREFERRED seamless cloud fallback & CLOUD_PREFERRED offline local failover
  const cloudFallback = routeHybridRequest({
    registry: reg2,
    powerGuard: guard, // throttled -> falls back to cloud
    request: {
      prompt: "Summarize meeting notes",
      privacyLevel: PRIVACY_LEVELS.LOCAL_PREFERRED,
      localModel: "qwen2.5:7b",
      modelSizeMb: 4800
    }
  });
  assert.equal(cloudFallback.targetType, "cloud");
  assert.ok(cloudFallback.fallbackReason.includes("LOCAL_FALLBACK_TO_CLOUD"));

  // Restore AC full power -> cloud_preferred while offline fails over to local
  guard.update({ onBattery: false, batteryPercent: 100, cpuSpeedLimitPct: 100 });
  const offlineFailover = routeHybridRequest({
    registry: reg2,
    powerGuard: guard,
    request: {
      prompt: "Quick local draft",
      privacyLevel: PRIVACY_LEVELS.CLOUD_PREFERRED,
      networkOffline: true,
      localModel: "qwen2.5:7b",
      modelSizeMb: 4800
    }
  });
  assert.equal(offlineFailover.targetType, "local");
  assert.equal(offlineFailover.fallbackReason, "CLOUD_OFFLINE_FAILOVER_LOCAL");
  pass++;

  console.log(`verify-810-local-cluster-hybrid: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
