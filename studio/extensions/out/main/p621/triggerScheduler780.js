"use strict";

const crypto = require("node:crypto");

const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BASE_BACKOFF_MS = 1000;
const DEFAULT_MAX_BACKOFF_MS = 5 * 60 * 1000;
const MAX_CATCHUP_FIRES = 3;

function canonicalizeValue(val) {
  if (val === null || typeof val !== "object") {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  const sorted = {};
  for (const key of Object.keys(val).sort()) {
    sorted[key] = canonicalizeValue(val[key]);
  }
  return sorted;
}

function canonicalizePayloadHash(payload) {
  const canonicalJson = JSON.stringify(canonicalizeValue(payload));
  return crypto.createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}

function createIdempotencyGate(options = {}) {
  const ttlMs = options.ttlMs || DEFAULT_IDEMPOTENCY_TTL_MS;
  const store = new Map();

  function claim(key, payload, nowMs = Date.now()) {
    const payloadHash = canonicalizePayloadHash(payload);
    const effectiveKey = key ? String(key) : payloadHash;
    const existing = store.get(effectiveKey);

    if (existing && existing.expiresAt > nowMs) {
      return {
        allowed: false,
        reason: "duplicate_within_ttl",
        idempotencyKey: effectiveKey,
        payloadHash: existing.payloadHash,
        cachedResult: existing.result
      };
    }

    store.set(effectiveKey, {
      idempotencyKey: effectiveKey,
      payloadHash,
      status: "claimed",
      result: null,
      expiresAt: nowMs + ttlMs,
      createdAt: nowMs
    });

    return {
      allowed: true,
      idempotencyKey: effectiveKey,
      payloadHash
    };
  }

  function complete(key, result) {
    const rec = store.get(String(key));
    if (rec) {
      rec.status = "completed";
      rec.result = result;
    }
  }

  return { claim, complete, size: () => store.size };
}

function computeBackoffMs(attempt, options = {}) {
  const safeAttempt = Math.max(0, Number(attempt) || 0);
  const baseMs = options.baseMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxMs = options.maxMs ?? DEFAULT_MAX_BACKOFF_MS;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const randFn = typeof options.randFn === "function" ? options.randFn : Math.random;

  const expDelay = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const jitter = Math.floor(expDelay * jitterRatio * randFn());
  return Math.min(maxMs, expDelay + jitter);
}

function reconcileMisfiresOnResume(triggers, params) {
  const { suspendedAtMs, resumedAtMs } = params || {};
  const actions = [];
  const scheduled = new Set();
  if (!Array.isArray(triggers) || !Number.isSafeInteger(resumedAtMs) || resumedAtMs <= 0) return actions;
  if (suspendedAtMs !== undefined &&
      (!Number.isSafeInteger(suspendedAtMs) || suspendedAtMs < 0 || suspendedAtMs > resumedAtMs)) return actions;

  for (const trig of triggers) {
    if (trig?.enabled !== true || typeof trig.triggerId !== "string" || !trig.triggerId.trim() ||
        !Number.isSafeInteger(trig.intervalMs) || trig.intervalMs < 60_000 ||
        !Number.isSafeInteger(trig.nextFireAt) || trig.nextFireAt <= 0) {
      continue;
    }
    if (resumedAtMs < trig.nextFireAt) {
      continue;
    }
    const missedCount = Math.floor((resumedAtMs - trig.nextFireAt) / trig.intervalMs) + 1;
    const policy = trig.misfirePolicy === undefined ? "coalesce_once" : trig.misfirePolicy;
    let firesToRun = 0;

    if (policy === "coalesce_once") {
      firesToRun = 1;
    } else if (policy === "skip_missed") {
      firesToRun = 0;
    } else if (policy === "fire_all_capped") {
      firesToRun = Math.min(missedCount, MAX_CATCHUP_FIRES);
    } else continue;

    const nextScheduledAt = trig.nextFireAt + missedCount * trig.intervalMs;
    if (!Number.isSafeInteger(nextScheduledAt) || nextScheduledAt <= resumedAtMs) continue;
    if (scheduled.has(trig.triggerId)) continue;
    scheduled.add(trig.triggerId);
    actions.push({
      triggerId: trig.triggerId,
      policy,
      missedCount,
      firesToRun,
      nextScheduledAt
    });
  }

  return actions;
}

module.exports = {
  DEFAULT_IDEMPOTENCY_TTL_MS,
  DEFAULT_BASE_BACKOFF_MS,
  DEFAULT_MAX_BACKOFF_MS,
  MAX_CATCHUP_FIRES,
  canonicalizePayloadHash,
  createIdempotencyGate,
  computeBackoffMs,
  reconcileMisfiresOnResume
};
