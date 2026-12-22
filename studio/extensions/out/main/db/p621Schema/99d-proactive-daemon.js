"use strict";

/**
 * Patter v7.8.0 — Proactive Background Daemon, Scheduler & Event Triggers Schema (99d-proactive-daemon)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 * Named `99d-*` so lexicographical sort places it strictly after `99c-local-graph-rag.js`.
 */
module.exports = {
  id: "p621.99d-proactive-daemon",
  name: "99d-proactive-daemon",
  sql: [
    `CREATE TABLE IF NOT EXISTS daemon_triggers (
      trigger_id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      schedule_spec TEXT NOT NULL DEFAULT '',
      misfire_policy TEXT NOT NULL DEFAULT 'coalesce_once',
      enabled INTEGER NOT NULL DEFAULT 1,
      permission_expires_at INTEGER,
      max_daily_runs INTEGER NOT NULL DEFAULT 24,
      daily_budget_usd REAL NOT NULL DEFAULT 1.0,
      last_fired_at INTEGER,
      next_fire_at INTEGER,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_daemon_triggers_enabled_next
      ON daemon_triggers (enabled, next_fire_at ASC)`,
    `CREATE TABLE IF NOT EXISTS daemon_idempotency_keys (
      idempotency_key TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'claimed',
      result_json TEXT NOT NULL DEFAULT '{}',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_daemon_idempotency_expires
      ON daemon_idempotency_keys (expires_at ASC)`,
    `CREATE TABLE IF NOT EXISTS daemon_run_ledger (
      run_id TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL,
      cost_usd REAL NOT NULL DEFAULT 0,
      backoff_until INTEGER,
      error_message TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_daemon_runs_trigger_created
      ON daemon_run_ledger (trigger_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS daemon_briefings (
      briefing_id TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      title TEXT NOT NULL,
      summary_md TEXT NOT NULL,
      delivered INTEGER NOT NULL DEFAULT 0,
      deferred_quiet_hours INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_daemon_briefings_delivered
      ON daemon_briefings (delivered, created_at DESC)`
  ]
};
