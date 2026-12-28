"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { runL5ReleaseFreezeGate } = require("../out/main/p621/v8FinalConvergence860");

async function run() {
  let pass = 0;
  const repoRoot = process.env.PATTER_STUDIO_ROOT || path.resolve(__dirname, "..");

  const portable = process.env.PATTER_PORTABLE === "1";
  const appOutDir = portable ? path.join(repoRoot, "build", process.env.PATTER_PORTABLE_SLOT || "portable", "Patter-Preview") : undefined;
  const res = await runL5ReleaseFreezeGate({ repoRoot, appOutDir });
  assert.equal(res.ok, true, `L5 release freeze gate failed: ${JSON.stringify(res)}`);
  assert.equal(res.schemaCount, 28);
  assert.equal(res.totalEngines, 14);
  assert.equal(res.v8ModulesLoaded, 10);
  assert.equal(res.bundleSha256.length, 64);
  assert.equal(res.fileCount, 76);
  assert.equal(res.profile, portable ? "studio-portable" : "studio-source");
  assert.equal(res.l4.preflight.extensionsChecked, 70);
  pass++;

  // Determinism check: running twice produces identical SHA-256 freeze manifest digest
  const res2 = await runL5ReleaseFreezeGate({ repoRoot, appOutDir });
  assert.equal(res2.ok, true);
  assert.equal(res2.bundleSha256, res.bundleSha256);
  pass++;

  console.log(`L5 ${res.profile} ${res.releaseTag}: ${res.totalEngines} engines, ${res.fileCount} code files SHA-256 ${res.bundleSha256}`);
  console.log(`verify-860-release-freeze: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
