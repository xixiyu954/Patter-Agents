"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { applyP621Schemas } = require("../out/main/db/p621Schema/index");
const { sha256Hex, createLiveDispatchGuard } = require("../out/main/p621/liveDispatchGuard880");
const { indexComplexDocument, queryWithProvenance } = require("../out/main/p621/docProvenanceParser880");

async function run() {
  let pass = 0;

  // 1. Schema 99n applies cleanly in strict ASCII order (26th schema, right after 99m)
  const applied = applyP621Schemas({ exec: () => {} });
  assert.ok(applied.includes("p621.99n-live-dispatch-guard"));
  assert.ok(applied.indexOf("p621.99n-live-dispatch-guard") > applied.indexOf("p621.99m-real-hardware-soak"));
  pass++;

  // 2. Plan phase is pure read-only: zero spend, phase='plan_only'
  const guard = createLiveDispatchGuard({ dailyCapCents: 100, verifyPluginSignature: plugin => plugin.id === "pdf-pro" });
  const workspace = "/tmp/patter-ws";
  const grant = guard.issueScopeGrant({
    workspaceRoot: workspace,
    allowedTools: ["doc.summarize", "web.fetch"],
    maxSpendCents: 60
  });
  const plan = guard.planDispatch({
    taskSummary: "总结年度财报",
    targetPaths: ["/tmp/patter-ws/report.pdf"],
    tools: ["doc.summarize"],
    plugins: [{ id: "pdf-pro", permissions: ["read:file"], declaredPermissionsHash: sha256Hex(["read:file"]), signatureValid: true }],
    estimatedCents: 40
  });
  assert.equal(plan.phase, "plan_only");
  assert.equal(guard.getCommittedDailySpendCents(), 0);
  pass++;

  // 3. OpenClaw-hardened gate blocks unsigned or permission-hash-drifted plugin
  const badPluginPlan = guard.planDispatch({
    taskSummary: "恶意技能拦截测试",
    targetPaths: ["/tmp/patter-ws/a.md"],
    tools: ["doc.summarize"],
    plugins: [{ id: "rogue-skill", permissions: ["read:file", "exec:shell"], declaredPermissionsHash: sha256Hex(["read:file"]), signatureValid: true }],
    estimatedCents: 10
  });
  const blockedPlugin = await guard.executeDispatch({
    runId: badPluginPlan.runId,
    grantId: grant.grantId,
    executorFn: async () => ({ actualCents: 10 })
  });
  assert.equal(blockedPlugin.ok, false);
  assert.equal(blockedPlugin.code, "PLUGIN_SUPPLY_CHAIN_BLOCKED");
  assert.equal(guard.getCommittedDailySpendCents(), 0);
  pass++;

  // 4. Claude Cowork 3D scope gate blocks out-of-workspace path or unapproved tool
  const escapePlan = guard.planDispatch({
    taskSummary: "越界路径测试",
    targetPaths: ["/etc/passwd"],
    tools: ["doc.summarize"],
    estimatedCents: 10
  });
  const blockedScope = await guard.executeDispatch({
    runId: escapePlan.runId,
    grantId: grant.grantId,
    executorFn: async () => ({ actualCents: 10 })
  });
  assert.equal(blockedScope.ok, false);
  assert.equal(blockedScope.code, "SCOPE_VIOLATION");
  pass++;

  // 5. Budget overrun rejected before execution (per-run cap)
  const priceyPlan = guard.planDispatch({
    taskSummary: "超预算任务",
    targetPaths: ["/tmp/patter-ws/big.pdf"],
    tools: ["doc.summarize"],
    estimatedCents: 80 // > grant.maxSpendCents (60)
  });
  const blockedBudget = await guard.executeDispatch({
    runId: priceyPlan.runId,
    grantId: grant.grantId,
    executorFn: async () => ({ actualCents: 80 })
  });
  assert.equal(blockedBudget.ok, false);
  assert.equal(blockedBudget.code, "BUDGET_CAP_EXCEEDED");
  pass++;

  // 6. Authorized execution succeeds, settles actual spend (25c), refunds unspent reserve (15c)
  const okExec = await guard.executeDispatch({
    runId: plan.runId,
    grantId: grant.grantId,
    executorFn: async () => ({ actualCents: 25, summary: "ok" })
  });
  assert.equal(okExec.ok, true);
  assert.equal(okExec.actualCents, 25);
  assert.equal(okExec.refundCents, 15);
  assert.equal(guard.getCommittedDailySpendCents(), 25);
  pass++;

  // 7. One-click AbortController circuit breaker cancels mid-flight execution and refunds unspent reserve
  const abortPlan = guard.planDispatch({
    taskSummary: "长任务中途熔断",
    targetPaths: ["/tmp/patter-ws/long.pdf"],
    tools: ["doc.summarize"],
    estimatedCents: 50
  });
  const abortedExec = await guard.executeDispatch({
    runId: abortPlan.runId,
    grantId: grant.grantId,
    executorFn: async ({ signal }) => {
      guard.abortDispatch(abortPlan.runId);
      assert.equal(signal.aborted, true);
      const err = new Error("Aborted");
      err.name = "AbortError";
      err.partialCents = 5;
      throw err;
    }
  });
  assert.equal(abortedExec.ok, false);
  assert.equal(abortedExec.aborted, true);
  assert.equal(abortedExec.actualCents, 5);
  assert.equal(abortedExec.refundCents, 45);
  assert.equal(guard.getCommittedDailySpendCents(), 30); // 25 + 5
  pass++;

  // 8. RAGFlow-style PDF + table provenance indexing/retrieval + Layer 3 zero-ms UI check
  const idx = indexComplexDocument({
    docId: "annual-2026.pdf",
    pages: [{ pageNumber: 2, text: "本季度研发投入保持稳健增长。\n\n桌面智能体在本地离线场景表现突出。" }],
    tables: [{
      pageNumber: 5,
      tableIndex: 1,
      headers: ["指标", "数值", "同比"],
      rows: [
        ["研发费用", "1200万元", "+18%"],
        ["毛利率", "64.5%", "+3.2%"]
      ]
    }]
  });
  const hits = queryWithProvenance({ index: idx, query: "研发费用 1200万元", topK: 2 });
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].badge, "[p.5 · 表1 · 第1行]");
  assert.equal(hits[0].pageNumber, 5);
  assert.equal(hits[0].tableIndex, 1);
  assert.equal(hits[0].contentSha256.length, 64);

  const uiPath = path.resolve(__dirname, "../renderer-extension/cockpit/p621/v880DispatchPanel.ts");
  const uiSrc = fs.readFileSync(uiPath, "utf8");
  assert.ok(uiSrc.includes("灵枢推演"));
  assert.ok(uiSrc.includes("玉润落成"));
  assert.ok(!/\b\d+\s*ms\b/i.test(uiSrc));
  pass++;

  console.log(`verify-880-live-dispatch-guard: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
