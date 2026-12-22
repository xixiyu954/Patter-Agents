"use strict";

/**
 * Patter v7.3.0 — Smart Model Router, Semantic Cache & Budget Governor Schema (98-model-router)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 */
module.exports = {
  id: "p621.98-model-router",
  name: "98-model-router",
  sql: [
    `CREATE TABLE IF NOT EXISTS model_routing_logs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL DEFAULT '',
      routing_version TEXT NOT NULL DEFAULT 'v7.3.0-r1',
      complexity_score INTEGER NOT NULL DEFAULT 0,
      tier TEXT NOT NULL,
      selected_model TEXT NOT NULL,
      cache_hit INTEGER NOT NULL DEFAULT 0,
      sticky_hit INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_model_routing_session_created
      ON model_routing_logs (session_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS budget_ledger (
      id TEXT PRIMARY KEY,
      scope_key TEXT NOT NULL UNIQUE,
      period_key TEXT NOT NULL,
      spent_usd REAL NOT NULL DEFAULT 0,
      limit_usd REAL NOT NULL DEFAULT 5.0,
      low_water_ratio REAL NOT NULL DEFAULT 0.2,
      circuit_open INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_budget_ledger_period
      ON budget_ledger (period_key, updated_at DESC)`
  ]
};
