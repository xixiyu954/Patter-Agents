"use strict";

/**
 * Patter v8.7.0 — Real Hardware Hard-Boundary Closure Schema
 * Covers: WAL crash recovery audit, 8h long-soak telemetry, physical dual-machine HLC sync conflicts,
 * and real microphone offline VAD/ASR sessions.
 * ASCII order: strictly after 99l-release-freeze.js (25th schema).
 */

module.exports = {
  id: "p621.99m-real-hardware-soak",
  sql: [
    `CREATE TABLE IF NOT EXISTS p870_crash_recovery_journal (
      id TEXT PRIMARY KEY,
      boot_session_id TEXT NOT NULL,
      unclean_shutdown INTEGER NOT NULL DEFAULT 0 CHECK (unclean_shutdown IN (0, 1)),
      quick_check_result TEXT NOT NULL,
      pending_ops_found INTEGER NOT NULL DEFAULT 0,
      ops_replayed INTEGER NOT NULL DEFAULT 0,
      ops_rolled_back INTEGER NOT NULL DEFAULT 0,
      wal_size_bytes INTEGER NOT NULL DEFAULT 0,
      wal_checkpoint_triggered INTEGER NOT NULL DEFAULT 0 CHECK (wal_checkpoint_triggered IN (0, 1)),
      recovered_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p870_long_soak_telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      sampled_at TEXT NOT NULL,
      rss_bytes INTEGER NOT NULL,
      heap_used_bytes INTEGER NOT NULL,
      external_bytes INTEGER NOT NULL DEFAULT 0,
      wal_bytes INTEGER NOT NULL DEFAULT 0,
      active_handles INTEGER NOT NULL DEFAULT 0,
      heap_slope_mb_per_sample REAL NOT NULL DEFAULT 0,
      health_grade TEXT NOT NULL CHECK (health_grade IN ('极速', '畅通', '稳定', '需关注'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p870_soak_run_time ON p870_long_soak_telemetry(run_id, sampled_at);`,
    `CREATE TABLE IF NOT EXISTS p870_sync_conflict_queue (
      conflict_id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      local_device_id TEXT NOT NULL,
      remote_device_id TEXT NOT NULL,
      local_hlc TEXT NOT NULL,
      remote_hlc TEXT NOT NULL,
      local_sha256 TEXT NOT NULL,
      remote_sha256 TEXT NOT NULL,
      local_snapshot_json TEXT NOT NULL,
      remote_snapshot_json TEXT NOT NULL,
      resolution TEXT NOT NULL DEFAULT 'pending' CHECK (resolution IN ('pending', 'keep_local', 'keep_remote', 'keep_both')),
      detected_at TEXT NOT NULL,
      resolved_at TEXT
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p870_conflict_status ON p870_sync_conflict_queue(resolution, detected_at);`,
    `CREATE TABLE IF NOT EXISTS p870_live_speech_sessions (
      session_id TEXT PRIMARY KEY,
      device_label TEXT NOT NULL,
      vad_energy_threshold REAL NOT NULL DEFAULT 0.018,
      segment_count INTEGER NOT NULL DEFAULT 0,
      transcript_text TEXT NOT NULL DEFAULT '',
      interrupted_by_unplug INTEGER NOT NULL DEFAULT 0 CHECK (interrupted_by_unplug IN (0, 1)),
      started_at TEXT NOT NULL,
      ended_at TEXT
    );`
  ]
};
