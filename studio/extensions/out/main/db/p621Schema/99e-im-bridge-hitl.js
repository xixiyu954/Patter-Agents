"use strict";

/**
 * Patter v7.9.0 — Multi-Channel IM Bridge & Remote HITL Approval Control Plane Schema (99e-im-bridge-hitl)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 * Named `99e-*` so lexicographical sort places it strictly after `99d-proactive-daemon.js`.
 */
module.exports = {
  id: "p621.99e-im-bridge-hitl",
  name: "99e-im-bridge-hitl",
  sql: [
    `CREATE TABLE IF NOT EXISTS im_channel_bindings (
      binding_id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      account_id TEXT NOT NULL,
      agent_id TEXT NOT NULL DEFAULT 'main',
      allow_from_json TEXT NOT NULL DEFAULT '[]',
      dm_only INTEGER NOT NULL DEFAULT 1,
      mention_only_in_group INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_im_bindings_channel_enabled
      ON im_channel_bindings (channel, enabled)`,
    `CREATE TABLE IF NOT EXISTS im_session_mappings (
      session_key TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      external_chat_id TEXT NOT NULL,
      external_sender_id TEXT NOT NULL,
      patter_session_id TEXT NOT NULL,
      last_message_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_im_session_patter
      ON im_session_mappings (patter_session_id, last_message_at DESC)`,
    `CREATE TABLE IF NOT EXISTS im_remote_approvals (
      approval_id TEXT PRIMARY KEY,
      action_hash TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      allowed_approvers_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      responder_id TEXT,
      expires_at INTEGER NOT NULL,
      resolved_at INTEGER,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_im_approvals_status_expires
      ON im_remote_approvals (status, expires_at ASC)`,
    `CREATE TABLE IF NOT EXISTS im_audit_log (
      log_id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      direction TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      session_key TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_im_audit_created
      ON im_audit_log (created_at DESC)`
  ]
};
