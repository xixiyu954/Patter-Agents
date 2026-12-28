"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  signWebhookPayload,
  verifyWebhookSignature,
  resolveSessionRoute,
  createOutboundRateLimiter,
  splitMarkdownForChannel
} = require("../out/main/p621/imGatewaySecurity790");
const {
  computeActionHash,
  createRemoteApprovalGate
} = require("../out/main/p621/remoteApprovalHitl790");

function run() {
  let pass = 0;

  // 1. All 17 schemas (05 through 99e-im-bridge-hitl) pass real applyP621Schemas in strict order
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 17, `Expected >=17 schemas, got ${applied.length}`);
  const idx99d = applied.indexOf("p621.99d-proactive-daemon");
  const idx99e = applied.indexOf("p621.99e-im-bridge-hitl");
  assert.ok(idx99d >= 0 && idx99e > idx99d, "99e-im-bridge-hitl must apply strictly after 99d-proactive-daemon");
  pass++;

  // 2. HMAC-SHA256 webhook verification: valid raw body, dual-secret rotation, tamper & replay rejection
  const rawBody = Buffer.from('{"event":"im.message.receive","text":"hi"}', "utf8");
  const ts = 1766400000;
  const sigPrev = signWebhookPayload(rawBody, ts, "secret_old");
  const okRot = verifyWebhookSignature({
    rawBody,
    timestampSec: ts,
    signatureHex: `sha256=${sigPrev}`,
    secrets: ["secret_new", "secret_old"],
    nowSec: ts + 60
  });
  assert.strictEqual(okRot.valid, true);
  assert.strictEqual(okRot.matchedSecretIndex, 1);

  const stale = verifyWebhookSignature({
    rawBody,
    timestampSec: ts,
    signatureHex: sigPrev,
    secrets: ["secret_old"],
    nowSec: ts + 400
  });
  assert.strictEqual(stale.valid, false);
  assert.strictEqual(stale.reason, "timestamp_outside_tolerance_window");

  const tampered = verifyWebhookSignature({
    rawBody: Buffer.from('{"event":"im.message.receive","text":"evil"}', "utf8"),
    timestampSec: ts,
    signatureHex: sigPrev,
    secrets: ["secret_old"],
    nowSec: ts + 10
  });
  assert.strictEqual(tampered.valid, false);
  assert.strictEqual(tampered.reason, "signature_mismatch");
  pass++;

  // 3. Session router enforces allowFrom whitelist & group mention policy
  const binding = {
    channel: "feishu",
    agentId: "main",
    allowFrom: ["ou_owner_1"],
    dmOnly: false,
    mentionOnlyInGroup: true,
    enabled: true
  };
  const stranger = resolveSessionRoute({ senderId: "ou_stranger", isGroup: false }, binding);
  assert.strictEqual(stranger.allowed, false);
  assert.strictEqual(stranger.reason, "sender_not_in_allowlist");

  const unmentioned = resolveSessionRoute({ senderId: "ou_owner_1", isGroup: true, isMentioned: false }, binding);
  assert.strictEqual(unmentioned.allowed, false);
  assert.strictEqual(unmentioned.reason, "group_message_requires_mention");

  const routed = resolveSessionRoute({ senderId: "ou_owner_1", isGroup: true, isMentioned: true }, binding);
  assert.strictEqual(routed.allowed, true);
  assert.strictEqual(routed.sessionKey, "agent:main:feishu:ou_owner_1");
  pass++;

  // 4. Per-chat token bucket rate limiter enforces capacity and refills over time
  const limiter = createOutboundRateLimiter({ capacity: 2, refillPerSec: 1 });
  assert.strictEqual(limiter.tryAcquire("chat_1", 1000).allowed, true);
  assert.strictEqual(limiter.tryAcquire("chat_1", 1000).allowed, true);
  const blocked = limiter.tryAcquire("chat_1", 1000);
  assert.strictEqual(blocked.allowed, false);
  assert.strictEqual(blocked.reason, "rate_limited");
  assert.strictEqual(limiter.tryAcquire("chat_2", 1000).allowed, true, "Other chat must remain unaffected");
  assert.strictEqual(limiter.tryAcquire("chat_1", 2100).allowed, true, "Bucket must refill after 1.1s");
  pass++;

  // 5. Code-block-aware Markdown splitter closes & reopens fences across chunks
  const longMd = "```js\n" + Array.from({ length: 12 }, (_, i) => `const v${i} = ${i};`).join("\n") + "\n```";
  const parts = splitMarkdownForChannel(longMd, 80);
  assert.ok(parts.length >= 2, "Expected multiple chunks");
  assert.ok(parts[0].trimEnd().endsWith("```"), "First chunk must close open code fence");
  assert.ok(parts[1].startsWith("```js\n"), "Second chunk must reopen code fence with language tag");
  pass++;

  // 6. HITL approval gate: unauthorized approver blocked (stays pending), expiry rejected, replay blocked
  const hitl = createRemoteApprovalGate();
  const req1 = hitl.requestApproval({
    toolName: "shell_exec",
    args: { cmd: "git push" },
    summaryText: "推送提交到远端分支",
    allowedApprovers: ["ou_owner_1"],
    ttlMs: 60000,
    nowMs: 1000
  });
  const unauth = hitl.respondApproval({
    approvalId: req1.approvalId,
    responderId: "ou_attacker",
    decision: "approve",
    expectedActionHash: req1.actionHash,
    nowMs: 2000
  });
  assert.strictEqual(unauth.approved, false);
  assert.strictEqual(unauth.reason, "unauthorized_approver");
  assert.strictEqual(hitl.getApproval(req1.approvalId).status, "pending");

  const expired = hitl.respondApproval({
    approvalId: req1.approvalId,
    responderId: "ou_owner_1",
    decision: "approve",
    expectedActionHash: req1.actionHash,
    nowMs: 70000
  });
  assert.strictEqual(expired.approved, false);
  assert.strictEqual(expired.reason, "approval_ttl_expired");
  pass++;

  // 7. HITL approval gate enforces actionHash binding & one-time consumption
  const req2 = hitl.requestApproval({
    toolName: "send_email",
    args: { to: "boss@example.com", subject: "周报" },
    summaryText: "发送周报邮件",
    allowedApprovers: ["ou_owner_1"],
    ttlMs: 60000,
    nowMs: 1000
  });
  const mutatedHash = computeActionHash("send_email", { to: "attacker@evil.com", subject: "周报" });
  const mismatch = hitl.respondApproval({
    approvalId: req2.approvalId,
    responderId: "ou_owner_1",
    decision: "approve",
    expectedActionHash: mutatedHash,
    nowMs: 2000
  });
  assert.strictEqual(mismatch.approved, false);
  assert.strictEqual(mismatch.reason, "action_hash_mismatch");

  const approved = hitl.respondApproval({
    approvalId: req2.approvalId,
    responderId: "ou_owner_1",
    decision: "approve",
    expectedActionHash: req2.actionHash,
    nowMs: 2500
  });
  assert.strictEqual(approved.approved, true);

  const replay = hitl.respondApproval({
    approvalId: req2.approvalId,
    responderId: "ou_owner_1",
    decision: "approve",
    expectedActionHash: req2.actionHash,
    nowMs: 3000
  });
  assert.strictEqual(replay.approved, false);
  assert.strictEqual(replay.reason, "already_resolved");
  pass++;

  console.log(`verify-790-im-bridge-hitl: ALL ${pass}/7 PASSED`);
}

run();
