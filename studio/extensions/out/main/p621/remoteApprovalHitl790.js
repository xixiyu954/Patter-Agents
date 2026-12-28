"use strict";

const crypto = require("node:crypto");
const { canonicalizePayloadHash } = require("./triggerScheduler780");

const DEFAULT_APPROVAL_TTL_MS = 5 * 60 * 1000;

function computeActionHash(toolName, args) {
  return canonicalizePayloadHash({
    toolName: String(toolName || ""),
    args: args === undefined ? null : args
  });
}

function createRemoteApprovalGate() {
  const approvals = new Map();

  function requestApproval(params) {
    const {
      toolName,
      args,
      summaryText,
      allowedApprovers,
      ttlMs = DEFAULT_APPROVAL_TTL_MS,
      nowMs = Date.now()
    } = params || {};

    if (params?.source !== undefined && params.source !== "drill") {
      throw new TypeError("Only local approval drills are available");
    }
    if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(ttlMs) ||
        ttlMs <= 0 || !Number.isSafeInteger(nowMs + ttlMs)) {
      throw new TypeError("Invalid approval time or TTL");
    }
    if (typeof toolName !== "string" || !toolName.trim() || !Array.isArray(allowedApprovers) ||
        allowedApprovers.length === 0 || [...allowedApprovers].some(id => typeof id !== "string" || !id.trim())) {
      throw new TypeError("toolName and non-empty allowedApprovers list are required");
    }

    const approvalId = `apr_${crypto.randomBytes(6).toString("hex")}`;
    const actionHash = computeActionHash(toolName, args);
    const record = {
      approvalId,
      actionHash,
      toolName,
      summaryText: String(summaryText || toolName),
      allowedApprovers: new Set(allowedApprovers),
      status: "pending",
      responderId: null,
      expiresAt: nowMs + ttlMs,
      resolvedAt: null,
      clockOffset: params.nowMs === undefined ? 0 : nowMs - Date.now(),
      createdAt: nowMs
    };
    approvals.set(approvalId, record);

    return {
      approvalId,
      actionHash,
      status: record.status,
      expiresAt: record.expiresAt
    };
  }

  // A request created at an explicit test time stays on that clock. Reads
  // and responses otherwise age by real elapsed time, even after suspension.
  function expire(rec, nowMs) {
    if (rec.status === "pending" && nowMs >= rec.expiresAt) {
      rec.status = "expired";
      rec.resolvedAt = nowMs;
    }
  }

  function respondApproval(params) {
    const {
      approvalId,
      responderId,
      decision,
      expectedActionHash
    } = params || {};

    const rec = approvals.get(approvalId);
    if (!rec) {
      return { approved: false, status: "not_found", reason: "approval_not_found" };
    }

    const nowMs = params.nowMs === undefined ? Date.now() + rec.clockOffset : params.nowMs;
    if (!Number.isSafeInteger(nowMs) || nowMs < rec.createdAt) {
      return { approved: false, status: rec.status, reason: "invalid_clock" };
    }
    expire(rec, nowMs);
    if (rec.status === "expired") {
      return { approved: false, status: "expired", reason: "approval_ttl_expired" };
    }

    // One-time consumption guard: prevent replaying already resolved approvals
    if (rec.status !== "pending") {
      return { approved: false, status: rec.status, reason: "already_resolved" };
    }
    if ((params.source !== undefined && params.source !== "drill") || !["approve", "deny", "reject"].includes(decision)) {
      return { approved: false, status: "pending", reason: "invalid_decision" };
    }

    // Restrict who can approve: unauthorized responder rejected without mutating pending state
    if (!rec.allowedApprovers.has(responderId)) {
      return { approved: false, status: "pending", reason: "unauthorized_approver" };
    }

    // Action integrity guard: stamped actionHash must match exact approved payload
    if (expectedActionHash !== rec.actionHash) {
      return { approved: false, status: "pending", reason: "action_hash_mismatch" };
    }

    const approved = decision === "approve";
    rec.status = approved ? "approved" : "denied";
    rec.responderId = responderId;
    rec.resolvedAt = nowMs;

    return {
      approved,
      status: rec.status,
      responderId,
      actionHash: rec.actionHash
    };
  }

  function getApproval(approvalId, nowMs) {
    const rec = approvals.get(approvalId);
    if (!rec) return null;
    const at = nowMs === undefined ? Date.now() + rec.clockOffset : nowMs;
    if (!Number.isSafeInteger(at) || at < rec.createdAt) throw new TypeError("Invalid approval time");
    expire(rec, at);
    return {
      approvalId: rec.approvalId,
      actionHash: rec.actionHash,
      toolName: rec.toolName,
      status: rec.status,
      responderId: rec.responderId,
      expiresAt: rec.expiresAt,
      resolvedAt: rec.resolvedAt
    };
  }

  return {
    requestApproval,
    respondApproval,
    getApproval
  };
}

module.exports = {
  DEFAULT_APPROVAL_TTL_MS,
  computeActionHash,
  createRemoteApprovalGate
};
