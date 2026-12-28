// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/toolAdapter.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_child_process = require("node:child_process");
let node_util = require("node:util");
let node_os = require("node:os");
// D:/反重力/antigravity/scratch/patter/src/main/services/toolAdapter.ts
var execFileAsync$1 = (0, node_util.promisify)(node_child_process.execFile);
// Stage 1+2 (PR-3/PR-5): controlled Windows CLI execution + non-destructive
// Codex config patching from the isolated stage12 tree.
const { execCliBinarySafely } = require("../../stage12/main/security/safeExecWindows.js");
const codexPatcher = require("../../stage12/main/services/codexConfigPatcher.js");
// Stage 3 (PR-16): cross-tool config sync shares this write coordinator
// with PR-5; flag off keeps the stage 1+2 paths byte-identical.
const crossTool = require("../../stage12/main/services/crossToolConfigSyncHub.js");
const approvalEngine = require("../../stage12/main/services/deterministicApprovalEngine.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
const node_crypto = require("node:crypto");
const COORDINATOR_TOKEN = Symbol("patter-config-coordinator");
async function runExec(cmd, args, timeout = 5e3) {
	try {
		// .cmd/.bat shims go through the controlled executor (npm-shim unwrap
		// or cmd.exe with metacharacter rejection) instead of shell:true or
		// a direct execFile that Windows refuses.
		if (process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd)) {
			const { stdout, stderr } = await execCliBinarySafely(cmd, args, { timeoutMs: timeout, env: process.env });
			return (stdout || stderr || "").trim() || null;
		}
		const { stdout, stderr } = await execFileAsync$1(cmd, args, {
			timeout,
			windowsHide: true
		});
		return (stdout || stderr || "").trim() || null;
	} catch {
		return null;
	}
}
async function locateOnPath(exeName) {
	const out = await runExec("where.exe", [exeName]);
	if (!out) return null;
	return out.split(/\r?\n/)[0]?.trim() || null;
}
function writeAtomicWithBackup(filePath, content, backupDir) {
	(0, node_fs.mkdirSync)(backupDir, { recursive: true });
	if ((0, node_fs.existsSync)(filePath)) {
		const baseName = filePath.split(/[\\/]/).pop() || "backup";
		(0, node_fs.copyFileSync)(filePath, (0, node_path.join)(backupDir, baseName));
	}
	const tmpPath = `${filePath}.patter.tmp`;
	(0, node_fs.writeFileSync)(tmpPath, content, "utf8");
	(0, node_fs.renameSync)(tmpPath, filePath);
}
/**
 * Redact secrets from a TOML preview before it crosses IPC to the renderer
 * (xhigh post-review P0-01): the merged preview contains the user's whole
 * existing config, so other providers' keys, MCP env values and auth
 * headers must never leave the main process. The real write content stays
 * internal; only this redacted copy is returned.
 */
function redactTomlSecrets(toml) {
	const sensitiveKey = /(api[_-]?key|token|secret|password|passwd|authorization|credential|private[_-]?key|access[_-]?key)/i;
	let inEnvSection = false;
	return String(toml).split("\n").map((line) => {
		const section = line.match(/^\s*\[([^\]]+)\]\s*$/);
		if (section) {
			inEnvSection = /(^|\.)env$/.test(section[1].trim()) || /\.env\./.test(section[1]);
			return line;
		}
		// Inline tables (http_headers = { Authorization = "..." } etc.)
		let out = line.replace(/([A-Za-z0-9_-]+)\s*=\s*"([^"]*)"/g, (m, key) => {
			if (inEnvSection || sensitiveKey.test(key)) return `${key} = "****"`;
			return m;
		});
		out = out.replace(/([A-Za-z0-9_-]+)\s*=\s*'([^']*)'/g, (m, key) => {
			if (inEnvSection || sensitiveKey.test(key)) return `${key} = '****'`;
			return m;
		});
		// Bearer tokens anywhere else (comments included)
		out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, "Bearer ****");
		out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "sk-****");
		return out;
	}).join("\n");
}

var ToolAdapterService = class {
	db;
	flags = disabledFeatureFlags();
	approvalService = null;
	configTimeline = null;
	configLocks = new Map();
	constructor(db) {
		this.db = db;
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	setStage3Deps(deps) {
		this.approvalService = deps?.approvalService ?? null;
		this.configTimeline = deps?.configTimeline ?? null;
	}
	crossToolEnabled() {
		return this.flags.isEnabled("crossToolConfigSync");
	}
	assertCrossToolReady() {
		// P0-14: flag on but approval dependency missing = refuse,
		// never fall back to the legacy writer.
		if (!this.flags.isEnabled("unifiedApproval") || !this.approvalService || !this.configTimeline) {
			throw new Error("CONFIG_SYNC_UNAVAILABLE: crossToolConfigSync 需要 unifiedApproval 与配置协调器，已拒绝写入");
		}
	}
	async withConfigLock(targetPath, operation) {
		const key = (0, node_path.resolve)(String(targetPath)).toLowerCase();
		const previous = this.configLocks.get(key) ?? Promise.resolve();
		const run = previous.then(operation, operation);
		const tracked = run.catch(() => undefined);
		this.configLocks.set(key, tracked);
		try {
			return await run;
		} finally {
			if (this.configLocks.get(key) === tracked) this.configLocks.delete(key);
		}
	}
	async requestConfigApproval(opts) {
		this.assertCrossToolReady();
		const intent = {
			toolName: opts.toolName,
			source: "service",
			riskLevel: "external_side_effect",
			approvalPolicy: "always_confirm",
			actionType: "config.sync",
			targetPath: opts.targetPath,
			insideWorkspace: false,
			params: opts.params ?? null,
			bindings: opts.bindings ?? {}
		};
		let outcome = null;
		const runId = `cfg-${node_crypto.randomUUID().slice(0, 8)}`;
		const engine = new approvalEngine.DeterministicApprovalEngine({
			askUser: async (prompt) => {
				outcome = await this.approvalService.requestToolApproval({
					runId,
					conversationId: "stage3-config",
					workspaceId: "",
					intent: prompt.request.intent,
					evaluation: prompt.evaluation,
					display: opts.display
				});
				return outcome.approved === true;
			}
		});
		const decision = await engine.evaluate({
			conversationId: "stage3-config",
			runId,
			intent
		});
		if (!decision.approved) {
			throw new Error(`APPROVAL_DENIED: 配置写入未获批准（${decision.evaluation.reason}），未写入`);
		}
		return { outcome, decision, intent, runId };
	}
	async withConfigApproval(opts, operation) {
		const { outcome, decision, intent, runId } = await this.requestConfigApproval(opts);
		return this.approvalService.runApprovedOperation(
			{ outcome, evaluation: decision.evaluation, intent, runId, signal: opts.signal },
			operation
		);
	}
	/**
	* PR-16 preview (read-only): desired content + drift status +
	* redacted diff. Never writes, never resets the baseline.
	*/
	async previewCrossToolSync(tool, servers, opts = {}) {
		const paths = crossTool.resolveToolConfigPaths(tool, opts);
		const targetPath = paths.mcpConfigPath;
		if (paths.wslPrimaryConfigPath && opts.target === "wsl") {
			throw new Error("WSL 配置目标未经验证，本阶段拒绝写入");
		}
		const currentRaw = (0, node_fs.existsSync)(targetPath) ? (0, node_fs.readFileSync)(targetPath, "utf8") : null;
		const baseline = this.configTimeline ? await this.configTimeline.getBaseline(tool, targetPath) : null;
		const ownedIds = new Set(baseline?.ownedEntryIds ?? []);
		let merged;
		if (tool === "codex") merged = crossTool.mergeCanonicalMcpIntoCodexToml(currentRaw ?? "", servers, ownedIds);
		else merged = crossTool.mergeCanonicalMcpIntoJson(currentRaw, servers, ownedIds);
		const drift = crossTool.detectThreeWayConfigDrift({
			lastSyncedBaseHash: baseline?.lastSyncedHash ?? null,
			currentDiskContent: currentRaw,
			desiredContent: merged.content
		});
		// Managed-entry drift (P0-13): deletion or manual edit of an
		// owned entry conflicts; unmanaged manual edits are preserved
		// by the field-level merge and do not conflict. First sync
		// (no baseline) conflicts only on unowned same-name entries,
		// and still requires explicit approval with diff.
		let managedDrift = false;
		if (baseline) {
			if (currentRaw === null) managedDrift = true;
			else {
				const currentOwned = crossTool.extractManagedEntryHashes(tool, currentRaw, ownedIds);
				for (const id of ownedIds) {
					const expected = baseline.ownedEntryHashes?.[id];
					if (expected && currentOwned[id] !== expected) managedDrift = true;
				}
			}
		}
		const status = merged.conflicts.length > 0 || managedDrift
			? "EXTERNAL_DRIFT_CONFLICT"
			: drift.status === "EXTERNAL_DRIFT_CONFLICT" && baseline
				? "SAFE_FAST_FORWARD"
				: drift.status === "EXTERNAL_DRIFT_CONFLICT"
					? "SAFE_FAST_FORWARD"
					: drift.status;
		return {
			tool,
			targetPath,
			status,
			conflicts: merged.conflicts,
			removedIds: merged.removedIds,
			currentHash: drift.currentHash,
			desiredHash: drift.desiredHash,
			diffPreview: redactTomlSecrets(codexPatcher.buildLineDiffPreview(currentRaw ?? "", merged.content)),
			desiredContent: merged.content
		};
	}
	/**
	* PR-16 apply: approval (bound to before/after hashes) -> drift
	* re-check -> snapshot -> atomic write -> verify -> baseline commit.
	*/
	async applyCrossToolSync(tool, servers, opts = {}) {
		if (!this.crossToolEnabled()) throw new Error("STAGE3_CAPABILITY_DISABLED: crossToolConfigSync is off");
		this.assertCrossToolReady();
		const paths = crossTool.resolveToolConfigPaths(tool, opts);
		const targetPath = paths.mcpConfigPath;
		return this.withConfigLock(targetPath, async () => {
			const preview = await this.previewCrossToolSync(tool, servers, opts);
			if (preview.status === "EXTERNAL_DRIFT_CONFLICT") {
				throw new Error(`CONFIG_DRIFT_CONFLICT: ${tool} 配置存在手工修改或未确认所有权的同名条目（${preview.conflicts.join(", ") || "基线漂移"}），已拒绝覆盖，请人工解决冲突后重新预览`);
			}
			if (preview.status === "UP_TO_DATE") {
				return { ok: true, tool, targetPath, message: "配置已是最新，无需写入", snapshotId: null };
			}
			return this.withConfigApproval({
				toolName: "config.sync",
				targetPath,
				params: { tool, serverIds: servers.map((s) => s.id), removedIds: preview.removedIds },
				bindings: { beforeHash: preview.currentHash, afterHash: preview.desiredHash },
				display: {
					requesterLabel: `同步 MCP 配置 · ${tool}`,
					riskNotice: "将修改外部工具配置文件；写入前创建快照，可通过配置快照回滚。手工修改的非管理字段会被保留。",
					previewSnippet: preview.diffPreview.slice(0, 1400),
					targetDisplay: targetPath,
					undoable: true
				}
			}, async () => {
				const entry = await this.configTimeline.applyWithSnapshot(tool, targetPath, preview.desiredContent, preview.currentHash);
				const baseline = await this.configTimeline.getBaseline(tool, targetPath);
				const owned = new Set(baseline?.ownedEntryIds ?? []);
				for (const s of servers) {
					if (s.enabled) owned.add(s.id);
					else owned.delete(s.id);
				}
				const writtenRaw = (0, node_fs.readFileSync)(targetPath, "utf8");
				await this.configTimeline.commitBaseline({
					tool,
					targetPath,
					lastSyncedHash: entry.afterSha256,
					ownedEntryIds: [...owned],
					ownedEntryHashes: crossTool.extractManagedEntryHashes(tool, writtenRaw, owned),
					updatedAt: new Date().toISOString()
				});
				return { ok: true, tool, targetPath, snapshotId: entry.snapshotId, message: `已同步 ${tool} MCP 配置（快照 ${entry.snapshotId}）` };
			});
		});
	}
	previewClaudeGateway(opts) {
		const paths = crossTool.resolveToolConfigPaths("claude-code", opts);
		const currentRaw = (0, node_fs.existsSync)(paths.primaryConfigPath) ? (0, node_fs.readFileSync)(paths.primaryConfigPath, "utf8") : null;
		return {
			targetPath: paths.primaryConfigPath,
			preview: crossTool.previewClaudeCodeGatewaySettings(currentRaw, opts),
			note: "阶段 3 仅预览：明文 token 写入外部配置的凭据保护无法证明，拒绝实际写入"
		};
	}
	async detectEnvironment() {
		const home = (0, node_os.homedir)();
		const localAppData = process.env.LOCALAPPDATA || (0, node_path.join)(home, "AppData", "Local");
		const appData = process.env.APPDATA || (0, node_path.join)(home, "AppData", "Roaming");
		let codexBin = await locateOnPath("codex.cmd");
		if (!codexBin) codexBin = await locateOnPath("codex.exe");
		if (!codexBin) codexBin = await locateOnPath("codex");
		const npmCodex = (0, node_path.join)(appData, "npm", "codex.cmd");
		if (!codexBin && (0, node_fs.existsSync)(npmCodex)) codexBin = npmCodex;
		const codexVersion = codexBin ? await runExec(codexBin, ["--version"]) : null;
		const codexDir = (0, node_path.join)(home, ".codex");
		const codexConfigPath = (0, node_path.join)(codexDir, "config.toml");
		const codexAuthPath = (0, node_path.join)(codexDir, "auth.json");
		const configTomlExists = (0, node_fs.existsSync)(codexConfigPath);
		const authJsonExists = (0, node_fs.existsSync)(codexAuthPath);
		let currentProvider = null;
		let currentBaseUrl = null;
		if (configTomlExists) {
			const raw = (0, node_fs.readFileSync)(codexConfigPath, "utf8");
			const pMatch = raw.match(/^\s*model_provider\s*=\s*"([^"]+)"/m);
			const uMatch = raw.match(/^\s*base_url\s*=\s*"([^"]+)"/m);
			currentProvider = pMatch?.[1] ?? null;
			currentBaseUrl = uMatch?.[1] ?? null;
		}
		let agyPath = await locateOnPath("agy.exe");
		const fallbackAgy = (0, node_path.join)(localAppData, "agy", "bin", "agy.exe");
		if (!agyPath && (0, node_fs.existsSync)(fallbackAgy)) agyPath = fallbackAgy;
		const agyVersion = agyPath ? await runExec(agyPath, ["--version"]) : null;
		const desktopPathCandidate = (0, node_path.join)(localAppData, "Programs", "antigravity", "Antigravity.exe");
		const desktopInstalled = (0, node_fs.existsSync)(desktopPathCandidate);
		const geminiConfigDir = (0, node_path.join)(home, ".gemini", "config");
		const mcpConfigPath = (0, node_path.join)(geminiConfigDir, "mcp_config.json");
		const mcpConfigExists = (0, node_fs.existsSync)(mcpConfigPath);
		let existingMcpServers = [];
		let patterMcpRegistered = false;
		if (mcpConfigExists) try {
			const parsed = JSON.parse((0, node_fs.readFileSync)(mcpConfigPath, "utf8"));
			existingMcpServers = Object.keys(parsed.mcpServers || {});
			patterMcpRegistered = existingMcpServers.includes("patter");
		} catch {
			existingMcpServers = [];
		}
		const skillsDir = (0, node_path.join)(geminiConfigDir, "skills");
		let skillsCount = 0;
		if ((0, node_fs.existsSync)(skillsDir)) try {
			skillsCount = (0, node_fs.readdirSync)(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
		} catch {
			skillsCount = 0;
		}
		return {
			codex: {
				installed: Boolean(codexBin),
				binaryPath: codexBin,
				version: codexVersion,
				configDir: codexDir,
				configTomlExists,
				authJsonExists,
				currentProvider,
				currentBaseUrl
			},
			antigravity: {
				cliInstalled: Boolean(agyPath),
				cliPath: agyPath,
				cliVersion: agyVersion,
				desktopInstalled,
				desktopPath: desktopInstalled ? desktopPathCandidate : null,
				configDir: geminiConfigDir,
				mcpConfigPath,
				mcpConfigExists,
				patterMcpRegistered,
				existingMcpServers,
				skillsCount
			}
		};
	}
	/**
	 * Build both Codex outputs from ONE on-disk snapshot (existence +
	 * content). Internal only: the returned configToml/resolvedKey carry
	 * real secrets and must not cross IPC.
	 */
	buildCodexPatch(input, snapshot) {
		let providerName = "Patter (淅语本地网关)";
		let baseUrl = `http://127.0.0.1:${input.gatewayPort || 8787}/v1`;
		let resolvedKey = input.apiKeyPlain?.trim() || "rc-local-codex-key";
		if (input.target === "direct-site" && input.siteId) {
			const site = this.db.getSite(input.siteId);
			if (site) {
				providerName = `Patter - ${site.name}`;
				baseUrl = site.openaiBase || `${site.baseUrl}/v1`;
			}
			if (input.keyId) {
				const found = this.db.getApiKeyPlain(input.keyId);
				if (found) resolvedKey = found.plainKey;
			}
		}
		const configToml = codexPatcher.patchCodexConfigToml(snapshot.toml ?? "", {
			providerId: "patter",
			providerName,
			baseUrl,
			model: input.model.trim() || "gpt-6.2-astra",
			wireApi: "responses",
			enableWebsocketV2: Boolean(input.enableWebsocketV2)
		});
		const authMerge = codexPatcher.mergeCodexAuthJsonSafely(snapshot.auth, resolvedKey);
		return { configToml, resolvedKey, authMerge };
	}
	readCodexSnapshot(codexDir) {
		const configPath = (0, node_path.join)(codexDir, "config.toml");
		const authPath = (0, node_path.join)(codexDir, "auth.json");
		return {
			configPath,
			authPath,
			tomlExists: (0, node_fs.existsSync)(configPath),
			authExists: (0, node_fs.existsSync)(authPath),
			toml: (0, node_fs.existsSync)(configPath) ? (0, node_fs.readFileSync)(configPath, "utf8") : null,
			auth: (0, node_fs.existsSync)(authPath) ? (0, node_fs.readFileSync)(authPath, "utf8") : null
		};
	}
	previewCodexConfig(input) {
		// Renderer-visible preview is REDACTED (P0-01); resolvedKey stays
		// in the main process (the IPC handler never forwarded it).
		const codexDir = (0, node_path.join)((0, node_os.homedir)(), ".codex");
		const snapshot = this.readCodexSnapshot(codexDir);
		const { configToml, resolvedKey, authMerge } = this.buildCodexPatch(input, snapshot);
		const warnings = codexPatcher.lintCodexConfigCompatibility(configToml, null);
		const masked = resolvedKey.length > 10 ? `${resolvedKey.slice(0, 6)}****${resolvedKey.slice(-4)}` : "sk-****";
		return {
			configToml: redactTomlSecrets(configToml),
			authJsonPreview: JSON.stringify({ OPENAI_API_KEY: masked }, null, 2),
			warnings,
			diffPreview: redactTomlSecrets(codexPatcher.buildLineDiffPreview(snapshot.toml ?? "", configToml)),
			hadOAuthTokens: authMerge.hadOAuthTokens
		};
	}
	applyCodexConfig(input) {
		if (this.crossToolEnabled()) return this.applyCodexConfigCoordinated(input);
		// Serialize in-process applies; the whole operation is synchronous,
		// so a reentrancy guard is sufficient.
		if (this.codexApplyInProgress) throw new Error("Codex 配置应用正在进行中，请稍后再试");
		this.codexApplyInProgress = true;
		try {
			return this.applyCodexConfigLocked(input);
		} finally {
			this.codexApplyInProgress = false;
		}
	}
	async applyCodexConfigCoordinated(input) {
		this.assertCrossToolReady();
		const codexDir = (0, node_path.join)((0, node_os.homedir)(), ".codex");
		const configPath = (0, node_path.join)(codexDir, "config.toml");
		return this.withConfigLock(configPath, async () => {
			const before = this.readCodexSnapshot(codexDir);
			const { configToml, authMerge } = this.buildCodexPatch(input, before);
			const writtenConfig = configToml.endsWith("\n") ? configToml : `${configToml}\n`;
			return this.withConfigApproval({
				toolName: "config.applyCodex",
				targetPath: configPath,
				params: { target: input.target ?? "gateway", model: input.model },
				bindings: {
					configPath: before.configPath,
					authPath: before.authPath,
					beforeConfigHash: before.toml !== null ? crossTool.sha256Text(before.toml) : null,
					beforeAuthHash: before.auth !== null ? crossTool.sha256Text(before.auth) : null,
					afterConfigHash: crossTool.sha256Text(writtenConfig),
					// Hash only: the credential itself never enters the
					// approval record or display (P1-R02).
					afterAuthHash: crossTool.sha256Text(authMerge.mergedJson)
				},
				display: {
					requesterLabel: "应用 Codex 配置",
					riskNotice: "将局部更新 ~/.codex/config.toml 与 auth.json（保留注释与未知字段，双文件备份）；可通过备份恢复。",
					previewSnippet: redactTomlSecrets(codexPatcher.buildLineDiffPreview(before.toml ?? "", writtenConfig)).slice(0, 1400),
					targetDisplay: configPath,
					undoable: true
				}
			}, async () => {
				const nowSnapshot = this.readCodexSnapshot(codexDir);
				if (nowSnapshot.toml !== before.toml || nowSnapshot.auth !== before.auth) {
					throw new Error("CONFIG_DRIFT: Codex 配置在审批后已被外部修改，已拒绝覆盖");
				}
				if (this.codexApplyInProgress) throw new Error("Codex 配置应用正在进行中，请稍后再试");
				this.codexApplyInProgress = true;
				let result;
				try {
					// Immutable approved plan: writer must not regenerate
					// content from mutable input after approval.
					result = this.applyCodexConfigLocked(input, {
						token: COORDINATOR_TOKEN,
						plan: Object.freeze({ before, writtenConfig, authMerge })
					});
				} finally {
					this.codexApplyInProgress = false;
				}
				// Post-write verification covers BOTH files against the
				// approved plan.
				const afterSnapshot = this.readCodexSnapshot(codexDir);
				if (crossTool.sha256Text(afterSnapshot.toml ?? "") !== crossTool.sha256Text(writtenConfig) ||
					crossTool.sha256Text(afterSnapshot.auth ?? "") !== crossTool.sha256Text(authMerge.mergedJson)) {
					throw new Error("CONFIG_VERIFY_FAILED: Codex 双文件写后校验与批准计划不一致");
				}
				const writtenRaw = (0, node_fs.readFileSync)(configPath, "utf8");
				await this.configTimeline.recordExternalSnapshot({
					snapshotId: `snap-codex-${Date.now()}-${node_crypto.randomUUID().slice(0, 8)}`,
					tool: "codex",
					targetPath: configPath,
					backupPath: (0, node_path.join)(result.backupDir, "config.toml"),
					beforeSha256: before.toml !== null ? crossTool.sha256Text(before.toml) : null,
					afterSha256: crossTool.sha256Text(writtenRaw),
					createdAt: new Date().toISOString()
				});
				await this.configTimeline.commitBaseline({
					tool: "codex",
					targetPath: configPath,
					lastSyncedHash: crossTool.sha256Text(writtenRaw),
					ownedEntryIds: ["patter"],
					updatedAt: new Date().toISOString()
				});
				return result;
			});
		});
	}
	applyCodexConfigLocked(input, internal) {
		if (this.crossToolEnabled() && internal?.token !== COORDINATOR_TOKEN) {
			throw new Error("CONFIG_SYNC_COORDINATOR_REQUIRED: crossToolConfigSync 开启时禁止绕过协调器直接写入");
		}
		const codexDir = (0, node_path.join)((0, node_os.homedir)(), ".codex");
		(0, node_fs.mkdirSync)(codexDir, { recursive: true });
		// Unique, exclusive backup dir per apply (no same-second reuse).
		const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
		const backupDir = (0, node_path.join)(codexDir, "backups", `${stamp}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
		// Double-file pre-validation from one snapshot: a corrupt auth.json
		// aborts here with zero writes; no whole-file overwrite fallback.
		const before = internal?.plan?.before ?? this.readCodexSnapshot(codexDir);
		const built = internal?.plan ? null : this.buildCodexPatch(input, before);
		const authMerge = internal?.plan?.authMerge ?? built.authMerge;
		const warnings = codexPatcher.lintCodexConfigCompatibility(internal?.plan?.writtenConfig ?? built.configToml, null);
		const writtenConfig = internal?.plan?.writtenConfig ?? (built.configToml.endsWith("\n") ? built.configToml : `${built.configToml}\n`);
		const sameState = (a, b) => a.tomlExists === b.tomlExists && a.authExists === b.authExists && a.toml === b.toml && a.auth === b.auth;
		if (!sameState(this.readCodexSnapshot(codexDir), before)) {
			throw new Error("Codex 配置在写入前被外部修改，已中止以防覆盖，请重新预览后再应用");
		}
		writeAtomicWithBackup(before.configPath, writtenConfig, backupDir);
		try {
			// Re-validate auth immediately before committing it: Codex may
			// have refreshed OAuth tokens since the snapshot.
			const authNow = (0, node_fs.existsSync)(before.authPath) ? (0, node_fs.readFileSync)(before.authPath, "utf8") : null;
			if (authNow !== before.auth) {
				throw new Error("Codex auth.json 在写入前被外部刷新，已中止第二文件写入");
			}
			writeAtomicWithBackup(before.authPath, authMerge.mergedJson, backupDir);
		} catch (err) {
			// Partial-write recovery: roll config back ONLY if it is still
			// exactly the version we wrote; never clobber a newer external
			// edit. Report the recovery state and backup location.
			let recovery = "config.toml 未回滚（已被外部修改，保留现场）";
			try {
				const current = (0, node_fs.existsSync)(before.configPath) ? (0, node_fs.readFileSync)(before.configPath, "utf8") : null;
				if (current === writtenConfig) {
					const backupConfig = (0, node_path.join)(backupDir, "config.toml");
					if ((0, node_fs.existsSync)(backupConfig)) (0, node_fs.copyFileSync)(backupConfig, before.configPath);
					else if (!before.tomlExists) (0, node_fs.unlinkSync)(before.configPath);
					recovery = "config.toml 已回滚至应用前版本";
				}
			} catch (rollbackErr) {
				recovery = `config.toml 回滚失败（${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}），请从备份手动恢复`;
			}
			throw new Error(`${err instanceof Error ? err.message : String(err)}；${recovery}；备份目录：${backupDir}`);
		}
		return {
			ok: true,
			backupDir,
			writtenFiles: [before.configPath, before.authPath],
			warnings,
			hadOAuthTokens: authMerge.hadOAuthTokens,
			message: `已局部更新 Codex 配置（保留原有注释与未知字段，原配置已备份至 ${backupDir}）`
		};
	}
	previewAntigravityMcp(port) {
		return {
			mcpConfigSnippet: JSON.stringify({ mcpServers: { patter: { url: `http://127.0.0.1:${port || 8787}/mcp` } } }, null, 2),
			cliCommandSample: "agy -p \"分析当前仓库结构并输出任务卡 JSON\" --output-format stream-json --mode plan --effort high"
		};
	}
	applyAntigravityMcp(port) {
		if (this.crossToolEnabled()) {
			return this.applyCrossToolSync("antigravity", [{
				id: "patter",
				transport: "http",
				url: `http://127.0.0.1:${port || 8787}/mcp`,
				enabled: true
			}]).then((res) => ({
				ok: res.ok,
				backupDir: null,
				writtenFiles: [res.targetPath],
				snapshotId: res.snapshotId,
				message: res.message
			}));
		}
		const home = (0, node_os.homedir)();
		const configDir = (0, node_path.join)(home, ".gemini", "config");
		const mcpConfigPath = (0, node_path.join)(configDir, "mcp_config.json");
		const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
		const backupDir = (0, node_path.join)(configDir, "patter-backups", stamp);
		(0, node_fs.mkdirSync)(configDir, { recursive: true });
		let existing = {};
		if ((0, node_fs.existsSync)(mcpConfigPath)) {
			const raw = (0, node_fs.readFileSync)(mcpConfigPath, "utf8");
			existing = raw.trim() ? JSON.parse(raw) : {};
		}
		const prevServers = typeof existing.mcpServers === "object" && existing.mcpServers !== null ? existing.mcpServers : {};
		const next = {
			...existing,
			mcpServers: {
				...prevServers,
				patter: { url: `http://127.0.0.1:${port || 8787}/mcp` }
			}
		};
		writeAtomicWithBackup(mcpConfigPath, `${JSON.stringify(next, null, 2)}\n`, backupDir);
		return {
			ok: true,
			backupDir,
			writtenFiles: [mcpConfigPath],
			message: `已安全合并 Patter MCP 节点至反重力配置（原文件已备份至 ${backupDir}）`
		};
	}
	async testAgyCli() {
		const env = await this.detectEnvironment();
		if (!env.antigravity.cliPath) return {
			ok: false,
			version: null,
			output: "未在本机找到 agy.exe，请确认已安装 Antigravity CLI"
		};
		const ver = await runExec(env.antigravity.cliPath, ["--version"]);
		const agentsOut = await runExec(env.antigravity.cliPath, ["agent"]);
		return {
			ok: Boolean(ver),
			version: ver,
			output: [
				`路径: ${env.antigravity.cliPath}`,
				`版本: ${ver ?? "未知"}`,
				agentsOut ? `可用 Agent:\n${agentsOut}` : "提示: 支持 --output-format stream-json 与 acp 协议"
			].join("\n")
		};
	}
};
module.exports = { execFileAsync$1, runExec, locateOnPath, writeAtomicWithBackup, ToolAdapterService };
