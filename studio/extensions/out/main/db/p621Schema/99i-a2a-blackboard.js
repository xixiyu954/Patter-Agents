"use strict";

/**
 * Patter v8.3.0 — Multi-Agent Shared Blackboard, A2A Handoff & Conflict Arbitration Schema.
 * ASCII order: strictly after 99h-sandbox-snapshot.js.
 */

module.exports = {
  id: "p621.99i-a2a-blackboard",
  sql: [
    `CREATE TABLE IF NOT EXISTS p830_blackboard_entries (
      key TEXT PRIMARY KEY,
      owner_agent TEXT NOT NULL,
      generation INTEGER NOT NULL DEFAULT 1,
      value_json TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p830_a2a_handoffs (
      handoff_id TEXT PRIMARY KEY,
      from_agent TEXT NOT NULL,
      to_agent TEXT NOT NULL,
      capability_tag TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected', 'completed')),
      created_at_ms INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p830_handoffs_to
      ON p830_a2a_handoffs(to_agent, status, created_at_ms);`
  ]
};
