"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { applyP621Schemas } = require("../out/main/db/p621Schema/index");
const { runMigrationDryRun, executeAtomicMigration } = require("../out/main/p621/safeDataMigration890");
const { FROZEN_IDENTITY, auditMainMergeReadiness } = require("../out/main/p621/mainBranchConvergence890");

async function run() {
  let pass = 0;

  // 1. Schema 99o applies cleanly in strict ASCII order (27th schema, right after 99n)
  const applied = applyP621Schemas({ exec: () => {} });
  assert.ok(applied.includes("p621.99o-safe-migration"));
  assert.ok(applied.indexOf("p621.99o-safe-migration") > applied.indexOf("p621.99n-live-dispatch-guard"));
  pass++;

  // Setup isolated temp dirs + symlink simulating %APPDATA%\patter -> D:\Patter-Data
  const root = process.env.PATTER_LINK_FIXTURE || fs.mkdtempSync(path.join(os.tmpdir(), "patter-v890-"));
  const previewDir = path.join(root, "Preview-Data");
  const prodDir = path.join(root, "Patter-Data");
  const backupRootDir = path.join(root, "Backups");
  const junctionSim = path.join(root, "appdata-patter-link");

  fs.mkdirSync(previewDir, { recursive: true });
  fs.mkdirSync(prodDir, { recursive: true });
  if (!process.env.PATTER_LINK_FIXTURE) fs.symlinkSync(prodDir, junctionSim, "dir");

  fs.writeFileSync(path.join(prodDir, "notes.json"), '{"v":"prod-original"}');
  fs.writeFileSync(path.join(prodDir, "same.txt"), "identical");
  fs.writeFileSync(path.join(previewDir, "notes.json"), '{"v":"preview-edited"}'); // conflict
  fs.writeFileSync(path.join(previewDir, "same.txt"), "identical"); // identical
  fs.writeFileSync(path.join(previewDir, "new-v890.json"), '{"v":"new"}'); // new file

  // 2. Dry-run is strictly read-only and accurately classifies new/identical/conflict
  const dry = runMigrationDryRun({ previewDir, prodDir, junctionPath: junctionSim });
  assert.equal(dry.status, "passed");
  assert.equal(dry.newFiles, 1);
  assert.equal(dry.identicalFiles, 1);
  assert.equal(dry.conflictFiles, 1);
  assert.equal(dry.junction.intact, true);
  assert.equal(dry.junction.isLink, true);
  assert.equal(fs.existsSync(path.join(prodDir, "new-v890.json")), false);
  pass++;

  // 3. Fault-injected atomic migration rolls back production bit-for-bit & keeps junction untouched
  const rolled = executeAtomicMigration({
    previewDir,
    prodDir,
    backupRootDir,
    junctionPath: junctionSim,
    failAfterCopyForTest: true
  });
  assert.equal(rolled.status, "rolled_back");
  assert.equal(rolled.rolledBack, true);
  assert.equal(rolled.junctionIntact, true);
  assert.equal(fs.readFileSync(path.join(prodDir, "notes.json"), "utf8"), '{"v":"prod-original"}');
  assert.equal(fs.existsSync(path.join(prodDir, "new-v890.json")), false);
  assert.equal(fs.lstatSync(junctionSim).isSymbolicLink(), true);
  pass++;

  // 4. Clean atomic migration merges new files & preserves prod on conflict via .preview-copy
  const okMig = executeAtomicMigration({
    previewDir,
    prodDir,
    backupRootDir,
    junctionPath: junctionSim
  });
  assert.equal(okMig.status, "completed");
  assert.equal(okMig.filesMerged, 1);
  assert.equal(okMig.conflictsPreserved, 1);
  assert.equal(okMig.backupManifestSha256.length, 64);
  assert.equal(fs.readFileSync(path.join(prodDir, "notes.json"), "utf8"), '{"v":"prod-original"}');
  assert.equal(fs.readFileSync(path.join(prodDir, "notes.json.preview-copy"), "utf8"), '{"v":"preview-edited"}');
  assert.equal(fs.readFileSync(path.join(prodDir, "new-v890.json"), "utf8"), '{"v":"new"}');
  assert.equal(fs.lstatSync(junctionSim).isSymbolicLink(), true);
  pass++;

  // 5. Main branch convergence gate passes clean PR
  const cleanGate = auditMainMergeReadiness({
    identity: FROZEN_IDENTITY,
    schemaIds: applied,
    touchedFiles: [
      "out/main/db/p621Schema/99o-safe-migration.js",
      "renderer-extension/cockpit/p621/v890MigrationPanel.ts"
    ]
  });
  assert.equal(cleanGate.readyToMerge, true);
  assert.equal(cleanGate.violations.length, 0);
  pass++;

  // 6. Main branch convergence gate blocks locked out/renderer/, latest.yml, and identity tamper
  const badGate = auditMainMergeReadiness({
    identity: { ...FROZEN_IDENTITY, productName: "Tampered" },
    schemaIds: applied,
    touchedFiles: ["out/renderer/index.html", "dist/latest.yml"]
  });
  assert.equal(badGate.readyToMerge, false);
  assert.equal(badGate.violations.length, 3);
  pass++;

  // 7. Layer 3 UI zero-ms redline check
  const uiPath = path.resolve(__dirname, "../renderer-extension/cockpit/p621/v890MigrationPanel.ts");
  const uiSrc = fs.readFileSync(uiPath, "utf8");
  assert.ok(uiSrc.includes("只读预检"));
  assert.ok(uiSrc.includes("玉润回滚"));
  assert.ok(!/\b\d+\s*ms\b/i.test(uiSrc));
  pass++;

  if (!process.env.PATTER_LINK_FIXTURE) fs.rmSync(root, { recursive: true, force: true });
  console.log(`verify-890-safe-migration: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
