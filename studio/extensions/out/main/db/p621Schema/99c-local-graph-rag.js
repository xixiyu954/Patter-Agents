"use strict";

/**
 * Patter v7.7.0 — Local Knowledge Graph & Hybrid RAG Schema (99c-local-graph-rag)
 * Conforms strictly to out/main/db/p621Schema/index.js (`id` + `sql[]`).
 * Named `99c-*` so lexicographical sort places it strictly after `99b-eval-observability.js`.
 */
module.exports = {
  id: "p621.99c-local-graph-rag",
  name: "99c-local-graph-rag",
  sql: [
    `CREATE TABLE IF NOT EXISTS kb_collections (
      collection_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      embedding_model TEXT NOT NULL,
      embedding_dim INTEGER NOT NULL,
      chunk_size INTEGER NOT NULL DEFAULT 512,
      chunk_overlap INTEGER NOT NULL DEFAULT 64,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS kb_chunks (
      chunk_id TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      source_path TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      text_content TEXT NOT NULL,
      vector_json TEXT,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_kb_chunks_collection_hash
      ON kb_chunks (collection_id, content_hash)`,
    `CREATE TABLE IF NOT EXISTS kb_graph_entities (
      entity_id TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'concept',
      summary TEXT NOT NULL DEFAULT '',
      source_chunk_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_kb_entities_collection_name
      ON kb_graph_entities (collection_id, canonical_name)`,
    `CREATE TABLE IF NOT EXISTS kb_graph_relations (
      relation_id TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      src_entity_id TEXT NOT NULL,
      dst_entity_id TEXT NOT NULL,
      relation_label TEXT NOT NULL,
      theme_keywords_json TEXT NOT NULL DEFAULT '[]',
      weight REAL NOT NULL DEFAULT 1.0,
      source_chunk_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_kb_relations_src_dst
      ON kb_graph_relations (collection_id, src_entity_id, dst_entity_id)`
  ]
};
