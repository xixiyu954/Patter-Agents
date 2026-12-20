// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/shared/modelCapabilities.ts
// src/shared/modelCapabilities.ts
var REASONING_EFFORT_META = [
	{
		id: "off",
		label: "关闭思考",
		shortLabel: "关闭",
		desc: "直接输出答案，最低延迟与成本，适合简单问答与改写",
		outputTokenHint: 1e3,
		anthropicBudgetTokens: 0
	},
	{
		id: "low",
		label: "轻量思考",
		shortLabel: "轻量",
		desc: "快速短链推理，适合日常代码补全与摘要",
		outputTokenHint: 1600,
		anthropicBudgetTokens: 1024
	},
	{
		id: "medium",
		label: "均衡思考",
		shortLabel: "均衡",
		desc: "质量与速度兼顾的默认工作档位",
		outputTokenHint: 2800,
		anthropicBudgetTokens: 4096
	},
	{
		id: "high",
		label: "深入思考",
		shortLabel: "深入",
		desc: "适合复杂架构设计、长文剖析与多文件排障",
		outputTokenHint: 5200,
		anthropicBudgetTokens: 8192
	},
	{
		id: "xhigh",
		label: "极深推理",
		shortLabel: "极深",
		desc: "最高深度多步推演，适合疑难攻关与旗舰方案设计",
		outputTokenHint: 9e3,
		anthropicBudgetTokens: 16384
	}
];
/**
* 依据模型 ID 与通道协议推断真实能力档案（思考深度支持集 + 原生上下文上限）。
* 不支持的档位会在 UI 明确置灰并解释原因，绝不在后台静默忽略。
*/
function resolveModelCapabilityProfile(modelId, workerKind = "api") {
	const raw = (modelId || "").trim();
	const lower = raw.toLowerCase();
	if (workerKind === "antigravity") return {
		modelId: raw || "antigravity-auto",
		protocol: "external-agent",
		nativeContextTokens: 1e6,
		nativeMaxOutputTokens: 32768,
		supportedEfforts: [
			"low",
			"medium",
			"high",
			"xhigh"
		],
		defaultEffort: "high",
		supportedContextBudgets: [
			32,
			128,
			200,
			1e3
		],
		defaultContextBudgetK: 200,
		supportsVision: true,
		supportsTools: true,
		notes: "本机 Antigravity CLI 通道，零中转站额度消耗"
	};
	if (/(gpt-6|gpt-5|astra|sol|\bo3\b|\bo4\b|codex)/i.test(lower)) {
		const isTopReasoning = /(astra|6\.3|6\.2|o3|o4|codex|pro)/i.test(lower);
		const isAstraFlagship = /(6\.3|astra)/i.test(lower);
		const supports1M = /(gpt-6|astra|4\.1)/i.test(lower);
		return {
			modelId: raw,
			protocol: isTopReasoning ? "openai-responses" : "openai-chat",
			nativeContextTokens: supports1M ? 1e6 : 2e5,
			nativeMaxOutputTokens: isAstraFlagship ? 128e3 : isTopReasoning ? 64e3 : 32768,
			supportedEfforts: isTopReasoning ? [
				"low",
				"medium",
				"high",
				"xhigh"
			] : [
				"off",
				"low",
				"medium",
				"high"
			],
			defaultEffort: isAstraFlagship ? "xhigh" : isTopReasoning ? "high" : "medium",
			supportedContextBudgets: supports1M ? [
				32,
				128,
				200,
				256,
				1e3
			] : [
				32,
				128,
				200
			],
			defaultContextBudgetK: isAstraFlagship ? 1e3 : 128,
			supportsVision: true,
			supportsTools: true,
			notes: isAstraFlagship
				? "原生 /v1/responses 满血支持 xhigh 极深推理、1M 上下文与 128K 输出上限"
				: isTopReasoning
					? "支持 Responses reasoning.effort（含 xhigh 极深档位）"
					: "支持 OpenAI 推理档位调控"
		};
	}
	if (lower.includes("claude")) {
		const isOpusOrSonnet = /(opus|sonnet)/i.test(lower);
		const supports1M = /(opus-5|sonnet-5|4\.5|4-5|5-5)/i.test(lower);
		return {
			modelId: raw,
			protocol: "anthropic-messages",
			nativeContextTokens: supports1M ? 1e6 : 2e5,
			nativeMaxOutputTokens: 32768,
			supportedEfforts: isOpusOrSonnet ? [
				"off",
				"low",
				"medium",
				"high",
				"xhigh"
			] : [
				"off",
				"low",
				"medium"
			],
			defaultEffort: isOpusOrSonnet ? "high" : "low",
			supportedContextBudgets: supports1M ? [
				32,
				128,
				200,
				1e3
			] : [
				32,
				128,
				200
			],
			defaultContextBudgetK: 200,
			supportsVision: true,
			supportsTools: true,
			notes: "支持 Anthropic extended thinking 预算映射（自动保证 budget_tokens < max_tokens）"
		};
	}
	if (lower.includes("gemini")) {
		const isFlash = lower.includes("flash");
		return {
			modelId: raw,
			protocol: "gemini-native",
			nativeContextTokens: 1e6,
			nativeMaxOutputTokens: 32768,
			supportedEfforts: isFlash ? [
				"off",
				"low",
				"medium",
				"high"
			] : [
				"low",
				"medium",
				"high",
				"xhigh"
			],
			defaultEffort: isFlash ? "medium" : "high",
			supportedContextBudgets: [
				32,
				128,
				200,
				1e3
			],
			defaultContextBudgetK: 200,
			supportsVision: true,
			supportsTools: true,
			notes: "原生支持 1M 超长上下文窗口与多级思考预算"
		};
	}
	if (lower.includes("deepseek")) {
		const isReasoner = /(r1|reasoner|v4-pro|pro)/i.test(lower);
		return {
			modelId: raw,
			protocol: "openai-chat",
			nativeContextTokens: 128e3,
			nativeMaxOutputTokens: 16384,
			supportedEfforts: isReasoner ? [
				"low",
				"medium",
				"high"
			] : [
				"off",
				"low",
				"medium"
			],
			defaultEffort: isReasoner ? "high" : "off",
			supportedContextBudgets: [32, 128],
			defaultContextBudgetK: 128,
			supportsVision: false,
			supportsTools: true,
			notes: isReasoner ? "深度推理模型，适合高性价比逻辑分析" : "超低成本高吞吐通用通道"
		};
	}
	if (/(kimi|glm|qwen|minimax|doubao)/i.test(lower)) {
		const isLong = /(kimi|qwen|glm-5|minimax)/i.test(lower);
		return {
			modelId: raw,
			protocol: "openai-chat",
			nativeContextTokens: isLong ? 2e5 : 128e3,
			nativeMaxOutputTokens: 16384,
			supportedEfforts: /(pro|thinking|k3|5\.3|m3)/i.test(lower) ? [
				"off",
				"low",
				"medium",
				"high"
			] : [
				"off",
				"low",
				"medium"
			],
			defaultEffort: "medium",
			supportedContextBudgets: isLong ? [
				32,
				128,
				200
			] : [32, 128],
			defaultContextBudgetK: 128,
			supportsVision: /(kimi|qwen-vl|glm-4v|glm-5)/i.test(lower),
			supportsTools: true,
			notes: "国产高性价比通道，支持标准思考档位"
		};
	}
	return {
		modelId: raw || "unknown",
		protocol: "openai-chat",
		nativeContextTokens: 128e3,
		nativeMaxOutputTokens: 8192,
		supportedEfforts: [
			"off",
			"low",
			"medium"
		],
		defaultEffort: "medium",
		supportedContextBudgets: [32, 128],
		defaultContextBudgetK: 128,
		supportsVision: false,
		supportsTools: true,
		notes: "标准 OpenAI 兼容通道"
	};
}
/**
* 若当前选中的思考档位或上下文档位不被新模型支持，给出合法的最近邻约束值。
*/
function clampPolicyToProfile(profile, effort, contextBudgetK) {
	const order = [
		"off",
		"low",
		"medium",
		"high",
		"xhigh"
	];
	let nextEffort = effort;
	if (!profile.supportedEfforts.includes(effort)) {
		const targetIdx = order.indexOf(effort);
		let best = profile.defaultEffort;
		let bestDist = 99;
		for (const sup of profile.supportedEfforts) {
			const dist = Math.abs(order.indexOf(sup) - targetIdx);
			if (dist < bestDist) {
				bestDist = dist;
				best = sup;
			}
		}
		nextEffort = best;
	}
	let nextCtx = contextBudgetK;
	if (!profile.supportedContextBudgets.includes(contextBudgetK)) {
		const below = profile.supportedContextBudgets.filter((c) => c <= contextBudgetK);
		nextCtx = below.length > 0 ? below[below.length - 1] : profile.defaultContextBudgetK;
	}
	return {
		reasoningEffort: nextEffort,
		contextBudgetK: nextCtx,
		adjusted: nextEffort !== effort || nextCtx !== contextBudgetK
	};
}
/**
* 构造上游真实推理参数（仅在模型能力确认支持时注入，绝不静默伪造）。
*/
function buildUpstreamReasoningPayload(profile, effort, endpointKind) {
	const clamped = clampPolicyToProfile(profile, effort, profile.defaultContextBudgetK).reasoningEffort;
	const meta = REASONING_EFFORT_META.find((m) => m.id === clamped) ?? REASONING_EFFORT_META[2];
	if (endpointKind === "openai-responses") {
		const out = {};
		if (clamped !== "off") out.reasoning = { effort: clamped };
		if (profile.nativeMaxOutputTokens > 0) out.max_output_tokens = profile.nativeMaxOutputTokens;
		return out;
	}
	if (endpointKind === "openai-chat") {
		if (clamped === "off") return {};
		// Preserve requested effort verbatim (never silently downgrade xhigh -> high).
		return { reasoning_effort: clamped };
	}
	if (clamped === "off" || meta.anthropicBudgetTokens <= 0) return { max_tokens: Math.min(8192, profile.nativeMaxOutputTokens) };
	const budgetTokens = Math.min(meta.anthropicBudgetTokens, Math.max(1024, profile.nativeMaxOutputTokens - 2048));
	return {
		max_tokens: Math.min(profile.nativeMaxOutputTokens, budgetTokens + 4096),
		thinking: {
			type: "enabled",
			budget_tokens: budgetTokens
		}
	};
}
/**
* 中英文混合轻量 Token 估算（纯 JS，零 WASM/C++ 依赖，中文约 1.5 字/token，ASCII 约 3.8 字符/token）。
*/
function estimateTextTokens(text) {
	if (!text) return 0;
	let cjk = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code >= 19968 && code <= 40959) cjk++;
	}
	const ascii = text.length - cjk;
	return Math.max(1, Math.ceil(cjk * .72 + ascii / 3.8));
}
/**
* 按上下文预算规划历史消息裁剪（从最近轮次向早期保留，绝不破坏消息完整性）。
*/
function trimHistoryToContextBudget(params) {
	const windowTokens = Math.min(params.contextBudgetK * 1e3, params.nativeContextTokens);
	const meta = REASONING_EFFORT_META.find((m) => m.id === params.reasoningEffort) ?? REASONING_EFFORT_META[2];
	const targetMaxOutput = typeof params.maxOutputTokens === "number" && params.maxOutputTokens > 0
		? params.maxOutputTokens
		: params.reasoningEffort === "xhigh" && windowTokens >= 5e5
			? 128e3
			: Math.max(2048, meta.outputTokenHint * 2);
	const reservedOutputTokens = Math.min(Math.floor(windowTokens * .3), targetMaxOutput);
	const safetyTokens = Math.max(512, Math.min(8192, Math.ceil(windowTokens * .01)));
	const maxInputTokens = Math.max(2048, windowTokens - reservedOutputTokens - safetyTokens);
	let usedTokens = (params.systemOverheadTokens ?? 900) + params.currentPromptTokens;
	const keptReversed = [];
	let trimmedCount = 0;
	for (let i = params.history.length - 1; i >= 0; i--) {
		const msg = params.history[i];
		const msgTokens = estimateTextTokens(msg.content) + 12;
		if (usedTokens + msgTokens <= maxInputTokens) {
			keptReversed.push(msg);
			usedTokens += msgTokens;
		} else {
			trimmedCount = i + 1;
			break;
		}
	}
	const kept = keptReversed.reverse();
	const remainingInputTokens = Math.max(0, maxInputTokens - usedTokens);
	const pressureRatio = windowTokens > 0 ? (usedTokens + reservedOutputTokens + safetyTokens) / windowTokens : 0;
	return {
		kept,
		trimmedCount,
		meter: {
			windowTokens,
			inputTokens: usedTokens,
			reservedOutputTokens,
			safetyTokens,
			remainingInputTokens,
			pressureRatio,
			trimmedCount,
			accuracy: "estimated"
		}
	};
}
module.exports = { REASONING_EFFORT_META, resolveModelCapabilityProfile, clampPolicyToProfile, buildUpstreamReasoningPayload, estimateTextTokens, trimHistoryToContextBudget };
