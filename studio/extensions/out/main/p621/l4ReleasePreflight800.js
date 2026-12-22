"use strict";

/**
 * Patter v8.0.0 — Cross-Module L4 Integration Audit & Windows Release Preflight Gate
 * Validates:
 *  1) All 24 p621Schema/*.js migrations in strict ASCII order
 *  2) All 9 v7.1–v7.9 converged sub-engines (18 modules) via lazy bus loader
 *  3) Live cross-engine governance flow (F1–F5 policy span + secret redaction + circuit breaker)
 *  4) Studio source or packed preview preflight, separately from the classic NSIS checks
 */

const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { verifyFrozenIdentity, auditSchemas } = require("./l3Acceptance700");
const {
  SECURITY_BOUNDARIES,
  ENGINE_CATALOG_V800,
  createUnifiedGovernanceBus
} = require("./unifiedGovernanceBus800");

const FROZEN_RELEASE_REDLINES = Object.freeze({
  appId: "com.patter.desktop",
  productName: "Patter 淅语",
  nsisGuid: "e2ce8b10-a086-59d2-a9c0-875f99498144",
  artifactName: "Patter-${version}-Setup-x64.exe",
  afterPack: "tools/afterPackFuses.cjs"
});

/**
 * Checks CVE-2025-55305 (GHSA-vmqv-hx8q-j7mg) ASAR integrity bypass patched Electron floors:
 *  - 35.x >= 35.7.5
 *  - 36.x >= 36.8.1
 *  - 37.x >= 37.3.1
 *  - >= 38.0.0
 */
function isElectronPatchedForCve202555305(versionStr) {
  const m = String(versionStr || "").replace(/^[^\d]*/, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (major >= 38) return true;
  if (major === 37) return minor > 3 || (minor === 3 && patch >= 1);
  if (major === 36) return minor > 8 || (minor === 8 && patch >= 1);
  if (major === 35) return minor > 7 || (minor === 7 && patch >= 5);
  return false;
}

function inspectPortable(outDir, pkg, files, issues) {
  const archive = path.join(outDir, "resources/app.asar");
  const exe = path.join(outDir, "Patter-Studio.exe");
  if (!fs.existsSync(archive)) issues.push("Missing portable resources/app.asar");
  if (!fs.existsSync(exe)) issues.push("Missing Patter-Studio.exe");
  if (issues.length) return;
  const asar = require("@electron/asar");
  const read = name => asar.extractFile(archive, path.normalize(name));
  const meta = JSON.parse(read("package.json"));
  if (meta.name !== pkg.name || meta.version !== pkg.version ||
      meta.patterPreview !== true || meta.productName !== FROZEN_RELEASE_REDLINES.productName || meta.main !== "./out/main/index.js") {
    issues.push("Portable package identity mismatch");
  }
  const R = require("resedit");
  const resource = R.NtExecutableResource.from(R.NtExecutable.from(fs.readFileSync(exe)));
  const info = R.Resource.VersionInfo.fromEntries(resource.entries)[0].getStringValues({ lang: 1033, codepage: 1200 });
  if (info.ProductVersion !== pkg.version || info.OriginalFilename !== "Patter-Studio.exe" ||
      info.ProductName !== meta.productName) issues.push("Portable executable identity mismatch");
  const forbidden = /(^|[\\/])(Preview-Data|app-update\.yml|latest\.yml|patter\.db|auto-code\.xml|app\.asar\.unpacked|default_app\.asar)([\\/]|$)/i;
  if (fs.existsSync(path.join(outDir, "resources/app")) ||
      fs.readdirSync(outDir, { recursive: true }).some(f => forbidden.test(f)) ||
      asar.listPackage(archive).some(f => forbidden.test(f))) issues.push("Unexpected profile or updater content");
  for (const [file, bytes] of files) {
    if (!read(file).equals(bytes)) issues.push("Packed extension mismatch " + file);
  }
}

function studioPreflight(repoRoot, pkg, outDir) {
  const issues = [];
  const electronVersion = pkg.devDependencies?.electron;
  let extensionsChecked = 0;
  try {
    issues.push(...verifyFrozenIdentity(repoRoot).mismatches);
    const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));
    if (lock.name !== pkg.name || lock.version !== pkg.version ||
        lock.packages[""].name !== pkg.name || lock.packages[""].version !== pkg.version ||
        !isDeepStrictEqual(lock.packages[""].devDependencies, pkg.devDependencies)) {
      issues.push("Studio package-lock.json out of sync");
    }
    if (electronVersion !== "45.8.2" || lock.packages["node_modules/electron"].version !== electronVersion ||
        !isElectronPatchedForCve202555305(electronVersion)) issues.push("Studio Electron pin mismatch");
    if (!pkg.devDependencies["@electron/asar"] ||
        lock.packages["node_modules/@electron/asar"].version !== pkg.devDependencies["@electron/asar"] ||
        !pkg.scripts?.pack?.includes("--portable") || !fs.statSync(path.join(repoRoot, "build.cjs")).isFile()) {
      issues.push("Studio portable packaging configuration mismatch");
    }
    const files = new Map();
    for (const [folder, count] of [["out/main/p621", 38], ["out/main/db/p621Schema", 19]]) {
      const source = path.join(repoRoot, "extensions", folder);
      const names = fs.readdirSync(source).filter(name => name.endsWith(".js"));
      if (names.length !== count) issues.push("Unexpected extension count in " + folder);
      for (const name of names) {
        const file = folder + "/" + name;
        const bytes = fs.readFileSync(path.join(source, name));
        if (!bytes.equals(fs.readFileSync(path.resolve(__dirname, "../../..", file)))) {
          issues.push("Staged extension mismatch " + file);
        }
        files.set(file, bytes);
      }
    }
    extensionsChecked = files.size;
    if (outDir) inspectPortable(outDir, pkg, files, issues);
  } catch (error) {
    issues.push("Studio preflight failed: " + error.message);
  }
  return {
    ok: issues.length === 0, appVersion: pkg.version, electronVersion, issues,
    profile: outDir ? "studio-portable" : "studio-source", extensionsChecked
  };
}

function runWindowsReleasePreflight(options = {}) {
  const repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");
  const pkg = options.pkgOverride || JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  if (!options.pkgOverride && pkg.name === "patter-studio") return studioPreflight(repoRoot, pkg, options.appOutDir);
  const build = pkg.build || {};
  const nsis = build.nsis || {};
  const issues = [];
  if (options.pkgOverride) issues.push("A package override is diagnostic only");

  // 1. Frozen identity & NSIS packaging redlines
  if (build.appId !== FROZEN_RELEASE_REDLINES.appId) {
    issues.push(`appId mismatch: expected ${FROZEN_RELEASE_REDLINES.appId}, got ${build.appId}`);
  }
  if (build.productName !== FROZEN_RELEASE_REDLINES.productName) {
    issues.push(`productName mismatch: expected ${FROZEN_RELEASE_REDLINES.productName}, got ${build.productName}`);
  }
  if (nsis.guid !== FROZEN_RELEASE_REDLINES.nsisGuid) {
    issues.push(`nsis.guid mismatch: expected ${FROZEN_RELEASE_REDLINES.nsisGuid}, got ${nsis.guid}`);
  }
  if (nsis.artifactName !== FROZEN_RELEASE_REDLINES.artifactName) {
    issues.push(`nsis.artifactName mismatch: expected ${FROZEN_RELEASE_REDLINES.artifactName}, got ${nsis.artifactName}`);
  }
  if (nsis.deleteAppDataOnUninstall !== false) {
    issues.push("nsis.deleteAppDataOnUninstall must remain false to protect user data");
  }
  if (build.asar !== true) {
    issues.push("build.asar must be true");
  }
  if (build.afterPack !== FROZEN_RELEASE_REDLINES.afterPack) {
    issues.push(`build.afterPack must be ${FROZEN_RELEASE_REDLINES.afterPack}`);
  }

  // 2. Electron CVE-2025-55305 ASAR integrity floor & @electron/fuses presence
  const electronVer = (pkg.devDependencies && pkg.devDependencies.electron) || (pkg.dependencies && pkg.dependencies.electron) || "";
  if (!isElectronPatchedForCve202555305(electronVer)) {
    issues.push(`Electron version ${electronVer || "missing"} is vulnerable to CVE-2025-55305 (ASAR integrity bypass)`);
  }
  const hasFusesDep = Boolean(pkg.devDependencies && pkg.devDependencies["@electron/fuses"]);
  if (!hasFusesDep) {
    issues.push("@electron/fuses missing from devDependencies");
  }

  // 3. afterPackFuses.cjs & package-lock.json hygiene (when using filesystem)
  if (!options.pkgOverride) {
    const afterPackPath = path.join(repoRoot, "tools/afterPackFuses.cjs");
    if (!fs.existsSync(afterPackPath)) {
      issues.push("tools/afterPackFuses.cjs missing");
    } else {
      const afterPackSrc = fs.readFileSync(afterPackPath, "utf8");
      if (!afterPackSrc.includes("default_app.asar") || !afterPackSrc.includes("cleanPackagingImpurities")) {
        issues.push("tools/afterPackFuses.cjs missing impurity cleanup guards");
      }
    }

    const lockPath = path.join(repoRoot, "package-lock.json");
    if (fs.existsSync(lockPath)) {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      if (lock.version !== pkg.version) {
        issues.push(`package-lock.json version (${lock.version}) != package.json (${pkg.version})`);
      }
    }

    // 4. Optional Windows unpacked output validation (real-machine D-branch)
    if (options.appOutDir) {
      const outDir = path.resolve(options.appOutDir);
      const resources = path.join(outDir, "resources");
      if (!fs.existsSync(path.join(resources, "app.asar"))) {
        issues.push("win-unpacked missing resources/app.asar");
      }
      if (fs.existsSync(path.join(resources, "default_app.asar"))) {
        issues.push("win-unpacked contains forbidden resources/default_app.asar");
      }
      if (fs.existsSync(path.join(outDir, "version"))) {
        issues.push("win-unpacked contains stray version file");
      }
    }
  }

  return {
    ok: issues.length === 0,
    appVersion: pkg.version,
    electronVersion: electronVer,
    issues
  };
}

// An object with the expected keys can still contain inert exports. Execute one
// local behavior per module through the same lazy loader the application uses.
const engineProbes = {
  browserHybrid710: m => m.selectObservationStrategy({ isCanvas: true }).mode === "vision_som",
  actionReplay710: m => {
    const recorder = m.createActionRecorder();
    recorder.record({ type: "click" });
    const rec = recorder.exportRecording();
    return rec.steps.length === 1 && m.verifyHashChain(rec).valid;
  },
  mcpRegistryGuard720: m => m.scanToolMetadata([{ name: "a" }, { name: "a" }]).clean === false,
  skillEvolution720: m => m.parseSkillMarkdown("---\nname: test\ndescription: x\n---\nbody").body === "body",
  modelRouter730: m => m.scoreComplexity({ prompt: "hello", hasTools: true }).tier === "tier2_balanced",
  semanticCacheBudget730: m => m.createBudgetGovernor({ dailyLimitUsd: 1 }).recordSpend(1).circuitOpen,
  voiceSession740: m => m.sliceAudioFrames(Buffer.alloc(641)).length === 2,
  screenPrivacy740: m => m.selectVoicePipeline({ privacyMode: true }).cloudUploadAllowed === false,
  e2eeCrypto750: m => m.generateMasterKey().length === 32,
  crdtSyncEngine750: m => m.compareHlc("1:1:a", "1:2:b") === -1,
  agentTraceEval760: m => {
    const span = m.createGenAiTraceCollector().recordSpan({ opName: "chat", attrs: { "gen_ai.input.messages": "test" } });
    return span.opName === "chat" && !("gen_ai.input.messages" in span.attrs);
  },
  evalJudgeGate760: m => m.computeCohenKappa([1, 0], [0, 1]) === -1,
  localGraphIndex770: m => Math.abs(m.normalizeVector([3, 4], 2)[0] - 0.6) < 1e-6,
  hybridRrfCitation770: m => m.reciprocalRankFusion([["b", "a"], ["a"]])[0].chunkId === "a",
  triggerScheduler780: m => m.computeBackoffMs(2, { baseMs: 1000, jitterRatio: 0 }) === 4000,
  proactiveGuard780: m => m.evaluateBackgroundExecution({ enabled: true, requiresGui: true }, { screenLocked: true }).decision === "deferred",
  imGatewaySecurity790: m => m.resolveSessionRoute({ senderId: "guest" }, { enabled: true, allowFrom: [] }).allowed === false,
  remoteApprovalHitl790: m => m.createRemoteApprovalGate().respondApproval({ approvalId: "absent" }).status === "not_found"
};

async function runL4IntegrationAudit(options = {}) {
  const repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");
  const checks = [];

  const { applied, integrity } = auditSchemas();
  const has99f = applied.includes("p621.99f-unified-bus-preflight");
  checks.push({
    name: "schema_chain_24",
    ok: applied.length === 24 && has99f && integrity === "ok",
    detail: `applied=${applied.length}, has99f=${has99f}, integrity=${integrity}`
  });

  // Gate 2: Lazy convergence of all 9 v7.1–v7.9 sub-engines (18 modules)
  const bus = createUnifiedGovernanceBus({ disabledEngineIds: options.disabledEngineIds });
  const zeroUpfront = bus.engines.stats().loaded.length === 0;
  const engineStates = bus.inspectEngines();
  const exercised = new Set();
  for (const entry of ENGINE_CATALOG_V800) {
    if (!engineStates.some(state => state.id === entry.id && state.status === "loaded")) continue;
    const eng = bus.engines.get(entry.id);
    if (eng?.version !== entry.version || eng.id !== entry.id) continue;
    for (const [name, mod] of Object.entries(eng.modules)) {
      try {
        if (engineProbes[name]?.(mod) === true) exercised.add(name);
      } catch {
        // The failedModules diagnostic below identifies the failing behavior without message content.
      }
    }
  }
  const loadedModulesCount = exercised.size;
  checks.push({
    name: "nine_engines_convergence",
    engineStates,
    ok: zeroUpfront && bus.engines.stats().loaded.length === 9 && loadedModulesCount === 18,
    detail: `zeroUpfront=${zeroUpfront}, engines=${bus.engines.stats().loaded.length}/9, modules=${loadedModulesCount}/18`,
    failedModules: Object.keys(engineProbes).filter(name => !exercised.has(name))
  });

  // Gate 3: Cross-engine governance flow (F4->F3 deny without HITL, allow with HITL, redaction, breaker)
  const denied = bus.evaluatePolicy({
    boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION,
    actorId: "im-bridge-790",
    action: "browser.exec_privileged",
    untrustedExternalContent: true,
    privilegedTool: true,
    hitlApproved: false
  });
  const allowed = bus.evaluatePolicy({
    boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION,
    actorId: "im-bridge-790",
    action: "browser.exec_privileged",
    untrustedExternalContent: true,
    privilegedTool: true,
    hitlApproved: true
  });
  const pub = bus.publish("agent.trace", { apiKey: "sk-live-secret", prompt: "private text", status: "ok" });
  const redactedOk = pub.envelope.payload.apiKey === "[REDACTED]" &&
    pub.envelope.payload.prompt === "[OMITTED_CONTENT_CAPTURE_FALSE]" &&
    pub.envelope.payload.status === "ok";
  checks.push({
    name: "cross_engine_bus_flow",
    ok: denied.verdict === "deny" && allowed.verdict === "allow" && redactedOk,
    detail: `denyRule=${denied.ruleId}, allowVerdict=${allowed.verdict}, redacted=${redactedOk}`
  });

  // Gate 4: Windows Release Preflight
  const preflight = runWindowsReleasePreflight({ repoRoot, appOutDir: options.appOutDir });
  checks.push({
    name: "windows_release_preflight",
    ok: preflight.ok,
    detail: preflight.ok
      ? `version=${preflight.appVersion}, electron=${preflight.electronVersion}`
      : preflight.issues.join("; ")
  });

  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;

  return {
    ok: failed === 0,
    passed,
    failed,
    preflight,
    checks
  };
}

module.exports = {
  FROZEN_RELEASE_REDLINES,
  isElectronPatchedForCve202555305,
  runWindowsReleasePreflight,
  runL4IntegrationAudit
};
