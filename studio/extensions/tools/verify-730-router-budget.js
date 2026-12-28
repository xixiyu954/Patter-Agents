"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  scoreComplexity,
  shouldEnablePromptCache,
  createModelRouter
} = require("../out/main/p621/modelRouter730");
const {
  createSemanticCache,
  createBudgetGovernor
} = require("../out/main/p621/semanticCacheBudget730");

function run() {
  let pass = 0;

  // 1. All 11 schemas (05 through 98-model-router) pass real applyP621Schemas
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 11, `Expected >=11 schemas, got ${applied.length}`);
  assert.ok(applied.includes("p621.98-model-router"));
  pass++;

  // 2. Complexity scorer routes simple QA to tier1, tool-calling to tier2+, deep reasoning+code to tier3
  assert.strictEqual(scoreComplexity({ prompt: "今天天气怎么样" }).tier, "tier1_fast");
  assert.strictEqual(scoreComplexity({ prompt: "查询文件", hasTools: true }).tier, "tier2_balanced");
  assert.strictEqual(
    scoreComplexity({
      prompt: "请逐步分析并重构这段架构设计 ```js\nfunction run() {}\n```",
      approxTokens: 9000,
      conversationDepth: 6,
      hasTools: true,
      jsonMode: true
    }).tier,
    "tier3_frontier"
  );
  pass++;

  // 3. Session cache affinity pins model across turns & fails over cleanly on cooldown
  const router = createModelRouter({ allowedFails: 2, cooldownMs: 10000, maxFallbackCostUsd: 0.005 });
  const r1 = router.route({ sessionId: "sess-1", prompt: "你好" });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.model, "patter-fast-mini");

  const r2 = router.route({ sessionId: "sess-1", prompt: "继续聊聊", conversationDepth: 5 });
  assert.strictEqual(r2.stickyHit, true);
  assert.strictEqual(r2.model, "patter-fast-mini");

  router.recordFailure("patter-fast-mini");
  router.recordFailure("patter-fast-mini");
  assert.strictEqual(router.isInCooldown("patter-fast-mini"), true);
  const r3 = router.route({ sessionId: "sess-1", prompt: "继续聊聊" });
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(r3.fallbackUsed, true);
  assert.strictEqual(r3.model, "patter-balanced-std");
  pass++;

  // 4. Fallback spend ceiling & budget circuit breaker block LiteLLM-#41344-style budget bypass
  const tightBudget = createBudgetGovernor({ dailyLimitUsd: 0.001, lowWaterRatio: 0.2 });
  tightBudget.recordSpend(0.0009);
  assert.strictEqual(tightBudget.status().lowWaterWarning, true);
  const blocked = router.route({ prompt: "```js\nfunction x(){}\n``` 逐步分析架构", approxTokens: 5000, hasTools: true }, tightBudget);
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.reason, "budget_circuit_open");
  pass++;

  // 5. Prompt-cache break-even guard skips one-shot & short prompts, enables multi-turn >= 1024 tokens
  assert.strictEqual(shouldEnablePromptCache({ prefixTokens: 500, expectedTurns: 4 }).enable, false);
  assert.strictEqual(shouldEnablePromptCache({ prefixTokens: 2048, expectedTurns: 1 }).enable, false);
  assert.strictEqual(shouldEnablePromptCache({ prefixTokens: 2048, expectedTurns: 3 }).enable, true);
  pass++;

  // 6. Local semantic cache hits on paraphrased CJK/English queries and expires after TTL
  const cache = createSemanticCache({ maxSize: 10, ttlMs: 1000, similarityThreshold: 0.7 });
  cache.set("Patter 桌面工作站有哪些核心模块", "包含灵枢、玉简台、记忆星云与工作流引擎", {}, 100);
  const hit = cache.lookup("Patter 桌面工作站有哪些核心模块？", 200);
  assert.strictEqual(hit.hit, true);
  const missTopic = cache.lookup("今天晚饭吃什么好", 200);
  assert.strictEqual(missTopic.hit, false);
  const expired = cache.lookup("Patter 桌面工作站有哪些核心模块", 1500);
  assert.strictEqual(expired.hit, false);
  pass++;

  // 7. Budget governor accurately tracks BP3 <= 20% low-water warning and circuitOpen at 0 remaining
  const gov = createBudgetGovernor({ dailyLimitUsd: 10, lowWaterRatio: 0.2 });
  assert.strictEqual(gov.recordSpend(7.5).lowWaterWarning, false);
  assert.strictEqual(gov.recordSpend(0.6).lowWaterWarning, true);
  assert.strictEqual(gov.recordSpend(1.9).circuitOpen, true);
  pass++;

  console.log(`verify-730-router-budget: ${pass} passed, 0 failed`);
}

run();
