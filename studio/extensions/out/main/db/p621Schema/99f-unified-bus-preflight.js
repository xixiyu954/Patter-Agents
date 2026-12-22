"use strict";

/**
 * Patter v8.0.0 — Unified Governance Bus, Policy Decision Records,
 * Circuit Breakers & Windows Release Preflight Audit Schema.
 * ASCII order: strictly after 99e-im-bridge-hitl.js.
 */

module.exports = {
  id: "p621.99f-unified-bus-preflight",
  sql: [
    `CREATE TABLE IF NOT EXISTS p800_bus_events (
      event_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      span_id TEXT NOT NULL,
      parent_span_id TEXT,
      topic TEXT NOT NULL,
      source_engine TEXT NOT NULL,
      boundary TEXT NOT NULL,
      content_capture INTEGER NOT NULL DEFAULT 0,
      payload_summary TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p800_bus_events_trace
      ON p800_bus_events(trace_id, created_at_ms);`,
    `CREATE TABLE IF NOT EXISTS p800_policy_decisions (
      decision_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      span_id TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      boundary TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('allow', 'modify', 'deny')),
      rule_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      decided_at_ms INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p800_policy_decisions_boundary
      ON p800_policy_decisions(boundary, verdict, decided_at_ms);`,
    `CREATE TABLE IF NOT EXISTS p800_circuit_breakers (
      engine_id TEXT PRIMARY KEY,
      state TEXT NOT NULL CHECK (state IN ('closed', 'open', 'half_open')),
      failure_count INTEGER NOT NULL DEFAULT 0,
      opened_at_ms INTEGER,
      cooldown_ms INTEGER NOT NULL DEFAULT 60000,
      last_error TEXT,
      updated_at_ms INTEGER NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p800_release_preflight_runs (
      run_id TEXT PRIMARY KEY,
      app_version TEXT NOT NULL,
      electron_version TEXT NOT NULL,
      overall_ok INTEGER NOT NULL CHECK (overall_ok IN (0, 1)),
      passed_count INTEGER NOT NULL,
      failed_count INTEGER NOT NULL,
      checks_json TEXT NOT NULL,
      audited_at_ms INTEGER NOT NULL
    );`
  ]
};
