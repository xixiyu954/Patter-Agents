"use strict";

/**
 * Patter v8.1.0 — Local Model Cluster Inference & Hybrid Power-Aware Routing Schema.
 * ASCII order: strictly after 99f-unified-bus-preflight.js.
 */

module.exports = {
  id: "p621.99g-local-cluster-hybrid",
  sql: [
    `CREATE TABLE IF NOT EXISTS p810_local_endpoints (
      endpoint_id TEXT PRIMARY KEY,
      backend_type TEXT NOT NULL CHECK (backend_type IN ('ollama', 'llamacpp', 'vllm')),
      base_url TEXT NOT NULL,
      vram_total_mb INTEGER NOT NULL,
      vram_free_mb INTEGER NOT NULL,
      vram_reserve_mb INTEGER NOT NULL DEFAULT 1024,
      status TEXT NOT NULL CHECK (status IN ('healthy', 'degraded', 'offline')),
      inference_failures INTEGER NOT NULL DEFAULT 0,
      last_probe_ms INTEGER NOT NULL,
      last_error TEXT
    );`,
    `CREATE TABLE IF NOT EXISTS p810_model_residency (
      endpoint_id TEXT NOT NULL,
      model_name TEXT NOT NULL,
      size_mb INTEGER NOT NULL,
      vram_mb INTEGER NOT NULL,
      vram_ratio REAL NOT NULL,
      is_warm INTEGER NOT NULL CHECK (is_warm IN (0, 1)),
      keep_alive_sec INTEGER NOT NULL DEFAULT 300,
      last_seen_ms INTEGER NOT NULL,
      PRIMARY KEY (endpoint_id, model_name)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p810_model_residency_warm
      ON p810_model_residency(model_name, is_warm, vram_ratio);`,
    `CREATE TABLE IF NOT EXISTS p810_hybrid_routing_log (
      route_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      privacy_level TEXT NOT NULL CHECK (privacy_level IN ('strict_local', 'local_preferred', 'cloud_preferred')),
      power_profile TEXT NOT NULL,
      speed_limit_pct INTEGER NOT NULL DEFAULT 100,
      selected_target TEXT,
      target_type TEXT NOT NULL CHECK (target_type IN ('local', 'cloud', 'rejected')),
      fallback_reason TEXT,
      decided_at_ms INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_p810_hybrid_routing_trace
      ON p810_hybrid_routing_log(trace_id, decided_at_ms);`
  ]
};
