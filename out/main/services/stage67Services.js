// Stage 6+7 (PR-24B/25/23/26/27 + Suzhou v9) service facade.
//
// Single controlled entry point for ecosystem capabilities.
// Boundaries (audit E-01..E-06, risk 9 three execution systems):
// - Fleet never executes tools itself: worker execution goes through
// stage4 runGoalWithSignal (NativeAgentRuntime -> ToolRegistry
//.invoke -> unified approval); worktrees go through the stage3
// approval-gated facade; merge needs stage3 attest + merge cards.
// Production model is not wired, so fleet launch fails closed
// with NATIVE_MODEL_NOT_WIRED before any worktree is created.
// - Engineering harness state is persisted in patter.db settings
// (survives restart, downgrade-transparent, no schema change);
// the gate runs inside ToolRegistry.invoke before PR-14 approval.
// - OpenUI actions are typed + allowlisted, approved once, and
// idempotency-recorded persistently; rendering has no effects.
// - Diagram generation is pure local compute; export writes a file
// only after unified approval binding path + content hash.
// - Suzhou visual state is projected from real run/approval/quota
// records; no fake water level, no fake completion ceremony.
"use strict";
const node_fs = require("node:fs");
const node_path = require("node:path");
const node_crypto = require("node:crypto");
const { DesignMdRegistry} = require("../../stage12/main/ecosystem/designMdRegistry.js");
const { EngineeringHarnessService} = require("../../stage12/main/ecosystem/engineeringHarnessService.js");
const { AgentFleetOrchestrator} = require("../../stage12/main/ecosystem/agentFleetOrchestrator.js");
const {
EditorialDiagramService,
SUPPORTED_DIAGRAM_CATEGORIES,
assertDiagramExportSafe
} = require("../../stage12/main/ecosystem/editorialDiagramService.js");
const { adaptRealRunVisualState} = require("../../stage12/main/ecosystem/agentVisualState.js");
const { OPENUI_ACTION_TYPES} = require("../../stage12/shared/ecosystem/openUiSegmenter.js");

const SETTINGS = {
designPresetId: "stage67.designPresetId",
harnessSession: "stage67.harnessSession",
fleetSessions: "stage67.fleetSessions",
openuiExecuted: "stage67.openuiExecuted"
};

function fail(code, message) {
throw new Error(`${code}: ${message}`);
}
function bounded(value, max) {
const text = typeof value === "string"? value: "";
return text.slice(0, max);
}
function sha256(text) {
return node_crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

class Stage67Services {
#db;
#flags;
#stage3;
#stage4;
#stage5;
#toolRegistry;
#getUsageAnalytics;
#dialog;
#onStateChanged;
#acpReview;
#fleetCliAdapters;
#design = new DesignMdRegistry();
#diagram = new EditorialDiagramService();
#harness;
#fleet;
#fleetHandles = new Map(); // `${fleetId}/${workerId}` -> stage3 worktree handle (never sent to renderer)
#fleetBundles = new Map(); // `${fleetId}/${workerId}` -> collected review bundle
#diagramCache = new Map(); // diagramId -> {output, request}
#started = false;
#disposed = false;

constructor(deps) {
this.#db = deps.db;
this.#flags = deps.flags;
this.#stage3 = deps.stage3;
this.#stage4 = deps.stage4;
this.#stage5 = deps.stage5?? null;
this.#toolRegistry = deps.toolRegistry;
this.#getUsageAnalytics = deps.getUsageAnalytics?? null;
this.#dialog = deps.dialog?? null;
this.#onStateChanged = deps.onStateChanged?? (() => {});
this.#acpReview = deps.acpReview?? null;
this.#fleetCliAdapters = deps.fleetCliAdapters?? null;
this.#harness = new EngineeringHarnessService({
load: () => this.#readJsonSetting(SETTINGS.harnessSession),
save: (state) => this.#writeJsonSetting(SETTINGS.harnessSession, state),
clear: () => { try { this.#db.setSetting(SETTINGS.harnessSession, "");} catch {}}
});
this.#fleet = new AgentFleetOrchestrator({
maxConcurrentWorkers: 3,
worktreeBridge: {
createWorkerWorktree: async (repoRoot, workerId, branchName) => {
// Approval-gated stage3 facade; handle stays in main.
const handle = await this.#stage3.createWorktree(repoRoot, workerId, { branchName});
this.#pendingHandles.set(workerId, handle);
return handle.worktreePath;
},
getWorktreeDiff: async (worktreePath) => {
const entry = [...this.#fleetHandles.entries(),...this.#pendingHandles.entries()]
.find(([, h]) => h.worktreePath === worktreePath);
if (!entry) fail("FLEET_WORKTREE_UNKNOWN", "worktree handle not registered in main process");
const bundle = await this.#stage3.collectWorktreeReview(entry[1]);
return {
changedFiles: bundle.changedFiles,
diffText: bounded(bundle.unifiedDiff, 120000),
diffHash: bundle.diffHash
};
}
},
executorBridge: {
executeWorkerTask: async ({ workerId, engine, modelId, worktreePath, prompt, soulMarkdown, memoryMarkdown, signal, onProgress, onLog}) => {
if (engine!== "native") {
const adapter = this.#fleetCliAdapters?.[engine];
if (typeof adapter === "function") {
return adapter({ workerId, worktreePath, prompt, modelId, signal, onProgress, onLog});
}
return { ok: false, summary: `FLEET_ENGINE_NOT_WIRED: ${engine} 执行后端未接线（外部 Agent 管理器不作为执行系统），未执行`};
}
onProgress(`Worker 已汇入 Native Runtime${modelId ? `（指定模型 ${modelId}）` : ""}…`);
const skillInstructions = [
soulMarkdown? bounded(soulMarkdown, 8000): "",
memoryMarkdown? bounded(memoryMarkdown, 8000): "",
bounded(this.buildPromptBlock({ workspacePath: worktreePath}), 8000)
].filter(Boolean);
const result = await this.#stage4.runGoalWithSignal(
{
goal: prompt,
workspaceRoot: worktreePath,
conversationId: `fleet-${workerId}`,
skillInstructions,
...(modelId ? { manualModelId: modelId } : {}),
onActivity: (evt) => {
if (!evt?.text) return;
onLog?.(evt.level || "step", evt.text);
if (evt.level === "step") onProgress(evt.text);
}
},
signal
);
const status = result?.status?? result?.state?? result?.snapshot?.status?? result?.snapshot?.state?? "";
const ok = status === "completed" || status === "DELIVERED";
const rawSummary = result?.summary?? result?.finalText?? result?.error?? `Native Runtime 终态：${status || "未知"}`;
return {
ok,
resolvedModelId: modelId || undefined,
summary: bounded(String(rawSummary), 1000)
};
}
},
onFleetUpdate: (snapshot) => {
this.#bindFleetHandles(snapshot);
this.#persistFleetSessions();
this.#emitState();
}
});
this.#pendingHandles = new Map();
}
#pendingHandles;

start() {
if (this.#started || this.#disposed) return this.status();
this.#started = true;
// Restore persisted fleet snapshots; running/queued workers are
// marked interrupted, never auto-resumed (audit E-04).
try {
const saved = this.#readJsonSetting(SETTINGS.fleetSessions);
if (Array.isArray(saved) && saved.length) this.#fleet.restoreSessions(saved.slice(0, 20));
} catch {}
// Diagram tool + harness gate + evidence hook at the single
// tool entry. Registration interlocks live in ToolRegistry.
this.#toolRegistry.setStage67Deps({
generateDiagram: (request) => this.generateDiagram(request)
});
this.#toolRegistry.setStage67Gate((tool) => {
if (!this.#flags.isEnabled("engineeringHarness")) return { allowed: true};
return this.#harness.assertToolAllowed({
name: tool.name,
riskLevel: tool.riskLevel,
source: tool.source
});
});
this.#toolRegistry.setToolExecutedHook((event) => {
if (!this.#flags.isEnabled("engineeringHarness")) return;
if (event.name!== "workspace.runCommand" && event.name!== "script.run") return;
const session = this.#harness.getSession();
if (!session || session.phase === "COMPLETED") return;
const exitCode = typeof event.data?.exitCode === "number"
? event.data.exitCode
: event.ok? 0: 1;
try {
this.#harness.recordEvidence({
command: `${event.name}（统一工具管线真实执行）`,
passed: event.ok && exitCode === 0,
exitCode,
summary: bounded(event.summary, 500),
capturedAt: new Date().toISOString(),
source: "tool-run",
taskRef: event.runId?? session.sessionId
});
this.#emitState();
} catch {}
});
return this.status();
}

async dispose() {
this.#disposed = true;
try { this.#toolRegistry.setStage67Gate(null);} catch {}
try { this.#toolRegistry.setToolExecutedHook(null);} catch {}
try { this.#toolRegistry.setStage67Deps(null);} catch {}
return { settled: true, activeRunIds: this.activeRunIds()};
}

activeRunIds() {
const ids = [];
for (const session of this.#fleet.listSessions()) {
if (session.status === "running") ids.push(session.fleetId);
}
return ids;
}

// ---- settings-backed persistence ----
#readJsonSetting(key) {
try {
const raw = this.#db.getSetting(key, "");
if (!raw) return null;
return JSON.parse(raw);
} catch {
return null;
}
}
#writeJsonSetting(key, value) {
this.#db.setSetting(key, JSON.stringify(value));
}
#emitState() {
try { this.#onStateChanged();} catch {}
}

// ---- capabilities ----
#flag(name) { return this.#flags.isEnabled(name);}
capability(name) {
const off = (flag) => ({ available: false, reason: `feature ${flag} is off`});
switch (name) {
case "design":
return this.#flag("designRegistry")? { available: true, reason: ""}: off("designRegistry");
case "harness":
if (!this.#flag("engineeringHarness")) return off("engineeringHarness");
if (!this.#flag("unifiedApproval")) return { available: false, reason: "engineeringHarness requires unifiedApproval（双门禁）"};
return { available: true, reason: ""};
case "fleet": {
if (!this.#flag("agentFleet")) return off("agentFleet");
for (const flag of ["unifiedApproval", "worktreeIsolation", "nativeAgentRuntime", "workstationDb"]) {
if (!this.#flag(flag)) return { available: false, reason: `agentFleet requires ${flag}`};
}
const runtime = this.#stage4.runtimeCapability();
if (!runtime.ok) return { available: false, reason: runtime.reason};
if (!this.#stage4.status().modelWired) {
return { available: false, reason: "NATIVE_MODEL_NOT_WIRED: 生产模型适配未接线，Fleet 启动失败关闭（不创建 Worktree）"};
}
return { available: true, reason: ""};
}
case "openui":
if (!this.#flag("openUiCards")) return off("openUiCards");
return {
available: true,
reason: this.#flag("unifiedApproval")? "": "卡片可渲染；Action 执行需要 unifiedApproval"
};
case "diagram":
if (!this.#flag("editorialDiagrams")) return off("editorialDiagrams");
return {
available: true,
reason: this.#flag("unifiedApproval")? "": "可生成预览；模型工具与导出需要 unifiedApproval"
};
case "suzhou":
return this.#flag("suzhouUi")? { available: true, reason: ""}: off("suzhouUi");
default:
return { available: false, reason: "unknown capability"};
}
}
#assertCapability(name, code) {
const cap = this.capability(name);
if (!cap.available) fail(code, cap.reason);
return cap;
}

status() {
const flags = {
designRegistry: this.#flag("designRegistry"),
engineeringHarness: this.#flag("engineeringHarness"),
agentFleet: this.#flag("agentFleet"),
openUiCards: this.#flag("openUiCards"),
editorialDiagrams: this.#flag("editorialDiagrams"),
suzhouUi: this.#flag("suzhouUi"),
unifiedApproval: this.#flag("unifiedApproval"),
workstationStudio: this.#flag("workstationStudio")
};
const enabled = flags.designRegistry || flags.engineeringHarness || flags.agentFleet
|| flags.openUiCards || flags.editorialDiagrams || flags.suzhouUi;
const storedTheme = (() => { try { return this.#db.getTheme();} catch { return "light";}})();
return {
enabled,
flags,
capabilities: {
design: this.capability("design"),
harness: this.capability("harness"),
fleet: this.capability("fleet"),
openui: this.capability("openui"),
diagram: this.capability("diagram"),
suzhou: this.capability("suzhou")
},
design: {
presets: this.#design.listPresets().map((p) => ({
id: p.id, name: p.name, summary: p.summary,
scope: p.scope?? "", version: p.version?? "", source: p.source
})),
activePresetId: this.#db.getSetting(SETTINGS.designPresetId, "") || null
},
harness: this.#harness.getSession(),
fleet: {
sessions: this.#fleet.listSessions(),
modelWired: this.#stage4.status().modelWired === true,
terminalWired: false
},
visual: this.#visualState(),
water: this.#waterLevel(),
theme: {
stored: storedTheme,
effective: flags.suzhouUi? "suzhou": "legacy",
migrationNote: flags.suzhouUi
? `苏州唯一主题生效中；你原有的「${storedTheme}」主题设置仍保存在本机、未被覆盖，关闭 suzhouUi 开关即恢复原三主题。`
: "旧三主题（light/paper/dark）按原设置生效；开启 suzhouUi 后视觉归一为苏州主题，原设置保留不覆盖。"
},
diagramCategories: [...SUPPORTED_DIAGRAM_CATEGORIES],
openui: {
actionTypes: [...OPENUI_ACTION_TYPES],
executedCount: this.#openuiExecuted().length
}
};
}

#visualState() {
let run = null;
let pendingApprovals = 0;
try {
const runs = this.#db.v2.listRuns({ limit: 10});
run = runs.find((r) => ["planning", "running", "waiting_approval", "waiting_budget", "paused", "cancelling"].includes(r.status))
?? runs[0]?? null;
pendingApprovals = this.#db.v2.listApprovals({ status: "pending", limit: 20}).length;
} catch {}
const harness = this.#harness.getSession();
const evidenceVerified = harness
? (harness.evidence?? []).some((e) => e.passed) || harness.verificationEvidence?.passed === true
: undefined;
return adaptRealRunVisualState({
runId: run?.id?? null,
status: run?.status?? null,
engineeringMode: Boolean(harness && harness.phase!== "COMPLETED"),
evidenceVerified,
pendingApprovals
});
}

#waterLevel() {
const empty = { level: null, label: "待同步", balanceUsd: null, baselineUsd: null, todayPaidCny: 0, todayCalls: 0};
if (!this.#getUsageAnalytics) return empty;
try {
const analytics = this.#getUsageAnalytics();
let balance = 0;
let baseline = 0;
for (const pool of analytics.pools?? []) {
if (typeof pool.balanceUsd === "number" && typeof pool.baselineUsd === "number" && pool.baselineUsd > 0) {
balance += Math.max(0, pool.balanceUsd);
baseline += pool.baselineUsd;
}
}
if (baseline <= 0) {
return {...empty, todayPaidCny: analytics.todayPaidCny?? 0, todayCalls: analytics.todayCalls?? 0};
}
const level = Math.max(0, Math.min(1, balance / baseline));
return {
level,
label: `额度水位 ${Math.round(level * 100)}%`,
balanceUsd: Number(balance.toFixed(2)),
baselineUsd: Number(baseline.toFixed(2)),
todayPaidCny: analytics.todayPaidCny?? 0,
todayCalls: analytics.todayCalls?? 0
};
} catch {
return empty;
}
}

// ---- PR-24B Design Registry ----
designListPresets() {
this.#assertCapability("design", "DESIGN_CAPABILITY_DISABLED");
return this.status().design;
}
designSetPreset(presetId) {
this.#assertCapability("design", "DESIGN_CAPABILITY_DISABLED");
if (presetId!== null && presetId!== undefined && presetId!== "") {
if (!this.#design.getPreset(String(presetId))) {
fail("DESIGN_PRESET_UNKNOWN", `未知设计预设：${bounded(String(presetId), 80)}（未静默回退）`);
}
this.#db.setSetting(SETTINGS.designPresetId, String(presetId));
} else {
this.#db.setSetting(SETTINGS.designPresetId, "");
}
this.#emitState();
return this.status().design;
}
designResolve(workspaceRoot) {
this.#assertCapability("design", "DESIGN_CAPABILITY_DISABLED");
const resolved = this.#design.resolveActiveDesignContract({
workspaceRoot: typeof workspaceRoot === "string" && workspaceRoot? workspaceRoot: undefined,
presetId: this.#db.getSetting(SETTINGS.designPresetId, "") || undefined
});
return {
preset: resolved.preset
? { id: resolved.preset.id, name: resolved.preset.name, source: resolved.preset.source}
: null,
warning: resolved.warning
};
}

/**
* System-prompt block for agentToolLoop: design contract (only
* when designRegistry on) + harness bootstrap (only with an active
* session) + OpenUI emission contract (only when openUiCards on).
* All project content is marked low-privilege.
*/
buildPromptBlock({ workspacePath} = {}) {
const parts = [];
if (this.#flag("designRegistry")) {
const injection = this.#design.buildPromptInjection({
workspaceRoot: workspacePath || undefined,
presetId: this.#db.getSetting(SETTINGS.designPresetId, "") || undefined
});
if (injection) parts.push(injection);
}
if (this.#flag("engineeringHarness")) {
const bootstrap = this.#harness.buildBootstrapPrompt();
if (bootstrap) parts.push(bootstrap);
}
if (this.#flag("openUiCards")) {
parts.push([
"<PATTER_OPENUI>",
"需要结构化卡片时可输出 ```openui 代码块，每行一个白名单指令：",
'SectionHeader(title="…", subtitle="…") / MetricCard(label="…", value="…", status="极速|畅通|稳定|待命") / ChecklistItem(label="…", checked="true|false") / ActionButton(label="…", action="trigger_workflow", workflowId="…")。',
"Action 只能使用白名单类型 trigger_workflow / abort_fleet / emergency_stop / open_studio，禁止指定 IPC channel 或任意方法；按钮只有用户明确点击并经统一审批后才执行。",
"需要信息图时可输出 ```diagram 代码块（JSON：title/diagramType/nodes/edges，diagramType 限 10 类）。",
"</PATTER_OPENUI>"
].join("\n"));
}
return parts.join("\n\n");
}

// ---- PR-25 Engineering Harness ----
harnessGet() {
return this.#harness.getSession();
}
harnessInit(input) {
this.#assertCapability("harness", "HARNESS_CAPABILITY_DISABLED");
const goal = bounded(input?.goal, 2000).trim();
if (!goal) fail("HARNESS_VALIDATION", "goal 不能为空");
const session = this.#harness.initSession({
sessionId: `harness-${node_crypto.randomUUID().slice(0, 8)}`,
goal,
workspaceRoot: typeof input?.workspaceRoot === "string"? bounded(input.workspaceRoot, 1024): undefined
});
this.#emitState();
return session;
}
harnessTransition(input) {
this.#assertCapability("harness", "HARNESS_CAPABILITY_DISABLED");
const action = String(input?.action?? "");
const note = bounded(input?.note, 1000) || undefined;
let session;
switch (action) {
case "approveDesign": session = this.#harness.approveDesign(note); break;
case "approvePlan": session = this.#harness.approvePlan(note); break;
case "markWorktreeReady":
session = this.#harness.markWorktreeReady({
branchName: bounded(input?.branchName, 200) || "patter/harness",
worktreePath: typeof input?.worktreePath === "string"? bounded(input.worktreePath, 1024): undefined
});
break;
case "recordTddRed": session = this.#harness.recordTddRed(note?? "TDD RED 已记录"); break;
case "markReviewPassed": session = this.#harness.markReviewPassed(note); break;
case "complete": session = this.#harness.complete(); break;
case "disable":
this.#harness.disable(note);
session = null;
break;
default:
fail("HARNESS_VALIDATION", `未知 harness 动作：${bounded(action, 40)}`);
}
this.#emitState();
return session;
}
harnessEvidence(input) {
this.#assertCapability("harness", "HARNESS_CAPABILITY_DISABLED");
const exitCode = Number(input?.exitCode);
if (!Number.isInteger(exitCode)) fail("HARNESS_VALIDATION", "exitCode 必须是整数");
const session = this.#harness.recordEvidence({
command: bounded(input?.command, 500),
passed: exitCode === 0,
exitCode,
summary: bounded(input?.summary, 1000),
capturedAt: new Date().toISOString(),
source: "user-attested",
taskRef: this.#harness.getSession()?.sessionId ?? "harness"
});
this.#emitState();
return session;
}
/** Gate probe for tests / cross-entry checks. */
harnessAssertToolAllowed(tool) {
if (!this.#flag("engineeringHarness")) return { allowed: true};
return this.#harness.assertToolAllowed(tool);
}
harnessAssertCanComplete() {
return this.#harness.assertCanComplete();
}

// ---- PR-23 Fleet ----
#bindFleetHandles(snapshot) {
for (const worker of snapshot.workers) {
const pending = this.#pendingHandles.get(worker.workerId);
if (pending) {
this.#fleetHandles.set(`${snapshot.fleetId}/${worker.workerId}`, pending);
this.#pendingHandles.delete(worker.workerId);
}
}
}
#persistFleetSessions() {
try {
const sessions = this.#fleet.listSessions().slice(0, 20).map((s) => ({
...s,
workers: s.workers.map((w) => ({
...w,
diffText: bounded(w.diffText, 20000),
logs: Array.isArray(w.logs) ? w.logs.slice(-100) : []
}))
}));
this.#writeJsonSetting(SETTINGS.fleetSessions, sessions);
} catch {}
}
fleetList() {
return {
sessions: this.#fleet.listSessions(),
modelWired: this.#stage4.status().modelWired === true,
terminalWired: false,
capability: this.capability("fleet")
};
}
async fleetLaunch(input) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const goal = bounded(input?.goal, 4000).trim();
const repoRoot = typeof input?.repoRoot === "string"? input.repoRoot: "";
const tasks = Array.isArray(input?.tasks)? input.tasks: [];
const dispatchMode = input?.dispatchMode === "race"? "race": "split";
if (!goal ||!repoRoot || tasks.length === 0) {
fail("FLEET_VALIDATION", "goal、repoRoot 与至少一个任务必填");
}
// One launch approval binding the exact plan; each worktree
// creation and each worker tool call still approve separately
// inside stage3 / ToolRegistry (no blanket authorization).
const plan = {
goalHash: sha256(goal),
repoRoot,
dispatchMode,
tasks: tasks.map((t) => ({
id: String(t.id?? ""), title: bounded(t.title, 200),
engine: String(t.engine?? "native"),
modelId: typeof t.modelId === "string" && t.modelId.trim()? bounded(t.modelId.trim(), 128): null,
branchName: t.branchName?? null,
dependsOn: Array.isArray(t.dependsOn)? t.dependsOn.map(String): []
}))
};
const modeLabel = dispatchMode === "race"? "多模型赛马" : "分工舰队";
return this.#stage3.withApproval(
{
capability: "agentFleet",
toolName: "fleet.launch",
conversationId: "stage67-fleet",
insideWorkspace: true,
params: plan,
bindings: { repoRoot, goalHash: plan.goalHash},
display: {
requesterLabel: `启动 ${modeLabel} · ${tasks.length} 个 Worker`,
riskNotice: "每个 Worker 在独立 Git Worktree 中隔离执行，所有工具调用逐次统一审批；合并需独立审阅确认与合并批准。本卡不授予任何工具权限。",
previewSnippet: bounded(`${goal}\n${plan.tasks.map((t) => `- ${t.id} ${t.title} (${t.engine}${t.modelId ? ` · ${t.modelId}` : ""})`).join("\n")}`, 1400),
targetDisplay: repoRoot,
undoable: false
}
},
async () => {
// Fire-and-forget orchestration; surface synchronous/immediate validation failures.
let immediateErr = null;
const launchPromise = this.#fleet.launchFleet({ goal, repoRoot, tasks, dispatchMode});
launchPromise.catch((err) => { immediateErr = err; });
// Give the orchestrator a tick to validate & register the session.
await new Promise((resolve) => setTimeout(resolve, 10));
if (immediateErr) throw immediateErr;
const sessions = this.#fleet.listSessions();
const session = sessions[sessions.length - 1]?? null;
this.#emitState();
return { accepted: true, fleetId: session?.fleetId?? null, session};
}
);
}
fleetAbort(fleetId) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const aborted = this.#fleet.abortFleet(String(fleetId));
this.#emitState();
return { aborted};
}
fleetAnnotate(input) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const note = this.#fleet.addDiffAnnotation(String(input?.fleetId), String(input?.workerId), {
filePath: String(input?.filePath?? ""),
lineNumber: Number(input?.lineNumber),
comment: bounded(input?.comment, 1000)
});
this.#persistFleetSessions();
this.#emitState();
return note;
}
async fleetRevision(input) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const fleetId = String(input?.fleetId);
const workerId = String(input?.workerId);
return this.#stage3.withApproval(
{
capability: "agentFleet",
toolName: "fleet.revision",
conversationId: "stage67-fleet",
insideWorkspace: true,
params: { fleetId, workerId},
bindings: { fleetId, workerId},
display: {
requesterLabel: `退回 Worker 修订 · ${workerId}`,
riskNotice: "将把逐行批注发回同一隔离 Worktree 的 Worker 定向修订；修订中的工具调用仍逐次统一审批。",
previewSnippet: `${fleetId} / ${workerId}`,
targetDisplay: fleetId,
undoable: false
}
},
async () => {
const worker = await this.#fleet.dispatchRevisionFromAnnotations(fleetId, workerId);
this.#persistFleetSessions();
this.#emitState();
return worker;
}
);
}
fleetViewMode(input) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const ok = this.#fleet.switchWorkerViewMode(
String(input?.fleetId), String(input?.workerId),
input?.viewMode === "terminal"? "terminal": "chat"
);
return { ok, terminalWired: false, note: "终端后端（PTY）未接线，terminal 仅为视图标签，不伪造无损切换"};
}
async fleetReview(input) {
this.#assertCapability("fleet", "FLEET_CAPABILITY_DISABLED");
const fleetId = String(input?.fleetId);
const workerId = String(input?.workerId);
const action = String(input?.action?? "");
const key = `${fleetId}/${workerId}`;
const handle = this.#fleetHandles.get(key);
if (!handle) fail("FLEET_WORKTREE_UNKNOWN", "该 Worker 的 Worktree 句柄不在主进程注册表（重启后需重新收集）");
if (action === "collect") {
const bundle = await this.#stage3.collectWorktreeReview(handle);
this.#fleetBundles.set(key, bundle);
const diffText = bounded(bundle.unifiedDiff, 120000);
try {
this.#fleet.updateWorkerDiff(fleetId, workerId, {
changedFiles: bundle.changedFiles,
diffText,
diffHash: bundle.diffHash
});
} catch {}
return {
changedFiles: bundle.changedFiles,
diffStat: bounded(bundle.diffStat, 2000),
diffText,
diffHash: bundle.diffHash,
candidateCommit: bundle.candidateCommit,
baseCommit: bundle.baseCommit
};
}
if (action === "acp_review") {
if (typeof this.#acpReview!== "function") {
fail("FLEET_ACP_UNAVAILABLE", "异源 ACP 审阅适配器未接线");
}
let bundle = this.#fleetBundles.get(key);
if (!bundle) {
bundle = await this.#stage3.collectWorktreeReview(handle);
this.#fleetBundles.set(key, bundle);
}
const session = this.#fleet.getSession(fleetId);
const worker = session?.workers?.find((w) => w.workerId === workerId);
const generatorModel = String(input?.generatorModel || worker?.resolvedModelId || worker?.modelId || "gpt-6.3-astra");
const reviewerModel = String(input?.reviewerModel || (generatorModel.toLowerCase().includes("claude") ? "gpt-6.3-astra" : "claude-opus-5-5"));
const res = await this.#acpReview({
generatorModel,
reviewerModel,
reviewBundle: bundle
}, { conversationId: `fleet-${workerId}` });
const blockingIssues = Array.isArray(res?.blockingIssues)? res.blockingIssues.map((x) => bounded(String(x), 600)): [];
const changedFiles = Array.isArray(bundle.changedFiles)? bundle.changedFiles: [];
const suggestions = blockingIssues.map((issue, idx) => {
const locMatch = issue.match(/([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)/);
let filePath = locMatch && changedFiles.includes(locMatch[1])? locMatch[1]: "";
if (!filePath) {
const hit = changedFiles.find((f) => issue.includes(f));
filePath = hit || changedFiles[0] || "";
}
const lineNumber = locMatch && Number(locMatch[2]) > 0? Number(locMatch[2]): 1;
return {
id: `acp_sug_${idx + 1}`,
filePath,
lineNumber,
severity: "blocking",
comment: issue,
diffHash: bundle.diffHash,
reviewerModel
};
});
try {
this.#fleet.markWorkerReviewStatus(
fleetId,
workerId,
res?.passed ? "acp_passed" : "acp_blocked",
undefined,
res?.passed
? `ACP 异源审阅（${reviewerModel}）通过：${bounded(res?.summary, 180)}`
: `ACP 异源审阅（${reviewerModel}）发现 ${blockingIssues.length} 项待修意见`
);
} catch {}
this.#persistFleetSessions();
this.#emitState();
return {
passed: Boolean(res?.passed),
summary: bounded(res?.summary?? "", 1200),
blockingIssues,
suggestions,
reviewerModel,
diffHash: bundle.diffHash
};
}
if (action === "attest" || action === "merge") {
let bundle = this.#fleetBundles.get(key);
if (!bundle) {
bundle = await this.#stage3.collectWorktreeReview(handle);
this.#fleetBundles.set(key, bundle);
}
if (action === "attest") {
const result = await this.#stage3.attestWorktreeReviewed(handle, bundle, { reviewer: "human"});
try {
this.#fleet.markWorkerReviewStatus(fleetId, workerId, "attested", undefined, "人工已确认完整 Diff 审阅（Attest）");
} catch {}
this.#persistFleetSessions();
this.#emitState();
return result;
}
const result = await this.#stage3.mergeWorktree(handle, bundle, {
commitMessage: bounded(input?.commitMessage, 500)
});
try {
this.#fleet.markWorkerReviewStatus(fleetId, workerId, "merged", "completed", "已通过审批并将变更合并到主分支");
} catch {}
this.#persistFleetSessions();
this.#emitState();
return { merged: true, result: bounded(JSON.stringify(result?? {}), 1000)};
}
if (action === "discard") {
const result = await this.#stage3.discardWorktree(handle, {});
this.#fleetHandles.delete(key);
this.#fleetBundles.delete(key);
try {
this.#fleet.markWorkerReviewStatus(fleetId, workerId, "discarded", "aborted", "已丢弃隔离 Worktree 分支与工作目录");
} catch {}
this.#persistFleetSessions();
this.#emitState();
return { discarded: true, result: bounded(JSON.stringify(result?? {}), 500)};
}
fail("FLEET_VALIDATION", `未知 fleet review 动作：${bounded(action, 40)}`);
}

// ---- PR-26 OpenUI typed actions ----
#openuiExecuted() {
const saved = this.#readJsonSetting(SETTINGS.openuiExecuted);
return Array.isArray(saved)? saved: [];
}
async openuiAction(action) {
if (!this.#flag("openUiCards")) fail("OPENUI_CAPABILITY_DISABLED", "feature openUiCards is off");
const type = String(action?.type?? "");
const actionId = String(action?.actionId?? "");
const payload = (action?.payload && typeof action.payload === "object")? action.payload: {};
if (!OPENUI_ACTION_TYPES.includes(type)) {
fail("OPENUI_ACTION_DENIED", `Action 类型不在白名单：${bounded(type, 40)}`);
}
if (!/^[A-Za-z0-9_-]{8,128}$/.test(actionId)) {
fail("OPENUI_ACTION_DENIED", "actionId 格式不合法");
}
const executed = this.#openuiExecuted();
if (executed.some((e) => e.actionId === actionId)) {
return { ok: true, duplicate: true, summary: "该 Action 已执行过，幂等去重，未重复执行"};
}
const record = (summary) => {
const next = [...executed, { actionId, type, at: new Date().toISOString()}].slice(-200);
this.#writeJsonSetting(SETTINGS.openuiExecuted, next);
this.#emitState();
return { ok: true, duplicate: false, summary};
};
if (type === "emergency_stop") {
// Safety action: no approval card (stopping must never wait).
if (!this.#stage5) fail("OPENUI_ACTION_UNAVAILABLE", "stage5 facade unavailable");
this.#stage5.emergencyStop("openui");
return record("已触发桌面操控紧急停止");
}
if (type === "open_studio") {
return record("已打开工作站面板（请在界面中查看）");
}
if (!this.#flag("unifiedApproval")) {
fail("OPENUI_ACTION_DENIED", "Action 执行需要 unifiedApproval");
}
if (type === "trigger_workflow") {
const workflowId = bounded(payload.workflowId, 200);
if (!workflowId) fail("OPENUI_ACTION_DENIED", "trigger_workflow 需要 workflowId");
if (!this.#stage5) fail("OPENUI_ACTION_UNAVAILABLE", "stage5 facade unavailable");
const studio = this.#stage5.status();
if (!studio.enabled ||!studio.capabilities.scheduler.available) {
fail("OPENUI_ACTION_UNAVAILABLE", `工作流调度不可用：${studio.capabilities.scheduler.reason || "studio 未启用"}`);
}
return this.#stage3.withApproval(
{
capability: "openUiCards",
toolName: "openui.action",
conversationId: "stage67-openui",
insideWorkspace: true,
params: { type, workflowId, actionId},
bindings: { workflowId, actionId},
display: {
requesterLabel: `OpenUI Action · 触发工作流 ${workflowId}`,
riskNotice: "模型生成的卡片按钮经你点击后触发；工作流内脚本/GUI 节点仍逐次统一审批。本卡仅绑定该工作流与本次 Action。",
previewSnippet: `trigger_workflow → ${workflowId}`,
targetDisplay: workflowId,
undoable: false
}
},
async () => {
const result = this.#stage5.triggerWorkflow(workflowId, "");
return record(`工作流已触发：${workflowId}（${result.accepted? "已受理": "未受理"}）`);
}
);
}
if (type === "abort_fleet") {
const fleetId = bounded(payload.fleetId, 200);
if (!fleetId) fail("OPENUI_ACTION_DENIED", "abort_fleet 需要 fleetId");
return this.#stage3.withApproval(
{
capability: "openUiCards",
toolName: "openui.action",
conversationId: "stage67-openui",
insideWorkspace: true,
params: { type, fleetId, actionId},
bindings: { fleetId, actionId},
display: {
requesterLabel: `OpenUI Action · 中止 Fleet ${fleetId}`,
riskNotice: "将中止该 Fleet 的全部 Worker；已产生的 Worktree 变更保留待审阅，不自动删除。",
previewSnippet: `abort_fleet → ${fleetId}`,
targetDisplay: fleetId,
undoable: false
}
},
async () => {
const aborted = this.#fleet.abortFleet(fleetId);
return record(aborted? `Fleet 已中止：${fleetId}`: `Fleet 不存在或已结束：${fleetId}`);
}
);
}
fail("OPENUI_ACTION_DENIED", `Action 类型未实现：${bounded(type, 40)}`);
}

// ---- PR-27 Diagram ----
generateDiagram(request) {
if (!this.#flag("editorialDiagrams")) fail("DIAGRAM_CAPABILITY_DISABLED", "feature editorialDiagrams is off");
const output = this.#diagram.generate(request);
const safetySvg = assertDiagramExportSafe(output.svg, "svg");
const safetyHtml = assertDiagramExportSafe(output.standaloneHtml, "html");
if (!safetySvg.safe ||!safetyHtml.safe) {
fail("DIAGRAM_UNSAFE_OUTPUT", `生成内容未通过导出安全检查：${[...safetySvg.violations,...safetyHtml.violations].join("; ")}`);
}
const diagramId = `diagram-${sha256(output.svg).slice(0, 16)}`;
this.#diagramCache.set(diagramId, { output, request});
if (this.#diagramCache.size > 20) {
const oldest = this.#diagramCache.keys().next().value;
this.#diagramCache.delete(oldest);
}
return { diagramId,...output};
}
async diagramExport(input) {
if (!this.#flag("editorialDiagrams")) fail("DIAGRAM_CAPABILITY_DISABLED", "feature editorialDiagrams is off");
if (!this.#flag("unifiedApproval")) fail("DIAGRAM_CAPABILITY_DISABLED", "diagram export requires unifiedApproval");
const diagramId = String(input?.diagramId?? "");
const format = input?.format === "html"? "html": "svg";
const cached = this.#diagramCache.get(diagramId);
if (!cached) fail("DIAGRAM_NOT_FOUND", "图谱不在主进程缓存，请重新生成后再导出");
const content = format === "html"? cached.output.standaloneHtml: cached.output.svg;
const safety = assertDiagramExportSafe(content, format);
if (!safety.safe) fail("DIAGRAM_UNSAFE_OUTPUT", safety.violations.join("; "));
if (!this.#dialog?.showSaveDialog) fail("DIAGRAM_EXPORT_UNAVAILABLE", "保存对话框不可用");
const chosen = await this.#dialog.showSaveDialog({
title: "导出信息图",
defaultPath: `patter-diagram.${format}`,
filters: [{ name: format.toUpperCase(), extensions: [format]}]
});
if (!chosen || chosen.canceled ||!chosen.filePath) return { ok: false, cancelled: true};
const filePath = chosen.filePath;
const contentHash = sha256(content);
return this.#stage3.withApproval(
{
capability: "editorialDiagrams",
toolName: "diagram.export",
conversationId: "stage67-diagram",
insideWorkspace: false,
params: { diagramId, format, contentHash},
bindings: { filePath, contentHash},
display: {
requesterLabel: `导出信息图 · ${format.toUpperCase()}`,
riskNotice: "将写入你刚选择的文件；内容已通过无脚本/无远程资源检查，审批绑定文件路径与内容哈希。",
previewSnippet: `${filePath}\nsha256:${contentHash.slice(0, 16)}…`,
targetDisplay: filePath,
undoable: false
}
},
async () => {
await node_fs.promises.writeFile(filePath, content, "utf8");
return { ok: true, path: filePath, contentHash};
}
);
}
}

module.exports = { Stage67Services};
