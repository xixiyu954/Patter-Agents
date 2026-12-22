"use strict";

// Blueprint 4: task auto-archive overlay. Non-destructive: conversations and
// messages are never deleted; archiving only records a marker row.
module.exports = {
  id: "50-archive",
  sql: [
    `CREATE TABLE IF NOT EXISTS task_archive (
      conversation_id TEXT PRIMARY KEY NOT NULL,
      archived_at TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT 'auto-7d'
    )`,
  ],
};
