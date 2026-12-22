"use strict";

/**
 * Patter v8.5.0 — Chaos Soak Testing, Memory Leak Watchdog & Runtime Security Baseline Schema.
 * ASCII order: strictly after 99j-plugin-supply-audit.js.
 */

module.exports = {
  id: "p621.99k-chaos-soak-guard",
  sql: [
    `CREATE TABLE IF NOT EXISTS p850_memory_soak_samples (
      sample_id INTEGER PRIMARY KEY AUTOINCREMENT,
      heap_used_mb REAL NOT NULL,
      rss_mb REAL NOT NULL,
      active_listeners INTEGER NOT NULL DEFAULT 0,
      leak_slope_mb_per_min REAL NOT NULL DEFAULT 0,
      healed_action TEXT,
      sampled_at_ms INTEGER NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p850_chaos_runs (
      run_id TEXT PRIMARY KEY,
      scenario TEXT NOT NULL,
      injected_faults INTEGER NOT NULL,
      recovered_faults INTEGER NOT NULL,
      passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
      ran_at_ms INTEGER NOT NULL
    );`
  ]
};
