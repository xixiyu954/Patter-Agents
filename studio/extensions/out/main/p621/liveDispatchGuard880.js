"use strict";

const crypto = require("node:crypto");
const path = require("node:path");

function sha256Hex(value) {
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return crypto.createHash("sha256").update(s, "utf8").digest("hex");
}

function isSubPath(rootDir, targetPath) {
  if (typeof rootDir !== "string" || typeof targetPath !== "string") return false;
  if (rootDir.includes("\0") || targetPath.includes("\0")) return false;
  const normRoot = path.resolve(rootDir);
  const normTarget = path.resolve(targetPath);
  const rel = path.relative(
    process.platform === "win32" ? normRoot.toLowerCase() : normRoot,
    process.platform === "win32" ? normTarget.toLowerCase() : normTarget
  );
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function createLiveDispatchGuard({
  db = null,
  dailyCapCents = 500,
  verifyPluginSignature = null,
  nowFn = () => Date.now()
} = {}) {
  function cents(value) {
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError("费用必须是非负整数分");
    return value;
  }
  cents(dailyCapCents);
  const grants = new Map();
  const runs = new Map();
  const ledger = [];
  const activeControllers = new Map();

  function getDayKey() {
    return new Date(nowFn()).toISOString().slice(0, 10);
  }

  function getCommittedDailySpendCents(dayKey = getDayKey()) {
    if (db) return Math.max(0,db.prepare("SELECT COALESCE(SUM(CASE entry_type WHEN 'reserve' THEN amount_cents WHEN 'refund' THEN -amount_cents ELSE 0 END),0) AS n FROM p880_dispatch_budget_ledger WHERE day_key=?").get(dayKey).n);
    let total = 0;
    for (const entry of ledger) {
      if (entry.dayKey !== dayKey) continue;
      if (entry.entryType === "reserve") total += entry.amountCents;
      else if (entry.entryType === "refund") total -= entry.amountCents;
    }
    return Math.max(0, total);
  }

  function getDailyBudgetStatus(dayKey = getDayKey()) {
    const usedCents = getCommittedDailySpendCents(dayKey);
    const remainingCents = Math.max(0, dailyCapCents - usedCents);
    return {
      dayKey,
      dailyCapCents,
      usedCents,
      remainingCents,
      exhausted: remainingCents === 0
    };
  }

  function issueScopeGrant({ workspaceRoot, allowedTools, maxSpendCents, ttlSeconds = 1800 }) {
    if (!workspaceRoot || !Array.isArray(allowedTools) || allowedTools.length === 0) {
      throw new TypeError("workspaceRoot and non-empty allowedTools are required");
    }
    const grantId = crypto.randomUUID();
    const now = nowFn();
    const grant = {
      grantId,
      workspaceRoot: path.resolve(workspaceRoot),
      allowedTools: allowedTools.slice(),
      maxSpendCents: cents(maxSpendCents ?? 0),
      grantedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSeconds * 1000).toISOString(),
      revoked: false
    };
    if (db) db.prepare("INSERT INTO p880_dispatch_scope_grants VALUES(?,?,?,?,?,0,?)").run(grantId,grant.workspaceRoot,JSON.stringify(grant.allowedTools),grant.maxSpendCents,grant.expiresAt,grant.grantedAt);
    grants.set(grantId, grant);
    return structuredClone(grant);
  }

  function revokeScopeGrant(grantId) {
    const g = grants.get(grantId);
    if (g) g.revoked = true;
    if (db && g) db.prepare("UPDATE p880_dispatch_scope_grants SET revoked=1 WHERE grant_id=?").run(grantId);
    return Boolean(g);
  }

  function planDispatch({ taskSummary, targetPaths = [], tools = [], plugins = [], estimatedCents = 0 }) {
    const runId = crypto.randomUUID();
    const est = cents(estimatedCents);
    const plan = {
      runId,
      phase: "plan_only",
      taskSummary: String(taskSummary || ""),
      targetPaths: targetPaths.map((p) => (String(p).includes("\0") ? "\0INVALID" : path.resolve(p))),
      tools: tools.slice(),
      plugins: structuredClone(plugins),
      estimatedCents: est,
      actualCents: 0,
      blockReason: null,
      createdAt: new Date(nowFn()).toISOString(),
      updatedAt: new Date(nowFn()).toISOString()
    };
    runs.set(runId, plan);
    return structuredClone(plan);
  }

  async function executeDispatch({ runId, grantId, executorFn }) {
    const run = runs.get(runId);
    if (!run) throw new Error(`Unknown runId: ${runId}`);
    if (typeof executorFn !== "function") throw new TypeError("executorFn is required");

    // Prevent replay / double-spend of already-started or terminal runs
    if (run.phase !== "plan_only" && run.phase !== "awaiting_grant") {
      return {
        ok: false,
        blocked: true,
        code: "INVALID_STATE_TRANSITION",
        detail: `任务处于 ${run.phase} 状态，禁止重复实发`,
        run: { ...run }
      };
    }

    const block = (code, detail) => {
      run.phase = "blocked";
      run.blockReason = `${code}: ${detail}`;
      run.updatedAt = new Date(nowFn()).toISOString();
      return { ok: false, blocked: true, code, detail, run: { ...run } };
    };

    // Gate 1: Plugin Ed25519 signature + permission manifest hash verification
    for (const plugin of run.plugins) {
      if (!plugin || typeof plugin.id !== "string" || !plugin.id.trim()) {
        return block("PLUGIN_SUPPLY_CHAIN_BLOCKED", "插件缺少有效标识");
      }
      const expectedPermHash = sha256Hex(plugin.permissions || []);
      if (plugin.declaredPermissionsHash && plugin.declaredPermissionsHash !== expectedPermHash) {
        return block("PLUGIN_SUPPLY_CHAIN_BLOCKED", `权限哈希漂移: ${plugin.id}`);
      }
      if (typeof verifyPluginSignature === "function") {
        let sigOk = false;
        try {
          sigOk = verifyPluginSignature(structuredClone(plugin)) === true;
        } catch (_) {
          sigOk = false;
        }
        if (!sigOk) {
          return block("PLUGIN_SUPPLY_CHAIN_BLOCKED", `签名校验未通过: ${plugin.id}`);
        }
      } else {
        return block("PLUGIN_SUPPLY_CHAIN_BLOCKED", `未签名插件禁止实发: ${plugin.id}`);
      }
    }

    // Gate 2: Claude Cowork 3D Scoped Permission Grant check
    const grant = grants.get(grantId);
    if (!grant || grant.revoked) {
      return block("SCOPE_VIOLATION", "缺少有效作用域授权或授权已吊销");
    }
    if (nowFn() > Date.parse(grant.expiresAt)) {
      return block("SCOPE_VIOLATION", "作用域授权已过期");
    }
    for (const tool of run.tools) {
      if (!grant.allowedTools.includes(tool)) {
        return block("SCOPE_VIOLATION", `未授权工具: ${tool}`);
      }
    }
    for (const tp of run.targetPaths) {
      if (!isSubPath(grant.workspaceRoot, tp)) {
        return block("SCOPE_VIOLATION", `路径越界: ${tp}`);
      }
    }
    if (run.estimatedCents > grant.maxSpendCents) {
      return block("BUDGET_CAP_EXCEEDED", `单次预估超出授权上限 (${run.estimatedCents} > ${grant.maxSpendCents})`);
    }

    // Gate 3: Atomic daily budget pre-reservation
    const dayKey = getDayKey();
    const iso = () => new Date(nowFn()).toISOString();
    const record = (entryType, amountCents) => {
      const id = crypto.randomUUID(), time = iso();
      if (db) db.prepare("INSERT INTO p880_dispatch_budget_ledger(entry_id,run_id,day_key,entry_type,amount_cents,created_at) VALUES(?,?,?,?,?,?)")
        .run(id, runId, dayKey, entryType, amountCents, time);
      else ledger.push({entryId:id, runId, dayKey, entryType, amountCents, createdAt:time});
    };
    const atomic = fn => {
      if (!db) return fn();
      db.exec("SAVEPOINT p880_budget");
      try {
        const result = fn();
        db.exec("RELEASE p880_budget");
        return result;
      } catch (error) {
        db.exec("ROLLBACK TO p880_budget; RELEASE p880_budget");
        throw error;
      }
    };
    const reserved = atomic(() => {
      if (getCommittedDailySpendCents(dayKey) > dailyCapCents - run.estimatedCents) return false;
      if (db) db.prepare("INSERT INTO p880_dispatch_execution_runs(run_id,phase,grant_id,estimated_cents,created_at,updated_at) VALUES(?,'executing',?,?,?,?)")
        .run(runId, grantId, run.estimatedCents, run.createdAt, iso());
      record("reserve",run.estimatedCents);
      return true;
    });
    if (!reserved) return block("BUDGET_CAP_EXCEEDED", "超出当日预算上限");
    const controller = new AbortController();
    activeControllers.set(runId, controller);
    Object.assign(run, {phase:"executing", grantId, updatedAt:iso()});
    let outcome, failed = false, failure;
    try {
      outcome = await executorFn({signal:controller.signal,run:structuredClone(run)});
    } catch (error) {
      failed = true;
      failure = error;
    } finally {
      activeControllers.delete(runId);
    }
    const aborted = controller.signal.aborted || failure?.name === "AbortError";
    const reported = failed ? failure?.partialCents : outcome?.actualCents;
    const known = Number.isSafeInteger(reported) && reported >= 0;
    // Keep the reservation until a missing or invalid charge is reconciled.
    const actualCents = known ? reported : 0;
    const refundCents = known ? Math.max(0,run.estimatedCents - reported) : 0;
    const phase = !known ? "blocked" : aborted ? "aborted" : failed ? "blocked" : "completed";
    const blockReason = !known ? "UNCONFIRMED_COST" : aborted ? "USER_ABORTED" : failed ? "EXECUTION_ERROR" : null;
    const updatedAt = iso();
    atomic(() => {
      if (known) {
        if (actualCents > run.estimatedCents) record("reserve", actualCents - run.estimatedCents);
        if (refundCents) record("refund", refundCents);
        record("settle", actualCents);
      }
      if (db && db.prepare("UPDATE p880_dispatch_execution_runs SET phase=?,actual_cents=?,block_reason=?,updated_at=? WHERE run_id=? AND phase='executing'")
        .run(phase,actualCents,blockReason,updatedAt,runId).changes !== 1) throw Error("任务状态不一致，请核对记录");
    });
    Object.assign(run, {phase,actualCents,blockReason,updatedAt});
    return {ok:phase==="completed",blocked:phase==="blocked",aborted,actualCents:known?actualCents:null,
      refundCents,needsReview:!known,result:outcome,run:structuredClone(run)};
  }

    function abortDispatch(runId) {
    const controller = activeControllers.get(runId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  return {
    issueScopeGrant,
    revokeScopeGrant,
    planDispatch,
    executeDispatch,
    abortDispatch,
    getRun: (runId) => (runs.has(runId) ? structuredClone(runs.get(runId)) : null),
    getDailyBudgetStatus,
    getCommittedDailySpendCents,
    getLedger: () => db ? db.prepare("SELECT entry_id entryId,run_id runId,day_key dayKey,entry_type entryType,amount_cents amountCents,created_at createdAt FROM p880_dispatch_budget_ledger ORDER BY rowid").all() : structuredClone(ledger)
  };
}

module.exports = {
  sha256Hex,
  createLiveDispatchGuard
};
