"use strict";

/**
 * Patter v8.4.0 — Tamper-Evident Hash-Chained Compliance Audit Exporter
 * Redacts PII/secrets automatically and exports verifiable JSONL / CSV bundles.
 */

const crypto = require("node:crypto");
const { redactPayload } = require("./unifiedGovernanceBus800");

const GENESIS_HASH = "0".repeat(64);
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const validTime = value => Number.isSafeInteger(value) && value >= 0;

function computeEntryHash(prevHash, seq, eventType, actorId, payloadJson, createdAtMs) {
  return crypto
    .createHash("sha256")
    .update(`${prevHash}|${seq}|${eventType}|${actorId}|${payloadJson}|${createdAtMs}`)
    .digest("hex");
}

function createComplianceAuditLog() {
  const entries = [];

  function append({ eventType, actorId, payload = {}, nowMs = Date.now() }) {
    if (!nonempty(eventType) || !nonempty(actorId) || !validTime(nowMs)) {
      throw new TypeError("Audit entries require an event, actor and valid timestamp");
    }
    const seq = entries.length + 1;
    const prevHash = entries.length > 0 ? entries[entries.length - 1].entryHash : GENESIS_HASH;
    const redacted = redactPayload(payload, false);
    const payloadJson = JSON.stringify(redacted);
    const entryHash = computeEntryHash(prevHash, seq, eventType, actorId, payloadJson, nowMs);
    const entry = {
      seq,
      eventType: String(eventType),
      actorId: String(actorId),
      payload: JSON.parse(payloadJson),
      payloadJson,
      prevHash,
      entryHash,
      createdAtMs: nowMs
    };
    entries.push(entry);
    return structuredClone(entry);
  }

  function verifyChain(chain = entries) {
    if (!Array.isArray(chain)) return { ok: false, reason: "INVALID_CHAIN" };
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < chain.length; i++) {
      const e = chain[i];
      if (!e || e.seq !== i + 1 || !nonempty(e.eventType) || !nonempty(e.actorId) ||
          !validTime(e.createdAtMs) || !nonempty(e.payloadJson) || !e.payload || typeof e.payload !== "object") {
        return { ok: false, brokenAtSeq: i + 1, reason: "INVALID_ENTRY" };
      }
      try {
        if (JSON.stringify(e.payload) !== e.payloadJson) {
          return { ok: false, brokenAtSeq: e.seq, reason: "PAYLOAD_MISMATCH" };
        }
      } catch {
        return { ok: false, brokenAtSeq: e.seq, reason: "INVALID_PAYLOAD" };
      }
      if (e.prevHash !== expectedPrev) {
        return { ok: false, brokenAtSeq: e.seq, reason: "PREV_HASH_MISMATCH" };
      }
      const recomputed = computeEntryHash(e.prevHash, e.seq, e.eventType, e.actorId, e.payloadJson, e.createdAtMs);
      if (recomputed !== e.entryHash) {
        return { ok: false, brokenAtSeq: e.seq, reason: "ENTRY_HASH_TAMPERED" };
      }
      expectedPrev = e.entryHash;
    }
    return { ok: true, count: chain.length, headHash: expectedPrev };
  }

  function exportJsonl() {
    return entries.map((e) => JSON.stringify(e)).join("\n");
  }

  function exportCsv() {
    const fields = ["seq", "eventType", "actorId", "payloadJson", "prevHash", "entryHash", "createdAtMs"];
    const quote = value => {
      let text = String(value);
      if (/^\s*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    return [fields.join(","), ...entries.map(e => fields.map(key => quote(e[key])).join(","))].join("\r\n");
  }

  function snapshot() {
    const { count, headHash } = verifyChain();
    return Object.freeze({ count, headHash, sha256: crypto.createHash("sha256").update(exportJsonl()).digest("hex") });
  }

  return { append, verifyChain, exportJsonl, exportCsv, snapshot, getEntries: () => structuredClone(entries) };
}

module.exports = { GENESIS_HASH, createComplianceAuditLog };
