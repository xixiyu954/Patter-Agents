"use strict";

const crypto = require("node:crypto");

function sha256Hex(text) {
  return crypto.createHash("sha256").update(String(text || ""), "utf8").digest("hex");
}

function tokenizeWeighted(text) {
  const raw = String(text || "").toLowerCase();
  const weights = new Map();
  for (const w of raw.match(/[a-z0-9_]+/g) || []) {
    weights.set(w, Math.max(weights.get(w) || 0, 2.5));
  }
  const cjkChars = raw.match(/[\u4e00-\u9fff]/g) || [];
  for (let i = 0; i < cjkChars.length; i++) {
    weights.set(cjkChars[i], Math.max(weights.get(cjkChars[i]) || 0, 1.0));
    if (i < cjkChars.length - 1) {
      const bg = cjkChars[i] + cjkChars[i + 1];
      weights.set(bg, Math.max(weights.get(bg) || 0, 2.2));
    }
  }
  return weights;
}

function indexComplexDocument({ docId, pages = [], tables = [] }) {
  if (!docId || typeof docId !== "string") {
    throw new TypeError("docId is required");
  }
  const chunks = [];
  const indexedAt = new Date().toISOString();

  for (const page of pages) {
    const pageNumber = Number(page.pageNumber);
    const paragraphs = String(page.text || "")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const para of paragraphs) {
      chunks.push({
        chunkId: crypto.randomUUID(),
        docId,
        chunkKind: "text",
        pageNumber,
        tableIndex: null,
        rowIndex: null,
        colHeaders: null,
        contentText: para,
        contentSha256: sha256Hex(para),
        badge: `[p.${pageNumber}]`,
        indexedAt
      });
    }
  }

  for (const table of tables) {
    const pageNumber = Number(table.pageNumber);
    const tableIndex = Number(table.tableIndex);
    const headers = Array.isArray(table.headers) ? table.headers.map(String) : [];
    const rows = Array.isArray(table.rows) ? table.rows : [];
    rows.forEach((row, idx) => {
      const cells = Array.isArray(row) ? row.map(String) : [];
      const rowText = headers.length
        ? cells.map((c, ci) => `${headers[ci] || `列${ci + 1}`}: ${c}`).join(" | ")
        : cells.join(" | ");
      chunks.push({
        chunkId: crypto.randomUUID(),
        docId,
        chunkKind: "table_row",
        pageNumber,
        tableIndex,
        rowIndex: idx + 1,
        colHeaders: headers,
        contentText: rowText,
        contentSha256: sha256Hex(rowText),
        badge: `[p.${pageNumber} · 表${tableIndex} · 第${idx + 1}行]`,
        indexedAt
      });
    });
  }

  return { docId, chunks };
}

function queryWithProvenance({ index, query, topK = 3, exactTerms = false }) {
  const limit = Math.max(1, Math.min(20, Math.floor(Number(topK) || 3)));
  const qNorm = String(query || "").trim().toLowerCase();
  const qWeights = tokenizeWeighted(qNorm);
  const terms = exactTerms ? qNorm.split(/\s+/).filter(Boolean) : [];
  if ((!terms.length && qWeights.size === 0) || !index || !Array.isArray(index.chunks)) {
    return [];
  }

  let totalWeight = 0;
  for (const w of qWeights.values()) totalWeight += w;

  const seenHashes = new Set();
  const scored = [];
  for (const chunk of index.chunks) {
    const cNorm = String(chunk.contentText || "").toLowerCase();
    if (exactTerms && !terms.every(term => cNorm.includes(term))) continue;
    const cTokens = tokenizeWeighted(cNorm);
    let matchedWeight = 0;
    for (const [tok, w] of qWeights.entries()) {
      if (cTokens.has(tok)) matchedWeight += w;
    }
    if (!exactTerms && matchedWeight <= 0) continue;
    let score = totalWeight ? matchedWeight / totalWeight : 1;
    if (qNorm.length >= 2 && cNorm.includes(qNorm)) {
      score += 0.35; // verbatim phrase boost
    }
    scored.push({ chunk, score });
  }

  scored.sort((a, b) => b.score - a.score);

  const results = [];
  for (const { chunk, score } of scored) {
    if (seenHashes.has(chunk.contentSha256)) continue;
    seenHashes.add(chunk.contentSha256);
    results.push({
      chunkId: chunk.chunkId,
      docId: chunk.docId,
      chunkKind: chunk.chunkKind,
      pageNumber: chunk.pageNumber,
      tableIndex: chunk.tableIndex,
      rowIndex: chunk.rowIndex,
      badge: chunk.badge,
      snippet: chunk.contentText,
      contentSha256: chunk.contentSha256,
      score: Number(score.toFixed(3))
    });
    if (results.length >= limit) break;
  }

  return results;
}

module.exports = {
  indexComplexDocument,
  queryWithProvenance
};
