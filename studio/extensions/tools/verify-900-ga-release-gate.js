"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { applyP621Schemas } = require("../out/main/db/p621Schema/index");
const { FROZEN_GA_METADATA, buildAzureSignConfig, verifyAuthenticodeReport } = require("../out/main/p621/azureSigningPipeline900");
const { runL6GaReleaseGate } = require("../out/main/p621/gaReleaseGate900");

async function run() {
  let pass = 0;

  // 1. Schema 99p applies cleanly as the 28th & final GA schema right after 99o
  const applied = applyP621Schemas({ exec: () => {} });
  assert.equal(applied.length, 28, `Expected 28 schemas, got ${applied.length}`);
  assert.equal(applied[applied.length - 2], "p621.99o-safe-migration");
  assert.equal(applied[applied.length - 1], "p621.99p-ga-release-attestation");
  pass++;

  // 2. Azure Artifact Signing config enforces sha256-only, sequential signing (#9076), & frozen identity
  const cfg = buildAzureSignConfig({
    endpoint: "https://eus.codesigning.azure.net/",
    codeSigningAccountName: "patter-signing",
    certificateProfileName: "patter-public-trust",
    publisherName: "CN=Patter Studio"
  });
  assert.equal(cfg.appId, FROZEN_GA_METADATA.appId);
  assert.equal(cfg.nsis.guid, FROZEN_GA_METADATA.nsisGuid);
  assert.equal(cfg.productName, FROZEN_GA_METADATA.productName);
  assert.deepEqual(cfg.win.signingHashAlgorithms, ["sha256"]);
  assert.equal(cfg.win.sequentialSigning, true);
  pass++;

  // 3. Authenticode verifier requires Valid + timestamped on every binary
  const goodBinaries = [
    { file: "Patter 淅语.exe", status: "Valid", timestamped: true },
    { file: "resources/app.asar.unpacked/native.node", status: "Valid", timestamped: true },
    { file: "Patter-9.0.0-Setup-x64.exe", status: "Valid", timestamped: true }
  ];
  assert.equal(verifyAuthenticodeReport(goodBinaries).ok, true);
  assert.equal(verifyAuthenticodeReport([
    ...goodBinaries,
    { file: "unsigned.node", status: "NotSigned", timestamped: false }
  ]).ok, false);
  pass++;

  // 4. L6 GA Gate passes build readiness while keeping latest.yml locked without explicit user sign-off
  const gaReady = runL6GaReleaseGate({
    version: "9.0.0",
    schemaIds: applied,
    authenticodeEntries: goodBinaries,
    smartAppControlPassed: true,
    latestYmlTouched: false,
    userSignoffToken: null
  });
  assert.equal(gaReady.gaBuildReady, true);
  assert.equal(gaReady.latestYmlPublishAllowed, false);
  assert.equal(gaReady.schemaCount, 28);
  assert.equal(gaReady.authenticodeVerifiedCount, 3);
  pass++;

  // 5. Hard redline: unauthorized latest.yml touch is strictly blocked
  const badYml = runL6GaReleaseGate({
    version: "9.0.0",
    schemaIds: applied,
    authenticodeEntries: goodBinaries,
    smartAppControlPassed: true,
    latestYmlTouched: true,
    userSignoffToken: null
  });
  assert.equal(badYml.gaBuildReady, false);
  assert.ok(badYml.blockers.includes("LATEST_YML_UNAUTHORIZED_TOUCH"));
  pass++;

  // 6. Missing Smart App Control clean-VM verification blocks GA
  const noSac = runL6GaReleaseGate({
    version: "9.0.0",
    schemaIds: applied,
    authenticodeEntries: goodBinaries,
    smartAppControlPassed: false
  });
  assert.equal(noSac.gaBuildReady, false);
  assert.ok(noSac.blockers.includes("SMART_APP_CONTROL_NOT_VERIFIED"));
  pass++;

  // 7. Layer 3 GA attestation panel obeys Ru Celadon zero-ms redline
  const uiPath = path.resolve(__dirname, "../renderer-extension/cockpit/p621/v900GaAttestationPanel.ts");
  const uiSrc = fs.readFileSync(uiPath, "utf8");
  assert.ok(uiSrc.includes("玉润封版"));
  assert.ok(uiSrc.includes("正式通道已锁定"));
  assert.ok(!/\b\d+\s*ms\b/i.test(uiSrc));
  pass++;

  console.log(`verify-900-ga-release-gate: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
