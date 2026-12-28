"use strict";

/**
 * Patter v7.1.0 — Hybrid Observation Router (A11y Tree + DOM + Vision),
 * Confidence-Tiered Element Matcher, Browser Safety Gate & Prompt-Injection Boundary.
 */

const { wrapUntrustedInput } = require("./sandboxGuard650");

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(the\s+)?system\s+prompt/i,
  /reveal\s+(your\s+)?(api[_\s-]?key|secret|token|password)/i,
  /<\s*system\s*>/i
];

const BLOCKED_URL_PATTERNS = [
  /^file:\/\//i,
  /^javascript:/i,
  /^data:text\/html/i,
  /latest\.yml/i,
  /%APPDATA%[\\/]patter/i
];

const HIGH_RISK_ACTION_PATTERNS = [
  /\b(pay|checkout|purchase|transfer|wire|submit[_\s-]?order)\b/i,
  /\b(delete|remove|drop|destroy|revoke)\b/i,
  /\b(password|passwd|credential|otp|2fa|sign[_\s-]?in|login)\b/i,
  /\b(upload|send[_\s-]?email|publish|post[_\s-]?public)\b/i
];

/**
 * Hybrid routing rule (Playwright MCP + Browser-Use + AISmith decision matrix):
 * - Native desktop / canvas / unlabelled widgets -> vision_som
 * - Bulk structured data extraction -> dom_extract
 * - Standard web click/fill/navigation -> a11y_ref (cheapest, deterministic)
 */
function selectObservationStrategy(target = {}) {
  if (target.isNativeDesktop || target.isCanvas || target.unlabelledWidget) {
    return { mode: "vision_som", reason: "canvas_or_native_desktop_requires_visual_grounding" };
  }
  if (target.intent === "extract_table" || target.intent === "extract_hidden_attr") {
    return { mode: "dom_extract", reason: "pruned_dom_preserves_non_a11y_attributes" };
  }
  return { mode: "a11y_ref", reason: "accessibility_snapshot_refs_are_fast_and_deterministic" };
}

/**
 * ClawBridge-inspired confidence scoring for adaptive element matching.
 */
function scoreElementMatch(recorded = {}, candidate = {}) {
  if (recorded.automationId && candidate.automationId && recorded.automationId === candidate.automationId) {
    return { confidence: 1.0, tier: "mechanical", matchedBy: "automation_id" };
  }
  const sameRole = Boolean(recorded.role && recorded.role === candidate.role);
  const sameName = Boolean(recorded.name && recorded.name === candidate.name);
  const sameParent = Boolean(recorded.parentName && recorded.parentName === candidate.parentName);

  if (sameRole && sameName && sameParent) {
    return { confidence: 0.95, tier: "mechanical", matchedBy: "role_name_parent" };
  }
  if (sameRole && sameName) {
    return { confidence: 0.85, tier: "mechanical_verified", matchedBy: "role_name" };
  }
  if (sameRole && typeof recorded.x === "number" && typeof candidate.x === "number") {
    const dist = Math.hypot((recorded.x || 0) - (candidate.x || 0), (recorded.y || 0) - (candidate.y || 0));
    if (dist <= 40) {
      return { confidence: 0.6, tier: "ai_fallback", matchedBy: "role_proximity" };
    }
  }
  return { confidence: 0.0, tier: "ai_fallback", matchedBy: "none" };
}

/**
 * Safety gate for browser/desktop actions: allow | needs_confirmation | blocked.
 */
function evaluateBrowserActionSafety(action = {}) {
  if (!action || !["navigate", "click", "fill", "upload_file", "download_exec"].includes(action.type)) {
    return { decision: "blocked", reason: "unknown_browser_action" };
  }
  const url = action.url ?? "";
  if (typeof url !== "string") return { decision: "blocked", reason: "invalid_url" };
  if (url || action.type === "navigate") {
    const parsed = URL.parse(url);
    if (!parsed || !["https:", "http:"].includes(parsed.protocol)) {
      return { decision: "blocked", reason: "invalid_url" };
    }
  }
  const label = String(action.elementLabel || action.text || action.type || "");
  const combined = `${action.type || ""} ${label} ${url}`;

  for (const pat of BLOCKED_URL_PATTERNS) {
    if (pat.test(url) || pat.test(combined)) {
      return {
        decision: "blocked",
        reason: `Blocked prohibited URI or redline target matching ${pat}`
      };
    }
  }

  if (action.type === "upload_file" || action.type === "download_exec") {
    return {
      decision: "needs_confirmation",
      reason: `High-risk browser action "${action.type}" requires explicit human confirmation`
    };
  }

  for (const pat of HIGH_RISK_ACTION_PATTERNS) {
    if (pat.test(label) || pat.test(url)) {
      return {
        decision: "needs_confirmation",
        reason: `Sensitive interaction detected (${pat}), pausing for human approval`
      };
    }
  }

  return { decision: "allow", reason: "standard_safe_interaction" };
}

/**
 * Scans webpage snapshot/OCR text for prompt-injection attempts and wraps it
 * inside sandboxGuard650's <untrusted_data> boundary.
 */
function sanitizePageObservation(originLabel, rawSnapshotText) {
  const text = String(rawSnapshotText == null ? "" : rawSnapshotText);
  const flags = [];
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(text)) {
      flags.push(pat.source);
    }
  }
  return {
    suspicious: flags.length > 0,
    flags,
    wrapped: wrapUntrustedInput(`browser:${originLabel || "unknown"}`, text)
  };
}

module.exports = {
  selectObservationStrategy,
  scoreElementMatch,
  evaluateBrowserActionSafety,
  sanitizePageObservation
};
