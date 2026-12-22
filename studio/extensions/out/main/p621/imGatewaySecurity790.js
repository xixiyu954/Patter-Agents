"use strict";

const crypto = require("node:crypto");

const DEFAULT_REPLAY_WINDOW_SEC = 300;
const CHANNEL_MAX_CHARS = {
  telegram: 4096,
  discord: 2000,
  feishu: 4000
};

function signWebhookPayload(rawBody, timestampSec, secret) {
  const rawBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const prefix = Buffer.from(`${timestampSec}.`, "utf8");
  return crypto
    .createHmac("sha256", String(secret))
    .update(Buffer.concat([prefix, rawBuf]))
    .digest("hex");
}

function timingSafeHexEqual(aHex, bHex) {
  if (typeof aHex !== "string" || typeof bHex !== "string" || aHex.length !== bHex.length) {
    return false;
  }
  const aBuf = Buffer.from(aHex, "utf8");
  const bBuf = Buffer.from(bHex, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyWebhookSignature(params) {
  const {
    rawBody,
    timestampSec,
    signatureHex,
    secrets,
    nowSec = Math.floor(Date.now() / 1000),
    toleranceSec = DEFAULT_REPLAY_WINDOW_SEC
  } = params || {};

  if (!Number.isFinite(timestampSec)) {
    return { valid: false, reason: "invalid_timestamp" };
  }
  // Stateless timestamp tolerance gate runs FIRST before HMAC computation
  if (Math.abs(nowSec - timestampSec) > toleranceSec) {
    return { valid: false, reason: "timestamp_outside_tolerance_window" };
  }
  const secretList = Array.isArray(secrets) ? secrets : [secrets];
  const provided = String(signatureHex || "").replace(/^sha256=/i, "");
  for (let i = 0; i < secretList.length; i += 1) {
    const expected = signWebhookPayload(rawBody, timestampSec, secretList[i]);
    if (timingSafeHexEqual(expected, provided)) {
      return { valid: true, matchedSecretIndex: i };
    }
  }
  return { valid: false, reason: "signature_mismatch" };
}

function resolveSessionRoute(inbound, binding) {
  if (!binding || !binding.enabled) {
    return { allowed: false, reason: "channel_binding_disabled" };
  }
  const allowFrom = new Set(binding.allowFrom || []);
  if (!allowFrom.has(inbound.senderId)) {
    return { allowed: false, reason: "sender_not_in_allowlist" };
  }
  if (inbound.isGroup) {
    if (binding.dmOnly) {
      return { allowed: false, reason: "group_chat_blocked_dm_only" };
    }
    if (binding.mentionOnlyInGroup && !inbound.isMentioned) {
      return { allowed: false, reason: "group_message_requires_mention" };
    }
  }
  const agentId = binding.agentId || "main";
  const sessionKey = `agent:${agentId}:${binding.channel}:${inbound.senderId}`;
  return {
    allowed: true,
    agentId,
    sessionKey
  };
}

function createOutboundRateLimiter(options = {}) {
  const capacity = options.capacity ?? 20;
  const refillPerMs = (options.refillPerSec ?? (20 / 60)) / 1000;
  const buckets = new Map();

  function tryAcquire(chatKey, nowMs = Date.now()) {
    let bucket = buckets.get(chatKey);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: nowMs };
      buckets.set(chatKey, bucket);
    } else if (nowMs > bucket.lastRefillMs) {
      const gained = (nowMs - bucket.lastRefillMs) * refillPerMs;
      bucket.tokens = Math.min(capacity, bucket.tokens + gained);
      bucket.lastRefillMs = nowMs;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, remainingTokens: Math.floor(bucket.tokens) };
    }
    const waitMs = Math.ceil((1 - bucket.tokens) / refillPerMs);
    return { allowed: false, reason: "rate_limited", retryAfterMs: waitMs };
  }

  return { tryAcquire };
}

function splitMarkdownForChannel(text, maxChars = 2000) {
  const str = String(text || "");
  if (str.length <= maxChars) return [str];

  const lines = str.split("\n");
  const chunks = [];
  let current = "";
  let openFence = null; // e.g., "```js"

  const flush = () => {
    if (!current) return;
    if (openFence) {
      chunks.push(`${current}\n\`\`\``);
      current = `${openFence}\n`;
    } else {
      chunks.push(current);
      current = "";
    }
  };

  for (const line of lines) {
    const reserve = openFence ? 6 : 0;
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length + reserve > maxChars && current.trim().length > 0) {
      flush();
      current = current ? `${current}${line}` : line;
    } else {
      current = candidate;
    }

    const fenceMatch = line.match(/^```(\w*)/);
    if (fenceMatch) {
      if (!openFence) {
        openFence = fenceMatch[0];
      } else {
        openFence = null;
      }
    }
  }

  if (current) {
    chunks.push(current);
  }
  return chunks;
}

module.exports = {
  DEFAULT_REPLAY_WINDOW_SEC,
  CHANNEL_MAX_CHARS,
  signWebhookPayload,
  verifyWebhookSignature,
  resolveSessionRoute,
  createOutboundRateLimiter,
  splitMarkdownForChannel
};
