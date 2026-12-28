"use strict";

/**
 * Patter v7.0.0 — Full-Chain L3 Convergence & Automated Acceptance Framework
 * Audits schema registry integrity, lazy-loaded v6.3–v6.6 cross-module pipeline,
 * and frozen engineering redlines (identity fields & renderer lock).
 */

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { applyP621Schemas } = require("../db/p621Schema/index");
const { tuneAndVerifySqlite, createBootProfiler, createLazyModuleLoader } = require("./perfHealth700");

const FROZEN_IDENTITY = Object.freeze({
  appId: "com.patter.desktop",
  productName: "Patter 淅语",
  nsisGuid: "e2ce8b10-a086-59d2-a9c0-875f99498144"
});

const STUDIO_VERSION = "9.3.2-local.1";
const BASELINE_SHA256 = "c5173fdcfc6e8545883f03d9358b32bf6940205d1b73c9331580fcd349cd51b3";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// Exercise the production registry. In-memory SQLite reports journal_mode=memory even
// after requesting WAL. Report the observed value, never the requested mode.
function auditSchemas() {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    const dir = path.join(__dirname, "../db/p621Schema");
    const expected = fs.readdirSync(dir).filter(name => name !== "index.js" && name.endsWith(".js"))
      .sort().map(name => (name < "60-" ? "" : "p621.") + name.slice(0, -3));
    const applied = applyP621Schemas(db);
    assert.equal(applied.length, 28, "Expected 28 migrations including all 24 Round 22 migrations");
    assert.deepEqual(applied, expected, "Migration IDs or ASCII order changed");
    const catalog = () => db.prepare(
      "SELECT type, name, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name"
    ).all();
    const before = catalog();
    const tableCount = before.filter(row => row.type === "table").length;
    const indexCount = before.filter(row => row.type === "index").length;
    assert.equal(tableCount, 67);
    assert.equal(indexCount, 49);
    db.exec("INSERT INTO task_archive(conversation_id, archived_at) VALUES('round22', '2026-01-01')");
    db.exec("INSERT INTO p860_release_freeze_manifests VALUES('test', 'local', 24, 14, 'fixture', 0, 42)");
    assert.deepEqual(applyP621Schemas(db), applied);
    assert.deepEqual(catalog(), before, "Schema changed after repeating migrations");
    assert.equal(db.prepare("SELECT archived_at FROM task_archive WHERE conversation_id='round22'").get().archived_at, "2026-01-01");
    assert.equal(db.prepare("SELECT frozen_at_ms FROM p860_release_freeze_manifests WHERE freeze_id='test'").get().frozen_at_ms, 42);
    const health = tuneAndVerifySqlite(db, { fullCheck: true });
    assert.equal(health.integrityOk, true);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    const journalMode = db.prepare("PRAGMA journal_mode").get().journal_mode;
    const integrity = db.prepare("PRAGMA integrity_check").get().integrity_check;
    assert.equal(integrity, "ok");
    return { ok: true, applied, tableCount, indexCount, journalMode, integrity };
  } finally {
    db.close();
  }
}

function createDefaultLazyModules() {
  return createLazyModuleLoader({
    dag630: () => require("./dagEngine630"),
    memory640: () => require("./memoryService640"),
    sandbox650: () => require("./sandboxGuard650"),
    wfContracts660: () => require("./workflowContracts660"),
    wfRuntime660: () => require("./workflowRuntime660")
  });
}

/**
 * Checks frozen identity fields in package.json so no build/release drift slips through.
 */
function verifyFrozenIdentity(repoRoot) {
  const pkgPath = path.join(repoRoot, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const build = pkg.build || {};
  const nsis = build.nsis || {};
  const mismatches = [];

  if (pkg.name === "patter-studio") {
    // Studio is a portable preview. Its baseline package has no installer metadata.
    if (pkg.private !== true || pkg.version !== STUDIO_VERSION) mismatches.push("Studio version or private flag mismatch");
    const read = file => fs.readFileSync(path.join(repoRoot, "runtime", file));
    const manifest = read("files.json");
    if (sha(manifest) !== BASELINE_SHA256) {
      mismatches.push("Studio baseline manifest mismatch");
    } else {
      const files = JSON.parse(manifest);
      if (sha(read("app.json")) !== files["package.json"]) mismatches.push("Baseline app identity drift");
      for (const [file, digest] of Object.entries(files)) {
        if (file.startsWith("out/") && sha(read(file)) !== digest) mismatches.push("Baseline mismatch " + file);
      }
    }
    return { ok: !mismatches.length, mismatches, version: pkg.version, profile: "studio-source" };
  }

  if (build.appId !== FROZEN_IDENTITY.appId) {
    mismatches.push(`appId expected ${FROZEN_IDENTITY.appId}, got ${build.appId}`);
  }
  if (build.productName !== FROZEN_IDENTITY.productName) {
    mismatches.push(`productName expected ${FROZEN_IDENTITY.productName}, got ${build.productName}`);
  }
  if (nsis.guid !== FROZEN_IDENTITY.nsisGuid) {
    mismatches.push(`nsis.guid expected ${FROZEN_IDENTITY.nsisGuid}, got ${nsis.guid}`);
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    version: pkg.version
  };
}

/**
 * Executes the full L3 cross-module convergence audit in-process (CI / pre-release gate).
 */
async function runL3ConvergenceAudit(options = {}) {
  const repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");
  const profiler = createBootProfiler();
  const checks = [];

  const schema = auditSchemas();
  profiler.mark("schemas_and_sqlite_ready");
  checks.push({
    name: "schema_and_sqlite_integrity",
    ok: schema.ok,
    detail: `applied=${schema.applied.length} twice, journal=${schema.journalMode}, integrity=${schema.integrity}`
  });

  // Check 2: Lazy loader defers require() until invoked
  const loader = createDefaultLazyModules();
  const deferredBefore = loader.stats().loaded.length === 0;
  const dag = loader.get("dag630");
  const wfRuntime = loader.get("wfRuntime660");
  const sandbox = loader.get("sandbox650");
  profiler.mark("lazy_modules_loaded");
  checks.push({
    name: "lazy_module_loading",
    ok: deferredBefore && loader.isLoaded("dag630") && loader.isLoaded("wfRuntime660") && !loader.isLoaded("memory640"),
    detail: `loaded=${loader.stats().loaded.join(",")}`
  });

  // Check 3: Cross-module pipeline (DAG schedule -> Workflow execute -> Sandbox untrusted wrap)
  const tplId = Array.isArray(dag.BUILTIN_TEMPLATES) ? dag.BUILTIN_TEMPLATES[0].id : Object.keys(dag.BUILTIN_TEMPLATES)[0];
  const draft = dag.createDraftFromTemplate(tplId, "v7.0.0 L3 回归");
  const sched = dag.validateAndScheduleDag(draft.nodes);
  const briefTpl = wfRuntime.WORKFLOW_TEMPLATES.find((t) => t.id === "tpl_daily_intel_brief");
  const wfRes = await wfRuntime.executeWorkflow(briefTpl, { query: "Patter v7.0.0" }, {
    onExecuteNode: async (node, rendered) => {
      if (node.id === "mem_1") return { summary: "v7.0.0 收敛" };
      if (node.id === "tool_1") return { data: "external-payload" };
      if (node.id === "llm_1") return { text: rendered.includes("<untrusted_data") ? "L3_OK" : "L3_RAW" };
      return {};
    }
  });
  const blockedCmd = sandbox.evaluateCommand("del /f latest.yml");
  profiler.mark("cross_module_e2e_done");
  checks.push({
    name: "cross_module_e2e_pipeline",
    ok: Array.isArray(sched.waves) && sched.waves.length > 0 && wfRes.status === "succeeded" && wfRes.outputs.brief_markdown === "L3_OK" && blockedCmd.decision === "blocked",
    detail: `waves=${sched.waves.length}, wf=${wfRes.status}, redline=${blockedCmd.decision}`
  });

  // Check 4: Frozen identity redline
  const identity = verifyFrozenIdentity(repoRoot);
  checks.push({
    name: "frozen_identity_redline",
    ok: identity.ok,
    detail: identity.ok ? `ok (${identity.version})` : identity.mismatches.join("; ")
  });

  const perf = profiler.snapshot(loader.stats().loaded.length);
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;

  return {
    ok: failed === 0,
    passed,
    failed,
    checks,
    schema,
    perf
  };
}

module.exports = {
  auditSchemas,
  FROZEN_IDENTITY,
  createDefaultLazyModules,
  verifyFrozenIdentity,
  runL3ConvergenceAudit
};
