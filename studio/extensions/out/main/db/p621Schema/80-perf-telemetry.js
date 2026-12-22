"use strict";

/**
 * Patter v7.0.0 — Performance Telemetry & L3 Acceptance Schema (80-perf-telemetry)
 * Strictly conforms to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 */
module.exports = {
  id: "p621.80-perf-telemetry",
  name: "80-perf-telemetry",
  sql: [
    `CREATE TABLE IF NOT EXISTS perf_snapshots (
      id TEXT PRIMARY KEY,
      boot_ms INTEGER NOT NULL,
      rss_mb REAL NOT NULL,
      heap_used_mb REAL NOT NULL,
      sqlite_journal_mode TEXT NOT NULL DEFAULT 'wal',
      sqlite_integrity_ok INTEGER NOT NULL DEFAULT 1,
      ipc_modules_loaded INTEGER NOT NULL DEFAULT 0,
      captured_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_perf_snapshots_captured
      ON perf_snapshots (captured_at DESC)`,
    `CREATE TABLE IF NOT EXISTS l3_acceptance_runs (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      suite_name TEXT NOT NULL,
      passed_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      report_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_l3_acceptance_created
      ON l3_acceptance_runs (created_at DESC)`
  ]
};
