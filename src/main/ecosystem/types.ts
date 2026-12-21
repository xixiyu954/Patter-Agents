export type FleetWorkerStatus =
  | "queued"
  | "running"
  | "awaiting_review"
  | "completed"
  | "failed"
  | "aborted";

export type FleetLinkHealth = "极速" | "畅通" | "稳定";

export type FleetDispatchMode = "split" | "race";

export type FleetWorkerPhase =
  | "queued"
  | "worktree"
  | "executing"
  | "diff"
  | "reviewing"
  | "completed"
  | "failed"
  | "aborted";

export type FleetReviewStatus =
  | "pending"
  | "attested"
  | "acp_passed"
  | "acp_blocked"
  | "merged"
  | "discarded";

export interface FleetWorkerLogEntry {
  seq: number;
  at: string;
  level: "info" | "step" | "tool" | "warn" | "error";
  text: string;
}

export interface FleetTaskSpec {
  id: string;
  title: string;
  prompt: string;
  engine: "native" | "codex_cli" | "claude_cli";
  branchName?: string;
  dependsOn?: string[];
  modelId?: string;
  dispatchMode?: FleetDispatchMode;
  raceGroupId?: string;
}

export interface DiffLineAnnotation {
  id: string;
  filePath: string;
  lineNumber: number;
  comment: string;
  createdAt: string;
  diffHash?: string;
  stale?: boolean;
}

export interface FleetWorkerSnapshot {
  workerId: string;
  taskId: string;
  title: string;
  engine: FleetTaskSpec["engine"];
  worktreePath: string;
  branchName?: string;
  dependsOn?: string[];
  blockedBy?: string[];
  modelId?: string;
  resolvedModelId?: string;
  dispatchMode?: FleetDispatchMode;
  raceGroupId?: string;
  status: FleetWorkerStatus;
  phase?: FleetWorkerPhase;
  reviewStatus?: FleetReviewStatus;
  revisionNumber?: number;
  viewMode: "chat" | "terminal";
  linkHealth: FleetLinkHealth;
  summary: string;
  changedFiles: string[];
  diffText: string;
  diffHash?: string;
  annotations: DiffLineAnnotation[];
  logs?: FleetWorkerLogEntry[];
  lastLogSeq?: number;
  updatedAt: string;
}

export interface FleetSessionSnapshot {
  fleetId: string;
  shareResults?: boolean;
  retryOf?: string;
  goal: string;
  repoRoot: string;
  dispatchMode?: FleetDispatchMode;
  workers: FleetWorkerSnapshot[];
  status: "planning" | "running" | "reviewing" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  parentSessionId?: string;
}

export interface DesignSystemPreset {
  id: string;
  name: string;
  summary: string;
  source: "builtin" | "workspace_file" | "custom";
  scope: string;
  version: string;
  markdown: string;
}

export type HarnessPhase =
  | "BRAINSTORMING"
  | "WRITING_PLANS"
  | "WORKTREE_SETUP"
  | "TDD_IMPLEMENTING"
  | "CODE_REVIEW"
  | "VERIFICATION_BEFORE_COMPLETION"
  | "COMPLETED";

export interface VerificationEvidence {
  command: string;
  passed: boolean;
  summary: string;
  capturedAt: string;
  exitCode: number;
  source: "tool-run" | "user-attested";
  taskRef: string;
  sessionId?: string;
  designDigest?: string;
  planDigest?: string;
}

export interface HarnessWorktreeRef {
  branchName: string;
  worktreePath?: string;
}

export interface HarnessHistoryEntry {
  phase: HarnessPhase;
  note: string;
  at: string;
}

export interface HarnessSessionState {
  sessionId: string;
  goal: string;
  workspaceRoot?: string;
  parentSessionId?: string;
  enabled: boolean;
  phase: HarnessPhase;
  designApproved: boolean;
  planApproved: boolean;
  worktreeReady: boolean;
  tddRedObserved: boolean;
  reviewPassed: boolean;
  designDigest: string | null;
  planDigest: string | null;
  worktreeRef: HarnessWorktreeRef | null;
  evidence: VerificationEvidence[];
  /** 保留旧版读取入口，与 evidence 最后一条同步。 */
  verificationEvidence: VerificationEvidence | null;
  history: HarnessHistoryEntry[];
  updatedAt: string;
  version: number;
}

export type DiagramCategory =
  | "architecture-layers"
  | "system-flow"
  | "timeline-horizontal"
  | "quadrant-matrix"
  | "comparison-split"
  | "funnel-pipeline"
  | "hub-and-spoke"
  | "sequence-lanes"
  | "decision-tree"
  | "roadmap-milestones";

export type EditorialDiagramCategory = DiagramCategory;

export interface DiagramBrandTokens {
  paper: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  seal: string;
  hairline: string;
}

export interface EditorialDiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  lane?: string;
  highlight?: boolean;
}

export interface EditorialDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface EditorialDiagramRequest {
  title: string;
  subtitle?: string;
  /** 保留 string 输入兼容性，在生成边界收窄为 DiagramCategory。 */
  diagramType: string;
  nodes: EditorialDiagramNode[];
  edges?: EditorialDiagramEdge[];
  tokens?: Partial<DiagramBrandTokens>;
  offlineSystemFonts?: boolean;
}

export interface EditorialDiagramOutput {
  diagramType: DiagramCategory;
  svg: string;
  standaloneHtml: string;
  contrastReport: {
    inkOnPaper: number;
    mutedOnPaper: number;
    accentOnPaper: number;
    wcagAaPassed: boolean;
    adjustments: string[];
  };
}
