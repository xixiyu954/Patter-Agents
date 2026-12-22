"use strict";

/**
 * Patter v7.4.0 — Multimodal Voice & Realtime Desktop Companion Schema (99-voice-companion)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 */
module.exports = {
  id: "p621.99-voice-companion",
  name: "99-voice-companion",
  sql: [
    `CREATE TABLE IF NOT EXISTS voice_sessions (
      id TEXT PRIMARY KEY,
      transport_mode TEXT NOT NULL DEFAULT 'cloud_realtime',
      privacy_mode INTEGER NOT NULL DEFAULT 0,
      vad_mode TEXT NOT NULL DEFAULT 'auto',
      barge_in_count INTEGER NOT NULL DEFAULT 0,
      avg_latency_ms INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_voice_sessions_started
      ON voice_sessions (started_at DESC)`,
    `CREATE TABLE IF NOT EXISTS voice_turns (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      transcript_redacted TEXT NOT NULL DEFAULT '',
      played_ms INTEGER NOT NULL DEFAULT 0,
      interrupted INTEGER NOT NULL DEFAULT 0,
      screen_context_masked INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_voice_turns_session_created
      ON voice_turns (session_id, created_at ASC)`
  ]
};
