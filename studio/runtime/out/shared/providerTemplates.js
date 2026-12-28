// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/providerTemplates.ts
// D:/反重力/antigravity/scratch/patter/src/shared/providerTemplates.ts
/**
* Patter 5.0 主流编程套餐与第三方服务商一键接入模板矩阵（12 款生态全覆盖）
*/
var PROVIDER_TEMPLATE_PRESETS = [
	{
		id: "tpl-auto-code",
		name: "Auto-Code 中转站",
		region: "cn",
		tagline: "高性价比 GPT-6.3 Astra / Claude / 国产模型聚合中转，支持应用内登录同步余额",
		compatibleAgents: [
			"Patter 工作台",
			"Codex",
			"Claude Code",
			"OpenCode"
		],
		panelKind: "sub2api",
		baseUrl: "https://vip.auto-code.net",
		openaiBase: "https://vip.auto-code.net/v1",
		anthropicBase: "https://vip.auto-code.net",
		billingKind: "relay",
		defaultUnitCnyPerUsd: .0667,
		defaultMultiplier: 1,
		defaultModels: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"claude-opus-5-5",
			"deepseek-v4.1-flash"
		],
		vendor: "openai",
		accentColor: "#0B706A",
		badgeGlyph: "AC",
		requiresKey: true,
		docsHint: "在 vip.auto-code.net 后台生成 API 密钥并粘贴，支持按买卡价自动核算实付人民币"
	},
	{
		id: "tpl-digitalcats",
		name: "DigitalCats 电子猫",
		region: "cn",
		tagline: "不降智福利分组 + 深夜折扣中转站，适合大吞吐编码与批量任务",
		compatibleAgents: [
			"Patter 工作台",
			"Codex",
			"Claude Code",
			"OpenCode"
		],
		panelKind: "new-api",
		baseUrl: "https://www.digitalcats.cc",
		openaiBase: "https://www.digitalcats.cc/v1",
		anthropicBase: "https://www.digitalcats.cc",
		billingKind: "relay",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .075,
		defaultModels: [
			"gpt-6.3-astra",
			"gpt-6.2-astra",
			"claude-sonnet-5-5",
			"gemini-4-neon"
		],
		vendor: "openai",
		accentColor: "#2563EB",
		badgeGlyph: "DC",
		requiresKey: true,
		docsHint: "填写 DigitalCats API 令牌即可加入比价与自动故障转移池"
	},
	{
		id: "tpl-volc-coding",
		name: "火山方舟 Coding Plan",
		region: "cn",
		tagline: "字节跳动火山方舟编程订阅套餐，国内直连低延迟，适配主流编码 Agent",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://ark.cn-beijing.volces.com",
		openaiBase: "https://ark.cn-beijing.volces.com/api/coding/v3",
		anthropicBase: "https://ark.cn-beijing.volces.com/api/coding",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .3,
		defaultModels: [
			"doubao-seed-code",
			"deepseek-v3.2",
			"kimi-k2.5"
		],
		vendor: "domestic",
		accentColor: "#1D4ED8",
		badgeGlyph: "火",
		requiresKey: true,
		docsHint: "填入火山方舟 Coding Plan API Key（可在接入弹窗自定义区域端点）"
	},
	{
		id: "tpl-volc-agent",
		name: "火山方舟 Agent Plan",
		region: "cn",
		tagline: "火山方舟多工具长程 Agent 专属订阅计划，独立配额池不与 Coding Plan 冲突",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://ark.cn-beijing.volces.com",
		openaiBase: "https://ark.cn-beijing.volces.com/api/v3",
		anthropicBase: "https://ark.cn-beijing.volces.com/api/v3",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .35,
		defaultModels: ["doubao-1.6-thinking", "deepseek-r1"],
		vendor: "domestic",
		accentColor: "#0284C7",
		badgeGlyph: "方",
		requiresKey: true,
		docsHint: "适用于已开通火山方舟 Agent Plan 的用户，按独立额度池跟踪"
	},
	{
		id: "tpl-glm-coding-cn",
		name: "智谱 GLM Coding Plan",
		region: "cn",
		tagline: "智谱官方编程套餐（国内直连），高并发 GLM 旗舰编码模型包月畅用",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://open.bigmodel.cn",
		openaiBase: "https://open.bigmodel.cn/api/coding/paas/v4",
		anthropicBase: "https://open.bigmodel.cn/api/anthropic",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .25,
		defaultModels: [
			"glm-5.3",
			"glm-5.3-flash",
			"glm-4.7"
		],
		vendor: "domestic",
		accentColor: "#4F46E5",
		badgeGlyph: "智",
		requiresKey: true,
		docsHint: "填入智谱开放平台 Coding Plan Key，自动标注「订阅优先」"
	},
	{
		id: "tpl-zai-glm",
		name: "Z.ai GLM Coding Plan",
		region: "global",
		tagline: "智谱国际站 Z.ai 编程套餐，适合海外代理与跨境编码工作流",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://api.z.ai",
		openaiBase: "https://api.z.ai/api/coding/paas/v4",
		anthropicBase: "https://api.z.ai/api/anthropic",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 7.25,
		defaultMultiplier: .3,
		defaultModels: ["glm-5.3", "glm-4.7"],
		vendor: "domestic",
		accentColor: "#18181B",
		badgeGlyph: "Z",
		requiresKey: true,
		docsHint: "支持通过 Patter 全局代理访问海外端点"
	},
	{
		id: "tpl-kimi-code",
		name: "Kimi Code",
		region: "cn",
		tagline: "月之暗面 Kimi 编程套餐，长上下文源码理解与多文件重构强项",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode",
			"Kimi Code"
		],
		panelKind: "generic-openai",
		baseUrl: "https://api.kimi.com",
		openaiBase: "https://api.kimi.com/coding/v1",
		anthropicBase: "https://api.kimi.com/coding",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .3,
		defaultModels: [
			"kimi-k3.1-pro",
			"kimi-k3",
			"kimi-k2.5"
		],
		vendor: "domestic",
		accentColor: "#0F766E",
		badgeGlyph: "K",
		requiresKey: true,
		docsHint: "支持 Anthropic Messages 与 OpenAI 兼容协议"
	},
	{
		id: "tpl-minimax-cn",
		name: "MiniMax（国内版）",
		region: "cn",
		tagline: "MiniMax M3 系列高速编程套餐，国内极速首字延迟",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://api.minimaxi.com",
		openaiBase: "https://api.minimaxi.com/v1",
		anthropicBase: "https://api.minimaxi.com/anthropic",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .2,
		defaultModels: ["minimax-m3.1-flash", "minimax-m3"],
		vendor: "domestic",
		accentColor: "#E11D48",
		badgeGlyph: "M",
		requiresKey: true,
		docsHint: "国内站与海外站密钥相互独立，按需分别接入"
	},
	{
		id: "tpl-minimax-global",
		name: "MiniMax（海外版）",
		region: "global",
		tagline: "MiniMax International 编程接口，适合海外节点与独立美元额度",
		compatibleAgents: [
			"Claude Code",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://api.minimax.io",
		openaiBase: "https://api.minimax.io/v1",
		anthropicBase: "https://api.minimax.io/anthropic",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 7.25,
		defaultMultiplier: .25,
		defaultModels: ["minimax-m3.1-flash", "minimax-m3"],
		vendor: "domestic",
		accentColor: "#BE123C",
		badgeGlyph: "M+",
		requiresKey: true,
		docsHint: "自动遵循 Patter 全局网络代理配置"
	},
	{
		id: "tpl-bailian",
		name: "阿里云百炼 Token Plan",
		region: "cn",
		tagline: "阿里云百炼 Qwen3-Coder / DeepSeek 组合 Token 套餐，企业级稳定性",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://dashscope.aliyuncs.com",
		openaiBase: "https://dashscope.aliyuncs.com/compatible-mode/v1",
		anthropicBase: "https://dashscope.aliyuncs.com/apps/anthropic",
		billingKind: "subscription",
		defaultUnitCnyPerUsd: 1,
		defaultMultiplier: .25,
		defaultModels: [
			"qwen3-coder-plus",
			"qwen3-max",
			"deepseek-v3.2"
		],
		vendor: "domestic",
		accentColor: "#6D28D9",
		badgeGlyph: "百",
		requiresKey: true,
		docsHint: "兼容百炼 DashScope 通用端点与 Coding 专属端点"
	},
	{
		id: "tpl-deepseek",
		name: "DeepSeek 官方（按量计费）",
		region: "cn",
		tagline: "DeepSeek 官方直连 API，极低单价与自动前缀缓存折扣",
		compatibleAgents: [
			"Claude Code",
			"Codex",
			"OpenCode",
			"Pi",
			"ZCode"
		],
		panelKind: "generic-openai",
		baseUrl: "https://api.deepseek.com",
		openaiBase: "https://api.deepseek.com/v1",
		anthropicBase: "https://api.deepseek.com/anthropic",
		billingKind: "payg",
		defaultUnitCnyPerUsd: 7.25,
		defaultMultiplier: 1,
		defaultModels: ["deepseek-chat", "deepseek-reasoner"],
		vendor: "deepseek",
		accentColor: "#1D4ED8",
		badgeGlyph: "DS",
		requiresKey: true,
		docsHint: "官方按量计费，透明核算实付单价"
	},
	{
		id: "tpl-openrouter",
		name: "OpenRouter 全球聚合",
		region: "global",
		tagline: "一站式访问全球 300+ 模型（OpenAI / Claude / Gemini / Llama），自动走全局代理",
		compatibleAgents: [
			"Patter 工作台",
			"OpenCode",
			"Aider",
			"Codex"
		],
		panelKind: "generic-openai",
		baseUrl: "https://openrouter.ai",
		openaiBase: "https://openrouter.ai/api/v1",
		anthropicBase: "https://openrouter.ai/api",
		billingKind: "payg",
		defaultUnitCnyPerUsd: 7.25,
		defaultMultiplier: 1,
		defaultModels: [
			"openai/gpt-5",
			"anthropic/claude-sonnet-4.5",
			"google/gemini-2.5-pro"
		],
		vendor: "other",
		accentColor: "#0F172A",
		badgeGlyph: "OR",
		requiresKey: true,
		docsHint: "支持实时读取模型目录与余额，建议在网络中心开启系统代理"
	},
	{
		id: "tpl-cliproxy",
		name: "CLIProxyAPI 本地代理",
		region: "local",
		tagline: "接入本机运行的 CLIProxyAPI（默认端口 :8317），零额外中转费",
		compatibleAgents: [
			"Patter 工作台",
			"Claude Code",
			"Codex",
			"OpenCode"
		],
		panelKind: "generic-openai",
		baseUrl: "http://127.0.0.1:8317",
		openaiBase: "http://127.0.0.1:8317/v1",
		anthropicBase: "http://127.0.0.1:8317",
		billingKind: "local",
		defaultUnitCnyPerUsd: 0,
		defaultMultiplier: 0,
		defaultModels: [
			"gpt-6.3-astra",
			"claude-opus-5-5",
			"gemini-4-neon"
		],
		vendor: "other",
		accentColor: "#059669",
		badgeGlyph: "C",
		requiresKey: false,
		docsHint: "本地回环直连绕过全局代理，可按实际端口修改地址"
	}
];
function getProviderTemplate(id) {
	return PROVIDER_TEMPLATE_PRESETS.find((t) => t.id === id);
}
module.exports = { PROVIDER_TEMPLATE_PRESETS, getProviderTemplate };
