"use strict";

/**
 * Patter v8.4.0 — Ed25519 Plugin Supply-Chain Verification & Quarantine Plane
 * Native Node.js crypto Ed25519 signing/verification + SHA-256 manifest digest + quarantine control.
 */

const crypto = require("node:crypto");

function canonicalManifest(manifest = {}) {
  const sorted = {};
  for (const k of Object.keys(manifest).sort()) {
    sorted[k] = manifest[k];
  }
  return JSON.stringify(sorted);
}

function generatePublisherKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  };
}

function signPluginManifest(manifest, privateKeyPem) {
  const payload = Buffer.from(canonicalManifest(manifest), "utf8");
  const digest = crypto.createHash("sha256").update(payload).digest("hex");
  const signatureB64 = crypto.sign(null, payload, privateKeyPem).toString("base64");
  return { manifestSha256: digest, signatureB64 };
}

function createPluginSupplyChainGuard() {
  const trustedPublishers = new Set();
  const quarantinedPlugins = new Set();

  function trustPublisher(publicKeyPem) {
    trustedPublishers.add(String(publicKeyPem).trim());
  }

  function quarantinePlugin(pluginId) {
    quarantinedPlugins.add(String(pluginId));
  }

  function verifyPluginBundle({ manifest, signatureB64, publicKeyPem }) {
    if (!manifest || !manifest.pluginId) {
      return { ok: false, reason: "INVALID_MANIFEST" };
    }
    if (quarantinedPlugins.has(manifest.pluginId)) {
      return { ok: false, reason: "PLUGIN_QUARANTINED" };
    }
    const pub = String(publicKeyPem || "").trim();
    if (!trustedPublishers.has(pub)) {
      return { ok: false, reason: "UNTRUSTED_PUBLISHER" };
    }
    const payload = Buffer.from(canonicalManifest(manifest), "utf8");
    const sigBuf = Buffer.from(String(signatureB64 || ""), "base64");
    const valid = crypto.verify(null, payload, pub, sigBuf);
    if (!valid) {
      return { ok: false, reason: "INVALID_ED25519_SIGNATURE" };
    }
    return {
      ok: true,
      pluginId: manifest.pluginId,
      manifestSha256: crypto.createHash("sha256").update(payload).digest("hex")
    };
  }

  return {
    trustPublisher,
    quarantinePlugin,
    verifyPluginBundle
  };
}

module.exports = {
  canonicalManifest,
  generatePublisherKeyPair,
  signPluginManifest,
  createPluginSupplyChainGuard
};
