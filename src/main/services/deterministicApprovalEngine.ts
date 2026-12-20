/**
 * PR-14 deterministic approval engine (stage 3 integration).
 *
 * Adapted from packs-optimized/01-v5.3-core with xhigh pre-review rulings:
 *  - Priority: hard deny > trusted registry metadata requiring confirmation
 *    > explicit built-in exceptions > trusted read-only > ask unknown.
 *  - workspace.applyPatch / workspace.runCommand / every MCP call /
 *    config sync / worktree merge+discard / ACP start are fixed L2
 *    (always ask); command-prefix classification can never downgrade them.
 *  - Session/plan grants are DISABLED at the policy layer in stage 3:
 *    grant APIs remain for interface compatibility but never allow.
 *  - Fingerprints are full SHA-256 over a deterministic canonical
 *    serialization binding the complete validated execution snapshot,
 *    never `args.join(" ")`.
 *  - Only the built-in artifact.create may use the local_state audited
 *    exception and only built-in artifact.export the already-gated
 *    exception; both are decided by trusted source metadata, not by a
 *    model-supplied tool name alone.
 */
import { createHash } from "node:crypto";

export type RiskTier =
  | "L0_AUTO_ALLOW"
  | "L1_SESSION_GRANTABLE"
  | "L2_ALWAYS_ASK"
  | "L3_HARD_DENY";

export interface ToolActionIntent {
  toolName: string;
  source?: "builtin" | "engineering" | "mcp" | "service" | "workstation" | "ecosystem";
  riskLevel?: string;
  approvalPolicy?: string;
  actionType?: string;
  targetPath?: string;
  command?: string;
  args?: string[];
  insideWorkspace: boolean;
  params?: unknown;
  bindings?: Record<string, unknown>;
}

export interface RiskEvaluation {
  tier: RiskTier;
  reason: string;
  fingerprint: string;
  via?: string;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Non-finite number in approval snapshot");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "bigint") return JSON.stringify(`bigint:${value.toString()}`);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`)
      .join(",")}}`;
  }
  throw new Error(`Unsupported value in approval snapshot: ${typeof value}`);
}

export function computeApprovalFingerprint(snapshot: unknown): string {
  return createHash("sha256").update(canonicalStringify(snapshot), "utf8").digest("hex");
}

const READ_ONLY_BUILTIN_TOOLS = new Set([
  "workspace.list",
  "workspace.stat",
  "workspace.readText",
  "workspace.gitSummary",
  "workspace.grep",
  "web.search",
  "web.fetch",
  "pricing.compare",
  "usage.summary",
  // Stage 6+7: pure local SVG generation, validated inputs, no IO.
  "generate_editorial_diagram",
]);

const FIXED_L2_TOOLS = new Set([
  "workspace.applyPatch",
  "workspace.runCommand",
  "config.sync",
  "config.applyCodex",
  "config.applyAntigravityMcp",
  "worktree.create",
  "worktree.merge",
  "worktree.discard",
  "acp.start",
  "undo.rollback",
  // Stage 6+7 service operations (always ask, never downgradable).
  "fleet.launch",
  "fleet.revision",
  "diagram.export",
  "openui.action",
]);

const HARD_DENY_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "根目录/全盘递归删除", re: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\*|[a-z]:\\)/i },
  { label: "Windows 磁盘格式化或强制清盘", re: /\b(?:format|diskpart|cipher\s+\/w|rd\s+\/s\s+\/q\s+[a-z]:\\)/i },
  { label: "PowerShell 递归强制删除根路径", re: /\bRemove-Item\b[^|;]*-Recurse\b[^|;]*\s[a-z]:\\(?:\s|$|;|\|)/i },
  { label: "Windows 递归删除", re: /\bdel\s+\/[sq]\b[^|;]*[a-z]:\\/i },
  { label: "强推覆盖远程分支", re: /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?|-f)\b/i },
  { label: "敏感凭据目录探测", re: /~\/\.ssh|id_rsa|id_ed25519|\.aws[\\/]credentials|\.gnupg|Chrome[\\/]User Data|Login Data/i },
  { label: "远程脚本管道执行", re: /\b(?:curl|wget)\b[^\n|]+\|\s*(?:ba)?sh\b|\bInvoke-Expression\b|\biex\s*\(/i },
  { label: "系统关机/注册表破坏", re: /\bshutdown(?:\.exe)?\b|\breg(?:\.exe)?\s+delete\b/i },
];

function intentFingerprint(intent: ToolActionIntent): string {
  return computeApprovalFingerprint({
    actionType: intent.actionType ?? "tool.execute",
    source: intent.source ?? "unknown",
    toolName: intent.toolName,
    riskLevel: intent.riskLevel ?? null,
    approvalPolicy: intent.approvalPolicy ?? null,
    targetPath: intent.targetPath ?? null,
    command: intent.command ?? null,
    args: intent.args ?? null,
    insideWorkspace: intent.insideWorkspace,
    params: intent.params ?? null,
    bindings: intent.bindings ?? null,
  });
}

export function classifyToolActionRisk(intent: ToolActionIntent): RiskEvaluation {
  const fingerprint = intentFingerprint(intent);
  const fullCmd = intent.command
    ? `${intent.command} ${(intent.args ?? []).join(" ")}`.trim()
    : "";
  const scanText = [fullCmd, intent.targetPath ?? ""].join("\n");
  for (const rule of HARD_DENY_PATTERNS) {
    if (rule.re.test(scanText)) {
      return { tier: "L3_HARD_DENY", reason: `触发确定性安全红线：${rule.label}`, fingerprint };
    }
  }
  if (intent.approvalPolicy === "always_confirm") {
    return { tier: "L2_ALWAYS_ASK", reason: "注册表元数据要求逐次确认", fingerprint };
  }
  if (intent.source === "mcp" || intent.toolName.startsWith("mcp.")) {
    return { tier: "L2_ALWAYS_ASK", reason: "MCP 工具副作用未知，逐次确认（不采信服务器只读声明）", fingerprint };
  }
  if (FIXED_L2_TOOLS.has(intent.toolName)) {
    return { tier: "L2_ALWAYS_ASK", reason: "副作用操作固定逐次确认", fingerprint };
  }
  if (intent.source === "builtin" && intent.toolName === "artifact.create") {
    return { tier: "L0_AUTO_ALLOW", reason: "内置 Artifact 本地状态写入（审计记录）", fingerprint, via: "local_state_audited" };
  }
  if (intent.source === "builtin" && intent.toolName === "artifact.export") {
    return { tier: "L0_AUTO_ALLOW", reason: "导出真写由既有原子审批卡把关", fingerprint, via: "already_gated" };
  }
  if (
    (intent.source === "builtin" || intent.source === "engineering" || intent.source === "ecosystem") &&
    intent.riskLevel === "read_only" &&
    READ_ONLY_BUILTIN_TOOLS.has(intent.toolName)
  ) {
    return { tier: "L0_AUTO_ALLOW", reason: "可信只读工具", fingerprint, via: "trusted_read_only" };
  }
  return {
    tier: "L2_ALWAYS_ASK",
    reason: intent.insideWorkspace
      ? "涉及状态变更或外部副作用，需人工确认"
      : "目标位于工作区之外，强制人工确认",
    fingerprint,
  };
}

export interface ApprovedPlanScope {
  runId: string;
  allowedRelPaths: Set<string>;
  allowLocalTests: boolean;
  expiresAtMs: number;
}

/**
 * Stage 3: session/plan grants are disabled at the policy layer
 * (xhigh pre-review P0-01). Grant methods keep the pack interface
 * but record nothing that can allow an L1/L2 action.
 */
export class ApprovalPolicyGate {
  grantPlanScope(_runId: string, _relPaths: string[], _allowLocalTests: boolean, _ttlMs = 30 * 60_000): void {
    // Intentionally inert in stage 3.
  }
  grantSessionTool(_conversationId: string, _toolName: string): void {
    // Intentionally inert in stage 3.
  }
  decide(
    _conversationId: string,
    _runId: string,
    intent: ToolActionIntent
  ): { action: "allow" | "ask" | "deny"; evaluation: RiskEvaluation; via?: string } {
    const evaluation = classifyToolActionRisk(intent);
    if (evaluation.tier === "L3_HARD_DENY") return { action: "deny", evaluation };
    if (evaluation.tier === "L0_AUTO_ALLOW") {
      return { action: "allow", evaluation, via: evaluation.via ?? "L0" };
    }
    return { action: "ask", evaluation };
  }
}

export async function waitForUserDecisionWithTtl<T>(
  pendingPromise: Promise<T>,
  ttlMs = 5 * 60_000
): Promise<{ status: "decided"; value: T } | { status: "timeout" }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<{ status: "timeout" }>((resolve) => {
    timer = setTimeout(() => resolve({ status: "timeout" }), ttlMs);
  });
  try {
    return await Promise.race([
      pendingPromise.then((value) => ({ status: "decided" as const, value })),
      timeoutPromise,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ApprovalToolRequest {
  conversationId: string;
  runId: string;
  stepId?: string;
  requestId?: string;
  intent: ToolActionIntent;
}

export interface NativeApprovalPayload {
  runId: string;
  kind: "plan" | "tool";
  title: string;
  detail: string;
  riskLevel: unknown;
}

export type ApprovalPrompt =
  | { kind: "plan"; payload: NativeApprovalPayload }
  | {
      kind: "tool";
      request: ApprovalToolRequest;
      evaluation: RiskEvaluation;
      payload?: NativeApprovalPayload;
    };

export interface ApprovalDecision {
  approved: boolean;
  evaluation: RiskEvaluation;
  via: "policy" | "user" | "denied" | "timeout" | "approval_error" | "invalid_context";
  policyVia?: string;
}

export interface ApprovalEngine {
  evaluate(request: ApprovalToolRequest, payload?: NativeApprovalPayload): Promise<ApprovalDecision>;
  readonly requestApproval: (payload: NativeApprovalPayload) => Promise<boolean>;
  grantPlanScope(runId: string, relPaths: string[], allowLocalTests: boolean, ttlMs?: number): void;
  grantSessionTool(conversationId: string, toolName: string): void;
}

export interface DeterministicApprovalEngineOptions {
  askUser: (prompt: ApprovalPrompt) => Promise<boolean>;
  resolveToolRequest?: (payload: NativeApprovalPayload) => ApprovalToolRequest | null;
  ttlMs?: number;
  policyGate?: ApprovalPolicyGate;
}

export class DeterministicApprovalEngine implements ApprovalEngine {
  private readonly gate: ApprovalPolicyGate;
  private readonly ttlMs: number;

  constructor(private readonly options: DeterministicApprovalEngineOptions) {
    const ttlMs = options.ttlMs ?? 5 * 60_000;
    if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > 2_147_483_647) {
      throw new RangeError("Approval TTL must be a positive timer-safe integer.");
    }
    this.ttlMs = ttlMs;
    this.gate = options.policyGate ?? new ApprovalPolicyGate();
  }

  classify(intent: ToolActionIntent): RiskEvaluation {
    return classifyToolActionRisk(intent);
  }

  grantPlanScope(runId: string, relPaths: string[], allowLocalTests: boolean, ttlMs = 30 * 60_000): void {
    if (!runId.trim()) throw new Error("A non-empty runId is required for a plan grant.");
    if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError("Invalid plan grant TTL.");
    this.gate.grantPlanScope(runId, [...relPaths], allowLocalTests, ttlMs);
  }

  grantSessionTool(conversationId: string, toolName: string): void {
    if (!conversationId.trim() || !toolName.trim()) {
      throw new Error("A non-empty conversationId and toolName are required.");
    }
    this.gate.grantSessionTool(conversationId, toolName);
  }

  private async ask(
    prompt: ApprovalPrompt
  ): Promise<"approved" | "denied" | "timeout" | "approval_error"> {
    try {
      const result = await waitForUserDecisionWithTtl(
        Promise.resolve().then(() => this.options.askUser(prompt)),
        this.ttlMs
      );
      if (result.status === "timeout") return "timeout";
      return result.value === true ? "approved" : "denied";
    } catch {
      return "approval_error";
    }
  }

  async evaluate(
    request: ApprovalToolRequest,
    payload?: NativeApprovalPayload
  ): Promise<ApprovalDecision> {
    let intent: ToolActionIntent;
    try {
      intent = JSON.parse(canonicalStringify(request.intent)) as ToolActionIntent;
    } catch {
      return {
        approved: false,
        evaluation: {
          tier: "L2_ALWAYS_ASK",
          reason: "审批快照无法规范化",
          fingerprint: computeApprovalFingerprint({ invalid: request.intent?.toolName ?? null }),
        },
        via: "invalid_context",
      };
    }
    const boundRequest: ApprovalToolRequest = {
      conversationId: request.conversationId,
      runId: request.runId,
      ...(request.stepId !== undefined ? { stepId: request.stepId } : {}),
      ...(request.requestId !== undefined ? { requestId: request.requestId } : {}),
      intent,
    };
    if (
      !boundRequest.conversationId?.trim() ||
      !boundRequest.runId?.trim() ||
      !intent.toolName?.trim() ||
      typeof intent.insideWorkspace !== "boolean" ||
      (payload !== undefined && (payload.kind !== "tool" || payload.runId !== boundRequest.runId))
    ) {
      return { approved: false, evaluation: this.classify(intent), via: "invalid_context" };
    }
    const decision = this.gate.decide(boundRequest.conversationId, boundRequest.runId, intent);
    if (decision.action === "deny") {
      return { approved: false, evaluation: decision.evaluation, via: "denied" };
    }
    if (decision.action === "allow") {
      return {
        approved: true,
        evaluation: decision.evaluation,
        via: "policy",
        ...(decision.via !== undefined ? { policyVia: decision.via } : {}),
      };
    }
    const result = await this.ask({
      kind: "tool",
      request: boundRequest,
      evaluation: decision.evaluation,
      ...(payload !== undefined ? { payload } : {}),
    });
    if (result === "approved") {
      return { approved: true, evaluation: decision.evaluation, via: "user" };
    }
    return { approved: false, evaluation: decision.evaluation, via: result };
  }

  readonly requestApproval = async (payload: NativeApprovalPayload): Promise<boolean> => {
    try {
      if (!payload.runId.trim()) return false;
      if (payload.kind === "plan") {
        const result = await this.ask({ kind: "plan", payload });
        return result === "approved";
      }
      if (payload.kind !== "tool") return false;
      const request = this.options.resolveToolRequest?.(payload);
      if (!request || request.runId !== payload.runId) return false;
      const decision = await this.evaluate(request, payload);
      return decision.approved === true;
    } catch {
      return false;
    }
  };
}
