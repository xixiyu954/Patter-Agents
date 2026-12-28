"use strict";

/**
 * Patter v8.0.0 — Unified Event & Security Governance Bus
 * Converges all 9 v7.1–v7.9 sub-engines behind:
 *  1) Lazy engine catalog (zero upfront boot overhead)
 *  2) Typed EventBus with OTel GenAI trace/span propagation & default content_capture=false redaction
 *  3) Dedicated policy evaluation spans (ai.gateway.policy.evaluate) mapped to OpenClaw F1–F5 boundaries
 *  4) Per-engine Circuit Breakers (Qualixar OS pattern: 5 failures -> open, 60s cooldown -> half_open)
 */

const crypto = require("node:crypto");
const { createLazyModuleLoader } = require("./perfHealth700");

const SECURITY_BOUNDARIES = Object.freeze({
  F1_CHANNEL_ACCESS: "F1_CHANNEL_ACCESS",
  F2_SESSION_STATE: "F2_SESSION_STATE",
  F3_TOOL_EXECUTION: "F3_TOOL_EXECUTION",
  F4_EXTERNAL_CONTENT: "F4_EXTERNAL_CONTENT",
  F5_EXTENSION_SUPPLY_CHAIN: "F5_EXTENSION_SUPPLY_CHAIN"
});

const ENGINE_CATALOG_V800 = Object.freeze([
  { id: "v710.browser", version: "7.1.0", boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION, modules: ["./browserHybrid710", "./actionReplay710"] },
  { id: "v720.mcp_skills", version: "7.2.0", boundary: SECURITY_BOUNDARIES.F5_EXTENSION_SUPPLY_CHAIN, modules: ["./mcpRegistryGuard720", "./skillEvolution720"] },
  { id: "v730.model_router", version: "7.3.0", boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION, modules: ["./modelRouter730", "./semanticCacheBudget730"] },
  { id: "v740.voice_companion", version: "7.4.0", boundary: SECURITY_BOUNDARIES.F2_SESSION_STATE, modules: ["./voiceSession740", "./screenPrivacy740"] },
  { id: "v750.e2ee_sync", version: "7.5.0", boundary: SECURITY_BOUNDARIES.F2_SESSION_STATE, modules: ["./e2eeCrypto750", "./crdtSyncEngine750"] },
  { id: "v760.eval_obs", version: "7.6.0", boundary: SECURITY_BOUNDARIES.F2_SESSION_STATE, modules: ["./agentTraceEval760", "./evalJudgeGate760"] },
  { id: "v770.local_graph_rag", version: "7.7.0", boundary: SECURITY_BOUNDARIES.F4_EXTERNAL_CONTENT, modules: ["./localGraphIndex770", "./hybridRrfCitation770"] },
  { id: "v780.proactive_daemon", version: "7.8.0", boundary: SECURITY_BOUNDARIES.F3_TOOL_EXECUTION, modules: ["./triggerScheduler780", "./proactiveGuard780"] },
  { id: "v790.im_bridge_hitl", version: "7.9.0", boundary: SECURITY_BOUNDARIES.F1_CHANNEL_ACCESS, modules: ["./imGatewaySecurity790", "./remoteApprovalHitl790"] }
]);

const SENSITIVE_KEY_RE = /(password|secret|token|api[_-]?key|authorization|cookie|private[_-]?key|raw[_-]?prompt|credential|keyboard|keystroke|clipboard|path|user[_-]?input)/i;
const CONTENT_KEY_RE = /^(prompt|completion|body|messages|content|text|input|output|args|arguments)$/i;

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

function redactPayload(obj, contentCapture = false, depth = 0) {
  if (depth > 12) return "[TRUNCATED]";
  if (obj === null || obj === undefined) return {};
  if (typeof obj !== "object") return { value: contentCapture ? obj : "[REDACTED_SCALAR]" };
  if (Array.isArray(obj)) return obj.slice(0, 20).map((item) => redactPayload(item, contentCapture, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "__proto__") continue;
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = "[REDACTED]";
    } else if (!contentCapture && CONTENT_KEY_RE.test(k)) {
      out[k] = "[OMITTED_CONTENT_CAPTURE_FALSE]";
    } else if (v && typeof v === "object") {
      out[k] = redactPayload(v, contentCapture, depth + 1);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function assertEnabled(disabled, id) {
  if (disabled.has(id)) throw Object.assign(new Error("Engine disabled"), { code: "ENGINE_DISABLED" });
}

function createConvergedEngineLoader(disabled = new Set()) {
  const factories = {};
  for (const entry of ENGINE_CATALOG_V800) {
    factories[entry.id] = () => {
      assertEnabled(disabled, entry.id);
      const loaded = {};
      for (const relPath of entry.modules) {
        const modName = relPath.replace(/^\.\//, "");
        loaded[modName] = require(relPath);
      }
      return Object.freeze({
        id: entry.id,
        version: entry.version,
        boundary: entry.boundary,
        modules: loaded
      });
    };
  }
  return createLazyModuleLoader(factories);
}

function createUnifiedGovernanceBus(options = {}) {
  const policyVersion = options.policyVersion || "patter-policy-v8.0.0";
  const maxLoopDepth = Number.isFinite(options.maxLoopDepth) ? options.maxLoopDepth : 12;
  const maxHistory = Number.isFinite(options.maxHistory) ? options.maxHistory : 200;
  const breakerFailureThreshold = Number.isFinite(options.breakerFailureThreshold) ? options.breakerFailureThreshold : 5;
  const breakerCooldownMs = Number.isFinite(options.breakerCooldownMs) ? options.breakerCooldownMs : 60000;

  const disabled = new Set(options.disabledEngineIds || []);
  const engines = createConvergedEngineLoader(disabled);
  // Only an explicit diagnostic request loads the catalog. A failed dependency
  // cannot prevent the remaining engines from reporting their own status.
  function inspectEngines() {
    return ENGINE_CATALOG_V800.map(({ id, version }) => {
      if (disabled.has(id)) return { id, version, status: "disabled" };
      try {
        engines.get(id);
        return { id, version, status: "loaded" };
      } catch {
        return { id, version, status: "failed", errorCode: "MODULE_LOAD_FAILED" };
      }
    });
  }
  const listeners = new Map();
  const eventHistory = [];
  const policyDecisions = [];
  const breakers = new Map();

  function getBreaker(engineId) {
    if (!breakers.has(engineId)) {
      breakers.set(engineId, {
        engineId,
        state: "closed",
        failureCount: 0,
        openedAtMs: null,
        cooldownMs: breakerCooldownMs,
        lastError: null
      });
    }
    return breakers.get(engineId);
  }

  function subscribe(topic, handler) {
    if (typeof handler !== "function") throw new TypeError("Bus handler must be a function");
    if (!listeners.has(topic)) listeners.set(topic, new Set());
    listeners.get(topic).add(handler);
    return () => {
      const set = listeners.get(topic);
      if (set) set.delete(handler);
    };
  }

  function publish(topic, payload = {}, opts = {}) {
    const contentCapture = Boolean(opts.contentCapture === true);
    const envelope = {
      eventId: `evt_${randomHex(8)}`,
      traceId: opts.traceId || randomHex(16),
      spanId: opts.spanId || randomHex(8),
      parentSpanId: opts.parentSpanId || null,
      topic: String(topic),
      sourceEngine: String(opts.sourceEngine || "v800.bus"),
      boundary: opts.boundary || SECURITY_BOUNDARIES.F2_SESSION_STATE,
      contentCapture,
      payload: redactPayload(payload, contentCapture),
      createdAtMs: Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
    };

    const errors = [];
    const exact = listeners.get(topic);
    const wildcard = listeners.get("*");
    for (const set of [exact, wildcard]) {
      if (!set) continue;
      for (const fn of set) {
        try {
          fn(structuredClone(envelope));
        } catch {
          errors.push("SUBSCRIBER_FAILED");
        }
      }
    }
    // History is a local diagnostic summary, never the message, paths, user
    // fields or exception text. Even a caller-controlled topic may contain data.
    eventHistory.push({
      module: ENGINE_CATALOG_V800.some(e => e.id === envelope.sourceEngine) ? envelope.sourceEngine : "v800.bus",
      eventType: ["agent.trace", "policy.decision"].includes(envelope.topic) ? envelope.topic : "custom",
      timestamp: envelope.createdAtMs,
      level: errors.length ? "warning" : "info",
      ...(errors.length && { errorCode: "SUBSCRIBER_FAILED" })
    });
    if (eventHistory.length > maxHistory) eventHistory.shift();
    return { envelope, subscriberErrors: errors };
  }

  /**
   * Dedicated policy evaluation span (ai.gateway.policy.evaluate)
   * Keeps security decisions strictly separate from model inference finish reasons.
   */
  function evaluatePolicy(req = {}) {
    const nowMs = Number.isFinite(req.nowMs) ? req.nowMs : Date.now();
    const traceId = req.traceId || randomHex(16);
    const spanId = randomHex(8);
    const boundary = req.boundary || SECURITY_BOUNDARIES.F3_TOOL_EXECUTION;
    const actorId = String(req.actorId || "anonymous");
    const action = String(req.action || "unknown");

    let verdict = "allow";
    let ruleId = "RULE_DEFAULT_ALLOW";
    let reason = "Policy checks passed";

    if (Number(req.loopDepth || 0) > maxLoopDepth) {
      verdict = "deny";
      ruleId = "RULE_RUNAWAY_LOOP_GUARD";
      reason = `Runaway loop depth ${req.loopDepth} exceeded max ${maxLoopDepth}`;
    } else if (boundary === SECURITY_BOUNDARIES.F5_EXTENSION_SUPPLY_CHAIN && req.toolPinVerified !== true) {
      verdict = "deny";
      ruleId = "RULE_F5_UNPINNED_EXTENSION";
      reason = "Extension/MCP tool hash pin verification required before execution";
    } else if (req.untrustedExternalContent === true && req.privilegedTool === true && req.hitlApproved !== true) {
      verdict = "deny";
      ruleId = "RULE_F4_TO_F3_PRIVILEGED_WITHOUT_HITL";
      reason = "Privileged tool call triggered by untrusted external content requires HITL approval";
    } else if (req.screenLocked === true && req.requiresDesktopInteraction === true) {
      verdict = "deny";
      ruleId = "RULE_F2_LOCKSCREEN_BLOCK";
      reason = "Desktop automation blocked while workstation screen is locked";
    } else if (req.channelAllowlisted === false && boundary === SECURITY_BOUNDARIES.F1_CHANNEL_ACCESS) {
      verdict = "deny";
      ruleId = "RULE_F1_CHANNEL_NOT_ALLOWLISTED";
      reason = "Inbound channel/session is not on the gateway allowlist";
    } else if (req.containsSensitiveFields === true) {
      verdict = "modify";
      ruleId = "RULE_REDACT_SENSITIVE_FIELDS";
      reason = "Allowed with mandatory sensitive-field redaction";
    }

    const decision = {
      decisionId: `pol_${randomHex(8)}`,
      spanName: "ai.gateway.policy.evaluate",
      traceId,
      spanId,
      policyVersion,
      boundary,
      actorId,
      action,
      verdict,
      ruleId,
      reason,
      contentCapture: false,
      decidedAtMs: nowMs
    };

    policyDecisions.push({ decisionId: decision.decisionId, verdict, ruleId, decidedAtMs: nowMs });
    if (policyDecisions.length > maxHistory) policyDecisions.shift();

    publish("policy.decision", {
      decisionId: decision.decisionId,
      boundary,
      action,
      verdict,
      ruleId
    }, {
      traceId,
      spanId,
      sourceEngine: "v800.policy_gate",
      boundary,
      nowMs
    });

    return decision;
  }

  async function executeWithBreaker(engineId, fn, opts = {}) {
    assertEnabled(disabled, engineId);
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const b = getBreaker(engineId);

    if (b.state === "open") {
      if (nowMs - b.openedAtMs >= b.cooldownMs) {
        b.state = "half_open";
      } else {
        const err = new Error(`Circuit breaker OPEN for engine ${engineId}`);
        err.code = "CIRCUIT_OPEN";
        throw err;
      }
    }

    try {
      const result = await fn();
      b.state = "closed";
      b.failureCount = 0;
      b.openedAtMs = null;
      b.lastError = null;
      return result;
    } catch (err) {
      b.failureCount += 1;
      b.lastError = "ENGINE_CALL_FAILED";
      if (b.state === "half_open" || b.failureCount >= breakerFailureThreshold) {
        b.state = "open";
        b.openedAtMs = nowMs;
      }
      throw err;
    }
  }

  return {
    engines,
    inspectEngines,
    catalog: ENGINE_CATALOG_V800,
    subscribe,
    publish,
    evaluatePolicy,
    executeWithBreaker,
    getBreakerState(engineId) {
      return { ...getBreaker(engineId) };
    },
    getHistory() {
      return structuredClone(eventHistory);
    },
    getPolicyDecisions() {
      return structuredClone(policyDecisions);
    }
  };
}

module.exports = {
  SECURITY_BOUNDARIES,
  ENGINE_CATALOG_V800,
  redactPayload,
  createConvergedEngineLoader,
  createUnifiedGovernanceBus
};
