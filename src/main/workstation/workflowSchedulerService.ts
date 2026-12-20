import { createHash, randomUUID } from "node:crypto";
import {
  realpathSync,
  statSync,
  watch as fsWatch,
} from "node:fs";
import {
  basename,
  isAbsolute,
  relative,
  resolve,
  sep,
  win32,
} from "node:path";

type MaybePromise<T> = T | Promise<T>;

export interface WorkflowStartupGate {
  databaseMigrated: boolean;
  vaultAvailable: boolean;
  permissionPolicyLoaded: boolean;
  toolsRegistered: boolean;
  automationEnabled: boolean;
  noUpgradeOrRecovery: boolean;
}

export type NodeType =
  | "approval_gate"
  | "script"
  | "gui_macro"
  | "agent_goal"
  | "skill_sop";

export interface SchedulerNode {
  id: string;
  title: string;
  type: NodeType;
  dependsOn?: string[];
  config: {
    approvalMessage?: string;
    runtime?: string;
    scriptPath?: string;
    scriptCode?: string;
    scriptArgs?: string[];
    timeoutMs?: number;
    guiTargetProcess?: string;
    guiGoal?: string;
    prompt?: string;
    skillId?: string;
    modelTier?: string;
  };
}

export interface SchedulerTrigger {
  type: string;
  expression?: string;
  timezone?: string;
  timeZone?: string;
  watchSubdir?: string;
  globSuffixes?: string[];
  debounceMs?: number;
}

export interface SchedulerWorkflow {
  id: string;
  name: string;
  enabled: boolean;
  workspaceRoot: string;
  updatedAt: string | number;
  outputSubdir?: string;
  defaultModelTier?: string;
  nodes: SchedulerNode[];
  triggers: SchedulerTrigger[];
}

export interface SafeArtifact {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface SchedulerRun {
  runId: string;
  workflowId: string;
  triggerSource: string;
  status:
    | "queued"
    | "running"
    | "awaiting_approval"
    | "completed"
    | "failed"
    | "aborted";
  startedAt: string;
  finishedAt?: string;
  summary?: string;
  error?: string;
  artifacts: SafeArtifact[];
}

export interface StepLog {
  runId: string;
  nodeId: string;
  nodeType: string;
  status: string;
  output: string;
  durationMs: number;
}

export interface ApprovalRequest {
  intent: string;
  policy: "always_confirm";
  payload: Record<string, unknown>;
  payloadHash: string;
}

export interface ApprovalPort {
  requestApproval(
    request: ApprovalRequest,
    signal: AbortSignal
  ): Promise<{
    approvalId: string;
    decision: "approved" | "rejected" | "cancelled";
  }>;

  runApprovedOperation<T>(
    request: ApprovalRequest & {
      approvalId: string;
      signal: AbortSignal;
    },
    operation: () => MaybePromise<T>
  ): Promise<T>;
}

export interface ExecutionResult {
  ok: boolean;
  code?: string;
  summary?: string;
  artifacts?: unknown[];
}

export interface AgentResult {
  state?: string;
  status?: string;
  code?: string;
  summary?: string;
  artifacts?: unknown[];
}

export interface WorkflowPersistenceAdapter {
  listEnabledWorkflows(): SchedulerWorkflow[];
  getWorkflowById(id: string): SchedulerWorkflow | null;

  createWorkflowRun(input: {
    runId: string;
    workflowId: string;
    triggerSource: string;
  }): unknown;

  claimWorkflowRun(input: {
    runId: string;
    workflowId: string;
    expectedWorkflowUpdatedAt: string | number;
    expectedWorkspaceRoot: string;
  }): unknown;

  closeQueuedWorkflowRun(
    runId: string,
    reason: string
  ): unknown;

  saveRun(run: SchedulerRun): MaybePromise<unknown>;

  appendStepLog(entry: StepLog): MaybePromise<unknown>;

  reserveCronMinute(
    workflowId: string,
    utcMinute: number
  ): boolean;
}

interface WatchHandle {
  on(event: "error", listener: (error: Error) => void): unknown;
  close(): void;
  unref?(): unknown;
}

export interface WorkflowSchedulerDeps {
  persistence: WorkflowPersistenceAdapter;
  gateProvider(): Partial<WorkflowStartupGate> | null;
  approvalService: ApprovalPort;

  toolRegistry: {
    invoke(
      name: "script.run" | "gui.executeGoal",
      args: Record<string, unknown>,
      context: {
        runId: string;
        nodeId: string;
        workspaceRoot: string;
        signal: AbortSignal;
      }
    ): Promise<ExecutionResult>;
  };

  runGoalWithSignal(
    options: {
      runId: string;
      goal: string;
      workspaceRoot: string;
      skillInstructions: string[];
      preferredTier?: string;
    },
    signal: AbortSignal
  ): Promise<AgentResult>;

  resolveSkillPrompt?(skillId: string): Promise<string | null>;

  isNodeAllowed?(type: NodeType): boolean;
  onRunUpdated?(record: SchedulerRun): void;

  onDiagnostic?(event: {
    code: string;
    workflowId?: string;
    runId?: string;
  }): void;

  now?(): number;

  watchFactory?(
    directory: string,
    callback: (
      event: string,
      filename: string | null
    ) => void
  ): WatchHandle;
}

const GATE_KEYS: readonly (keyof WorkflowStartupGate)[] = [
  "databaseMigrated",
  "vaultAvailable",
  "permissionPolicyLoaded",
  "toolsRegistered",
  "automationEnabled",
  "noUpgradeOrRecovery",
];

const NODE_TYPES = new Set<string>([
  "approval_gate",
  "script",
  "gui_macro",
  "agent_goal",
  "skill_sop",
]);

const DENIAL_CODES = new Set<string>([
  "APPROVAL_REJECTED",
  "APPROVAL_DENIED",
  "APPROVAL_CANCELLED",
  "USER_REJECTED",
  "USER_CANCELLED",
  "ABORTED",
  "CANCELLED",
]);

const PUBLIC_ERROR_CODES = new Set<string>([
  ...DENIAL_CODES,
  "NATIVE_MODEL_NOT_WIRED",
  "SKILL_NOT_AVAILABLE",
  "TOOL_UNAVAILABLE",
  "NODE_FAILED",
  "AGENT_FAILED",
  "INVALID_AGENT_RESULT",
  "INVALID_TOOL_RESULT",
  "INVALID_ARTIFACT",
  "ARTIFACT_LIMIT",
  "WORKFLOW_CHANGED",
  "WORKSPACE_CHANGED",
  "WORKFLOW_DISABLED",
  "GATE_REVOKED",
  "RUN_ABORTED",
  "STEP_LOG_WRITE_FAILED",
  "RUN_STATE_WRITE_FAILED",
  "APPROVAL_PROTOCOL_ERROR",
]);

export function isStartupGateOpen(
  gate: Partial<WorkflowStartupGate> | null | undefined
): gate is WorkflowStartupGate {
  return !!gate && GATE_KEYS.every((key) => gate[key] === true);
}

function fail(code: string): never {
  throw new Error(code);
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const value = error as {
      code?: unknown;
      message?: unknown;
      name?: unknown;
    };

    if (value.name === "AbortError") return "RUN_ABORTED";

    for (const code of [value.code, value.message]) {
      if (
        typeof code === "string" &&
        PUBLIC_ERROR_CODES.has(code)
      ) {
        return code;
      }
    }
  }

  return "NODE_FAILED";
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) fail("RUN_ABORTED");
}

function stableJson(value: unknown): string {
  if (value === null) return "null";

  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }

  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const record = value as Record<string, unknown>;

    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }

  return fail("INVALID_APPROVAL_PAYLOAD");
}

export function approvalPayloadHash(
  payload: Record<string, unknown>
): string {
  return createHash("sha256")
    .update(stableJson(payload))
    .digest("hex");
}

/**
 * 这是对既有统一审批服务的调用适配，不保存、不签发审批凭证。
 */
export async function runConfirmed<T>(
  approvalService: ApprovalPort,
  intent: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
  operation: () => MaybePromise<T>
): Promise<T> {
  throwIfAborted(signal);

  const payload = JSON.parse(stableJson(input)) as Record<
    string,
    unknown
  >;

  const request: ApprovalRequest = {
    intent,
    policy: "always_confirm",
    payload,
    payloadHash: approvalPayloadHash(payload),
  };

  const decision = await approvalService.requestApproval(
    request,
    signal
  );

  throwIfAborted(signal);

  if (decision?.decision !== "approved") {
    fail("APPROVAL_REJECTED");
  }

  if (
    typeof decision.approvalId !== "string" ||
    !/^tapr-[A-Za-z0-9_-]{1,180}$/.test(decision.approvalId)
  ) {
    fail("APPROVAL_PROTOCOL_ERROR");
  }

  if (approvalPayloadHash(payload) !== request.payloadHash) {
    fail("APPROVAL_PROTOCOL_ERROR");
  }

  let entered = false;

  const result = await approvalService.runApprovedOperation(
    {
      ...request,
      approvalId: decision.approvalId,
      signal,
    },
    async () => {
      if (entered) fail("APPROVAL_PROTOCOL_ERROR");

      entered = true;
      throwIfAborted(signal);

      if (approvalPayloadHash(payload) !== request.payloadHash) {
        fail("APPROVAL_PROTOCOL_ERROR");
      }

      return await operation();
    }
  );

  if (!entered) fail("APPROVAL_PROTOCOL_ERROR");

  return result;
}

export function topologicalSortNodes(
  nodes: SchedulerNode[]
): SchedulerNode[] {
  if (
    !Array.isArray(nodes) ||
    nodes.length === 0 ||
    nodes.length > 256
  ) {
    fail("INVALID_WORKFLOW_NODES");
  }

  const byId = new Map<string, SchedulerNode>();

  for (const node of nodes) {
    if (
      !node ||
      typeof node.id !== "string" ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(node.id) ||
      typeof node.title !== "string" ||
      node.title.length > 512 ||
      !NODE_TYPES.has(node.type) ||
      !node.config ||
      typeof node.config !== "object" ||
      Array.isArray(node.config) ||
      byId.has(node.id)
    ) {
      fail("INVALID_WORKFLOW_NODE");
    }

    if (
      node.dependsOn !== undefined &&
      !Array.isArray(node.dependsOn)
    ) {
      fail("INVALID_DEPENDENCY");
    }

    byId.set(node.id, node);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const result: SchedulerNode[] = [];

  function visit(node: SchedulerNode): void {
    if (visited.has(node.id)) return;
    if (visiting.has(node.id)) fail("WORKFLOW_CYCLE");

    visiting.add(node.id);

    for (const id of node.dependsOn ?? []) {
      if (typeof id !== "string") fail("INVALID_DEPENDENCY");

      const dependency = byId.get(id);

      if (!dependency) fail("UNKNOWN_DEPENDENCY");

      visit(dependency);
    }

    visiting.delete(node.id);
    visited.add(node.id);
    result.push(node);
  }

  for (const node of nodes) visit(node);

  return result;
}

function canonicalDirectory(path: string): string {
  if (
    typeof path !== "string" ||
    !isAbsolute(path) ||
    path.includes("\0")
  ) {
    fail("INVALID_WORKSPACE");
  }

  const real = realpathSync.native(path);

  if (!statSync(real).isDirectory()) {
    fail("INVALID_WORKSPACE");
  }

  return real;
}

function lockPath(path: string): string {
  return process.platform === "win32"
    ? path.toLowerCase()
    : path;
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);

  return (
    rel === "" ||
    (
      !isAbsolute(rel) &&
      rel !== ".." &&
      !rel.startsWith(`..${sep}`)
    )
  );
}

export function workspacesOverlap(
  first: string,
  second: string
): boolean {
  const a = lockPath(canonicalDirectory(first));
  const b = lockPath(canonicalDirectory(second));

  return inside(a, b) || inside(b, a);
}

function validArtifact(
  value: unknown,
  workspaceRoot: string
): SafeArtifact {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    fail("INVALID_ARTIFACT");
  }

  const raw = (value as { path?: unknown }).path;

  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    raw.length > 4096 ||
    raw.includes("\0")
  ) {
    fail("INVALID_ARTIFACT");
  }

  const candidate = resolve(workspaceRoot, raw);

  if (!inside(workspaceRoot, candidate)) {
    fail("INVALID_ARTIFACT");
  }

  let actual: string;
  let info: ReturnType<typeof statSync>;

  try {
    actual = realpathSync.native(candidate);
    info = statSync(actual);
  } catch {
    return fail("INVALID_ARTIFACT");
  }

  if (!inside(workspaceRoot, actual) || !info.isFile()) {
    fail("INVALID_ARTIFACT");
  }

  return {
    name: basename(actual).slice(0, 255),
    path: actual,
    sizeBytes: Number(info.size),
  };
}

function parseCronField(
  source: string,
  min: number,
  max: number
): Set<number> {
  if (!source || source.length > 256) {
    fail("INVALID_CRON_FIELD");
  }

  const result = new Set<number>();

  for (const item of source.split(",")) {
    const match = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(
      item
    );

    if (!match) fail("INVALID_CRON_FIELD");

    const range = match[1]!;
    const stepText = match[2];

    if (
      stepText !== undefined &&
      range !== "*" &&
      !range.includes("-")
    ) {
      fail("INVALID_CRON_STEP");
    }

    const step = stepText === undefined ? 1 : Number(stepText);

    if (
      !Number.isInteger(step) ||
      step < 1 ||
      step > max - min + 1
    ) {
      fail("INVALID_CRON_STEP");
    }

    let start = min;
    let end = max;

    if (range !== "*") {
      const parts = range.split("-");

      start = Number(parts[0]);
      end = parts.length === 1 ? start : Number(parts[1]);
    }

    if (start < min || end > max || start > end) {
      fail("INVALID_CRON_RANGE");
    }

    for (let n = start; n <= end; n += step) {
      result.add(n);
    }
  }

  if (result.size === 0) fail("INVALID_CRON_FIELD");

  return result;
}

export type CronMatcher = (date: Date) => boolean;

export function compileCronExpression(
  expression: string,
  timeZone?: string
): CronMatcher {
  if (
    typeof expression !== "string" ||
    expression.length > 1024
  ) {
    fail("INVALID_CRON");
  }

  const parts = expression.trim().split(/\s+/);

  if (parts.length !== 5) fail("INVALID_CRON");

  const fields = [
    parseCronField(parts[0]!, 0, 59),
    parseCronField(parts[1]!, 0, 23),
    parseCronField(parts[2]!, 1, 31),
    parseCronField(parts[3]!, 1, 12),
    parseCronField(parts[4]!, 0, 6),
  ];

  let formatter: Intl.DateTimeFormat | undefined;

  if (timeZone !== undefined && timeZone !== "local") {
    if (
      typeof timeZone !== "string" ||
      !timeZone ||
      timeZone.length > 100
    ) {
      fail("INVALID_TIMEZONE");
    }

    formatter = new Intl.DateTimeFormat(
      "en-US-u-ca-gregory-nu-latn",
      {
        timeZone,
        minute: "2-digit",
        hour: "2-digit",
        day: "2-digit",
        month: "2-digit",
        weekday: "short",
        hourCycle: "h23",
      }
    );
  }

  return (date: Date): boolean => {
    if (!Number.isFinite(date.getTime())) return false;

    let values: number[];

    if (!formatter) {
      values = [
        date.getMinutes(),
        date.getHours(),
        date.getDate(),
        date.getMonth() + 1,
        date.getDay(),
      ];
    } else {
      const partsByType: Record<string, string> = {};

      for (const part of formatter.formatToParts(date)) {
        partsByType[part.type] = part.value;
      }

      values = [
        Number(partsByType.minute),
        Number(partsByType.hour),
        Number(partsByType.day),
        Number(partsByType.month),
        ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
          .indexOf(partsByType.weekday ?? ""),
      ];
    }

    return fields.every(
      (allowed, index) => allowed.has(values[index]!)
    );
  };
}

export function matchesCronExpression(
  expression: string,
  date: Date,
  timeZone?: string
): boolean {
  try {
    return compileCronExpression(expression, timeZone)(date);
  } catch {
    return false;
  }
}

interface CronRegistration {
  workflow: SchedulerWorkflow;
  matches: CronMatcher;
}

interface ActiveRun {
  controller: AbortController;
  workspace: string;
}

interface ScheduledBinding {
  epoch: number;
  updatedAt: string | number;
  workspaceRoot: string;
}

function normalizeSuffixes(
  input: string[] | undefined
): string[] {
  if (input === undefined) return [];

  if (!Array.isArray(input) || input.length > 100) {
    fail("INVALID_WATCH_SUFFIX");
  }

  return Array.from(new Set(input.map((item) => {
    if (typeof item !== "string") fail("INVALID_WATCH_SUFFIX");

    let suffix = item.trim().toLowerCase();

    if (suffix.startsWith("*.")) suffix = suffix.slice(1);
    if (!suffix.startsWith(".")) suffix = `.${suffix}`;

    if (!/^\.[a-z0-9][a-z0-9._+-]{0,63}$/.test(suffix)) {
      fail("INVALID_WATCH_SUFFIX");
    }

    return suffix;
  })));
}

function validateWatchPath(root: string, subdir: string): string {
  if (
    typeof subdir !== "string" ||
    subdir.length > 1024 ||
    subdir.includes("\0") ||
    isAbsolute(subdir) ||
    win32.isAbsolute(subdir) ||
    /^[A-Za-z]:/.test(subdir) ||
    subdir.split(/[\\/]/).includes("..")
  ) {
    fail("WATCH_DIRECTORY_ESCAPE");
  }

  const requested = resolve(root, subdir || ".");

  if (!inside(root, requested)) fail("WATCH_DIRECTORY_ESCAPE");

  const actual = canonicalDirectory(requested);

  if (!inside(root, actual)) fail("WATCH_DIRECTORY_ESCAPE");

  return actual;
}

function versionPresent(value: unknown): boolean {
  return (
    (typeof value === "string" && value.length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function isClaimed(value: unknown): boolean {
  return (
    value === true ||
    (
      typeof value === "object" &&
      value !== null &&
      (value as { claimed?: unknown }).claimed === true
    )
  );
}

function runCopy(run: SchedulerRun): SchedulerRun {
  return {
    ...run,
    artifacts: run.artifacts.map((artifact) => ({ ...artifact })),
  };
}

export class WorkflowSchedulerService {
  private ready = false;
  private disposed = false;
  private starting = false;
  private stopping = false;

  private epoch = 0;
  private runGeneration = 0;

  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly active = new Map<string, ActiveRun>();
  private readonly watchers = new Map<WatchHandle, () => void>();
  private readonly cron: CronRegistration[] = [];

  private readonly idleWaiters = new Set<() => void>();
  private readonly persistenceFaults = new Set<string>();

  private lastTickMinute: number | null = null;
  private reason = "NOT_STARTED";

  constructor(private readonly deps: WorkflowSchedulerDeps) {}

  get isAutomationReady(): boolean {
    return this.ready && !this.disposed;
  }

  get pauseReason(): string {
    return this.reason;
  }

  activeRunIds(): string[] {
    return Array.from(this.active.keys());
  }

  unresolvedRunIds(): string[] {
    return Array.from(this.persistenceFaults);
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private diagnostic(
    code: string,
    workflowId?: string,
    runId?: string
  ): void {
    try {
      this.deps.onDiagnostic?.({ code, workflowId, runId });
    } catch {
      // 诊断回调不能改变执行或持久化结果。
    }
  }

  private publish(record: SchedulerRun): void {
    try {
      this.deps.onRunUpdated?.(runCopy(record));
    } catch {
      this.diagnostic(
        "RUN_NOTIFICATION_FAILED",
        record.workflowId,
        record.runId
      );
    }
  }

  private gateOpen(): boolean {
    try {
      return isStartupGateOpen(this.deps.gateProvider());
    } catch {
      return false;
    }
  }

  private assertReady(): void {
    if (!this.ready || this.disposed) {
      fail("AUTOMATION_NOT_READY");
    }

    if (!this.gateOpen()) {
      this.pause("GATE_REVOKED");
      fail("GATE_REVOKED");
    }
  }

  private current(epoch: number): boolean {
    return (
      !this.disposed &&
      this.ready &&
      this.epoch === epoch
    );
  }

  hydrateAndStart(
    gate?: Partial<WorkflowStartupGate> | null
  ): boolean {
    if (this.disposed) return false;

    if (
      !isStartupGateOpen(gate) ||
      !this.gateOpen() ||
      this.persistenceFaults.size > 0
    ) {
      this.pause("STARTUP_GATE_CLOSED");
      return false;
    }

    if (this.ready) return true;
    if (this.starting || this.stopping) return false;

    return this.register();
  }

  /**
   * CRUD 后重建触发器，不释放运行锁，不自动取消无关的活动工作流。
   * 正在运行的工作流会在下一安全边界复检版本和 enabled。
   */
  refreshRegistrations(): boolean {
    if (!this.ready || this.disposed || this.starting) {
      return false;
    }

    if (!this.gateOpen()) {
      this.pause("GATE_REVOKED");
      return false;
    }

    this.ready = false;
    ++this.epoch;
    this.stopRegistrations();

    return this.register();
  }

  private register(): boolean {
    this.starting = true;

    const epoch = ++this.epoch;

    try {
      const workflows =
        this.deps.persistence.listEnabledWorkflows();

      if (!Array.isArray(workflows)) {
        fail("INVALID_WORKFLOW_LIST");
      }

      for (const original of workflows) {
        if (this.disposed || epoch !== this.epoch) {
          return false;
        }

        const workflow = structuredClone(original);

        if (workflow.enabled !== true) continue;

        if (
          !versionPresent(workflow.updatedAt) ||
          !Array.isArray(workflow.triggers)
        ) {
          this.diagnostic("INVALID_WORKFLOW", workflow.id);
          continue;
        }

        for (const trigger of workflow.triggers) {
          if (trigger.type === "cron") {
            try {
              if (
                trigger.timeZone !== undefined &&
                trigger.timezone !== undefined &&
                trigger.timeZone !== trigger.timezone
              ) {
                fail("INVALID_TIMEZONE");
              }

              this.cron.push({
                workflow,
                matches: compileCronExpression(
                  trigger.expression ?? "",
                  trigger.timeZone ?? trigger.timezone
                ),
              });
            } catch {
              this.diagnostic("INVALID_CRON", workflow.id);
            }
          }

          if (trigger.type === "file_watch") {
            this.registerWatcher(workflow, trigger, epoch);
          }
        }
      }

      if (
        this.disposed ||
        this.epoch !== epoch ||
        !this.gateOpen()
      ) {
        this.pause("REGISTRATION_REVOKED");
        return false;
      }

      this.timer = setInterval(() => {
        if (!this.current(epoch)) return;

        try {
          this.tickCron();
        } catch {
          if (this.current(epoch)) {
            this.pause("CRON_TICK_FAILED");
          }
        }
      }, 15_000);

      this.timer.unref?.();

      this.ready = true;
      this.reason = "";

      return true;
    } catch {
      this.pause("REGISTRATION_FAILED");
      this.diagnostic("REGISTRATION_FAILED");

      return false;
    } finally {
      this.starting = false;
    }
  }

  private stopRegistrations(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }

    this.cron.length = 0;

    const registrations = Array.from(this.watchers.entries());

    this.watchers.clear();

    for (const [watcher, cleanup] of registrations) {
      cleanup();

      try {
        watcher.close();
      } catch {
        try {
          watcher.unref?.();
        } catch {
          // 代次及 closed 守卫已经生效。
        }
      }
    }
  }

  pause(reason = "PAUSED"): void {
    this.ready = false;
    this.reason = reason.slice(0, 128);

    ++this.epoch;
    ++this.runGeneration;

    if (this.stopping) return;

    this.stopping = true;

    try {
      this.stopRegistrations();

      for (const { controller } of this.active.values()) {
        if (!controller.signal.aborted) {
          controller.abort(new Error("RUN_ABORTED"));
        }
      }
    } finally {
      this.stopping = false;
    }
  }

  dispose(): void {
    if (this.disposed) return;

    this.disposed = true;
    this.pause("DISPOSED");
  }

  abortWorkflowRun(runId: string): boolean {
    const run = this.active.get(runId);

    if (!run) return false;

    if (!run.controller.signal.aborted) {
      run.controller.abort(new Error("RUN_ABORTED"));
    }

    return true;
  }

  whenIdle(): Promise<void> {
    if (this.active.size === 0) {
      return Promise.resolve();
    }

    return new Promise<void>((resolveIdle) => {
      this.idleWaiters.add(resolveIdle);
    });
  }

  private release(runId: string): void {
    this.active.delete(runId);

    if (this.active.size !== 0) return;

    const waiters = Array.from(this.idleWaiters);

    this.idleWaiters.clear();

    for (const resolveIdle of waiters) resolveIdle();
  }

  private persistenceFailure(
    runId: string,
    workflowId: string,
    code: string
  ): never {
    this.persistenceFaults.add(runId);
    this.diagnostic(code, workflowId, runId);
    this.pause(code);

    return fail(`${code}:${runId}`);
  }

  private async save(record: SchedulerRun): Promise<void> {
    const saved = await this.deps.persistence.saveRun(
      runCopy(record)
    );

    if (saved === false) fail("RUN_STATE_WRITE_FAILED");
  }

  private async log(entry: StepLog): Promise<void> {
    try {
      const result =
        await this.deps.persistence.appendStepLog(entry);

      if (result === false) fail("STEP_LOG_WRITE_FAILED");
    } catch {
      fail("STEP_LOG_WRITE_FAILED");
    }
  }

  private assertBinding(
    workflow: SchedulerWorkflow,
    realRoot: string
  ): void {
    const current =
      this.deps.persistence.getWorkflowById(workflow.id);

    if (!current || current.enabled !== true) {
      fail("WORKFLOW_DISABLED");
    }

    if (
      current.updatedAt !== workflow.updatedAt ||
      current.workspaceRoot !== workflow.workspaceRoot
    ) {
      fail("WORKFLOW_CHANGED");
    }

    if (
      lockPath(canonicalDirectory(current.workspaceRoot)) !==
      lockPath(realRoot)
    ) {
      fail("WORKSPACE_CHANGED");
    }
  }

  private addArtifacts(
    record: SchedulerRun,
    artifacts: unknown,
    root: string
  ): void {
    if (artifacts === undefined) return;

    if (!Array.isArray(artifacts)) {
      fail("INVALID_ARTIFACT");
    }

    if (artifacts.length + record.artifacts.length > 128) {
      fail("ARTIFACT_LIMIT");
    }

    const validated = artifacts.map((item) =>
      validArtifact(item, root)
    );

    const seen = new Set(
      record.artifacts.map((artifact) => lockPath(artifact.path))
    );

    for (const artifact of validated) {
      const path = lockPath(artifact.path);

      if (!seen.has(path)) {
        record.artifacts.push(artifact);
        seen.add(path);
      }
    }
  }

  async triggerWorkflow(
    workflowId: string,
    triggerSource: string,
    runtimeInput = "",
    triggerKey?: string
  ): Promise<SchedulerRun> {
    return this.execute(
      workflowId,
      triggerSource,
      runtimeInput,
      triggerKey
    );
  }

  private async execute(
    workflowId: string,
    triggerSource: string,
    runtimeInput: string,
    triggerKey?: string,
    scheduled?: ScheduledBinding
  ): Promise<SchedulerRun> {
    this.assertReady();

    if (
      typeof workflowId !== "string" ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(workflowId) ||
      !["manual", "cron", "file_watch", "im"].includes(
        triggerSource
      ) ||
      typeof runtimeInput !== "string" ||
      runtimeInput.length > 16_384 ||
      (
        triggerKey !== undefined &&
        (
          typeof triggerKey !== "string" ||
          triggerKey.length > 256
        )
      )
    ) {
      fail("INVALID_TRIGGER");
    }

    const existing =
      this.deps.persistence.getWorkflowById(workflowId);

    if (!existing || existing.enabled !== true) {
      fail("WORKFLOW_DISABLED");
    }

    const workflow = structuredClone(existing);

    if (
      workflow.id !== workflowId ||
      !versionPresent(workflow.updatedAt)
    ) {
      fail("INVALID_WORKFLOW");
    }

    if (
      scheduled &&
      (
        !this.current(scheduled.epoch) ||
        scheduled.updatedAt !== workflow.updatedAt ||
        scheduled.workspaceRoot !== workflow.workspaceRoot
      )
    ) {
      fail("STALE_TRIGGER");
    }

    const ordered = topologicalSortNodes(workflow.nodes);
    const root = canonicalDirectory(workflow.workspaceRoot);
    const lock = lockPath(root);

    for (const active of this.active.values()) {
      if (
        inside(active.workspace, lock) ||
        inside(lock, active.workspace)
      ) {
        fail("WORKSPACE_BUSY");
      }
    }

    this.assertReady();

    const generation = this.runGeneration;
    const controller = new AbortController();
    const signal = controller.signal;
    const runId = `wfr_${randomUUID()}`;

    const record: SchedulerRun = {
      runId,
      workflowId,
      triggerSource,
      status: "queued",
      startedAt: new Date(this.now()).toISOString(),
      artifacts: [],
    };

    this.active.set(runId, {
      controller,
      workspace: lock,
    });

    const assertActive = (): void => {
      throwIfAborted(signal);

      if (
        generation !== this.runGeneration ||
        this.disposed
      ) {
        fail("RUN_ABORTED");
      }

      if (!this.gateOpen()) {
        this.pause("GATE_REVOKED");
        fail("GATE_REVOKED");
      }

      this.assertBinding(workflow, root);
      throwIfAborted(signal);
    };

    let created = false;
    let claimed = false;
    let completed = 0;

    const prior: string[] = [];

    try {
      try {
        assertActive();

        const creation =
          this.deps.persistence.createWorkflowRun({
            runId,
            workflowId,
            triggerSource,
          });

        if (creation === false) fail("RUN_CREATE_FAILED");

        created = true;

        assertActive();

        const claim =
          this.deps.persistence.claimWorkflowRun({
            runId,
            workflowId,
            expectedWorkflowUpdatedAt: workflow.updatedAt,
            expectedWorkspaceRoot: workflow.workspaceRoot,
          });

        if (!isClaimed(claim)) fail("RUN_CLAIM_REJECTED");

        claimed = true;
      } catch (error) {
        if (created && !claimed) {
          try {
            const closed =
              this.deps.persistence.closeQueuedWorkflowRun(
                runId,
                "RUN_CLAIM_REJECTED"
              );

            if (
              closed === false ||
              (
                typeof closed === "object" &&
                closed !== null &&
                (closed as { status?: unknown }).status === "queued"
              )
            ) {
              fail("QUEUED_CLOSE_FAILED");
            }
          } catch {
            this.persistenceFailure(
              runId,
              workflowId,
              "QUEUED_CLOSE_FAILED"
            );
          }
        }

        throw error;
      }

      record.status = "running";
      this.publish(record);

      try {
        for (const node of ordered) {
          assertActive();

          const started = this.now();

          let stepStatus = "failed";
          let output = "NODE_FAILED";

          try {
            if (
              this.deps.isNodeAllowed &&
              this.deps.isNodeAllowed(node.type) !== true
            ) {
              fail("TOOL_UNAVAILABLE");
            }

            const config = node.config;

            if (node.type === "approval_gate") {
              record.status = "awaiting_approval";

              await this.save(record);
              this.publish(record);
              assertActive();

              await runConfirmed(
                this.deps.approvalService,
                "workflow.approvalGate",
                {
                  runId,
                  workflowId,
                  nodeId: node.id,
                  workflowName: workflow.name.slice(0, 256),
                  workflowUpdatedAt: workflow.updatedAt,
                  workspaceRoot: root,
                  nodeTitle: node.title.slice(0, 256),
                  message: (
                    config.approvalMessage ??
                    "确认继续执行当前工作流？"
                  ).slice(0, 2000),
                },
                signal,
                () => {
                  assertActive();
                }
              );

              assertActive();

              record.status = "running";

              await this.save(record);
              this.publish(record);

              stepStatus = "approved";
              output = "APPROVED";
            } else if (
              node.type === "script" ||
              node.type === "gui_macro"
            ) {
              const script = node.type === "script";

              const args: Record<string, unknown> = script
                ? {
                    workspaceRoot: root,
                    outputSubdir: workflow.outputSubdir,
                    runtime: config.runtime ?? "python",
                    scriptPath: config.scriptPath,
                    inlineCode: config.scriptCode,
                    args: config.scriptArgs,
                    timeoutMs: config.timeoutMs,
                  }
                : {
                    workspaceRoot: root,
                    targetProcess: config.guiTargetProcess,
                    goal: [
                      config.guiGoal ?? node.title,
                      runtimeInput
                        ? `[触发输入]\n${runtimeInput}`
                        : "",
                    ].filter(Boolean).join("\n"),
                  };

              assertActive();

              const result =
                await this.deps.toolRegistry.invoke(
                  script ? "script.run" : "gui.executeGoal",
                  args,
                  {
                    runId,
                    nodeId: node.id,
                    workspaceRoot: root,
                    signal,
                  }
                );

              assertActive();

              if (!result || typeof result.ok !== "boolean") {
                fail("INVALID_TOOL_RESULT");
              }

              if (!result.ok) {
                fail(
                  typeof result.code === "string" &&
                  PUBLIC_ERROR_CODES.has(result.code)
                    ? result.code
                    : "NODE_FAILED"
                );
              }

              this.addArtifacts(record, result.artifacts, root);

              stepStatus = "completed";
              output = script
                ? "SCRIPT_COMPLETED"
                : "GUI_COMPLETED";
            } else {
              const skillInstructions: string[] = [];

              if (node.type === "skill_sop") {
                if (
                  !config.skillId ||
                  !this.deps.resolveSkillPrompt
                ) {
                  fail("SKILL_NOT_AVAILABLE");
                }

                const body =
                  await this.deps.resolveSkillPrompt(
                    config.skillId
                  );

                assertActive();

                if (
                  typeof body !== "string" ||
                  !body.trim() ||
                  body.length > 100_000
                ) {
                  fail("SKILL_NOT_AVAILABLE");
                }

                skillInstructions.push(body);
              }

              const goal = [
                config.prompt ?? node.title,
                runtimeInput
                  ? `[触发输入]\n${runtimeInput}`
                  : "",
                prior.length
                  ? `[前置步骤状态]\n${prior.join("\n")}`
                  : "",
              ].filter(Boolean).join("\n");

              assertActive();

              const result =
                await this.deps.runGoalWithSignal(
                  {
                    runId: `wfc_${randomUUID()}`,
                    goal,
                    workspaceRoot: root,
                    skillInstructions,
                    preferredTier:
                      config.modelTier ??
                      workflow.defaultModelTier,
                  },
                  signal
                );

              assertActive();

              const state = String(
                result?.state ?? result?.status ?? ""
              ).toUpperCase();

              if (
                state === "ABORTED" ||
                state === "CANCELLED"
              ) {
                fail("RUN_ABORTED");
              }

              if (
                state !== "COMPLETED" &&
                state !== "SUCCEEDED"
              ) {
                if (result?.code === "NATIVE_MODEL_NOT_WIRED") {
                  fail("NATIVE_MODEL_NOT_WIRED");
                }

                fail(state ? "AGENT_FAILED" : "INVALID_AGENT_RESULT");
              }

              this.addArtifacts(record, result.artifacts, root);

              stepStatus = "completed";
              output = "AGENT_COMPLETED";
            }

            assertActive();
          } catch (error) {
            const code = errorCode(error);

            output = code;

            stepStatus = DENIAL_CODES.has(code)
              ? "rejected"
              : (
                  signal.aborted ||
                  code === "RUN_ABORTED" ||
                  code === "GATE_REVOKED"
                )
                ? "aborted"
                : "failed";

            throw error;
          } finally {
            await this.log({
              runId,
              nodeId: node.id,
              nodeType: node.type,
              status: stepStatus,
              output,
              durationMs: Math.max(0, this.now() - started),
            });
          }

          assertActive();

          ++completed;

          // 不把脚本 stdout、令牌或 GUI 原始响应回灌模型。
          prior.push(`${node.id}: ${output}`);
        }

        assertActive();

        record.status = "completed";
      } catch (error) {
        const code = errorCode(error);

        const aborted =
          signal.aborted ||
          generation !== this.runGeneration ||
          DENIAL_CODES.has(code) ||
          code === "RUN_ABORTED" ||
          code === "GATE_REVOKED";

        record.status = aborted ? "aborted" : "failed";
        record.error = code;
      }

      record.finishedAt = new Date(this.now()).toISOString();

      record.summary =
        `状态 ${record.status}；` +
        `完成 ${completed}/${ordered.length} 个节点；` +
        `产物 ${record.artifacts.length} 个`;

      try {
        await this.save(record);
      } catch {
        this.persistenceFailure(
          runId,
          workflowId,
          "TERMINAL_WRITE_FAILED"
        );
      }

      // 必须在终态持久化成功之后才发布完成事件。
      this.publish(record);

      return runCopy(record);
    } finally {
      this.release(runId);
    }
  }

  private scheduledTrigger(
    workflow: SchedulerWorkflow,
    epoch: number,
    source: "cron" | "file_watch",
    input: string,
    triggerKey: string
  ): void {
    if (!this.current(epoch)) return;

    void this.execute(
      workflow.id,
      source,
      input,
      triggerKey,
      {
        epoch,
        updatedAt: workflow.updatedAt,
        workspaceRoot: workflow.workspaceRoot,
      }
    ).catch(() => {
      this.diagnostic("AUTOMATIC_TRIGGER_REJECTED", workflow.id);
    });
  }

  /**
   * 仅匹配当前分钟，不遍历停机或休眠期间的分钟。
   */
  tickCron(): void {
    if (!this.ready || this.disposed) return;

    this.assertReady();

    const epoch = this.epoch;
    const now = this.now();
    const minute = Math.floor(now / 60_000);

    if (!Number.isSafeInteger(minute)) {
      fail("INVALID_CLOCK");
    }

    if (this.lastTickMinute === minute) return;

    this.lastTickMinute = minute;

    const date = new Date(now);
    const matched = new Set<string>();

    for (const registration of this.cron) {
      if (!this.current(epoch)) return;

      const { workflow, matches } = registration;

      if (
        matched.has(workflow.id) ||
        !matches(date)
      ) {
        continue;
      }

      matched.add(workflow.id);

      const current =
        this.deps.persistence.getWorkflowById(workflow.id);

      if (
        !current ||
        current.enabled !== true ||
        current.updatedAt !== workflow.updatedAt ||
        current.workspaceRoot !== workflow.workspaceRoot
      ) {
        this.diagnostic("STALE_CRON_REGISTRATION", workflow.id);
        continue;
      }

      this.assertReady();

      let reserved: boolean;

      try {
        reserved =
          this.deps.persistence.reserveCronMinute(
            workflow.id,
            minute
          );
      } catch {
        this.pause("CRON_PERSISTENCE_FAILED");
        throw new Error("CRON_PERSISTENCE_FAILED");
      }

      if (reserved !== true) continue;

      this.scheduledTrigger(
        workflow,
        epoch,
        "cron",
        "",
        `cron:${minute}`
      );
    }
  }

  private registerWatcher(
    workflow: SchedulerWorkflow,
    trigger: SchedulerTrigger,
    epoch: number
  ): void {
    const root = canonicalDirectory(workflow.workspaceRoot);
    const subdir = trigger.watchSubdir ?? ".";
    const directory = validateWatchPath(root, subdir);

    const suffixes = normalizeSuffixes(trigger.globSuffixes);

    const debounceMs = trigger.debounceMs ?? 2500;

    if (
      !Number.isInteger(debounceMs) ||
      debounceMs < 10 ||
      debounceMs > 300_000
    ) {
      fail("INVALID_DEBOUNCE");
    }

    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const pending = new Set<string>();

    const cleanup = (): void => {
      closed = true;

      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }

      pending.clear();
    };

    const callback = (
      _event: string,
      filename: string | null
    ): void => {
      if (
        closed ||
        !this.current(epoch) ||
        typeof filename !== "string" ||
        !filename ||
        filename.length > 255 ||
        filename.includes("\0") ||
        /[\\/]/.test(filename) ||
        filename === "." ||
        filename === ".."
      ) {
        return;
      }

      if (
        suffixes.length > 0 &&
        !suffixes.some((suffix) =>
          filename.toLowerCase().endsWith(suffix)
        )
      ) {
        return;
      }

      if (pending.size < 64) pending.add(filename);

      if (timer !== null) clearTimeout(timer);

      timer = setTimeout(() => {
        timer = null;

        if (closed || !this.current(epoch)) {
          pending.clear();
          return;
        }

        const batch = Array.from(pending);
        pending.clear();

        if (!batch.length) return;

        try {
          const actualRoot =
            canonicalDirectory(workflow.workspaceRoot);

          if (
            lockPath(actualRoot) !== lockPath(root) ||
            lockPath(validateWatchPath(actualRoot, subdir)) !==
              lockPath(directory)
          ) {
            fail("WATCH_DIRECTORY_CHANGED");
          }

          this.assertReady();

          this.scheduledTrigger(
            workflow,
            epoch,
            "file_watch",
            `变更文件名：${JSON.stringify(batch)}`.slice(0, 16_384),
            `watch:${this.now()}`
          );
        } catch {
          if (this.current(epoch)) {
            this.pause("WATCH_DIRECTORY_CHANGED");
          }
        }
      }, debounceMs);

      timer.unref?.();
    };

    let watcher: WatchHandle;

    if (this.deps.watchFactory) {
      watcher = this.deps.watchFactory(directory, callback);
    } else {
      watcher = fsWatch(directory, (event, filename) => {
        callback(
          event,
          typeof filename === "string" ? filename : null
        );
      });
    }

    this.watchers.set(watcher, cleanup);

    watcher.on("error", () => {
      if (
        !closed &&
        epoch === this.epoch &&
        !this.disposed
      ) {
        this.diagnostic("WATCHER_ERROR", workflow.id);
        this.pause("WATCHER_ERROR");
      }
    });

    if (this.disposed || epoch !== this.epoch) {
      cleanup();
      this.watchers.delete(watcher);

      try {
        watcher.close();
      } catch {
        watcher.unref?.();
      }
    }
  }
}
