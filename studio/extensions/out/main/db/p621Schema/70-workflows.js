"use strict";

/**
 * Patter v6.6.0 — Visual Workflow & Run Trace Schema (70-workflows)
 * Incremental node:sqlite schema compatible with out/main/db/p621Schema/index.js
 */
module.exports = {
  id: "p621.70-workflows",
  name: "70-workflows",
  sql: [
    `CREATE TABLE IF NOT EXISTS studio_workflows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general',
      dsl_version TEXT NOT NULL DEFAULT 'patter-workflow/0.7.0',
      graph_json TEXT NOT NULL,
      variables_json TEXT NOT NULL DEFAULT '{}',
      is_template INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_studio_workflows_template_updated
      ON studio_workflows (is_template, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS studio_workflow_runs (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      trigger_source TEXT NOT NULL DEFAULT 'manual',
      input_json TEXT NOT NULL DEFAULT '{}',
      output_json TEXT NOT NULL DEFAULT '{}',
      trace_json TEXT NOT NULL DEFAULT '[]',
      checkpoint_json TEXT,
      error_message TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_studio_workflow_runs_wf_started
      ON studio_workflow_runs (workflow_id, started_at DESC)`
  ]
};
