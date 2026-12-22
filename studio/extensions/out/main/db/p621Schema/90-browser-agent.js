"use strict";

/**
 * Patter v7.1.0 — Browser & Desktop Autonomous Agent Schema (90-browser-agent)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 */
module.exports = {
  id: "p621.90-browser-agent",
  name: "90-browser-agent",
  sql: [
    `CREATE TABLE IF NOT EXISTS browser_sessions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      observation_mode TEXT NOT NULL DEFAULT 'hybrid',
      status TEXT NOT NULL DEFAULT 'running',
      budget_json TEXT NOT NULL DEFAULT '{}',
      step_count INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_browser_sessions_task_started
      ON browser_sessions (task_id, started_at DESC)`,
    `CREATE TABLE IF NOT EXISTS browser_action_recordings (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      target_origin TEXT NOT NULL DEFAULT '',
      steps_json TEXT NOT NULL DEFAULT '[]',
      params_schema_json TEXT NOT NULL DEFAULT '{}',
      success_streak INTEGER NOT NULL DEFAULT 0,
      chain_hash TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_browser_recordings_origin_updated
      ON browser_action_recordings (target_origin, updated_at DESC)`
  ]
};
