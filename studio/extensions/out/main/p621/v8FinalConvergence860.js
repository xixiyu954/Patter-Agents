"use strict";

/**
 * Patter v8.6.0 (Round 22 Final Milestone) — Full v7.1–v8.5 Engine Convergence & L5 Release Freeze Gate
 * Converges all 14 major engines (v7.1–v7.9 + v8.1–v8.5), builds a deterministic SHA-256
 * freeze manifest over all 24 p621Schema migrations, and verifies Windows release preflight.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { runL3ConvergenceAudit } = require("./l3Acceptance700");
const { ENGINE_CATALOG_V800 } = require("./unifiedGovernanceBus800");
const { runL4IntegrationAudit } = require("./l4ReleasePreflight800");

const V8_EXTENSION_ENGINES = Object.freeze([
  { id: "v810.local_cluster", version: "8.1.0", modules: ["./localClusterRegistry810", "./hybridPowerRouter810"] },
  { id: "v820.sandbox_snapshot", version: "8.2.0", modules: ["./workspaceSnapshot820", "./scriptPrecheckGuard820"] },
  { id: "v830.a2a_blackboard", version: "8.3.0", modules: ["./sharedBlackboard830", "./handoffArbitrator830"] },
  { id: "v840.plugin_audit", version: "8.4.0", modules: ["./pluginSupplyChain840", "./complianceExport840"] },
  { id: "v850.chaos_soak", version: "8.5.0", modules: ["./chaosFaultInjector850", "./memorySoakWatchdog850"] }
]);

const probes = {
  localClusterRegistry810: m => m.computeRequiredVramMb(1000, "vllm") === 1250,
  hybridPowerRouter810: m => m.createPowerThermalGuard({ onBattery: true, batteryPercent: 5 }).evaluate().maxLocalModelMb === 0,
  workspaceSnapshot820: m => m.assertInsideRoot(__dirname, "a/file") === path.join(__dirname, "a/file"),
  scriptPrecheckGuard820: m => m.precheckScript("echo 1 > latest.yml").verdict === "block",
  sharedBlackboard830: m => {
    const board = m.createSharedBlackboard();
    const written = board.write({ key: "test", agentId: "a", value: 1 });
    return written.entry.generation === 1 && board.write({ key: "test", agentId: "b", value: 2 }).status === 403;
  },
  handoffArbitrator830: m => {
    const arb = m.createHandoffArbitrator();
    arb.registerAgentCard({ agentId: "a", capabilities: ["review"] });
    return arb.discoverByCapability("review")[0].agentId === "a";
  },
  pluginSupplyChain840: m => {
    const guard = m.createPluginSupplyChainGuard();
    guard.quarantinePlugin("example");
    return guard.verifyPluginBundle({ manifest: { pluginId: "example" } }).reason === "PLUGIN_QUARANTINED";
  },
  complianceExport840: m => {
    const log = m.createComplianceAuditLog();
    const entry = log.append({ eventType: "test", actorId: "local", payload: { token: "test" } });
    return entry.payload.token === "[REDACTED]" && log.verifyChain().count === 1;
  },
  chaosFaultInjector850: async m => {
    const injector = m.createChaosFaultInjector([{ attempt: 1, fault: "timeout" }]);
    const result = await injector.runWithChaos(async attempt => attempt);
    return result.value === 2 && result.injected === 1;
  },
  memorySoakWatchdog850: m => m.createMemorySoakWatchdog({ maxHeapMb: 30 })
    .recordSample({ heapUsedMb: 31, rssMb: 50 }).ceilingBreached
};

// Paths and byte digests are stable across workspaces. Include the 5 original
// migrations and registry as well as all 38 extension modules and 19 new migrations.
function codeManifest(repoRoot) {
  const main = path.resolve(__dirname, "..");
  const schemas = fs.readdirSync(path.join(main, "db/p621Schema")).filter(f => f.endsWith(".js"));
  const modules = fs.readdirSync(path.join(repoRoot, "extensions/out/main/p621")).filter(f => f.endsWith(".js"));
  return [...schemas.map(f => "db/p621Schema/" + f), ...modules.map(f => "p621/" + f)].sort()
    .map(file => [file, crypto.createHash("sha256").update(fs.readFileSync(path.join(main, file))).digest("hex")]);
}

async function runL5ReleaseFreezeGate(options = {}) {
  const repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");

  // 1. Verify all 24 p621Schema migrations (05 -> 99l)
  const l3 = await runL3ConvergenceAudit({ repoRoot });
  const appliedSchemas = l3.schema.applied;
  const schemaOk = appliedSchemas.length === 28 && appliedSchemas[23] === "p621.99l-release-freeze" && appliedSchemas.at(-1) === "p621.99p-ga-release-attestation";

  // 2. Run L4 audit (covers 9 v7.x engines + bus + Windows preflight)
  const l4 = await runL4IntegrationAudit({ repoRoot, appOutDir: options.appOutDir });

  // 3. Load and verify all 5 v8.1–v8.5 extension engines (10 modules)
  const exercised = new Set();
  for (const eng of V8_EXTENSION_ENGINES) {
    for (const rel of eng.modules) {
      const name = rel.slice(2);
      try {
        if (await probes[name]?.(require(rel)) === true) exercised.add(name);
      } catch {
        // Do not forward exception text. The missing behavior is identified in failedModules.
      }
    }
  }
  const v8ModulesLoaded = exercised.size;
  const v8EnginesOk = v8ModulesLoaded === 10;

  // 4. Compute deterministic SHA-256 release freeze manifest digest
  const totalEngines = new Set([...ENGINE_CATALOG_V800, ...V8_EXTENSION_ENGINES].map(e => e.id)).size;
  const files = codeManifest(repoRoot);
  const releaseTag = l4.preflight.appVersion;
  const bundleDigest = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      releaseTag,
      files,
      schemas: appliedSchemas,
      engines: [
        ...ENGINE_CATALOG_V800.map((e) => e.id),
        ...V8_EXTENSION_ENGINES.map((e) => e.id)
      ]
    }))
    .digest("hex");

  const ok = schemaOk && l3.ok && l4.ok && v8EnginesOk && totalEngines === 14 && files.length === 76;
  return {
    ok,
    releaseTag,
    profile: l4.preflight.profile,
    fileCount: files.length,
    failedModules: Object.keys(probes).filter(name => !exercised.has(name)),
    schemaCount: appliedSchemas.length,
    totalEngines,
    v8ModulesLoaded,
    bundleSha256: bundleDigest,
    l3,
    l4
  };
}

module.exports = {
  V8_EXTENSION_ENGINES,
  runL5ReleaseFreezeGate
};
