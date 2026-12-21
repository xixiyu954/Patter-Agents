/**
 * Patter · 淅语 v5.5 — Stage 6 + 7 renderer extension
 *
 * 接缝：构建期与 openUiSegmenter、stage5Panel 转译产物拼接为单一 ESM。
 * 宿主在 RichMessageBody 定义前实例化工厂，定义后包装原组件；
 * Panel 与 App、Stage5Panel 是 Fragment 兄弟节点，不替换应用根节点。
 *
 * 预算：不引入 React、样式框架、远程资源或原画；不新增 IPC channel。
 * 工作台最高 light，运行时 essential，隐藏时 suspended，减动时 static。
 * 历史消息只做声明式展示与受控的图表预览，不自动提交任何 OpenUI 动作。
 */

type HostElement67 = unknown;

interface ReactHost67 {
  useState<T>(
    initial: T
  ): [T, (value: T | ((previous: T) => T)) => void];

  useEffect(
    effect: () => void | (() => void),
    dependencies: readonly unknown[]
  ): void;

  useRef<T>(initial: T): { current: T };
}

interface HostBindings67 {
  React: ReactHost67;
  jsx: (
    type: unknown,
    props: Record<string, unknown>,
    key?: string
  ) => HostElement67;
  jsxs: (
    type: unknown,
    props: Record<string, unknown>,
    key?: string
  ) => HostElement67;
  Fragment: unknown;
}

/* 类型声明仅供本文件转译和类型检查，运行时使用同作用域的 segmenter。 */
declare interface MessageSegment {
  key: string;
  kind?: string;
  type?: string;
  content?: string;
  text?: string;
  raw?: string;
  body?: string;
  code?: string;
  source?: string;
  language?: string;
  lang?: string;
  closed?: boolean;
  directives?: OpenUiDirective[];
  [key: string]: unknown;
}

declare interface OpenUiDirective {
  component?: string;
  name?: string;
  type?: string;
  key?: string;
  props?: Record<string, unknown>;
  args?: unknown;
  [key: string]: unknown;
}

declare interface OpenUiAction {
  actionId: string;
  type: string;
  payload: unknown;
}

declare function segmentMessage(content: string): MessageSegment[];
declare function parseOpenUiStream(content: string): unknown;
declare function directiveToAction(
  directive: OpenUiDirective,
  segmentKey: string,
  occurrence: number
): OpenUiAction | null | undefined;

// 6.2.0 parts concatenated before this file by build-renderer-v55:
// openuiVendor.js (react-lang factory), openuiComponents.ts,
// licenses620.ts. Declared here, never imported.
declare function createOpenUiVendor620(hostReact: unknown, hostJsxRuntime: unknown): any;
declare function createPatterOpenUiLibrary(host: any, vendor: any): { library: any; componentNames: readonly string[] };
declare function patterOpenUiExampleDsl(): string;
declare function createLicenses620View(host: any, entries: any[]): any;
declare function createFeatureSwitches620View(host: any, input: any): any;

declare const OPENUI_COMPONENTS:
  | readonly string[]
  | ReadonlySet<string>
  | Record<string, unknown>;

declare const OPENUI_ACTION_TYPES:
  | readonly string[]
  | ReadonlySet<string>
  | Record<string, unknown>;

type Mode67 = "workbench" | "welcome" | "garden";
type Motion67 = "full" | "light" | "essential" | "static" | "suspended";
type Record67 = Record<string, unknown>;
type Style67 = Record<string, string | number | undefined>;

interface Capability67 {
  available: boolean;
  reason: string;
}

interface Visual67 {
  aiState: "idle" | "thinking" | "done";
  title: string;
  detail: string;
  phase: string;
  motion: string;
  runId: string | null;
  deliveryId: string | null;
}

interface Water67 {
  level: number | null;
  label: string;
  balanceUsd: number | null;
  baselineUsd: number | null;
  todayPaidCny: number;
  todayCalls: number;
}

interface Preset67 {
  id: string;
  name: string;
  summary: string;
  scope: string;
  version: string;
  source: string;
}

interface Evidence67 {
  command: string;
  passed: boolean;
  exitCode: number;
  source: string;
  summary: string;
  capturedAt: string | number;
}

interface Harness67 {
  sessionId: string;
  goal: string;
  phase: string;
  designApproved: boolean;
  planApproved: boolean;
  worktreeReady: boolean;
  tddRedObserved: boolean;
  reviewPassed: boolean;
  evidence: Evidence67[];
  history: Array<{ phase: string; note: string; at: string | number }>;
}

interface Annotation67 {
  id: string;
  filePath: string;
  lineNumber: number;
  comment: string;
  stale?: boolean;
}

interface Worker67 {
  workerId: string;
  taskId: string;
  title: string;
  engine: string;
  worktreePath: string;
  status: string;
  viewMode: string;
  linkHealth: string;
  summary: string;
  changedFiles: string[];
  diffText: string;
  annotations: Annotation67[];
  blockedBy?: string[];
}

interface FleetSession67 {
  fleetId: string;
  goal: string;
  repoRoot: string;
  status: string;
  workers: Worker67[];
}

interface FleetTask67 {
  id: string;
  title: string;
  prompt: string;
  engine: string;
  branchName?: string;
  dependsOn?: string[];
}

interface Collection67 {
  changedFiles: string[];
  diffStat: string;
  diffHash: string;
  candidateCommit: string;
}

interface DiagramNode67 {
  id: string;
  label: string;
  sublabel?: string;
  lane?: string;
  highlight?: boolean;
}

interface DiagramInput67 {
  title: string;
  subtitle?: string;
  diagramType: string;
  nodes: DiagramNode67[];
  edges?: Array<{ from: string; to: string; label?: string }>;
}

interface Diagram67 {
  diagramId: string;
  diagramType: string;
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

interface Status67 {
  enabled: boolean;
  flags: {
    designRegistry: boolean;
    engineeringHarness: boolean;
    agentFleet: boolean;
    openUiCards: boolean;
    editorialDiagrams: boolean;
    suzhouUi: boolean;
    unifiedApproval: boolean;
    workstationStudio: boolean;
  };
  capabilities: {
    design: Capability67;
    harness: Capability67;
    fleet: Capability67;
    openui: Capability67;
    diagram: Capability67;
    suzhou: Capability67;
  };
  design: { presets: Preset67[]; activePresetId: string | null };
  harness: Harness67 | null;
  fleet: {
    sessions: FleetSession67[];
    modelWired: boolean;
    terminalWired: false;
  };
  visual: Visual67;
  water: Water67;
  theme: { stored: string; effective: "suzhou" | "legacy"; migrationNote: string };
  diagramCategories: string[];
  openui: { actionTypes: string[]; executedCount: number; componentCount?: number };
  trilogy620?: {
    version: string;
    discipline: string;
    superpowersSkills: string[];
    diagramTypes: Array<{ id: string; label: string }>;
    diagramTypeCount: number;
    openStudioRequest: { tab: string; actionId: string; at: string } | null;
    migrationApplied: boolean;
  };
}

type HarnessAction67 =
  | "approveDesign"
  | "approvePlan"
  | "markWorktreeReady"
  | "recordTddRed"
  | "markReviewPassed"
  | "complete"
  | "disable";

type ReviewAction67 = "collect" | "attest" | "merge" | "discard";

interface EcosystemApi67 {
  status(): Promise<Status67>;
  designSetPreset(presetId: string | null): Promise<unknown>;
  designResolve(workspaceRoot: string): Promise<{
    preset: { id: string; name: string; source: string } | null;
    warning: string | null;
  }>;
  harnessInit(input: { goal: string; workspaceRoot?: string }): Promise<unknown>;
  harnessTransition(input: {
    action: HarnessAction67;
    note?: string;
    branchName?: string;
  }): Promise<unknown>;
  harnessEvidence(input: {
    command: string;
    exitCode: number;
    summary: string;
  }): Promise<unknown>;
  fleetLaunch(input: {
    goal: string;
    repoRoot: string;
    tasks: FleetTask67[];
  }): Promise<unknown>;
  fleetAbort(fleetId: string): Promise<unknown>;
  fleetAnnotate(input: {
    fleetId: string;
    workerId: string;
    filePath: string;
    lineNumber: number;
    comment: string;
  }): Promise<unknown>;
  fleetRevision(input: { fleetId: string; workerId: string }): Promise<unknown>;
  fleetViewMode(input: {
    fleetId: string;
    workerId: string;
    viewMode: string;
  }): Promise<unknown>;
  fleetReview(input: {
    fleetId: string;
    workerId: string;
    action: ReviewAction67;
  }): Promise<Collection67 | unknown>;
  openuiAction(input: OpenUiAction): Promise<{
    ok: boolean;
    duplicate?: boolean;
    summary: string;
  }>;
  diagramGenerate(input: DiagramInput67): Promise<Diagram67>;
  diagramExport(input: {
    diagramId: string;
    format: "svg" | "html" | "png";
  }): Promise<{ ok: boolean; path?: string }>;
  featuresGet(): Promise<{ flags: Record<string, boolean>; discipline: string; note: string }>;
  featuresSet(input: { flags?: Record<string, boolean>; discipline?: string }): Promise<{ flags: Record<string, boolean>; discipline: string; note: string; saved?: boolean }>;
  licensesGet(): Promise<{ entries: any[] }>;
  diagramEditorial(input: { html: string; typeId?: string; title?: string }): Promise<any>;
  onState(callback: () => void): () => void;
}

interface Availability67 {
  openui: boolean;
  diagram: boolean;
}

interface SectionProps67 {
  status: Status67;
  busy: boolean;
  run: (
    work: (api: EcosystemApi67) => Promise<unknown>,
    success?: string
  ) => void;
}

interface RichProps67 {
  content?: string;
  streaming?: boolean;
  [key: string]: unknown;
}

const sz67Colors = {
  surface: "var(--pt-surface, #f3f6f2)",
  panel: "var(--pt-panel, #ffffff)",
  ink: "var(--pt-text, #203e36)",
  muted: "var(--pt-text-secondary, #60736b)",
  line: "var(--pt-border, #d4e1da)",
  accent: "var(--pt-primary, #176b55)",
  water: "var(--sz-water, #589f93)",
  seal: "var(--sz-vermilion, #a9362b)",
  danger: "var(--pt-danger, #ac352f)",
};

const sz67Box: Style67 = {
  padding: 14,
  border: `1px solid ${sz67Colors.line}`,
  borderRadius: 16,
  marginBottom: 12,
  background: sz67Colors.panel,
  minWidth: 0,
  overflowWrap: "anywhere",
};

const sz67Row: Style67 = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 8,
  margin: "8px 0",
};

const sz67Muted: Style67 = {
  color: sz67Colors.muted,
  fontSize: 12,
  lineHeight: 1.7,
  overflowWrap: "anywhere",
};

const sz67Input: Style67 = {
  display: "block",
  boxSizing: "border-box",
  width: "100%",
  minWidth: 0,
  marginTop: 4,
  border: `1px solid ${sz67Colors.line}`,
  borderRadius: 9,
  padding: "8px 10px",
  color: sz67Colors.ink,
  background: sz67Colors.surface,
  font: "inherit",
  lineHeight: 1.5,
};

const sz67Pre: Style67 = {
  margin: "8px 0",
  padding: 12,
  maxHeight: 270,
  overflow: "auto",
  borderRadius: 10,
  background: sz67Colors.surface,
  border: `1px solid ${sz67Colors.line}`,
  color: sz67Colors.ink,
  whiteSpace: "pre",
  fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
  fontSize: 12,
  lineHeight: 1.65,
};

function sz67Api(): EcosystemApi67 | undefined {
  return (
    window as unknown as { patter?: { ecosystem?: EcosystemApi67 } }
  ).patter?.ecosystem;
}

function sz67Record(value: unknown): value is Record67 {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sz67Names(
  value: readonly string[] | ReadonlySet<string> | Record<string, unknown>
): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (value instanceof Set) {
    return Array.from(value).filter((item): item is string => typeof item === "string");
  }
  return Object.keys(value || {});
}

function sz67SafeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const code = message.match(
    /\b(?:(?:STAGE67|FLEET|HARNESS|DESIGN|OPENUI|DIAGRAM|APPROVAL)_[A-Z0-9_]+|NATIVE_MODEL_NOT_WIRED|WORKSPACE_BUSY|GATE_REVOKED|INVALID_[A-Z0-9_]+)\b/
  );
  return code
    ? `操作未完成：${code[0]}`
    : "操作未完成，请检查权限、运行状态与主进程审计记录。";
}

function sz67Text(value: unknown, fallback = "待同步"): string {
  if (typeof value !== "string" && typeof value !== "number") return fallback;
  const text = String(value).trim();
  if (!text) return fallback;
  return text.replace(/(\d+(?:[.,]\d+)?)\s*ms\b/gi, (_, number: string) => {
    const n = Number(number.replace(",", "."));
    return n < 100 ? "极速" : n < 500 ? "畅通" : "稳定";
  });
}

function sz67Notice(value: unknown, fallback = "暂不可用"): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const text = value.trim();
  const code = text.match(
    /\b(?:(?:STAGE67|FLEET|HARNESS|DESIGN|OPENUI|DIAGRAM|APPROVAL)_[A-Z0-9_]+|NATIVE_MODEL_NOT_WIRED)\b/
  );
  if (code) return code[0];
  if (
    /(?:[A-Za-z]:[\\/]|file:\/\/|(?:^|\s)\/(?:[^/\s]+\/)+|\n\s*at\s|Error:\s)/i.test(text)
  ) return fallback;
  return sz67Text(text.slice(0, 400), fallback);
}

const sz67StatusWords: Record<string, string> = {
  idle: "待命",
  thinking: "思考中",
  done: "已完成",
  queued: "等待中",
  pending: "待处理",
  starting: "启动中",
  preparing: "准备中",
  running: "运行中",
  active: "运行中",
  working: "工作中",
  streaming: "生成中",
  revising: "修订中",
  blocked: "依赖阻塞",
  waiting: "等待中",
  ready: "已就绪",
  reviewing: "审阅中",
  review: "待审阅",
  awaiting_review: "待审阅",
  awaiting_approval: "等待审批",
  approved: "已批准",
  rejected: "已拒绝",
  completed: "已完成",
  complete: "已完成",
  failed: "失败",
  aborted: "已中止",
  cancelled: "已取消",
  disabled: "已停用",
  merged: "已合并",
  discarded: "已丢弃",
  connected: "畅通",
  healthy: "畅通",
  excellent: "极速",
  good: "畅通",
  stable: "稳定",
  degraded: "连接受限",
  offline: "未连接",
  unknown: "待同步",
  diff: "差异",
  terminal: "终端",
  chat: "对话",
  summary: "摘要",
  design: "设计",
  plan: "计划",
  worktree: "工作树",
  tdd: "测试驱动",
  implementation: "实现",
  verification: "验证",
  delivery: "交付",
};

function sz67StatusWord(value: unknown): string {
  const text = sz67Text(value);
  const key = text.toLowerCase();
  return Object.prototype.hasOwnProperty.call(sz67StatusWords, key)
    ? sz67StatusWords[key]
    : text;
}

function sz67Available(
  status: Status67,
  kind: keyof Status67["capabilities"]
): boolean {
  const flag = {
    design: status.flags.designRegistry,
    harness: status.flags.engineeringHarness,
    fleet: status.flags.agentFleet,
    openui: status.flags.openUiCards,
    diagram: status.flags.editorialDiagrams,
    suzhou: status.flags.suzhouUi,
  }[kind];
  return Boolean(status.enabled && flag && status.capabilities[kind]?.available);
}

function sz67MotionLevel(
  mode: Mode67,
  visual: Visual67,
  reducedMotion: boolean,
  hidden: boolean,
  fleetRunning: boolean
): Motion67 {
  if (hidden) return "suspended";
  if (reducedMotion) return "static";
  // M02 修正：thinking 本身不降 essential（曾误杀赏园雨幕/分支环）；
  // 仅 Fleet 并发或后端显式 essential 才降级（DESIGN §8.2）。
  if (fleetRunning || /^essential$/i.test(visual.motion || "")) return "essential";
  return mode === "workbench" ? "light" : "full";
}

function sz67FleetRunning(sessions: FleetSession67[]): boolean {
  const running = /^(?:queued|starting|preparing|running|active|working|streaming|revising|executing|launching)$/i;
  return sessions.some(
    (session) =>
      running.test(session.status) ||
      session.workers.some((worker) => running.test(worker.status))
  );
}

/* 多条流式消息共享预算，卸载一条消息不会误解除其他消息的降级。 */
let sz67StreamingCount = 0;
const sz67StreamingListeners = new Set<(active: boolean) => void>();

function sz67ChangeStreaming(delta: number): void {
  const before = sz67StreamingCount > 0;
  sz67StreamingCount = Math.max(0, sz67StreamingCount + delta);
  const after = sz67StreamingCount > 0;
  if (before !== after) {
    sz67StreamingListeners.forEach((listener) => listener(after));
  }
}

const sz67Audio = {
  muted: true,
  context: null as AudioContext | null,
  active: new Set<OscillatorNode>(),
  rain: null as { source: AudioBufferSourceNode; gain: GainNode } | null,

  silence(): void {
    this.active.forEach((node) => {
      try { node.stop(); } catch { /* 已结束的音符无需处理。 */ }
    });
    this.active.clear();
    this.stopRain();
  },

  // M39 江南雨声底噪：粉噪近似 + bandpass 1120Hz，淡入/淡出；单一 AudioContext。
  startRain(): void {
    const context = this.context;
    if (!context || this.rain || this.muted) return;
    try {
      const length = context.sampleRate * 2;
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1120;
      filter.Q.value = 0.45;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.setTargetAtTime(0.14, context.currentTime, 0.25);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start();
      this.rain = { source, gain };
    } catch { /* 雨声失败不影响完成音 */ }
  },

  stopRain(): void {
    const rain = this.rain;
    this.rain = null;
    if (!rain || !this.context) return;
    try {
      rain.gain.gain.setTargetAtTime(0.0001, this.context.currentTime, 0.12);
      const source = rain.source;
      window.setTimeout(() => { try { source.stop(); } catch { /* 已停 */ } }, 450);
    } catch {
      try { rain.source.stop(); } catch { /* 已停 */ }
    }
  },

  toggle(): boolean {
    if (!this.muted) {
      this.muted = true;
      this.silence();
      return this.muted;
    }
    try {
      if (!this.context || this.context.state === "closed") {
        const AudioCtor = window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtor) return true;
        this.context = new AudioCtor();
      }
      if (this.context.state === "suspended") {
        void this.context.resume().catch(() => undefined);
      }
      this.muted = false;
      this.startRain();
    } catch {
      this.muted = true;
    }
    return this.muted;
  },

  playCompletion(): void {
    const context = this.context;
    if (this.muted || document.hidden || !context || context.state !== "running") return;
    if (typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    try {
      const start = context.currentTime + 0.025;
      [261.626, 293.665, 329.628, 391.995, 440].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const at = start + index * 0.11;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.035, at + 0.022);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.2);
        oscillator.connect(gain);
        gain.connect(context.destination);
        this.active.add(oscillator);
        oscillator.onended = () => {
          this.active.delete(oscillator);
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(at);
        oscillator.stop(at + 1.25);
      });
    } catch {
      this.silence();
    }
  },
};

const sz67SeenDeliveries = new Set<string>();

function sz67ObserveVisual(
  visual: Visual67,
  previous: Visual67 | null,
  thinkingRun: { current: string | null }
): void {
  const runId = visual.runId?.trim() || null;
  const deliveryId = visual.deliveryId?.trim() || null;
  if (!runId || previous?.runId !== visual.runId) thinkingRun.current = null;
  if (visual.aiState === "thinking" && runId) thinkingRun.current = runId;
  if (!deliveryId) return;
  const first = !sz67SeenDeliveries.has(deliveryId);
  sz67SeenDeliveries.add(deliveryId);
  if (
    first &&
    visual.aiState === "done" &&
    runId &&
    previous !== null &&
    previous.runId === visual.runId &&
    thinkingRun.current === runId
  ) {
    thinkingRun.current = null;
    sz67Audio.playCompletion();
  }
}

/* 所有 RichMessageBody 共享一次能力探测；面板的后续通知会更新这个缓存。 */
let sz67Access: Availability67 | null = null;
let sz67PendingStatus: Promise<Status67> | null = null;
const sz67AccessListeners = new Set<(value: Availability67) => void>();

function sz67PublishAccess(status: Status67 | null): void {
  const next = {
    openui: status ? sz67Available(status, "openui") : false,
    diagram: status ? sz67Available(status, "diagram") : false,
  };
  if (sz67Access?.openui === next.openui && sz67Access.diagram === next.diagram) {
    return;
  }
  sz67Access = next;
  sz67AccessListeners.forEach((listener) => listener(next));
}

function sz67ReadStatus(): Promise<Status67> {
  if (sz67PendingStatus) return sz67PendingStatus;
  const pending = Promise.resolve().then(async () => {
    const api = sz67Api();
    if (!api) throw new Error("STAGE67_UNAVAILABLE");
    return api.status();
  });
  sz67PendingStatus = pending;
  void pending.then(
    (status) => {
      if (sz67PendingStatus === pending) sz67PendingStatus = null;
      sz67PublishAccess(status);
    },
    () => {
      if (sz67PendingStatus === pending) sz67PendingStatus = null;
      sz67PublishAccess(null);
    }
  );
  return pending;
}

function sz67Hash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

function sz67ParseTasks(text: string): { items: FleetTask67[]; error: string } {
  const items: FleetTask67[] = [];
  const ids = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    const fields = line.split("|").map((part) => part.trim());
    const [id, title, engine] = fields;
    const prompt = fields.slice(3).join(" | ").trim();
    if (!id || !title || !engine || !prompt || /\s/.test(id)) {
      return { items: [], error: `第 ${index + 1} 行格式不完整，任务 ID 不能含空格。` };
    }
    if (ids.has(id)) {
      return { items: [], error: `第 ${index + 1} 行的任务 ID 重复。` };
    }
    ids.add(id);
    items.push({ id, title, engine, prompt });
  }
  return { items, error: items.length ? "" : "请至少填写一项任务。" };
}

function sz67ParseNodes(text: string): { items: DiagramNode67[]; error: string } {
  const items: DiagramNode67[] = [];
  const ids = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    const fields = lines[index].split("|").map((field) => field.trim());
    const [id, label, sublabel] = fields;
    if (!id || !label || fields.length > 3 || /\s/.test(id) || ids.has(id)) {
      return { items: [], error: `第 ${index + 1} 行节点格式无效或 ID 重复。` };
    }
    ids.add(id);
    items.push({ id, label, ...(sublabel ? { sublabel } : {}) });
  }
  return { items, error: items.length ? "" : "请至少填写一个节点。" };
}

function sz67DiagramInput(source: string): DiagramInput67 | null {
  try {
    const input: unknown = JSON.parse(source);
    if (
      !sz67Record(input) ||
      typeof input.title !== "string" || !input.title.trim() ||
      typeof input.diagramType !== "string" || !input.diagramType.trim() ||
      !Array.isArray(input.nodes) || input.nodes.length === 0
    ) return null;
    if (input.subtitle !== undefined && typeof input.subtitle !== "string") return null;
    const ids = new Set<string>();
    const nodes: DiagramNode67[] = [];
    for (const node of input.nodes) {
      if (
        !sz67Record(node) ||
        typeof node.id !== "string" || !node.id.trim() || ids.has(node.id) ||
        typeof node.label !== "string" || !node.label.trim() ||
        (node.sublabel !== undefined && typeof node.sublabel !== "string") ||
        (node.lane !== undefined && typeof node.lane !== "string") ||
        (node.highlight !== undefined && typeof node.highlight !== "boolean")
      ) return null;
      ids.add(node.id);
      nodes.push({
        id: node.id,
        label: node.label,
        ...(typeof node.sublabel === "string" ? { sublabel: node.sublabel } : {}),
        ...(typeof node.lane === "string" ? { lane: node.lane } : {}),
        ...(typeof node.highlight === "boolean" ? { highlight: node.highlight } : {}),
      });
    }
    const result: DiagramInput67 = {
      title: input.title,
      diagramType: input.diagramType,
      nodes,
      ...(typeof input.subtitle === "string" ? { subtitle: input.subtitle } : {}),
    };
    if (input.edges !== undefined) {
      if (!Array.isArray(input.edges)) return null;
      result.edges = [];
      for (const edge of input.edges) {
        if (
          !sz67Record(edge) ||
          typeof edge.from !== "string" || !ids.has(edge.from) ||
          typeof edge.to !== "string" || !ids.has(edge.to) ||
          (edge.label !== undefined && typeof edge.label !== "string")
        ) return null;
        result.edges.push({
          from: edge.from,
          to: edge.to,
          ...(typeof edge.label === "string" ? { label: edge.label } : {}),
        });
      }
    }
    return result;
  } catch {
    return null;
  }
}

const sz67DiagramCache = new Map<
  string,
  { source: string; promise: Promise<Diagram67> }
>();

function sz67CachedDiagram(source: string, input: DiagramInput67): Promise<Diagram67> {
  const hash = sz67Hash(source);
  const existing = sz67DiagramCache.get(hash);
  if (existing && existing.source === source) {
    sz67DiagramCache.delete(hash);
    sz67DiagramCache.set(hash, existing);
    return existing.promise;
  }
  const promise = Promise.resolve().then(async () => {
    const api = sz67Api();
    if (!api || !sz67Access?.diagram) throw new Error("DIAGRAM_UNAVAILABLE");
    const diagram = await api.diagramGenerate(input);
    if (!diagram?.diagramId || typeof diagram.standaloneHtml !== "string") {
      throw new Error("DIAGRAM_INVALID_RESULT");
    }
    return diagram;
  });
  sz67DiagramCache.set(hash, { source, promise });
  while (sz67DiagramCache.size > 64) {
    const oldest = sz67DiagramCache.keys().next().value;
    if (typeof oldest !== "string") break;
    sz67DiagramCache.delete(oldest);
  }
  return promise;
}

function sz67DirectiveName(directive: OpenUiDirective): string {
  const allowed = sz67Names(OPENUI_COMPONENTS);
  const candidates = [
    directive.component,
    directive.name,
    directive.componentName,
    directive.kind,
    directive.type,
  ];
  return candidates.find(
    (value): value is string => typeof value === "string" && allowed.includes(value)
  ) || "";
}

function sz67Directives(value: unknown): OpenUiDirective[] {
  let list: unknown = value;
  if (sz67Record(value)) {
    list = [
      value.directives,
      value.complete,
      value.items,
      value.nodes,
      value.components,
      value.completed,
    ].find(Array.isArray);
  }
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is OpenUiDirective =>
    sz67Record(item) &&
    item.complete !== false &&
    item.closed !== false &&
    item.partial !== true &&
    Boolean(sz67DirectiveName(item as OpenUiDirective))
  );
}

function sz67ParseCards(source: string): OpenUiDirective[] {
  try {
    return sz67Directives(parseOpenUiStream(source));
  } catch {
    return [];
  }
}

function sz67DirectiveProps(directive: OpenUiDirective): Record67 {
  const fields = [
    directive.props,
    directive.params,
    directive.attributes,
    directive.data,
    directive.args,
  ].find(sz67Record);
  if (fields) return { ...directive, ...fields };
  if (Array.isArray(directive.args)) {
    const named = directive.args.find(sz67Record);
    return {
      ...directive,
      ...(named || {}),
      text: directive.text ?? directive.args[0],
      value: directive.value ?? directive.args[1],
    };
  }
  return directive;
}

function sz67Scalar(value: unknown): string {
  if (typeof value === "boolean") return value ? "是" : "否";
  return typeof value === "string" || typeof value === "number"
    ? sz67Text(value, "")
    : "";
}

function sz67ItemText(value: unknown): string {
  if (!sz67Record(value)) return sz67Scalar(value);
  const label = sz67Scalar(value.label ?? value.name ?? value.title ?? value.key);
  const content = sz67Scalar(value.value ?? value.text ?? value.description);
  return [label, content].filter(Boolean).join("：");
}

function sz67Example(): string {
  // 6.2.0: valid legacy line-DSL (directiveToAction-compatible:
  // no actionId/payload props, trigger_workflow carries workflowId).
  return [
    'SectionHeader(title="淅语 · 青瓷交互卡", subtitle="OpenUI 示例")',
    'MetricCard(label="活跃任务", value="42", status="畅通")',
    'ChecklistItem(label="阶段门已开启", checked="true")',
    'ActionButton(label="触发示例工作流", action="trigger_workflow", workflowId="demo-workflow")',
    "",
  ].join("\n");
}

function sz67SegmentBody(segment: MessageSegment): {
  body: string;
  original: string;
  kind: string;
  closed: boolean;
} {
  const kind = String(segment.kind ?? segment.type ?? "markdown").toLowerCase();
  const content = [
    segment.content, segment.body, segment.text, segment.code, segment.source, segment.raw,
  ].find((value): value is string => typeof value === "string") ?? "";
  const raw = typeof segment.raw === "string" ? segment.raw : content;
  const fenced = (value: string) => /^[ \t]*(?:`{3,}|~{3,})[^\r\n]*\r?\n/.test(value);
  const full = fenced(raw) ? raw : fenced(content) ? content : "";
  const closed = segment.closed !== false;
  let body = content;
  if (full && (content === full || fenced(content))) {
    body = full.replace(/^[ \t]*(?:`{3,}|~{3,})[^\r\n]*\r?\n/, "");
    body = body.replace(/(?:^|\r?\n)[ \t]*(?:`{3,}|~{3,})[ \t]*(?:\r?\n)?$/, "");
  }
  if (kind === "markdown" || kind === "text") {
    return { body: content, original: content, kind, closed };
  }
  const language = kind === "code"
    ? String(segment.language ?? segment.lang ?? "")
    : kind;
  const original = full || (
    "```" + language + "\n" + body +
    (closed ? (body.endsWith("\n") ? "" : "\n") + "```" : "")
  );
  return { body, original, kind, closed };
}

function sz67WavePath(level: number, phase: number, amplitude: number): string {
  const y = 110 * (1 - level / 100);
  let path = "";
  for (let x = -200; x <= 800; x += 5) {
    const offset = Math.sin((x / 200) * Math.PI * 2 + phase) * amplitude;
    path += `${x === -200 ? "M" : "L"}${x},${(y + offset).toFixed(2)} `;
  }
  return `${path}L800,116 L-200,116 Z`;
}

function sz67WaterPercent(water: Water67): number | null {
  const level = water.level;
  if (level === null || !Number.isFinite(level)) return null;
  const labelPercent = /(\d+(?:\.\d+)?)\s*[%％]/.exec(water.label || "");
  if (labelPercent && Math.abs(Number(labelPercent[1]) - level) < 0.001) {
    return Math.max(0, Math.min(100, level));
  }
  if (level >= 0 && level <= 1) {
    if (water.baselineUsd && water.balanceUsd !== null) {
      const ratio = water.balanceUsd / water.baselineUsd;
      if (Math.abs(ratio * 100 - level) < 0.0001) return level;
    }
    return level * 100;
  }
  return Math.max(0, Math.min(100, level));
}

export function createStage67Extension(host: HostBindings67): {
  Panel: () => HostElement67;
  wrapRichMessageBody: (Original: unknown) => unknown;
} {
  const { React, jsx, jsxs, Fragment } = host;

  // ---- 6.2.0 OpenUI Lang (react-lang vendor + celadon library) ----
  let sz67OpenUiVendor: any = null;
  let sz67OpenUiLibrary: any = null;
  function sz67EnsureOpenUi(): { vendor: any; library: any } | null {
    try {
      if (!sz67OpenUiVendor) {
        if (typeof createOpenUiVendor620 !== "function") return null;
        sz67OpenUiVendor = createOpenUiVendor620((host as any).React, { jsx: host.jsx, jsxs: host.jsxs, Fragment: host.Fragment });
      }
      if (!sz67OpenUiLibrary) {
        if (typeof createPatterOpenUiLibrary !== "function") return null;
        sz67OpenUiLibrary = createPatterOpenUiLibrary(host, sz67OpenUiVendor).library;
      }
      return { vendor: sz67OpenUiVendor, library: sz67OpenUiLibrary };
    } catch {
      return null;
    }
  }

  // Map a react-lang onAction event to the main-process whitelist.
  // Returns null for anything outside the whitelist (fail-closed).
  function sz67MapOpenUiActionEvent(
    event: any,
    segmentKey: string
  ): { actionId: string; type: string; payload: Record<string, unknown> } | null {
    const type = typeof event?.type === "string" ? event.type : "";
    if (!sz67Names(OPENUI_ACTION_TYPES).includes(type)) return null;
    const params = sz67Record(event?.params) ? event.params : {};
    const payload: Record<string, unknown> = {};
    for (const key of ["workflowId", "fleetId", "scope", "tab", "studioId", "formId"]) {
      if (typeof params[key] === "string" && params[key]) payload[key] = params[key];
    }
    if (type === "submit_form") {
      if (!payload.formId) payload.formId = typeof event?.formName === "string" && event.formName ? event.formName : "form";
      const fields: Record<string, string> = {};
      const collect = (obj: any, prefix: string) => {
        if (!sz67Record(obj)) return;
        for (const [k, v] of Object.entries(obj).slice(0, 32)) {
          const name = prefix ? `${prefix}.${k}` : k;
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
            fields[name.slice(0, 64)] = String(v).slice(0, 2000);
          } else if (sz67Record(v) && "value" in v) {
            fields[name.slice(0, 64)] = String((v as any).value ?? "").slice(0, 2000);
          } else if (sz67Record(v)) {
            collect(v, name);
          }
        }
      };
      collect(event?.formState, "");
      if (sz67Record(params.fields)) collect(params.fields, "");
      payload.fields = fields;
    }
    if (type === "trigger_workflow" && !payload.workflowId) return null;
    if (type === "abort_fleet" && !payload.fleetId) return null;
    const actionId = `openui_${sz67Hash(JSON.stringify([segmentKey, type, payload]))}`;
    return { actionId, type, payload };
  }

  function OpenUiLangCard(props: {
    body: string;
    segmentKey: string;
    closed: boolean;
    enabled: boolean;
    fallback: () => HostElement67;
  }): HostElement67 {
    const [result, setResult] = React.useState("");
    const [parseFailed, setParseFailed] = React.useState(false);
    const ensured = sz67EnsureOpenUi();
    if (!ensured) return props.fallback();
    if (parseFailed && props.closed) return props.fallback();
    const { vendor, library } = ensured;
    const onAction = (event: any) => {
      if (!props.enabled) return;
      const action = sz67MapOpenUiActionEvent(event, props.segmentKey);
      if (!action) {
        setResult("动作不在白名单，已拒绝。");
        return;
      }
      const api = sz67Api();
      if (!api) {
        setResult("OPENUI_UNAVAILABLE");
        return;
      }
      setResult("提交中…");
      void api.openuiAction(action as any).then(
        (response: any) => setResult(response?.duplicate
          ? "重复请求，未再次执行。"
          : response?.ok ? `已提交：${sz67Text(response.summary, "完成")}` : "提交失败。"),
        (error: unknown) => setResult(sz67SafeError(error))
      );
    };
    return jsxs("div", {
      style: { minWidth: 0, overflowWrap: "anywhere", color: sz67Colors.ink },
      children: [
        jsx(vendor.Renderer, {
          response: props.body,
          library,
          isStreaming: !props.closed,
          onAction,
          onParseResult: (parseResult: any) => {
            const errors = Array.isArray(parseResult?.errors) ? parseResult.errors : [];
            const fatal = errors.some((e: any) =>
              e && (e.severity === "error" || e.code === "PARSE_ERROR" || e.code === "UNKNOWN_COMPONENT"));
            if (fatal && props.closed) setParseFailed(true);
          },
        }),
        !props.closed ? note("交互卡生成中…") : null,
        result ? jsx("div", { role: "status", style: sz67Muted, children: result }) : null,
      ],
    });
  }

  function row(...children: HostElement67[]): HostElement67 {
    return jsxs("div", { style: sz67Row, children });
  }

  function note(text: string, alert = false): HostElement67 {
    return jsx("div", {
      style: {
        ...sz67Muted,
        ...(alert ? { color: sz67Colors.danger } : {}),
      },
      children: text,
    });
  }

  function button(
    label: string,
    onClick: () => void,
    disabled = false,
    active = false,
    key?: string
  ): HostElement67 {
    return jsx("button", {
      type: "button",
      disabled,
      onClick,
      style: {
        border: `1px solid ${active ? sz67Colors.accent : sz67Colors.line}`,
        background: active ? sz67Colors.accent : sz67Colors.panel,
        color: active ? "#ffffff" : sz67Colors.ink,
        borderRadius: 9,
        padding: "7px 11px",
        font: "inherit",
        fontSize: 13,
        lineHeight: 1.5,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        overflowWrap: "anywhere",
      },
      children: label,
    }, key);
  }

  function field(
    label: string,
    value: string,
    change: (value: string) => void,
    placeholder = "",
    rows = 0,
    inputMode?: string
  ): HostElement67 {
    return jsxs("label", {
      style: { display: "block", margin: "10px 0", minWidth: 0, fontSize: 13 },
      children: [
        label,
        jsx(rows ? "textarea" : "input", {
          ...(rows ? { rows } : { type: "text" }),
          value,
          placeholder,
          inputMode,
          spellCheck: false,
          autoComplete: "off",
          onChange: (event: { currentTarget: { value: string } }) =>
            change(event.currentTarget.value),
          style: { ...sz67Input, ...(rows ? { resize: "vertical" } : {}) },
        }),
      ],
    });
  }

  function select(
    label: string,
    value: string,
    values: string[],
    change: (value: string) => void,
    disabled = false
  ): HostElement67 {
    return jsxs("label", {
      style: { display: "block", margin: "10px 0", fontSize: 13 },
      children: [
        label,
        jsx("select", {
          value,
          disabled: disabled || !values.length,
          style: sz67Input,
          onChange: (event: { currentTarget: { value: string } }) =>
            change(event.currentTarget.value),
          children: values.length
            ? values.map((item) => jsx("option", { value: item, children: item }, item))
            : jsx("option", { value: "", children: "暂无可选项" }),
        }),
      ],
    });
  }

  function section(title: string, ...children: HostElement67[]): HostElement67 {
    return jsxs("section", {
      className: "sz67-mirror",
      style: sz67Box,
      children: [
        jsx("h3", {
          style: {
            margin: "0 0 12px",
            fontSize: 16,
            fontWeight: 650,
            color: sz67Colors.ink,
          },
          children: title,
        }),
        ...children,
      ],
    });
  }

  function capability(status: Status67, kind: keyof Status67["capabilities"]): HostElement67 {
    if (sz67Available(status, kind)) return null;
    return note(
      `不可用：${sz67Notice(status.capabilities[kind]?.reason, "功能开关未开启或能力尚未就绪。")}`,
      true
    );
  }

  function MoonGate(props: { visual: Visual67; large?: boolean }): HostElement67 {
    const { visual, large } = props;
    const branches = [
      "M150 171 Q121 143 83 120 Q69 109 66 94",
      "M150 171 Q129 132 113 98 Q106 82 110 66",
      "M150 171 Q145 133 150 96 L150 49",
      "M150 171 Q171 132 187 98 Q194 82 190 66",
      "M150 171 Q179 143 217 120 Q231 109 234 94",
    ];
    const tips = [[66, 94], [110, 66], [150, 49], [190, 66], [234, 94]];
    return jsxs("div", {
      className: "sz67-moongate",
      "data-state": visual.aiState,
      style: {
        position: "relative",
        textAlign: "center",
        margin: "8px auto 14px",
        width: "100%",
        maxWidth: large ? 520 : 330,
        color: sz67Colors.accent,
      },
      children: [
        jsxs("svg", {
          viewBox: "0 0 300 220",
          width: "100%",
          role: "img",
          "aria-label": `月洞门 · ${sz67StatusWord(visual.aiState)}`,
          style: { display: "block", maxHeight: large ? "42vh" : 210 },
          children: [
            jsx("circle", {
              cx: 150, cy: 108, r: 94,
              fill: "currentColor", opacity: 0.045,
            }),
            jsx("circle", {
              className: "sz67-ring",
              cx: 150, cy: 108, r: 94,
              fill: "none", stroke: "currentColor", strokeWidth: 2.4,
            }),
            jsx("circle", {
              cx: 150, cy: 108, r: 87,
              fill: "none", stroke: "currentColor", strokeWidth: 0.8, opacity: 0.4,
            }),
            jsx("path", {
              d: "M43 187 H257 M56 194 H244 M74 201 H226",
              stroke: "currentColor", strokeWidth: 1.1, opacity: 0.38,
            }),
            jsx("g", {
              className: "sz67-branches",
              fill: "none",
              stroke: "currentColor",
              strokeLinecap: "round",
              children: branches.map((path, index) => jsx("path", {
                d: path, strokeWidth: index === 2 ? 2.2 : 1.5,
                opacity: 0.68 + index * 0.05,
              }, `branch-${index}`)),
            }),
            jsx("g", {
              children: tips.map(([cx, cy], index) => jsx("circle", {
                cx, cy, r: index === 2 ? 4.2 : 3.2,
                fill: "currentColor", opacity: 0.85,
              }, `tip-${index}`)),
            }),
            jsx("ellipse", {
              className: "sz67-ripple",
              cx: 150, cy: 174, rx: 44, ry: 7,
              stroke: "currentColor", strokeWidth: 1.3, fill: "none", opacity: 0.65,
            }),
            jsx("ellipse", {
              cx: 150, cy: 174, rx: 27, ry: 4,
              stroke: "currentColor", strokeWidth: 0.8, fill: "none", opacity: 0.35,
            }),
          ],
        }),
        jsxs("div", {
          style: {
            display: "flex", justifyContent: "center", alignItems: "center",
            flexWrap: "wrap", gap: 10, marginTop: 2,
          },
          children: [
            jsx("strong", {
              style: {
                fontFamily: "serif",
                fontSize: large ? 28 : 20,
                letterSpacing: "0.12em",
                color: sz67Colors.ink,
              },
              children: sz67Text(visual.title, sz67StatusWord(visual.aiState)),
            }),
            visual.aiState === "done" ? jsx("span", {
              className: "sz67-seal",
              style: {
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                width: 28, height: 28, borderRadius: 4,
                color: "#fff", background: sz67Colors.seal,
                fontFamily: "serif", fontSize: 16,
              },
              children: "成",
            }) : null,
          ],
        }),
        jsx("div", {
          style: { ...sz67Muted, fontSize: large ? 15 : 13, marginTop: 6 },
          children: sz67Text(visual.detail, "待命"),
        }),
      ],
    });
  }

  function WaterTank(props: { water: Water67 }): HostElement67 {
    const water = props.water;
    const percent = sz67WaterPercent(water);
    const label = percent === null
      ? "待同步"
      : `${Number(percent.toFixed(2))}%`;
    const hasWater = percent !== null && percent > 0;
    const surface = 110 * (1 - (percent ?? 0) / 100);
    const amplitude = Math.min(4.5, (percent ?? 0) * 0.6, (100 - (percent ?? 0)) * 0.6);
    const currency = (value: number | null, symbol: string) =>
      value !== null && Number.isFinite(value) ? `${symbol}${value.toFixed(2)}` : "待同步";
    return jsxs("div", {
      style: { width: "100%", minWidth: 0, margin: "12px 0" },
      children: [
        jsxs("div", {
          className: "sz67-watertank",
          role: "meter",
          "aria-label": "余额水位",
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": percent === null ? undefined : percent,
          "aria-valuetext": label,
          style: {
            position: "relative",
            width: "100%",
            height: 110,
            overflow: "hidden",
            borderRadius: 16,
            boxSizing: "border-box",
            border: `1px solid ${sz67Colors.line}`,
            background: sz67Colors.surface,
          },
          children: [
            hasWater ? jsxs("svg", {
              viewBox: "0 0 600 110",
              preserveAspectRatio: "none",
              width: "100%",
              height: "100%",
              "aria-hidden": true,
              style: { position: "absolute", inset: 0, overflow: "hidden" },
              children: [
                jsx("path", {
                  className: "sz67-wave-back",
                  d: sz67WavePath(percent!, 0.6, amplitude),
                  fill: sz67Colors.water, opacity: 0.38,
                }),
                jsx("path", {
                  className: "sz67-wave",
                  d: sz67WavePath(percent!, 2.7, amplitude * 0.85),
                  fill: sz67Colors.water, opacity: 0.5,
                }),
                jsx("path", {
                  className: "sz67-wave-back",
                  d: sz67WavePath(percent!, 4.7, amplitude * 0.65),
                  fill: sz67Colors.accent, opacity: 0.38,
                }),
                jsx("path", {
                  d: `M0 ${surface} Q300 ${surface + 9} 600 ${surface} Q300 ${surface + 3} 0 ${surface} Z`,
                  fill: "#ffffff", opacity: 0.55,
                }),
                jsx("g", {
                  fill: "none", stroke: "#ffffff", strokeWidth: 1.4, opacity: 0.65,
                  children: [0.18, 0.42, 0.58, 0.76, 0.9].map((ratio, index) => {
                    const radius = 2.4 + index % 3;
                    const cy = surface + (110 - surface) * (0.3 + (index % 3) * 0.22);
                    return cy - radius > surface && cy + radius < 110
                      ? jsx("circle", { cx: 600 * ratio, cy, r: radius }, `bubble-${index}`)
                      : null;
                  }),
                }),
              ],
            }) : null,
            jsxs("div", {
              style: {
                position: "absolute", left: 14, top: 14, maxWidth: "85%",
                padding: "6px 12px", borderRadius: 12,
                background: sz67Colors.panel, color: sz67Colors.ink, opacity: 0.94,
              },
              children: [
                jsx("strong", { style: { fontSize: 22 }, children: label }),
                note(percent === null ? "余额水位待同步" : sz67Text(water.label, "余额水位")),
              ],
            }),
          ],
        }),
        note(`余额 ${currency(water.balanceUsd, "$")} · 基准 ${currency(water.baselineUsd, "$")}`),
        note(`今日付费 ${currency(water.todayPaidCny, "¥")} · 调用 ${
          Number.isFinite(water.todayCalls) ? water.todayCalls : "待同步"
        } 次`),
      ],
    });
  }

  function ActionButton(props: {
    directive: OpenUiDirective;
    label: string;
    enabled: boolean;
    segmentKey: string;
    occurrence: number;
  }): HostElement67 {
    const [result, setResult] = React.useState("");
    const [pending, setPending] = React.useState(false);
    const locked = React.useRef(false);
    const mounted = React.useRef(true);
    React.useEffect(() => {
      mounted.current = true;
      return () => { mounted.current = false; };
    }, []);

    const submit = async () => {
      if (locked.current || !props.enabled || !sz67Access?.openui) return;
      locked.current = true;
      setPending(true);
      setResult("");
      try {
        const action = directiveToAction(props.directive, props.segmentKey, props.occurrence);
        const api = sz67Api();
        if (
          !api || !action ||
          typeof action.actionId !== "string" || !action.actionId.trim() ||
          !sz67Names(OPENUI_ACTION_TYPES).includes(action.type)
        ) throw new Error("OPENUI_INVALID_ACTION");
        const response = await api.openuiAction({
          actionId: action.actionId,
          type: action.type,
          payload: action.payload,
        });
        if (mounted.current) {
          setResult(response.duplicate
            ? "重复请求，未再次执行。"
            : response.ok
              ? `已提交：${sz67Text((response as any).summary, "完成")}`
              : "提交失败：OPENUI_ACTION_FAILED");
        }
      } catch (error) {
        if (mounted.current) setResult(sz67SafeError(error));
      } finally {
        locked.current = false;
        if (mounted.current) setPending(false);
      }
    };

    return jsxs("div", {
      style: { margin: "8px 0" },
      children: [
        button(pending ? "提交中…" : props.label, () => { void submit(); },
          pending || !props.enabled, true),
        result ? jsx("div", {
          role: "status", style: sz67Muted, children: result,
        }) : null,
      ],
    });
  }

  function OpenCards(props: {
    directives: OpenUiDirective[];
    generating: boolean;
    enabled: boolean;
    segmentKey?: string;
  }): HostElement67 {
    const occurrences = new Map<string, number>();
    let actionOccurrence = 0;
    const cards = props.directives.map((directive) => {
      const name = sz67DirectiveName(directive);
      if (!name) return null;
      const data = sz67DirectiveProps(directive);
      const fingerprint = sz67Hash(JSON.stringify(directive));
      const stem = `${String(directive.key ?? directive.id ?? name)}-${fingerprint}`;
      const occurrence = occurrences.get(stem) || 0;
      occurrences.set(stem, occurrence + 1);
      const key = `${stem}-${occurrence}`;
      const title = sz67Scalar(data.title ?? data.heading ?? data.label);
      const text = sz67Scalar(data.text ?? data.body ?? data.description ?? data.content);
      const value = sz67Scalar(data.value ?? data.amount ?? data.status);
      if (name === "ActionButton") {
        const occurrence = actionOccurrence;
        actionOccurrence += 1;
        return jsx(ActionButton, {
          directive,
          enabled: props.enabled,
          label: title || text || "提交操作",
          segmentKey: props.segmentKey || "openui-cards",
          occurrence,
        }, key);
      }
      const items = [data.items, data.options, data.entries, data.steps, data.rows]
        .find(Array.isArray) as unknown[] | undefined;
      const columns = Array.isArray(data.columns) ? data.columns : [];
      const table = /table/i.test(name) && Boolean(items?.length);
      const progress = /progress|meter/i.test(name) && typeof data.value === "number";
      const extra = Object.entries(data).filter(([fieldName, fieldValue]) =>
        ![
          "component", "componentName", "kind", "name", "type", "key", "id", "raw",
          "title", "heading", "label", "text", "body", "description", "content",
          "value", "amount", "status", "action", "actionId", "actionType",
          "complete", "closed", "partial", "payload", "props", "args",
        ].includes(fieldName) && Boolean(sz67Scalar(fieldValue))
      );
      return jsxs("div", {
        className: "sz67-mirror",
        style: { ...sz67Box, margin: "8px 0", padding: 12 },
        children: [
          title ? jsx("strong", { children: title }) : null,
          text && text !== title ? jsx("div", {
            style: { whiteSpace: "pre-wrap", margin: "4px 0" }, children: text,
          }) : null,
          value ? jsx("div", {
            style: { color: sz67Colors.accent, fontWeight: 650 }, children: value,
          }) : null,
          progress ? jsx("progress", {
            value: Number(data.value),
            max: typeof data.max === "number" && data.max > 0 ? data.max : 100,
            "aria-label": title || "进度",
            style: { width: "100%", accentColor: sz67Colors.accent },
          }) : null,
          table ? jsx("div", {
            style: { overflowX: "auto" },
            children: jsxs("table", {
              style: { borderCollapse: "collapse", width: "100%", fontSize: 13 },
              children: [
                columns.length ? jsx("thead", {
                  children: jsx("tr", {
                    children: columns.map((column, index) => jsx("th", {
                      scope: "col", style: { padding: 6, textAlign: "left" },
                      children: sz67ItemText(column),
                    }, `column-${index}`)),
                  }),
                }) : null,
                jsx("tbody", {
                  children: items!.map((item, index) => {
                    const cells = Array.isArray(item)
                      ? item
                      : sz67Record(item) ? Object.values(item) : [item];
                    return jsx("tr", {
                      children: cells.map((cell, cellIndex) => jsx("td", {
                        style: { borderTop: `1px solid ${sz67Colors.line}`, padding: 6 },
                        children: sz67ItemText(cell),
                      }, `cell-${cellIndex}`)),
                    }, `row-${index}-${sz67Hash(JSON.stringify(item))}`);
                  }),
                }),
              ],
            }),
          }) : items?.length ? jsx("ul", {
            style: { margin: "6px 0", paddingLeft: 22 },
            children: items.map((item, index) => jsx("li", {
              children: sz67ItemText(item),
            }, `item-${index}-${sz67Hash(JSON.stringify(item))}`)),
          }) : null,
          !title && !text && !value && !items?.length && !extra.length
            ? note(`已识别组件：${name}`) : null,
          extra.length ? jsx("div", {
            style: sz67Muted,
            children: extra.map(([fieldName, fieldValue]) => jsx("div", {
              children: `${fieldName}：${sz67Scalar(fieldValue)}`,
            }, fieldName)),
          }) : null,
        ],
      }, key);
    });
    return jsxs("div", {
      style: { minWidth: 0, overflowWrap: "anywhere", color: sz67Colors.ink },
      children: [
        jsx("div", { children: cards }),
        props.generating ? note("生成中…") : null,
        !props.generating && !cards.length ? note("尚无完整的白名单指令。") : null,
      ],
    });
  }

  function DiagramView(props: { diagram: Diagram67; enabled: boolean }): HostElement67 {
    const { diagram } = props;
    const [message, setMessage] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const lock = React.useRef(false);
    const save = async (format: "svg" | "html" | "png") => {
      if (lock.current || !props.enabled || !sz67Access?.diagram) return;
      lock.current = true;
      setBusy(true);
      setMessage("");
      try {
        const api = sz67Api();
        if (!api) throw new Error("DIAGRAM_UNAVAILABLE");
        const result = await api.diagramExport({ diagramId: diagram.diagramId, format });
        setMessage(result.ok ? "已导出。" : "未导出，保存操作已取消或未获批准。");
      } catch (error) {
        setMessage(sz67SafeError(error));
      } finally {
        lock.current = false;
        setBusy(false);
      }
    };
    const report = diagram.contrastReport;
    const ratio = (value: number) =>
      Number.isFinite(value) ? `${Number(value.toFixed(2))} : 1` : "待同步";
    return jsxs("div", {
      className: "sz67-mirror",
      style: { ...sz67Box, padding: 10, marginTop: 10 },
      children: [
        jsx("iframe", {
          title: `图表预览 · ${sz67Text(diagram.diagramType)}`,
          sandbox: "",
          referrerPolicy: "no-referrer",
          srcDoc: diagram.standaloneHtml,
          style: {
            display: "block", width: "100%", height: 330,
            border: `1px solid ${sz67Colors.line}`, borderRadius: 10,
            boxSizing: "border-box", background: "#ffffff",
          },
        }),
        report ? jsxs("div", {
          style: { ...sz67Muted, marginTop: 8 },
          children: [
            jsx("strong", {
              children: `WCAG AA：${report.wcagAaPassed ? "通过" : "未通过"}`,
            }),
            note(`墨色 ${ratio(report.inkOnPaper)} · 次要文字 ${ratio(report.mutedOnPaper)} · 强调色 ${ratio(report.accentOnPaper)}`),
            report.adjustments?.length
              ? note(`对比度调整：${report.adjustments.map((item) => sz67Notice(item, "已调整")).join("；")}`)
              : note("未报告额外对比度调整。"),
          ],
        }) : note("对比度报告待同步。"),
        row(
          button("导出 SVG", () => { void save("svg"); }, busy || !props.enabled),
          button("导出 HTML", () => { void save("html"); }, busy || !props.enabled),
          button("导出 PNG", () => { void save("png"); }, busy || !props.enabled)
        ),
        message ? jsx("div", { role: "status", style: sz67Muted, children: message }) : null,
      ],
    });
  }

  function DesignSection({ status, busy, run }: SectionProps67): HostElement67 {
    const [workspace, setWorkspace] = React.useState("");
    const [resolved, setResolved] = React.useState<{
      preset: { id: string; name: string; source: string } | null;
      warning: string | null;
    } | null>(null);
    const available = sz67Available(status, "design");
    const disabled = busy || !available;
    const active = status.design.activePresetId;
    return section(
      "二 · Design Registry / 设计预设",
      capability(status, "design"),
      note("Patter 自身的 DESIGN 不会注入用户项目。项目解析结果由主进程决定。"),
      status.design.presets.length ? jsx("div", {
        children: status.design.presets.map((preset) => jsxs("div", {
          style: {
            padding: "10px 0",
            borderBottom: `1px solid ${sz67Colors.line}`,
          },
          children: [
            row(
              jsx("strong", { children: sz67Text(preset.name) }),
              active === preset.id ? note("当前预设") : null
            ),
            note(sz67Text(preset.summary, "暂无摘要")),
            note(`范围：${sz67Text(preset.scope)} · 版本：${sz67Text(preset.version)}`),
            row(button(active === preset.id ? "已选择" : "选择预设", () => {
              run(async (api) => {
                await api.designSetPreset(preset.id);
                setResolved(null);
              }, "预设选择已提交。");
            }, disabled || active === preset.id, active === preset.id)),
          ],
        }, preset.id)),
      }) : note("暂无已注册预设。"),
      row(button("清除预设", () => {
        run(async (api) => {
          await api.designSetPreset(null);
          setResolved(null);
        }, "已清除预设选择。");
      }, disabled || !active)),
      field("项目工作区", workspace, (value) => {
        setWorkspace(value);
        setResolved(null);
      }, "输入 workspaceRoot"),
      row(button("解析项目预设", () => {
        const root = workspace.trim();
        run(async (api) => {
          setResolved(await api.designResolve(root));
        }, "项目预设解析完成。");
      }, disabled || !workspace.trim())),
      resolved ? jsxs("div", {
        style: { ...sz67Box, background: sz67Colors.surface, marginBottom: 0 },
        children: [
          note(resolved.preset ? `解析预设：${sz67Text(resolved.preset.name)}` : "未匹配项目预设。"),
          resolved.warning ? note(sz67Notice(resolved.warning, "解析含警告，请检查项目配置。"), true) : null,
        ],
      }) : null
    );
  }

  function HarnessSection({ status, busy, run }: SectionProps67): HostElement67 {
    const [goal, setGoal] = React.useState("");
    const [root, setRoot] = React.useState("");
    const [branch, setBranch] = React.useState("");
    const [command, setCommand] = React.useState("");
    const [exitCode, setExitCode] = React.useState("");
    const [summary, setSummary] = React.useState("");
    const harness = status.harness;
    const disabled = busy || !sz67Available(status, "harness");
    const heading = "三 · Engineering Harness / 工程门禁";
    if (!harness) {
      return section(
        heading,
        capability(status, "harness"),
        note("尚未启用工程会话。"),
        field("交付目标", goal, setGoal, "描述本次工程目标", 2),
        field("工作区（可选）", root, setRoot, "输入 workspaceRoot"),
        row(button("启用工程会话", () => {
          run((api) => api.harnessInit({
            goal: goal.trim(),
            ...(root.trim() ? { workspaceRoot: root.trim() } : {}),
          }), "工程会话已提交。");
        }, disabled || !goal.trim(), true))
      );
    }
    const gates = [
      harness.designApproved,
      harness.planApproved,
      harness.worktreeReady,
      harness.tddRedObserved,
      harness.reviewPassed,
    ];
    const labels = ["设计", "计划", "Worktree", "TDD RED", "审阅", "交付"];
    const phase = harness.phase.toLowerCase().replace(/[-\s]/g, "_");
    const terminal = /^(?:done|completed|complete|delivered|disabled|aborted)$/.test(phase);
    const missing = gates.findIndex((value) => !value);
    const next = missing < 0 ? 5 : missing;
    const phaseIndex = [
      /design|brainstorm/,
      /plan/,
      /worktree|workspace/,
      /tdd|implement|development|execute/,
      /review|verify|verification|evidence/,
      /deliver|complete|done|finish/,
    ].findIndex((pattern) => pattern.test(phase));
    const current = phaseIndex < 0 ? next : phaseIndex;
    const transition = (action: HarnessAction67, branchName?: string) => {
      run((api) => api.harnessTransition({
        action,
        ...(branchName ? { branchName } : {}),
      }), "门禁变更已提交。");
    };
    const validCode = /^-?\d+$/.test(exitCode.trim()) &&
      Number.isSafeInteger(Number(exitCode));
    return section(
      heading,
      capability(status, "harness"),
      jsx("strong", { children: sz67Text(harness.goal) }),
      note(`当前阶段：${sz67StatusWord(harness.phase)}`),
      jsx("div", {
        style: {
          display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))",
          gap: 6, margin: "10px 0",
        },
        children: labels.map((label, index) => jsx("div", {
          "aria-current": index === current ? "step" : undefined,
          style: {
            padding: "8px 4px",
            borderRadius: 8,
            textAlign: "center",
            fontSize: 12,
            background: index === current ? sz67Colors.accent : sz67Colors.surface,
            color: index === current ? "#ffffff" : sz67Colors.ink,
            border: `1px solid ${sz67Colors.line}`,
          },
          children: `${index + 1}. ${label}${index < 5 && gates[index] ? " ✓" : ""}`,
        }, label)),
      }),
      note(gates.map((passed, index) =>
        `${labels[index]}：${passed ? "已通过" : "待确认"}`
      ).join(" · ")),
      !terminal && next === 0
        ? row(button("确认设计", () => transition("approveDesign"), disabled, true)) : null,
      !terminal && next === 1
        ? row(button("确认计划", () => transition("approvePlan"), disabled, true)) : null,
      !terminal && next === 2 ? jsxs("div", {
        children: [
          field("分支名称", branch, setBranch, "输入 branchName"),
          row(button("标记 Worktree 就绪", () =>
            transition("markWorktreeReady", branch.trim()), disabled || !branch.trim(), true)),
        ],
      }) : null,
      !terminal && next === 3
        ? row(button("记录 TDD RED", () => transition("recordTddRed"), disabled, true)) : null,
      !terminal && next === 4
        ? row(button("审阅通过", () => transition("markReviewPassed"), disabled, true)) : null,
      jsx("h4", { style: { marginBottom: 6 }, children: "验证证据" }),
      harness.evidence.length ? jsx("div", {
        children: harness.evidence.map((evidence, index) => jsxs("div", {
          style: { padding: "6px 0", borderBottom: `1px solid ${sz67Colors.line}` },
          children: [
            jsx("code", { children: sz67Text(evidence.command) }),
            note(`${evidence.passed ? "通过" : "未通过"} · 退出码 ${evidence.exitCode} · ${sz67Text(evidence.source)}`),
            note(sz67Text(evidence.summary, "未填写摘要")),
          ],
        }, `${harness.sessionId}-${evidence.capturedAt}-${index}`)),
      }) : note("暂无验证证据。"),
      !terminal && next >= 3 ? jsxs("div", {
        children: [
          field("证据命令", command, setCommand, "填写实际执行的命令"),
          field("退出码", exitCode, setExitCode, "填写实际退出码", 0, "numeric"),
          field("证据摘要", summary, setSummary, "填写真实结果摘要", 2),
          row(button("记录证据", () => {
            run(async (api) => {
              await api.harnessEvidence({
                command: command.trim(),
                exitCode: Number(exitCode),
                summary: summary.trim(),
              });
              setCommand("");
              setExitCode("");
              setSummary("");
            }, "验证证据已提交。");
          }, disabled || !command.trim() || !validCode || !summary.trim())),
        ],
      }) : null,
      row(
        !terminal && next === 5
          ? button("完成交付", () => transition("complete"), disabled, true) : null,
        phase !== "disabled"
          ? button("停用工程会话", () => transition("disable"), disabled) : null
      )
    );
  }

  function WorkerDetail(props: SectionProps67 & {
    session: FleetSession67;
    worker: Worker67;
  }): HostElement67 {
    const { status, session, worker, busy, run } = props;
    const [file, setFile] = React.useState("");
    const [line, setLine] = React.useState("");
    const [comment, setComment] = React.useState("");
    const [collection, setCollection] = React.useState<Collection67 | null>(null);
    const initialMode = React.useRef(worker.viewMode);
    const identity = { fleetId: session.fleetId, workerId: worker.workerId };
    const disabled = busy || !sz67Available(status, "fleet");
    const files = Array.from(new Set(worker.changedFiles));
    const selectedFile = files.includes(file) ? file : files[0] || "";
    const validLine = /^\d+$/.test(line.trim()) &&
      Number.isSafeInteger(Number(line)) && Number(line) > 0;
    const modes = Array.from(new Set([
      initialMode.current, worker.viewMode, "diff", "terminal",
    ].filter(Boolean)));
    const review = (action: ReviewAction67) => {
      run(async (api) => {
        const result = await api.fleetReview({ ...identity, action });
        if (action === "collect" && sz67Record(result) && Array.isArray(result.changedFiles)) {
          setCollection(result as unknown as Collection67);
        } else if (action !== "attest") {
          setCollection(null);
        }
      }, action === "collect" ? "已收集候选改动。" : "审阅请求已提交。");
    };
    return jsxs("div", {
      style: { ...sz67Box, marginTop: 12, padding: 12 },
      children: [
        jsx("strong", { children: `工作单元 · ${sz67Text(worker.title)}` }),
        note(`引擎：${sz67Text(worker.engine)} · 视图：${sz67StatusWord(worker.viewMode)}`),
        note(sz67Text(worker.summary, "暂无工作摘要。")),
        jsx("div", {
          style: sz67Row,
          children: modes.map((viewMode) => button(
            `切换至${sz67StatusWord(viewMode)}`,
            () => run((api) => api.fleetViewMode({ ...identity, viewMode }), "视图标签已更新。"),
            disabled || viewMode === worker.viewMode,
            viewMode === worker.viewMode,
            viewMode
          )),
        }),
        note("终端后端未接线，仅标签。此处不提供终端读写。"),
        jsx("h4", { children: "改动差异" }),
        worker.diffText ? jsx("pre", {
          style: sz67Pre, children: worker.diffText,
        }) : note("暂无可展示的差异，可尝试收集改动。"),
        jsx("h4", { children: `批注 · ${worker.annotations.length}` }),
        worker.annotations.length ? jsx("div", {
          children: worker.annotations.map((annotation) => jsxs("div", {
            style: { padding: "6px 0", borderBottom: `1px solid ${sz67Colors.line}` },
            children: [
              note(`${sz67Text(annotation.filePath)} · 第 ${annotation.lineNumber} 行${annotation.stale ? " · 已过期" : ""}`),
              jsx("div", { style: { whiteSpace: "pre-wrap" }, children: sz67Text(annotation.comment) }),
            ],
          }, annotation.id)),
        }) : note("暂无批注。"),
        select("改动文件", selectedFile, files, setFile, disabled),
        field("行号", line, setLine, "正整数", 0, "numeric"),
        field("批注意见", comment, setComment, "描述需要修订的具体内容", 3),
        row(
          button("添加批注", () => {
            run(async (api) => {
              await api.fleetAnnotate({
                ...identity,
                filePath: selectedFile,
                lineNumber: Number(line),
                comment: comment.trim(),
              });
              setComment("");
              setLine("");
            }, "批注已提交。");
          }, disabled || !selectedFile || !validLine || !comment.trim()),
          button("退回修订", () => {
            run(async (api) => {
              await api.fleetRevision(identity);
              setCollection(null);
            }, "修订请求已提交。");
          }, disabled || !status.fleet.modelWired)
        ),
        jsx("h4", { children: "候选改动审阅" }),
        note("收集与确认不等于合并。合并需通过独立审批。"),
        row(
          button("收集改动", () => review("collect"), disabled),
          button("确认审阅", () => review("attest"), disabled),
          button("合并（独立审批）", () => review("merge"), disabled),
          button("丢弃改动", () => review("discard"), disabled)
        ),
        collection ? jsxs("div", {
          style: { ...sz67Muted, padding: 8, background: sz67Colors.surface, borderRadius: 8 },
          children: [
            note(`最近收集：${collection.changedFiles.length} 个文件`),
            note(`差异摘要：${sz67Text(collection.diffStat)}`),
            note(`差异标识：${sz67Text(collection.diffHash)}`),
            note(`候选提交：${sz67Text(collection.candidateCommit)}`),
          ],
        }) : null,
      ],
    });
  }

  function FleetSection(props: SectionProps67): HostElement67 {
    const { status, busy, run } = props;
    const [goal, setGoal] = React.useState("");
    const [repo, setRepo] = React.useState("");
    const [tasks, setTasks] = React.useState("");
    const [selected, setSelected] = React.useState("");
    const parsed = sz67ParseTasks(tasks);
    const disabled = busy || !sz67Available(status, "fleet");
    const sessions = status.fleet.sessions;
    const workers = sessions.flatMap((session) => session.workers.map((worker) => ({
      session, worker, key: JSON.stringify([session.fleetId, worker.workerId]),
    })));
    const current = workers.find((entry) => entry.key === selected) || workers[0];
    return section(
      "四 · Fleet / 并行工作单元",
      capability(status, "fleet"),
      !status.fleet.modelWired
        ? note("原生模型未接线，无法启动 Fleet 或退回修订。", true)
        : note("模型已接线。启动与审阅均由主进程处理。"),
      field("协作目标", goal, setGoal, "输入 Fleet 目标", 2),
      field("仓库根目录", repo, setRepo, "输入 repoRoot"),
      field("任务清单", tasks, setTasks, "id | 标题 | engine | 提示词", 5),
      note("每行一项：id | 标题 | engine | 提示词。任务 ID 必须唯一。"),
      parsed.error ? note(parsed.error, Boolean(tasks.trim())) : note(`已解析 ${parsed.items.length} 项任务。`),
      row(button("启动 Fleet", () => {
        run((api) => api.fleetLaunch({
          goal: goal.trim(), repoRoot: repo.trim(), tasks: parsed.items,
        }), "Fleet 启动请求已提交。");
      }, disabled || !status.fleet.modelWired || !goal.trim() || !repo.trim() ||
        Boolean(parsed.error), true)),
      jsx("h4", { children: `会话 · ${sessions.length}` }),
      sessions.length ? jsx("div", {
        children: sessions.map((session) => jsxs("div", {
          style: { ...sz67Box, background: sz67Colors.surface, padding: 10 },
          children: [
            jsx("strong", { children: sz67Text(session.goal) }),
            note(`会话状态：${sz67StatusWord(session.status)}`),
            row(button("中止 Fleet", () => {
              run((api) => api.fleetAbort(session.fleetId), "中止请求已提交。");
            }, disabled || /^(?:aborted|completed|failed|cancelled|merged|discarded)$/i.test(session.status))),
            session.workers.length ? jsx("div", {
              children: session.workers.map((worker) => {
                const key = JSON.stringify([session.fleetId, worker.workerId]);
                return jsxs("div", {
                  style: { padding: "8px 0", borderTop: `1px solid ${sz67Colors.line}` },
                  children: [
                    row(button(sz67Text(worker.title, worker.taskId), () => setSelected(key),
                      false, current?.key === key)),
                    note(`${sz67StatusWord(worker.status)} · 连接：${sz67StatusWord(worker.linkHealth)}`),
                    note(`改动 ${worker.changedFiles.length} 个文件 · 批注 ${worker.annotations.length} 条`),
                    worker.blockedBy?.length
                      ? note(`等待依赖：${worker.blockedBy.map((id) => sz67Text(id)).join("、")}`)
                      : null,
                  ],
                }, key);
              }),
            }) : note("暂无工作单元。"),
          ],
        }, session.fleetId)),
      }) : note("尚无 Fleet 会话。"),
      current ? jsx(WorkerDetail, {
        ...props, session: current.session, worker: current.worker,
      }, current.key) : null
    );
  }

  function OpenUiSection({ status }: SectionProps67): HostElement67 {
    const [source, setSource] = React.useState("");
    const [langSource, setLangSource] = React.useState("");
    React.useEffect(() => {
      setSource(sz67Example());
      try { setLangSource(typeof patterOpenUiExampleDsl === "function" ? patterOpenUiExampleDsl() : ""); } catch { setLangSource(""); }
    }, []);
    const available = sz67Available(status, "openui");
    const directives = sz67ParseCards(source);
    const components = sz67Names(OPENUI_COMPONENTS);
    const actions = sz67Names(OPENUI_ACTION_TYPES);
    return section(
      "五 · OpenUI / 声明式卡片",
      capability(status, "openui"),
      note(`白名单组件：${components.join("、") || "暂无"}`),
      note(`白名单动作：${actions.join("、") || "暂无"}`),
      note(`主进程动作：${status.openui.actionTypes.join("、") || "暂无"} · 已执行 ${status.openui.executedCount} 次`),
      note("示例在本地解析。只有明确点击卡片中的操作按钮才会真实提交，并进入主进程审批与幂等检查。"),
      note("青瓷组件库（react-lang）：14 组件，含柱/折线图表与表单；下方为 OpenUI Lang 示例，按钮点击走审批白名单+幂等，结果回注对话。"),
      field("OpenUI Lang 示例", langSource, setLangSource, "root = FlexLayout([...])", 6),
      langSource ? jsx(OpenUiLangCard, {
        body: langSource, segmentKey: "openui-workshop", closed: true, enabled: available,
        fallback: () => note("OpenUI Lang 解析失败，已回退（Markdown 原文）。", true),
      }) : null,
      field("旧版行式 DSL 示例（兼容）", source, setSource, "输入完整的 OpenUI 指令", 6),
      row(button("恢复示例", () => setSource(sz67Example()))),
      jsx(OpenCards, { directives, generating: false, enabled: available, segmentKey: "openui-workshop-legacy" })
    );
  }

  function DiagramSection({ status, busy, run }: SectionProps67): HostElement67 {
    const [type, setType] = React.useState("");
    const [title, setTitle] = React.useState("");
    const [nodes, setNodes] = React.useState("");
    const [diagram, setDiagram] = React.useState<Diagram67 | null>(null);
    const categories = Array.from(new Set(status.diagramCategories));
    const selected = categories.includes(type) ? type : categories[0] || "";
    const parsed = sz67ParseNodes(nodes);
    const available = sz67Available(status, "diagram");
    return section(
      "六 · Diagram / 编辑式图表",
      capability(status, "diagram"),
      note(`快速图 ${categories.length} 类 + 杂志级 ${status.trilogy620?.diagramTypeCount ?? 54} 类全量本地（模型用 editorial_diagram_design 工具产出）。预览使用隔离沙箱，导出支持 SVG/HTML/PNG。`),
      select("图表类别", selected, categories, setType, !available),
      field("图表标题", title, setTitle, "输入图表标题"),
      field("节点清单", nodes, setNodes, "id | label | sublabel", 5),
      note("每行一个节点：id | label | sublabel，副标题可省略。"),
      parsed.error ? note(parsed.error, Boolean(nodes.trim())) : note(`已解析 ${parsed.items.length} 个节点。`),
      row(button("生成图表", () => {
        const input = { title: title.trim(), diagramType: selected, nodes: parsed.items };
        run(async (api) => {
          const result = await api.diagramGenerate(input);
          if (!result?.diagramId || typeof result.standaloneHtml !== "string") {
            throw new Error("DIAGRAM_INVALID_RESULT");
          }
          setDiagram(result);
        }, "图表已生成。");
      }, busy || !available || !selected || !title.trim() || Boolean(parsed.error), true)),
      diagram
        ? jsx(DiagramView, { diagram, enabled: available }, diagram.diagramId)
        : note("生成后将在此预览，并可查看对比度报告与导出文件。")
    );
  }


  function TrilogySection({ status, busy, run }: SectionProps67): HostElement67 {
    const [features, setFeatures] = React.useState<{
      flags: Record<string, boolean>; discipline: string; note: string;
    } | null>(null);
    const [licenses, setLicenses] = React.useState<any[] | null>(null);
    const [showLicenses, setShowLicenses] = React.useState(false);
    const trilogy = status.trilogy620;
    React.useEffect(() => {
      let alive = true;
      const api = sz67Api();
      if (api?.featuresGet) {
        void api.featuresGet().then((value) => { if (alive) setFeatures(value); }, () => undefined);
      }
      return () => { alive = false; };
    }, []);
    const switchesView = features && typeof createFeatureSwitches620View === "function"
      ? jsx(createFeatureSwitches620View(host, {
          flags: features.flags,
          discipline: features.discipline,
          restartNote: features.note,
          onToggle: (name: string, value: boolean) => {
            run(async (api) => {
              const next = await api.featuresSet({ flags: { [name]: value } });
              setFeatures(next);
            }, "开关已保存，重启后生效。");
          },
          onDiscipline: (level: string) => {
            run(async (api) => {
              const next = await api.featuresSet({ discipline: level });
              setFeatures(next);
            }, "纪律强度已保存。");
          },
        }), {})
      : note("开关状态同步中…");
    return section(
      "七 · 6.2.0 三项目内置 / 开关与许可",
      note(trilogy
        ? `Superpowers ${trilogy.superpowersSkills.length} skills · OpenUI 青瓷组件 ${status.openui.componentCount ?? 14} 个 · Diagram ${trilogy.diagramTypeCount} 类全量本地 · 纪律强度 ${trilogy.discipline}`
        : "6.2.0 状态同步中…"),
      switchesView,
      row(button(showLicenses ? "收起第三方许可" : "第三方开源许可", () => {
        if (!showLicenses && !licenses) {
          run(async (api) => {
            const result = await api.licensesGet();
            setLicenses(Array.isArray(result?.entries) ? result.entries : []);
          }, "许可文本已载入。");
        }
        setShowLicenses(!showLicenses);
      }, busy)),
      showLicenses
        ? licenses
          ? jsx(createLicenses620View(host, licenses), {})
          : note("许可文本载入中…")
        : null
    );
  }

  function Environment(props: {
    mode: Mode67;
    status: Status67;
    motion: Motion67;
    exit: () => void;
    switchMode: (mode: Mode67) => void;
    muted: boolean;
    toggleAudio: () => void;
  }): HostElement67 {
    const { mode, status, motion } = props;
    return jsxs("div", {
      className: `sz67-stage-env ${mode === "garden" ? "sz67-garden" : "sz67-welcome"}`,
      "data-motion": motion,
      role: "dialog",
      "aria-label": mode === "garden" ? "苏州园林" : "苏州迎宾",
      style: {
        position: "fixed", inset: 0, zIndex: 1200,
        pointerEvents: "auto", overflow: "auto",
        background: mode === "garden"
          ? `radial-gradient(ellipse at 50% 36%, ${sz67Colors.panel}, ${sz67Colors.surface} 73%)`
          : `linear-gradient(155deg, ${sz67Colors.surface}, ${sz67Colors.panel})`,
        color: sz67Colors.ink,
      },
      children: [
        motion === "full" ? jsx("div", {
          className: "sz67-rain",
          "aria-hidden": true,
          style: {
            position: "absolute", inset: 0, overflow: "hidden",
            pointerEvents: "none", opacity: 0.25,
          },
          children: Array.from({ length: 24 }, (_, index) => jsx("span", {
            style: {
              position: "absolute",
              display: "block",
              top: `${(index * 37) % 96}%`,
              left: `${(index * 43 + 3) % 99}%`,
              height: 20 + (index % 5) * 9,
              width: 1,
              transform: "rotate(9deg)",
              background: `linear-gradient(transparent, ${sz67Colors.water})`,
            },
          }, `rain-${index}`)),
        }) : null,
        jsxs("div", {
          style: {
            position: "relative", minHeight: "100%", boxSizing: "border-box",
            maxWidth: 720, margin: "0 auto", padding: "24px clamp(16px, 5vw, 48px)",
            display: "flex", flexDirection: "column", justifyContent: "center",
          },
          children: [
            row(
              button("退出 · Esc", props.exit),
              button(mode === "garden" ? "切换迎宾" : "切换园林", () =>
                props.switchMode(mode === "garden" ? "welcome" : "garden")),
              button(props.muted ? "开启音频 · Alt+M" : "关闭音频 · Alt+M", props.toggleAudio)
            ),
            jsx("div", {
              style: { ...sz67Muted, textAlign: "center", letterSpacing: "0.2em" },
              children: mode === "garden" ? "苏州 · 园林" : "淅语 · 迎宾",
            }),
            jsx(MoonGate, { visual: status.visual, large: true }),
            jsx(WaterTank, { water: status.water }),
            note("Alt+Z 切换园林 · Esc 返回工作台。当前会话与应用上下文保持不变。"),
          ],
        }),
      ],
    });
  }

  const P6SuzhouCockpit = typeof createP6SuzhouCockpit === "function"
    ? createP6SuzhouCockpit({ React, jsx, jsxs, Fragment })
    : null;

  function Panel(): HostElement67 {
    const [status, setStatus] = React.useState<Status67 | null>(null);
    const [open, setOpen] = React.useState(false);
    const [classicMode, setClassicMode] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState("");
    const [error, setError] = React.useState("");
    const [mode, setMode] = React.useState<Mode67>("workbench");
    const [muted, setMuted] = React.useState(sz67Audio.muted);
    const [hidden, setHidden] = React.useState(document.hidden);
    const [reduced, setReduced] = React.useState(false);
    const [streaming, setStreaming] = React.useState(sz67StreamingCount > 0);
    const refreshRef = React.useRef<() => void>(() => undefined);
    const mounted = React.useRef(false);
    const actionLock = React.useRef(false);
    const thinkingRun = React.useRef<string | null>(null);
    const previousVisual = React.useRef<Visual67 | null>(null);

    React.useEffect(() => {
      mounted.current = true;
      let alive = true;
      let loading = false;
      let again = false;
      let unsubscribe: (() => void) | undefined;
      const query = typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
      const updateReduced = () => setReduced(Boolean(query?.matches));
      updateReduced();
      query?.addEventListener?.("change", updateReduced);
      sz67StreamingListeners.add(setStreaming);
      setStreaming(sz67StreamingCount > 0);

      const refresh = async () => {
        if (!alive) return;
        if (loading) {
          again = true;
          return;
        }
        loading = true;
        try {
          const next = await sz67ReadStatus();
          if (!alive) return;
          if (next.enabled) {
            sz67ObserveVisual(next.visual, previousVisual.current, thinkingRun);
            previousVisual.current = { ...next.visual };
          } else {
            previousVisual.current = null;
            thinkingRun.current = null;
            sz67Audio.silence();
            setOpen(false);
          }
          if (!next.enabled || !sz67Available(next, "suzhou")) setMode("workbench");
          setStatus(next);
        } catch {
          if (!alive) return;
          previousVisual.current = null;
          thinkingRun.current = null;
          sz67Audio.silence();
          setMode("workbench");
          setStatus(null);
        } finally {
          loading = false;
          if (alive && again) {
            again = false;
            void refresh();
          }
        }
      };

      refreshRef.current = () => { void refresh(); };
      const visibility = () => {
        setHidden(document.hidden);
        if (document.hidden) sz67Audio.silence();
        else {
          if (!sz67Audio.muted) sz67Audio.startRain();
          void refresh();
        }
      };
      document.addEventListener("visibilitychange", visibility);
      try {
        unsubscribe = sz67Api()?.onState(() => { void refresh(); });
      } catch {
        /* 订阅暂不可用时仍保留轮询兜底。 */
      }
      void refresh();
      const timer = window.setInterval(() => {
        if (!document.hidden) void refresh();
      }, 5000);

      return () => {
        alive = false;
        mounted.current = false;
        refreshRef.current = () => undefined;
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", visibility);
        query?.removeEventListener?.("change", updateReduced);
        sz67StreamingListeners.delete(setStreaming);
        try { unsubscribe?.(); } catch { /* 主进程可能已经退出。 */ }
        sz67Audio.silence();
        previousVisual.current = null;
        thinkingRun.current = null;
      };
    }, []);

    const studioSeen = React.useRef<string>("");
    React.useEffect(() => {
      const req = status?.trilogy620?.openStudioRequest;
      if (!req || req.at === studioSeen.current) return;
      studioSeen.current = req.at;
      // open_studio real effect (6.2.0): open the ecosystem drawer
      // in classic mode where OpenUI/Diagram/trilogy sections live.
      setOpen(true);
      setClassicMode(true);
      setMessage(`已打开生态工坊：${req.tab}`);
    }, [status?.trilogy620?.openStudioRequest?.at]);
    const themeOn = Boolean(status?.enabled && status.flags.suzhouUi);
    const suzhou = Boolean(status && sz67Available(status, "suzhou"));

    React.useEffect(() => {
      if (typeof document === "undefined" || typeof window === "undefined") return;
      let alive = true;
      let gwRunning = false;
      let gwPort = 8787;
      let appVersion = "6.2.0";
      let preview = false;
      let cachedFooter: Element | null = null;
      const bridge = (window as unknown as {
        patter?: {
          gateway?: { status?: () => Promise<{ running?: boolean; port?: number }> };
          updater?: { getState?: () => Promise<{ currentVersion?: string; isPreview?: boolean }> };
        };
      }).patter;

      const patchFooter = () => {
        if (!cachedFooter?.isConnected) cachedFooter = document.querySelector(".sb-footer-row");
        const footer = cachedFooter;
        if (!footer) return;
        const spans = Array.from(footer.children).filter(
          (el): el is HTMLElement => el instanceof HTMLElement && el.tagName === "SPAN"
        );
        const statusSpan = spans[0];
        if (statusSpan) {
          const dot = statusSpan.querySelector("span.dot");
          if (dot) {
            if (dot.classList.contains("err")) dot.classList.remove("err");
            if (dot.classList.contains("muted")) dot.classList.remove("muted");
            if (!dot.classList.contains("ripple-live")) dot.classList.add("ripple-live");
          }
          const textNodes = Array.from(statusSpan.childNodes).filter(
            (n): n is Text => n.nodeType === 3
          );
          if (textNodes.length >= 2) {
            const want0 = gwRunning ? "云端直连 · 桥接 :" : "云端直连";
            const want1 = gwRunning ? String(gwPort) : "";
            if (textNodes[0].nodeValue !== want0) textNodes[0].nodeValue = want0;
            if (textNodes[1].nodeValue !== want1) textNodes[1].nodeValue = want1;
          } else if (textNodes.length === 1) {
            const want = gwRunning ? `云端直连 · 桥接 :${gwPort}` : "云端直连";
            if (textNodes[0].nodeValue !== want) textNodes[0].nodeValue = want;
          }
          const nextTitle = gwRunning
            ? `云端直连模式（已按需开启本机 CLI 桥接 :${gwPort}）`
            : "云端直连模式（直连各大中转站与云端服务，未占用本机 8787 端口）";
          if (statusSpan.title !== nextTitle) statusSpan.title = nextTitle;
        }
        const versionSpan = spans[1];
        if (versionSpan) {
          const wantVer = (preview ? "预览 " : "") + "v" + appVersion;
          const tNode = Array.from(versionSpan.childNodes).find((n): n is Text => n.nodeType === 3);
          if (tNode) {
            if (tNode.nodeValue !== wantVer) tNode.nodeValue = wantVer;
          } else if (versionSpan.textContent !== wantVer) {
            versionSpan.textContent = wantVer;
          }
        }
      };

      const syncMeta = async () => {
        try {
          const gw = await bridge?.gateway?.status?.();
          if (alive && gw && typeof gw === "object") {
            gwRunning = Boolean(gw.running);
            if (typeof gw.port === "number" && gw.port > 0) gwPort = gw.port;
          }
        } catch { /* ignore */ }
        try {
          const upd = await bridge?.updater?.getState?.();
          if (alive && upd && typeof upd.currentVersion === "string" && upd.currentVersion.trim()) {
            preview = Boolean(upd.isPreview);
            appVersion = upd.currentVersion.trim().replace(/^v/i, "");
          }
        } catch { /* ignore */ }
        if (alive) patchFooter();
      };

      patchFooter();
      void syncMeta();
      const poll = window.setInterval(() => {
        if (!document.hidden) void syncMeta();
      }, 4500);
      const observer = typeof MutationObserver !== "undefined"
        ? new MutationObserver(records => {
            if (!alive) return;
            // Streaming text elsewhere should not trigger footer work.
            if (!cachedFooter?.isConnected || records.some(r => cachedFooter?.contains(r.target))) patchFooter();
          })
        : null;
      if (observer && document.body) {
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }
      const onOtherDrawer = (event: Event) => {
        const detail = (event as CustomEvent)?.detail;
        if (detail && detail !== "stage67") setOpen(false);
      };
      window.addEventListener("patter:drawer-open", onOtherDrawer);
      return () => {
        alive = false;
        window.clearInterval(poll);
        observer?.disconnect();
        window.removeEventListener("patter:drawer-open", onOtherDrawer);
      };
    }, []);

    React.useEffect(() => {
      if (!themeOn) return;
      const root = document.documentElement;
      const owned = !root.classList.contains("patter-suzhou-ui");
      if (owned) root.classList.add("patter-suzhou-ui");
      return () => {
        if (owned) root.classList.remove("patter-suzhou-ui");
      };
    }, [themeOn]);

    React.useEffect(() => {
      if (typeof document === "undefined") return;
      const root = document.documentElement;
      const active = Boolean(themeOn && !classicMode && mode === "workbench" && P6SuzhouCockpit);
      if (active) root.classList.add("p6-cockpit-active");
      else root.classList.remove("p6-cockpit-active");
      return () => {
        root.classList.remove("p6-cockpit-active");
      };
    }, [themeOn, classicMode, mode]);

    const toggleAudio = () => {
      const wasMuted = sz67Audio.muted;
      const next = sz67Audio.toggle();
      setMuted(next);
      if (wasMuted && next) setError("音频环境暂不可用，仍保持静音。");
    };

    React.useEffect(() => {
      if (!status?.enabled) return;
      const onKey = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.repeat || event.isComposing) return;
        if (event.key === "Escape") {
          if (mode !== "workbench") {
            event.preventDefault();
            setMode("workbench");
          } else if (open) {
            event.preventDefault();
            setOpen(false);
          }
          return;
        }
        const target = event.target;
        if (target instanceof Element && (
          target.closest("input,textarea,select,[contenteditable]:not([contenteditable='false'])") ||
          (target instanceof HTMLElement && target.isContentEditable)
        )) return;
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const key = event.key.toLowerCase();
        if (key === "m" || event.code === "KeyM") {
          event.preventDefault();
          toggleAudio();
        } else if (suzhou && (key === "z" || event.code === "KeyZ")) {
          event.preventDefault();
          setMode((previous) => previous === "garden" ? "workbench" : "garden");
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [status?.enabled, suzhou, mode, open]);

    const run: SectionProps67["run"] = (work, success) => {
      if (actionLock.current || !status?.enabled) return;
      actionLock.current = true;
      setBusy(true);
      setError("");
      setMessage("");
      void (async () => {
        try {
          const api = sz67Api();
          if (!api) throw new Error("STAGE67_UNAVAILABLE");
          await work(api);
          if (mounted.current) setMessage(success || "请求已处理。");
        } catch (failure) {
          if (mounted.current) setError(sz67SafeError(failure));
        } finally {
          actionLock.current = false;
          if (mounted.current) {
            setBusy(false);
            refreshRef.current();
          }
        }
      })();
    };

    if (!status?.enabled) return null;
    const effectiveMode: Mode67 = suzhou ? mode : "workbench";
    const motion = sz67MotionLevel(
      effectiveMode,
      status.visual,
      reduced,
      hidden,
      sz67FleetRunning(status.fleet.sessions)
    );
    const motionLabel: Record<Motion67, string> = {
      full: "完整", light: "轻量", essential: "必要",
      static: "静态", suspended: "已暂停",
    };
    const shared = { status, busy, run };
    const overlay = effectiveMode !== "workbench";

    if (themeOn && !classicMode && !overlay && P6SuzhouCockpit) {
      return jsx(P6SuzhouCockpit, {
        ecoStatus: status,
        muted,
        onToggleAudio: toggleAudio,
        onOpenGarden: () => setMode("garden"),
        onExitToClassic: () => setClassicMode(true),
        motionLevel: motion
      });
    }

    return jsxs("div", {
      className: "sz67-root",
      "data-motion": motion,
      "data-mode": effectiveMode,
      style: {
        position: "fixed", inset: 0, zIndex: overlay ? 1200 : 820,
        pointerEvents: "none", color: sz67Colors.ink,
        fontFamily: "inherit", fontSize: 14, lineHeight: 1.6,
      },
      children: [
        (themeOn && classicMode && !overlay) ? jsx("button", {
          type: "button",
          className: "p6-btn p6-btn--primary p6-btn--sm p6-return-pill",
          onClick: () => setClassicMode(false),
          children: "返回天青驾驶舱"
        }) : null,
        !overlay ? jsx("button", {
          type: "button",
          "aria-expanded": open,
          "aria-label": "生态 · 苏州",
          onClick: () => setOpen((previous) => {
            const next = !previous;
            if (next && typeof window !== "undefined") {
              try { window.dispatchEvent(new CustomEvent("patter:drawer-open", { detail: "stage67" })); } catch { /* ignore */ }
            }
            return next;
          }),
          style: {
            position: "fixed", right: 22, bottom: 94,
            pointerEvents: "auto", zIndex: 820,
            border: `1px solid ${sz67Colors.line}`,
            borderRadius: 24, padding: "10px 17px",
            color: sz67Colors.ink, background: sz67Colors.panel,
            boxShadow: "0 5px 24px rgba(24,62,50,0.14)",
            cursor: "pointer", font: "inherit", fontWeight: 600,
          },
          children: "生态 · 苏州",
        }) : null,
        open ? jsxs("aside", {
          className: "sz67-mirror",
          "aria-label": "生态 · 苏州控制面板",
          style: {
            display: overlay ? "none" : "block",
            pointerEvents: "auto", position: "fixed",
            right: "min(18px, 3vw)", bottom: 150,
            width: "min(540px, 94vw)",
            maxHeight: "calc(100dvh - 166px)",
            boxSizing: "border-box",
            overflowY: "auto", overscrollBehavior: "contain",
            padding: "0 14px 8px", borderRadius: 20,
            border: `1px solid ${sz67Colors.line}`,
            background: sz67Colors.surface,
            boxShadow: "0 18px 68px rgba(20,53,44,0.2)",
          },
          children: [
            jsxs("div", {
              style: {
                position: "sticky", top: 0, zIndex: 2,
                padding: "10px 0", marginBottom: 8,
                background: sz67Colors.surface,
              },
              children: [
                jsxs("div", {
                  style: { ...sz67Row, margin: 0, justifyContent: "space-between" },
                  children: [
                    jsx("strong", { style: { fontSize: 18 }, children: "生态 · 苏州" }),
                    row(
                      button("刷新", () => refreshRef.current(), busy),
                      button("关闭", () => setOpen(false))
                    ),
                  ],
                }),
                busy || error || message ? jsx("div", {
                  role: error ? "alert" : "status",
                  style: { ...sz67Muted, color: error ? sz67Colors.danger : sz67Colors.muted },
                  children: busy ? "正在处理，请留意主进程审批…" : error || message,
                }) : null,
              ],
            }),
            section(
              "一 · 苏州三层模式",
              capability(status, "suzhou"),
              row(
                button("工作台", () => setMode("workbench"), !suzhou, effectiveMode === "workbench"),
                button("迎宾", () => setMode("welcome"), !suzhou),
                button("园林 · Alt+Z", () => setMode("garden"), !suzhou)
              ),
              jsx(MoonGate, { visual: status.visual }),
              jsx(WaterTank, { water: status.water }),
              row(
                note(`动效：${motionLabel[motion]}`),
                button(muted ? "开启音频 · Alt+M" : "关闭音频 · Alt+M", toggleAudio)
              ),
              note(`存储主题：${sz67Text(status.theme.stored)} · 当前呈现：${
                status.theme.effective === "suzhou" ? "苏州" : "原主题"
              }`),
              note(sz67Notice(status.theme.migrationNote, "主题迁移仅改变视觉契约。")),
              note("苏州模式将 light / paper / dark 的视觉统一到苏州。关闭 suzhouUi 开关即可恢复原三主题，用户存储的 theme 设置值未被覆盖。")
            ),
            jsx(DesignSection, shared),
            jsx(HarnessSection, shared, status.harness?.sessionId || "no-harness"),
            jsx(FleetSection, shared),
            jsx(OpenUiSection, shared),
            jsx(DiagramSection, shared),
            jsx(TrilogySection, shared),
          ],
        }) : null,
        overlay ? jsx(Environment, {
          mode: effectiveMode,
          status,
          motion,
          exit: () => setMode("workbench"),
          switchMode: setMode,
          muted,
          toggleAudio,
        }) : null,
      ],
    });
  }

  function wrapRichMessageBody(Original: unknown): unknown {
    function RichDiagram(props: {
      body: string;
      original: string;
      closed: boolean;
      originalProps: RichProps67;
    }): HostElement67 {
      const [result, setResult] = React.useState<{
        source: string;
        diagram: Diagram67 | null;
        failed: boolean;
      } | null>(null);

      React.useEffect(() => {
        let alive = true;
        if (!props.closed) return;
        const input = sz67DiagramInput(props.body);
        if (!input) {
          setResult({ source: props.body, diagram: null, failed: true });
          return;
        }
        void sz67CachedDiagram(props.body, input).then(
          (diagram) => {
            if (alive) setResult({ source: props.body, diagram, failed: false });
          },
          () => {
            if (alive) setResult({ source: props.body, diagram: null, failed: true });
          }
        );
        return () => { alive = false; };
      }, [props.body, props.closed]);

      if (!props.closed) return note("图表内容生成中…");
      if (!result || result.source !== props.body) return note("正在生成图表预览…");
      if (result.failed || !result.diagram) {
        return jsx(Original, { ...props.originalProps, content: props.original });
      }
      return jsx(DiagramView, {
        diagram: result.diagram,
        enabled: true,
      }, result.diagram.diagramId);
    }

    return function WrappedRichMessageBody(props: RichProps67): HostElement67 {
      const [access, setAccess] = React.useState<Availability67 | null>(sz67Access);
      const isStreaming = Boolean(props.streaming);

      React.useEffect(() => {
        let alive = true;
        const listener = (value: Availability67) => {
          if (alive) setAccess(value);
        };
        sz67AccessListeners.add(listener);
        if (sz67Access) listener(sz67Access);
        else void sz67ReadStatus().catch(() => undefined);
        return () => {
          alive = false;
          sz67AccessListeners.delete(listener);
        };
      }, []);

      React.useEffect(() => {
        if (!isStreaming) return;
        sz67ChangeStreaming(1);
        return () => sz67ChangeStreaming(-1);
      }, [isStreaming]);

      if (
        !access ||
        (!access.openui && !access.diagram) ||
        typeof props.content !== "string" ||
        !props.content
      ) return jsx(Original, { ...props });

      let segments: MessageSegment[];
      try {
        segments = segmentMessage(props.content);
      } catch {
        return jsx(Original, { ...props });
      }
      if (!Array.isArray(segments) || !segments.length) {
        return jsx(Original, { ...props });
      }
      const prepared = segments.map((segment) => ({
        segment,
        ...sz67SegmentBody(segment),
      }));
      const hasExtension = prepared.some(({ kind }) =>
        (kind === "openui" && access.openui) ||
        (kind === "diagram" && access.diagram)
      );
      if (!hasExtension) return jsx(Original, { ...props });

      return jsx(Fragment, {
        children: prepared.map(({ segment, kind, body, original, closed }, index) => {
          const key = segment.key || `segment-${index}`;
          const originalProps = {
            ...props,
            content: original,
            streaming: Boolean(isStreaming && index === prepared.length - 1),
          };
          if (kind === "openui" && access.openui) {
            const supplied = sz67Directives(segment.directives);
            const directives = supplied.length ? supplied : sz67ParseCards(body);
            const isLang = /^\s*root\s*=/m.test(body) || /^\s*[A-Za-z_$][\w$]*\s*=\s*[A-Z]/.test(body);
            if (isLang) {
              return jsx(OpenUiLangCard, {
                body,
                segmentKey: key,
                closed,
                enabled: true,
                fallback: () => directives.length
                  ? jsx(OpenCards, { directives, generating: false, enabled: true, segmentKey: key })
                  : jsx(Original, originalProps),
              }, key);
            }
            if (!directives.length && closed) return jsx(Original, originalProps, key);
            return jsx(OpenCards, {
              directives,
              generating: !closed,
              enabled: true,
              segmentKey: key,
            }, key);
          }
          if (kind === "diagram" && access.diagram) {
            return jsx(RichDiagram, {
              body, original, closed, originalProps,
            }, key);
          }
          return jsx(Original, originalProps, key);
        }),
      });
    };
  }

  return { Panel, wrapRichMessageBody };
}
