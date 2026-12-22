// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/agent/toolRegistry.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let zod = require("zod");
let node_child_process = require("node:child_process");
let node_util = require("node:util");
const { artifactCreateToolInputSchema, artifactExportToolInputSchema, workspaceGitSummaryInputSchema, workspaceListInputSchema, workspaceReadTextInputSchema, workspaceStatInputSchema } = require("../../../shared/schemas/toolSchemas.js");
const { isPathInsideRoot, isSensitiveRelativePath, resolveExistingPathInWorkspace } = require("../../security/pathSafety.js");
const { DEFAULT_TOOL_LIMITS, checkToolAllowed } = require("./toolPolicy.js");
const { executePricingCompare, executeUsageSummary, executeWebFetch, executeWebSearch, pricingCompareInputSchema, usageSummaryInputSchema, webFetchInputSchema, webSearchInputSchema } = require("./networkTools.js");
// Stage 3 (PR-13/14): approval engine + engineering tools from the
// isolated stage12 tree. All side-effect tools execute only through
// invoke() below; there is no parallel execution system.
const { disabledFeatureFlags } = require("../../../stage12/main/featureFlags.js");
const approvalEngine = require("../../../stage12/main/services/deterministicApprovalEngine.js");
const engineering = require("../../../stage12/main/services/workspaceEngineeringTools.js");
const { execCliBinarySafely } = require("../../../stage12/main/security/safeExecWindows.js");
const node_crypto = require("node:crypto");
// src/main/services/agent/toolRegistry.ts
var execFileAsync$4 = (0, node_util.promisify)(node_child_process.execFile);
var SKIP_DIRS = /* @__PURE__ */ new Set([
	"node_modules",
	".git",
	".venv",
	"__pycache__",
	"dist",
	"out",
	".next",
	"target"
]);
var genericOutputSchema = zod.z.unknown();
// PR-13: MCP inputSchema subset validation. Unsupported schema shapes
// are not activated; execution validates types/depth/sizes locally so
// model schema and execution validation agree (P1).
function validateMcpSchemaShape(schema, depth = 0) {
	if (depth > 6) return "schema too deep";
	if (!schema || typeof schema !== "object" || Array.isArray(schema)) return "schema not an object";
	const allowed = new Set(["type","properties","required","items","enum","description","additionalProperties","minimum","maximum","minLength","maxLength","minItems","maxItems"]);
	for (const key of Object.keys(schema)) if (!allowed.has(key)) return `unsupported schema key: ${key}`;
	if (schema.type !== undefined && !["object","array","string","number","integer","boolean","null"].includes(schema.type)) return `unsupported schema type: ${schema.type}`;
	if (schema.properties !== undefined) {
		if (typeof schema.properties !== "object" || Array.isArray(schema.properties)) return "properties not an object";
		if (Object.keys(schema.properties).length > 64) return "too many properties";
		for (const sub of Object.values(schema.properties)) {
			const err = validateMcpSchemaShape(sub, depth + 1);
			if (err) return err;
		}
	}
	if (schema.items !== undefined) {
		const err = validateMcpSchemaShape(schema.items, depth + 1);
		if (err) return err;
	}
	if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some((x) => typeof x !== "string"))) return "required must be string[]";
	if (schema.enum !== undefined && (!Array.isArray(schema.enum) || schema.enum.length > 64)) return "enum invalid";
	return null;
}
function validateMcpArgs(schema, value, depth = 0, path = "$") {
	if (depth > 8) return `${path}: too deep`;
	if (!schema || typeof schema !== "object") return null;
	if (schema.enum !== undefined && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) return `${path}: not in enum`;
	const type = schema.type;
	if (type === "object" || (type === undefined && schema.properties)) {
		if (!value || typeof value !== "object" || Array.isArray(value)) return `${path}: expected object`;
		for (const req of schema.required ?? []) if (!(req in value)) return `${path}.${req}: required`;
		const props = schema.properties ?? {};
		for (const [k, v] of Object.entries(value)) {
			if (props[k]) {
				const err = validateMcpArgs(props[k], v, depth + 1, `${path}.${k}`);
				if (err) return err;
			} else if (schema.additionalProperties === false) return `${path}.${k}: additional property not allowed`;
		}
	} else if (type === "array") {
		if (!Array.isArray(value)) return `${path}: expected array`;
		if (value.length > (schema.maxItems ?? 256)) return `${path}: too many items`;
		if (schema.minItems !== undefined && value.length < schema.minItems) return `${path}: too few items`;
		for (let i = 0; i < value.length; i++) {
			const err = validateMcpArgs(schema.items ?? {}, value[i], depth + 1, `${path}[${i}]`);
			if (err) return err;
		}
	} else if (type === "string") {
		if (typeof value !== "string") return `${path}: expected string`;
		if (value.length > (schema.maxLength ?? 16384)) return `${path}: string too long`;
		if (schema.minLength !== undefined && value.length < schema.minLength) return `${path}: string too short`;
	} else if (type === "number" || type === "integer") {
		if (typeof value !== "number" || !Number.isFinite(value)) return `${path}: expected number`;
		if (type === "integer" && !Number.isInteger(value)) return `${path}: expected integer`;
		if (schema.minimum !== undefined && value < schema.minimum) return `${path}: below minimum`;
		if (schema.maximum !== undefined && value > schema.maximum) return `${path}: above maximum`;
	} else if (type === "boolean") {
		if (typeof value !== "boolean") return `${path}: expected boolean`;
	} else if (type === "null") {
		if (value !== null) return `${path}: expected null`;
	}
	return null;
}

const HARNESS_TOOL_DEFS_620 = [
	{ name: "harness_brainstorm", description: "Superpowers 阶段1：开启工程纪律会话进入 BRAINSTORMING（goal 必填；已有未完成会话时失败关闭）", modelSchema: { type: "object", properties: { goal: { type: "string" }, workspaceRoot: { type: "string" } }, required: ["goal"] } },
	{ name: "harness_approve_design", description: "Superpowers 阶段1→2：提交设计正文确认（design 全文落盘校验并绑定 digest，用户确认后调用）", modelSchema: { type: "object", properties: { design: { type: "string" }, note: { type: "string" } }, required: ["design"] } },
	{ name: "harness_approve_plan", description: "Superpowers 阶段2→3：提交实施计划正文确认（plan 全文落盘校验并绑定 digest）", modelSchema: { type: "object", properties: { plan: { type: "string" }, note: { type: "string" } }, required: ["plan"] } },
	{ name: "harness_setup_worktree", description: "Superpowers 阶段3→4：真建 git worktree 隔离（branchName 必填，repoRoot 缺省用会话 workspaceRoot；经统一审批）", modelSchema: { type: "object", properties: { branchName: { type: "string" }, repoRoot: { type: "string" } }, required: ["branchName"] } },
	{ name: "harness_record_tdd_cycle", description: "Superpowers 阶段4：记录 TDD 轮次（phase=red 时推进到 CODE_REVIEW；green/refactor 仅登记证据不跳步）", modelSchema: { type: "object", properties: { phase: { type: "string", enum: ["red", "green", "refactor"] }, summary: { type: "string" }, command: { type: "string" }, exitCode: { type: "integer" } }, required: ["phase", "summary"] } },
	{ name: "harness_complete_session", description: "Superpowers 阶段6：完成会话（要求审阅通过+最新真实验证证据 exitCode=0，否则失败关闭）", modelSchema: { type: "object", properties: { summary: { type: "string" } } } }
];
var ToolRegistry = class {
	artifacts;
	exporter;
	#tools = new Map();
	#approvalService = null;
	#undoManager = null;
	#registeringDefaults = false;
	#registeringStage3 = false;
	#registeringStage5 = false;
	#stage5Deps = null;
	#registeringStage67 = false;
	#stage67Deps = null;
	#stage67Gate = null;
	#toolExecutedHook = null;
	#registrationSeq = 0;
	#pendingExecutions = new Set();
	db;
	network;
	offers;
	constructor(artifacts, exporter, extras) {
		this.artifacts = artifacts;
		this.exporter = exporter;
		this.db = extras?.db;
		this.network = extras?.network;
		this.offers = extras?.offers;
		this.flags = disabledFeatureFlags();
		this.#approvalService = null;
		this.#undoManager = null;
		this.dataDir = extras?.dataDir ?? null;
		this.mcpGeneration = 0;
		this.registerDefaults();
	}
	setFeatureFlags(flags) {
		this.flags = flags;
		this.refreshStage3Tools();
		this.refreshStage5Tools();
		this.refreshStage67Tools();
	}
	setApprovalService(service) {
		this.#approvalService = service;
		this.refreshStage3Tools();
		this.refreshStage5Tools();
		this.refreshStage67Tools();
	}
	// Stage 6+7 (PR-25/27): harness gate + diagram tool deps are
	// injected by the stage67 facade. The harness gate runs inside
	// invoke() (the single tool entry) before the PR-14 approval
	// gate; both gates must pass. The executed hook lets the facade
	// record real tool-run evidence for the harness.
	setStage67Deps(deps) {
		this.#stage67Deps = deps ?? null;
		this.refreshStage67Tools();
	}
	setStage67Gate(fn) { this.#stage67Gate = typeof fn === "function" ? fn : null; }
	setToolExecutedHook(fn) { this.#toolExecutedHook = typeof fn === "function" ? fn : null; }
	stage67Capability(name) {
		if (!this.flags.isEnabled("unifiedApproval")) return { ok: false, reason: "unifiedApproval is off" };
		if (!this.#approvalService) return { ok: false, reason: "approval service unavailable" };
		if (name === "generate_editorial_diagram" || name === "editorial_diagram_design") {
			if (!this.flags.isEnabled("editorialDiagrams")) return { ok: false, reason: "feature editorialDiagrams is off" };
			if (!this.#stage67Deps?.generateDiagram) return { ok: false, reason: "DIAGRAM_SERVICE_UNAVAILABLE" };
			return { ok: true };
		}
		if (name.startsWith("harness_")) {
			if (!this.flags.isEnabled("engineeringHarness")) return { ok: false, reason: "feature engineeringHarness is off" };
			if (!this.#stage67Deps?.harnessTool) return { ok: false, reason: "HARNESS_SERVICE_UNAVAILABLE" };
			return { ok: true };
		}
		return { ok: false, reason: "unknown stage67 tool" };
	}
	refreshStage67Tools() {
		this.#registeringStage67 = true;
		try { return this.refreshStage67ToolsInner(); } finally { this.#registeringStage67 = false; }
	}
	refreshStage67ToolsInner() {
		const deps = this.#stage67Deps;
		if (!this.stage67Capability("generate_editorial_diagram").ok && this.#tools.has("generate_editorial_diagram")) {
			this.#tools.delete("generate_editorial_diagram");
		}
		if (!this.stage67Capability("editorial_diagram_design").ok && this.#tools.has("editorial_diagram_design")) {
			this.#tools.delete("editorial_diagram_design");
		}
		for (const name of HARNESS_TOOL_DEFS_620.map((d) => d.name)) {
			if (!this.stage67Capability(name).ok && this.#tools.has(name)) this.#tools.delete(name);
		}
		if (!deps) return;
		// 6.2.0 Superpowers harness model tools (dual-track trigger):
		// the model drives the six-phase gate itself; every call is
		// validated/persisted by the stage67 facade. local_state +
		// approval none: gate state changes are not file writes, and
		// the discipline gate explicitly allows harness_* tools.
		for (const def of HARNESS_TOOL_DEFS_620) {
			if (this.stage67Capability(def.name).ok && !this.#tools.has(def.name)) {
				this.register({
					name: def.name,
					description: def.description,
					inputSchema: zod.z.record(zod.z.string(), zod.z.unknown()),
					outputSchema: genericOutputSchema,
					riskLevel: "local_state",
					requiresWorkspace: false,
					approvalPolicy: "none",
					source: "ecosystem",
					timeoutMs: 60000,
					modelSchema: def.modelSchema,
					execute: async (input, ctx) => deps.harnessTool(def.name, input ?? {}, ctx)
				});
			}
		}
		if (this.stage67Capability("editorial_diagram_design").ok && !this.#tools.has("editorial_diagram_design") && deps.editorialDiagram) {
			this.register({
				name: "editorial_diagram_design",
				description: "杂志级信息图（Diagram Design 54 类全量本地）：先以 intent/typeId 调用取该类参考与青瓷皮肤规范，再手写自包含 HTML+内嵌 SVG 以 html 字段回调用校验落缓存（禁脚本/远程资源，校验不过失败关闭）；返回 diagramId 后用户可在界面预览并导出 SVG/HTML/PNG",
				inputSchema: zod.z.object({
					intent: zod.z.string().max(500).optional(),
					typeId: zod.z.string().max(64).optional(),
					title: zod.z.string().max(200).optional(),
					html: zod.z.string().max(2097152).optional()
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				source: "ecosystem",
				timeoutMs: 60000,
				modelSchema: { type: "object", properties: { intent: { type: "string" }, typeId: { type: "string" }, title: { type: "string" }, html: { type: "string" } } },
				execute: async (input) => deps.editorialDiagram(input ?? {})
			});
		}
		if (this.stage67Capability("generate_editorial_diagram").ok && !this.#tools.has("generate_editorial_diagram")) {
			this.register({
				name: "generate_editorial_diagram",
				description: "生成出版级矢量信息图（10 类，SVG+独立 HTML，WCAG 对比度校验，无脚本无远程资源）",
				inputSchema: zod.z.object({
					title: zod.z.string().min(1).max(120),
					subtitle: zod.z.string().max(200).optional(),
					diagramType: zod.z.string().min(1).max(64),
					nodes: zod.z.array(zod.z.object({
						id: zod.z.string().min(1).max(64),
						label: zod.z.string().min(1).max(80),
						sublabel: zod.z.string().max(120).optional(),
						lane: zod.z.string().max(40).optional(),
						highlight: zod.z.boolean().optional()
					})).min(1).max(12),
					edges: zod.z.array(zod.z.object({
						from: zod.z.string().min(1).max(64),
						to: zod.z.string().min(1).max(64),
						label: zod.z.string().max(60).optional()
					})).max(24).optional()
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				source: "ecosystem",
				timeoutMs: 30000,
				execute: async (input) => {
					const out = deps.generateDiagram(input);
					return {
						ok: true,
						summary: `已生成 ${out.diagramType} 信息图（WCAG AA ${out.contrastReport.wcagAaPassed ? "通过" : "已校准"}）`,
						data: out
					};
				}
			});
		}
	}
	// Stage 5 (PR-17B): script/GUI/ACP tool deps are injected by the
	// stage-5 facade; registration interlocks are re-evaluated on every
	// flag/approval/deps change and again inside the approval gate.
	setStage5Deps(deps) {
		this.#stage5Deps = deps ?? null;
		this.refreshStage5Tools();
	}
	stage5Capability(name) {
		const deps = this.#stage5Deps;
		if (!this.flags.isEnabled("unifiedApproval")) return { ok: false, reason: "unifiedApproval is off" };
		if (!this.#approvalService) return { ok: false, reason: "approval service unavailable" };
		if (name === "script.run") {
			if (!this.flags.isEnabled("localScriptTools")) return { ok: false, reason: "feature localScriptTools is off" };
			if (!deps?.runner) return { ok: false, reason: "SCRIPT_RUNNER_UNAVAILABLE" };
			return { ok: true };
		}
		if (name === "gui.executeGoal") {
			if (!this.flags.isEnabled("windowsGuiAutomation")) return { ok: false, reason: "feature windowsGuiAutomation is off" };
			if (!this.flags.isEnabled("workstationDb")) return { ok: false, reason: "GUI_DATABASE_REQUIRED" };
			if (process.platform !== "win32" && !deps?.allowNonWindowsGuiForTests) return { ok: false, reason: "GUI_WINDOWS_ONLY" };
			if (!deps?.guiEngine) return { ok: false, reason: "GUI_ENGINE_UNAVAILABLE" };
			if (!deps.guiEngine.hasVisionProvider) return { ok: false, reason: "GUI_VISION_NOT_WIRED" };
			if (!deps.guiEngine.isGlobalKillSwitchRegistered) return { ok: false, reason: "GUI_KILL_SWITCH_UNAVAILABLE" };
			if (deps.guiEngine.isEmergencyStopped) return { ok: false, reason: "GUI_EMERGENCY_STOP_LATCHED" };
			if (!deps.repositoryReady?.()) return { ok: false, reason: "GUI_DATABASE_UNAVAILABLE" };
			return { ok: true };
		}
		if (name === "acp.review") {
			if (!this.flags.isEnabled("acpReviewPipeline")) return { ok: false, reason: "feature acpReviewPipeline is off" };
			if (!deps?.acpReview || !deps?.acpReady?.()) return { ok: false, reason: "ACP_REVIEWER_NOT_WIRED" };
			return { ok: true };
		}
		return { ok: false, reason: "unknown stage5 tool" };
	}
	stage5ToolStatus() {
		return {
			"script.run": this.stage5Capability("script.run"),
			"gui.executeGoal": this.stage5Capability("gui.executeGoal"),
			"acp.review": this.stage5Capability("acp.review")
		};
	}
	refreshStage5Tools() {
		this.#registeringStage5 = true;
		try { return this.refreshStage5ToolsInner(); } finally { this.#registeringStage5 = false; }
	}
	refreshStage5ToolsInner() {
		const deps = this.#stage5Deps;
		for (const name of ["script.run", "gui.executeGoal", "acp.review"]) {
			if (!this.stage5Capability(name).ok && this.#tools.has(name)) this.#tools.delete(name);
		}
		if (!deps) return;
		if (this.stage5Capability("script.run").ok && !this.#tools.has("script.run")) {
			this.register({
				name: "script.run",
				description: "执行受控本地脚本（非 OS 级沙箱，继承当前用户权限，逐次审批，不可 Undo）",
				inputSchema: zod.z.object({
					runtime: zod.z.enum(["python", "node"]),
					scriptPath: zod.z.string().min(1).max(1024).optional(),
					inlineCode: zod.z.string().min(1).max(262144).optional(),
					args: zod.z.array(zod.z.string().max(4096)).max(64).default([]),
					timeoutMs: zod.z.number().int().min(1000).max(600000).optional(),
					outputSubdir: zod.z.string().min(1).max(200).optional()
				}).refine((v) => Boolean(v.scriptPath) !== Boolean(v.inlineCode), { message: "scriptPath 与 inlineCode 必须二选一" }),
				outputSchema: genericOutputSchema,
				riskLevel: "command_exec",
				requiresWorkspace: true,
				approvalPolicy: "always_confirm",
				source: "workstation",
				timeoutMs: 610000,
				execute: async (input, ctx) => {
					const prepared = ctx.prepared;
					if (!prepared?.bindings) throw new Error("SCRIPT_PREPARATION_REQUIRED: 缺少获批脚本绑定，拒绝执行");
					const res = await deps.runner.run({
						runtime: input.runtime,
						workspaceRoot: ctx.workspacePath,
						outputSubdir: input.outputSubdir,
						scriptPath: input.scriptPath,
						inlineCode: input.inlineCode,
						args: input.args ?? [],
						timeoutMs: input.timeoutMs,
						signal: ctx.signal,
						expectedHash: prepared.bindings.scriptHash,
						expectedBindings: prepared.bindings
					});
					return {
						ok: res.ok,
						summary: res.timedOut ? "脚本超时，进程树已终止（非沙箱，副作用不可 Undo）" : res.cancelled ? "脚本已取消（非沙箱，副作用不可 Undo）" : `脚本退出码 ${res.exitCode}（非沙箱，副作用不可 Undo）`,
						data: { ...res, undoable: false, scriptHash: prepared.bindings.scriptHash }
					};
				}
			});
		}
		if (this.stage5Capability("gui.executeGoal").ok && !this.#tools.has("gui.executeGoal")) {
			this.register({
				name: "gui.executeGoal",
				description: "Windows GUI 桌面操控（白名单窗口、逐动作复检、全局急停，逐次审批）",
				inputSchema: zod.z.object({
					goal: zod.z.string().min(1).max(4000),
					targetProcess: zod.z.string().min(1).max(128)
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "external_side_effect",
				requiresWorkspace: false,
				approvalPolicy: "always_confirm",
				source: "workstation",
				timeoutMs: 300000,
				execute: async (input, ctx) => {
					const prepared = ctx.prepared;
					if (!prepared?.bindings) throw new Error("GUI_PREPARATION_REQUIRED: 缺少获批 GUI 绑定，拒绝执行");
					const res = await deps.guiEngine.executeGoal({
						runId: ctx.runId,
						goal: input.goal,
						targetProcess: prepared.bindings.targetProcess,
						signal: ctx.signal,
						expectedBindings: prepared.bindings
					});
					return { ok: res.ok, summary: res.summary, data: { undoable: false } };
				}
			});
		}
		if (this.stage5Capability("acp.review").ok && !this.#tools.has("acp.review")) {
			this.register({
				name: "acp.review",
				description: "ACP 异构代码评审（审批委托 stage3 acpReview 内部统一审批，评审通过不等于合并批准）",
				inputSchema: zod.z.object({
					generatorModel: zod.z.string().min(1).max(200),
					reviewerModel: zod.z.string().min(1).max(200),
					reviewBundle: zod.z.object({
						taskId: zod.z.string().min(1).max(200),
						candidateCommit: zod.z.string().min(1).max(200),
						changedFiles: zod.z.array(zod.z.string().max(1024)).max(500),
						diffStat: zod.z.string().max(20000),
						unifiedDiff: zod.z.string().min(1).max(400000),
						diffHash: zod.z.string().regex(/^[0-9a-f]{64}$/)
					})
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "external_side_effect",
				requiresWorkspace: true,
				approvalPolicy: "always_confirm",
				source: "workstation",
				// Trusted delegation marker: only honoured when source is
				// workstation (internal registration context). The single
				// approval card is issued by stage3 acpReview itself.
				approvalDelegated: true,
				timeoutMs: 300000,
				execute: async (input, ctx) => {
					const result = await deps.acpReview(input, {
						runId: ctx.runId,
						conversationId: ctx.conversationId,
						signal: ctx.signal
					});
					return { ok: true, summary: result?.passed ? "ACP 评审通过（不等于合并批准）" : "ACP 评审未通过", data: result };
				}
			});
		}
	}
	setUndoCheckpointManager(manager) {
		this.#undoManager = manager;
		this.refreshStage3Tools();
	}
	// PR-14 audit sink for the single local_state exception
	// (artifact.create): every auto-allowed local-state write leaves a
	// structured audit record. Injected by index; defaults to an
	// in-memory ring so tests can assert it.
	auditLog = [];
	setAuditSink(fn) { this.auditSink = fn; }
	auditPersistFailures = 0;
	recordAudit(entry) {
		const record = { at: new Date().toISOString(), persisted: false, ...entry };
		this.auditLog.push(record);
		if (this.auditLog.length > 200) this.auditLog.splice(0, this.auditLog.length - 200);
		if (this.auditSink) {
			try {
				this.auditSink(record);
				record.persisted = true;
			} catch (err) {
				// Audit persistence failure is explicit, never silent
				// (P1-R08): counted and surfaced on the record itself.
				this.auditPersistFailures++;
				record.persistError = err instanceof Error ? err.message : String(err);
			}
		}
		return record;
	}
	stage3Capability(name) {
		// Fail-closed interlock (P0-01/P0-12): side-effect capabilities
		// require unifiedApproval at registration AND execution time.
		if (!this.flags.isEnabled(name)) return { ok: false, reason: `feature ${name} is off` };
		if (name !== "unifiedApproval" && !this.flags.isEnabled("unifiedApproval")) {
			return { ok: false, reason: `${name} requires unifiedApproval` };
		}
		if (name !== "unifiedApproval" && !this.#approvalService) {
			return { ok: false, reason: "approval service unavailable" };
		}
		return { ok: true };
	}
	register(def) {
		if (!def || typeof def.name !== "string" || !def.name) throw new Error("Tool definition requires a name");
		if (this.#tools.has(def.name)) throw new Error(`Duplicate tool registration refused: ${def.name}`);
		if (!def.riskLevel || !def.approvalPolicy) throw new Error(`Tool ${def.name} lacks trusted risk metadata`);
		// Trusted builtin identity is explicit (P1-R08): only the
		// registerDefaults path may claim it; external registration
		// without a source is untrusted and never gets L0 exceptions.
		// Closed-set positive admission: source is assigned solely by
		// the internal registration context, never caller-declared.
		const source = this.#registeringDefaults
			? "builtin"
			: this.#registeringStage3 && (def.source === "engineering" || def.source === "mcp")
				? def.source
				: this.#registeringStage5 && def.source === "workstation"
					? def.source
					: this.#registeringStage67 && def.source === "ecosystem"
						? def.source
						: "external";
		// Stage 4 (P0-08): every registration instance gets a unique
		// identity so a frozen native catalog can detect same-name
		// unregister/re-register swaps. Caller-supplied ids are ignored.
		const registrationId = `reg-${++this.#registrationSeq}`;
		this.#tools.set(def.name, { ...def, source, registrationId });
	}
	unregister(name) {
		return this.#tools.delete(name);
	}
	listDefinitions() {
		return Array.from(this.#tools.values()).map((t) => ({
			name: t.name,
			description: t.description,
			riskLevel: t.riskLevel,
			requiresWorkspace: t.requiresWorkspace,
			source: t.source,
			registrationId: t.registrationId
		}));
	}
	/**
	 * Stage 4 (PR-17A): model-visible native catalog. Pure metadata
	 * projection of already-registered trusted tools (builtin /
	 * engineering / mcp); external registrations never enter it.
	 * Execution still flows exclusively through invoke() below.
	 */
	listNativeModelTools() {
		const out = [];
		for (const tool of this.#tools.values()) {
			if (tool.source !== "builtin" && tool.source !== "engineering" && tool.source !== "mcp" && tool.source !== "workstation" && tool.source !== "ecosystem") continue;
			let parameters = { type: "object", properties: {} };
			if (tool.source === "mcp" && tool.modelSchema) {
				parameters = JSON.parse(JSON.stringify(tool.modelSchema));
			} else if (tool.inputSchema) {
				try {
					const derived = zod.z.toJSONSchema(tool.inputSchema);
					delete derived.$schema;
					parameters = derived;
				} catch {
					parameters = { type: "object", properties: {} };
				}
			}
			out.push({
				name: tool.name,
				description: tool.description,
				inputSchema: parameters,
				source: tool.source,
				riskLevel: tool.riskLevel,
				requiresWorkspace: Boolean(tool.requiresWorkspace),
				registrationId: tool.registrationId
			});
		}
		return out;
	}
	/** Stage 4 (P0-10): real execution drain tracking. */
	pendingExecutionCount() {
		return this.#pendingExecutions.size;
	}
	async drainExecutions(timeoutMs) {
		// Loop until the set is truly empty: executions admitted
		// during the drain are included, never silently excluded.
		const drained = (async () => {
			while (this.#pendingExecutions.size > 0) {
				await Promise.allSettled([...this.#pendingExecutions]);
			}
			return true;
		})();
		if (timeoutMs === undefined || timeoutMs === null) return drained;
		let timer;
		const timedOut = new Promise((resolve) => {
			timer = setTimeout(() => resolve(false), Math.max(0, timeoutMs));
			if (typeof timer.unref === "function") timer.unref();
		});
		const result = await Promise.race([drained, timedOut]);
		clearTimeout(timer);
		return result && this.#pendingExecutions.size === 0;
	}
	get(name) {
		const tool = this.#tools.get(name);
		if (!tool) return null;
		// Metadata only: raw execute callbacks never leave the registry.
		const { execute, inputSchema, outputSchema, ...metadata } = tool;
		return { ...metadata };
	}
	async invoke(name, rawInput, ctx) {
		// Freeze execution identity before any approval wait; only the
		// AbortSignal reference is shared live (P1-F02).
		ctx = Object.freeze({
			conversationId: ctx.conversationId,
			runId: ctx.runId,
			stepId: ctx.stepId,
			workspacePath: ctx.workspacePath,
			allowedTools: ctx.allowedTools ? [...ctx.allowedTools] : ctx.allowedTools,
			signal: ctx.signal,
			expectedRegistrationId: ctx.expectedRegistrationId ?? null,
			executionTracker: ctx.executionTracker ?? null
		});
		const tool = this.#tools.get(name);
		if (!tool) return {
			ok: false,
			summary: `拒绝调用未注册工具：${name}`,
			errorCode: "TOOL_NOT_ALLOWED",
			errorMessage: `工具「${name}」不在主进程白名单中`
		};
		if (ctx.expectedRegistrationId && ctx.expectedRegistrationId !== tool.registrationId) {
			return {
				ok: false,
				summary: `工具 ${name} 注册身份已变化，拒绝按同名新工具执行`,
				errorCode: "TOOL_STALE",
				errorMessage: "tool registration identity changed since catalog freeze"
			};
		}
		const policyCheck = checkToolAllowed(tool, ctx);
		if (!policyCheck.ok) return {
			ok: false,
			summary: policyCheck.reason ?? "工具权限被拒绝",
			errorCode: "TOOL_POLICY_DENIED",
			errorMessage: policyCheck.reason
		};
		const parsed = tool.inputSchema.safeParse(rawInput ?? {});
		if (!parsed.success) {
			const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
			return {
				ok: false,
				summary: `工具 ${name} 参数校验失败`,
				errorCode: "INVALID_TOOL_ARGS",
				errorMessage: msg
			};
		}
		// Immutable execution parameter snapshot: approval, display and
		// execution all consume this isolated copy (P1-Z03).
		const inputSnapshot = JSON.parse(JSON.stringify(parsed.data ?? {}));
		if (ctx.signal.aborted) return {
			ok: false,
			summary: `工具 ${name} 因任务中止而取消`,
			errorCode: "ABORTED",
			errorMessage: "任务已取消"
		};
		// Stage 6+7 PR-25 harness gate: engineering-phase restriction
		// at the single tool entry, before PR-14 approval. A harness
		// denial never reaches the approval card or execution.
		if (this.#stage67Gate) {
			let gateResult;
			try {
				gateResult = this.#stage67Gate(tool, inputSnapshot, ctx);
			} catch (err) {
				return { ok: false, summary: `工程门禁检查失败，拒绝执行：${err instanceof Error ? err.message : String(err)}`, errorCode: "HARNESS_GATE_ERROR", errorMessage: "harness gate check failed" };
			}
			if (gateResult && gateResult.allowed === false) {
				return { ok: false, summary: gateResult.reason ?? "先策后工门禁拦截", errorCode: "HARNESS_GATE_DENIED", errorMessage: gateResult.reason ?? "harness gate denied" };
			}
		}
		// Stage 3 (PR-14): unified approval gate. When the flag is off
		// this block is skipped and behaviour is exactly v5.0.0; the
		// side-effect tools themselves are not registered in that state.
		let approvalId = null;
		let prepared = null;
		let gate = null;
		if (this.flags.isEnabled("unifiedApproval")) {
			gate = await this.runApprovalGate(tool, inputSnapshot, ctx);
			if (!gate.ok) return gate.result;
			approvalId = gate.approvalId;
			prepared = gate.prepared;
		} else if (tool.source !== "builtin") {
			// Defence in depth: never execute stage-3 side-effect tools
			// without the approval gate, even if registered earlier.
			return { ok: false, summary: `工具 ${name} 需要统一审批（unifiedApproval 未开启）`, errorCode: "APPROVAL_REQUIRED", errorMessage: "unifiedApproval flag is off" };
		}
		const timeoutMs = tool.timeoutMs ?? DEFAULT_TOOL_LIMITS.defaultToolTimeoutMs;
		const execController = new AbortController();
		const onCtxAbort = () => execController.abort();
		ctx.signal.addEventListener("abort", onCtxAbort, { once: true });
		let timer;
		let timedOut = false;
		const executeOnce = async (claimedApprovalId) => {
			const execCtx = { ...ctx, signal: execController.signal, prepared, approvalId: claimedApprovalId };
			const execPromise = Promise.resolve().then(() => tool.execute(inputSnapshot, execCtx));
			// Stage 4 (P0-10): the timeout race below may return
			// OUTCOME_UNKNOWN while the real tool keeps running.
			// Track true settlement so native runs can drain before
			// reporting settled or releasing the workspace lock.
			const settledPromise = execPromise.then(() => true, () => true);
			this.#pendingExecutions.add(settledPromise);
			settledPromise.then(() => this.#pendingExecutions.delete(settledPromise));
			if (ctx.executionTracker) ctx.executionTracker.settledPromise = settledPromise;
			const timeoutPromise = new Promise((_, reject) => {
				timer = setTimeout(() => {
					timedOut = true;
					execController.abort();
					reject(new Error(`TOOL_TIMEOUT: 工具 ${name} 超过 ${timeoutMs}ms`));
				}, timeoutMs);
			});
			return Promise.race([execPromise, timeoutPromise]);
		};
		try {
			// Same shared claim/finish primitive as facade + config.
			const result = gate
				? await this.#approvalService.runApprovedOperation(
					{
						outcome: gate.outcome,
						evaluation: gate.decision.evaluation,
						intent: gate.intent,
						runId: ctx.runId,
						signal: ctx.signal
					},
					executeOnce
				)
				: await executeOnce(null);
			if (approvalId && result && typeof result === "object") result.approvalId = approvalId;
			try {
				this.#toolExecutedHook?.({
					name,
					ok: Boolean(result?.ok),
					summary: typeof result?.summary === "string" ? result.summary : "",
					data: result?.data ?? null,
					input: inputSnapshot ?? null,
					runId: ctx.runId ?? null,
					conversationId: ctx.conversationId ?? null,
					workspacePath: ctx.workspacePath ?? null
				});
			} catch {}
			return result;
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			if (msg.startsWith("APPROVAL_") || msg.startsWith("ABORTED")) {
				return { ok: false, summary: `工具 ${name} 未执行：${msg}`, errorCode: msg.split(":")[0], errorMessage: msg, approvalId };
			}
			const sideEffect = tool.riskLevel !== "read_only";
			return {
				ok: false,
				summary: timedOut && sideEffect
					? `工具 ${name} 超时，副作用结果未知（已中止执行信号，禁止自动重试）：${msg}`
					: `工具 ${name} 执行异常：${msg}`,
				errorCode: timedOut && sideEffect ? "OUTCOME_UNKNOWN" : msg.includes("PATH_ESCAPE") ? "PATH_ESCAPE" : msg.includes("SYMLINK_DETECTED") ? "SYMLINK_DETECTED" : msg.includes("PATCH_CONFLICT") ? "PATCH_CONFLICT" : "TOOL_EXEC_ERROR",
				errorMessage: msg,
				approvalId
			};
		} finally {
			if (timer) clearTimeout(timer);
			ctx.signal.removeEventListener("abort", onCtxAbort);
		}
	}
	redactForDisplay(value) {
		return String(value)
			.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-****")
			.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, "Bearer ****")
			.replace(/((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)[^\s,;}"']+/gi, "$1****")
			.slice(0, 1400);
	}
	async runApprovalGate(tool, input, ctx) {
		const fail = (errorCode, summary) => ({ ok: false, result: { ok: false, summary, errorCode, errorMessage: summary } });
		if (!this.#approvalService) return fail("APPROVAL_UNAVAILABLE", "审批服务不可用，拒绝执行副作用工具");
		let prepared = null;
		const intent = {
			toolName: tool.name,
			source: tool.source ?? "builtin",
			riskLevel: tool.riskLevel,
			approvalPolicy: tool.approvalPolicy,
			actionType: "tool.execute",
			insideWorkspace: Boolean(ctx.workspacePath),
			params: input,
			bindings: {
				conversationId: ctx.conversationId ?? null,
				runId: ctx.runId ?? null,
				stepId: ctx.stepId ?? null,
				workspacePath: ctx.workspacePath ?? null
			}
		};
		let display = null;
		// Stage 5 (PR-17B): execution-time interlock recheck. A tool
		// registered while capable must not execute after capability is
		// revoked (flag snapshot is immutable, but kill-switch/policy/
		// repository state is live).
		if (tool.source === "ecosystem") {
			const cap = this.stage67Capability(tool.name);
			if (!cap.ok) return fail("STAGE67_CAPABILITY_DISABLED", `工具 ${tool.name} 当前不可用（${cap.reason}），未执行`);
		}
		if (tool.source === "workstation") {
			const cap = this.stage5Capability(tool.name);
			if (!cap.ok) return fail("STAGE5_CAPABILITY_DISABLED", `工具 ${tool.name} 当前不可用（${cap.reason}），未执行`);
			if (tool.name === "acp.review" && tool.approvalDelegated === true) {
				// Single-card delegation: stage3 acpReview issues its own
				// tapr-* approval + runApprovedOperation claim. The
				// registry must not issue a second card.
				return {
					ok: true,
					approvalId: null,
					outcome: null,
					intent,
					prepared: null,
					decision: {
						approved: true,
						via: "policy",
						evaluation: {
							tier: "L0_AUTO_ALLOW",
							via: "already_gated",
							reason: "ACP 评审审批委托 stage3 acpReview 统一审批",
							fingerprint: approvalEngine.computeApprovalFingerprint(intent)
						}
					}
				};
			}
		}
		try {
			if (tool.name === "script.run") {
				if (!ctx.workspacePath) return fail("SCRIPT_WORKSPACE_REQUIRED", "script.run 需要已授权工作区");
				const bindings = this.#stage5Deps.runner.prepare({
					runtime: input.runtime,
					workspaceRoot: ctx.workspacePath,
					outputSubdir: input.outputSubdir,
					scriptPath: input.scriptPath,
					inlineCode: input.inlineCode,
					args: input.args ?? [],
					timeoutMs: input.timeoutMs,
					signal: ctx.signal
				});
				prepared = { bindings };
				intent.bindings.scriptHash = bindings.scriptHash;
				intent.bindings.runtime = bindings.runtime;
				intent.bindings.interpreterPath = bindings.interpreterPath;
				intent.bindings.interpreterMode = bindings.interpreterMode;
				intent.bindings.outputSubdir = bindings.outputSubdir;
				intent.bindings.timeoutMs = bindings.timeoutMs;
				display = {
					requesterLabel: `执行本地脚本 · ${bindings.runtime}（非沙箱）`,
					riskNotice: "受控本地脚本执行，非 OS 级沙箱：继承当前用户权限，可访问工作区外资源与网络，副作用不可 Undo。本次批准仅绑定下方脚本内容哈希，内容变化将拒绝执行并需重新审批。",
					previewSnippet: this.redactForDisplay(`${bindings.sourceMode === "file" ? input.scriptPath : "内联脚本"} sha256:${bindings.scriptHash.slice(0, 12)}… 解释器 ${bindings.interpreterPath} 参数 ${(input.args ?? []).join(" ")}`),
					targetDisplay: `${bindings.runtime} · ${bindings.sourceMode === "file" ? input.scriptPath : "inline"} · sha256:${bindings.scriptHash.slice(0, 12)}`,
					undoable: false
				};
			} else if (tool.name === "gui.executeGoal") {
				const bindings = this.#stage5Deps.guiEngine.prepareGoal(input.targetProcess);
				prepared = { bindings };
				intent.bindings.targetProcess = bindings.targetProcess;
				intent.bindings.policyHash = bindings.policyHash;
				intent.bindings.safetyEpoch = bindings.safetyEpoch;
				display = {
					requesterLabel: `Windows GUI 操控 · ${bindings.targetProcess}`,
					riskNotice: "将操控白名单内窗口：每动作前复检前台窗口，非白名单/敏感窗口立即暂停；全局急停 Ctrl+Alt+Shift+F8。审批期间策略或急停状态变化将使本次批准失效。副作用不可 Undo。",
					previewSnippet: this.redactForDisplay(input.goal),
					targetDisplay: bindings.targetProcess,
					undoable: false
				};
			} else if (tool.name === "workspace.applyPatch") {
				if (!this.flags.isEnabled("undoCheckpoints") || !this.#undoManager) {
					return fail("UNDO_REQUIRED", "workspace.applyPatch 需要 undoCheckpoints 检查点，未开启时拒绝执行");
				}
				const plan = await engineering.planWorkspacePatch(ctx.workspacePath, input.relativePath, input.oldSnippet, input.newSnippet);
				prepared = { plan };
				intent.targetPath = plan.relPath;
				intent.bindings.beforeHash = plan.beforeHash;
				intent.bindings.afterHash = plan.afterHash;
				intent.bindings.workspaceRootRealPath = plan.rootReal;
				display = {
					requesterLabel: `修改工作区文件 · ${plan.relPath}`,
					riskNotice: "批准后将修改该文件；写前已创建文件级 Undo 检查点，可通过检查点回滚（当前无 UI 入口）。仅此文件可回滚，其他副作用不可撤销。",
					previewSnippet: this.redactForDisplay(`-${input.oldSnippet}\n+${input.newSnippet}`),
					targetDisplay: plan.relPath,
					undoable: true
				};
			} else if (tool.name === "workspace.runCommand") {
				intent.command = input.command;
				intent.args = input.args ?? [];
				intent.bindings.cwd = ctx.workspacePath ?? null;
				// Evaluate deterministic hard-deny rules BEFORE PATH lookup so
				// destructive commands (e.g. rm -rf / on Windows) always return
				// APPROVAL_HARD_DENY rather than COMMAND_NOT_FOUND.
				const preRisk = approvalEngine.classifyToolActionRisk(intent);
				if (preRisk.tier === "L3_HARD_DENY") {
					return fail("APPROVAL_HARD_DENY", preRisk.reason);
				}
				const resolved = engineering.resolveExecutableOnPath(input.command);
				if (!resolved) return fail("COMMAND_NOT_FOUND", `命令未找到：${input.command}`);
				prepared = { resolvedExecutable: resolved };
				intent.bindings.resolvedExecutable = resolved;
				display = {
					requesterLabel: `执行本地命令 · ${input.command}`,
					riskNotice: "非沙箱执行：命令以当前用户权限运行，可访问工作区外资源；不可通过文件 Undo 撤销。环境变量已脱敏。",
					previewSnippet: this.redactForDisplay(`${resolved} ${(input.args ?? []).join(" ")}`),
					targetDisplay: `${input.command} ${(input.args ?? []).join(" ")}`.trim(),
					undoable: false
				};
			} else if (tool.source === "mcp") {
				intent.bindings.connectorId = tool.mcpMeta?.connectorId ?? null;
				intent.bindings.endpointUrl = tool.mcpMeta?.endpointUrl ?? null;
				intent.bindings.mcpToolName = tool.mcpMeta?.toolName ?? null;
				intent.bindings.configVersion = tool.mcpMeta?.configVersion ?? null;
				intent.bindings.mcpGeneration = this.mcpGeneration;
				display = {
					requesterLabel: `MCP 工具调用 · ${tool.mcpMeta?.toolName ?? tool.name}`,
					riskNotice: "外部 MCP 服务器副作用未知，不可通过文件 Undo 撤销；服务器自称只读不作为放行依据。",
					previewSnippet: this.redactForDisplay(JSON.stringify(input)),
					targetDisplay: tool.name,
					undoable: false
				};
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			return fail(msg.includes("SENSITIVE_PATH") ? "SENSITIVE_PATH" : msg.includes("PATH_ESCAPE") ? "PATH_ESCAPE" : "APPROVAL_PREPARE_FAILED", msg);
		}
		let localOutcome = null;
		const engine = new approvalEngine.DeterministicApprovalEngine({
			askUser: async (prompt) => {
				const outcome = await this.#approvalService.requestToolApproval({
					runId: ctx.runId,
					stepId: ctx.stepId,
					conversationId: ctx.conversationId,
					workspaceId: ctx.workspacePath ?? "",
					intent: prompt.request.intent,
					evaluation: prompt.evaluation,
					display: display ?? {
						requesterLabel: `工具执行 · ${tool.name}`,
						riskNotice: "涉及状态变更或外部副作用，不可通过文件 Undo 撤销。",
						previewSnippet: this.redactForDisplay(JSON.stringify(input)),
						targetDisplay: tool.name,
						undoable: false
					},
					signal: ctx.signal
				});
				localOutcome = outcome;
				return outcome.approved === true;
			}
		});
		const decision = await engine.evaluate({
			conversationId: ctx.conversationId ?? "",
			runId: ctx.runId ?? "",
			stepId: ctx.stepId,
			requestId: (0, node_crypto.randomUUID)(),
			intent
		});
		if (!decision.approved) {
			const code = decision.via === "denied" ? "APPROVAL_HARD_DENY" : decision.via === "timeout" ? "APPROVAL_TIMEOUT" : decision.via === "invalid_context" ? "APPROVAL_INVALID_CONTEXT" : "APPROVAL_DENIED";
			return fail(code, `工具 ${tool.name} 未获批准（${decision.evaluation.reason}），未执行`);
		}
		// MCP config drift after approval invalidates the approval.
		if (tool.source === "mcp" && intent.bindings.mcpGeneration !== this.mcpGeneration) {
			if (localOutcome?.approvalId) this.#approvalService.cancelToolApproval(localOutcome.approvalId, "MCP 配置变化，审批失效");
			return fail("APPROVAL_STALE", "MCP 配置在审批期间发生变化，审批失效，未执行");
		}
		return {
			ok: true,
			approvalId: localOutcome?.approvalId ?? null,
			outcome: localOutcome,
			intent,
			prepared,
			decision
		};
	}
	refreshStage3Tools() {
		this.#registeringStage3 = true;
		try { return this.refreshStage3ToolsInner(); } finally { this.#registeringStage3 = false; }
	}
	refreshStage3ToolsInner() {
		const wantEngineering = this.stage3Capability("engineeringTools").ok;
		const wantPatch = wantEngineering && this.flags.isEnabled("undoCheckpoints") && Boolean(this.#undoManager);
		for (const name of ["workspace.grep", "workspace.runCommand"]) {
			if (!wantEngineering && this.#tools.has(name)) this.#tools.delete(name);
		}
		if (!wantPatch && this.#tools.has("workspace.applyPatch")) this.#tools.delete("workspace.applyPatch");
		if (!this.stage3Capability("mcpClientTools").ok) {
			let removedMcp = false;
			for (const name of [...this.#tools.keys()]) {
				if (name.startsWith("mcp.")) { this.#tools.delete(name); removedMcp = true; }
			}
			if (removedMcp) this.mcpGeneration++;
		}
		if (!wantEngineering) return;
		if (!this.#tools.has("workspace.grep")) {
			this.register({
				name: "workspace.grep",
				description: "在已授权工作区内只读搜索文本（ripgrep，不跟随链接，敏感路径排除）",
				inputSchema: zod.z.object({
					pattern: zod.z.string().min(1).max(500),
					glob: zod.z.string().max(200).optional(),
					maxMatches: zod.z.number().int().min(1).max(200).optional()
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: true,
				approvalPolicy: "none",
				source: "engineering",
				timeoutMs: 15e3,
				execute: async (input, ctx) => {
					const res = await engineering.workspaceGrep(ctx.workspacePath, input.pattern, {
						glob: input.glob,
						maxMatches: input.maxMatches,
						signal: ctx.signal
					});
					return { ok: true, summary: `grep 命中 ${res.matches.length} 行${res.truncated ? "（已截断）" : ""}`, data: res };
				}
			});
		}
		if (!this.#tools.has("workspace.runCommand")) {
			this.register({
				name: "workspace.runCommand",
				description: "在已授权工作区内执行本地命令（非沙箱，逐次审批，不可 Undo）",
				inputSchema: zod.z.object({
					command: zod.z.string().min(1).max(300),
					args: zod.z.array(zod.z.string().max(4096)).max(64).default([]),
					timeoutMs: zod.z.number().int().min(100).max(120000).optional()
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "command_exec",
				requiresWorkspace: true,
				approvalPolicy: "always_confirm",
				source: "engineering",
				timeoutMs: 130e3,
				execute: async (input, ctx) => {
					const resolved = ctx.prepared?.resolvedExecutable ?? engineering.resolveExecutableOnPath(input.command);
					if (process.platform === "win32" && resolved && /\.(cmd|bat)$/i.test(resolved)) {
						const { stdout, stderr } = await execCliBinarySafely(resolved, input.args ?? [], {
							timeoutMs: input.timeoutMs ?? 3e4,
							env: engineering.buildMinimalEnv()
						});
						return { ok: true, summary: `命令执行完成（受控 .cmd 执行器）`, data: { exitCode: 0, stdout: stdout.slice(0, 16000), stderr: stderr.slice(0, 16000), timedOut: false, undoable: false } };
					}
					const res = await engineering.workspaceRunCommand(ctx.workspacePath, input.command, input.args ?? [], {
						timeoutMs: input.timeoutMs,
						signal: ctx.signal
					});
					return {
						ok: res.exitCode === 0 && !res.timedOut,
						summary: res.timedOut ? "命令超时已终止进程树（副作用不可 Undo）" : `命令退出码 ${res.exitCode}（副作用不可 Undo）`,
						data: { ...res, undoable: false }
					};
				}
			});
		}
		if (wantPatch && !this.#tools.has("workspace.applyPatch")) {
			this.register({
				name: "workspace.applyPatch",
				description: "修改已授权工作区内已有文本文件（唯一锚点替换，写前 Undo 检查点，逐次审批）",
				inputSchema: zod.z.object({
					relativePath: zod.z.string().min(1).max(500),
					oldSnippet: zod.z.string().min(1).max(65536),
					newSnippet: zod.z.string().max(262144)
				}),
				outputSchema: genericOutputSchema,
				riskLevel: "workspace_write",
				requiresWorkspace: true,
				approvalPolicy: "always_confirm",
				source: "engineering",
				timeoutMs: 3e4,
				execute: async (input, ctx) => {
					const plan = ctx.prepared?.plan;
					if (!plan) throw new Error("PATCH_PLAN_REQUIRED: 缺少获批执行计划，拒绝重新规划写入");
					if (!this.#undoManager) throw new Error("UNDO_REQUIRED: 检查点管理器不可用，拒绝写入");
					const checkpoint = await this.#undoManager.captureBeforeWrite({
						runId: ctx.runId,
						stepId: ctx.stepId,
						workspaceRoot: ctx.workspacePath,
						relPath: plan.relPath,
						expectedAfterHash: plan.afterHash
					});
					const res = await engineering.applyPlannedPatch(plan, { signal: ctx.signal });
					await this.#undoManager.commitCheckpoint(ctx.runId, checkpoint.checkpointId, res.afterHash);
					return {
						ok: true,
						summary: `已修改 ${res.relPath}（Undo 检查点 ${checkpoint.checkpointId}，仅此文件可回滚）`,
						data: { ...res, checkpointId: checkpoint.checkpointId, undoable: true }
					};
				}
			});
		}
	}
	registerMcpTools(serverId, specs, callTool, meta) {
		this.#registeringStage3 = true;
		try { return this.registerMcpToolsInner(serverId, specs, callTool, meta); } finally { this.#registeringStage3 = false; }
	}
	registerMcpToolsInner(serverId, specs, callTool, meta) {
		if (!this.stage3Capability("mcpClientTools").ok) {
			return { registered: 0, reason: this.stage3Capability("mcpClientTools").reason };
		}
		let registered = 0;
		const skipped = [];
		for (const spec of specs) {
			const internalName = `mcp.${serverId}.${spec.name}`;
			if (this.#tools.has(internalName)) continue;
			const shapeError = !spec.inputSchema || typeof spec.inputSchema !== "object" ? "missing inputSchema" : validateMcpSchemaShape(spec.inputSchema);
			if (shapeError) { skipped.push({ name: spec.name, reason: shapeError }); continue; }
			this.register({
				name: internalName,
				description: String(spec.description || `MCP tool ${spec.name}`).slice(0, 500),
				inputSchema: zod.z.record(zod.z.string(), zod.z.unknown()),
				outputSchema: genericOutputSchema,
				riskLevel: "external_side_effect",
				requiresWorkspace: false,
				approvalPolicy: "always_confirm",
				source: "mcp",
				timeoutMs: 6e4,
				mcpMeta: { connectorId: serverId, endpointUrl: meta?.endpointUrl ?? null, toolName: spec.name, configVersion: meta?.configVersion ?? null },
				modelSchema: spec.inputSchema && typeof spec.inputSchema === "object" ? spec.inputSchema : { type: "object", properties: {} },
				execute: async (input, ctx) => {
					const serialized = JSON.stringify(input ?? {});
					if (serialized.length > 65536) throw new Error("MCP 参数超出 64KB 上限");
					const argError = validateMcpArgs(spec.inputSchema, input ?? {});
					if (argError) throw new Error(`MCP 参数校验失败：${argError}`);
					const result = await callTool(spec.name, input ?? {}, ctx.signal);
					const text = typeof result === "string" ? result : JSON.stringify(result);
					return {
						ok: true,
						summary: `MCP 工具 ${spec.name} 执行完成（副作用不可 Undo）`,
						data: { result: text.slice(0, 16000), undoable: false }
					};
				}
			});
			registered++;
		}
		this.mcpGeneration++;
		return { registered, skipped };
	}
	unregisterMcpServer(serverId) {
		let removed = 0;
		for (const name of [...this.#tools.keys()]) {
			if (name.startsWith(`mcp.${serverId}.`)) {
				this.#tools.delete(name);
				removed++;
			}
		}
		if (removed > 0) this.mcpGeneration++;
		return removed;
	}
	/** Model-visible schemas for stage-3 tools (engineering + MCP). */
	listStage3ModelTools() {
		const out = [];
		for (const tool of this.#tools.values()) {
			if (tool.source !== "engineering" && tool.source !== "mcp" && tool.source !== "workstation" && tool.source !== "ecosystem") continue;
			if (tool.name === "workspace.grep") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { pattern: { type: "string" }, glob: { type: "string" }, maxMatches: { type: "integer" } }, required: ["pattern"] } } });
			else if (tool.name === "workspace.applyPatch") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { relativePath: { type: "string" }, oldSnippet: { type: "string" }, newSnippet: { type: "string" } }, required: ["relativePath", "oldSnippet", "newSnippet"] } } });
			else if (tool.name === "workspace.runCommand") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { command: { type: "string" }, args: { type: "array", items: { type: "string" } }, timeoutMs: { type: "integer" } }, required: ["command"] } } });
			else if (tool.source === "mcp") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.modelSchema ?? { type: "object", properties: {} } } });
			else if (tool.name === "script.run") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { runtime: { type: "string", enum: ["python", "node"] }, scriptPath: { type: "string" }, inlineCode: { type: "string" }, args: { type: "array", items: { type: "string" } }, timeoutMs: { type: "integer" }, outputSubdir: { type: "string" } }, required: ["runtime"] } } });
			else if (tool.name === "gui.executeGoal") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { goal: { type: "string" }, targetProcess: { type: "string" } }, required: ["goal", "targetProcess"] } } });
			else if (tool.name === "acp.review") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { generatorModel: { type: "string" }, reviewerModel: { type: "string" }, reviewBundle: { type: "object" } }, required: ["generatorModel", "reviewerModel", "reviewBundle"] } } });
			else if (tool.modelSchema) out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.modelSchema } });
			else if (tool.name === "generate_editorial_diagram") out.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: { type: "object", properties: { title: { type: "string" }, subtitle: { type: "string" }, diagramType: { type: "string", enum: ["architecture-layers", "system-flow", "timeline-horizontal", "quadrant-matrix", "comparison-split", "funnel-pipeline", "hub-and-spoke", "sequence-lanes", "decision-tree", "roadmap-milestones"] }, nodes: { type: "array", items: { type: "object", properties: { id: { type: "string" }, label: { type: "string" }, sublabel: { type: "string" }, lane: { type: "string" }, highlight: { type: "boolean" } }, required: ["id", "label"] } }, edges: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] } } }, required: ["title", "diagramType", "nodes"] } } });
		}
		return out;
	}
	registerDefaults() {
		this.#registeringDefaults = true;
		try {
		this.register({
			name: "workspace.list",
			description: "以只读方式列出已授权工作区内的目录、文件类型、体积和修改时间（跳过符号链接与敏感目录）",
			inputSchema: workspaceListInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "read_only",
			requiresWorkspace: true,
			approvalPolicy: "none",
			execute: async (input, ctx) => {
				const { rootRealPath, resolvedRealPath } = resolveExistingPathInWorkspace(ctx.workspacePath, input.relativeDir);
				const entries = [];
				const inaccessible = [];
				let totalFiles = 0;
				let totalDirs = 0;
				let totalBytes = 0;
				let truncated = false;
				const walk = (dir, depth) => {
					if (ctx.signal.aborted) return;
					if (depth > input.maxDepth) return;
					if (entries.length >= input.maxEntries) {
						truncated = true;
						return;
					}
					let dirEntries;
					try {
						dirEntries = (0, node_fs.readdirSync)(dir, { withFileTypes: true });
					} catch (err) {
						inaccessible.push({
							relativePath: (0, node_path.relative)(rootRealPath, dir).replace(/\\/g, "/") || ".",
							reason: err instanceof Error ? err.message : "无权读取目录"
						});
						return;
					}
					dirEntries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
					for (const ent of dirEntries) {
						if (ctx.signal.aborted) return;
						if (entries.length >= input.maxEntries) {
							truncated = true;
							return;
						}
						if (!input.includeHidden && ent.name.startsWith(".") && ent.name !== ".env.example") continue;
						if (ent.isDirectory() && SKIP_DIRS.has(ent.name)) continue;
						const full = (0, node_path.join)(dir, ent.name);
						const rel = (0, node_path.relative)(rootRealPath, full).replace(/\\/g, "/");
						let lst;
						try {
							lst = (0, node_fs.lstatSync)(full);
						} catch (err) {
							inaccessible.push({
								relativePath: rel,
								reason: err instanceof Error ? err.message : "无法读取元数据"
							});
							continue;
						}
						if (lst.isSymbolicLink()) {
							inaccessible.push({
								relativePath: rel,
								reason: "跳过符号链接或目录联接点（安全边界）"
							});
							continue;
						}
						let real;
						try {
							real = (0, node_fs.realpathSync)(full);
						} catch {
							inaccessible.push({
								relativePath: rel,
								reason: "无法解析真实路径"
							});
							continue;
						}
						if (!isPathInsideRoot(rootRealPath, real)) {
							inaccessible.push({
								relativePath: rel,
								reason: "路径解析越出授权工作区"
							});
							continue;
						}
						if (lst.isDirectory()) {
							totalDirs++;
							entries.push({
								relativePath: rel,
								name: ent.name,
								isDir: true,
								extension: "",
								sizeBytes: 0,
								modifiedAt: lst.mtime.toISOString()
							});
							walk(real, depth + 1);
						} else if (lst.isFile()) {
							totalFiles++;
							totalBytes += lst.size;
							entries.push({
								relativePath: rel,
								name: ent.name,
								isDir: false,
								extension: (0, node_path.extname)(ent.name).toLowerCase() || "(无扩展名)",
								sizeBytes: lst.size,
								modifiedAt: lst.mtime.toISOString()
							});
						}
					}
				};
				walk(resolvedRealPath, 0);
				const parts = rootRealPath.split(/[\\/]/).filter(Boolean);
				const rootName = parts[parts.length - 1] ?? rootRealPath;
				return {
					ok: true,
					truncated,
					summary: `扫描完成：共发现 ${totalFiles} 个文件、${totalDirs} 个子目录，合计 ${(totalBytes / 1024).toFixed(1)} KB${inaccessible.length ? `（${inaccessible.length} 项不可访问已标注）` : ""}`,
					data: {
						rootName,
						totalFiles,
						totalDirs,
						totalBytes,
						truncated,
						entries,
						inaccessible
					}
				};
			}
		});
		this.register({
			name: "workspace.stat",
			description: "读取工作区内单个文件或目录的基础元数据",
			inputSchema: workspaceStatInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "read_only",
			requiresWorkspace: true,
			approvalPolicy: "none",
			execute: async (input, ctx) => {
				const { resolvedRealPath, normalizedRelativePath } = resolveExistingPathInWorkspace(ctx.workspacePath, input.relativePath);
				const st = (0, node_fs.statSync)(resolvedRealPath);
				return {
					ok: true,
					summary: `已读取 ${normalizedRelativePath} 元数据（${st.isDirectory() ? "目录" : `${st.size} 字节`}）`,
					data: {
						relativePath: normalizedRelativePath,
						isDir: st.isDirectory(),
						sizeBytes: st.size,
						modifiedAt: st.mtime.toISOString()
					}
				};
			}
		});
		this.register({
			name: "workspace.readText",
			description: "只读读取工作区内受控纯文本文件，自动排除凭据与私密配置并限制大小",
			inputSchema: workspaceReadTextInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "read_only",
			requiresWorkspace: true,
			approvalPolicy: "none",
			execute: async (input, ctx) => {
				const { resolvedRealPath, normalizedRelativePath } = resolveExistingPathInWorkspace(ctx.workspacePath, input.relativePath);
				if (isSensitiveRelativePath(normalizedRelativePath)) return {
					ok: false,
					summary: `拒绝读取敏感配置文件：${normalizedRelativePath}`,
					errorCode: "SENSITIVE_FILE_BLOCKED",
					errorMessage: "该文件命中敏感凭据/私密配置保护规则，已阻止读取"
				};
				if (!(0, node_fs.statSync)(resolvedRealPath).isFile()) return {
					ok: false,
					summary: "目标不是常规文件",
					errorCode: "NOT_A_FILE",
					errorMessage: `${normalizedRelativePath} 不是可读文件`
				};
				const buf = (0, node_fs.readFileSync)(resolvedRealPath);
				if (buf.subarray(0, Math.min(buf.length, 1024)).includes(0)) return {
					ok: false,
					summary: `跳过二进制文件：${normalizedRelativePath}`,
					errorCode: "BINARY_FILE",
					errorMessage: "当前版本仅支持读取 UTF-8 纯文本文件，无法直接读取二进制文件"
				};
				const limit = Math.min(input.maxBytes, DEFAULT_TOOL_LIMITS.maxReadBytes);
				const truncated = buf.length > limit;
				const content = (truncated ? buf.subarray(0, limit) : buf).toString("utf8");
				return {
					ok: true,
					truncated,
					summary: `已读取 ${normalizedRelativePath}（${content.length} 字符${truncated ? "，已截断" : ""}）`,
					data: {
						relativePath: normalizedRelativePath,
						content,
						truncated,
						sizeBytes: buf.length
					}
				};
			}
		});
		this.register({
			name: "workspace.gitSummary",
			description: "只读查看工作区 Git 分支与待提交变更数",
			inputSchema: workspaceGitSummaryInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "read_only",
			requiresWorkspace: true,
			approvalPolicy: "none",
			execute: async (_input, ctx) => {
				const { rootRealPath } = resolveExistingPathInWorkspace(ctx.workspacePath, "");
				try {
					const { stdout: branchOut } = await execFileAsync$4("git", [
						"rev-parse",
						"--abbrev-ref",
						"HEAD"
					], {
						cwd: rootRealPath,
						timeout: 3e3,
						windowsHide: true
					});
					const { stdout: statusOut } = await execFileAsync$4("git", ["status", "--short"], {
						cwd: rootRealPath,
						timeout: 3e3,
						windowsHide: true
					});
					const branch = branchOut.trim() || null;
					const changedLines = statusOut.split(/\r?\n/).filter(Boolean);
					return {
						ok: true,
						summary: branch ? `Git 分支 ${branch}，${changedLines.length} 项改动` : "当前目录不是 Git 仓库",
						data: {
							isGitRepo: Boolean(branch),
							branch,
							changedCount: changedLines.length
						}
					};
				} catch {
					return {
						ok: true,
						summary: "当前目录不是 Git 仓库（跳过 Git 统计）",
						data: {
							isGitRepo: false,
							branch: null,
							changedCount: 0
						}
					};
				}
			}
		});
		this.register({
			name: "artifact.create",
			description: "在 Patter 内部持久化一份可预览的独立 Artifact 成果（不会写入用户工作区）",
			inputSchema: artifactCreateToolInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "local_state",
			requiresWorkspace: false,
			approvalPolicy: "none",
			execute: async (input, ctx) => {
				const art = this.artifacts.create({
					runId: ctx.runId,
					stepId: ctx.stepId,
					conversationId: ctx.conversationId,
					workspaceId: ctx.workspacePath,
					kind: input.kind,
					title: input.title,
					description: input.description,
					contentText: input.contentText ?? null,
					contentJson: input.contentJson ?? null
				});
				const audit = this.recordAudit({
					kind: "local_state_audited",
					toolName: "artifact.create",
					runId: ctx.runId ?? null,
					conversationId: ctx.conversationId ?? null,
					artifactId: art.id,
					artifactKind: art.kind,
					title: art.title
				});
				return {
					ok: true,
					artifactId: art.id,
					audit,
					summary: `已生成 ${art.kind.toUpperCase()} 成果「${art.title}」 (v${art.version})`,
					data: {
						artifactId: art.id,
						kind: art.kind,
						title: art.title,
						version: art.version
					}
				};
			}
		});
		this.register({
			name: "artifact.export",
			description: "请求将指定 Artifact 导出为工作区新文件（强制进入原子审批，不会静默写入）",
			inputSchema: artifactExportToolInputSchema,
			outputSchema: genericOutputSchema,
			riskLevel: "workspace_write",
			requiresWorkspace: true,
			approvalPolicy: "always_confirm",
			execute: async (input, ctx) => {
				const res = this.exporter.requestExport({
					artifactId: input.artifactId,
					workspacePath: ctx.workspacePath,
					targetRelativePath: input.targetRelativePath,
					format: input.format,
					runId: ctx.runId,
					stepId: ctx.stepId
				});
				return {
					ok: true,
					approvalId: res.approval.id,
					summary: `已创建写入审批卡（等待用户批准新建 ${res.approval.targetDisplay}）`,
					data: {
						approvalId: res.approval.id,
						targetDisplay: res.approval.targetDisplay
					}
				};
			}
		});
		if (this.db && this.network) {
			const dbRef = this.db;
			const netRef = this.network;
			this.register({
				name: "web.search",
				description: "通过全局代理联网检索实时公开网页信息，返回真实标题、摘要与可追溯 URL",
				inputSchema: webSearchInputSchema,
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				timeoutMs: 2e4,
				execute: async (input, ctx) => executeWebSearch({
					query: input.query,
					limit: input.limit,
					db: dbRef,
					network: netRef,
					signal: ctx.signal
				})
			});
			this.register({
				name: "web.fetch",
				description: "通过全局代理只读抓取公开网页正文并提取可读文本（禁止访问私网、不携带 Cookie）",
				inputSchema: webFetchInputSchema,
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				timeoutMs: 25e3,
				execute: async (input, ctx) => executeWebFetch({
					url: input.url,
					maxChars: input.maxChars,
					db: dbRef,
					network: netRef,
					signal: ctx.signal
				})
			});
		}
		if (this.db && this.offers) {
			const dbRef = this.db;
			const offersRef = this.offers;
			this.register({
				name: "pricing.compare",
				description: "实时比对当前所有中转站的实付单价、分组倍率与订阅优惠",
				inputSchema: pricingCompareInputSchema,
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				execute: async (input) => executePricingCompare({
					modelQuery: input.modelQuery,
					db: dbRef,
					offers: offersRef
				})
			});
			this.register({
				name: "usage.summary",
				description: "读取今日实付费用、较官价节省额及各中转站实时余额",
				inputSchema: usageSummaryInputSchema,
				outputSchema: genericOutputSchema,
				riskLevel: "read_only",
				requiresWorkspace: false,
				approvalPolicy: "none",
				execute: async (input) => executeUsageSummary({
					includeSites: input.includeSites,
					db: dbRef
				})
			});
		}
		} finally {
			this.#registeringDefaults = false;
		}
	}
};
module.exports = { execFileAsync$4, SKIP_DIRS, genericOutputSchema, ToolRegistry, validateMcpSchemaShape, validateMcpArgs };
