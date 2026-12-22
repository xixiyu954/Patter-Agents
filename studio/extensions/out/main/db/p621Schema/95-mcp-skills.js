"use strict";

/**
 * Patter v7.2.0 — MCP Ecosystem Registry, Audit Log & Skill Self-Evolution Schema (95-mcp-skills)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 */
module.exports = {
  id: "p621.95-mcp-skills",
  name: "95-mcp-skills",
  sql: [
    `CREATE TABLE IF NOT EXISTS mcp_servers (
      id TEXT PRIMARY KEY,
      namespace TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      transport TEXT NOT NULL DEFAULT 'stdio',
      command_json TEXT NOT NULL DEFAULT '{}',
      scopes_json TEXT NOT NULL DEFAULT '["read_only"]',
      manifest_sha256 TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      installed_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mcp_servers_enabled
      ON mcp_servers (enabled, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS mcp_audit_log (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      decision TEXT NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      redacted_summary TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mcp_audit_server_created
      ON mcp_audit_log (server_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS skill_evolutions (
      id TEXT PRIMARY KEY,
      skill_name TEXT NOT NULL,
      baseline_sha256 TEXT NOT NULL,
      candidate_sha256 TEXT NOT NULL,
      baseline_score REAL NOT NULL DEFAULT 0,
      candidate_score REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending_review',
      diff_summary TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_skill_evolutions_name_created
      ON skill_evolutions (skill_name, created_at DESC)`
  ]
};
