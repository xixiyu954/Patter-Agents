"use strict";

/**
 * Patter v8.4.0 — Ed25519 Plugin Supply Chain & Tamper-Evident Compliance Audit Schema.
 * ASCII order: strictly after 99i-a2a-blackboard.js.
 */

module.exports = {
  id: "p621.99j-plugin-supply-audit",
  sql: [
    `CREATE TABLE IF NOT EXISTS p840_signed_plugins (
      plugin_id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      publisher_pubkey_pem TEXT NOT NULL,
      manifest_sha256 TEXT NOT NULL,
      ed25519_sig_b64 TEXT NOT NULL,
      quarantined INTEGER NOT NULL DEFAULT 0 CHECK (quarantined IN (0, 1)),
      verified_at_ms INTEGER NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p840_compliance_audit_chain (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      payload_redacted_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    );`
  ]
};
