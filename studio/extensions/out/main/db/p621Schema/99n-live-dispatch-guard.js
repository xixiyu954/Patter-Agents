"use strict";

/**
 * Patter v8.8.0 — Live Paid Dispatch Guard & Complex Document Provenance Schema.
 * ASCII order: strictly after 99m-real-hardware-soak.js (26th schema).
 */

module.exports = {
  id: "p621.99n-live-dispatch-guard",
  sql: [
    `CREATE TABLE IF NOT EXISTS p880_dispatch_budget_ledger (
      entry_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      day_key TEXT NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('reserve', 'settle', 'refund')),
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'CNY',
      created_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p880_budget_day ON p880_dispatch_budget_ledger(day_key, entry_type);`,
    `CREATE TABLE IF NOT EXISTS p880_dispatch_scope_grants (
      grant_id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      allowed_tools_json TEXT NOT NULL,
      max_spend_cents INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
      granted_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p880_dispatch_execution_runs (
      run_id TEXT PRIMARY KEY,
      phase TEXT NOT NULL CHECK (phase IN ('plan_only', 'awaiting_grant', 'executing', 'completed', 'aborted', 'blocked')),
      grant_id TEXT,
      estimated_cents INTEGER NOT NULL DEFAULT 0,
      actual_cents INTEGER NOT NULL DEFAULT 0,
      block_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS p880_doc_provenance_chunks (
      chunk_id TEXT PRIMARY KEY,
      doc_id TEXT NOT NULL,
      chunk_kind TEXT NOT NULL CHECK (chunk_kind IN ('text', 'table_row')),
      page_number INTEGER NOT NULL,
      table_index INTEGER,
      row_index INTEGER,
      col_headers_json TEXT,
      content_text TEXT NOT NULL,
      content_sha256 TEXT NOT NULL,
      indexed_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p880_prov_doc_page ON p880_doc_provenance_chunks(doc_id, page_number);`
  ]
};
