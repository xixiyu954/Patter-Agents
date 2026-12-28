"use strict";

/**
 * Patter v8.6.0 (Round 22 Final Convergence) — Release Freeze Manifest & L5 Sign-Off Schema.
 * ASCII order: strictly after 99k-chaos-soak-guard.js (24th and final p621Schema in v8 line).
 */

module.exports = {
  id: "p621.99l-release-freeze",
  sql: [
    `CREATE TABLE IF NOT EXISTS p860_release_freeze_manifests (
      freeze_id TEXT PRIMARY KEY,
      release_tag TEXT NOT NULL,
      schema_count INTEGER NOT NULL,
      engine_count INTEGER NOT NULL,
      bundle_sha256 TEXT NOT NULL,
      l5_gate_ok INTEGER NOT NULL CHECK (l5_gate_ok IN (0, 1)),
      frozen_at_ms INTEGER NOT NULL
    );`
  ]
};
