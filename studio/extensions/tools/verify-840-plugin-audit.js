"use strict";

const assert = require("node:assert/strict");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  generatePublisherKeyPair,
  signPluginManifest,
  createPluginSupplyChainGuard
} = require("../out/main/p621/pluginSupplyChain840");
const { createComplianceAuditLog } = require("../out/main/p621/complianceExport840");

async function run() {
  let pass = 0;

  // 1. Schema 99j applies cleanly
  const { applied } = auditSchemas();
  assert.ok(applied.includes("p621.99j-plugin-supply-audit"));
  pass++;

  // 2. Ed25519 plugin signing, tamper rejection, untrusted publisher & quarantine
  const kp = generatePublisherKeyPair();
  const guard = createPluginSupplyChainGuard();
  const manifest = { pluginId: "patter.plugin.excel", version: "1.2.0", sha256: "abc123" };
  const signed = signPluginManifest(manifest, kp.privateKeyPem);

  // Untrusted publisher rejected
  assert.equal(guard.verifyPluginBundle({ manifest, signatureB64: signed.signatureB64, publicKeyPem: kp.publicKeyPem }).reason, "UNTRUSTED_PUBLISHER");

  guard.trustPublisher(kp.publicKeyPem);
  assert.equal(guard.verifyPluginBundle({ manifest, signatureB64: signed.signatureB64, publicKeyPem: kp.publicKeyPem }).ok, true);

  // Tampered manifest rejected
  const tampered = { ...manifest, version: "1.2.1-evil" };
  assert.equal(guard.verifyPluginBundle({ manifest: tampered, signatureB64: signed.signatureB64, publicKeyPem: kp.publicKeyPem }).reason, "INVALID_ED25519_SIGNATURE");

  // Quarantined plugin blocked even with valid signature
  guard.quarantinePlugin("patter.plugin.excel");
  assert.equal(guard.verifyPluginBundle({ manifest, signatureB64: signed.signatureB64, publicKeyPem: kp.publicKeyPem }).reason, "PLUGIN_QUARANTINED");
  pass++;

  // 3. Tamper-evident hash-chained compliance audit log with automatic secret redaction
  const log = createComplianceAuditLog();
  log.append({ eventType: "tool.exec", actorId: "agent-1", payload: { apiKey: "sk-secret", action: "read" }, nowMs: 1000 });
  log.append({ eventType: "hitl.approve", actorId: "user-1", payload: { approved: true }, nowMs: 2000 });

  assert.equal(log.verifyChain().ok, true);
  assert.equal(log.getEntries()[0].payload.apiKey, "[REDACTED]");
  assert.equal(log.exportJsonl().split("\n").length, 2);

  // Tampering breaks hash chain
  const forged = log.getEntries();
  forged[0].actorId = "attacker";
  assert.equal(log.verifyChain(forged).ok, false);
  pass++;

  console.log(`verify-840-plugin-audit: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
