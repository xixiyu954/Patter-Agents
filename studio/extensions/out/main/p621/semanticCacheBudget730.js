"use strict";

/**
 * Patter v7.3.0 — Zero-Dependency Local Semantic Cache (CJK + ASCII Jaccard)
 * & Budget Governor with BP3 Low-Water Warning (<= 20% remaining).
 */

function tokenizeNormalized(text) {
  const cleaned = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim();
  const tokens = new Set();
  for (const word of cleaned.split(/\s+/).filter(Boolean)) {
    if (/[\u4e00-\u9fff]/.test(word)) {
      // CJK character bigrams for zero-dependency Chinese semantic matching
      if (word.length === 1) {
        tokens.add(word);
      } else {
        for (let i = 0; i < word.length - 1; i++) {
          tokens.add(word.slice(i, i + 2));
        }
      }
    } else if (word.length >= 2) {
      tokens.add(word);
    }
  }
  return tokens;
}

function jaccardSimilarity(setA, setB) {
  // Empty prompts never produce a cache hit.
  if (setA.size === 0 || setB.size === 0) return 0.0;
  let inter = 0;
  for (const item of setA) {
    if (setB.has(item)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function createSemanticCache(options = {}) {
  const maxSize = options.maxSize || 500;
  const ttlMs = options.ttlMs || 300000;
  const similarityThreshold = options.similarityThreshold || 0.8;
  const entries = [];

  function prune(now) {
    for (let i = entries.length - 1; i >= 0; i--) {
      if (now - entries[i].createdAt >= ttlMs) {
        entries.splice(i, 1);
      }
    }
  }

  function set(prompt, response, meta = {}, now = Date.now()) {
    prune(now);
    const tokens = tokenizeNormalized(prompt);
    if(!tokens.size)return;
    if (entries.length >= maxSize) {
      entries.shift();
    }
    entries.push({ tokens, response:structuredClone(response), meta:structuredClone(meta), createdAt:now });
  }

  function lookup(prompt, now = Date.now(), scope = "global") {
    prune(now);
    const qTokens = tokenizeNormalized(prompt);
    let best = null;
    let bestSim = 0;
    for (const entry of entries) {
      if((entry.meta.scope ?? "global") !== scope)continue;
      const sim = jaccardSimilarity(qTokens, entry.tokens);
      if (sim >= similarityThreshold && sim > bestSim) {
        bestSim = sim;
        best = entry;
      }
    }
    if (!best) return { hit: false, similarity: bestSim };
    return {
      hit: true,
      similarity: Math.round(bestSim * 1000) / 1000,
      response: structuredClone(best.response),
      meta: structuredClone(best.meta)
    };
  }

  return { set, lookup, size: () => entries.length };
}

/**
 * Tracks daily/session token spend and emits Patter BP3 low-water warning (<= 20% remaining).
 */
function createBudgetGovernor({ dailyLimitUsd = 5.0, lowWaterRatio = 0.2 } = {}) {
  const charges=new Map();
  function amount(val) {
    if(!Number.isFinite(val)||val<0||val>1e9)throw new RangeError("金额无效");
    return Math.round(val*1e6)/1e6;
  }
  dailyLimitUsd=amount(dailyLimitUsd);
  let spentUsd = 0;

  function status() {
    const remainingUsd = Math.max(0, Math.round((dailyLimitUsd - spentUsd) * 1e6) / 1e6);
    const remainingRatio = dailyLimitUsd > 0 ? remainingUsd / dailyLimitUsd : 0;
    return {
      dailyLimitUsd,
      spentUsd: Math.round(spentUsd * 1e6) / 1e6,
      remainingUsd,
      remainingRatio: Math.round(remainingRatio * 10000) / 10000,
      lowWaterWarning: remainingRatio <= lowWaterRatio,
      circuitOpen: remainingUsd <= 0
    };
  }

  function canAfford(estimatedCostUsd = 0) {
    const projected = Math.round((spentUsd + amount(estimatedCostUsd))*1e6)/1e6;
    const allowed = projected <= dailyLimitUsd;
    return { allowed, ...status() };
  }

  function recordSpend(actualCostUsd, requestId) {
    const cost=amount(actualCostUsd);
    if(requestId!==undefined){
      if(typeof requestId!=="string"||!requestId.trim()||requestId.length>128)throw Error("无效账目编号");
      if(charges.has(requestId)){
        if(charges.get(requestId)!==cost)throw Error("重复账目金额不一致");
        return status();
      }
      if(charges.size>=10000)throw Error("此轮预算试算已满");
      charges.set(requestId,cost);
    }
    spentUsd=Math.round((spentUsd+cost)*1e6)/1e6;
    return status();
  }

  return { status, canAfford, recordSpend };
}

module.exports = {
  tokenizeNormalized,
  jaccardSimilarity,
  createSemanticCache,
  createBudgetGovernor
};
