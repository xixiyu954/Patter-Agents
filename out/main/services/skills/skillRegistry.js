// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillRegistry.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_os = require("node:os");
let node_crypto = require("node:crypto");
// Stage 3 (PR-12): locked-bundle integrity. Turning skillBundleInstall
// off does NOT解除已建立的锁/隔离 (xhigh pre-review P0-09); legacy
// pre-upgrade installs without any lock keep the legacy path.
const skillBundle = require("../../../stage12/main/services/skillBundleInstaller.js");
const { disabledFeatureFlags } = require("../../../stage12/main/featureFlags.js");
function sha256Buf(buf) { return node_crypto.createHash("sha256").update(buf).digest("hex"); }
const { SkillLoader, scanSkillRoot } = require("./skillLoader.js");
const { SkillTrustService } = require("./skillTrustService.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillRegistry.ts
function resolveDefaultBuiltinSkillsDir() {
	const candidates = [
		process.resourcesPath ? (0, node_path.join)(process.resourcesPath, "builtin-skills") : "",
		(0, node_path.resolve)(__dirname, "../../../../resources/builtin-skills" /* Phase0: __dirname depth adjusted for split layout, was "../../resources/builtin-skills" */),
		(0, node_path.resolve)(__dirname, "../../../../../resources/builtin-skills" /* Phase0: __dirname depth adjusted for split layout, was "../../../resources/builtin-skills" */),
		(0, node_path.resolve)(process.cwd(), "resources/builtin-skills")
	].filter(Boolean);
	for (const dir of candidates) if ((0, node_fs.existsSync)(dir)) return dir;
	return candidates[candidates.length - 1];
}
function resolveDefaultGlobalSkillsDir() {
	return (0, node_path.join)((0, node_os.homedir)(), ".gemini", "config", "skills");
}
// 6.2.0 Superpowers / Diagram Design intent triggers (dual-track with
// the harness model tools). Keys are skill `name` values from the
// bundled SKILL.md frontmatter (flat-registered builtin skills).
const SUPERPOWERS_INTENT_620 = {
	"brainstorming": /(头脑风暴|brainstorm|新功能|做个|开发|实现|重构|设计方案|需求|feature|build|implement|refactor)/i,
	"writing-plans": /(写计划|实施计划|拆解|分步|plan|roadmap|任务清单)/i,
	"executing-plans": /(执行计划|按计划|execute.*plan)/i,
	"dispatching-parallel-agents": /(并行|多分支|parallel|同时.*(做|跑|改))/i,
	"subagent-driven-development": /(子智能体|subagent|派发|舰队|fleet)/i,
	"using-git-worktrees": /(worktree|隔离分支|特性分支)/i,
	"finishing-a-development-branch": /(合并分支|收尾|finish.*branch|merge)/i,
	"requesting-code-review": /(代码审阅|code review|评审|review)/i,
	"receiving-code-review": /(审阅意见|评审反馈|review feedback)/i,
	"test-driven-development": /(tdd|先写测试|测试驱动|red.?green)/i,
	"systematic-debugging": /(调试|debug|bug|报错|故障|排查|崩溃|失败)/i,
	"verification-before-completion": /(验收|验证|verify|完成前|自测)/i,
	"writing-skills": /(写技能|创建技能|writing.?skills|skill.*(创建|编写))/i,
	"diagnosing-superpowers": /(技能没触发|superpowers.*(问题|诊断)|diagnos)/i,
	"diagram-design": /(信息图|架构图|时序图|流程图|diagram|infographic|发表级|杂志级|画.*图|图表)/i
};
var SkillRegistryService = class {
	db;
	discoveredMap = /* @__PURE__ */ new Map();
	lastReport = null;
	loader = new SkillLoader();
	trustService = new SkillTrustService();
	builtinRootPath;
	globalRootPath;
	githubRootPath;
	flags = disabledFeatureFlags();
	constructor(db, options) {
		this.db = db;
		this.builtinRootPath = options?.builtinRootPath ?? resolveDefaultBuiltinSkillsDir();
		this.globalRootPath = options?.globalRootPath ?? resolveDefaultGlobalSkillsDir();
		this.githubRootPath = options?.githubRootPath ?? (0, node_path.join)(db.dataDir, "skills", "github");
	}
	setFeatureFlags(flags) { this.flags = flags; }
	lockSummaryPath(dirName) {
		return (0, node_path.join)(this.db.dataDir, "skills", ".locks", `${dirName}.json`);
	}
	/**
	* Synchronous locked-bundle verification.
	* Returns {locked:false} only for genuine legacy installs (no lock
	* file and no external lock summary). A managed install whose lock
	* is missing/replaced/tampered, or that is quarantined, fails closed.
	*/
	verifyLockedBundleSync(disc) {
		const dirName = (0, node_path.basename)(disc.resolvedDir);
		const summaryPath = this.lockSummaryPath(dirName);
		const hasSummary = (0, node_fs.existsSync)(summaryPath);
		const lockPath = (0, node_path.join)(disc.resolvedDir, "skill-lock.json");
		const hasLock = (0, node_fs.existsSync)(lockPath);
		// Managed identity is independent of the two lock files: a
		// managed install missing both is fail-closed, never legacy.
		let managed = null;
		const registryPath = (0, node_path.join)(this.db.dataDir, "skills", ".managed.json");
		if ((0, node_fs.existsSync)(registryPath)) {
			try {
				const registry = JSON.parse((0, node_fs.readFileSync)(registryPath, "utf8"));
				if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
					return { locked: true, ok: false, reason: "managed registry structure invalid" };
				}
				managed = registry[dirName] ?? null;
			} catch {
				// Corrupt/unreadable registry: identity uncertain, fail
				// closed rather than granting legacy treatment (P0-X02).
				return { locked: true, ok: false, reason: "managed registry corrupt or unreadable" };
			}
		}
		let dbManagedDigest = null;
		if (typeof this.db.getSetting !== "function") {
			// Builtin skills have a trusted source identity independent
			// of lock material; anything else with uncertain identity
			// fails closed.
			if (disc.source === "builtin" && !hasSummary && !hasLock && !managed) return { locked: false, ok: true };
			return { locked: true, ok: false, reason: "managed identity lookup unavailable" };
		}
		try {
			dbManagedDigest = this.db.getSetting(`skill.managed.${dirName}`, null);
		} catch {
			return { locked: true, ok: false, reason: "managed identity lookup failed" };
		}
		if (dbManagedDigest && !/^[0-9a-f]{64}$/.test(dbManagedDigest)) {
			return { locked: true, ok: false, reason: "managed identity digest invalid" };
		}
		if (!hasSummary && !hasLock && !managed && !dbManagedDigest) return { locked: false, ok: true };
		if (dbManagedDigest && (!hasSummary || !hasLock)) {
			return { locked: true, ok: false, reason: "managed skill lock material missing (db identity)" };
		}
		if (managed && (!hasSummary || !hasLock)) {
			return { locked: true, ok: false, reason: "managed skill lock material missing" };
		}
		try {
			if (!hasLock) return { locked: true, ok: false, reason: "skill-lock.json missing for managed install" };
			const lock = JSON.parse((0, node_fs.readFileSync)(lockPath, "utf8"));
			if (lock.schemaVersion !== 1 || !Array.isArray(lock.files)) return { locked: true, ok: false, reason: "skill-lock.json invalid" };
			if (hasSummary) {
				const summary = JSON.parse((0, node_fs.readFileSync)(summaryPath, "utf8"));
				if (summary.digest !== skillBundle.skillLockDigest(lock)) return { locked: true, ok: false, reason: "lock digest mismatch with external summary" };
			}
			if (managed && managed.digest !== skillBundle.skillLockDigest(lock)) {
				return { locked: true, ok: false, reason: "lock digest mismatch with managed registry" };
			}
			if (dbManagedDigest && dbManagedDigest !== skillBundle.skillLockDigest(lock)) {
				return { locked: true, ok: false, reason: "lock digest mismatch with db managed identity" };
			}
			if (lock.trustLevel === "quarantined") return { locked: true, ok: false, quarantined: true, reason: "quarantined" };
			for (const entry of lock.files) {
				const safeRel = skillBundle.sanitizeBundleRelPath(entry.relPath);
				const target = (0, node_path.join)(disc.resolvedDir, safeRel);
				const st = (0, node_fs.lstatSync)(target);
				if (st.isSymbolicLink() || !st.isFile()) return { locked: true, ok: false, reason: `not a regular file: ${entry.relPath}` };
				const buf = (0, node_fs.readFileSync)(target);
				if (buf.length !== entry.sizeBytes || sha256Buf(buf) !== entry.sha256) return { locked: true, ok: false, reason: `integrity mismatch: ${entry.relPath}` };
			}
			return { locked: true, ok: true, lock };
		} catch (err) {
			return { locked: true, ok: false, reason: err instanceof Error ? err.message : String(err) };
		}
	}
	async scanAll() {
		const builtinScan = scanSkillRoot({
			source: "builtin",
			rootId: "builtin",
			rootPath: this.builtinRootPath
		});
		const globalScan = scanSkillRoot({
			source: "global",
			rootId: "global-gemini",
			rootPath: this.globalRootPath
		});
		const githubScan = scanSkillRoot({
			source: "github",
			rootId: "github-skillhub",
			rootPath: this.githubRootPath
		});
		const nextMap = /* @__PURE__ */ new Map();
		const activeBuiltinIds = /* @__PURE__ */ new Set();
		const activeGlobalIds = /* @__PURE__ */ new Set();
		const activeGithubIds = /* @__PURE__ */ new Set();
		this.db.v2.runInTransaction(() => {
			for (const item of builtinScan.discovered) {
				nextMap.set(item.skillId, item);
				activeBuiltinIds.add(item.skillId);
				this.db.v2.upsertSkillState({
					skillId: item.skillId,
					source: item.source,
					rootId: item.rootId,
					relativeDir: item.relativeDir,
					name: item.parsed.name,
					displayName: item.parsed.displayName,
					description: item.parsed.description,
					version: item.parsed.version,
					tags: item.parsed.tags,
					allowedTools: item.parsed.allowedTools,
					contentHash: item.parsed.contentHash,
					hasError: !item.parsed.frontMatterValid,
					errorMessage: item.parsed.parseWarning ?? null
				});
			}
			for (const item of globalScan.discovered) {
				nextMap.set(item.skillId, item);
				activeGlobalIds.add(item.skillId);
				this.db.v2.upsertSkillState({
					skillId: item.skillId,
					source: item.source,
					rootId: item.rootId,
					relativeDir: item.relativeDir,
					name: item.parsed.name,
					displayName: item.parsed.displayName,
					description: item.parsed.description,
					version: item.parsed.version,
					tags: item.parsed.tags,
					allowedTools: item.parsed.allowedTools,
					contentHash: item.parsed.contentHash,
					hasError: !item.parsed.frontMatterValid,
					errorMessage: item.parsed.parseWarning ?? null
				});
			}
			for (const item of githubScan.discovered) {
				nextMap.set(item.skillId, item);
				activeGithubIds.add(item.skillId);
				this.db.v2.upsertSkillState({
					skillId: item.skillId,
					source: item.source,
					rootId: item.rootId,
					relativeDir: item.relativeDir,
					name: item.parsed.name,
					displayName: item.parsed.displayName,
					description: item.parsed.description,
					version: item.parsed.version,
					tags: item.parsed.tags,
					allowedTools: item.parsed.allowedTools,
					contentHash: item.parsed.contentHash,
					hasError: !item.parsed.frontMatterValid,
					errorMessage: item.parsed.parseWarning ?? null
				});
			}
			this.db.v2.pruneMissingSkills("builtin", activeBuiltinIds);
			this.db.v2.pruneMissingSkills("global", activeGlobalIds);
			this.db.v2.pruneMissingSkills("github", activeGithubIds);
		});
		this.discoveredMap = nextMap;
		if (this.db.v2.listSkillBindings().length === 0) {
			const roles = new Set(this.db.listRoles().map((r) => r.id));
			if (activeBuiltinIds.has("builtin:patter-project-overview") && roles.has("role-planner")) this.db.v2.upsertSkillBinding("builtin:patter-project-overview", "role-planner", "preferred");
			if (activeBuiltinIds.has("builtin:patter-folder-review") && roles.has("role-researcher")) this.db.v2.upsertSkillBinding("builtin:patter-folder-review", "role-researcher", "preferred");
			if (activeBuiltinIds.has("builtin:patter-document-summary") && roles.has("role-researcher")) this.db.v2.upsertSkillBinding("builtin:patter-document-summary", "role-researcher", "preferred");
		}
		// 6.2.0: ensure Superpowers/Diagram role bindings exist even
		// on machines that already have bindings (only adds missing
		// preferred bindings, never overrides user choices).
		try {
			const roles620 = new Set(this.db.listRoles().map((r) => r.id));
			const existing620 = new Set(this.db.v2.listSkillBindings().map((b) => `${b.skillId}|${b.roleId}`));
			const want620 = [
				["builtin:superpowers-brainstorming", "role-planner"], ["builtin:superpowers-writing-plans", "role-planner"],
				["builtin:superpowers-test-driven-development", "role-coder"], ["builtin:superpowers-systematic-debugging", "role-coder"],
				["builtin:superpowers-verification-before-completion", "role-reviewer"], ["builtin:superpowers-requesting-code-review", "role-reviewer"],
				["builtin:diagram-design", "role-planner"]
			];
			for (const [skillId, roleId] of want620) {
				const name620 = skillId.slice("builtin:".length);
				const present = [...activeBuiltinIds].some((id) => id === skillId || id.endsWith(":" + name620));
				if (present && roles620.has(roleId) && !existing620.has(`${skillId}|${roleId}`)) {
					try { this.db.v2.upsertSkillBinding(skillId, roleId, "preferred"); } catch {}
				}
			}
		} catch {}
		const allStored = this.db.v2.listSkillsState();
		const issues = [
			...builtinScan.issues,
			...globalScan.issues,
			...githubScan.issues
		];
		const report = {
			scannedAt: (/* @__PURE__ */ new Date()).toISOString(),
			globalRootPath: this.globalRootPath,
			builtinRootPath: this.builtinRootPath,
			githubRootPath: this.githubRootPath,
			totalDiscovered: allStored.length,
			builtinCount: builtinScan.discovered.length,
			globalCount: globalScan.discovered.length,
			githubCount: githubScan.discovered.length,
			enabledCount: allStored.filter((s) => s.enabled).length,
			changedCount: allStored.filter((s) => s.trustState === "changed").length,
			issueCount: issues.length,
			issues
		};
		this.lastReport = report;
		return report;
	}
	getLastScanReport() {
		return this.lastReport;
	}
	/**
	* Level 0：返回轻量级注册表索引（不含 SKILL.md 正文）。
	*/
	listIndex(filter) {
		let list = this.db.v2.listSkillsState();
		if (filter?.source) list = list.filter((s) => s.source === filter.source);
		if (filter?.enabledOnly) list = list.filter((s) => s.enabled && s.trustState !== "blocked");
		if (filter?.query?.trim()) {
			const q = filter.query.trim().toLowerCase();
			list = list.filter((s) => s.name.toLowerCase().includes(q) || s.displayName.toLowerCase().includes(q) || s.skillId.toLowerCase().includes(q) || s.description.toLowerCase().includes(q) || s.tags.some((t) => t.toLowerCase().includes(q)));
		}
		return list;
	}
	/**
	* Level 1：根据任务意图、场景与角色绑定匹配不超过 5 个相关技能摘要并说明推荐原因。
	*/
	matchSkills(input) {
		const limit = Math.min(5, Math.max(1, input.limit ?? 5));
		const q = (input.query || "").trim().toLowerCase();
		const skills = this.listIndex({ enabledOnly: true });
		const roleBindings = input.roleId ? this.db.v2.listSkillBindings(input.roleId) : [];
		const bindingMap = new Map(roleBindings.map((b) => [b.skillId, b.bindingMode]));
		const scored = [];
		for (const s of skills) {
			let score = s.source === "builtin" ? 12 : 4;
			const reasons = [];
			const bindMode = bindingMap.get(s.skillId);
			if (bindMode === "required") {
				score += 60;
				reasons.push("角色必需技能");
			} else if (bindMode === "automatic") {
				score += 40;
				reasons.push("角色自动挂载");
			} else if (bindMode === "preferred") {
				score += 20;
				reasons.push("角色优先推荐");
			}
			if (input.scene && s.tags.includes(input.scene)) {
				score += 14;
				reasons.push(input.scene === "office" ? "适配办公场景" : "适配开发场景");
			}
			if (q) {
				if (s.name.toLowerCase().includes(q) || s.displayName.toLowerCase().includes(q) || s.skillId.toLowerCase().includes(q)) {
					score += 50;
					reasons.push("名称直接匹配");
				} else if (s.description.toLowerCase().includes(q)) {
					score += 28;
					reasons.push("描述关键词匹配");
				} else if (s.name === "patter-folder-review" && /(文件夹|目录|整理|理一下|归类|清点|folder)/i.test(q)) {
					score += 65;
					reasons.push("高度契合文件夹整理意图");
				} else if (s.name === "patter-document-summary" && /(文档|提炼|摘要|总结|纪要|要点)/i.test(q)) {
					score += 58;
					reasons.push("契合文档提炼意图");
				} else if (s.name === "patter-project-overview" && /(项目|仓库|架构|代码结构|技术栈|readme)/i.test(q)) {
					score += 58;
					reasons.push("契合项目概览意图");
				} else if (SUPERPOWERS_INTENT_620[s.name] && SUPERPOWERS_INTENT_620[s.name].test(q)) {
					score += 62;
					reasons.push("Superpowers 意图触发（6.2.0 双轨）");
				} else if (s.tags.some((t) => q.includes(t.toLowerCase()))) {
					score += 22;
					reasons.push("标签匹配");
				}
			} else if (s.source === "builtin") reasons.push("Patter 内置技能");
			if (!q || score > 14) scored.push({
				skillId: s.skillId,
				name: s.name,
				displayName: s.displayName,
				description: s.description,
				source: s.source,
				trustState: s.trustState,
				score,
				reason: reasons.join(" · ") || "可用技能"
			});
		}
		return scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
	}
	getDetail(skillId) {
		const manifest = this.db.v2.getSkillState(skillId);
		if (!manifest) return null;
		const disc = this.discoveredMap.get(skillId);
		const bindings = this.db.v2.listSkillBindings().filter((b) => b.skillId === skillId);
		const rawBody = disc?.parsed.bodyMarkdown ?? "";
		const truncated = rawBody.length > 48e3;
		return {
			manifest,
			bodyMarkdown: truncated ? `${rawBody.slice(0, 48e3)}\n\n[正文过长，已截断显示]` : rawBody,
			bodyTruncated: truncated,
			resources: disc?.resources ?? [],
			resolvedDirDisplay: disc?.resolvedDir ?? `${manifest.source}/${manifest.relativeDir}`,
			bindings
		};
	}
	getVerifiedSkillDirectory(skillId) {
		const disc = this.discoveredMap.get(skillId);
		if (!disc || !(0, node_fs.existsSync)(disc.resolvedDir)) return null;
		const manifest = this.db.v2.getSkillState(skillId);
		if (!manifest || manifest.trustState === "blocked" || !manifest.enabled) return null;
		const bundleCheck = this.verifyLockedBundleSync(disc);
		if (bundleCheck.locked && !bundleCheck.ok) return null;
		return disc.resolvedDir;
	}
	/**
	* Level 2：仅在明确激活时返回有界 SKILL.md 正文，并记录使用次数与时间。
	*/
	loadActivatedBodies(skillIds) {
		const rawItems = [];
		for (const id of Array.from(new Set(skillIds))) {
			const manifest = this.db.v2.getSkillState(id);
			const disc = this.discoveredMap.get(id);
			if (!manifest || !disc) continue;
			if (!this.trustService.canActivateExplicitly(manifest).ok) continue;
			const bundleCheck = this.verifyLockedBundleSync(disc);
			if (bundleCheck.locked && !bundleCheck.ok) continue;
			this.db.v2.touchSkillUsage(id);
			rawItems.push({
				skillId: manifest.skillId,
				name: manifest.name,
				version: manifest.version,
				contentHash: manifest.contentHash,
				rawBody: disc.parsed.bodyMarkdown
			});
		}
		return this.loader.boundBodies(rawItems).map(({ skillId, name, version, contentHash, body }) => ({
			skillId,
			name,
			version,
			contentHash,
			body
		}));
	}
	/**
	* Level 3：按需读取指定技能目录内 references/ 或 assets/ 下的参考资源。
	*/
	loadResource(skillId, relativePath) {
		const disc = this.discoveredMap.get(skillId);
		if (!disc) throw new Error(`Skill not discovered: ${skillId}`);
		const manifest = this.db.v2.getSkillState(skillId);
		if (!manifest || manifest.trustState === "blocked" || !manifest.enabled) {
			throw new Error("SKILL_NOT_ACTIVATED: 技能未启用或已被隔离，拒绝读取资源");
		}
		const bundleCheck = this.verifyLockedBundleSync(disc);
		if (bundleCheck.locked) {
			if (!bundleCheck.ok) throw new Error(`SKILL_BUNDLE_LOCKED: 技能包完整性/隔离校验失败，已拒绝读取资源（${bundleCheck.reason ?? "unknown"}）`);
			const cleanRel = String(relativePath).replace(/\\/g, "/").replace(/^\/+/, "").trim();
			const entry = bundleCheck.lock.files.find((f) => f.relPath === cleanRel);
			if (!entry) throw new Error(`SKILL_RESOURCE_NOT_LOCKED: 资源不在锁文件清单内，拒绝读取：${cleanRel}`);
		}
		return this.loader.loadSkillResource(disc.resolvedDir, relativePath);
	}
	setEnabled(skillId, enabled) {
		return this.db.v2.setSkillEnabled(skillId, enabled);
	}
	setTrust(skillId, trust) {
		return this.db.v2.setSkillTrust(skillId, trust);
	}
	listBindings(roleId) {
		return this.db.v2.listSkillBindings(roleId);
	}
	setBinding(skillId, roleId, bindingMode) {
		return this.db.v2.upsertSkillBinding(skillId, roleId, bindingMode);
	}
	deleteBinding(skillId, roleId) {
		this.db.v2.deleteSkillBinding(skillId, roleId);
	}
};
module.exports = { resolveDefaultBuiltinSkillsDir, resolveDefaultGlobalSkillsDir, SkillRegistryService };
