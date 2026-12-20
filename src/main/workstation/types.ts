/**
 * Stage 4 (PR-22A/PR-17A) workstation types.
 *
 * Adapted from packs-optimized/02-v5.4-workstation types.ts, trimmed to
 * the stage-4 scope: workflow persistence + native runtime skeleton.
 * GUI/HUD types (UiaControlNode, GuiAction, HudOverlayState, ...) land
 * with PR-19/PR-20 in stage 5. AgentToolDefinition from the pack is
 * deliberately NOT carried over: it embedded an `execute` callback,
 * which would recreate a parallel tool execution system outside the
 * stage-3 unified approval pipeline. Tools are described by
 * NativeToolDescriptor (metadata only) in nativeAgentRuntime.ts and
 * executed exclusively through ToolRegistry.invoke.
 */

export type ModelTier = "fast" | "reasoning" | "vision";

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

export type ToolCategory = "workspace" | "mcp" | "script" | "gui" | "acp_expert";

export type ToolRiskLevel = "read" | "write" | "exec" | "gui_input" | "external_send";

export interface AgentToolCall {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface AgentToolResult {
  callId: string;
  ok: boolean;
  output: string;
  /** Raw structured tool data (in-memory only; persistence must
   *  redact structurally before serializing). */
  data?: unknown;
  artifacts?: ProducedArtifact[];
  error?: string;
  errorCode?: string;
  approvalId?: string | null;
  durationMs: number;
}

export interface ProducedArtifact {
  id: string;
  name: string;
  relativePath: string;
  absolutePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  stepId?: string;
}

export interface PlanStep {
  id: string;
  title: string;
  rationale: string;
  expectedTools: string[];
  requiresApproval: boolean;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  resultSummary?: string;
}

export interface AgentRunSnapshot {
  runId: string;
  conversationId: string;
  goal: string;
  workspaceRoot: string;
  state: AgentRunState;
  plan: PlanStep[];
  currentStepIndex: number;
  artifacts: ProducedArtifact[];
  checkpointId?: string;
  error?: string;
  /** Model finish reason that ended the loop, when applicable. */
  finishReason?: string;
  /** Final model text (bounded). DELIVERED means the loop finished,
   *  not that artifacts were verified (stage 4 has no verifier). */
  finalText?: string;
  /** True only when every plan step is completed. Never fabricated. */
  planComplete: boolean;
  toolCallCount: number;
  toolFailureCount: number;
  startedAt: string;
  updatedAt: string;
}

export type WorkflowNodeType =
  | "agent_goal"
  | "skill_sop"
  | "script"
  | "gui_macro"
  | "approval_gate";

export interface WorkflowNode {
  id: string;
  title: string;
  type: WorkflowNodeType;
  dependsOn?: string[];
  config: {
    prompt?: string;
    skillId?: string;
    runtime?: "python" | "node";
    scriptPath?: string;
    scriptCode?: string;
    scriptArgs?: string[];
    guiTargetProcess?: string;
    guiGoal?: string;
    approvalMessage?: string;
    modelTier?: ModelTier;
    timeoutMs?: number;
  };
}

export type WorkflowTrigger =
  | { type: "manual" }
  | { type: "cron"; expression: string; timezone?: string }
  | { type: "file_watch"; watchSubdir: string; globSuffixes?: string[]; debounceMs?: number }
  | { type: "im_command"; commandKey: string };

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  workspaceRoot: string;
  outputSubdir: string;
  enabledSkills: string[];
  enabledMcpServers: string[];
  defaultModelTier: ModelTier;
  /** Stored only in stage 4; never an authorization basis. */
  trustMode: "default_approval" | "trusted_workspace";
  triggers: WorkflowTrigger[];
  nodes: WorkflowNode[];
  createdAt: string;
  updatedAt: string;
}

export type WorkflowRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "aborted";

export interface WorkflowRunRecord {
  runId: string;
  workflowId: string;
  triggerSource: string;
  status: WorkflowRunStatus;
  startedAt: string;
  finishedAt?: string;
  summary?: string;
  artifacts: ProducedArtifact[];
  error?: string;
}

/** Stage 5 (PR-19/PR-20) GUI + HUD types (xhigh stage5-gui). */
export interface GuiPoint { x: number; y: number; }
export interface GuiBounds extends GuiPoint { width: number; height: number; }

export interface ForegroundWindowInfo {
  processName: string;
  processId: number;
  title: string;
  bounds: GuiBounds;
  /** Decimal string HWND (JS Number would lose precision); native
   *  Windows backend always provides it, fake backends may omit. */
  windowHandle?: string;
}

export interface UiaControlNode {
  name: string;
  automationId: string;
  controlType: string;
  className: string;
  isEnabled: boolean;
  isPassword?: boolean;
  bounds: GuiBounds;
}

export type GuiAction =
  | { type: "mouse_click"; x: number; y: number; button?: "left" | "right" | "double" }
  | { type: "type_text"; text: string; submitEnter?: boolean }
  | { type: "hotkey"; keys: string[] }
  | { type: "scroll"; deltaY: number }
  | { type: "wait_ms"; ms: number }
  | { type: "uia_invoke"; automationId?: string; name?: string }
  | { type: "uia_set_value"; automationId?: string; name?: string; value: string };

export interface GuiSafetyPolicy {
  /** Explicit user-granted processes only; default empty (no pre-grant). */
  allowedProcesses: string[];
  sensitiveProcesses: string[];
  sensitiveTitlePatterns: string[];
  enableTopLeftFailsafe: boolean;
  maxActionsPerRun: number;
  stepDelayMs: number;
}

export type HudOverlayStatus =
  | "idle" | "queued" | "running" | "waiting_approval" | "awaiting_approval"
  | "paused" | "completed" | "failed" | "cancelled" | "emergency_stopped";

/** Serializable HUD state projection (independent HUD window). */
export interface HudOverlayState {
  visible: boolean;
  runId: string | null;
  status: HudOverlayStatus;
  mode: "agent" | "uia" | "vision" | "workflow" | "script" | "safety_guard";
  targetApp?: string;
  stepLabel: string;
  stepIndex: number;
  totalSteps: number;
  message: string;
}
