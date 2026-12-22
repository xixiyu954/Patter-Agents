"use strict";

/**
 * Patter v7.5.0 — Multi-Device E2EE Sync & Checkpoint Resume Schema (99a-e2ee-sync)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 * Named `99a-*` so lexicographical sort places it strictly after `99-voice-companion.js`.
 */
module.exports = {
  id: "p621.99a-e2ee-sync",
  name: "99a-e2ee-sync",
  sql: [
    `CREATE TABLE IF NOT EXISTS sync_devices (
      device_id TEXT PRIMARY KEY,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'win32',
      pub_key_fingerprint TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      last_hlc TEXT NOT NULL DEFAULT '',
      last_sync_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_devices_status
      ON sync_devices (status, last_sync_at DESC)`,
    `CREATE TABLE IF NOT EXISTS sync_oplog_crdt (
      op_id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      field_key TEXT NOT NULL,
      hlc_ts TEXT NOT NULL,
      device_id TEXT NOT NULL,
      tombstone INTEGER NOT NULL DEFAULT 0,
      ciphertext_b64 TEXT NOT NULL,
      iv_b64 TEXT NOT NULL,
      auth_tag_b64 TEXT NOT NULL,
      aad_json TEXT NOT NULL,
      synced_remote INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_oplog_entity_field
      ON sync_oplog_crdt (entity_type, entity_id, field_key, hlc_ts DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_oplog_outbox
      ON sync_oplog_crdt (synced_remote, created_at ASC)`,
    `CREATE TABLE IF NOT EXISTS sync_checkpoints (
      checkpoint_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      source_device_id TEXT NOT NULL,
      dag_wave_index INTEGER NOT NULL DEFAULT 0,
      state_hash TEXT NOT NULL,
      handoff_summary TEXT NOT NULL DEFAULT '',
      payload_encrypted_b64 TEXT NOT NULL,
      hlc_ts TEXT NOT NULL,
      resumed_by_device_id TEXT,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_checkpoints_task_hlc
      ON sync_checkpoints (task_id, hlc_ts DESC)`,
    `CREATE TABLE IF NOT EXISTS sync_conflicts (
      conflict_id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      field_key TEXT NOT NULL,
      local_hlc TEXT NOT NULL,
      remote_hlc TEXT NOT NULL,
      local_snapshot TEXT NOT NULL,
      remote_snapshot TEXT NOT NULL,
      resolution_strategy TEXT NOT NULL DEFAULT 'pending_review',
      resolved_at INTEGER,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_conflicts_pending
      ON sync_conflicts (resolution_strategy, created_at DESC)`
  ]
};
