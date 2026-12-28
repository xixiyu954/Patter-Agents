"use strict";

const crypto = require("node:crypto");

const DEFAULT_CHUNK_SIZE = 512;
const DEFAULT_CHUNK_OVERLAP = 64;

function sha256Hex(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

function chunkDocumentIncremental(doc, options = {}) {
  if (!doc || typeof doc.text !== "string" || !doc.sourcePath) {
    throw new TypeError("doc with sourcePath and text is required");
  }
  const chunkSize = Number.isInteger(options.chunkSize) && options.chunkSize > 0
    ? options.chunkSize
    : DEFAULT_CHUNK_SIZE;
  const chunkOverlap = Number.isInteger(options.chunkOverlap) && options.chunkOverlap >= 0 && options.chunkOverlap < chunkSize
    ? options.chunkOverlap
    : Math.min(DEFAULT_CHUNK_OVERLAP, Math.floor(chunkSize / 4));
  const existingHashes = new Set(options.existingHashes || []);
  const step = chunkSize - chunkOverlap;

  const text = doc.text.trim();
  const allChunks = [];
  const changedChunks = [];
  const skippedHashes = [];

  if (!text) {
    return { allChunks, changedChunks, skippedHashes };
  }

  // Shift both sides of a boundary together. Splitting a surrogate pair
  // would replace each half with U+FFFD when hashing or persisting UTF-8.
  const boundary = offset => text.codePointAt(offset - 1) > 0xffff ? offset + 1 : offset;
  let idx = 0;
  for (let start = 0; start < text.length; start += step) {
    const end = boundary(start + chunkSize);
    const slice = text.slice(boundary(start), end);
    if (!slice) continue;
    const contentHash = sha256Hex(`${doc.sourcePath}::${slice}`);
    const chunk = {
      chunkId: `chk_${contentHash.slice(0, 12)}_${idx}`,
      sourcePath: doc.sourcePath,
      chunkIndex: idx,
      contentHash,
      text: slice
    };
    allChunks.push(chunk);
    if (existingHashes.has(contentHash)) {
      skippedHashes.push(contentHash);
    } else {
      changedChunks.push(chunk);
    }
    idx += 1;
    if (end >= text.length) break;
  }

  return { allChunks, changedChunks, skippedHashes };
}

function sanitizeFts5Query(rawQuery) {
  const cleaned = String(rawQuery || "")
    .replace(/["'`*^{}()[\]:;\\|<>/]/g, " ")
    .replace(/\b(AND|OR|NOT|NEAR)\b/gi, " ")
    .trim();
  if (!cleaned) return "";
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  return tokens.map(t => `"${t}"`).join(" ");
}

function normalizeVector(vec, expectedDim) {
  if (!Array.isArray(vec) || vec.length === 0) {
    throw new TypeError("Vector must be a non-empty numeric array");
  }
  if (Number.isInteger(expectedDim) && vec.length !== expectedDim) {
    throw new Error(`Embedding dimension mismatch: expected ${expectedDim}, got ${vec.length}`);
  }
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const v = vec[i];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new TypeError(`Invalid vector component at index ${i}`);
    }
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) {
    throw new Error("Zero-norm vector cannot be normalized");
  }
  return vec.map(v => v / norm);
}

function createGraphStore() {
  return {
    entities: new Map(),
    relations: new Map()
  };
}

function canonicalKey(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function upsertGraphTriples(graphStore, triples, chunkId) {
  if (!graphStore || !graphStore.entities || !graphStore.relations) {
    throw new TypeError("Valid graphStore is required");
  }
  let entitiesMerged = 0;
  let relationsMerged = 0;

  for (const t of triples || []) {
    if (!t || !t.src || !t.dst || !t.relation) continue;

    for (const nodeSpec of [
      { name: t.src, type: t.srcType || "concept", summary: t.srcSummary || "" },
      { name: t.dst, type: t.dstType || "concept", summary: t.dstSummary || "" }
    ]) {
      const key = canonicalKey(nodeSpec.name);
      const existing = graphStore.entities.get(key);
      if (existing) {
        if (chunkId && !existing.sourceChunkIds.includes(chunkId)) {
          existing.sourceChunkIds.push(chunkId);
        }
        if (nodeSpec.summary && !existing.summary.includes(nodeSpec.summary)) {
          existing.summary = existing.summary ? `${existing.summary}; ${nodeSpec.summary}` : nodeSpec.summary;
        }
        entitiesMerged += 1;
      } else {
        graphStore.entities.set(key, {
          entityId: `ent_${sha256Hex(key).slice(0, 10)}`,
          canonicalName: key,
          displayName: nodeSpec.name.trim(),
          entityType: nodeSpec.type,
          summary: nodeSpec.summary,
          sourceChunkIds: chunkId ? [chunkId] : []
        });
      }
    }

    const srcKey = canonicalKey(t.src);
    const dstKey = canonicalKey(t.dst);
    const relLabel = canonicalKey(t.relation);
    const relKey = `${srcKey}::${relLabel}::${dstKey}`;
    const existingRel = graphStore.relations.get(relKey);
    const themes = Array.isArray(t.themeKeywords) ? t.themeKeywords.map(canonicalKey).filter(Boolean) : [];

    if (existingRel) {
      existingRel.weight += 1;
      if (chunkId && !existingRel.sourceChunkIds.includes(chunkId)) {
        existingRel.sourceChunkIds.push(chunkId);
      }
      for (const kw of themes) {
        if (!existingRel.themeKeywords.includes(kw)) {
          existingRel.themeKeywords.push(kw);
        }
      }
      relationsMerged += 1;
    } else {
      graphStore.relations.set(relKey, {
        relationId: `rel_${sha256Hex(relKey).slice(0, 10)}`,
        srcKey,
        dstKey,
        relationLabel: relLabel,
        themeKeywords: themes,
        weight: 1,
        sourceChunkIds: chunkId ? [chunkId] : []
      });
    }
  }

  return {
    entityCount: graphStore.entities.size,
    relationCount: graphStore.relations.size,
    entitiesMerged,
    relationsMerged
  };
}

module.exports = {
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CHUNK_OVERLAP,
  chunkDocumentIncremental,
  sanitizeFts5Query,
  normalizeVector,
  createGraphStore,
  upsertGraphTriples
};
