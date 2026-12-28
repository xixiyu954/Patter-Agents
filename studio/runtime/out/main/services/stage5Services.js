// Stage 5 (PR-19/17B/18/20/22B/21) service facade.
//
// Boundaries:
//  - GUI engine, script runner, scheduler, HUD and the IM skeleton are
//    owned here; index.js only wires IPC/lifecycle, the renderer only
//    sees the serializable status/CRUD surface below.
//  - Every side effect flows through the stage-3 unified approval
//    pipeline: script/GUI nodes via ToolRegistry.invoke, approval
//    gates and safety-lowering mutations via the same deterministic
//    engine + single-use tapr-* records + runApprovedOperation claim.
//    There is no boolean approval and no second execution path.
//  - Production vision (GUI planning), the production model adapter
//    and the ACP reviewer are NOT wired: capabilities fail closed and
//    status() says so explicitly (GUI_VISION_NOT_WIRED /
//    NATIVE_MODEL_NOT_WIRED / ACP_REVIEWER_NOT_WIRED). IM channels
//    have no official transport wired; the bridge always refuses
//    (IM_CHANNEL_NOT_WIRED) and never replies or triggers.
//  - All stage-5 flags default off. With every flag off this facade
//    registers no tools, no global shortcut, no timers/watchers and
//    no HUD window, and status().enabled is false so the renderer
//    panel renders null.
"use strict";
const node_path = require("node:path");
const node_crypto = require("node:crypto");
const approvalEngine = require("../../stage12/main/services/deterministicApprovalEngine.js");
const { WindowsComputerUseEngine, DEFAULT_GLOBAL_KILL_SWITCH_ACCELERATOR } =
  require("../../stage12/main/workstation/windowsComputerUse.js");
const { LocalScriptRunner } =
  require("../../stage12/main/workstation/localScriptRunner.js");
const { ImRemoteBridge, getImBridgeStatus } =
  require("../../stage12/main/workstation/imRemoteBridge.js");
const { HudOverlayManager } =
  require("../../stage12/main/workstation/hudOverlayManager.js");
const { WorkflowSchedulerService, isStartupGateOpen } =
  require("../../stage12/main/workstation/workflowSchedulerService.js");

const GATE_KEYS = [
  "databaseMigrated",
  "vaultAvailable",
  "permissionPolicyLoaded",
  "toolsRegistered",
  "automationEnabled",
  "noUpgradeOrRecovery",
];

function fail(code, message) {
  const err = new Error(message ? `${code}: ${message}` : code);
  err.code = code;
  throw err;
}

function boundedString(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

class Stage5Services {
  #db;
  #flags;
  #approvalService;
  #toolRegistry;
  #stage4;
  #skillRegistry;
  #electron;
  #onStateChanged;
  #runner;
  #guiEngine;
  #scheduler;
  #hud = null;
  #im;
  #acpReview = null;
  #imTransport = null;
  #accelerator;
  #killSwitchRegistered = false;
  #maintenance = false;
  #disposed = false;
  #started = false;
  #runIdentity = new Map(); // runId -> {workflowId, startedAt, triggerSource}
  #pendingApprovals = new Map(); // approvalId -> {outcome, evaluation, intent, runId, payloadHash}
  #hudTargetApp = "";
  #lastDiagnostic = null;

  constructor(deps) {
    this.#db = deps.db;
    this.#flags = deps.flags;
    this.#approvalService = deps.approvalService ?? null;
    this.#toolRegistry = deps.toolRegistry ?? null;
    this.#stage4 = deps.stage4;
    this.#skillRegistry = deps.skillRegistry ?? null;
    this.#electron = deps.electron ?? null;
    this.#onStateChanged = typeof deps.onStateChanged === "function" ? deps.onStateChanged : null;

    this.#runner = deps.runner ?? new LocalScriptRunner();
    this.#accelerator =
      boundedString(this.#getSetting("stage5.guiKillSwitchAccelerator", ""), 128).trim() ||
      DEFAULT_GLOBAL_KILL_SWITCH_ACCELERATOR;

    const storedPolicy = this.#readJsonSetting("stage5.guiPolicy", null);
    this.#guiEngine = deps.guiEngine ?? new WindowsComputerUseEngine({
      // Production vision is not wired; tests may inject a provider.
      visionProvider: deps.visionProvider ?? undefined,
      backend: deps.guiBackend ?? undefined,
      policy: {
        allowedProcesses: Array.isArray(storedPolicy?.allowedProcesses)
          ? storedPolicy.allowedProcesses.filter((x) => typeof x === "string").slice(0, 64)
          : [],
      },
      auditLogger: {
        // Persist before the engine acts; a throw fails closed.
        logGuiEvent: (entry) => this.#stage4.logGuiEvent(entry),
      },
      onHudUpdate: (state) => this.#applyHudState(state),
    });

    this.#acpReview = typeof deps.acpReview === "function" ? deps.acpReview : null;
    this.#imTransport = deps.imTransport ?? null;
    this.#im = new ImRemoteBridge(this.#imTransport ? { transport: this.#imTransport } : undefined);

    if (this.#electron?.BrowserWindow && this.#electron?.screen && deps.paths?.hudHtml && deps.paths?.hudPreload) {
      this.#hud = new HudOverlayManager({
        BrowserWindow: this.#electron.BrowserWindow,
        screen: this.#electron.screen,
        preloadPath: deps.paths.hudPreload,
        htmlPath: deps.paths.hudHtml,
        stateChannel: "patter:hud:state",
        onError: (code) => { this.#lastDiagnostic = code; },
      });
    }

    this.#scheduler = new WorkflowSchedulerService({
      persistence: this.#persistenceAdapter(),
      gateProvider: () => this.startupGate(),
      approvalService: this.#approvalPort(),
      toolRegistry: { invoke: (name, args, ctx) => this.#invokeTool(name, args, ctx) },
      runGoalWithSignal: (options, signal) => this.#runGoal(options, signal),
      resolveSkillPrompt: async (skillId) => {
        if (!this.#skillRegistry?.loadActivatedBodies) return null;
        const bodies = this.#skillRegistry.loadActivatedBodies([skillId]);
        const body = Array.isArray(bodies) ? bodies[0]?.body : null;
        return typeof body === "string" && body.trim() ? body : null;
      },
      isNodeAllowed: (type) => this.#isNodeAllowed(type),
      onRunUpdated: (record) => {
        this.#applyHudState({
          visible: ["queued", "running", "awaiting_approval"].includes(record.status),
          runId: record.runId,
          status: record.status,
          mode: "workflow",
          stepLabel: record.status === "awaiting_approval" ? "工作流等待审批" : "工作流运行中",
          stepIndex: 0,
          totalSteps: 0,
          message: boundedString(record.summary, 200),
        });
        this.#emitState();
      },
      onDiagnostic: (event) => {
        this.#lastDiagnostic = event?.code ?? null;
        this.#emitState();
      },
    });
  }

  // ---- settings helpers (string-valued settings table) ----
  #getSetting(key, fallback) {
    try {
      const value = this.#db?.getSetting?.(key, fallback);
      return typeof value === "string" ? value : fallback;
    } catch {
      return fallback;
    }
  }
  #setSetting(key, value) {
    this.#db.setSetting(key, String(value));
  }
  #readJsonSetting(key, fallback) {
    try {
      const raw = this.#getSetting(key, "");
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  #flag(name) {
    return this.#flags?.isEnabled?.(name) === true;
  }

  #emitState() {
    try { this.#onStateChanged?.(); } catch { /* renderer push must not break execution */ }
  }

  // ---- lifecycle ----
  start() {
    if (this.#started || this.#disposed) return this.status();
    this.#started = true;
    // Tool deps first: registration interlocks re-evaluate on flag and
    // approval-service changes; acp.review stays unregistered because
    // no reviewer is wired in production.
    this.#toolRegistry?.setStage5Deps?.({
      runner: this.#runner,
      guiEngine: this.#guiEngine,
      repositoryReady: () => this.#stage4.repositoryCapability().ok,
      acpReview: this.#acpReview,
      acpReady: () => Boolean(this.#acpReview),
    });
    if (this.#flag("windowsGuiAutomation")) this.#registerKillSwitch();
    if (this.#flag("workflowScheduler")) {
      this.#scheduler.hydrateAndStart(this.startupGate());
    }
    return this.status();
  }

  #registerKillSwitch() {
    const shortcut = this.#electron?.globalShortcut;
    if (!shortcut) {
      this.#killSwitchRegistered = false;
      this.#lastDiagnostic = "GUI_KILL_SWITCH_UNAVAILABLE";
      return false;
    }
    // Registration failure closes the GUI capability (fail-closed);
    // the engine itself also refuses to act without protection.
    this.#killSwitchRegistered =
      this.#guiEngine.registerGlobalKillSwitch(shortcut, this.#accelerator) === true;
    if (!this.#killSwitchRegistered) this.#lastDiagnostic = "GUI_KILL_SWITCH_UNAVAILABLE";
    this.#toolRegistry?.refreshStage5Tools?.();
    return this.#killSwitchRegistered;
  }

  async dispose(timeoutMs = 30000) {
    if (this.#disposed) return { settled: true, activeRunIds: [] };
    this.#disposed = true;
    this.#maintenance = true;
    try { this.#scheduler.dispose(); } catch { /* keep disposing */ }
    try { this.#guiEngine.dispose(); } catch { /* keep disposing */ }
    try { this.#hud?.dispose(); } catch { /* keep disposing */ }
    const settled = await this.#waitIdle(timeoutMs);
    return { settled, activeRunIds: this.activeRunIds() };
  }

  async #waitIdle(timeoutMs) {
    const idle = Promise.allSettled([
      this.#scheduler.whenIdle(),
      ...this.#stage4.activeRunIds().map((runId) => this.#stage4.whenSettled(runId)),
    ]).then(() => true);
    if (!Number.isFinite(timeoutMs)) return idle;
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), Math.max(0, Math.min(timeoutMs, 2147483647)));
    });
    const result = await Promise.race([idle, timeout]);
    clearTimeout(timer);
    return result;
  }

  activeRunIds() {
    return [...new Set([...this.#scheduler.activeRunIds(), ...this.#stage4.activeRunIds()])];
  }

  /**
   * Update coordination (audit risk 8): close admission, pause the
   * scheduler (stops cron/file-watch, cooperatively aborts active
   * runs), then wait for real settlement. On timeout the install is
   * refused — never force-killed — and the facade stays in
   * maintenance (no automatic resume; restart re-evaluates the gate).
   */
  async prepareForUpdate(timeoutMs = 120000) {
    this.#maintenance = true;
    try { this.#scheduler.pause("UPDATE_MAINTENANCE"); } catch { /* gate stays closed */ }
    this.#emitState();
    const settled = await this.#waitIdle(timeoutMs);
    if (!settled) {
      return {
        ok: false,
        reason: "UPDATE_DRAIN_TIMEOUT",
        activeRunIds: this.activeRunIds(),
        message: "自动化任务尚未排空，已拒绝安装升级（未强杀任务）",
      };
    }
    const unresolved = this.#scheduler.unresolvedRunIds();
    if (unresolved.length > 0) {
      return {
        ok: false,
        reason: "UPDATE_PERSISTENCE_FAULT",
        activeRunIds: unresolved,
        message: "工作流终态持久化存在故障，已拒绝安装升级",
      };
    }
    try { this.#hud?.updateState({ visible: false }); } catch { /* HUD is advisory */ }
    return { ok: true, activeRunIds: [] };
  }

  // ---- six-condition startup gate (real state, fail-closed) ----
  startupGate() {
    let dbStatus = null;
    try { dbStatus = this.#db?.getStage4Status?.() ?? null; } catch { dbStatus = null; }
    let vaultAvailable = false;
    try { vaultAvailable = this.#db?.getVault?.()?.isEncryptionAvailable?.() === true; } catch { vaultAvailable = false; }
    return {
      databaseMigrated: this.#stage4.repositoryCapability().ok,
      vaultAvailable,
      permissionPolicyLoaded: this.#flag("unifiedApproval") && Boolean(this.#approvalService),
      toolsRegistered: Boolean(this.#toolRegistry),
      automationEnabled: this.#flag("workflowScheduler"),
      noUpgradeOrRecovery:
        !this.#maintenance &&
        !this.#disposed &&
        (dbStatus === null || dbStatus.recoveryStatus === "done"),
    };
  }

  #isNodeAllowed(type) {
    if (type === "approval_gate") return true;
    if (type === "script") return this.#toolRegistry?.stage5Capability?.("script.run")?.ok === true;
    if (type === "gui_macro") return this.#toolRegistry?.stage5Capability?.("gui.executeGoal")?.ok === true;
    if (type === "agent_goal" || type === "skill_sop") {
      // Production model adapter is not wired (stage 4): agent nodes
      // fail closed instead of fabricating a run.
      return this.#flag("nativeAgentRuntime") && this.#stage4.status().modelWired === true;
    }
    return false;
  }

  // ---- status (panel shape + diagnostics) ----
  status() {
    const gate = this.startupGate();
    const gateOpen = isStartupGateOpen(gate);
    const missing = GATE_KEYS.filter((key) => gate[key] !== true);
    const toolStatus = this.#toolRegistry?.stage5ToolStatus?.() ?? {};
    const cap = (entry, fallbackReason) => ({
      available: entry?.ok === true,
      reason: entry?.ok === true ? "" : boundedString(entry?.reason, 200) || fallbackReason,
    });
    const imStatus = getImBridgeStatus({
      imRemoteBridge: this.#flag("imRemoteBridge"),
      workflowScheduler: this.#flag("workflowScheduler"),
      transportWired: Boolean(this.#imTransport),
      configured: this.#im.isConfigured(),
    });
    return {
      enabled: this.#flag("workstationStudio"),
      schedulerReady: this.#scheduler.isAutomationReady,
      emergencyStopped: this.#guiEngine.isEmergencyStopped,
      accelerator: this.#killSwitchRegistered && this.#guiEngine.isGlobalKillSwitchRegistered
        ? this.#accelerator
        : "",
      paused: this.#guiEngine.isPaused,
      capabilities: {
        scheduler: {
          available: this.#scheduler.isAutomationReady,
          reason: this.#scheduler.isAutomationReady
            ? ""
            : !gateOpen
              ? `启动门禁未满足：${missing.join(", ")}`
              : boundedString(this.#scheduler.pauseReason, 200),
        },
        scripts: cap(toolStatus["script.run"], "SCRIPT_RUNNER_UNAVAILABLE"),
        gui: cap(toolStatus["gui.executeGoal"], "GUI_ENGINE_UNAVAILABLE"),
        hud: {
          available: this.#flag("workstationHud") && Boolean(this.#hud),
          reason: this.#flag("workstationHud")
            ? (this.#hud ? "" : "HUD_WINDOW_UNAVAILABLE")
            : "feature workstationHud is off",
        },
        im: { available: imStatus.enabled, reason: imStatus.enabled ? "" : imStatus.reason },
      },
      gate,
      tools: toolStatus,
      im: imStatus,
      maintenance: this.#maintenance,
      activeRunIds: this.activeRunIds(),
      unresolvedRunIds: this.#scheduler.unresolvedRunIds(),
      lastDiagnostic: this.#lastDiagnostic,
      modelWired: this.#stage4.status().modelWired === true,
      visionWired: this.#guiEngine.hasVisionProvider === true,
      acpWired: Boolean(this.#acpReview),
      imWired: Boolean(this.#imTransport),
    };
  }

  // ---- unified approval (same primitive as stage 3) ----
  async #withApproval(opts, operation) {
    if (!this.#flag("unifiedApproval") || !this.#approvalService) {
      fail("STAGE5_APPROVAL_REQUIRED", "unifiedApproval 未开启或审批服务不可用，未执行");
    }
    const intent = {
      toolName: opts.toolName,
      source: "service",
      riskLevel: opts.riskLevel ?? "external_side_effect",
      approvalPolicy: "always_confirm",
      actionType: opts.actionType ?? "service.execute",
      insideWorkspace: Boolean(opts.insideWorkspace),
      params: opts.params ?? null,
      bindings: opts.bindings ?? {},
    };
    const runId = opts.runId ?? `svc-${node_crypto.randomUUID().slice(0, 8)}`;
    let outcome = null;
    const engine = new approvalEngine.DeterministicApprovalEngine({
      askUser: async (prompt) => {
        outcome = await this.#approvalService.requestToolApproval({
          runId,
          stepId: opts.stepId ?? null,
          conversationId: opts.conversationId ?? "stage5-service",
          workspaceId: opts.workspaceId ?? "",
          intent: prompt.request.intent,
          evaluation: prompt.evaluation,
          display: opts.display,
          signal: opts.signal,
        });
        return outcome.approved === true;
      },
    });
    const decision = await engine.evaluate({
      conversationId: opts.conversationId ?? "stage5-service",
      runId,
      stepId: opts.stepId,
      requestId: node_crypto.randomUUID(),
      intent,
    });
    if (!decision.approved) {
      fail("APPROVAL_DENIED", `${opts.toolName} 未获批准（${decision.evaluation.reason}），未执行`);
    }
    return this.#approvalService.runApprovedOperation(
      { outcome, evaluation: decision.evaluation, intent, runId, signal: opts.signal },
      operation
    );
  }

  // Scheduler ApprovalPort adapter over the same pipeline. The
  // scheduler's payload hash is bound into the intent; the single
  // execution right is claimed by runApprovedOperation.
  #approvalPort() {
    return {
      requestApproval: async (request, signal) => {
        const payload = request.payload ?? {};
        const runId = boundedString(payload.runId, 128) || `svc-${node_crypto.randomUUID().slice(0, 8)}`;
        const intent = {
          toolName: request.intent,
          source: "service",
          riskLevel: "external_side_effect",
          approvalPolicy: "always_confirm",
          actionType: request.intent,
          insideWorkspace: true,
          params: payload,
          bindings: { payloadHash: request.payloadHash },
        };
        if (!this.#flag("unifiedApproval") || !this.#approvalService) {
          return { approvalId: "", decision: "cancelled" };
        }
        let outcome = null;
        const engine = new approvalEngine.DeterministicApprovalEngine({
          askUser: async (prompt) => {
            outcome = await this.#approvalService.requestToolApproval({
              runId,
              stepId: boundedString(payload.nodeId, 128) || null,
              conversationId: `workflow:${runId}`,
              workspaceId: boundedString(payload.workspaceRoot, 1024),
              intent: prompt.request.intent,
              evaluation: prompt.evaluation,
              display: {
                requesterLabel: `工作流审批门 · ${boundedString(payload.workflowName, 120)}`,
                riskNotice: "批准后工作流将继续执行后续节点；脚本/GUI 节点仍会逐次单独审批。",
                previewSnippet: boundedString(payload.message, 1400),
                targetDisplay: boundedString(payload.nodeTitle, 200) || request.intent,
                undoable: false,
              },
              signal,
            });
            return outcome.approved === true;
          },
        });
        const decision = await engine.evaluate({
          conversationId: `workflow:${runId}`,
          runId,
          stepId: boundedString(payload.nodeId, 128) || undefined,
          requestId: node_crypto.randomUUID(),
          intent,
        });
        if (!decision.approved || !outcome?.approvalId) {
          return {
            approvalId: outcome?.approvalId ?? "",
            decision: outcome?.via === "cancelled" || outcome?.via === "timeout" ? "cancelled" : "rejected",
          };
        }
        this.#pendingApprovals.set(outcome.approvalId, {
          outcome,
          evaluation: decision.evaluation,
          intent,
          runId,
          payloadHash: request.payloadHash,
        });
        return { approvalId: outcome.approvalId, decision: "approved" };
      },
      runApprovedOperation: async (request, operation) => {
        const pending = this.#pendingApprovals.get(request.approvalId);
        if (!pending || pending.payloadHash !== request.payloadHash) {
          fail("APPROVAL_PROTOCOL_ERROR", "审批凭证与获批载荷不匹配，未执行");
        }
        this.#pendingApprovals.delete(request.approvalId);
        return this.#approvalService.runApprovedOperation(
          {
            outcome: pending.outcome,
            evaluation: pending.evaluation,
            intent: pending.intent,
            runId: pending.runId,
            signal: request.signal,
          },
          operation
        );
      },
    };
  }

  // ---- scheduler adapters ----
  async #invokeTool(name, args, ctx) {
    if (!this.#toolRegistry) return { ok: false, code: "TOOL_UNAVAILABLE" };
    const { workspaceRoot: _ignored, ...toolArgs } = args ?? {};
    const result = await this.#toolRegistry.invoke(name, toolArgs, {
      conversationId: `workflow:${ctx.runId}`,
      runId: ctx.runId,
      stepId: ctx.nodeId,
      workspacePath: ctx.workspaceRoot,
      signal: ctx.signal,
    });
    const artifacts = Array.isArray(result?.data?.artifacts)
      ? result.data.artifacts
          .map((a) => ({ path: a?.absolutePath ?? a?.path }))
          .filter((a) => typeof a.path === "string" && a.path)
      : undefined;
    return {
      ok: result?.ok === true,
      code: typeof result?.errorCode === "string" ? result.errorCode : undefined,
      summary: boundedString(result?.summary, 500),
      artifacts,
    };
  }

  async #runGoal(options, signal) {
    const snapshot = await this.#stage4.runGoalWithSignal(
      {
        runId: options.runId,
        goal: options.goal,
        workspaceRoot: options.workspaceRoot,
        skillInstructions: options.skillInstructions,
        preferredTier: options.preferredTier,
        conversationId: `workflow:${options.runId}`,
      },
      signal
    );
    return {
      state: snapshot?.state === "DELIVERED" ? "COMPLETED" : snapshot?.state,
      code: snapshot?.error ? boundedString(snapshot.error, 200).split(":")[0] : undefined,
      summary: boundedString(snapshot?.finalText, 500),
      artifacts: Array.isArray(snapshot?.artifacts)
        ? snapshot.artifacts.map((a) => ({ path: a.absolutePath })).filter((a) => a.path)
        : undefined,
    };
  }

  #persistenceAdapter() {
    const stage4 = this.#stage4;
    return {
      listEnabledWorkflows: () => stage4.listEnabledWorkflows(),
      getWorkflowById: (id) => stage4.getWorkflow(id),
      createWorkflowRun: ({ runId, workflowId, triggerSource }) => {
        const record = stage4.createWorkflowRun({ runId, workflowId, triggerSource });
        this.#runIdentity.set(runId, {
          workflowId,
          startedAt: record.startedAt,
          triggerSource: record.triggerSource,
        });
        return record;
      },
      claimWorkflowRun: (input) => {
        const record = stage4.claimWorkflowRun(input);
        return { claimed: true, record };
      },
      closeQueuedWorkflowRun: (runId, reason) => {
        const identity = this.#runIdentity.get(runId);
        if (!identity) fail("RUN_IDENTITY_UNKNOWN", `run ${runId} was not created by this facade`);
        return stage4.cancelQueuedWorkflowRun(runId, identity.workflowId, reason);
      },
      saveRun: (run) => {
        const identity = this.#runIdentity.get(run.runId);
        const workflow = stage4.getWorkflow(run.workflowId);
        const root = workflow?.workspaceRoot ?? "";
        const artifacts = (run.artifacts ?? []).map((artifact) => {
          const relativePath = root
            ? node_path.relative(root, artifact.path).split(node_path.sep).join("/")
            : artifact.name;
          if (!relativePath || relativePath.startsWith("../") || node_path.isAbsolute(relativePath)) {
            fail("INVALID_ARTIFACT", `artifact escapes workspace: ${artifact.name}`);
          }
          return {
            id: `art_${node_crypto.createHash("sha256").update(`${artifact.path}:${artifact.sizeBytes}`).digest("hex").slice(0, 32)}`,
            name: artifact.name,
            relativePath,
            absolutePath: artifact.path,
            mimeType: "application/octet-stream",
            sizeBytes: artifact.sizeBytes,
            createdAt: run.finishedAt ?? run.startedAt,
          };
        });
        return stage4.saveWorkflowRun({
          runId: run.runId,
          workflowId: run.workflowId,
          triggerSource: identity?.triggerSource ?? run.triggerSource,
          status: run.status,
          startedAt: identity?.startedAt ?? run.startedAt,
          finishedAt: run.finishedAt,
          summary: run.summary,
          error: run.error,
          artifacts,
        });
      },
      appendStepLog: (entry) => stage4.appendStepLog(entry),
      reserveCronMinute: (workflowId, utcMinute) => {
        const key = `stage5.cron.${workflowId}`;
        const previous = Number(this.#getSetting(key, ""));
        if (Number.isSafeInteger(previous) && previous >= utcMinute) return false;
        this.#setSetting(key, String(utcMinute));
        return true;
      },
    };
  }

  // ---- HUD ----
  #applyHudState(state) {
    if (state?.targetApp) this.#hudTargetApp = boundedString(state.targetApp, 120);
    if (!this.#hud || !this.#flag("workstationHud")) return;
    const statusMap = {
      waiting_approval: "awaiting_approval",
      cancelled: "aborted",
      queued: "running",
    };
    const modeMap = { uia: "gui", vision: "gui", safety_guard: "gui" };
    try {
      this.#hud.updateState({
        visible: state.visible === true,
        runId: state.runId ?? null,
        status: statusMap[state.status] ?? state.status ?? "idle",
        mode: modeMap[state.mode] ?? state.mode ?? "workflow",
        stepLabel: boundedString(state.stepLabel, 200),
        stepIndex: state.stepIndex ?? 0,
        totalSteps: state.totalSteps ?? 0,
        message: boundedString(state.message, 300),
      });
    } catch {
      this.#lastDiagnostic = "HUD_UPDATE_FAILED";
    }
  }

  hudState() {
    const state = this.#hud?.getState() ?? {
      visible: false, runId: null, status: "idle", mode: "workflow",
      stepLabel: "", stepIndex: 0, totalSteps: 0, message: "",
    };
    return { ...state, targetApp: this.#hudTargetApp };
  }

  isHudSender(webContents) {
    const win = this.#hud?.getWindow?.();
    return Boolean(win && webContents && win.webContents === webContents);
  }

  toggleHudPause() {
    const next = !this.#guiEngine.isPaused;
    this.#guiEngine.setPaused(next);
    this.#applyHudState({
      visible: true,
      runId: this.#guiEngine.activeRunId,
      status: next ? "paused" : "running",
      mode: "gui",
      stepLabel: next ? "桌面操控已暂停" : "桌面操控已继续",
      stepIndex: 0,
      totalSteps: 0,
      message: "",
    });
    this.#emitState();
    return this.hudState();
  }

  // ---- emergency stop (never approval-gated) ----
  emergencyStop(source = "studio") {
    this.#guiEngine.triggerEmergencyStop(`已触发全局急停（${boundedString(source, 32)}）`);
    for (const runId of this.#scheduler.activeRunIds()) {
      try { this.#scheduler.abortWorkflowRun(runId); } catch { /* latch already set */ }
    }
    this.#toolRegistry?.refreshStage5Tools?.();
    this.#emitState();
    return { emergencyStopped: true, accelerator: this.status().accelerator };
  }

  async resetEmergencyStop() {
    await this.#withApproval(
      {
        toolName: "gui.emergencyStop.reset",
        params: { accelerator: this.#accelerator },
        bindings: { accelerator: this.#accelerator },
        display: {
          requesterLabel: "解除 GUI 急停锁存",
          riskNotice: "解除后 GUI 操控工具可再次被申请（仍逐次审批、白名单与逐动作复检不变）。",
          previewSnippet: `急停组合：${this.#accelerator}`,
          targetDisplay: "Windows GUI 急停",
          undoable: false,
        },
      },
      () => this.#guiEngine.resetEmergencyStop()
    );
    this.#toolRegistry?.refreshStage5Tools?.();
    this.#applyHudState({
      visible: false, runId: null, status: "idle", mode: "gui",
      stepLabel: "", stepIndex: 0, totalSteps: 0, message: "",
    });
    this.#emitState();
    return { emergencyStopped: this.#guiEngine.isEmergencyStopped };
  }

  // ---- Studio CRUD (IPC surface; studio flag required) ----
  #assertStudio() {
    if (!this.#flag("workstationStudio")) {
      fail("STAGE5_STUDIO_DISABLED", "workstationStudio 未开启");
    }
  }

  listWorkflows() {
    this.#assertStudio();
    return this.#stage4.listWorkflows().map((wf) => ({
      id: wf.id, name: wf.name, enabled: wf.enabled === true,
      workspaceRoot: wf.workspaceRoot, updatedAt: wf.updatedAt,
      nodeCount: Array.isArray(wf.nodes) ? wf.nodes.length : 0,
      triggers: wf.triggers ?? [],
    }));
  }

  upsertWorkflow(workflow) {
    this.#assertStudio();
    if (!workflow || typeof workflow !== "object" || Array.isArray(workflow)) {
      fail("STAGE5_INVALID_WORKFLOW", "workflow must be an object");
    }
    const existing = typeof workflow.id === "string" ? this.#stage4.getWorkflow(workflow.id) : null;
    if (existing?.enabled) {
      fail("STAGE5_WORKFLOW_ENABLED", "已启用的工作流须先停用再编辑");
    }
    const now = new Date().toISOString();
    // Saving always lands disabled; enabling is a separate approval.
    const saved = this.#stage4.upsertWorkflow(
      {
        ...workflow,
        enabled: false,
        createdAt: existing?.createdAt ?? workflow.createdAt ?? now,
        updatedAt: existing && workflow.updatedAt > existing.updatedAt ? workflow.updatedAt : now,
      },
      { expectedUpdatedAt: existing?.updatedAt ?? null }
    );
    this.#refreshScheduler();
    this.#emitState();
    return { id: saved.id, name: saved.name, enabled: saved.enabled, updatedAt: saved.updatedAt };
  }

  async setWorkflowEnabled(id, enabled) {
    this.#assertStudio();
    const workflow = this.#stage4.getWorkflow(String(id));
    if (!workflow) fail("WORKSTATION_NOT_FOUND", `workflow ${id} not found`);
    if (enabled === true && !workflow.enabled) {
      await this.#withApproval(
        {
          toolName: "workflow.enable",
          params: { workflowId: workflow.id, workflowUpdatedAt: workflow.updatedAt },
          bindings: { workflowId: workflow.id, workflowUpdatedAt: workflow.updatedAt },
          workspaceId: workflow.workspaceRoot,
          display: {
            requesterLabel: `启用工作流 · ${boundedString(workflow.name, 120)}`,
            riskNotice: "启用后 cron/文件监听触发器将按定义自动运行；脚本/GUI 节点仍逐次审批，审批门节点仍需人工确认。",
            previewSnippet: `${workflow.nodes?.length ?? 0} 个节点 · ${workflow.workspaceRoot}`,
            targetDisplay: boundedString(workflow.name, 200),
            undoable: false,
          },
        },
        () => {
          const current = this.#stage4.getWorkflow(workflow.id);
          if (!current || current.updatedAt !== workflow.updatedAt) {
            fail("WORKSTATION_CLAIM_STALE", "工作流在审批期间已变更，未启用");
          }
          return this.#stage4.setWorkflowEnabled(workflow.id, true, current.updatedAt);
        }
      );
    } else if (enabled !== true && workflow.enabled) {
      this.#stage4.setWorkflowEnabled(workflow.id, false, workflow.updatedAt);
    }
    this.#refreshScheduler();
    this.#emitState();
    const current = this.#stage4.getWorkflow(workflow.id);
    return { id: current.id, enabled: current.enabled === true, updatedAt: current.updatedAt };
  }

  async deleteWorkflow(id) {
    this.#assertStudio();
    const workflow = this.#stage4.getWorkflow(String(id));
    if (!workflow) fail("WORKSTATION_NOT_FOUND", `workflow ${id} not found`);
    await this.#withApproval(
      {
        toolName: "workflow.delete",
        params: { workflowId: workflow.id, workflowUpdatedAt: workflow.updatedAt },
        bindings: { workflowId: workflow.id, workflowUpdatedAt: workflow.updatedAt },
        workspaceId: workflow.workspaceRoot,
        display: {
          requesterLabel: `删除工作流 · ${boundedString(workflow.name, 120)}`,
          riskNotice: "删除工作流定义不可撤销；历史运行记录与产物文件不受影响。",
          previewSnippet: workflow.workspaceRoot,
          targetDisplay: boundedString(workflow.name, 200),
          undoable: false,
        },
      },
      () => this.#stage4.deleteWorkflow(workflow.id)
    );
    this.#refreshScheduler();
    this.#emitState();
    return { deleted: true, id: workflow.id };
  }

  triggerWorkflow(id, runtimeInput) {
    this.#assertStudio();
    const workflow = this.#stage4.getWorkflow(String(id));
    if (!workflow) fail("WORKSTATION_NOT_FOUND", `workflow ${id} not found`);
    if (!workflow.enabled) fail("WORKFLOW_DISABLED", "工作流未启用");
    if (!this.#scheduler.isAutomationReady) {
      fail("AUTOMATION_NOT_READY", `调度器未就绪：${this.status().capabilities.scheduler.reason}`);
    }
    const input = typeof runtimeInput === "string" ? runtimeInput.slice(0, 16384) : "";
    // Fire-and-forget: approval waits happen inside the run; progress
    // is pushed via onStateChanged and visible in listRuns.
    void this.#scheduler.triggerWorkflow(workflow.id, "manual", input)
      .catch((err) => {
        this.#lastDiagnostic = boundedString(err?.message, 200) || "TRIGGER_FAILED";
        this.#emitState();
      });
    return { accepted: true, workflowId: workflow.id };
  }

  async cancelRun(runId) {
    this.#assertStudio();
    const id = String(runId);
    let aborted = false;
    try { aborted = this.#scheduler.abortWorkflowRun(id); } catch { aborted = false; }
    try { this.#approvalService?.cancelToolApprovalsForRun?.(id); } catch { /* best effort */ }
    if (!aborted) {
      try {
        const result = await this.#stage4.cancelRun(id);
        aborted = result?.found === true;
      } catch { aborted = false; }
    }
    this.#emitState();
    return { runId: id, cancelRequested: aborted };
  }

  listRuns(limitOrWorkflowId) {
    this.#assertStudio();
    const mapRun = (run) => ({
      runId: run.runId,
      workflowId: run.workflowId,
      status: run.status,
      summary: boundedString(run.summary, 500),
      startedAt: run.startedAt,
      finishedAt: run.finishedAt ?? null,
      artifacts: (run.artifacts ?? []).map((a) => ({ name: a.name, sizeBytes: a.sizeBytes })),
    });
    if (typeof limitOrWorkflowId === "string" && limitOrWorkflowId) {
      return this.#stage4.listWorkflowRuns(limitOrWorkflowId, 100).map(mapRun);
    }
    const limit = Number.isInteger(limitOrWorkflowId)
      ? Math.max(1, Math.min(100, limitOrWorkflowId))
      : 20;
    const runs = [];
    for (const workflow of this.#stage4.listWorkflows()) {
      runs.push(...this.#stage4.listWorkflowRuns(workflow.id, limit));
    }
    runs.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return runs.slice(0, limit).map(mapRun);
  }

  listStepLogs(runId) {
    this.#assertStudio();
    return this.#stage4.listStepLogs(String(runId), 500).map((row) => ({
      nodeId: row.node_id ?? row.nodeId,
      nodeType: row.node_type ?? row.nodeType,
      status: row.status,
      output: boundedString(row.output, 2000),
      durationMs: row.duration_ms ?? row.durationMs ?? 0,
    }));
  }

  getGuiPolicy() {
    this.#assertStudio();
    return { allowedProcesses: [...this.#guiEngine.getPolicy().allowedProcesses] };
  }

  async updateGuiPolicy(policy) {
    this.#assertStudio();
    const names = Array.isArray(policy?.allowedProcesses)
      ? policy.allowedProcesses.filter((x) => typeof x === "string").slice(0, 64)
      : null;
    if (!names) fail("STAGE5_INVALID_POLICY", "allowedProcesses must be a string array");
    const current = this.#guiEngine.getPolicy().allowedProcesses;
    const expansion = names.filter(
      (name) => !current.some((c) => c.toLowerCase() === name.toLowerCase())
    );
    const apply = () => {
      this.#guiEngine.updatePolicy({ allowedProcesses: names });
      this.#setSetting("stage5.guiPolicy", JSON.stringify({
        allowedProcesses: this.#guiEngine.getPolicy().allowedProcesses,
      }));
    };
    if (expansion.length > 0) {
      // Widening the whitelist is safety-lowering: per-use approval.
      await this.#withApproval(
        {
          toolName: "gui.policy.expand",
          params: { expansion, allowedProcesses: names },
          bindings: { expansion },
          display: {
            requesterLabel: "扩增 GUI 进程白名单",
            riskNotice: "新增进程后，GUI 操控可申请操作这些进程的窗口（仍逐次审批、逐动作复检、急停有效）。敏感进程永不可加入。",
            previewSnippet: expansion.join(", "),
            targetDisplay: expansion.join(", "),
            undoable: false,
          },
        },
        apply
      );
    } else {
      apply();
    }
    this.#toolRegistry?.refreshStage5Tools?.();
    this.#emitState();
    return this.getGuiPolicy();
  }

  #refreshScheduler() {
    if (this.#scheduler.isAutomationReady) {
      this.#scheduler.refreshRegistrations();
    } else if (this.#flag("workflowScheduler") && !this.#maintenance && !this.#disposed) {
      this.#scheduler.hydrateAndStart(this.startupGate());
    }
  }

  // IM bridge entry: fails closed unless imRemoteBridge flag + wired & configured transport.
  async handleImIncoming(message, rawPayload, meta) {
    if (!this.#flag("imRemoteBridge") && this.#imTransport) {
      return { accepted: false, reason: "IM_DISABLED" };
    }
    return this.#im.handleIncoming(message, rawPayload, meta);
  }

  async handleImWebhook(reqInfo) {
    if (!this.#flag("imRemoteBridge")) {
      return { status: 503, body: { ok: false, reason: "IM_DISABLED" } };
    }
    if (!this.#imTransport || typeof this.#imTransport.handleHttpWebhook !== "function") {
      return { status: 503, body: { ok: false, reason: "IM_CHANNEL_NOT_WIRED" } };
    }
    return this.#imTransport.handleHttpWebhook(reqInfo);
  }

  async enqueueWorkflowFromIm({ workflowId, argsText }) {
    if (!this.#flag("imRemoteBridge") || !this.#scheduler.isAutomationReady) {
      fail("IM_SCHEDULER_DISABLED", "调度器未就绪或 IM 桥未开启");
    }
    const workflow = this.#stage4.getWorkflow(String(workflowId));
    if (!workflow || !workflow.enabled) {
      fail("IM_WORKFLOW_NOT_FOUND", "工作流不存在或未启用");
    }
    const input = typeof argsText === "string" ? argsText.slice(0, 4096) : "";
    void this.#scheduler.triggerWorkflow(workflow.id, "im", input).catch((err) => {
      this.#lastDiagnostic = boundedString(err?.message, 200) || "IM_TRIGGER_FAILED";
      this.#emitState();
    });
    return { workflowId: workflow.id, status: "queued" };
  }
}

module.exports = { Stage5Services };
