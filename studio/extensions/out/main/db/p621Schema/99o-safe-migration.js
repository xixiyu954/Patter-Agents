"use strict";

/**
 * Patter v8.9.0 — Safe Preview-Data -> Patter-Data Migration & Main Branch Convergence Schema.
 * ASCII order: strictly after 99n-live-dispatch-guard.js (27th schema).
 */

module.exports = {
  id: "p621.99o-safe-migration",
  sql: [
    `CREATE TABLE IF NOT EXISTS p890_migration_audit_runs (
      migration_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL CHECK (mode IN ('dry_run', 'execute', 'rollback')),
      source_dir TEXT NOT NULL,
      target_dir TEXT NOT NULL,
      backup_dir TEXT,
      backup_manifest_sha256 TEXT,
      junction_intact INTEGER NOT NULL DEFAULT 1 CHECK (junction_intact IN (0, 1)),
      files_merged INTEGER NOT NULL DEFAULT 0,
      conflicts_preserved INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('passed', 'completed', 'rolled_back', 'failed')),
      ran_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p890_branch_convergence_checks (
      check_id TEXT PRIMARY KEY,
      source_branch TEXT NOT NULL,
      target_branch TEXT NOT NULL,
      schema_count INTEGER NOT NULL,
      identity_frozen INTEGER NOT NULL CHECK (identity_frozen IN (0, 1)),
      renderer_untouched INTEGER NOT NULL CHECK (renderer_untouched IN (0, 1)),
      latest_yml_untouched INTEGER NOT NULL CHECK (latest_yml_untouched IN (0, 1)),
      ready_to_merge INTEGER NOT NULL CHECK (ready_to_merge IN (0, 1)),
      checked_at TEXT NOT NULL
    );`
  ]
};
