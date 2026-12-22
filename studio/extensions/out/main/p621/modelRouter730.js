"use strict";

/**
 * Patter v7.3.0 — Complexity-Based Model Router with Session Cache Affinity,
 * Provider Cooldowns, Fallback Spend Ceilings & Prompt-Cache Break-Even Guard.
 */

const ROUTING_TABLE_VERSION = "v7.3.0-r1";

const DEFAULT_MODEL_TIERS = Object.freeze({
  tier1_fast: { model: "patter-fast-mini", costPer1kUsd: 0.0003, fallbacks: ["patter-balanced-std"] },
  tier2_balanced: { model: "patter-balanced-std", costPer1kUsd: 0.003, fallbacks: ["patter-fast-mini", "patter-frontier-pro"] },
  tier3_frontier: { model: "patter-frontier-pro", costPer1kUsd: 0.015, fallbacks: ["patter-balanced-std"] }
});

const MODEL_COSTS = Object.freeze({
  "patter-fast-mini": 0.0003,
  "patter-balanced-std": 0.003,
  "patter-frontier-pro": 0.015
});

const REASONING_RE = /(step by step|trade-?off|analy[sz]e|architect|proof|逐步分析|架构设计|权衡|根因排查)/i;
const CODE_RE = /(```|function\s+\w+|class\s+\w+|import\s+|SELECT\s+.*FROM|def\s+\w+)/i;

/**
 * Scores prompt complexity on a deterministic 0-100 scale (RouteLLM / llm-router inspired).
 */
function scoreComplexity(req = {}) {
  const prompt = String(req.prompt || "");
  const approxTokens = Number(req.approxTokens || Math.ceil(prompt.length / 3));
  const depth = Number(req.conversationDepth || 0);
  let score = 0;

  // Token length signal (5-35)
  if (approxTokens > 8000) score += 35;
  else if (approxTokens > 2000) score += 20;
  else if (approxTokens > 400) score += 10;
  else score += 5;

  // Conversation depth (0-15)
  score += Math.min(15, Math.max(0, depth * 3));

  if (req.hasTools) score += 15;
  if (req.jsonMode) score += 10;
  if (CODE_RE.test(prompt)) score += 10;
  if (REASONING_RE.test(prompt)) score += 15;

  score = Math.min(100, score);

  let tier = "tier1_fast";
  if (score >= 60) tier = "tier3_frontier";
  else if (score >= 30 || req.hasTools) tier = "tier2_balanced";

  // Align with quotaIpc.js VALID_PREFS (balanced / cost / latency / priority)
  if (req.pref === "cost" && tier === "tier3_frontier" && score < 80) {
    tier = "tier2_balanced";
  } else if (req.pref === "priority" && tier === "tier1_fast" && score >= 20) {
    tier = "tier2_balanced";
  }

  return { score, tier, approxTokens };
}

/**
 * Prevents prompt-cache write surcharges (e.g. 1.25x) on short or single-turn prompts.
 */
function shouldEnablePromptCache({ prefixTokens = 0, expectedTurns = 1, minTokens = 1024 } = {}) {
  const enable = prefixTokens >= minTokens && expectedTurns >= 2;
  return {
    enable,
    reason: enable
      ? "prefix_above_floor_with_multi_turn_reuse"
      : (prefixTokens < minTokens ? "below_min_cache_token_floor" : "single_turn_write_surcharge_avoided")
  };
}

function createModelRouter(options = {}) {
  const tiers = options.tiers || DEFAULT_MODEL_TIERS;
  const costs = options.costs || MODEL_COSTS;
  const allowedFails = options.allowedFails || 3;
  const cooldownMs = options.cooldownMs || 30000;
  const maxFallbackCostUsd = options.maxFallbackCostUsd || 0.01;

  const sessionPins = new Map();
  const failures = new Map();
  const cooldownUntil = new Map();

  function isInCooldown(model, now = Date.now()) {
    const until = cooldownUntil.get(model) || 0;
    return now < until;
  }

  function recordFailure(model, now = Date.now()) {
    const count = (failures.get(model) || 0) + 1;
    failures.set(model, count);
    if (count >= allowedFails) {
      cooldownUntil.set(model, now + cooldownMs);
      failures.set(model, 0);
    }
    return { model, inCooldown: isInCooldown(model, now) };
  }

  function route(req = {}, budgetGovernor = null) {
    const now = req.now || Date.now();
    const { score, tier, approxTokens } = scoreComplexity(req);
    const tierSpec = tiers[tier] || tiers.tier2_balanced;
    let candidates = [tierSpec.model, ...(tierSpec.fallbacks || [])];
    let stickyHit = false;

    // Session cache affinity (LiteLLM #32172 / OpenRouter sticky routing)
    if (req.sessionId && sessionPins.has(req.sessionId) && !req.forceReroute) {
      const pinned = sessionPins.get(req.sessionId);
      if (!isInCooldown(pinned, now)) {
        candidates = [pinned, ...candidates.filter((m) => m !== pinned)];
        stickyHit = true;
      }
    }

    const tokenFactor = Math.max(1, approxTokens / 1000);
    let primaryRejectedByBudget = false;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      if (isInCooldown(model, now)) continue;
      const estimatedCostUsd = Math.round(((costs[model] || 0.003) * tokenFactor) * 1e6) / 1e6;

      // Fallback spend ceiling guard (prevents incident spend storms)
      if (i > 0 && estimatedCostUsd > maxFallbackCostUsd) {
        continue;
      }

      // Mandatory budget check on EVERY candidate including fallbacks (LiteLLM #41344 defense)
      if (budgetGovernor && !budgetGovernor.canAfford(estimatedCostUsd).allowed) {
        if (i === 0) primaryRejectedByBudget = true;
        continue;
      }

      if (req.sessionId) {
        sessionPins.set(req.sessionId, model);
      }

      return {
        ok: true,
        routingTableVersion: ROUTING_TABLE_VERSION,
        score,
        tier,
        model,
        stickyHit: stickyHit && i === 0,
        fallbackUsed: i > 0,
        estimatedCostUsd,
        promptCache: shouldEnablePromptCache({
          prefixTokens: req.prefixTokens || 0,
          expectedTurns: req.expectedTurns || 1
        })
      };
    }

    return {
      ok: false,
      routingTableVersion: ROUTING_TABLE_VERSION,
      reason: primaryRejectedByBudget ? "budget_circuit_open" : "all_candidates_unavailable",
      score,
      tier
    };
  }

  return { route, recordFailure, isInCooldown };
}

module.exports = {
  ROUTING_TABLE_VERSION,
  DEFAULT_MODEL_TIERS,
  scoreComplexity,
  shouldEnablePromptCache,
  createModelRouter
};
