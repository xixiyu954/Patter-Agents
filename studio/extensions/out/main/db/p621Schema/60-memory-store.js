"use strict";

/*
 * Patter v6.4.0 (Round 3) — 跨智能体长期记忆 Schema
 * 增量建表，不升 schema_version，遵循 p621Schema 纪律。
 */

module.exports = {
  id: "p621.60-memory-store",
  name: "60-memory-store",
  sql: [
    `CREATE TABLE IF NOT EXISTS agent_memories (
      id TEXT PRIMARY KEY,
      namespace TEXT NOT NULL DEFAULT 'global',
      scope_agent TEXT NOT NULL DEFAULT 'shared',
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      markdown_relpath TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.8,
      hit_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_agent_memories_ns ON agent_memories (namespace, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS memory_links (
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT 'related',
      weight REAL NOT NULL DEFAULT 1.0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (source_id, target_id, relation)
    )`
  ]
};
