"use strict";

/**
 * Patter v7.1.0 — Deterministic Hash-Chained Action Recorder & Confidence-Tiered Replay Engine
 * Inspired by Loom SHA-256 WAL hash chains + resource budgets and ClawBridge adaptive replay.
 */

const crypto = require("node:crypto");
const { scoreElementMatch, evaluateBrowserActionSafety } = require("./browserHybrid710");

const DEFAULT_SESSION_BUDGET = Object.freeze({
  maxSteps: 40,
  maxWallClockMs: 120000
});

function sha256(input) {
  return crypto.createHash("sha256").update(String(input)).digest("hex");
}

function createActionRecorder(budget = DEFAULT_SESSION_BUDGET) {
  const steps = [];
  let prevHash = "GENESIS";
  const startedAt = Date.now();

  function record(step) {
    if (steps.length >= budget.maxSteps) {
      throw new Error(`Session step budget exceeded (maxSteps=${budget.maxSteps})`);
    }
    if (Date.now() - startedAt > budget.maxWallClockMs) {
      throw new Error(`Session wall-clock budget exceeded (maxWallClockMs=${budget.maxWallClockMs})`);
    }
    const payload = {
      index: steps.length,
      type: typeof step.type === "string" ? step.type : "",
      target: Object.freeze(structuredClone(step.target || {})),
      value: step.value == null ? null : String(step.value),
      url: step.url || "",
      elementLabel: step.elementLabel || ""
    };
    const stepHash = sha256(`${prevHash}|${JSON.stringify(payload)}`);
    const entry = Object.freeze({ ...payload, prevHash, stepHash });
    steps.push(entry);
    prevHash = stepHash;
    return entry;
  }

  /**
   * Detects A-B-A-B oscillation loops (last 4 steps repeating a 2-step cycle).
   */
  function isOscillating() {
    if (steps.length < 4) return false;
    const sig = (s) => `${s.type}|${s.target && (s.target.automationId || s.target.ref || s.target.name)}|${s.value}`;
    const n = steps.length;
    return sig(steps[n - 1]) === sig(steps[n - 3]) && sig(steps[n - 2]) === sig(steps[n - 4]);
  }

  function exportRecording() {
    return {
      steps: steps.slice(),
      chainHash: prevHash
    };
  }

  return { record, isOscillating, exportRecording };
}

/**
 * Verifies SHA-256 hash chain integrity of a saved recording.
 */
function verifyHashChain(recording) {
  let prevHash = "GENESIS";
  for (const step of (recording && recording.steps) || []) {
    const payload = {
      index: step.index,
      type: step.type,
      target: step.target,
      value: step.value,
      url: step.url,
      elementLabel: step.elementLabel
    };
    const expected = sha256(`${prevHash}|${JSON.stringify(payload)}`);
    if (step.prevHash !== prevHash || step.stepHash !== expected) {
      return { valid: false, brokenAtIndex: step.index };
    }
    prevHash = expected;
  }
  return { valid: prevHash === (recording && recording.chainHash), brokenAtIndex: -1 };
}

/**
 * Replays a recorded action chain with parameter substitution, safety gate enforcement,
 * and confidence-tiered mechanical vs AI-fallback routing.
 */
async function replayRecording(recording, options = {}) {
  const integrity = verifyHashChain(recording);
  if (!integrity.valid) {
    return { status: "tampered", brokenAtIndex: integrity.brokenAtIndex, trace: [] };
  }

  const params = options.params || {};
  const candidatesByStep = options.candidatesByStep;
  const approvedSteps = new Set(options.approvedStepIndices || []);
  const trace = [];

  for (const step of recording.steps) {
    const stop = reason => {
      trace.push({ index: step.index, status: "blocked", reason });
      return { status: "blocked", blockedAtIndex: step.index, reason, trace };
    };
    let missingParam = false;
    const substitutedValue = typeof step.value === "string"
      ? step.value.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (m, k) => {
          if (Object.hasOwn(params, k) && params[k] != null) return String(params[k]);
          missingParam = true;
          return m;
        })
      : step.value;
    if (missingParam) return stop("unresolved_parameter");

    const safety = evaluateBrowserActionSafety({
      type: step.type,
      url: step.url,
      elementLabel: step.elementLabel,
      text: substitutedValue
    });

    if (safety.decision === "blocked") {
      return stop(safety.reason);
    }

    if (safety.decision === "needs_confirmation" && !approvedSteps.has(step.index)) {
      trace.push({ index: step.index, status: "paused_for_confirmation", reason: safety.reason });
      return { status: "paused_for_confirmation", pausedAtIndex: step.index, reason: safety.reason, trace };
    }

    // With no observation stream, rehearse the saved snapshot. Never fall back
    // to it when the caller supplied observations but the element is missing.
    let match = { tier: "mechanical", confidence: 1 };
    if (step.type !== "navigate") {
      const observed = candidatesByStep === undefined ? step.target : candidatesByStep?.[step.index];
      const candidates = Array.isArray(observed) ? observed : [observed];
      const matches = candidates.filter(c => c && typeof c === "object")
        .map(c => scoreElementMatch(step.target, c))
        .sort((a,b) => b.confidence - a.confidence);
      match = matches[0];
      if (!match?.confidence) return stop("target_not_found");
      if (matches[1]?.confidence === match.confidence) return stop("ambiguous_target");
      if (match.tier === "ai_fallback") return stop("low_confidence");
    }
    trace.push({
      index: step.index,
      status: "executed",
      tier: match.tier,
      confidence: match.confidence,
      value: substitutedValue
    });
  }

  return { status: "succeeded", trace };
}

module.exports = {
  DEFAULT_SESSION_BUDGET,
  createActionRecorder,
  verifyHashChain,
  replayRecording
};
