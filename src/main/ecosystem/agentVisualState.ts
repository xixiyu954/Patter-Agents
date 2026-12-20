import type { FleetWorkerStatus as EcosystemWorkerStatus } from "./types";

export type AgentRunState =
  | "IDLE"
  | "PLANNING"
  | "AWAITING_PLAN_APPROVAL"
  | "EXECUTING_STEP"
  | "AWAITING_STEP_APPROVAL"
  | "VERIFYING_ARTIFACTS"
  | "DELIVERED"
  | "ROLLED_BACK"
  | "FAILED"
  | "ABORTED";

export type FleetWorkerStatus = EcosystemWorkerStatus;

export type RealRunStatus =
  | "queued"
  | "planning"
  | "running"
  | "waiting_approval"
  | "waiting_budget"
  | "paused"
  | "cancelling"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled"
  | "aborted"
  | "interrupted";

export type AISanctuaryState = "idle" | "thinking" | "done";

export type BranchStatus = "极速" | "畅通" | "稳定" | "待命";

export type AgentVisualPhase =
  | "idle"
  | "queued"
  | "planning"
  | "running"
  | "verifying"
  | "awaiting_approval"
  | "paused"
  | "awaiting_evidence"
  | "evidence_failed"
  | "completed"
  | "rolled_back"
  | "failed"
  | "aborted"
  | "unknown"
  | "preview";

export type AgentVisualMotion = "normal" | "waiting" | "stopped";

export type AgentVisualSource = "agent" | "worker" | "preview";

export const AGENT_VISUAL_TITLES: Readonly<
  Record<AISanctuaryState, string>
> = Object.freeze({
  idle: "静候听雨",
  thinking: "灵枢推演",
  done: "玉润落成",
});

export interface AgentRuntimeInput {
  source: "agent";
  runId: string;
  state: AgentRunState;
  engineeringMode: boolean;
  evidenceVerified?: boolean | undefined;
  paused?: boolean | undefined;
}

export interface WorkerRuntimeInput {
  source: "worker";
  status: FleetWorkerStatus;
  paused?: boolean | undefined;
}

export type RuntimeVisualInput = AgentRuntimeInput | WorkerRuntimeInput;

export interface AgentVisualState {
  readonly source: AgentVisualSource;
  readonly aiState: AISanctuaryState;
  readonly title: string;
  readonly detail: string;
  readonly phase: AgentVisualPhase;
  readonly motion: AgentVisualMotion;
  readonly runId: string | null;
  readonly deliveryId: string | null;
}

interface RealRunVisualInput {
  runId: string | null;
  status: RealRunStatus | null;
  engineeringMode: boolean;
  evidenceVerified?: boolean;
  pendingApprovals?: number;
}

function buildVisualState(
  source: AgentVisualSource,
  aiState: AISanctuaryState,
  detail: string,
  phase: AgentVisualPhase,
  motion: AgentVisualMotion,
  runId: string | null = null,
  deliveryId: string | null = null,
): AgentVisualState {
  return {
    source,
    aiState,
    title: AGENT_VISUAL_TITLES[aiState],
    detail,
    phase,
    motion,
    runId,
    deliveryId,
  };
}

function normalizeRunId(runId: string | null): string | null {
  if (typeof runId !== "string") return null;
  const normalized = runId.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * 只用于产品生成的 HUD、徽标、分支和摘要。
 * 不得用于修改用户消息、源代码、原始审计证据或终端输出。
 */
export function safeHudText(text: string, fallback: string): string {
  if (typeof text !== "string") return fallback;

  const normalized = text.trim();
  if (
    !normalized ||
    /[0-9]\s*ms/iu.test(normalized) ||
    /[0-9]\s*毫秒/u.test(normalized)
  ) {
    return fallback;
  }

  return normalized;
}

function adaptAgentState(input: AgentRuntimeInput): AgentVisualState {
  const runId = normalizeRunId(input.runId);

  // 主任务终态优先于外部暂停信号。
  switch (input.state) {
    case "FAILED":
      return buildVisualState(
        "agent", "idle", "执行失败", "failed", "stopped", runId,
      );

    case "ABORTED":
      return buildVisualState(
        "agent", "idle", "已中止", "aborted", "stopped", runId,
      );

    case "ROLLED_BACK":
      return buildVisualState(
        "agent", "idle", "已回滚", "rolled_back", "stopped", runId,
      );

    case "DELIVERED": {
      const evidenceGatePassed =
        input.engineeringMode === false ||
        (
          input.engineeringMode === true &&
          input.evidenceVerified === true
        );

      if (!evidenceGatePassed) {
        if (
          input.engineeringMode === true &&
          input.evidenceVerified === false
        ) {
          return buildVisualState(
            "agent",
            "thinking",
            "证据校验未通过",
            "evidence_failed",
            "stopped",
            runId,
          );
        }

        return buildVisualState(
          "agent",
          "thinking",
          "待证据校验",
          "awaiting_evidence",
          "stopped",
          runId,
        );
      }

      if (runId === null) {
        return buildVisualState(
          "agent",
          "done",
          "已完成，运行标识待核对",
          "completed",
          "stopped",
        );
      }

      return buildVisualState(
        "agent",
        "done",
        "已完成",
        "completed",
        "stopped",
        runId,
        runId,
      );
    }

    default:
      break;
  }

  if (input.paused === true) {
    return buildVisualState(
      "agent",
      input.state === "IDLE" ? "idle" : "thinking",
      "已暂停",
      "paused",
      "stopped",
      runId,
    );
  }

  switch (input.state) {
    case "IDLE":
      return buildVisualState(
        "agent", "idle", "待命", "idle", "normal", runId,
      );

    case "PLANNING":
      return buildVisualState(
        "agent", "thinking", "筹划", "planning", "normal", runId,
      );

    case "AWAITING_PLAN_APPROVAL":
      return buildVisualState(
        "agent",
        "thinking",
        "待确认方案",
        "awaiting_approval",
        "waiting",
        runId,
      );

    case "EXECUTING_STEP":
      return buildVisualState(
        "agent", "thinking", "执行中", "running", "normal", runId,
      );

    case "AWAITING_STEP_APPROVAL":
      return buildVisualState(
        "agent",
        "thinking",
        "待确认步骤",
        "awaiting_approval",
        "waiting",
        runId,
      );

    case "VERIFYING_ARTIFACTS":
      return buildVisualState(
        "agent",
        "thinking",
        "校验交付物",
        "verifying",
        "normal",
        runId,
      );

    default:
      return buildVisualState(
        "agent",
        "idle",
        "状态待同步",
        "unknown",
        "stopped",
        runId,
      );
  }
}

function adaptWorkerState(input: WorkerRuntimeInput): AgentVisualState {
  switch (input.status) {
    case "completed":
      return buildVisualState(
        "worker", "done", "当前工作单元已完成", "completed", "stopped",
      );

    case "failed":
      return buildVisualState(
        "worker", "idle", "工作单元执行失败", "failed", "stopped",
      );

    case "aborted":
      return buildVisualState(
        "worker", "idle", "工作单元已中止", "aborted", "stopped",
      );

    default:
      break;
  }

  if (input.paused === true) {
    return buildVisualState(
      "worker",
      input.status === "queued" ? "idle" : "thinking",
      "已暂停",
      "paused",
      "stopped",
    );
  }

  switch (input.status) {
    case "queued":
      return buildVisualState(
        "worker", "idle", "排队中", "queued", "normal",
      );

    case "running":
      return buildVisualState(
        "worker", "thinking", "执行中", "running", "normal",
      );

    case "awaiting_review":
      return buildVisualState(
        "worker", "thinking", "待复核", "awaiting_approval", "waiting",
      );

    default:
      return buildVisualState(
        "worker", "idle", "状态待同步", "unknown", "stopped",
      );
  }
}

export function adaptAgentVisualState(
  input: RuntimeVisualInput,
): AgentVisualState {
  switch (input.source) {
    case "agent":
      return adaptAgentState(input);

    case "worker":
      return adaptWorkerState(input);

    default:
      return buildVisualState(
        "agent", "idle", "状态待同步", "unknown", "stopped",
      );
  }
}

/**
 * 真实运行记录的纯视觉映射。
 * 不订阅任务、不修改审批与证据状态、不发出命令、不播放动效。
 */
export function adaptRealRunVisualState(
  input: RealRunVisualInput,
): AgentVisualState {
  const runId = normalizeRunId(input.runId);
  const status = input.status;

  if (runId === null || !status) {
    return buildVisualState(
      "agent", "idle", "待命", "idle", "normal",
    );
  }

  // 明确失败、中断和取消优先于可能滞后的审批计数。
  switch (status) {
    case "failed":
      return buildVisualState(
        "agent", "idle", "执行失败", "failed", "stopped", runId,
      );

    case "cancelled":
      return buildVisualState(
        "agent", "idle", "任务已取消", "aborted", "stopped", runId,
      );

    case "aborted":
      return buildVisualState(
        "agent", "idle", "任务已中止", "aborted", "stopped", runId,
      );

    case "interrupted":
      return buildVisualState(
        "agent", "idle", "运行已中断，等待人工处理", "aborted", "stopped", runId,
      );

    case "cancelling":
      return buildVisualState(
        "agent", "thinking", "正在取消任务", "paused", "stopped", runId,
      );

    default:
      break;
  }

  if (
    status === "waiting_approval" ||
    status === "awaiting_approval" ||
    (
      typeof input.pendingApprovals === "number" &&
      input.pendingApprovals > 0
    )
  ) {
    return buildVisualState(
      "agent",
      "thinking",
      "等待审批确认",
      "awaiting_approval",
      "waiting",
      runId,
    );
  }

  switch (status) {
    case "queued":
      return buildVisualState(
        "agent", "idle", "排队中", "queued", "normal", runId,
      );

    case "planning":
      return buildVisualState(
        "agent", "thinking", "筹划", "planning", "normal", runId,
      );

    case "running":
      return buildVisualState(
        "agent", "thinking", "执行中", "running", "normal", runId,
      );

    case "waiting_budget":
      return buildVisualState(
        "agent", "thinking", "等待预算确认", "paused", "stopped", runId,
      );

    case "paused":
      return buildVisualState(
        "agent", "thinking", "已暂停", "paused", "stopped", runId,
      );

    case "completed": {
      const eligible =
        input.engineeringMode === false ||
        (
          input.engineeringMode === true &&
          input.evidenceVerified === true
        );

      if (!eligible) {
        return buildVisualState(
          "agent",
          "thinking",
          input.evidenceVerified === false
            ? "工程证据未通过，等待重新验证"
            : "待工程证据校验",
          "awaiting_evidence",
          "stopped",
          runId,
        );
      }

      return buildVisualState(
        "agent",
        "done",
        "已完成",
        "completed",
        "stopped",
        runId,
        runId,
      );
    }

    default:
      return buildVisualState(
        "agent", "idle", "状态待同步", "unknown", "stopped", runId,
      );
  }
}

export function getPreviewVisualState(
  aiState: AISanctuaryState,
): AgentVisualState {
  switch (aiState) {
    case "idle":
      return buildVisualState(
        "preview", "idle", "待命 · 预览", "preview", "normal",
      );

    case "thinking":
      return buildVisualState(
        "preview", "thinking", "推演 · 预览", "preview", "normal",
      );

    case "done":
      return buildVisualState(
        "preview", "done", "完成态预览", "preview", "stopped",
      );

    default:
      return buildVisualState(
        "preview", "idle", "预览状态待同步", "preview", "stopped",
      );
  }
}
