"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  chunkDocumentIncremental,
  sanitizeFts5Query,
  normalizeVector,
  createGraphStore,
  upsertGraphTriples
} = require("../out/main/p621/localGraphIndex770");
const {
  bm25ScoreChunks,
  cosineScoreChunks,
  reciprocalRankFusion,
  dualLevelGraphRetrieve,
  verifyCitationsStrict
} = require("../out/main/p621/hybridRrfCitation770");

function run() {
  let pass = 0;

  // 1. All 15 schemas (05 through 99c-local-graph-rag) pass real applyP621Schemas in strict order
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 15, `Expected >=15 schemas, got ${applied.length}`);
  const idx99b = applied.indexOf("p621.99b-eval-observability");
  const idx99c = applied.indexOf("p621.99c-local-graph-rag");
  assert.ok(idx99b >= 0 && idx99c > idx99b, "99c-local-graph-rag must apply strictly after 99b-eval-observability");
  pass++;

  // 2. Incremental chunking skips unchanged content hashes and emits only modified chunks
  const firstPass = chunkDocumentIncremental(
    { sourcePath: "docs/patter.md", text: "A".repeat(120) + "B".repeat(120) },
    { chunkSize: 120, chunkOverlap: 0 }
  );
  assert.strictEqual(firstPass.changedChunks.length, 2);
  const existingHashes = firstPass.allChunks.map(c => c.contentHash);

  const secondPass = chunkDocumentIncremental(
    { sourcePath: "docs/patter.md", text: "A".repeat(120) + "C".repeat(120) },
    { chunkSize: 120, chunkOverlap: 0, existingHashes }
  );
  assert.strictEqual(secondPass.skippedHashes.length, 1);
  assert.strictEqual(secondPass.changedChunks.length, 1);
  assert.ok(secondPass.changedChunks[0].text.startsWith("C"));
  pass++;

  // 3. FTS5 query sanitizer strips unsafe syntax; vector normalizer enforces dimension & unit norm
  const safeFts = sanitizeFts5Query('C++ "unterminated OR NEAR/2 (foo)');
  assert.strictEqual(safeFts, '"C++" "unterminated" "2" "foo"');
  const unit = normalizeVector([3, 4], 2);
  assert.ok(Math.abs(unit[0] - 0.6) < 1e-6 && Math.abs(unit[1] - 0.8) < 1e-6);
  assert.throws(() => normalizeVector([1, 2, 3], 2), /dimension mismatch/i);
  pass++;

  // 4. LightRAG graph upsert deduplicates entities & relations across chunks and accumulates weight
  const graph = createGraphStore();
  upsertGraphTriples(graph, [
    { src: "Patter", dst: "SQLite WAL", relation: "uses", themeKeywords: ["storage", "local-first"] }
  ], "chk_1");
  const stat2 = upsertGraphTriples(graph, [
    { src: " patter ", dst: "sqlite wal", relation: "USES", themeKeywords: ["persistence"] }
  ], "chk_2");
  assert.strictEqual(stat2.entityCount, 2);
  assert.strictEqual(stat2.relationCount, 1);
  const rel = Array.from(graph.relations.values())[0];
  assert.strictEqual(rel.weight, 2);
  assert.deepStrictEqual(rel.sourceChunkIds, ["chk_1", "chk_2"]);
  pass++;

  // 5. BM25 + cosine + RRF hybrid fusion ranks dual-signal chunk #1
  const chunks = [
    { chunkId: "c_lex", text: "SQLite FTS5 error code E_LOCKED recovery guide", vector: [0.1, 0.9] },
    { chunkId: "c_both", text: "SQLite FTS5 hybrid RRF vector search local architecture", vector: [0.95, 0.05] },
    { chunkId: "c_vec", text: "Semantic embedding space cosine similarity", vector: [0.99, 0.01] }
  ];
  const lexRank = bm25ScoreChunks(chunks, "SQLite FTS5 hybrid");
  const vecRank = cosineScoreChunks(chunks, [1.0, 0.0], 2);
  const fused = reciprocalRankFusion([lexRank, vecRank], { k: 60, weights: [1.0, 1.0] });
  assert.strictEqual(fused[0].chunkId, "c_both", "Chunk strong in both BM25 and vector must rank first under RRF");
  pass++;

  // 6. Dual-level graph retrieval handles low-level entity queries & high-level theme queries
  const lowRes = dualLevelGraphRetrieve(graph, { query: "What does Patter use?", mode: "low" });
  assert.strictEqual(lowRes.matchedEntities.length, 1);
  assert.strictEqual(lowRes.rankedChunks.length, 2);

  const highRes = dualLevelGraphRetrieve(graph, { query: "Explain local-first persistence architecture", mode: "high" });
  assert.strictEqual(highRes.matchedRelations.length, 1);
  assert.strictEqual(highRes.rankedChunks.length, 2);
  pass++;

  // 7. Deterministic citation verifier approves grounded claims and flags hallucinated/ungrounded claims
  const citeCheck = verifyCitationsStrict(
    [
      {
        claimId: "cl_ok",
        text: "SQLite FTS5 supports hybrid RRF vector search",
        verbatimQuote: "hybrid RRF vector search",
        citedChunkIds: ["c_both"]
      },
      {
        claimId: "cl_fake_id",
        text: "Invented fact",
        citedChunkIds: ["c_nonexistent"]
      },
      {
        claimId: "cl_wrong_quote",
        text: "Unrelated hallucination",
        verbatimQuote: "Quantum blockchain hypervisor",
        citedChunkIds: ["c_both"]
      }
    ],
    chunks
  );
  assert.strictEqual(citeCheck.allGrounded, false);
  assert.strictEqual(citeCheck.ungroundedCount, 2);
  assert.strictEqual(citeCheck.results[0].status, "verified");
  assert.strictEqual(citeCheck.results[1].status, "ungrounded_defect");
  assert.strictEqual(citeCheck.results[2].status, "ungrounded_defect");
  pass++;

  console.log(`verify-770-local-graph-rag: ALL ${pass}/7 PASSED`);
}

run();
