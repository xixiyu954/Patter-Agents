// Stage 4 (PR-22A/17A) service facade.
//
// Single controlled entry point for workstation persistence and the
// native runtime skeleton. Boundaries (xhigh pre-review stage4-pre):
//  - Repository/runtime raw objects are never exposed to
//    agentToolLoop or the renderer; index and the future stage-5
//    scheduler go through this facade. No IPC is added in stage 4.
//  - Every tool call flows NativeAgentRuntime -> toolPort ->
//    ToolRegistry.invoke (stage-3 unified approval pipeline). There
//    is no second execution path, no boolean tool approval and no
//    auto-approve. Plan approval uses the same engine + single-use
//    tapr-* records + runApprovedOperation claim, and grants no
//    tool/session/workspace authorization.
//  - The production model adapter is NOT wired in stage 4:
//    runGoal fails closed with NATIVE_MODEL_NOT_WIRED before any
//    claim/approval, because real model calls are bound to
//    agentToolLoop routing/budget/settlement and a second channel
//    would create a third execution/billing system (audit risk 9).
//    Tests inject a fake callModel through deps.
//  - Whole-workspace checkpoint ports are not injected (file-level
//    Undo is not equivalent); rollbackRun therefore returns false.
//  - externalAgentManager (management plane: catalog/probe/install/
//    gateway config) and this facade (execution skeleton) never
//    schedule or call each other in stage 4.
"use strict";
const node_fs = require("node:fs");
const node_path = require("node:path");
const node_crypto = require("node:crypto");
const approvalEngine = require("../../stage12/main/services/deterministicApprovalEngine.js");
const { NativeAgentRuntime } = require("../../stage12/main/workstation/nativeAgentRuntime.js");
const workstation = require("../../stage12/main/workstation/workstationDbMigration.js");

const SNAPSHOT_TO_RUN_STATUS = {
  PLANNING: "running",
  AWAITING_PLAN_APPROVAL: "awaiting_approval",
  EXECUTING_STEP: "running",
  AWAITING_STEP_APPROVAL: "awaiting_approval",
  VERIFYING_ARTIFACTS: "running",
  DELIVERED: "completed",
  FAILED: "failed",
  ABORTED: "aborted",
  ROLLED_BACK: "aborted",
  IDLE: "queued",
};

function terminalTime(startedAt) {
  const now = new Date().toISOString();
  return startedAt && now < startedAt ? startedAt : now;
}

function validateWorkspaceRoot(input) {
  if (typeof input !== "string" || !input || input.includes("\0")) {
    throw new Error("NATIVE_VALIDATION: workspaceRoot is required");
  }
  // Reject UNC/device paths BEFORE any filesystem access (P1-05).
  if (/^[\\/]{2}/.test(input)) {
    throw new Error("NATIVE_VALIDATION: workspaceRoot must not be a UNC/device path");
  }
  let real;
  try {
    real = node_fs.realpathSync(input);
  } catch {
    throw new Error(`NATIVE_VALIDATION: workspaceRoot does not exist: ${input}`);
  }
  let stat;
  try {
    stat = node_fs.statSync(real);
  } catch {
    throw new Error(`NATIVE_VALIDATION: workspaceRoot is not accessible: ${input}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`NATIVE_VALIDATION: workspaceRoot is not a directory: ${input}`);
  }
  if (node_path.parse(real).root === real) {
    throw new Error("NATIVE_VALIDATION: workspaceRoot must not be a filesystem root");
  }
  if (real.startsWith("\\\\")) {
    throw new Error("NATIVE_VALIDATION: workspaceRoot must not be a UNC path");
  }
  return real;
}

class Stage4Services {
  #db;
  #approvalService;
  #toolRegistry;
  #callModel;
  #disposing = false;
  #runtime = null;
  #runContexts = new Map();
  #facadeRuns = new Map();
  #facadeControllers = new Map();
  #facadeSettlements = new Map();
  #workspaceReservations = new Map();

  constructor(deps) {
    this.#db = deps.db;
    this.flags = deps.flags;
    this.#approvalService = deps.approvalService;
    this.#toolRegistry = deps.toolRegistry;
    this.dataDir = deps.dataDir;
    this.#callModel = deps.callModel ?? null;
  }

  status() {
    return {
      flags: {
        workstationDb: this.flags.isEnabled("workstationDb"),
        nativeAgentRuntime: this.flags.isEnabled("nativeAgentRuntime"),
        unifiedApproval: this.flags.isEnabled("unifiedApproval"),
      },
      db: this.#db.getStage4Status(),
      modelWired: Boolean(this.#callModel),
      checkpointWired: false,
      activeRunIds: this.activeRunIds(),
    };
  }

  repositoryCapability() {
    if (!this.flags.isEnabled("workstationDb")) {
      return { ok: false, reason: "feature workstationDb is off" };
    }
    const dbStatus = this.#db.getStage4Status();
    if (!dbStatus.repositoryReady) {
      return {
        ok: false,
        reason: `workstation repository not ready (migration=${dbStatus.migrationStatus}, recovery=${dbStatus.recoveryStatus})`,
      };
    }
    return { ok: true };
  }

  runtimeCapability() {
    const repo = this.repositoryCapability();
    if (!repo.ok) return repo;
    if (!this.flags.isEnabled("nativeAgentRuntime")) {
      return { ok: false, reason: "feature nativeAgentRuntime is off" };
    }
    if (!this.flags.isEnabled("unifiedApproval")) {
      return { ok: false, reason: "nativeAgentRuntime requires unifiedApproval" };
    }
    if (!this.#approvalService) return { ok: false, reason: "approval service unavailable" };
    if (!this.#toolRegistry) return { ok: false, reason: "tool registry unavailable" };
    return { ok: true };
  }

  #assertRepository() {
    const cap = this.repositoryCapability();
    if (!cap.ok) throw new Error(`STAGE4_CAPABILITY_DISABLED: ${cap.reason}`);
    const repo = this.#db.getWorkstationRepository();
    if (!repo) throw new Error("STAGE4_CAPABILITY_DISABLED: workstation repository not ready");
    return repo;
  }

  // ---- PR-22A workflow persistence (facade surface for stage 5) ----
  upsertWorkflow(workflow, opts) {
    return this.#assertRepository().upsertWorkflow(workflow, opts);
  }
  getWorkflow(id) {
    return this.#assertRepository().getWorkflowById(id);
  }
  listWorkflows() {
    return this.#assertRepository().listWorkflows();
  }
  listEnabledWorkflows() {
    return this.#assertRepository().listEnabledWorkflows();
  }
  setWorkflowEnabled(id, enabled, expectedUpdatedAt) {
    return this.#assertRepository().setWorkflowEnabled(id, enabled, expectedUpdatedAt);
  }
  deleteWorkflow(id) {
    return this.#assertRepository().deleteWorkflow(id);
  }
  createWorkflowRun({ workflowId, runId, triggerSource }) {
    const repo = this.#assertRepository();
    const workflow = repo.getWorkflowById(workflowId);
    if (!workflow) throw new Error(`WORKSTATION_NOT_FOUND: workflow ${workflowId} not found`);
    return repo.saveRun({
      runId,
      workflowId,
      triggerSource: triggerSource ?? "manual",
      status: "queued",
      startedAt: new Date().toISOString(),
      artifacts: [],
    });
  }
  getWorkflowRun(runId) {
    return this.#assertRepository().getRun(runId);
  }
  listWorkflowRuns(workflowId, limit) {
    return this.#assertRepository().listRuns(workflowId, limit);
  }
  listStepLogs(runId, limit) {
    return this.#assertRepository().listStepLogs(runId, limit);
  }
  listGuiEvents(runId, limit) {
    return this.#assertRepository().listGuiEvents(runId, limit);
  }
  /** Controlled closeout for a queued run that was never claimed. */
  cancelQueuedWorkflowRun(runId, workflowId, reason) {
    return this.#assertRepository().closeQueuedRun(runId, workflowId, reason ?? "cancelled before claim");
  }
  // ---- Stage 5 scheduler passthroughs (parent-run ownership) ----
  // The stage-5 coordinator claims the parent workflow run atomically
  // (bound to the workflow version + workspace it validated) and owns
  // its terminal state; agent nodes run as child native runs without
  // workflowId so there is never a double claim.
  claimWorkflowRun(input) {
    return this.#assertRepository().claimWorkflowRun(input);
  }
  saveWorkflowRun(record) {
    return this.#assertRepository().saveRun(record);
  }
  appendStepLog(entry) {
    return this.#assertRepository().appendStepLog(entry);
  }
  logGuiEvent(entry) {
    return this.#assertRepository().logGuiEvent(entry);
  }

  // ---- PR-17A native runtime ----
  #ensureRuntime() {
    if (this.#runtime) return this.#runtime;
    this.#runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!this.#callModel) {
          throw new Error(
            "NATIVE_MODEL_NOT_WIRED: 生产模型适配未接线（阶段 4 骨架），拒绝执行"
          );
        }
        return this.#callModel(req);
      },
      requestPlanApproval: (req) => this.#requestPlanApproval(req),
      toolPort: {
        listTools: () => this.#toolRegistry.listNativeModelTools(),
        invokeTool: (name, args, ctx) => this.#invokeTool(name, args, ctx),
      },
      onSnapshot: async (snapshot) => {
        const context = this.#runContexts.get(snapshot.runId);
        if (context?.onSnapshot) await context.onSnapshot(snapshot);
      },
      onToolResult: async (info) => {
        const context = this.#runContexts.get(info.runId);
        if (context?.onToolResult) await context.onToolResult(info);
      },
      // createCheckpoint/rollbackCheckpoint intentionally not wired.
    });
    return this.#runtime;
  }

  async #invokeTool(name, args, ctx) {
    const executionTracker = { settledPromise: null };
    let result;
    try {
      result = await this.#toolRegistry.invoke(name, args, {
        conversationId: ctx.conversationId,
        runId: ctx.runId,
        stepId: ctx.stepId,
        workspacePath: ctx.workspaceRoot,
        allowedTools: ctx.allowedTools,
        expectedRegistrationId: ctx.registrationId ?? null,
        executionTracker,
        signal: ctx.signal,
      });
    } finally {
      // P0-10/P0-07: once a real execution has started, every exit
      // path (timeout OUTCOME_UNKNOWN, approval/claim exception,
      // normal return) waits for true settlement before returning
      // control, so the runtime never reports settled or releases
      // the workspace lock early. No retry is attempted.
      if (executionTracker.settledPromise) {
        await executionTracker.settledPromise;
      }
    }
    return {
      ok: result?.ok === true,
      summary: result?.summary ?? "",
      data: result?.data,
      errorCode: result?.errorCode,
      errorMessage: result?.errorMessage,
      approvalId: result?.approvalId ?? null,
    };
  }

  async #requestPlanApproval(req) {
    if (req.signal?.aborted) return false;
    if (!Array.isArray(req.plan) || req.plan.length === 0) return false;
    const planDigest = approvalEngine.computeApprovalFingerprint({
      goal: req.goal,
      workspaceRoot: req.workspaceRoot,
      plan: req.plan.map((s) => ({
        id: s.id,
        title: s.title,
        rationale: s.rationale,
        expectedTools: s.expectedTools,
        requiresApproval: s.requiresApproval,
      })),
    });
    const intent = {
      toolName: "native.plan",
      source: "service",
      riskLevel: "external_side_effect",
      approvalPolicy: "always_confirm",
      actionType: "native.plan",
      insideWorkspace: true,
      params: {
        goal: workstation.capRedactedText(req.goal, 500),
        planDigest,
        stepCount: req.plan.length,
      },
      bindings: { runId: req.runId, workspaceRoot: req.workspaceRoot, planDigest },
    };
    const preview = req.plan
      .map((s, i) => `${i + 1}. ${s.title}${s.rationale ? `（${s.rationale}）` : ""}`)
      .join("\n");
    let outcome = null;
    const engine = new approvalEngine.DeterministicApprovalEngine({
      askUser: async (prompt) => {
        outcome = await this.#approvalService.requestToolApproval({
          runId: req.runId,
          stepId: null,
          conversationId: req.conversationId,
          workspaceId: req.workspaceRoot,
          intent: prompt.request.intent,
          evaluation: prompt.evaluation,
          display: {
            requesterLabel: `确认 Native Agent 执行计划（共 ${req.plan.length} 步）`,
            riskNotice:
              "计划批准不授予任何工具权限：每个副作用工具仍将逐个进入统一审批。文件 Undo 仅覆盖已捕获检查点的文件。",
            previewSnippet: workstation.capRedactedText(preview, 1400),
            targetDisplay: req.workspaceRoot,
            undoable: false,
          },
          signal: req.signal,
        });
        return outcome.approved === true;
      },
    });
    const decision = await engine.evaluate({
      conversationId: req.conversationId,
      runId: req.runId,
      requestId: node_crypto.randomUUID(),
      intent,
    });
    if (!decision.approved) return false;
    if (req.signal?.aborted) {
      if (outcome?.approvalId) {
        this.#approvalService.cancelToolApproval(outcome.approvalId, "任务已取消，未执行");
      }
      return false;
    }
    try {
      // Single-use claim: the same plan approval can never be
      // replayed for a second run or a changed plan.
      await this.#approvalService.runApprovedOperation(
        {
          outcome,
          evaluation: decision.evaluation,
          intent,
          runId: req.runId,
          signal: req.signal,
        },
        async () => ({ ok: true })
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Run one native goal. With workflowId, this is explicitly a
   * single-goal contract (singleGoal:true required): the caller
   * pre-creates the queued workflow_runs row, the facade atomically
   * claims it and owns its terminal state. Multi-node workflow
   * parent-state ownership stays with the stage-5 coordinator.
   * Without workflowId the run is in-memory only (skeleton/test
   * surface; production model is not wired, so it cannot become a
   * production side-effect entry in stage 4).
   */
  async runGoal(options) {
    if (this.#disposing) {
      throw new Error("STAGE4_DISPOSING: facade is shutting down, new runs refused");
    }
    const cap = this.runtimeCapability();
    if (!cap.ok) throw new Error(`STAGE4_CAPABILITY_DISABLED: ${cap.reason}`);
    if (!this.#callModel) {
      throw new Error("NATIVE_MODEL_NOT_WIRED: 生产模型适配未接线（阶段 4 骨架），拒绝执行");
    }
    const requestedGoal = options?.goal;
    if (typeof requestedGoal !== "string" || !requestedGoal.trim() || requestedGoal.length > 20_000) {
      throw new Error("NATIVE_VALIDATION: goal must be 1..20000 chars");
    }
    const workspaceRoot = validateWorkspaceRoot(options?.workspaceRoot);
    // Freeze identity once (P0-06): getters on the caller's object
    // must never split facade/claim/runtime identity.
    const requestedRunId = options.runId;
    if (requestedRunId !== undefined && !workstation.isValidWorkstationId(requestedRunId)) {
      throw new Error("NATIVE_VALIDATION: runId format is invalid");
    }
    const requestedWorkflowId = options.workflowId ?? null;
    if (requestedWorkflowId !== null && !workstation.isValidWorkstationId(requestedWorkflowId)) {
      throw new Error("NATIVE_VALIDATION: workflowId format is invalid");
    }
    const fixedOptions = Object.freeze({
      goal: requestedGoal,
      workspaceRoot,
      runId: requestedRunId,
      workflowId: requestedWorkflowId,
      singleGoal: options.singleGoal,
      signal: options.signal,
      maxIterations: options.maxIterations,
      skillInstructions: (() => {
        const skills = options.skillInstructions;
        return Array.isArray(skills) ? Object.freeze([...skills]) : skills;
      })(),
      preferredTier: options.preferredTier,
      manualModelId: typeof options.manualModelId === "string" && options.manualModelId.trim()
        ? options.manualModelId.trim().slice(0, 128)
        : undefined,
      onActivity: typeof options.onActivity === "function" ? options.onActivity : undefined,
      conversationId: options.conversationId,
    });
    if (fixedOptions.preferredTier !== undefined &&
        !["fast", "reasoning", "vision"].includes(fixedOptions.preferredTier)) {
      throw new Error("NATIVE_VALIDATION: preferredTier is invalid");
    }
    if (fixedOptions.maxIterations !== undefined &&
        (!Number.isInteger(fixedOptions.maxIterations) || !Number.isFinite(fixedOptions.maxIterations))) {
      throw new Error("NATIVE_VALIDATION: maxIterations must be a finite integer");
    }
    if (fixedOptions.skillInstructions !== undefined &&
        (!Array.isArray(fixedOptions.skillInstructions) ||
         fixedOptions.skillInstructions.length > 16 ||
         fixedOptions.skillInstructions.some((x) => typeof x !== "string" || x.length > 20000))) {
      throw new Error("NATIVE_VALIDATION: skillInstructions exceeds bounds");
    }
    if (fixedOptions.conversationId !== undefined &&
        typeof fixedOptions.conversationId !== "string") {
      throw new Error("NATIVE_VALIDATION: conversationId must be a string");
    }
    const requestedSignal = fixedOptions.signal;
    if (requestedSignal !== undefined &&
        (typeof requestedSignal !== "object" || requestedSignal === null ||
         typeof requestedSignal.aborted !== "boolean" ||
         typeof requestedSignal.addEventListener !== "function" ||
         typeof requestedSignal.removeEventListener !== "function")) {
      throw new Error("NATIVE_VALIDATION: signal must be an AbortSignal");
    }
    const runId = requestedRunId ?? `run_${node_crypto.randomUUID().slice(0, 10)}`;
    // Reserve the run instance BEFORE claim/context writes (P0-06):
    // a duplicate runId is refused without touching the original
    // run's persistence context. The facade promise covers runtime
    // settlement PLUS terminal reconciliation (P0-09), and the
    // workspace reservation is held until that promise settles.
    if (this.#facadeRuns.size >= 4) {
      throw new Error("NATIVE_RUN_LIMIT: at most 4 concurrent native runs");
    }
    if (this.#facadeRuns.has(runId) || this.#runContexts.has(runId)) {
      throw new Error(`NATIVE_RUN_EXISTS: run ${runId} is already active`);
    }
    const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
    const lockKey = fold(workspaceRoot);
    for (const [otherRunId, otherKey] of this.#workspaceReservations) {
      const sep = process.platform === "win32" ? "\\" : "/";
      if (otherKey === lockKey || otherKey.startsWith(lockKey + sep) || lockKey.startsWith(otherKey + sep)) {
        throw new Error(`NATIVE_WORKSPACE_BUSY: workspace owned by run ${otherRunId}`);
      }
    }
    if (this.#disposing) {
      throw new Error("STAGE4_DISPOSING: facade is shutting down, new runs refused");
    }
    this.#workspaceReservations.set(runId, lockKey);
    // Placeholder before any claim/callback (P0-05): duplicate and
    // dispose paths observe this exact run instance from the start.
    let resolveRun;
    let rejectRun;
    const promise = new Promise((resolve, reject) => {
      resolveRun = resolve;
      rejectRun = reject;
    });
    this.#facadeRuns.set(runId, promise);
    const instanceController = new AbortController();
    this.#facadeControllers.set(runId, instanceController);
    const externalSignal = fixedOptions.signal;
    const onExternalAbort = () => instanceController.abort();
    if (externalSignal) {
      try {
        if (externalSignal.aborted) instanceController.abort();
        else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      } catch {
        instanceController.abort();
      }
    }
    const innerOptions = Object.freeze({ ...fixedOptions, signal: instanceController.signal });
    // New instance never inherits a prior settlement (P0-06).
    this.#facadeSettlements.delete(runId);
    let settledOnce = false;
    const settle = (ok, value) => {
      if (settledOnce) return;
      settledOnce = true;
      try {
        this.#facadeSettlements.set(runId, ok
          ? { ok: true, snapshot: JSON.parse(JSON.stringify(value)) }
          : { ok: false, error: workstation.capRedactedText(value instanceof Error ? value.message : String(value), 2000) });
        while (this.#facadeSettlements.size > 50) {
          this.#facadeSettlements.delete(this.#facadeSettlements.keys().next().value);
        }
      } catch { /* settlement cache must not block resolution */ }
      try {
        if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
      } catch { /* listener cleanup must not block settlement */ }
      try {
        if (this.#workspaceReservations.get(runId) === lockKey) {
          this.#workspaceReservations.delete(runId);
        }
        if (this.#facadeRuns.get(runId) === promise) {
          this.#facadeRuns.delete(runId);
          this.#facadeControllers.delete(runId);
        }
      } catch { /* cleanup must not block resolution */ }
      if (ok) resolveRun(value);
      else rejectRun(value);
    };
    this.#runGoalInner(innerOptions, runId, workspaceRoot).then(
      (snapshot) => settle(true, snapshot),
      (err) => settle(false, err)
    );
    return promise;
  }

  async #runGoalInner(options, runId, workspaceRoot) {
    const repo = this.#assertRepository();

    let claimedRun = null;
    if (options.workflowId !== undefined && options.workflowId !== null) {
      if (options.singleGoal !== true) {
        throw new Error(
          "STAGE4_SINGLE_GOAL_REQUIRED: workflowId 运行必须显式声明 singleGoal:true（多节点父运行终态归阶段 5 协调方）"
        );
      }
      if (!options.runId || options.runId !== runId) {
        throw new Error("STAGE4_RUN_ID_REQUIRED: workflowId 运行必须同时提供 runId");
      }
      const workflow = repo.getWorkflowById(options.workflowId);
      if (!workflow) throw new Error(`WORKSTATION_NOT_FOUND: workflow ${options.workflowId} not found`);
      if (!workflow.enabled) throw new Error(`WORKSTATION_DISABLED: workflow ${options.workflowId} is disabled`);
      const workflowRoot = validateWorkspaceRoot(workflow.workspaceRoot);
      const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
      if (fold(workflowRoot) !== fold(workspaceRoot)) {
        throw new Error("WORKSTATION_WORKSPACE_MISMATCH: 执行目录与工作流绑定目录不一致");
      }
      // Atomic claim with in-transaction eligibility recheck;
      // pre-claim failures leave the queued row for the caller to
      // close out, post-claim failures are ours.
      claimedRun = repo.claimWorkflowRun({
        runId,
        workflowId: options.workflowId,
        expectedWorkflowUpdatedAt: workflow.updatedAt,
        expectedWorkspaceRoot: workflow.workspaceRoot,
      });
    }

    let lastPersistedStatus = claimedRun ? "running" : null;
    const persistSnapshot = (snapshot) => {
      if (!claimedRun) return;
      const status = SNAPSHOT_TO_RUN_STATUS[snapshot.state] ?? "running";
      if (status === lastPersistedStatus && !["completed", "failed", "aborted"].includes(status)) {
        return; // merge duplicate non-terminal snapshots
      }
      const terminal = ["completed", "failed", "aborted"].includes(status);
      repo.saveRun({
        runId: claimedRun.runId,
        workflowId: claimedRun.workflowId,
        triggerSource: claimedRun.triggerSource,
        status,
        startedAt: claimedRun.startedAt,
        ...(terminal ? { finishedAt: terminalTime(claimedRun.startedAt) } : {}),
        summary: snapshot.finalText
          ? workstation.capRedactedText(snapshot.finalText, 4000)
          : undefined,
        artifacts: snapshot.artifacts ?? [],
        error: snapshot.error ? workstation.capRedactedText(snapshot.error, 2000) : undefined,
      });
      lastPersistedStatus = status;
    };
    const context = {
      onSnapshot: async (snapshot) => {
        persistSnapshot(snapshot);
        if (options.onActivity) {
          try {
            const labelMap = {
              PLANNING: "正在规划执行步骤…",
              AWAITING_PLAN_APPROVAL: "计划已生成，等待主界面审批放行…",
              EXECUTING_STEP: `执行中（第 ${(snapshot.currentStepIndex ?? 0) + 1} 步 / 共 ${snapshot.plan?.length ?? 1} 步）`,
              AWAITING_STEP_APPROVAL: "工具操作等待主界面审批放行…",
              VERIFYING_ARTIFACTS: "正在核验交付产物…",
              DELIVERED: "原生智能体已交付完成",
              FAILED: `执行失败：${snapshot.error ?? ""}`,
              ABORTED: "执行已中止"
            };
            const text = labelMap[snapshot.state] || `状态：${snapshot.state}`;
            const level = snapshot.state === "FAILED" ? "error" : snapshot.state === "ABORTED" ? "warn" : "step";
            options.onActivity({ level, text, state: snapshot.state });
          } catch {}
        }
      },
      onToolResult: async ({ stepId, toolName, result }) => {
        if (options.onActivity) {
          try {
            const snippet = String(result.ok ? result.output : (result.error || result.errorCode || "失败")).slice(0, 180);
            options.onActivity({
              level: result.ok ? "tool" : "warn",
              text: `[工具] ${toolName} → ${result.ok ? "成功" : "失败"}${snippet ? `：${snippet}` : ""}`
            });
          } catch {}
        }
        if (!claimedRun) return;
        repo.appendStepLog({
          runId: claimedRun.runId,
          nodeId: stepId,
          nodeType: "tool",
          status: result.ok ? "ok" : "failed",
          output: workstation.serializeRedactedJson(
            {
              callId: result.callId,
              toolName,
              ok: result.ok,
              errorCode: result.errorCode ?? null,
              approvalId: result.approvalId ?? null,
              summary: result.output,
              data: result.data ?? null,
            },
            4000
          ),
          durationMs: result.durationMs,
        });
      },
    };
    if (this.#runContexts.has(runId)) {
      throw new Error(`NATIVE_RUN_EXISTS: run ${runId} is already active`);
    }
    this.#runContexts.set(runId, context);
    try {
      const runtime = this.#ensureRuntime();
      const snapshot = await runtime.runGoal({
        goal: options.goal,
        workspaceRoot,
        skillInstructions: options.skillInstructions,
        preferredTier: options.preferredTier,
        ...(options.manualModelId ? { manualModelId: options.manualModelId } : {}),
        maxIterations: options.maxIterations,
        runId,
        conversationId: options.conversationId,
        signal: options.signal,
      });
      if (claimedRun) {
        // Reconcile terminal state if the terminal snapshot write
        // failed inside the runtime (P0-14/P0-06): read errors,
        // missing rows and terminal conflicts all produce an
        // explicit facade failure snapshot, never an unreconciled
        // DELIVERED. The row must not be left running after real
        // settlement.
        try {
          const row = repo.getRun(claimedRun.runId);
          if (!row) {
            throw new Error(`workflow run row ${claimedRun.runId} missing at reconciliation`);
          }
          const expectedStatus = SNAPSHOT_TO_RUN_STATUS[snapshot.state] ?? "failed";
          if (["queued", "running", "awaiting_approval"].includes(row.status)) {
            repo.saveRun({
              runId: claimedRun.runId,
              workflowId: claimedRun.workflowId,
              triggerSource: claimedRun.triggerSource,
              status: ["completed", "failed", "aborted"].includes(expectedStatus) ? expectedStatus : "failed",
              startedAt: claimedRun.startedAt,
              finishedAt: terminalTime(claimedRun.startedAt),
              summary: snapshot.finalText
                ? workstation.capRedactedText(snapshot.finalText, 4000)
                : undefined,
              artifacts: snapshot.artifacts ?? [],
              error: snapshot.error
                ? workstation.capRedactedText(snapshot.error, 2000)
                : undefined,
            });
          } else if (row.status !== expectedStatus) {
            throw new Error(
              `workflow run terminal conflict: row=${row.status} snapshot=${expectedStatus}`
            );
          }
        } catch (err) {
          snapshot.persistenceError = workstation.capRedactedText(err instanceof Error ? err.message : String(err), 1000);
          if (snapshot.state === "DELIVERED") {
            snapshot.state = "FAILED";
            snapshot.error = `${snapshot.error ? `${snapshot.error}; ` : ""}terminal reconciliation failed: ${snapshot.persistenceError}`;
          }
        }
      }
      return snapshot;
    } catch (err) {
      if (claimedRun) {
        // Post-claim failure ownership: close the row as failed.
        try {
          const row = repo.getRun(claimedRun.runId);
          if (!row) throw new Error("claimed run row missing at compensation");
          if (!["queued", "running", "awaiting_approval", "failed"].includes(row.status)) {
            throw new Error(`claimed run terminal conflict at compensation: ${row.status}`);
          }
          if (["queued", "running", "awaiting_approval"].includes(row.status)) {
            repo.saveRun({
              runId: claimedRun.runId,
              workflowId: claimedRun.workflowId,
              triggerSource: claimedRun.triggerSource,
              status: "failed",
              startedAt: claimedRun.startedAt,
              finishedAt: terminalTime(claimedRun.startedAt),
              artifacts: [],
              error: workstation.capRedactedText(
                err instanceof Error ? err.message : String(err),
                2000
              ),
            });
          }
        } catch (compErr) {
          const compMsg = workstation.capRedactedText(
            compErr instanceof Error ? compErr.message : String(compErr), 1000);
          if (err instanceof Error) {
            err.persistenceError = compMsg;
            err.message = `${err.message}; terminal compensation failed: ${compMsg}`;
          }
        }
      }
      throw err;
    } finally {
      if (this.#runContexts.get(runId) === context) {
        this.#runContexts.delete(runId);
      }
    }
  }

  /** WorkflowGoalWithSignal shape for stage 5: resolves only on
   *  real settlement; aborting the signal never fakes completion. */
  runGoalWithSignal(options, signal) {
    return this.runGoal({ ...options, signal });
  }

  activeRunIds() {
    const ids = new Set(this.#facadeRuns.keys());
    if (this.#runtime) {
      for (const id of this.#runtime.activeRunIds()) ids.add(id);
    }
    return [...ids];
  }

  async cancelRun(runId) {
    if (!workstation.isValidWorkstationId(runId)) {
      throw new Error("NATIVE_VALIDATION: runId format is invalid");
    }
    const facadePromise = this.#facadeRuns.get(runId);
    if (!facadePromise) {
      const settled = this.#facadeSettlements.get(runId);
      if (settled?.ok) {
        return { found: true, settled: true, snapshot: JSON.parse(JSON.stringify(settled.snapshot)) };
      }
      if (settled && !settled.ok) throw new Error(settled.error);
      return { found: false, settled: true, snapshot: null };
    }
    this.#facadeControllers.get(runId)?.abort();
    if (this.#runtime) this.#runtime.cancelRun(runId).catch(() => {});
    const snapshot = await facadePromise;
    return { found: true, settled: true, snapshot };
  }

  whenSettled(runId) {
    if (!workstation.isValidWorkstationId(runId)) {
      return Promise.reject(new Error("NATIVE_VALIDATION: runId format is invalid"));
    }
    const facadePromise = this.#facadeRuns.get(runId);
    if (facadePromise) return facadePromise;
    const settled = this.#facadeSettlements.get(runId);
    if (settled?.ok) return Promise.resolve(JSON.parse(JSON.stringify(settled.snapshot)));
    if (settled && !settled.ok) return Promise.reject(new Error(settled.error));
    return Promise.reject(new Error(`NATIVE_NOT_FOUND: run ${runId} is not tracked by this facade`));
  }

  beginShutdown() {
    this.#disposing = true;
  }

  async dispose(timeoutMs = 5000) {
    // Irreversibly close admission first, even if the runtime was
    // never created (P0-05).
    this.#disposing = true;
    for (const controller of this.#facadeControllers.values()) controller.abort();
    const facadePromises = [...this.#facadeRuns.entries()];
    const runtimeResult = this.#runtime
      ? await this.#runtime.dispose(timeoutMs)
      : { settled: true, unsettledRunIds: [] };
    if (!runtimeResult.settled) return runtimeResult;
    // Runtime settled; facade terminal reconciliation must also
    // finish before resources are released (P0-09).
    if (timeoutMs !== Number.POSITIVE_INFINITY) {
      let timer;
      await Promise.race([
        Promise.allSettled(facadePromises.map(([, promise]) => promise)),
        new Promise((resolve) => { timer = setTimeout(resolve, Math.min(Math.max(0, Number.isFinite(timeoutMs) ? timeoutMs : 0), 2147483647)); }),
      ]);
      clearTimeout(timer);
    } else {
      await Promise.allSettled(facadePromises.map(([, promise]) => promise));
    }
    const unsettledRunIds = facadePromises
      .map(([runId]) => runId)
      .filter((runId) => this.#facadeRuns.has(runId));
    return { settled: unsettledRunIds.length === 0, unsettledRunIds };
  }
}

module.exports = { Stage4Services, validateWorkspaceRoot };
