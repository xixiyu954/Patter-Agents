// out/main/db/p621Schema/40-agent-health.js
"use strict";

module.exports = {
  id: "40-agent-health",
  sql: [
    `CREATE TABLE IF NOT EXISTS agent_health_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      event TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      agent_name TEXT NOT NULL DEFAULT '',
      task_id TEXT NOT NULL DEFAULT '',
      run_id TEXT NOT NULL,
      generation INTEGER NOT NULL DEFAULT 1,
      step_id TEXT NOT NULL DEFAULT '',
      step_name TEXT NOT NULL DEFAULT '',
      health_state TEXT NOT NULL,
      last_heartbeat_at INTEGER NOT NULL DEFAULT 0,
      last_progress_at INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      restart_count INTEGER NOT NULL DEFAULT 0,
      recovery_action TEXT NOT NULL DEFAULT '',
      failure_type TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_agent_health_events_time
      ON agent_health_events(timestamp DESC, id DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_agent_health_events_agent_time
      ON agent_health_events(agent_id, timestamp DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_agent_health_events_run_generation
      ON agent_health_events(run_id, generation, id DESC)`
  ]
};
