// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/presets.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
// D:/反重力/antigravity/scratch/patter/src/shared/presets.ts
var SEED_TIME = "2026-12-19T05:30:00.000Z";
var DEFAULT_SITES = [{
	id: "site-autocode",
	name: "Auto-Code",
	baseUrl: "https://vip.auto-code.net",
	panelKind: "sub2api",
	openaiBase: "https://vip.auto-code.net/v1",
	anthropicBase: "https://vip.auto-code.net",
	userConcurrency: 50,
	discountWindows: [{
		label: "深夜折扣 95 折",
		from: "23:00",
		to: "09:00",
		timezone: "Asia/Shanghai",
		factor: .95
	}],
	pricingMode: "latest",
	hasInputAudit: false,
	notes: "Sub2API 定制版；支持组合分组、Codex WebSocket v2、23:00–09:00 深夜 95 折；并发上限 50。",
	balanceUsd: 30,
	balanceUpdatedAt: SEED_TIME,
	hasLoginSession: false,
	lastProbeOk: null,
	lastProbeLatencyMs: null,
	lastProbeMessage: null,
	createdAt: SEED_TIME
}, {
	id: "site-digitalcats",
	name: "DigitalCats 电子猫",
	baseUrl: "https://www.digitalcats.cc",
	panelKind: "sub2api",
	openaiBase: "https://www.digitalcats.cc/v1",
	anthropicBase: "https://www.digitalcats.cc",
	userConcurrency: 10,
	discountWindows: [],
	pricingMode: "latest",
	hasInputAudit: true,
	notes: "Sub2API v2.30.0；支持 /v1/usage/records 对账、多分组 Key、渠道降智监控；注意站点开启了输入风险审计。",
	balanceUsd: 1,
	balanceUpdatedAt: SEED_TIME,
	hasLoginSession: false,
	lastProbeOk: null,
	lastProbeLatencyMs: null,
	lastProbeMessage: null,
	createdAt: SEED_TIME
}];
var DEFAULT_PURCHASE_LOTS = [{
	id: "lot-autocode-1",
	siteId: "site-autocode",
	paidCny: 2,
	receivedUsd: 30,
	note: "首购：¥2 买 $30 额度（折合 ¥0.0667 / $）",
	purchasedAt: SEED_TIME
}, {
	id: "lot-digitalcats-1",
	siteId: "site-digitalcats",
	paidCny: 1,
	receivedUsd: 1,
	note: "站内标准充值汇率：¥1 = $1 额度",
	purchasedAt: SEED_TIME
}];
var DEFAULT_GROUPS = [
	{
		id: "grp-ac-welfare",
		siteId: "site-autocode",
		groupName: "限时福利分组 2.8x",
		vendor: "openai",
		multiplier: 2.8,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "福利"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol",
			"gpt-5.6-sol",
			"gpt-5.5"
		],
		notes: "高性价比不降智 OpenAI 分组",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-plus",
		siteId: "site-autocode",
		groupName: "Plus 账户分组 4x",
		vendor: "openai",
		multiplier: 4,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "高缓存"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol",
			"gpt-6.1-sol",
			"gpt-5.6-sol"
		],
		notes: "缓存率约 90%，日常稳定，生图暂禁",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-pro",
		siteId: "site-autocode",
		groupName: "Pro 账户超稳分组 7x",
		vendor: "openai",
		multiplier: 7,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "高速"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol"
		],
		notes: "高优先级，自动开启 fast",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-official-gpt",
		siteId: "site-autocode",
		groupName: "gpt-6-astra 顶级官 KEY 10x",
		vendor: "openai",
		multiplier: 10,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: [
			"官Key",
			"不降智",
			"ultrafast"
		],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra"
		],
		notes: "OpenAI 官方真 Key，免费升级 ultrafast 8 倍速",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-cursor-claude",
		siteId: "site-autocode",
		groupName: "Cursor 渠道 Claude 15x",
		vendor: "anthropic",
		multiplier: 15,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["第三方渠道"],
		models: [
			"claude-opus-5-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5",
			"claude-haiku-4-5"
		],
		notes: "Cursor 渠道 Claude",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-claude-max20",
		siteId: "site-autocode",
		groupName: "Claude 官方 max-20 30x",
		vendor: "anthropic",
		multiplier: 30,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["官Key", "不降智"],
		models: [
			"claude-opus-5-5",
			"claude-opus-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5"
		],
		notes: "Claude max20 号池",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-claude-ent",
		siteId: "site-autocode",
		groupName: "企业级 Claude-MAX 0 注入 40x",
		vendor: "anthropic",
		multiplier: 40,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: [
			"官Key",
			"0注入",
			"不降智"
		],
		models: [
			"claude-opus-5-5",
			"claude-opus-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5"
		],
		notes: "顶级 0 注入 Claude MAX 渠道",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-domestic",
		siteId: "site-autocode",
		groupName: "国产模型 0.2x",
		vendor: "domestic",
		multiplier: .2,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["高性价比"],
		models: [
			"deepseek-v4.1-flash",
			"glm-5.3",
			"glm-5.3-flash",
			"kimi-k2.7-code",
			"minimax-m4"
		],
		notes: "极低成本调研、摘要与文档模型",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-gemini",
		siteId: "site-autocode",
		groupName: "gemini-ultra 15x",
		vendor: "google",
		multiplier: 15,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["实验性"],
		models: ["gemini-4-neon", "gemini-4-hydrogen"],
		notes: "实验性 Gemini 分组",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-ac-img4k",
		siteId: "site-autocode",
		groupName: "原生 4K 生图（按张）",
		vendor: "openai",
		multiplier: 1,
		billingMode: "per_image",
		perImageUsd: 4,
		qualityTags: ["4K生图"],
		models: ["gpt-image-2"],
		notes: "Adobe 原生渠道，固定 $4 额度/张",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-gpt-low",
		siteId: "site-digitalcats",
		groupName: "GPT 低价福利 0.03x",
		vendor: "openai",
		multiplier: .03,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["福利", "极低价"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol",
			"gpt-6.1-sol",
			"gpt-5.6-sol",
			"gpt-5.5"
		],
		notes: "超低倍率日常测试与编码分组",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-gpt-deal",
		siteId: "site-digitalcats",
		groupName: "GPT 不降智特惠 0.075x",
		vendor: "openai",
		multiplier: .075,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "福利"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol",
			"gpt-6.1-sol",
			"gpt-5.6-sol"
		],
		notes: "兼顾质量与极低成本",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-gpt-clean",
		siteId: "site-digitalcats",
		groupName: "GPT 不降智 0.14x",
		vendor: "openai",
		multiplier: .14,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol",
			"gpt-6.1-sol",
			"gpt-5.6-sol"
		],
		notes: "主力 Codex 稳定不降智档位",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-gpt-fast",
		siteId: "site-digitalcats",
		groupName: "GPT ultrafast 八倍速 0.25x",
		vendor: "openai",
		multiplier: .25,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "ultrafast"],
		models: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"gpt-6-astra",
			"gpt-6.2-sol"
		],
		notes: "高响应速度",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-cc-rev",
		siteId: "site-digitalcats",
		groupName: "CC 逆向 0.5x",
		vendor: "anthropic",
		multiplier: .5,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["逆向"],
		models: [
			"claude-opus-5-5",
			"claude-opus-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5",
			"claude-haiku-4-5"
		],
		notes: "高性价比 Claude 通道，支持 1M 上下文模型",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-ccmax",
		siteId: "site-digitalcats",
		groupName: "CCMAX 满血 1x",
		vendor: "anthropic",
		multiplier: 1,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智", "满血"],
		models: [
			"claude-opus-5-5",
			"claude-opus-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5",
			"claude-haiku-4-5"
		],
		notes: "稳定满血 Claude",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-ccmax0",
		siteId: "site-digitalcats",
		groupName: "CCMAX 0 注入 1.3x",
		vendor: "anthropic",
		multiplier: 1.3,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: [
			"官Key",
			"0注入",
			"不降智"
		],
		models: [
			"claude-opus-5-5",
			"claude-opus-5",
			"claude-sonnet-5-5",
			"claude-sonnet-5"
		],
		notes: "纯净 0 注入 Claude 通道",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-deepseek",
		siteId: "site-digitalcats",
		groupName: "Deepseek 0.1x",
		vendor: "deepseek",
		multiplier: .1,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["峰谷计价"],
		models: ["deepseek-v4.1-flash"],
		notes: "按官方峰谷计价",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-glm",
		siteId: "site-digitalcats",
		groupName: "智谱 GLM 0.1x",
		vendor: "domestic",
		multiplier: .1,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["人民币基准"],
		models: ["glm-5.3", "glm-5.3-flash"],
		notes: "站点标注按人民币结算",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-gemini",
		siteId: "site-digitalcats",
		groupName: "Gemini Ultra 0.5x",
		vendor: "google",
		multiplier: .5,
		billingMode: "token",
		perImageUsd: null,
		qualityTags: ["不降智"],
		models: [
			"gemini-4-neon",
			"gemini-4-hydrogen",
			"gemini-4-carbon"
		],
		notes: "Gemini 4 系列",
		updatedAt: SEED_TIME
	},
	{
		id: "grp-dc-img",
		siteId: "site-digitalcats",
		groupName: "生图分组（按张）",
		vendor: "openai",
		multiplier: 1,
		billingMode: "per_image",
		perImageUsd: .035,
		qualityTags: ["4K生图"],
		models: ["gpt-image-2"],
		notes: "1K/2K $0.03/张，4K $0.035/张",
		updatedAt: SEED_TIME
	}
];
var DEFAULT_OFFICIAL_PRICES = [
	{
		model: "gpt-6.3-astra",
		vendor: "openai",
		inputUsdPer1M: 5,
		outputUsdPer1M: 25,
		cacheReadUsdPer1M: .5,
		contextWindow: "272K+"
	},
	{
		model: "gpt-6.2-astra",
		vendor: "openai",
		inputUsdPer1M: 3,
		outputUsdPer1M: 15,
		cacheReadUsdPer1M: .3,
		contextWindow: "272K+"
	},
	{
		model: "gpt-6-astra",
		vendor: "openai",
		inputUsdPer1M: 2.5,
		outputUsdPer1M: 12.5,
		cacheReadUsdPer1M: .25,
		contextWindow: "272K+"
	},
	{
		model: "gpt-6.2-sol",
		vendor: "openai",
		inputUsdPer1M: 1.5,
		outputUsdPer1M: 6,
		cacheReadUsdPer1M: .15,
		contextWindow: "272K"
	},
	{
		model: "gpt-6.1-sol",
		vendor: "openai",
		inputUsdPer1M: 1.25,
		outputUsdPer1M: 5,
		cacheReadUsdPer1M: .125,
		contextWindow: "272K"
	},
	{
		model: "gpt-5.6-sol",
		vendor: "openai",
		inputUsdPer1M: 1,
		outputUsdPer1M: 4,
		cacheReadUsdPer1M: .1,
		contextWindow: "272K"
	},
	{
		model: "gpt-5.5",
		vendor: "openai",
		inputUsdPer1M: 2,
		outputUsdPer1M: 8,
		cacheReadUsdPer1M: .2,
		contextWindow: "272K"
	},
	{
		model: "claude-opus-5-5",
		vendor: "anthropic",
		inputUsdPer1M: 15,
		outputUsdPer1M: 75,
		cacheReadUsdPer1M: 1.5,
		contextWindow: "200K / 1M"
	},
	{
		model: "claude-opus-5",
		vendor: "anthropic",
		inputUsdPer1M: 15,
		outputUsdPer1M: 75,
		cacheReadUsdPer1M: 1.5,
		contextWindow: "200K"
	},
	{
		model: "claude-sonnet-5-5",
		vendor: "anthropic",
		inputUsdPer1M: 3,
		outputUsdPer1M: 15,
		cacheReadUsdPer1M: .3,
		contextWindow: "200K / 1M"
	},
	{
		model: "claude-sonnet-5",
		vendor: "anthropic",
		inputUsdPer1M: 3,
		outputUsdPer1M: 15,
		cacheReadUsdPer1M: .3,
		contextWindow: "200K"
	},
	{
		model: "claude-haiku-4-5",
		vendor: "anthropic",
		inputUsdPer1M: .8,
		outputUsdPer1M: 4,
		cacheReadUsdPer1M: .08,
		contextWindow: "200K"
	},
	{
		model: "gemini-4-neon",
		vendor: "google",
		inputUsdPer1M: 2.5,
		outputUsdPer1M: 15,
		cacheReadUsdPer1M: .25,
		contextWindow: "1M"
	},
	{
		model: "gemini-4-hydrogen",
		vendor: "google",
		inputUsdPer1M: .5,
		outputUsdPer1M: 3,
		cacheReadUsdPer1M: .05,
		contextWindow: "1M"
	},
	{
		model: "deepseek-v4.1-flash",
		vendor: "deepseek",
		inputUsdPer1M: .27,
		outputUsdPer1M: 1.1,
		cacheReadUsdPer1M: .07,
		contextWindow: "128K"
	},
	{
		model: "glm-5.3",
		vendor: "domestic",
		inputUsdPer1M: .6,
		outputUsdPer1M: 2.2,
		cacheReadUsdPer1M: .15,
		contextWindow: "128K"
	},
	{
		model: "glm-5.3-flash",
		vendor: "domestic",
		inputUsdPer1M: .1,
		outputUsdPer1M: .4,
		cacheReadUsdPer1M: .02,
		contextWindow: "128K"
	}
];
var DEFAULT_ROLES = [
	{
		id: "role-planner",
		name: "架构规划师",
		avatar: "🧭",
		color: "#2EA8B3",
		workerKind: "antigravity",
		preferredModel: "gemini-4-neon",
		scenario: "think",
		minQualityTags: ["不降智"],
		budgetCnyPerTask: .5,
		systemPrompt: "将需求拆解为带依赖关系的任务卡，明确每张卡的验收标准与负责人，不直接写业务代码。",
		tools: [
			"fs.read",
			"fs.search",
			"agent.delegate"
		]
	},
	{
		id: "role-coder",
		name: "核心编码手",
		avatar: "💻",
		color: "#34B37E",
		workerKind: "codex",
		preferredModel: "gpt-6.2-astra",
		scenario: "default",
		minQualityTags: ["不降智"],
		budgetCnyPerTask: 1,
		systemPrompt: "在独立 git worktree 中按照任务卡实现代码与单元测试，保持改动克制并输出变更摘要。",
		tools: [
			"fs.read",
			"fs.write",
			"shell.run",
			"git.diff"
		]
	},
	{
		id: "role-reviewer",
		name: "异源审查员",
		avatar: "🧐",
		color: "#D99B38",
		workerKind: "antigravity",
		preferredModel: "claude-sonnet-5-5",
		scenario: "think",
		minQualityTags: ["不降智"],
		budgetCnyPerTask: .5,
		systemPrompt: "使用与编码手不同的模型家族严格审查 diff，逐条核对验收标准并给出文件行号级意见。",
		tools: ["fs.read", "git.diff"]
	},
	{
		id: "role-researcher",
		name: "低成本调研员",
		avatar: "🔍",
		color: "#7A93AC",
		workerKind: "api",
		preferredModel: "deepseek-v4.1-flash",
		scenario: "background",
		minQualityTags: [],
		budgetCnyPerTask: .1,
		systemPrompt: "快速阅读大段文档与代码结构，提炼结构化摘要写入任务黑板，把上下文 Token 压到最低。",
		tools: [
			"fs.read",
			"fs.search",
			"web.fetch"
		]
	},
	{
		id: "role-tester",
		name: "自动化测试员",
		avatar: "🧪",
		color: "#9F80E3",
		workerKind: "codex",
		preferredModel: "gpt-6.2-sol",
		scenario: "default",
		minQualityTags: [],
		budgetCnyPerTask: .4,
		systemPrompt: "编写并执行边界测试用例，失败时把最小复现步骤与堆栈回报给编码手。",
		tools: [
			"fs.read",
			"fs.write",
			"shell.run"
		]
	}
];
var DEFAULT_TEAMS = [
	{
		id: "team-patter-core",
		name: "反重力 × Codex 主力开发组",
		description: "反重力负责架构规划与异源审查，Codex 走低价不降智中转写代码与测试，国产 API 负责调研与文档。",
		mode: "supervisor",
		memberRoleIds: [
			"role-planner",
			"role-researcher",
			"role-coder",
			"role-reviewer",
			"role-tester"
		],
		totalBudgetCny: 3
	},
	{
		id: "team-review-loop",
		name: "Codex 写码 + 反重力严审循环",
		description: "适合关键模块开发：Codex 实现 → 反重力审查打回 → 修复直到全部通过。",
		mode: "review-loop",
		memberRoleIds: ["role-coder", "role-reviewer"],
		totalBudgetCny: 1.5
	},
	{
		id: "team-ultra-budget",
		name: "极省钱调研写作组",
		description: "全部走 ¥0.01–¥0.03 档低价中转通道，适合批量总结、写脚本和整理资料。",
		mode: "pipeline",
		memberRoleIds: ["role-researcher", "role-coder"],
		totalBudgetCny: .5
	}
];
function getStoredSchemaVersion(db) {
	try {
		const row = db.prepare(`SELECT value FROM settings WHERE key = 'schema_version'`).get();
		if (!row || !row.value) return 1;
		const n = Number(row.value);
		return Number.isFinite(n) && n >= 1 ? n : 1;
	} catch {
		return 1;
	}
}
function hasExistingUserData(db) {
	try {
		const row = db.prepare(`SELECT COUNT(*) AS c FROM sites`).get();
		return Number(row?.c ?? 0) > 0;
	} catch {
		return false;
	}
}
function safeAlter(db, sql) {
	try {
		db.exec(sql);
	} catch {}
}
/**
* 兼容增量迁移：
* - v1 -> v2：新增 Patter 2.0 P1 九张表及索引。
* - v2 -> v3：新增 Patter 3.0 订阅、GitHub SkillHub 源/目录/安装记录、外部连接器表，并向 conversations 添加专家/选型/权限列。
* - 迁移前自动 WAL checkpoint 冷备，重复启动幂等，绝不破坏用户既有数据。
*/
function runPatter2Migrations(db, dataDir, dbPath) {
	const previousVersion = getStoredSchemaVersion(db);
	let backupPath = null;
	if (previousVersion < 5 && hasExistingUserData(db) && (0, node_fs.existsSync)(dbPath) && (0, node_fs.statSync)(dbPath).size > 0) try {
		const backupDir = (0, node_path.join)(dataDir, "backups");
		(0, node_fs.mkdirSync)(backupDir, { recursive: true });
		const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
		backupPath = (0, node_path.join)(backupDir, `pre-v5-migration-${stamp}.db`);
		db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
		(0, node_fs.copyFileSync)(dbPath, backupPath);
	} catch {
		backupPath = null;
	}
	db.exec(`
    -- ===== Patter 2.0 (v2) 九张表 =====
    CREATE TABLE IF NOT EXISTS skills_state (
      skill_id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      root_id TEXT NOT NULL,
      relative_dir TEXT NOT NULL,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      trust_state TEXT NOT NULL DEFAULT 'unreviewed',
      content_hash TEXT NOT NULL,
      trusted_content_hash TEXT,
      manifest_json TEXT NOT NULL DEFAULT '{}',
      last_used_at TEXT,
      use_count INTEGER NOT NULL DEFAULT 0,
      discovered_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_skills_state_source_enabled ON skills_state(source, enabled);
    CREATE INDEX IF NOT EXISTS idx_skills_state_name ON skills_state(name);

    CREATE TABLE IF NOT EXISTS skill_bindings (
      skill_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      binding_mode TEXT NOT NULL DEFAULT 'preferred',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(skill_id, role_id)
    );
    CREATE INDEX IF NOT EXISTS idx_skill_bindings_role ON skill_bindings(role_id);

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      root_run_id TEXT NOT NULL,
      parent_run_id TEXT,
      conversation_id TEXT NOT NULL,
      workspace_id TEXT,
      role_id TEXT,
      team_id TEXT,
      title TEXT NOT NULL,
      scene TEXT NOT NULL DEFAULT 'office',
      mode TEXT NOT NULL DEFAULT 'execute',
      executor TEXT NOT NULL DEFAULT 'patter',
      status TEXT NOT NULL DEFAULT 'created',
      budget_nano_cny INTEGER,
      settled_nano_cny INTEGER,
      reserved_nano_cny INTEGER NOT NULL DEFAULT 0,
      model_turns INTEGER NOT NULL DEFAULT 0,
      tool_calls INTEGER NOT NULL DEFAULT 0,
      policy_json TEXT NOT NULL DEFAULT '{}',
      error_code TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_agent_runs_conv_created ON agent_runs(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_status ON agent_runs(status);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_workspace ON agent_runs(workspace_id);

    CREATE TABLE IF NOT EXISTS agent_steps (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
      sequence_no INTEGER NOT NULL,
      step_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      role_id TEXT,
      tool_name TEXT,
      tool_call_id TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      input_ref TEXT,
      output_ref TEXT,
      payload_hash TEXT,
      approval_id TEXT,
      artifact_id TEXT,
      estimated_nano_cny INTEGER,
      settled_nano_cny INTEGER,
      error_code TEXT,
      error_message TEXT,
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(run_id, sequence_no)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_steps_run_seq ON agent_steps(run_id, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_agent_steps_status ON agent_steps(status);

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      step_id TEXT,
      action_type TEXT NOT NULL,
      risk_level TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'pending',
      workspace_id TEXT NOT NULL,
      target_display TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      decision TEXT,
      decision_reason TEXT,
      requested_at TEXT NOT NULL,
      decided_at TEXT,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_approvals_run_status ON approvals(run_id, status);
    CREATE INDEX IF NOT EXISTS idx_approvals_status_created ON approvals(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS artifacts (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      step_id TEXT,
      conversation_id TEXT,
      workspace_id TEXT,
      parent_artifact_id TEXT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'text/plain',
      content_text TEXT,
      content_json TEXT,
      content_hash TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      storage_kind TEXT NOT NULL DEFAULT 'inline_sqlite',
      relative_storage_path TEXT,
      exported_relative_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_artifacts_conv_created ON artifacts(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_artifacts_run ON artifacts(run_id);
    CREATE INDEX IF NOT EXISTS idx_artifacts_kind ON artifacts(kind);

    CREATE TABLE IF NOT EXISTS prompt_enhancements (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      run_id TEXT,
      draft_revision INTEGER NOT NULL DEFAULT 0,
      style TEXT NOT NULL,
      original_text TEXT NOT NULL,
      enhanced_text TEXT NOT NULL,
      suggested_skill_ids_json TEXT NOT NULL DEFAULT '[]',
      suggested_mode TEXT NOT NULL DEFAULT 'execute',
      source TEXT NOT NULL DEFAULT 'local_template',
      site_id TEXT,
      model_id TEXT,
      estimated_nano_cny INTEGER,
      settled_nano_cny INTEGER,
      status TEXT NOT NULL DEFAULT 'generated',
      created_at TEXT NOT NULL,
      applied_at TEXT,
      undone_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_enhancements_conv_created ON prompt_enhancements(conversation_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS routing_attempts (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      step_id TEXT,
      enhancement_id TEXT,
      purpose TEXT NOT NULL,
      attempt_no INTEGER NOT NULL DEFAULT 1,
      site_id TEXT,
      group_id TEXT,
      model_id TEXT NOT NULL,
      group_multiplier REAL,
      estimated_input_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_nano_cny INTEGER,
      reserved_nano_cny INTEGER,
      settled_nano_cny INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      pricing_snapshot_json TEXT,
      status TEXT NOT NULL DEFAULT 'planned',
      fallback_reason TEXT,
      error_code TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_routing_attempts_run ON routing_attempts(run_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_routing_attempts_enh ON routing_attempts(enhancement_id);
    CREATE INDEX IF NOT EXISTS idx_routing_attempts_purpose ON routing_attempts(purpose, started_at DESC);

    CREATE TABLE IF NOT EXISTS run_events (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
      sequence_no INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE(run_id, sequence_no)
    );
    CREATE INDEX IF NOT EXISTS idx_run_events_run_seq ON run_events(run_id, sequence_no);

    -- ===== Patter 3.0 (v3) 增量表 =====
    CREATE TABLE IF NOT EXISTS relay_subscriptions (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      plan_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      quota_usd REAL,
      remaining_usd REAL,
      expires_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_relay_subs_site ON relay_subscriptions(site_id);

    CREATE TABLE IF NOT EXISTS skill_sources (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      branch TEXT NOT NULL DEFAULT 'main',
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'development',
      source_kind TEXT NOT NULL DEFAULT 'multi_skill_repo',
      official INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      last_commit_sha TEXT,
      etag TEXT,
      skill_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE(owner, repo)
    );

    CREATE TABLE IF NOT EXISTS skill_catalog (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      branch TEXT NOT NULL,
      commit_sha TEXT,
      skill_path TEXT NOT NULL,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'development',
      tags_json TEXT NOT NULL DEFAULT '[]',
      raw_url TEXT NOT NULL,
      repo_url TEXT NOT NULL,
      stars INTEGER,
      official INTEGER NOT NULL DEFAULT 0,
      has_scripts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_skill_catalog_source ON skill_catalog(source_id);
    CREATE INDEX IF NOT EXISTS idx_skill_catalog_cat ON skill_catalog(category);

    CREATE TABLE IF NOT EXISTS skill_installations (
      skill_id TEXT PRIMARY KEY,
      catalog_id TEXT,
      source_id TEXT NOT NULL,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      commit_sha TEXT,
      local_path TEXT NOT NULL,
      digest TEXT NOT NULL,
      installed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS remote_connectors (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      display_name TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      protocol TEXT NOT NULL DEFAULT 'openai',
      secret_enc TEXT,
      notes TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- ===== Patter 3.5 (v4) 项目级记忆库与多模态附件表 =====
    CREATE TABLE IF NOT EXISTS project_memories (
      id TEXT PRIMARY KEY,
      project_key TEXT NOT NULL DEFAULT 'global',
      title TEXT NOT NULL,
      content_enc TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 50,
      source_message_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_project_memories_key_enabled
      ON project_memories(project_key, enabled, priority DESC, updated_at DESC);

    CREATE TABLE IF NOT EXISTS message_attachments (
      id TEXT PRIMARY KEY,
      conversation_id TEXT,
      message_id TEXT,
      kind TEXT NOT NULL DEFAULT 'image',
      mime_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      storage_rel_path TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      text_excerpt TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_msg_attachments_msg ON message_attachments(message_id);
    CREATE INDEX IF NOT EXISTS idx_msg_attachments_conv ON message_attachments(conversation_id);

    -- ===== Patter 5.0 (v5) 灵境中枢表：任务看板、额度池策略、外部智能体配置、多账号池 =====
    CREATE TABLE IF NOT EXISTS board_tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      priority INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      workspace_path TEXT,
      expert_id TEXT NOT NULL DEFAULT 'builtin.general',
      route_offer_id TEXT,
      external_agent_id TEXT,
      model_id TEXT,
      site_name TEXT,
      reasoning_effort TEXT NOT NULL DEFAULT 'high',
      context_budget_k INTEGER NOT NULL DEFAULT 128,
      conversation_id TEXT,
      latest_run_id TEXT,
      settled_cny REAL NOT NULL DEFAULT 0,
      artifact_count INTEGER NOT NULL DEFAULT 0,
      cost_limit_cny REAL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_board_tasks_status_order ON board_tasks(status, sort_order ASC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_board_tasks_run ON board_tasks(latest_run_id);

    CREATE TABLE IF NOT EXISTS quota_pool_settings (
      id TEXT PRIMARY KEY,
      auto_key_failover INTEGER NOT NULL DEFAULT 1,
      auto_relay_failover INTEGER NOT NULL DEFAULT 1,
      strategy TEXT NOT NULL DEFAULT 'balanced',
      max_attempts INTEGER NOT NULL DEFAULT 3,
      cooldown_seconds INTEGER NOT NULL DEFAULT 90,
      max_price_increase_percent INTEGER NOT NULL DEFAULT 25,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS external_agent_configs (
      agent_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      custom_path TEXT,
      detected_path TEXT,
      detected_version TEXT,
      gateway_connected INTEGER NOT NULL DEFAULT 0,
      last_detected_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS account_profiles (
      id TEXT PRIMARY KEY,
      owner_kind TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL,
      auth_kind TEXT NOT NULL DEFAULT 'api-key',
      secret_enc TEXT,
      key_tail TEXT,
      priority INTEGER NOT NULL DEFAULT 10,
      enabled INTEGER NOT NULL DEFAULT 1,
      health_state TEXT NOT NULL DEFAULT 'ready',
      cooldown_until TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_account_profiles_owner ON account_profiles(owner_kind, owner_id, priority ASC);
  `);
	safeAlter(db, `ALTER TABLE conversations ADD COLUMN expert_id TEXT NOT NULL DEFAULT 'builtin.general';`);
	safeAlter(db, `ALTER TABLE conversations ADD COLUMN route_offer_id TEXT;`);
	safeAlter(db, `ALTER TABLE conversations ADD COLUMN permission_mode_v3 TEXT NOT NULL DEFAULT 'ask';`);
	safeAlter(db, `ALTER TABLE conversations ADD COLUMN reasoning_effort TEXT NOT NULL DEFAULT 'high';`);
	safeAlter(db, `ALTER TABLE conversations ADD COLUMN context_budget_k INTEGER NOT NULL DEFAULT 128;`);
	safeAlter(db, `ALTER TABLE messages ADD COLUMN attachments_json TEXT;`);
	safeAlter(db, `ALTER TABLE messages ADD COLUMN expert_id TEXT;`);
	safeAlter(db, `ALTER TABLE messages ADD COLUMN variant_of_message_id TEXT;`);
	safeAlter(db, `ALTER TABLE messages ADD COLUMN variant_kind TEXT;`);
	db.prepare(`INSERT INTO settings (key, value) VALUES ('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(5));
	return {
		previousVersion,
		currentVersion: 5,
		backupPath,
		migrated: previousVersion < 5
	};
}
module.exports = { SEED_TIME, DEFAULT_SITES, DEFAULT_PURCHASE_LOTS, DEFAULT_GROUPS, DEFAULT_OFFICIAL_PRICES, DEFAULT_ROLES, DEFAULT_TEAMS, getStoredSchemaVersion, hasExistingUserData, safeAlter, runPatter2Migrations };
