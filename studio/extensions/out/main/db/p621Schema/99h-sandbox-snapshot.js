"use strict";

/**
 * Patter v8.2.0 — Sandbox Workspace Isolation & Atomic Snapshot Rollback Schema.
 * ASCII order: strictly after 99g-local-cluster-hybrid.js.
 */

module.exports = {
  id: "p621.99h-sandbox-snapshot",
  sql: [
    `CREATE TABLE IF NOT EXISTS p820_workspace_snapshots (
      snapshot_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      branch_ref TEXT NOT NULL,
      manifest_sha256 TEXT NOT NULL,
      file_count INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'rolled_back', 'pruned')),
      created_at_ms INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p820_snapshots_ws
      ON p820_workspace_snapshots(workspace_id, created_at_ms);`,
    `CREATE TABLE IF NOT EXISTS p820_script_precheck_log (
      check_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      script_sha256 TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('allow', 'require_hitl', 'block')),
      matched_rules TEXT NOT NULL,
      checked_at_ms INTEGER NOT NULL
    );`
  ]
};
