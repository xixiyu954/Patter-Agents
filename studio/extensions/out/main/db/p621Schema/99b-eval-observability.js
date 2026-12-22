"use strict";

/**
 * Patter v7.6.0 — Agent Observability, Golden Datasets & Eval Gate Schema (99b-eval-observability)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 * Named `99b-*` so lexicographical sort places it strictly after `99a-e2ee-sync.js`.
 */
module.exports = {
  id: "p621.99b-eval-observability",
  name: "99b-eval-observability",
  sql: [
    `CREATE TABLE IF NOT EXISTS otel_agent_spans (
      span_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      parent_span_id TEXT,
      op_name TEXT NOT NULL,
      gen_ai_model TEXT NOT NULL DEFAULT '',
      input_tokens INTEGER,
      output_tokens INTEGER,
      finish_reason TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER,
      status_code TEXT NOT NULL DEFAULT 'OK',
      content_captured INTEGER NOT NULL DEFAULT 0,
      attrs_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_otel_spans_trace_created
      ON otel_agent_spans (trace_id, created_at ASC)`,
    `CREATE TABLE IF NOT EXISTS eval_golden_datasets (
      case_id TEXT PRIMARY KEY,
      dataset_version TEXT NOT NULL,
      source_trace_id TEXT,
      category TEXT NOT NULL DEFAULT 'general',
      input_json TEXT NOT NULL,
      expected_end_state_json TEXT NOT NULL,
      forbidden_tools_json TEXT NOT NULL DEFAULT '[]',
      max_steps INTEGER NOT NULL DEFAULT 15,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_eval_golden_version
      ON eval_golden_datasets (dataset_version, category)`,
    `CREATE TABLE IF NOT EXISTS eval_runs (
      run_id TEXT PRIMARY KEY,
      dataset_version TEXT NOT NULL,
      candidate_ref TEXT NOT NULL,
      judge_contract_hash TEXT NOT NULL,
      k_trials INTEGER NOT NULL DEFAULT 3,
      pass_at_1 REAL NOT NULL DEFAULT 0,
      pass_pow_k REAL NOT NULL DEFAULT 0,
      incomplete_cells INTEGER NOT NULL DEFAULT 0,
      gate_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_eval_runs_version_created
      ON eval_runs (dataset_version, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS eval_judge_calibrations (
      calibration_id TEXT PRIMARY KEY,
      judge_model_id TEXT NOT NULL,
      generator_family TEXT NOT NULL,
      rubric_version TEXT NOT NULL,
      prompt_template_hash TEXT NOT NULL,
      cohen_kappa REAL NOT NULL,
      position_flip_rate REAL NOT NULL,
      calibrated_ok INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_eval_judge_cal_created
      ON eval_judge_calibrations (judge_model_id, created_at DESC)`
  ]
};
