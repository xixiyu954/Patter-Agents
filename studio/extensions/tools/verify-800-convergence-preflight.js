"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  SECURITY_BOUNDARIES,
  ENGINE_CATALOG_V800,
  createUnifiedGovernanceBus
} = require("../out/main/p621/unifiedGovernanceBus800");
const {
  isElectronPatchedForCve202555305,
  runWindowsReleasePreflight,
  runL4IntegrationAudit
} = require("../out/main/p621/l4ReleasePreflight800");

async function run() {
  let pass = 0;

  // 1. Full 18-schema ASCII chain applies cleanly (05 through 99f)
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 18, `Expected >=18 schemas, got ${applied.length}`);
  assert.ok(applied.includes("p621.99f-unified-bus-preflight"));
  pass++;

  // 2. Lazy convergence of all 9 v7.1-v7.9 sub-engines (18 modules)
  const bus = createUnifiedGovernanceBus();
  assert.equal(bus.engines.stats().loaded.length, 0);
  assert.equal(ENGINE_CATALOG_V800.length, 9);
  const loadedMods = ENGINE_CATALOG_V800.reduce((sum, entry) => {
    const eng = bus.engines.get(entry.id);
    assert.equal(eng.version, entry.version);
    return sum + Object.keys(eng.modules).length;
  }, 0);
  assert.equal(loadedMods, 18);
  pass++;

  // 3. EventBus pub/sub, subscriber fault isolation & default content_capture=false redaction
  const seen = [];
  bus.subscribe("demo.topic", () => { throw new Error("boom"); });
  bus.subscribe("demo.topic", (env) => seen.push(env));
  const res = bus.publish("demo.topic", {
    apiKey: "sk-test-999",
    rawPrompt: "secret user prompt",
    prompt: "sensitive message",
    okCount: 42
  });
  assert.equal(seen.length, 1);
  assert.equal(res.subscriberErrors.length, 1);
  assert.equal(seen[0].payload.apiKey, "[REDACTED]");
  assert.equal(seen[0].payload.rawPrompt, "[REDACTED]");
  assert.equal(seen[0].payload.prompt, "[OMITTED_CONTENT_CAPTURE_FALSE]");
  assert.equal(seen[0].payload.okCount, 42);
  pass++;

  // 4. Dedicated policy evaluation spans across OpenClaw F1-F5 boundaries
  const f5Deny = bus.evaluatePolicy({
    boundary: SECURITY_BOUNDARIES.F5_EXTENSION_SUPPLY_CHAIN,
    action: "mcp.invoke",
    toolPinVerified: false
  });
  assert.equal(f5Deny.spanName, "ai.gateway.policy.evaluate");
  assert.equal(f5Deny.verdict, "deny");
  assert.equal(f5Deny.ruleId, "RULE_F5_UNPINNED_EXTENSION");

  const loopDeny = bus.evaluatePolicy({
    boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION,
    action: "agent.step",
    loopDepth: 15
  });
  assert.equal(loopDeny.verdict, "deny");
  assert.equal(loopDeny.ruleId, "RULE_RUNAWAY_LOOP_GUARD");

  const f1Deny = bus.evaluatePolicy({
    boundary: SECURITY_BOUNDARIES.F1_CHANNEL_ACCESS,
    action: "im.inbound",
    channelAllowlisted: false
  });
  assert.equal(f1Deny.verdict, "deny");
  assert.equal(f1Deny.ruleId, "RULE_F1_CHANNEL_NOT_ALLOWLISTED");
  pass++;

  // 5. Per-engine Circuit Breaker (5 failures -> open -> fast-fail -> half_open -> closed)
  const cbBus = createUnifiedGovernanceBus({ breakerFailureThreshold: 3, breakerCooldownMs: 5000 });
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 3; i++) {
    await assert.rejects(() => cbBus.executeWithBreaker("v730.model_router", () => Promise.reject(new Error("timeout")), { nowMs: t0 + i * 100 }));
  }
  assert.equal(cbBus.getBreakerState("v730.model_router").state, "open");
  await assert.rejects(
    () => cbBus.executeWithBreaker("v730.model_router", () => Promise.resolve("ok"), { nowMs: t0 + 1000 }),
    (err) => err.code === "CIRCUIT_OPEN"
  );
  const recovered = await cbBus.executeWithBreaker("v730.model_router", () => Promise.resolve("healthy"), { nowMs: t0 + 6000 });
  assert.equal(recovered, "healthy");
  assert.equal(cbBus.getBreakerState("v730.model_router").state, "closed");
  pass++;

  // 6. Windows Release Preflight passes on real repo & CVE-2025-55305 version floor
  assert.equal(isElectronPatchedForCve202555305("45.8.2"), true);
  assert.equal(isElectronPatchedForCve202555305("37.3.1"), true);
  assert.equal(isElectronPatchedForCve202555305("37.2.0"), false);
  const repoRoot = process.env.PATTER_STUDIO_ROOT || path.resolve(__dirname, "..");
  const preflight = runWindowsReleasePreflight({ repoRoot, appOutDir: process.env.PATTER_PORTABLE === "1" ? path.join(repoRoot, "build", process.env.PATTER_PORTABLE_SLOT || "portable", "Patter-Preview") : undefined });
  assert.equal(preflight.ok, true, `Preflight failed: ${preflight.issues.join("; ")}`);
  pass++;

  // 7. Negative preflight tamper detection catches GUID drift, deleteAppDataOnUninstall, vulnerable Electron
  const badPreflight = runWindowsReleasePreflight({
    repoRoot,
    pkgOverride: {
      version: "8.0.0",
      devDependencies: { electron: "37.2.0" },
      build: {
        appId: "com.patter.desktop",
        productName: "Patter 淅语",
        asar: true,
        afterPack: "tools/afterPackFuses.cjs",
        nsis: {
          guid: "00000000-0000-0000-0000-000000000000",
          artifactName: "Patter-${version}-Setup-x64.exe",
          deleteAppDataOnUninstall: true
        }
      }
    }
  });
  assert.equal(badPreflight.ok, false);
  assert.ok(badPreflight.issues.some((x) => x.includes("nsis.guid")));
  assert.ok(badPreflight.issues.some((x) => x.includes("deleteAppDataOnUninstall")));
  assert.ok(badPreflight.issues.some((x) => x.includes("CVE-2025-55305")));
  assert.ok(badPreflight.issues.some((x) => x.includes("@electron/fuses")));
  pass++;

  // 8. Full-chain L4 integration audit passes all 4 gates
  const audit = await runL4IntegrationAudit({ repoRoot, appOutDir: process.env.PATTER_PORTABLE === "1" ? path.join(repoRoot, "build", process.env.PATTER_PORTABLE_SLOT || "portable", "Patter-Preview") : undefined });
  assert.equal(audit.ok, true, `L4 audit failed: ${JSON.stringify(audit.checks)}`);
  assert.equal(audit.passed, 4);
  assert.equal(audit.failed, 0);
  pass++;

  console.log(`verify-800-convergence-preflight: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
