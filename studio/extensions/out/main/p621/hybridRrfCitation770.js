"use strict";

const { normalizeVector } = require("./localGraphIndex770");

const DEFAULT_RRF_K = 60;

function tokenizeText(text) {
  const str = String(text || "").toLowerCase();
  const tokens = [];
  // Match Latin/numeric words or individual CJK characters (plus bigrams for CJK precision)
  const latinMatches = str.match(/[a-z0-9_+#.-]+/g) || [];
  for (const w of latinMatches) {
    if (w.length > 0) tokens.push(w);
  }
  const cjkChars = str.match(/[\u4e00-\u9fff]/g) || [];
  for (let i = 0; i < cjkChars.length; i += 1) {
    tokens.push(cjkChars[i]);
    if (i + 1 < cjkChars.length) {
      tokens.push(cjkChars[i] + cjkChars[i + 1]);
    }
  }
  return tokens;
}

function bm25ScoreChunks(chunks, query, options = {}) {
  const k1 = options.k1 ?? 1.5;
  const b = options.b ?? 0.75;
  const qTokens = Array.from(new Set(tokenizeText(query)));
  if (!qTokens.length || !chunks.length) return [];

  const docs = chunks.map(c => ({
    chunkId: c.chunkId,
    tokens: tokenizeText(c.text)
  }));
  const avgDl = docs.reduce((s, d) => s + d.tokens.length, 0) / docs.length || 1;
  const N = docs.length;

  const df = Object.create(null);
  for (const qt of qTokens) {
    df[qt] = 0;
    for (const d of docs) {
      if (d.tokens.includes(qt)) df[qt] += 1;
    }
  }

  const scored = [];
  for (const d of docs) {
    const tfMap = Object.create(null);
    for (const tok of d.tokens) {
      tfMap[tok] = (tfMap[tok] || 0) + 1;
    }
    let score = 0;
    for (const qt of qTokens) {
      const tf = tfMap[qt] || 0;
      if (tf === 0) continue;
      const idf = Math.log(1 + (N - df[qt] + 0.5) / (df[qt] + 0.5));
      const denom = tf + k1 * (1 - b + b * (d.tokens.length / avgDl));
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    if (score > 0) {
      scored.push({ chunkId: d.chunkId, score });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score || (a.chunkId < bItem.chunkId ? -1 : 1));
  return scored;
}

function cosineScoreChunks(chunks, queryVec, expectedDim) {
  const qNorm = normalizeVector(queryVec, expectedDim);
  const scored = [];
  for (const c of chunks || []) {
    if (!Array.isArray(c.vector)) continue;
    const cNorm = normalizeVector(c.vector, expectedDim);
    let dot = 0;
    for (let i = 0; i < qNorm.length; i += 1) {
      dot += qNorm[i] * cNorm[i];
    }
    scored.push({ chunkId: c.chunkId, score: dot });
  }
  scored.sort((a, bItem) => bItem.score - a.score || (a.chunkId < bItem.chunkId ? -1 : 1));
  return scored;
}

function reciprocalRankFusion(rankedLists, options = {}) {
  const k = options.k ?? DEFAULT_RRF_K;
  const weights = options.weights || [];
  const scoreMap = new Map();

  (rankedLists || []).forEach((list, listIdx) => {
    const weight = typeof weights[listIdx] === "number" ? weights[listIdx] : 1.0;
    (list || []).forEach((item, rankIdx) => {
      const id = typeof item === "string" ? item : item.chunkId;
      if (!id) return;
      const contrib = weight / (k + rankIdx + 1);
      scoreMap.set(id, (scoreMap.get(id) || 0) + contrib);
    });
  });

  const fused = Array.from(scoreMap.entries()).map(([chunkId, rrfScore]) => ({
    chunkId,
    rrfScore: Number(rrfScore.toFixed(6))
  }));
  fused.sort((a, bItem) => bItem.rrfScore - a.rrfScore || (a.chunkId < bItem.chunkId ? -1 : 1));
  return fused;
}

function dualLevelGraphRetrieve(graphStore, options = {}) {
  const queryLower = String(options.query || "").toLowerCase();
  const mode = options.mode || "hybrid"; // 'low' | 'high' | 'hybrid'
  const matchedEntities = [];
  const matchedRelations = [];
  const chunkScoreMap = new Map();

  const bumpChunk = (chunkId, delta) => {
    chunkScoreMap.set(chunkId, (chunkScoreMap.get(chunkId) || 0) + delta);
  };

  if (mode === "low" || mode === "hybrid") {
    for (const ent of graphStore.entities.values()) {
      if (queryLower.includes(ent.canonicalName)) {
        matchedEntities.push(ent.entityId);
        for (const cid of ent.sourceChunkIds) bumpChunk(cid, 2.0);
        // 1-hop neighborhood expansion
        for (const rel of graphStore.relations.values()) {
          if (rel.srcKey === ent.canonicalName || rel.dstKey === ent.canonicalName) {
            for (const cid of rel.sourceChunkIds) bumpChunk(cid, 1.0 * rel.weight);
          }
        }
      }
    }
  }

  if (mode === "high" || mode === "hybrid") {
    for (const rel of graphStore.relations.values()) {
      const hitTheme = rel.themeKeywords.some(kw => queryLower.includes(kw));
      const hitLabel = queryLower.includes(rel.relationLabel);
      if (hitTheme || hitLabel) {
        matchedRelations.push(rel.relationId);
        for (const cid of rel.sourceChunkIds) bumpChunk(cid, 1.5 * rel.weight);
      }
    }
  }

  const rankedChunks = Array.from(chunkScoreMap.entries())
    .map(([chunkId, score]) => ({ chunkId, score }))
    .sort((a, bItem) => bItem.score - a.score || (a.chunkId < bItem.chunkId ? -1 : 1));

  return {
    mode,
    matchedEntities,
    matchedRelations,
    rankedChunks
  };
}

function verifyCitationsStrict(claims, retrievedChunks, options = {}) {
  const minOverlapRatio = options.minOverlapRatio ?? 0.4;
  const chunkMap = new Map((retrievedChunks || []).map(c => [c.chunkId, c]));
  const results = [];
  let ungroundedCount = 0;

  for (const claim of claims || []) {
    const citedIds = Array.isArray(claim.citedChunkIds) ? claim.citedChunkIds : [];
    const verifiedChunkIds = [];
    const invalidChunkIds = [];

    for (const cid of citedIds) {
      const chunk = chunkMap.get(cid);
      if (!chunk) {
        invalidChunkIds.push(cid);
        continue;
      }
      // If verbatim quote provided, require exact substring match against immutable stored chunk
      if (claim.verbatimQuote) {
        if (chunk.text.includes(claim.verbatimQuote)) {
          verifiedChunkIds.push(cid);
        } else {
          invalidChunkIds.push(cid);
        }
      } else {
        const claimTokens = Array.from(new Set(tokenizeText(claim.text)));
        const chunkTokenSet = new Set(tokenizeText(chunk.text));
        const overlap = claimTokens.filter(t => chunkTokenSet.has(t)).length;
        const ratio = claimTokens.length > 0 ? overlap / claimTokens.length : 0;
        if (ratio >= minOverlapRatio) {
          verifiedChunkIds.push(cid);
        } else {
          invalidChunkIds.push(cid);
        }
      }
    }

    const grounded = verifiedChunkIds.length > 0;
    if (!grounded) ungroundedCount += 1;

    results.push({
      claimId: claim.claimId,
      grounded,
      status: grounded ? "verified" : "ungrounded_defect",
      verifiedChunkIds,
      invalidChunkIds
    });
  }

  return {
    totalClaims: results.length,
    ungroundedCount,
    allGrounded: ungroundedCount === 0,
    results
  };
}

module.exports = {
  DEFAULT_RRF_K,
  tokenizeText,
  bm25ScoreChunks,
  cosineScoreChunks,
  reciprocalRankFusion,
  dualLevelGraphRetrieve,
  verifyCitationsStrict
};
