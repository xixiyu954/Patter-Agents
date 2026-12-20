import { createHash } from "node:crypto";
import type {
  HarnessPhase,
  HarnessSessionState,
  HarnessWorktreeRef,
  VerificationEvidence,
} from "./types";

export interface HarnessStore {
  load(): HarnessSessionState | null;
  save(state: HarnessSessionState): void;
  clear(): void;
}

interface HarnessDecision {
  allowed: boolean;
  reason?: string;
}

interface HarnessTool {
  name: string;
  riskLevel?: string;
  source?: string;
}

interface InitSessionInput {
  sessionId: string;
  goal: string;
  workspaceRoot?: string;
  parentSessionId?: string;
}

const WRITE_TOOL_NAMES = new Set<string>([
  "write_file",
  "edit_file",
  "patch_file",
  "apply_diff",
  "delete_file",
  "create_file",
]);

const WRITE_RISK_LEVELS = new Set<string>([
  "workspace_write",
  "command_exec",
  "external_side_effect",
]);

const PHASES = new Set<HarnessPhase>([
  "BRAINSTORMING",
  "WRITING_PLANS",
  "WORKTREE_SETUP",
  "TDD_IMPLEMENTING",
  "CODE_REVIEW",
  "VERIFICATION_BEFORE_COMPLETION",
  "COMPLETED",
]);

const HISTORY_LIMIT = 100;

function now(): string {
  return new Date().toISOString();
}

function copy<T>(value: T): T {
  return structuredClone(value);
}

function requireText(
  value: unknown,
  field: string,
  limit = 8_000,
): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > limit ||
    value.includes("\0")
  ) {
    throw new Error(`${field} 必须为 1..${limit} 个字符的有效文本`);
  }
  return value.trim();
}

function digestOf(parts: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify(parts), "utf8")
    .digest("hex");
}

function deny(reason: string): HarnessDecision {
  return { allowed: false, reason };
}

function isWriteTool(tool: HarnessTool): boolean {
  const name = tool.name.trim().toLowerCase();
  const risk = tool.riskLevel?.trim().toLowerCase();
  const source = tool.source?.trim().toLowerCase();

  if (name === "artifact.create" && risk === "local_state") {
    return false;
  }

  return (
    WRITE_TOOL_NAMES.has(name) ||
    WRITE_RISK_LEVELS.has(risk ?? "") ||
    (source === "mcp" && risk !== "read_only")
  );
}

function validateEvidence(
  input: VerificationEvidence,
  state: HarnessSessionState,
): VerificationEvidence {
  if (!input || typeof input !== "object") {
    throw new Error("验证证据不能为空");
  }

  const command = requireText(input.command, "evidence.command", 8_000);
  const taskRef = requireText(input.taskRef, "evidence.taskRef", 512);

  if (!Number.isSafeInteger(input.exitCode)) {
    throw new Error("evidence.exitCode 必须为整数");
  }
  if (
    typeof input.passed !== "boolean" ||
    input.passed !== (input.exitCode === 0)
  ) {
    throw new Error("验证证据 passed 与 exitCode 不一致");
  }
  if (input.source !== "tool-run" && input.source !== "user-attested") {
    throw new Error("验证证据 source 无效");
  }
  if (
    typeof input.summary !== "string" ||
    input.summary.length > 32_000 ||
    input.summary.includes("\0")
  ) {
    throw new Error("验证证据 summary 无效或过长");
  }
  if (
    typeof input.capturedAt !== "string" ||
    input.capturedAt.length > 64 ||
    !Number.isFinite(Date.parse(input.capturedAt))
  ) {
    throw new Error("验证证据 capturedAt 无效");
  }

  if (input.sessionId !== undefined && input.sessionId !== state.sessionId) {
    throw new Error("验证证据不属于当前 Harness 会话");
  }
  if (
    input.designDigest !== undefined &&
    input.designDigest !== state.designDigest
  ) {
    throw new Error("验证证据绑定的设计已失效");
  }
  if (
    input.planDigest !== undefined &&
    input.planDigest !== state.planDigest
  ) {
    throw new Error("验证证据绑定的计划已失效");
  }

  if (!state.designDigest || !state.planDigest) {
    throw new Error("当前会话缺少有效的设计或计划摘要");
  }

  return {
    command,
    taskRef,
    source: input.source,
    passed: input.passed,
    exitCode: input.exitCode,
    summary: input.summary,
    capturedAt: input.capturedAt,
    sessionId: state.sessionId,
    designDigest: state.designDigest,
    planDigest: state.planDigest,
  };
}

/**
 * 单活跃会话。所有入口均从注入的同步 store 读取当前状态，
 * Worker 不创建绕开父会话的独立内存门禁。
 *
 * 本服务只实现工程纪律门禁，不签发 PR-14 能力或工具执行许可。
 * tool-run 的 taskRef 必须由 facade 从可信执行记录取得；
 * user-attested 必须来自独立的用户确认入口。
 */
export class EngineeringHarnessService {
  constructor(private readonly store: HarnessStore) {}

  getSession(): HarnessSessionState | null {
    const state = this.store.load();
    if (state === null) return null;

    if (
      !state ||
      typeof state.sessionId !== "string" ||
      !state.sessionId.trim() ||
      typeof state.enabled !== "boolean" ||
      !PHASES.has(state.phase) ||
      !Number.isSafeInteger(state.version) ||
      state.version < 1 ||
      !Array.isArray(state.history) ||
      !Array.isArray(state.evidence) ||
      typeof state.designApproved !== "boolean" ||
      typeof state.planApproved !== "boolean" ||
      typeof state.worktreeReady !== "boolean" ||
      typeof state.tddRedObserved !== "boolean" ||
      typeof state.reviewPassed !== "boolean"
    ) {
      throw new Error("Harness 持久化状态无效，拒绝绕过门禁");
    }

    return copy(state);
  }

  initSession(input: InitSessionInput): HarnessSessionState {
    const previous = this.getSession();

    if (previous?.enabled && previous.phase !== "COMPLETED") {
      throw new Error("存在未完成的 Harness 会话，请先 disable 或 complete");
    }

    const sessionId = requireText(input.sessionId, "sessionId", 256);
    const goal = requireText(input.goal, "goal", 32_000);

    if (previous?.sessionId === sessionId && previous.enabled) {
      throw new Error("已完成会话的 sessionId 不得复用，请创建新会话");
    }

    const at = now();
    const state: HarnessSessionState = {
      sessionId,
      goal,
      enabled: true,
      phase: "BRAINSTORMING",
      designApproved: false,
      planApproved: false,
      worktreeReady: false,
      tddRedObserved: false,
      reviewPassed: false,
      designDigest: null,
      planDigest: null,
      worktreeRef: null,
      evidence: [],
      verificationEvidence: null,
      history: [
        {
          phase: "BRAINSTORMING",
          note: "会话启动，进入澄清与方案定稿阶段",
          at,
        },
      ],
      updatedAt: at,
      version: 1,
    };

    if (input.workspaceRoot !== undefined) {
      state.workspaceRoot = requireText(
        input.workspaceRoot,
        "workspaceRoot",
        4_096,
      );
    }
    if (input.parentSessionId !== undefined) {
      const parent = requireText(
        input.parentSessionId,
        "parentSessionId",
        256,
      );
      if (parent === sessionId) {
        throw new Error("parentSessionId 不得等于 sessionId");
      }
      state.parentSessionId = parent;
    }

    this.assertUnchanged(previous);
    this.store.save(copy(state));
    return copy(state);
  }

  approveDesign(note = "设计方案已确认", designDigest?: string): HarnessSessionState {
    const state = this.requirePhase("BRAINSTORMING");
    const text = requireText(note, "设计确认说明");

    // 6.2.0: caller may bind the digest of the actual design body
    // (persisted by the facade) instead of the note hash.
    state.designDigest =
      designDigest !== undefined
        ? requireText(designDigest, "designDigest", 512)
        : (state.designDigest ??
          digestOf(["design", state.sessionId, state.goal, text]));

    state.designApproved = true;
    return this.commit(state, "WRITING_PLANS", text);
  }

  approvePlan(note = "实施计划已拆解并确认", planDigest?: string): HarnessSessionState {
    const state = this.requirePhase("WRITING_PLANS");
    if (!state.designApproved || !state.designDigest) {
      throw new Error("必须先确认设计方案");
    }

    const text = requireText(note, "计划确认说明");
    state.planDigest =
      planDigest !== undefined
        ? requireText(planDigest, "planDigest", 512)
        : digestOf(["plan", state.sessionId, state.designDigest, text]);
    state.planApproved = true;

    return this.commit(state, "WORKTREE_SETUP", text);
  }

  markWorktreeReady(ref: HarnessWorktreeRef): HarnessSessionState {
    const state = this.requirePhase("WORKTREE_SETUP");
    if (!state.designApproved || !state.planApproved || !state.planDigest) {
      throw new Error("设计与计划未全部确认，不能标记工作区就绪");
    }

    if (!ref || typeof ref !== "object") {
      throw new Error("工作区引用不能为空");
    }

    const branchName = requireText(ref.branchName, "branchName", 255);
    if (
      branchName !== ref.branchName ||
      branchName.startsWith("-") ||
      branchName.startsWith("/") ||
      branchName.endsWith("/") ||
      branchName.endsWith(".") ||
      branchName.includes("..") ||
      branchName.includes("//") ||
      branchName.includes("@{") ||
      branchName === "@" ||
      branchName === "HEAD" ||
      /[\s\u0000-\u001F\u007F~^:?*[\]\\]/u.test(branchName) ||
      branchName.split("/").some((part) =>
        part.startsWith(".") || part.endsWith(".lock")
      )
    ) {
      throw new Error("工作区分支名无效");
    }

    const worktreeRef: HarnessWorktreeRef = { branchName };
    if (ref.worktreePath !== undefined) {
      worktreeRef.worktreePath = requireText(
        ref.worktreePath,
        "worktreePath",
        4_096,
      );
    }

    state.worktreeRef = worktreeRef;
    state.worktreeReady = true;
    return this.commit(
      state,
      "TDD_IMPLEMENTING",
      `隔离工作区已就绪：${branchName}`,
    );
  }

  recordTddRed(summary: string): HarnessSessionState {
    const state = this.requirePhase("TDD_IMPLEMENTING");
    if (!state.worktreeReady || !state.worktreeRef) {
      throw new Error("必须先准备隔离工作区");
    }

    const text = requireText(summary, "TDD RED 摘要");
    state.tddRedObserved = true;
    return this.commit(state, "CODE_REVIEW", `TDD RED 已记录：${text}`);
  }

  markReviewPassed(note = "代码审阅无阻断性缺陷"): HarnessSessionState {
    const state = this.requirePhase("CODE_REVIEW");
    if (!state.tddRedObserved || !state.worktreeReady) {
      throw new Error("缺少 TDD RED 记录或隔离工作区");
    }

    const text = requireText(note, "审阅说明");
    state.reviewPassed = true;

    return this.commit(state, "VERIFICATION_BEFORE_COMPLETION", text);
  }

  recordEvidence(ev: VerificationEvidence): HarnessSessionState {
    const state = this.requirePhase("VERIFICATION_BEFORE_COMPLETION");
    if (!state.reviewPassed) {
      throw new Error("审阅未通过，不能登记完成验证证据");
    }

    const evidence = validateEvidence(ev, state);
    state.evidence.push(copy(evidence));
    state.verificationEvidence = copy(evidence);

    return this.commit(
      state,
      "VERIFICATION_BEFORE_COMPLETION",
      `验证${evidence.passed ? "通过" : "未通过"}：${evidence.command}；` +
        `exitCode=${evidence.exitCode}；source=${evidence.source}；` +
        `taskRef=${evidence.taskRef}`,
    );
  }

  recordDesignDigest(
    digest: string,
  ): { invalidated: boolean; state: HarnessSessionState | null } {
    const value = requireText(digest, "designDigest", 512);
    const state = this.getSession();

    if (!state?.enabled || state.designDigest === value) {
      return { invalidated: false, state };
    }

    if (state.phase === "COMPLETED") {
      // 终态不可重新开启；新设计必须使用新会话。
      throw new Error("已完成会话不可变更设计，请创建新会话");
    }

    const invalidated = state.designApproved;
    const previousDigest = state.designDigest;
    state.designDigest = value;

    if (invalidated) {
      state.designApproved = false;
      state.planApproved = false;
      state.planDigest = null;
      state.worktreeReady = false;
      state.worktreeRef = null;
      state.tddRedObserved = false;
      state.reviewPassed = false;
      state.evidence = [];
      state.verificationEvidence = null;

      return {
        invalidated: true,
        state: this.commit(
          state,
          "BRAINSTORMING",
          `设计摘要发生变化（${previousDigest ?? "未记录"} → ${value}），` +
            "设计确认、计划、工作区、TDD、审阅和验证证据全部失效",
        ),
      };
    }

    return {
      invalidated: false,
      state: this.commit(state, state.phase, `已记录设计摘要：${value}`),
    };
  }

  assertToolAllowed(tool: HarnessTool): HarnessDecision {
    const state = this.getSession();
    if (!state?.enabled) return { allowed: true };

    if (
      !tool ||
      typeof tool.name !== "string" ||
      !tool.name.trim() ||
      (tool.source !== undefined && typeof tool.source !== "string") ||
      (tool.riskLevel !== undefined && typeof tool.riskLevel !== "string")
    ) {
      return deny("工具元数据无效，工程门禁拒绝执行");
    }

    if (!isWriteTool(tool)) return { allowed: true };

    if (state.phase === "COMPLETED") {
      return deny("工程会话已完成，禁止继续写入；请创建新会话");
    }

    if (
      !state.designApproved ||
      !state.designDigest ||
      state.phase === "BRAINSTORMING"
    ) {
      return deny("先策后工门禁：必须先确认设计方案，当前禁止写入或执行命令");
    }

    if (
      !state.planApproved ||
      !state.planDigest ||
      state.phase === "WRITING_PLANS"
    ) {
      return deny("先策后工门禁：必须先确认实施计划，当前禁止写入或执行命令");
    }

    return { allowed: true };
  }

  assertCanComplete(): HarnessDecision {
    const state = this.getSession();
    if (!state?.enabled) {
      return deny("没有启用中的工程会话，不能签发工程完成结论");
    }
    return this.completionDecision(state);
  }

  complete(): HarnessSessionState {
    const decision = this.assertCanComplete();
    if (!decision.allowed) {
      throw new Error(decision.reason ?? "工程完成门禁未通过");
    }

    const state = this.requirePhase("VERIFICATION_BEFORE_COMPLETION");
    const latestDecision = this.completionDecision(state);
    if (!latestDecision.allowed) {
      throw new Error(latestDecision.reason ?? "工程完成门禁未通过");
    }

    return this.commit(state, "COMPLETED", "审阅与验证证据均已通过，工程会话完成");
  }

  disable(reason = "用户已停用工程纪律"): void {
    const state = this.getSession();
    if (!state?.enabled) return;

    const text = requireText(reason, "停用原因", 2_000);
    state.enabled = false;
    this.commit(state, state.phase, `工程纪律已停用：${text}`);
  }

  buildBootstrapPrompt(): string {
    const state = this.getSession();
    if (!state?.enabled) return "";

    return [
      "<PATTER_ENGINEERING_HARNESS>",
      `当前工程纪律阶段：${state.phase}`,
      `状态版本：${state.version}`,
      `门禁状态：designApproved=${state.designApproved}, ` +
        `planApproved=${state.planApproved}, worktreeReady=${state.worktreeReady}, ` +
        `tddRedObserved=${state.tddRedObserved}, reviewPassed=${state.reviewPassed}, ` +
        `verified=${this.completionDecision(state).allowed}`,
      `已登记验证证据：${state.evidence.length} 条`,
      "未确认设计与计划前禁止写入、执行命令或触发外部副作用。",
      "实施时遵循 RED → GREEN → REFACTOR，并在审阅后登记真实验证证据。",
      "设计变化会使已有确认和验证证据失效。",
      "Skill 文本不替代状态；提示词、计划描述或模型自述均不能改变持久化门禁。",
      "Worker 继承当前工程纪律；工程门禁与统一审批相互独立，任何一方均不能替代另一方。",
      state.phase === "COMPLETED"
        ? "本会话已完成，禁止继续写入，后续工作必须创建新会话。"
        : "只有完成门禁通过后才可调用 complete 宣告完成。",
      "</PATTER_ENGINEERING_HARNESS>",
    ].join("\n");
  }

  private completionDecision(state: HarnessSessionState): HarnessDecision {
    if (
      state.phase !== "VERIFICATION_BEFORE_COMPLETION" &&
      state.phase !== "COMPLETED"
    ) {
      return deny("尚未进入 VERIFICATION_BEFORE_COMPLETION 验证阶段");
    }

    if (
      !state.designApproved ||
      !state.planApproved ||
      !state.designDigest ||
      !state.planDigest ||
      !state.worktreeReady ||
      !state.worktreeRef ||
      !state.tddRedObserved ||
      !state.reviewPassed
    ) {
      return deny("设计、计划、隔离工作区、TDD 或代码审阅门禁未通过");
    }

    const latest = state.evidence.at(-1);
    if (!latest || !latest.passed || latest.exitCode !== 0) {
      return deny("必须登记最新一次通过的真实验证证据，失败证据不能用于完成");
    }

    if (
      latest.sessionId !== state.sessionId ||
      latest.designDigest !== state.designDigest ||
      latest.planDigest !== state.planDigest ||
      !latest.taskRef?.trim()
    ) {
      return deny("验证证据未绑定当前会话、设计或计划，须重新验证");
    }

    return { allowed: true };
  }

  private requirePhase(expected: HarnessPhase): HarnessSessionState {
    const state = this.getSession();
    if (!state?.enabled) {
      throw new Error("没有启用中的 Harness 会话");
    }
    if (state.phase !== expected) {
      throw new Error(
        `禁止跳步：当前阶段为 ${state.phase}，此操作要求 ${expected}`,
      );
    }
    return state;
  }

  private assertUnchanged(expected: HarnessSessionState | null): void {
    const current = this.store.load();

    if (expected === null) {
      if (current !== null) {
        throw new Error("Harness 会话发生并发变更，请重新加载");
      }
      return;
    }

    if (
      !current ||
      current.sessionId !== expected.sessionId ||
      current.version !== expected.version
    ) {
      throw new Error("Harness version 冲突，请重新加载当前会话");
    }
  }

  private commit(
    state: HarnessSessionState,
    phase: HarnessPhase,
    note: string,
  ): HarnessSessionState {
    this.assertUnchanged(state);

    if (state.version >= Number.MAX_SAFE_INTEGER) {
      throw new Error("Harness version 已达到安全整数上限");
    }

    const at = now();
    state.phase = phase;
    state.updatedAt = at;
    state.version += 1;
    state.history.push({
      phase,
      note: note.slice(0, 8_000),
      at,
    });
    state.history = state.history.slice(-HISTORY_LIMIT);

    this.store.save(copy(state));
    return copy(state);
  }
}
