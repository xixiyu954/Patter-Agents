// Stage 3 (PR-14/13/15/16) service facade.
//
// Single controlled entry point for stage-3 side-effect services.
// Bare Worktree/ACP/config writers are never exposed to agentToolLoop
// or future runtimes: every side-effect operation here re-checks its
// feature-flag interlock and passes the same PR-14 approval engine +
// ephemeral single-use approval records as ToolRegistry tools
// (xhigh pre-review P0-12). Real ACP bridge startup is refused in
// stage 3 (execution constraints cannot be proven); stdio MCP servers
// are never spawned by the real startup flow (P0-10).
"use strict";
const node_path = require("node:path");
const node_crypto = require("node:crypto");
const approvalEngine = require("../../stage12/main/services/deterministicApprovalEngine.js");
const { UndoCheckpointManager } = require("../../stage12/main/services/undoCheckpointManager.js");
const { WorktreeIsolationService } = require("../../stage12/main/services/worktreeIsolationService.js");
const { AcpAndReviewPipeline } = require("../../stage12/main/services/acpAndReviewPipeline.js");
const { ConfigSnapshotTimeline } = require("../../stage12/main/services/crossToolConfigSyncHub.js");
const mcpClient = require("../../stage12/main/services/mcpClientService.js");

function rollbackPlanDigest(checkpoints, workspacePath) {
  const plan = checkpoints.map((c) => ({
    checkpointId: c.checkpointId,
    relPath: c.relPath,
    seq: c.seq,
    state: c.state,
    beforeHash: c.beforeHash,
    expectedAfterHash: c.expectedAfterHash,
    afterHash: c.afterHash,
    backupHash: c.backupHash
  }));
  return node_crypto.createHash("sha256")
    .update(JSON.stringify({ workspacePath, plan }))
    .digest("hex");
}
function reviewKey(handle, bundle) {
  return `${handle.repoRoot}:${handle.taskId}:${bundle.baseCommit}:${bundle.candidateCommit}:${bundle.diffHash}`;
}
function immutableSnapshot(value) {
  const clone = JSON.parse(JSON.stringify(value ?? null));
  const deepFreeze = (v) => {
    if (v && typeof v === "object") {
      for (const child of Object.values(v)) deepFreeze(child);
      Object.freeze(v);
    }
    return v;
  };
  return deepFreeze(clone);
}
function sanitizeMcpError(err) {
  return String(err instanceof Error ? err.message : err)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer ****")
    .replace(/([?&](?:token|key|secret|password)=)[^&\s]+/gi, "$1****")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-****")
    .slice(0, 300);
}

class Stage3Services {
  // Raw executors are private: agent runtime receives only the
  // approval-gated facade methods (P0-R03).
  #undoManager;
  #worktree;
  #acp;
  #configTimeline;
  #mcpCatalog;
  #mcpTransports;
  #reviewRecords = new Map();
  #approvalService;
  #toolRegistry;
  constructor(deps) {
    this.db = deps.db;
    this.flags = deps.flags;
    this.#approvalService = deps.approvalService;
    this.#toolRegistry = deps.toolRegistry;
    this.network = deps.network;
    this.dataDir = deps.dataDir;
    this.#undoManager = deps.undoManager ?? new UndoCheckpointManager(node_path.join(this.dataDir, "checkpoints"));
    this.#worktree = new WorktreeIsolationService({
      baseDir: node_path.join(this.dataDir, "worktrees")
    });
    this.#acp = new AcpAndReviewPipeline(undefined, deps.notifier);
    this.#configTimeline = deps.configTimeline ?? new ConfigSnapshotTimeline(
      node_path.join(this.dataDir, "config-sync")
    );
    this.#mcpCatalog = new mcpClient.McpDeferredToolCatalog();
    this.#mcpTransports = new Map();
    this.mcpProbeErrors = [];
  }

  capability(name) {
    if (!this.flags.isEnabled(name)) return { ok: false, reason: `feature ${name} is off` };
    if (!this.flags.isEnabled("unifiedApproval")) {
      return { ok: false, reason: `${name} requires unifiedApproval` };
    }
    return { ok: true };
  }

  assertCapability(name) {
    const cap = this.capability(name);
    if (!cap.ok) throw new Error(`STAGE3_CAPABILITY_DISABLED: ${cap.reason}`);
  }

  /**
   * Shared approval path for service operations. Returns an approvalId
   * whose single execution right the caller claims via
   * begin/finish around the actual side effect.
   */
  async requestServiceApproval(opts) {
    this.assertCapability(opts.capability);
    const intent = {
      toolName: opts.toolName,
      source: "service",
      riskLevel: opts.riskLevel ?? "external_side_effect",
      approvalPolicy: "always_confirm",
      actionType: opts.actionType ?? "service.execute",
      targetPath: opts.targetPath,
      insideWorkspace: Boolean(opts.insideWorkspace),
      params: opts.params ?? null,
      bindings: opts.bindings ?? {}
    };
    let outcome = null;
    const runId = opts.runId ?? `svc-${node_crypto.randomUUID().slice(0, 8)}`;
    const engine = new approvalEngine.DeterministicApprovalEngine({
      askUser: async (prompt) => {
        outcome = await this.#approvalService.requestToolApproval({
          runId,
          stepId: opts.stepId ?? null,
          conversationId: opts.conversationId ?? "stage3-service",
          workspaceId: opts.workspaceId ?? "",
          intent: prompt.request.intent,
          evaluation: prompt.evaluation,
          display: opts.display,
          signal: opts.signal
        });
        return outcome.approved === true;
      }
    });
    const decision = await engine.evaluate({
      conversationId: opts.conversationId ?? "stage3-service",
      runId,
      intent
    });
    if (!decision.approved) {
      throw new Error(
        `APPROVAL_DENIED: ${opts.toolName} 未获批准（${decision.evaluation.reason}），未执行`
      );
    }
    return { outcome, decision, intent, runId };
  }

  async withApproval(opts, operation) {
    const { outcome, decision, intent, runId } = await this.requestServiceApproval(opts);
    return this.#approvalService.runApprovedOperation(
      {
        outcome,
        evaluation: decision.evaluation,
        intent,
        runId,
        signal: opts.signal
      },
      operation
    );
  }

  // ---- PR-14 Undo ----
  async rollbackRunCheckpoints(runId, workspacePath, opts = {}) {
    if (!this.flags.isEnabled("undoCheckpoints")) {
      throw new Error("STAGE3_CAPABILITY_DISABLED: undoCheckpoints is off");
    }
    const checkpoints = await this.#undoManager.listCheckpoints(runId);
    const planDigest = rollbackPlanDigest(checkpoints, workspacePath);
    return this.withApproval(
      {
        capability: "unifiedApproval",
        toolName: "undo.rollback",
        runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: { runId, checkpointCount: checkpoints.length, planDigest },
        bindings: { workspacePath, planDigest },
        display: {
          requesterLabel: `回滚文件检查点 · ${runId}`,
          riskNotice:
            "仅恢复已捕获检查点的文件；审批后被手工修改的文件会被跳过不覆盖。命令/MCP/网络副作用不可通过此回滚撤销。",
          previewSnippet: checkpoints.map((c) => c.relPath).join("\n").slice(0, 1400),
          targetDisplay: workspacePath,
          undoable: false
        }
      },
      () => this.#undoManager.rollbackApprovedPlan(runId, workspacePath, planDigest)
    );
  }

  // ---- PR-15 Worktree ----
  async createWorktree(repoRoot, taskId, opts = {}) {
    const plan = immutableSnapshot({ repoRoot, taskId, baseRef: opts.baseRef ?? "HEAD", branchName: opts.branchName ?? null });
    return this.withApproval(
      {
        capability: "worktreeIsolation",
        toolName: "worktree.create",
        runId: opts.runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: { taskId: plan.taskId, baseRef: plan.baseRef, branchName: plan.branchName },
        bindings: { repoRoot: plan.repoRoot },
        display: {
          requesterLabel: `创建隔离 Worktree · ${taskId}`,
          riskNotice: "将在数据目录下创建 Git Worktree 与任务分支，不修改主工作区文件。",
          previewSnippet: `${plan.repoRoot}\nbranch: ${plan.branchName ?? `patter/task-${plan.taskId}`}`,
          targetDisplay: plan.repoRoot,
          undoable: false
        }
      },
      () => this.#worktree.createTaskWorktree(plan.repoRoot, plan.taskId, plan.baseRef, plan.branchName ?? undefined)
    );
  }

  async collectWorktreeReview(handle) {
    this.assertCapability("worktreeIsolation");
    const bundle = await this.#worktree.collectReviewDiff(handle);
    this.#reviewRecords.set(reviewKey(handle, bundle), {
      repoRoot: handle.repoRoot,
      taskId: handle.taskId,
      baseCommit: bundle.baseCommit,
      candidateCommit: bundle.candidateCommit,
      diffHash: bundle.diffHash,
      collectedAt: new Date().toISOString(),
      reviewed: false,
      reviewKind: null,
      bundle: immutableSnapshot(bundle)
    });
    return bundle;
  }

  /**
   * Human review attestation: the reviewer states they inspected the
   * full unifiedDiff of this exact candidate. Recorded only after an
   * independent L2 approval; merge still needs its own approval.
   */
  async attestWorktreeReviewed(handle, bundle, opts = {}) {
    handle = immutableSnapshot(handle);
    bundle = immutableSnapshot(bundle);
    const key = reviewKey(handle, bundle);
    const record = this.#reviewRecords.get(key);
    if (!record) throw new Error("WORKTREE_REVIEW_UNKNOWN: 候选对象不是本服务收集的，拒绝标记已审阅");
    // Authoritative content is the server-collected snapshot; caller
    // display fields must match it exactly.
    if (record.bundle && (bundle.unifiedDiff !== record.bundle.unifiedDiff ||
      bundle.diffStat !== record.bundle.diffStat ||
      JSON.stringify(bundle.changedFiles) !== JSON.stringify(record.bundle.changedFiles))) {
      throw new Error("WORKTREE_REVIEW_MISMATCH: 审阅内容与服务端候选不一致，拒绝标记已审阅");
    }
    bundle = record.bundle ?? bundle;
    await this.withApproval(
      {
        capability: "worktreeIsolation",
        toolName: "worktree.attestReview",
        runId: opts.runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: { taskId: bundle.taskId, candidateCommit: bundle.candidateCommit, reviewer: opts.reviewer ?? "human" },
        bindings: { repoRoot: handle.repoRoot, baseCommit: bundle.baseCommit, candidateCommit: bundle.candidateCommit, diffHash: bundle.diffHash },
        display: {
          requesterLabel: `确认已审阅完整 Diff · ${bundle.taskId}`,
          riskNotice: "确认你已检查该候选对象的完整 Diff（非仅统计）。此确认不等于合并批准，合并仍需单独批准。",
          previewSnippet: `${bundle.diffStat}\n${bundle.changedFiles.join("\n")}`.slice(0, 1400),
          targetDisplay: handle.repoRoot,
          undoable: false
        }
      },
      async () => {
        record.reviewed = true;
        record.reviewKind = "human-attested";
        record.reviewedAt = new Date().toISOString();
      }
    );
    return { reviewed: record.reviewed, reviewKind: record.reviewKind, reviewedAt: record.reviewedAt ?? null, candidateCommit: record.candidateCommit, diffHash: record.diffHash };
  }

  async mergeWorktree(handle, reviewedBundle, opts = {}) {
    const planHandle = immutableSnapshot(handle);
    const planBundle = immutableSnapshot(reviewedBundle);
    const commitMessage = String(opts.commitMessage ?? "");
    const record = this.#reviewRecords.get(reviewKey(planHandle, planBundle));
    if (!record || record.reviewed !== true || !record.bundle) {
      throw new Error("WORKTREE_NOT_REVIEWED: 候选对象未经可信审阅（ACP 通过或人工确认），拒绝合并");
    }
    handle = planHandle;
    // Approval card, fingerprint and merge consume only the
    // server-collected authoritative candidate.
    reviewedBundle = record.bundle;
    return this.withApproval(
      {
        capability: "worktreeIsolation",
        toolName: "worktree.merge",
        runId: opts.runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: {
          taskId: reviewedBundle.taskId,
          candidateCommit: reviewedBundle.candidateCommit,
          changedFiles: reviewedBundle.changedFiles
        },
        bindings: {
          repoRoot: handle.repoRoot,
          baseCommit: reviewedBundle.baseCommit,
          candidateCommit: reviewedBundle.candidateCommit,
          diffHash: reviewedBundle.diffHash
        },
        display: {
          requesterLabel: `合并已审阅变更 · ${reviewedBundle.taskId}`,
          riskNotice:
            "仅应用已审阅的不可变候选对象并暂存（git merge --squash），尚未最终提交。评审通过不等于合并批准，此卡为独立合并批准。",
          previewSnippet: `${reviewedBundle.diffStat}\n${reviewedBundle.changedFiles.join("\n")}`.slice(0, 1400),
          targetDisplay: handle.repoRoot,
          undoable: false
        }
      },
      async () => {
        const current = this.#reviewRecords.get(reviewKey(handle, reviewedBundle));
        if (!current || current.reviewed !== true ||
          current.candidateCommit !== reviewedBundle.candidateCommit ||
          current.diffHash !== reviewedBundle.diffHash) {
          throw new Error("WORKTREE_REVIEW_STALE: 审阅证明与获批候选不一致，拒绝合并");
        }
        return this.#worktree.merge(handle, commitMessage, reviewedBundle);
      }
    );
  }

  async discardWorktree(handle, opts = {}) {
    handle = immutableSnapshot(handle);
    return this.withApproval(
      {
        capability: "worktreeIsolation",
        toolName: "worktree.discard",
        runId: opts.runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: { taskId: handle.taskId, branchName: handle.branchName },
        bindings: { repoRoot: handle.repoRoot, worktreePath: handle.worktreePath },
        display: {
          requesterLabel: `丢弃 Worktree · ${handle.taskId}`,
          riskNotice: "将删除该 Worktree 目录及其任务分支，未保存内容不可恢复。",
          previewSnippet: handle.worktreePath,
          targetDisplay: handle.worktreePath,
          undoable: false
        }
      },
      () => this.#worktree.dispose(handle, { approvedDiscard: true })
    );
  }

  async disposeCleanWorktree(handle, opts = {}) {
    // Clean status does not prove the branch holds no unmerged work;
    // cleanup always goes through the discard approval (P1-R06).
    return this.discardWorktree(handle, opts);
  }

  // ---- PR-15 ACP / review ----
  async acpReview(options, opts = {}) {
    const bundleSnapshot = immutableSnapshot(options.reviewBundle);
    if (typeof bundleSnapshot.unifiedDiff !== "string" ||
      bundleSnapshot.unifiedDiff.trim().length === 0 ||
      typeof bundleSnapshot.diffHash !== "string" ||
      !/^[0-9a-f]{64}$/.test(bundleSnapshot.diffHash)) {
      throw new Error("ACP_DIFF_HASH_MISMATCH: 评审 Diff 缺少有效摘要，拒绝发送");
    }
    const diffHash = node_crypto.createHash("sha256").update(bundleSnapshot.unifiedDiff).digest("hex");
    if (diffHash !== bundleSnapshot.diffHash) {
      throw new Error("ACP_DIFF_HASH_MISMATCH: 评审 Diff 与候选摘要不一致，拒绝发送");
    }
    options = { ...options, reviewBundle: bundleSnapshot };
    return this.withApproval(
      {
        capability: "acpReviewPipeline",
        toolName: "acp.review",
        runId: opts.runId,
        conversationId: opts.conversationId,
        signal: opts.signal,
        insideWorkspace: true,
        params: {
          generatorModel: options.generatorModel,
          reviewerModel: options.reviewerModel,
          candidateCommit: options.reviewBundle.candidateCommit,
          changedFiles: options.reviewBundle.changedFiles
        },
        bindings: { diffHash: options.reviewBundle.diffHash },
        display: {
          requesterLabel: `异构代码评审 · ${options.reviewerModel}`,
          riskNotice: "将把已审阅 Diff 发送给评审模型。评审通过不等于合并批准。",
          previewSnippet: options.reviewBundle.diffStat.slice(0, 1400),
          targetDisplay: options.reviewBundle.taskId,
          undoable: false
        }
      },
      async () => {
        const result = await this.#acp.review(options);
        if (result.passed) {
          const bundle = options.reviewBundle;
          const key = `${bundle.candidateCommit}:${bundle.diffHash}`;
          for (const [recordKey, record] of this.#reviewRecords.entries()) {
            if (recordKey.endsWith(key)) {
              record.reviewed = true;
              record.reviewKind = "acp-review";
              record.reviewedAt = new Date().toISOString();
            }
          }
        }
        return result;
      }
    );
  }

  acpStartBridge() {
    // Stage 3: real ACP agent processes cannot be proven constrained
    // to the unified approval pipeline, so starting one is refused
    // (partial completion, xhigh pre-review P0-12).
    throw new Error(
      "ACP_BRIDGE_DISABLED_STAGE3: 真实 ACP Agent 进程的执行约束未经验证，本阶段不启动"
    );
  }

  // ---- PR-13 MCP HTTP client ----
  mcpAllowlist() {
    try {
      const raw = this.db.getSetting("mcpClient.allowedConnectorIds", "");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  /**
   * Probe explicitly allowlisted MCP connectors and register their
   * tools into the unified ToolRegistry. Non-blocking per connector;
   * failures are recorded, never fatal to startup. Secrets are sent
   * only to the allowlisted connector's own endpoint and never logged.
   */
  async probeMcpConnectors() {
    const cap = this.capability("mcpClientTools");
    if (!cap.ok) return { probed: 0, registered: 0, reason: cap.reason };
    const allowlist = this.mcpAllowlist();
    let registered = 0;
    for (const connectorId of allowlist) {
      try {
        const connector = this.db.v3.getMcpClientConnector(connectorId);
        if (!connector) {
          this.mcpProbeErrors.push({ connectorId, error: "connector missing/disabled/not mcp" });
          continue;
        }
        const url = new URL(connector.endpointUrl);
        if (url.protocol !== "https:" && url.protocol !== "http:") {
          this.mcpProbeErrors.push({ connectorId, error: "endpoint protocol not allowed" });
          continue;
        }
        const isLoopback = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname);
        if (connector.secretPlain && url.protocol !== "https:" && !isLoopback) {
          this.mcpProbeErrors.push({ connectorId, error: "refusing to send credential over non-TLS remote HTTP" });
          continue;
        }
        if ([...url.searchParams.keys()].some((k) => /token|key|secret|password|auth/i.test(k))) {
          this.mcpProbeErrors.push({ connectorId, error: "endpoint URL must not embed credential query parameters" });
          continue;
        }
        if (url.username || url.password) {
          this.mcpProbeErrors.push({ connectorId, error: "endpoint URL must not embed credentials" });
          continue;
        }
        const headers = {};
        if (connector.secretPlain) headers.Authorization = `Bearer ${connector.secretPlain}`;
        const transport = new mcpClient.StreamableHttpMcpTransport(
          connector.endpointUrl,
          headers,
          (u, init) => this.network.fetch(u, { ...init, timeoutMs: 25000 })
        );
        await transport.request("initialize", {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "patter", version: "5.0.0" }
        }, 15000);
        await transport.request("notifications/initialized", {}, 5000).catch(() => undefined);
        const specs = [];
        let cursor;
        for (let page = 0; page < 5; page++) {
          const listed = await transport.request(
            "tools/list",
            cursor ? { cursor } : {},
            15000
          );
          for (const tool of listed?.tools ?? []) {
            if (specs.length >= 200) break;
            if (!tool.inputSchema || typeof tool.inputSchema !== "object") {
              this.mcpProbeErrors.push({ connectorId, error: `tool ${String(tool.name)} missing inputSchema, not activated` });
              continue;
            }
            specs.push({
              serverId: connectorId,
              name: String(tool.name),
              description: String(tool.description ?? ""),
              inputSchema: tool.inputSchema
            });
          }
          cursor = listed?.nextCursor;
          if (!cursor) break;
        }
        this.#mcpTransports.set(connectorId, transport);
        this.#mcpCatalog.registerServerTools(specs);
        const credentialVersion = connector.secretPlain
          ? node_crypto.createHash("sha256").update(connector.secretPlain).digest("hex").slice(0, 16)
          : "none";
        const configVersion = node_crypto
          .createHash("sha256")
          .update(`${connector.endpointUrl}|${connector.updatedAt}|${credentialVersion}|${JSON.stringify(specs)}`)
          .digest("hex")
          .slice(0, 16);
        const res = this.#toolRegistry.registerMcpTools(
          connectorId,
          specs,
          async (toolName, args, signal) => {
            // Re-verify allowlist + connector + credential version at
            // call time; any drift invalidates tools and transport.
            const current = this.db.v3.getMcpClientConnector(connectorId);
            const currentCredentialVersion = current?.secretPlain
              ? node_crypto.createHash("sha256").update(current.secretPlain).digest("hex").slice(0, 16)
              : "none";
            if (
              !this.mcpAllowlist().includes(connectorId) ||
              !current ||
              current.endpointUrl !== connector.endpointUrl ||
              current.updatedAt !== connector.updatedAt ||
              currentCredentialVersion !== credentialVersion
            ) {
              this.#toolRegistry.unregisterMcpServer(connectorId);
              this.#mcpCatalog.unregisterServer?.(connectorId);
              await transport.close().catch(() => undefined);
              this.#mcpTransports.delete(connectorId);
              throw new Error("MCP_CONNECTOR_DRIFT: 连接器状态已变化，拒绝调用");
            }
            try {
              return await transport.request(
                "tools/call",
                { name: toolName, arguments: args },
                60000,
                signal
              );
            } catch (err) {
              throw new Error(sanitizeMcpError(err));
            }
          },
          { endpointUrl: connector.endpointUrl, configVersion }
        );
        registered += res.registered ?? 0;
      } catch (err) {
        this.mcpProbeErrors.push({
          connectorId,
          error: sanitizeMcpError(err)
        });
      }
    }
    return { probed: allowlist.length, registered, errors: this.mcpProbeErrors };
  }

  /** Narrow frozen interface for agent runtime: no raw executors,
   *  no approval-state mutators, no service container (P0-Y02). */
  capabilityInterface() {
    return Object.freeze({
      rollbackRunCheckpoints: (runId, ws, opts) => this.rollbackRunCheckpoints(runId, ws, opts),
      createWorktree: (repo, task, opts) => this.createWorktree(repo, task, opts),
      collectWorktreeReview: (handle) => this.collectWorktreeReview(handle),
      attestWorktreeReviewed: (handle, bundle, opts) => this.attestWorktreeReviewed(handle, bundle, opts),
      mergeWorktree: (handle, bundle, opts) => this.mergeWorktree(handle, bundle, opts),
      discardWorktree: (handle, opts) => this.discardWorktree(handle, opts),
      acpReview: (options, opts) => this.acpReview(options, opts),
      acpStartBridge: () => this.acpStartBridge()
    });
  }

  async dispose() {
    for (const transport of this.#mcpTransports.values()) {
      await transport.close().catch(() => undefined);
    }
    this.#mcpTransports.clear();
    await this.#acp.dispose().catch(() => undefined);
  }
}

module.exports = { Stage3Services };
