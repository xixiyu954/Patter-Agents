"use strict";

module.exports = {
  id: "05-datadir",
  sql: [
    `CREATE TABLE IF NOT EXISTS p621_migration_log (
      id TEXT PRIMARY KEY NOT NULL,
      state TEXT NOT NULL,
      source_dir TEXT NOT NULL,
      target_dir TEXT NOT NULL,
      copied_files INTEGER NOT NULL DEFAULT 0 CHECK (copied_files >= 0),
      verified_files INTEGER NOT NULL DEFAULT 0 CHECK (verified_files >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      failure_code TEXT
    )`,
  ],
};
