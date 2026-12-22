// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/skillhub/githubSkillHubService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
const { isPathInsideRoot } = require("../../security/pathSafety.js");
const { parseSkillMarkdown, sanitizeSkillDirSegment, validateStagedSkillDirectory } = require("../skills/skillParser.js");
// Stage 3 (PR-12): full-directory bundle install + lock verification.
const skillBundle = require("../../../stage12/main/services/skillBundleInstaller.js");
const { disabledFeatureFlags } = require("../../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/skillhub/githubSkillHubService.ts
var PRESET_SOURCES = [
	{
		id: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		label: "Anthropic 官方技能库",
		description: "Anthropic 官方维护的 Agent Skills，覆盖 PDF/DOCX/XLSX 办公文档、前端设计与 MCP 开发。",
		category: "office",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-vercel-agent-skills",
		owner: "vercel-labs",
		repo: "agent-skills",
		branch: "main",
		label: "Vercel Agent Skills",
		description: "Vercel 团队开源的 React / Next.js 性能规范、Web 设计评审与工程最佳实践技能集。",
		category: "development",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-obra-superpowers",
		owner: "obra",
		repo: "superpowers",
		branch: "main",
		label: "Superpowers 研发方法论",
		description: "涵盖头脑风暴、TDD、系统排障、代码评审与计划拆解的高口碑开发工作流技能。",
		category: "development",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-ui-ux-pro-max",
		owner: "nextlevelbuilder",
		repo: "ui-ux-pro-max-skill",
		branch: "main",
		label: "UI/UX Pro Max 设计智能",
		description: "50+ 设计风格、色彩体系、字体搭配与前端交互审美的完整设计智能技能库。",
		category: "design",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-pbakaus-impeccable",
		owner: "pbakaus",
		repo: "impeccable",
		branch: "main",
		label: "Impeccable 界面打磨套件 (128k★)",
		description: "专注去 AI 味、视觉层级优化、动效节奏与 UX 文案打磨的前端设计工程技能集。",
		category: "design",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-mengto-skills",
		owner: "MengTo",
		repo: "Skills",
		branch: "main",
		label: "MengTo 交互与光球动效库 (11k★)",
		description: "收录 Thinking Orbs、Progressive Blur、指针微光描边与高级 Web/桌面动效工程技能。",
		category: "design",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-lottie-motion",
		owner: "LottieFiles",
		repo: "motion-design-skill",
		branch: "main",
		label: "LottieFiles 动效设计规范 (4.7k★)",
		description: "LottieFiles 开源的动效物理曲线、缓动语义、编排时长阶梯与微交互设计技能。",
		category: "design",
		sourceKind: "multi_skill_repo",
		official: true
	},
	{
		id: "src-mblode-agent-skills",
		owner: "mblode",
		repo: "agent-skills",
		branch: "main",
		label: "mblode UI 动效与排版审计",
		description: "覆盖共享元素滑块、原子主题切换、UI 动效与字体排印系统审查的高口碑设计技能。",
		category: "design",
		sourceKind: "multi_skill_repo",
		official: false
	},
	{
		id: "src-voltagent-awesome",
		owner: "VoltAgent",
		repo: "awesome-agent-skills",
		branch: "main",
		label: "VoltAgent 社区技能索引",
		description: "汇总全网高星 Agent Skills（含调研、写作、办公、自动化），支持一键同步发现。",
		category: "research",
		sourceKind: "awesome_index",
		official: false
	}
];
var STARTER_CATALOG = [
	{
		id: "gh:anthropics/skills:skills/docx/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/docx/SKILL.md",
		name: "docx",
		displayName: "Word 文档专业排版与批注 (DOCX)",
		description: "创建、审阅和精细化排版 Word 文档，支持目录、样式层级、修订批注与表格对齐。",
		category: "office",
		tags: [
			"office",
			"docx",
			"word",
			"官方"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/docx/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/docx",
		stars: 42e3,
		official: true,
		hasScripts: true
	},
	{
		id: "gh:anthropics/skills:skills/xlsx/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/xlsx/SKILL.md",
		name: "xlsx",
		displayName: "Excel 电子表格与公式建模 (XLSX)",
		description: "构建多 Sheet 财务/运营报表、动态公式校验与数据清洗，避免硬编码计算错误。",
		category: "office",
		tags: [
			"office",
			"excel",
			"xlsx",
			"数据分析"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/xlsx/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/xlsx",
		stars: 42e3,
		official: true,
		hasScripts: true
	},
	{
		id: "gh:anthropics/skills:skills/pdf/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/pdf/SKILL.md",
		name: "pdf",
		displayName: "PDF 深度解析与报告生成",
		description: "高质量提取 PDF 表格/段落结构、合并拆分页面以及生成出版级 PDF 报告。",
		category: "office",
		tags: [
			"office",
			"pdf",
			"文档处理"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/pdf",
		stars: 42e3,
		official: true,
		hasScripts: true
	},
	{
		id: "gh:anthropics/skills:skills/pptx/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/pptx/SKILL.md",
		name: "pptx",
		displayName: "PPT 演示文稿设计与排版 (PPTX)",
		description: "规划演示叙事结构、版式留白与视觉重点，输出可直接汇报的幻灯片方案。",
		category: "office",
		tags: [
			"office",
			"ppt",
			"汇报"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/pptx/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/pptx",
		stars: 42e3,
		official: true,
		hasScripts: true
	},
	{
		id: "gh:anthropics/skills:skills/frontend-design/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/frontend-design/SKILL.md",
		name: "frontend-design",
		displayName: "高定前端界面设计指南",
		description: "拒绝千篇一律的模板风，从排版、留白、色彩与微动效打造有辨识度的生产级界面。",
		category: "design",
		tags: [
			"design",
			"ui",
			"css",
			"官方"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/frontend-design",
		stars: 42e3,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:anthropics/skills:skills/mcp-builder/SKILL.md",
		sourceId: "src-anthropics-skills",
		owner: "anthropics",
		repo: "skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/mcp-builder/SKILL.md",
		name: "mcp-builder",
		displayName: "MCP 服务开发与协议联调",
		description: "按 Model Context Protocol 规范设计高质量 Tool Schema、资源与错误处理。",
		category: "development",
		tags: [
			"mcp",
			"development",
			"api"
		],
		rawUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/mcp-builder/SKILL.md",
		repoUrl: "https://github.com/anthropics/skills/tree/main/skills/mcp-builder",
		stars: 42e3,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:vercel-labs/agent-skills:skills/react-best-practices/SKILL.md",
		sourceId: "src-vercel-agent-skills",
		owner: "vercel-labs",
		repo: "agent-skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/react-best-practices/SKILL.md",
		name: "react-best-practices",
		displayName: "Vercel React 性能与工程规范",
		description: "消除请求瀑布流、优化渲染边界、打包瘦身与 TypeScript 严格模式实践。",
		category: "development",
		tags: [
			"react",
			"performance",
			"vercel"
		],
		rawUrl: "https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/react-best-practices/SKILL.md",
		repoUrl: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices",
		stars: 14500,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:vercel-labs/agent-skills:skills/web-design-guidelines/SKILL.md",
		sourceId: "src-vercel-agent-skills",
		owner: "vercel-labs",
		repo: "agent-skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/web-design-guidelines/SKILL.md",
		name: "web-design-guidelines",
		displayName: "Web 界面交互与无障碍审计",
		description: "覆盖焦点态、键盘导航、表单反馈、空状态与桌面端响应式细节的系统性审查清单。",
		category: "design",
		tags: [
			"design",
			"a11y",
			"ux",
			"vercel"
		],
		rawUrl: "https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/web-design-guidelines/SKILL.md",
		repoUrl: "https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines",
		stars: 14500,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:obra/superpowers:skills/systematic-debugging/SKILL.md",
		sourceId: "src-obra-superpowers",
		owner: "obra",
		repo: "superpowers",
		branch: "main",
		commitSha: null,
		skillPath: "skills/systematic-debugging/SKILL.md",
		name: "systematic-debugging",
		displayName: "系统化根因排障法 (Debugging)",
		description: "先复现、再定位根因、最后编写回归测试，杜绝盲猜式改代码的科学调试技能。",
		category: "development",
		tags: [
			"debugging",
			"engineering",
			"superpowers"
		],
		rawUrl: "https://raw.githubusercontent.com/obra/superpowers/main/skills/systematic-debugging/SKILL.md",
		repoUrl: "https://github.com/obra/superpowers/tree/main/skills/systematic-debugging",
		stars: 28e3,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:obra/superpowers:skills/brainstorming/SKILL.md",
		sourceId: "src-obra-superpowers",
		owner: "obra",
		repo: "superpowers",
		branch: "main",
		commitSha: null,
		skillPath: "skills/brainstorming/SKILL.md",
		name: "brainstorming",
		displayName: "结构化需求头脑风暴",
		description: "在动手写代码或写文档前，通过精准澄清问题与权衡方案避免返工。",
		category: "writing",
		tags: [
			"planning",
			"writing",
			"product"
		],
		rawUrl: "https://raw.githubusercontent.com/obra/superpowers/main/skills/brainstorming/SKILL.md",
		repoUrl: "https://github.com/obra/superpowers/tree/main/skills/brainstorming",
		stars: 28e3,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:obra/superpowers:skills/writing-plans/SKILL.md",
		sourceId: "src-obra-superpowers",
		owner: "obra",
		repo: "superpowers",
		branch: "main",
		commitSha: null,
		skillPath: "skills/writing-plans/SKILL.md",
		name: "writing-plans",
		displayName: "可执行工程实施方案编写",
		description: "将复杂需求拆解为带验证标准与风险边界的分阶段实施计划。",
		category: "research",
		tags: [
			"planning",
			"architecture",
			"docs"
		],
		rawUrl: "https://raw.githubusercontent.com/obra/superpowers/main/skills/writing-plans/SKILL.md",
		repoUrl: "https://github.com/obra/superpowers/tree/main/skills/writing-plans",
		stars: 28e3,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:pbakaus/impeccable:SKILL.md",
		sourceId: "src-pbakaus-impeccable",
		owner: "pbakaus",
		repo: "impeccable",
		branch: "main",
		commitSha: null,
		skillPath: "SKILL.md",
		name: "impeccable",
		displayName: "Impeccable 视觉去噪与微动效打磨",
		description: "消除界面拥挤与 AI 模板感，把控排版节奏、对比度层级、按钮按压反馈与微交互。",
		category: "design",
		tags: [
			"design",
			"motion",
			"polish"
		],
		rawUrl: "https://raw.githubusercontent.com/pbakaus/impeccable/main/SKILL.md",
		repoUrl: "https://github.com/pbakaus/impeccable",
		stars: 128300,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:MengTo/Skills:agent-skills/web-design/thinking-orbs/SKILL.md",
		sourceId: "src-mengto-skills",
		owner: "MengTo",
		repo: "Skills",
		branch: "main",
		commitSha: null,
		skillPath: "agent-skills/web-design/thinking-orbs/SKILL.md",
		name: "thinking-orbs",
		displayName: "AI 思考呼吸光球 (Thinking Orbs)",
		description: "用轻量 Canvas 2D 构建五态语义 AI 呼吸光球，兼顾 DPR 清晰度、离屏暂停与无障碍降级。",
		category: "design",
		tags: [
			"design",
			"canvas",
			"motion",
			"orb"
		],
		rawUrl: "https://raw.githubusercontent.com/MengTo/Skills/main/agent-skills/web-design/thinking-orbs/SKILL.md",
		repoUrl: "https://github.com/MengTo/Skills/tree/main/agent-skills/web-design/thinking-orbs",
		stars: 10960,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:MengTo/Skills:agent-skills/web-design/progressive-blur/SKILL.md",
		sourceId: "src-mengto-skills",
		owner: "MengTo",
		repo: "Skills",
		branch: "main",
		commitSha: null,
		skillPath: "agent-skills/web-design/progressive-blur/SKILL.md",
		name: "progressive-blur",
		displayName: "渐进边缘柔化遮罩 (Progressive Blur)",
		description: "打造滚动内容边缘无感溶入顶栏与底栏的高级过渡，拒绝生硬文字裁切。",
		category: "design",
		tags: [
			"design",
			"css",
			"blur",
			"scroll"
		],
		rawUrl: "https://raw.githubusercontent.com/MengTo/Skills/main/agent-skills/web-design/progressive-blur/SKILL.md",
		repoUrl: "https://github.com/MengTo/Skills/tree/main/agent-skills/web-design/progressive-blur",
		stars: 10960,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:LottieFiles/motion-design-skill:skills/motion-design/SKILL.md",
		sourceId: "src-lottie-motion",
		owner: "LottieFiles",
		repo: "motion-design-skill",
		branch: "main",
		commitSha: null,
		skillPath: "skills/motion-design/SKILL.md",
		name: "motion-design",
		displayName: "LottieFiles 物理动效与编排规范",
		description: "系统掌握缓动曲线语义、进退场时长阶梯与微交互编排，让软件过渡有真实阻尼质感。",
		category: "design",
		tags: [
			"motion",
			"easing",
			"animation",
			"lottie"
		],
		rawUrl: "https://raw.githubusercontent.com/LottieFiles/motion-design-skill/main/skills/motion-design/SKILL.md",
		repoUrl: "https://github.com/LottieFiles/motion-design-skill",
		stars: 4750,
		official: true,
		hasScripts: false
	},
	{
		id: "gh:mblode/agent-skills:skills/ui-animation/SKILL.md",
		sourceId: "src-mblode-agent-skills",
		owner: "mblode",
		repo: "agent-skills",
		branch: "main",
		commitSha: null,
		skillPath: "skills/ui-animation/SKILL.md",
		name: "ui-animation",
		displayName: "UI 交互动效与共享滑块指南",
		description: "涵盖 layoutId 共享滑块、原子主题切换与 60fps GPU 合成动效实战规范。",
		category: "design",
		tags: [
			"ui",
			"animation",
			"spring",
			"design-engineering"
		],
		rawUrl: "https://raw.githubusercontent.com/mblode/agent-skills/main/skills/ui-animation/SKILL.md",
		repoUrl: "https://github.com/mblode/agent-skills/tree/main/skills/ui-animation",
		stars: 256,
		official: false,
		hasScripts: false
	}
];
function inferCategory(pathAndName, fallback = "development") {
	const lower = pathAndName.toLowerCase();
	if (/(docx|xlsx|pptx|pdf|excel|word|office|sheet|mail|calendar|meeting)/i.test(lower)) return "office";
	if (/(design|ui|ux|css|motion|anim|figma|impeccable|tailwind|frontend|theme)/i.test(lower)) return "design";
	if (/(write|copy|blog|article|doc|brainstorm|summary|translate)/i.test(lower)) return "writing";
	if (/(research|search|analy|plan|audit|compare|data)/i.test(lower)) return "research";
	return fallback;
}
function parseGitHubInputUrl(rawInput) {
	const trimmed = rawInput.trim();
	if (!trimmed) return null;
	const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
	if (shortMatch) return {
		kind: "repo",
		owner: shortMatch[1],
		repo: shortMatch[2].replace(/\.git$/, "")
	};
	let url;
	try {
		url = new URL(trimmed);
	} catch {
		return null;
	}
	if (url.hostname === "raw.githubusercontent.com") {
		const parts = url.pathname.split("/").filter(Boolean);
		if (parts.length >= 4) {
			const [owner, repo, branch, ...rest] = parts;
			return {
				kind: "raw_skill",
				rawUrl: url.toString(),
				owner,
				repo,
				branch,
				skillPath: rest.join("/")
			};
		}
	}
	if (url.hostname === "github.com" || url.hostname === "www.github.com") {
		const parts = url.pathname.split("/").filter(Boolean);
		if (parts.length >= 5 && (parts[2] === "blob" || parts[2] === "raw")) {
			const [owner, repo, , branch, ...rest] = parts;
			const skillPath = rest.join("/");
			return {
				kind: "raw_skill",
				rawUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${skillPath}`,
				owner,
				repo,
				branch,
				skillPath
			};
		}
		if (parts.length >= 2) return {
			kind: "repo",
			owner: parts[0],
			repo: parts[1].replace(/\.git$/, ""),
			branch: parts[2] === "tree" && parts[3] ? parts[3] : void 0
		};
	}
	return null;
}
var GitHubSkillHubService = class {
	db;
	network;
	skillRegistry;
	onSkillsChanged;
	managedGithubRoot;
	stagingRoot;
	constructor(db, network, skillRegistry, onSkillsChanged) {
		this.db = db;
		this.network = network;
		this.skillRegistry = skillRegistry;
		this.onSkillsChanged = onSkillsChanged;
		this.managedGithubRoot = (0, node_path.resolve)(this.skillRegistry.githubRootPath);
		this.stagingRoot = (0, node_path.resolve)(this.db.dataDir, "skills", ".staging");
		this.flags = disabledFeatureFlags();
		this.seedDefaults();
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	lockSummaryPath(dirName) {
		return (0, node_path.join)(this.db.dataDir, "skills", ".locks", `${dirName}.json`);
	}
	writeLockSummary(dirName, manifest) {
		const target = this.lockSummaryPath(dirName);
		(0, node_fs.mkdirSync)((0, node_path.dirname)(target), { recursive: true });
		const summary = {
			dirName,
			digest: skillBundle.skillLockDigest(manifest),
			trustLevel: manifest.trustLevel,
			commitSha: manifest.commitSha,
			sourceRepo: manifest.sourceRepo,
			installedAt: manifest.installedAt
		};
		(0, node_fs.writeFileSync)(target, JSON.stringify(summary, null, 2) + "\n", "utf8");
		// Independent persistent managed-identity registry (P0-R04):
		// even if both lock files later disappear, a managed install
		// can never fall back to genuine-legacy treatment.
		const registryPath = (0, node_path.join)(this.db.dataDir, "skills", ".managed.json");
		let registry = {};
		if ((0, node_fs.existsSync)(registryPath)) {
			// Never rebuild from empty over a corrupt registry: that
			// would erase other installs' managed identity (P0-X02).
			registry = JSON.parse((0, node_fs.readFileSync)(registryPath, "utf8"));
			if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
				throw new Error("SKILL_MANAGED_REGISTRY_CORRUPT: 托管身份注册表损坏，拒绝覆盖");
			}
		}
		registry[dirName] = summary;
		try { this.db.setSetting?.(`skill.managed.${dirName}`, summary.digest); } catch (err) {
			throw new Error(`SKILL_MANAGED_IDENTITY_FAILED: ${err instanceof Error ? err.message : String(err)}`);
		}
		const tmpPath = `${registryPath}.tmp-${process.pid}`;
		(0, node_fs.writeFileSync)(tmpPath, JSON.stringify(registry, null, 2) + "\n", "utf8");
		(0, node_fs.renameSync)(tmpPath, registryPath);
	}
	async applyBundleTrust(skillId, manifest) {
		// Risk scan never grants trust (P0-09). Security-state writes
		// are not optional: failures propagate and roll back the
		// install (P0-R05), and the resulting state is verified.
		if (manifest.trustLevel === "quarantined") {
			this.skillRegistry.setTrust(skillId, "blocked");
			this.skillRegistry.setEnabled(skillId, false);
			const state = this.db.v2.getSkillState(skillId);
			if (!state || state.trustState !== "blocked" || state.enabled) {
				throw new Error("SKILL_TRUST_STATE_FAILED: 隔离技能未能确认 blocked+disabled");
			}
			return "quarantined";
		}
		this.skillRegistry.setEnabled(skillId, false);
		const state = this.db.v2.getSkillState(skillId);
		if (!state || state.enabled) {
			throw new Error("SKILL_TRUST_STATE_FAILED: 未信任技能未能确认 disabled");
		}
		// New content must not inherit human trust granted to different
		// content: trusted only survives when the trusted hash matches
		// the current content hash exactly.
		if (state.trustState === "trusted" && state.trustedContentHash !== state.contentHash) {
			this.skillRegistry.setTrust(skillId, "unreviewed");
		}
		return "untrusted";
	}
	async installSkillBundle(item) {
		(0, node_fs.mkdirSync)(this.managedGithubRoot, { recursive: true });
		const dirName = sanitizeSkillDirSegment(`${item.owner}__${item.name}`);
		const skillSubdir = item.skillPath.includes("/") ? item.skillPath.slice(0, item.skillPath.lastIndexOf("/")) : "";
		const previousInstallations = this.db.v3.listSkillInstallations?.() ?? [];
		const previous = previousInstallations.find((i) => i.skillId === `github:${dirName}`) ?? null;
		let result = null;
		try {
			result = await skillBundle.installSkillDirectoryFromGitHub({
				owner: item.owner,
				repo: item.repo,
				ref: item.commitSha || item.branch || "main",
				skillSubdir,
				skillId: dirName,
				skillsRootDir: this.managedGithubRoot,
				fetchImpl: (url, init) => this.network.fetch(url, { ...(init ?? {}), timeoutMs: 2e4 }),
				githubToken: this.db.v3.getGitHubTokenPlain() ?? undefined
			});
			const validation = validateStagedSkillDirectory(result.installDir, item.name);
			if (!validation.ok) throw new Error(`安全校验未通过：${validation.reason ?? "未知错误"}`);
			const skillId = `github:${dirName}`;
			this.db.v3.upsertSkillInstallation({
				skillId,
				catalogId: item.id,
				sourceId: item.sourceId,
				owner: item.owner,
				repo: item.repo,
				commitSha: result.manifest.commitSha,
				localPath: result.installDir,
				digest: skillBundle.skillLockDigest(result.manifest)
			});
			await this.skillRegistry.scanAll();
			this.writeLockSummary(dirName, result.manifest);
			const trustOutcome = await this.applyBundleTrust(skillId, result.manifest);
			await result.finalizeInstall();
			this.onSkillsChanged?.(this.skillRegistry.listIndex());
			return {
				ok: true,
				skillId,
				localPath: result.installDir,
				commitSha: result.manifest.commitSha,
				trustLevel: result.manifest.trustLevel,
				riskFindings: result.manifest.riskFindings,
				message: trustOutcome === "quarantined"
					? `技能包已下载但风险扫描命中高危规则，已隔离（未启用）：${result.manifest.riskFindings.join("；")}`
					: `已安装技能包「${item.displayName ?? item.name}」（整目录+锁文件校验，未自动启用，请在技能中心审阅后启用并授予信任）`
			};
		} catch (err) {
			if (result) await result.rollbackInstall().catch(() => undefined);
			// Restore previous installation record state.
			try {
				if (previous) this.db.v3.upsertSkillInstallation(previous);
				else this.db.v3.deleteSkillInstallation(`github:${dirName}`);
				await this.skillRegistry.scanAll();
			} catch {}
			return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: `技能包安装失败（旧版本已保留）：${err instanceof Error ? err.message : String(err)}`,
				errorCode: "BUNDLE_INSTALL_FAILED"
			};
		}
	}
	seedDefaults() {
		if (this.db.v3.listSkillSources().length === 0) for (const src of PRESET_SOURCES) this.db.v3.upsertSkillSource(src);
		if (this.db.v3.listSkillCatalog().length === 0) {
			const now = (/* @__PURE__ */ new Date()).toISOString();
			this.db.v3.upsertCatalogItems(STARTER_CATALOG.map((item) => ({
				...item,
				updatedAt: now
			})));
		}
	}
	buildGitHubHeaders() {
		const token = this.db.v3.getGitHubTokenPlain();
		const headers = {
			Accept: "application/vnd.github+json",
			"User-Agent": "Patter-SkillHub/3.0"
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		return headers;
	}
	listSources() {
		return this.db.v3.listSkillSources();
	}
	listCatalog(filter) {
		return this.db.v3.listSkillCatalog(filter);
	}
	/**
	* 通过 GitHub API 实时拉取指定仓库中的全部 SKILL.md，写入目录索引。
	*/
	async syncSource(sourceId) {
		const source = this.db.v3.listSkillSources().find((s) => s.id === sourceId);
		if (!source) throw new Error(`未找到技能源：${sourceId}`);
		const headers = this.buildGitHubHeaders();
		const repoRes = await this.network.fetch(`https://api.github.com/repos/${source.owner}/${source.repo}`, {
			headers,
			timeoutMs: 15e3
		});
		if (!repoRes.ok) throw new Error(repoRes.status === 403 ? "GitHub API 触发匿名限流（HTTP 403），请在「网络与代理」配置代理或可选 GitHub Token" : `GitHub 仓库请求失败（HTTP ${repoRes.status}）`);
		const repoMeta = await repoRes.json();
		const branch = repoMeta.default_branch || source.branch || "main";
		const stars = typeof repoMeta.stargazers_count === "number" ? repoMeta.stargazers_count : null;
		const treeRes = await this.network.fetch(`https://api.github.com/repos/${source.owner}/${source.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
			headers,
			timeoutMs: 2e4
		});
		if (!treeRes.ok) throw new Error(`拉取仓库文件树失败（HTTP ${treeRes.status}）`);
		const treeJson = await treeRes.json();
		const commitSha = treeJson.sha ?? null;
		const allEntries = treeJson.tree ?? [];
		const skillMdPaths = allEntries.filter((e) => e.type === "blob" && typeof e.path === "string" && /(^|\/)SKILL\.md$/i.test(e.path)).map((e) => e.path).slice(0, 60);
		const scriptDirs = /* @__PURE__ */ new Set();
		for (const e of allEntries) if (typeof e.path === "string" && /\/scripts\//i.test(e.path)) {
			const idx = e.path.toLowerCase().indexOf("/scripts/");
			scriptDirs.add(e.path.slice(0, idx));
		}
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const newItems = [];
		for (const skillPath of skillMdPaths) {
			const parentDir = skillPath.includes("/") ? skillPath.slice(0, skillPath.lastIndexOf("/")) : "";
			const folderName = parentDir ? parentDir.split("/").pop() : source.repo;
			const rawUrl = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${branch}/${skillPath}`;
			const repoUrl = parentDir ? `https://github.com/${source.owner}/${source.repo}/tree/${branch}/${parentDir}` : `https://github.com/${source.owner}/${source.repo}`;
			newItems.push({
				id: `gh:${source.owner}/${source.repo}:${skillPath}`,
				sourceId: source.id,
				owner: source.owner,
				repo: source.repo,
				branch,
				commitSha,
				skillPath,
				name: folderName,
				displayName: folderName.split(/[-_]+/).map((w) => w ? w[0].toUpperCase() + w.slice(1) : "").join(" "),
				description: `${source.owner}/${source.repo} · ${parentDir || "根目录"} SKILL.md（点击 + 一键下载并验证）`,
				category: inferCategory(`${folderName} ${parentDir}`, source.category),
				tags: [
					source.owner,
					source.category,
					...source.official ? ["官方源"] : ["社区"]
				],
				rawUrl,
				repoUrl,
				stars,
				official: source.official,
				hasScripts: scriptDirs.has(parentDir),
				updatedAt: now
			});
		}
		if (newItems.length > 0) this.db.v3.upsertCatalogItems(newItems);
		this.db.v3.updateSkillSourceSync(source.id, commitSha, newItems.length);
		return {
			source: this.db.v3.listSkillSources().find((s) => s.id === source.id),
			syncedCount: newItems.length,
			message: newItems.length > 0 ? `已从 ${source.owner}/${source.repo} 同步 ${newItems.length} 个 SKILL.md（commit ${commitSha?.slice(0, 7) ?? "HEAD"}）` : `已连通 ${source.owner}/${source.repo}，但未在该分支发现 SKILL.md 文件`
		};
	}
	/**
	* 混合搜索：优先返回本地精选索引，同时实时调用 GitHub Search API 发现更多公开 Skill 仓库。
	*/
	async search(query, category = "all") {
		const trimmed = query.trim();
		const localItems = this.db.v3.listSkillCatalog({
			query: trimmed,
			category
		});
		if (!trimmed) return {
			items: localItems,
			fromGitHub: false,
			message: `当前目录共收录 ${localItems.length} 个精选技能`
		};
		try {
			const searchUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(`${trimmed} agent skill OR SKILL.md`)}&sort=stars&per_page=8`;
			const res = await this.network.fetch(searchUrl, {
				headers: this.buildGitHubHeaders(),
				timeoutMs: 12e3
			});
			if (!res.ok) return {
				items: localItems,
				fromGitHub: false,
				message: `已从本地缓存匹配 ${localItems.length} 项（GitHub 实时搜索返回 HTTP ${res.status}）`
			};
			const data = await res.json();
			const now = (/* @__PURE__ */ new Date()).toISOString();
			const remoteDiscovered = [];
			const existingIds = new Set(localItems.map((i) => i.id));
			for (const repo of data.items ?? []) {
				const owner = repo.owner?.login;
				const name = repo.name;
				if (!owner || !name) continue;
				const branch = repo.default_branch || "main";
				const id = `gh:${owner}/${name}:SKILL.md`;
				if (existingIds.has(id)) continue;
				remoteDiscovered.push({
					id,
					sourceId: `search:${owner}/${name}`,
					owner,
					repo: name,
					branch,
					commitSha: null,
					skillPath: "SKILL.md",
					name,
					displayName: `${owner}/${name}`,
					description: (repo.description || "GitHub 公开技能仓库，支持一键同步或导入 SKILL.md").slice(0, 180),
					category: inferCategory(`${name} ${repo.description ?? ""}`),
					tags: (repo.topics ?? []).slice(0, 4).concat(["GitHub 搜索"]),
					rawUrl: `https://raw.githubusercontent.com/${owner}/${name}/${branch}/SKILL.md`,
					repoUrl: repo.html_url || `https://github.com/${owner}/${name}`,
					stars: typeof repo.stargazers_count === "number" ? repo.stargazers_count : null,
					official: false,
					hasScripts: false,
					updatedAt: now
				});
			}
			if (remoteDiscovered.length > 0) this.db.v3.upsertCatalogItems(remoteDiscovered);
			const merged = this.db.v3.listSkillCatalog({
				query: trimmed,
				category
			});
			return {
				items: merged,
				fromGitHub: true,
				message: `GitHub 实时搜索完成，共匹配 ${merged.length} 个技能（新增发现 ${remoteDiscovered.length} 个仓库）`
			};
		} catch (err) {
			return {
				items: localItems,
				fromGitHub: false,
				message: `当前网络暂无法访问 GitHub（${err instanceof Error ? err.message : "网络异常"}），已展示本地缓存匹配 ${localItems.length} 项`
			};
		}
	}
	/**
	* 通过粘贴 `owner/repo`、`github.com/.../SKILL.md` 或 `raw.githubusercontent.com/.../SKILL.md` 导入技能。
	*/
	async importFromUrl(inputUrl) {
		const parsed = parseGitHubInputUrl(inputUrl);
		if (!parsed) throw new Error("无法识别该地址，请输入 owner/repo、GitHub 仓库链接或 SKILL.md 直链");
		if (parsed.kind === "raw_skill") {
			const res = await this.network.fetch(parsed.rawUrl, { timeoutMs: 15e3 });
			if (!res.ok) throw new Error(`拉取 SKILL.md 失败（HTTP ${res.status}），请检查链接或代理设置`);
			const rawText = await res.text();
			const parentDir = parsed.skillPath.includes("/") ? parsed.skillPath.slice(0, parsed.skillPath.lastIndexOf("/")) : "";
			const doc = parseSkillMarkdown(rawText, parentDir ? parentDir.split("/").pop() : parsed.repo);
			const id = `gh:${parsed.owner}/${parsed.repo}:${parsed.skillPath}`;
			const now = (/* @__PURE__ */ new Date()).toISOString();
			this.db.v3.upsertCatalogItems([{
				id,
				sourceId: `import:${parsed.owner}/${parsed.repo}`,
				owner: parsed.owner,
				repo: parsed.repo,
				branch: parsed.branch,
				commitSha: null,
				skillPath: parsed.skillPath,
				name: doc.name,
				displayName: doc.displayName,
				description: doc.description || `导入自 ${parsed.owner}/${parsed.repo}`,
				category: inferCategory(`${doc.name} ${doc.description} ${doc.tags.join(" ")}`),
				tags: doc.tags.length > 0 ? doc.tags : ["手动导入"],
				rawUrl: parsed.rawUrl,
				repoUrl: `https://github.com/${parsed.owner}/${parsed.repo}`,
				stars: null,
				official: false,
				hasScripts: false,
				updatedAt: now
			}]);
			const item = this.db.v3.getCatalogItem(id);
			return {
				items: [item],
				message: `已成功解析并收录技能「${item.displayName}」，点击 + 即可热安装`
			};
		}
		const sourceId = `src-${sanitizeSkillDirSegment(`${parsed.owner}-${parsed.repo}`)}`;
		const src = this.db.v3.upsertSkillSource({
			id: sourceId,
			owner: parsed.owner,
			repo: parsed.repo,
			branch: parsed.branch || "main",
			label: `${parsed.owner}/${parsed.repo}`,
			description: `用户自定义导入的 GitHub 技能源`,
			category: "development",
			sourceKind: "multi_skill_repo",
			official: false
		});
		const syncRes = await this.syncSource(src.id);
		return {
			items: this.db.v3.listSkillCatalog({ sourceId: src.id }),
			message: syncRes.message
		};
	}
	/**
	* 一键热安装：下载 SKILL.md 到 staging -> 安全校验 -> 原子切换至托管目录 -> 刷新 SkillRegistry -> 广播刷新 `/` 菜单。
	*/
	async installSkill(catalogId) {
		const item = this.db.v3.getCatalogItem(catalogId);
		if (item && this.flags.isEnabled("skillBundleInstall")) return this.installSkillBundle(item);
		if (!item) return {
			ok: false,
			skillId: null,
			localPath: null,
			commitSha: null,
			message: `未找到目录项：${catalogId}`,
			errorCode: "CATALOG_ITEM_NOT_FOUND"
		};
		(0, node_fs.mkdirSync)(this.managedGithubRoot, { recursive: true });
		(0, node_fs.mkdirSync)(this.stagingRoot, { recursive: true });
		const stagingDir = (0, node_path.join)(this.stagingRoot, `pkg-${(0, node_crypto.randomUUID)().slice(0, 10)}`);
		(0, node_fs.mkdirSync)(stagingDir, { recursive: true });
		try {
			const res = await this.network.fetch(item.rawUrl, { timeoutMs: 2e4 });
			if (!res.ok) return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: `下载 SKILL.md 失败（HTTP ${res.status}）。请先检查「网络与代理」中 GitHub 连通性。`,
				errorCode: "DOWNLOAD_FAILED"
			};
			const rawMarkdown = await res.text();
			if (!rawMarkdown.trim()) return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: "下载到的 SKILL.md 内容为空",
				errorCode: "EMPTY_SKILL_MD"
			};
			(0, node_fs.writeFileSync)((0, node_path.join)(stagingDir, "SKILL.md"), rawMarkdown, "utf8");
			const validation = validateStagedSkillDirectory(stagingDir, item.name);
			if (!validation.ok || !validation.parsed || !validation.digest) return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: `安全校验未通过：${validation.reason ?? "未知错误"}`,
				errorCode: "VALIDATION_FAILED"
			};
			const dirName = sanitizeSkillDirSegment(`${item.owner}__${validation.parsed.name}`);
			const targetDir = (0, node_path.resolve)(this.managedGithubRoot, dirName);
			if (!isPathInsideRoot(this.managedGithubRoot, targetDir)) return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: "目标安装路径越界，已拒绝安装",
				errorCode: "PATH_ESCAPE"
			};
			if ((0, node_fs.existsSync)(targetDir)) (0, node_fs.rmSync)(targetDir, {
				recursive: true,
				force: true
			});
			(0, node_fs.renameSync)(stagingDir, targetDir);
			const skillId = `github:${dirName}`;
			this.db.v3.upsertSkillInstallation({
				skillId,
				catalogId: item.id,
				sourceId: item.sourceId,
				owner: item.owner,
				repo: item.repo,
				commitSha: item.commitSha,
				localPath: targetDir,
				digest: validation.digest
			});
			await this.skillRegistry.scanAll();
			try {
				this.skillRegistry.setEnabled(skillId, true);
			} catch {}
			const latestSkills = this.skillRegistry.listIndex();
			this.onSkillsChanged?.(latestSkills);
			return {
				ok: true,
				skillId,
				localPath: targetDir,
				commitSha: item.commitSha,
				message: `已安装技能「${validation.parsed.displayName}」，现在可在输入框直接输入 /${validation.parsed.name} 调用`
			};
		} catch (err) {
			return {
				ok: false,
				skillId: null,
				localPath: null,
				commitSha: item.commitSha,
				message: `安装失败：${err instanceof Error ? err.message : String(err)}`,
				errorCode: "INSTALL_EXCEPTION"
			};
		} finally {
			if ((0, node_fs.existsSync)(stagingDir)) try {
				(0, node_fs.rmSync)(stagingDir, {
					recursive: true,
					force: true
				});
			} catch {}
		}
	}
	/**
	* 安全卸载由 Patter SkillHub 托管安装的 GitHub 技能（绝不触碰用户全局目录）。
	*/
	async uninstallSkill(skillId) {
		const rec = this.db.v3.deleteSkillInstallation(skillId);
		if (!rec) return {
			ok: false,
			message: "仅支持卸载通过 SkillHub 安装的托管技能（不会删除本机全局技能目录）"
		};
		const resolvedTarget = (0, node_path.resolve)(rec.localPath);
		if (isPathInsideRoot(this.managedGithubRoot, resolvedTarget) && (0, node_fs.existsSync)(resolvedTarget)) (0, node_fs.rmSync)(resolvedTarget, {
			recursive: true,
			force: true
		});
		await this.skillRegistry.scanAll();
		this.onSkillsChanged?.(this.skillRegistry.listIndex());
		return {
			ok: true,
			message: `已卸载技能 ${skillId}`
		};
	}
	/**
	* Patter 5.0：从本机任意文件夹安全校验并热导入技能（支持含 SKILL.md 与附属 references/scripts）。
	* 拒绝符号链接越界、超大目录与非法 Frontmatter，导入后立即触发本地注册表热刷新。
	*/
	async importFromLocalFolder(sourceFolderPath) {
		const resolvedSrc = (0, node_path.resolve)(sourceFolderPath);
		if (!(0, node_fs.existsSync)(resolvedSrc) || !(0, node_fs.lstatSync)(resolvedSrc).isDirectory()) return {
			ok: false,
			skillId: null,
			skillName: null,
			localPath: null,
			hasScripts: false,
			fileCount: 0,
			message: "所选路径不是有效文件夹"
		};
		const skillMdSrc = (0, node_path.join)(resolvedSrc, "SKILL.md");
		if (!(0, node_fs.existsSync)(skillMdSrc)) return {
			ok: false,
			skillId: null,
			skillName: null,
			localPath: null,
			hasScripts: false,
			fileCount: 0,
			message: "该文件夹根目录未包含 SKILL.md 文件，请选择标准的 Skill 目录"
		};
		(0, node_fs.mkdirSync)(this.managedGithubRoot, { recursive: true });
		(0, node_fs.mkdirSync)(this.stagingRoot, { recursive: true });
		const stagingDir = (0, node_path.join)(this.stagingRoot, `local-${(0, node_crypto.randomUUID)().slice(0, 8)}`);
		(0, node_fs.mkdirSync)(stagingDir, { recursive: true });
		let fileCount = 0;
		let totalBytes = 0;
		let hasScripts = false;
		const MAX_FILES = 60;
		const MAX_BYTES = 4194304;
		const copyDirSafe = (srcDir, dstDir) => {
			(0, node_fs.mkdirSync)(dstDir, { recursive: true });
			const entries = (0, node_fs.readdirSync)(srcDir);
			for (const entry of entries) {
				if (entry === ".git" || entry === "node_modules" || entry === ".DS_Store") continue;
				const srcPath = (0, node_path.join)(srcDir, entry);
				const dstPath = (0, node_path.join)(dstDir, entry);
				const st = (0, node_fs.lstatSync)(srcPath);
				if (st.isSymbolicLink()) throw new Error(`检测到符号链接（${entry}），出于安全策略已拒绝导入`);
				if (st.isDirectory()) {
					if (entry.toLowerCase() === "scripts") hasScripts = true;
					copyDirSafe(srcPath, dstPath);
				} else if (st.isFile()) {
					fileCount += 1;
					totalBytes += st.size;
					if (fileCount > MAX_FILES) throw new Error(`文件夹包含超过 ${MAX_FILES} 个文件，超出技能包体积上限`);
					if (totalBytes > MAX_BYTES) throw new Error("技能包总大小超过 4MB 上限");
					(0, node_fs.copyFileSync)(srcPath, dstPath);
				}
			}
		};
		try {
			copyDirSafe(resolvedSrc, stagingDir);
			const validation = validateStagedSkillDirectory(stagingDir, (0, node_path.basename)(resolvedSrc));
			if (!validation.ok || !validation.parsed || !validation.digest) return {
				ok: false,
				skillId: null,
				skillName: null,
				localPath: null,
				hasScripts,
				fileCount,
				message: `技能校验未通过：${validation.reason ?? "SKILL.md 格式错误"}`
			};
			const dirName = sanitizeSkillDirSegment(`local__${validation.parsed.name}`);
			let bundleManifest = null;
			if (this.flags.isEnabled("skillBundleInstall")) {
				const files = [];
				const walkFiles = (dir, prefix) => {
					for (const entry of (0, node_fs.readdirSync)(dir, { withFileTypes: true })) {
						const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
						if (entry.isDirectory()) walkFiles((0, node_path.join)(dir, entry.name), rel);
						else if (entry.isFile() && rel !== "skill-lock.json") {
							const content = (0, node_fs.readFileSync)((0, node_path.join)(dir, entry.name));
							files.push({ relPath: skillBundle.sanitizeBundleRelPath(rel), content });
						}
					}
				};
				walkFiles(stagingDir, "");
				const audit = skillBundle.auditSkillFilesRisk(files);
				bundleManifest = {
					schemaVersion: 1,
					skillId: dirName,
					sourceRepo: "local-folder",
					commitSha: "local",
					skillSubdir: "",
					installedAt: new Date().toISOString(),
					trustLevel: audit.trustLevel,
					riskFindings: audit.findings,
					files: files.map((f) => ({
						relPath: f.relPath,
						sizeBytes: f.content.length,
						sha256: (0, node_crypto.createHash)("sha256").update(f.content).digest("hex")
					}))
				};
				(0, node_fs.writeFileSync)((0, node_path.join)(stagingDir, "skill-lock.json"), JSON.stringify(bundleManifest, null, 2) + "\n", "utf8");
			}
			const targetDir = (0, node_path.resolve)(this.managedGithubRoot, dirName);
			if (!isPathInsideRoot(this.managedGithubRoot, targetDir)) return {
				ok: false,
				skillId: null,
				skillName: null,
				localPath: null,
				hasScripts,
				fileCount,
				message: "目标导入路径越界，已拒绝导入"
			};
			if ((0, node_fs.existsSync)(targetDir)) (0, node_fs.rmSync)(targetDir, {
				recursive: true,
				force: true
			});
			(0, node_fs.renameSync)(stagingDir, targetDir);
			const skillId = `github:${dirName}`;
			this.db.v3.upsertSkillInstallation({
				skillId,
				catalogId: null,
				sourceId: "local-folder-import",
				owner: "local",
				repo: validation.parsed.name,
				commitSha: null,
				localPath: targetDir,
				digest: validation.digest
			});
			await this.skillRegistry.scanAll();
			if (bundleManifest) {
				this.writeLockSummary(dirName, bundleManifest);
				await this.applyBundleTrust(skillId, bundleManifest);
			} else try {
				this.skillRegistry.setEnabled(skillId, true);
			} catch {}
			this.onSkillsChanged?.(this.skillRegistry.listIndex());
			return {
				ok: true,
				skillId,
				skillName: validation.parsed.displayName || validation.parsed.name,
				localPath: targetDir,
				hasScripts,
				fileCount,
				message: `已成功导入本地技能「${validation.parsed.displayName || validation.parsed.name}」（共 ${fileCount} 个文件），可在对话中输入 /${validation.parsed.name} 直接调用`
			};
		} catch (err) {
			return {
				ok: false,
				skillId: null,
				skillName: null,
				localPath: null,
				hasScripts,
				fileCount,
				message: `导入失败：${err instanceof Error ? err.message : String(err)}`
			};
		} finally {
			if ((0, node_fs.existsSync)(stagingDir)) try {
				(0, node_fs.rmSync)(stagingDir, {
					recursive: true,
					force: true
				});
			} catch {}
		}
	}
};
module.exports = { PRESET_SOURCES, STARTER_CATALOG, inferCategory, parseGitHubInputUrl, GitHubSkillHubService };
