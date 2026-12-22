// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/costPolicyRouter.ts
const { computeTokenCostNanoCny, parseNanoCny } = require("../../shared/money.js");
const { computeSiteUnitPrice } = require("../../shared/pricingMath.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/costPolicyRouter.ts
var TOOL_CAPABLE_PREFIXES = [
	"gpt-",
	"claude-",
	"gemini-",
	"deepseek-",
	"glm-",
	"kimi-",
	"qwen"
];
function inferSupportsTools(modelId) {
	const lower = modelId.toLowerCase();
	if (lower.includes("image") || lower.includes("embedding") || lower.includes("tts") || lower.includes("whisper")) return false;
	return TOOL_CAPABLE_PREFIXES.some((p) => lower.startsWith(p));
}
function qualityScore(tags, modelId) {
	let score = 0;
	for (const tag of tags) {
		if (tag.includes("不降智")) score += 40;
		if (tag.includes("官Key") || tag.includes("官")) score += 30;
		if (tag.includes("满血")) score += 20;
		if (tag.includes("0注入")) score += 15;
		if (tag.includes("逆向")) score -= 25;
	}
	const lower = modelId.toLowerCase();
	if (lower.includes("opus") || lower.includes("6.3") || lower.includes("pro")) score += 25;
	else if (lower.includes("sonnet") || lower.includes("6.2")) score += 15;
	return score;
}
var PatterCostPolicyRouter = class {
	db;
	constructor(db) {
		this.db = db;
	}
	listCandidates(params) {
		const sites = this.db.listSites();
		const lots = this.db.listPurchaseLots();
		const groups = this.db.listGroups();
		const officialPrices = this.db.listOfficialPrices();
		const enabledKeys = this.db.listApiKeys().filter((k) => k.enabled);
		const routingKeys = [...enabledKeys];
		const seenKeyTails = new Set(enabledKeys.map((k) => `${k.siteId}:${k.keyTail.slice(-4)}`));
		const enabledAccounts = this.db.v5.listAccounts({ ownerKind: "relay" }).filter((a) => a.enabled && a.authKind === "api-key" && (a.healthState === "ready" || a.healthState === "unknown") && Boolean(this.db.v5.getAccountSecretPlain(a.id)));
		for (const account of enabledAccounts) {
			const tailFingerprint = `${account.ownerId}:${account.keyTail?.slice(-4) ?? ""}`;
			if (account.keyTail && seenKeyTails.has(tailFingerprint)) continue;
			routingKeys.push({
				id: account.id,
				accountId: account.id,
				siteId: account.ownerId,
				groupId: null,
				label: account.label,
				keyTail: account.keyTail ?? "****",
				enabled: true,
				lastTestedAt: null,
				lastTestOk: null,
				createdAt: account.createdAt
			});
			if (account.keyTail) seenKeyTails.add(tailFingerprint);
		}
		const siteMap = new Map(sites.map((s) => [s.id, s]));
		const unitMap = new Map(sites.map((s) => [s.id, computeSiteUnitPrice(s, lots)]));
		const officialMap = new Map(officialPrices.map((p) => [p.model.toLowerCase(), p]));
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		const candidates = [];
		for (const key of routingKeys) {
			const site = siteMap.get(key.siteId);
			if (!site || !site.baseUrl || !site.openaiBase) continue;
			if (params.manualSiteId && site.id !== params.manualSiteId) continue;
			const unit = unitMap.get(site.id);
			if (!unit) continue;
			const siteGroups = key.groupId ? groups.filter((g) => g.id === key.groupId && g.billingMode === "token") : groups.filter((g) => g.siteId === site.id && g.billingMode === "token");
			if (siteGroups.length === 0 && params.manualModelId) {
				const modelId = params.manualModelId;
				const supportsTools = inferSupportsTools(modelId);
				if (params.requireTools && !supportsTools) continue;
				if (params.maxGroupMultiplier !== void 0 && 1 > params.maxGroupMultiplier + 1e-9) continue;
				const official = officialMap.get(modelId.toLowerCase());
				const computed = official ? computeTokenCostNanoCny({
					inputTokens: params.estimatedInputTokens,
					outputTokens: params.estimatedOutputTokens,
					inputUsdPer1M: official.inputUsdPer1M,
					outputUsdPer1M: official.outputUsdPer1M,
					groupMultiplier: 1,
					siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd
				}) : null;
				const pricingSnapshot = {
					siteId: site.id,
					siteName: site.name,
					groupId: null,
					groupName: "默认分组 (未配置倍率)",
					modelId,
					groupMultiplier: 1,
					siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd,
					officialInputUsdPer1M: official?.inputUsdPer1M ?? null,
					officialOutputUsdPer1M: official?.outputUsdPer1M ?? null,
					discountFactor: 1,
					capturedAt: nowIso,
					pricingKnown: computed !== null,
					note: computed === null ? "缺少官方单价，费用待确认" : void 0
				};
				candidates.push({
					siteId: site.id,
					siteName: site.name,
					baseUrl: site.baseUrl,
					openaiBase: site.openaiBase,
					keyId: key.id,
					accountId: key.accountId ?? null,
					groupId: null,
					groupName: "默认分组",
					modelId,
					protocol: "openai-chat",
					groupMultiplier: 1,
					siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd,
					effectiveCnyPerOfficialUsd: unit.unitPriceCnyPerUsd,
					estimatedNanoCny: computed ? computed.costNanoCny.toString() : null,
					pricingKnown: computed !== null,
					supportsTools,
					supportsStreaming: true,
					hasInputAudit: site.hasInputAudit,
					qualityTags: [],
					pricingSnapshot
				});
				continue;
			}
			for (const group of siteGroups) {
				if (params.maxGroupMultiplier !== void 0 && group.multiplier > params.maxGroupMultiplier + 1e-9) continue;
				const effectiveCnyPerOfficialUsd = group.multiplier * unit.unitPriceCnyPerUsd;
				for (const modelId of group.models) {
					if (params.manualModelId && modelId.toLowerCase() !== params.manualModelId.toLowerCase()) continue;
					const supportsTools = inferSupportsTools(modelId);
					if (params.requireTools && !supportsTools) continue;
					const official = officialMap.get(modelId.toLowerCase());
					const computed = official ? computeTokenCostNanoCny({
						inputTokens: params.estimatedInputTokens,
						outputTokens: params.estimatedOutputTokens,
						inputUsdPer1M: official.inputUsdPer1M,
						outputUsdPer1M: official.outputUsdPer1M,
						groupMultiplier: group.multiplier,
						siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd
					}) : null;
					const pricingSnapshot = {
						siteId: site.id,
						siteName: site.name,
						groupId: group.id,
						groupName: group.groupName,
						modelId,
						groupMultiplier: group.multiplier,
						siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd,
						officialInputUsdPer1M: official?.inputUsdPer1M ?? null,
						officialOutputUsdPer1M: official?.outputUsdPer1M ?? null,
						discountFactor: 1,
						capturedAt: nowIso,
						pricingKnown: computed !== null,
						note: computed === null ? "缺少该模型官方价格，费用待确认" : void 0
					};
					candidates.push({
						siteId: site.id,
						siteName: site.name,
						baseUrl: site.baseUrl,
						openaiBase: site.openaiBase,
						keyId: key.id,
						accountId: key.accountId ?? null,
						groupId: group.id,
						groupName: group.groupName,
						modelId,
						protocol: "openai-chat",
						groupMultiplier: group.multiplier,
						siteUnitPriceCnyPerUsd: unit.unitPriceCnyPerUsd,
						effectiveCnyPerOfficialUsd,
						estimatedNanoCny: computed ? computed.costNanoCny.toString() : null,
						pricingKnown: computed !== null,
						supportsTools,
						supportsStreaming: true,
						hasInputAudit: site.hasInputAudit,
						qualityTags: group.qualityTags,
						pricingSnapshot
					});
				}
			}
		}
		return candidates;
	}
	selectRoute(params) {
		const effectiveMaxMult = params.maxGroupMultiplier !== void 0 ? params.maxGroupMultiplier : params.purpose === "enhance" && params.strategy !== "manual" ? .2 : void 0;
		const candidates = this.listCandidates({
			purpose: params.purpose,
			estimatedInputTokens: params.estimatedInputTokens,
			estimatedOutputTokens: params.estimatedOutputTokens,
			requireTools: params.requireTools,
			maxGroupMultiplier: effectiveMaxMult,
			manualSiteId: params.manualSiteId,
			manualModelId: params.manualModelId
		});
		if (candidates.length === 0) {
			const reason = params.purpose === "enhance" && effectiveMaxMult !== void 0 ? `当前已授权密钥中未发现真实倍率 <= ${effectiveMaxMult}x 的可用低成本模型通道，已安全降级为本地模板模式` : "当前没有已启用且满足条件的中转站 API 密钥通道";
			// #region p621-route
			let p621Error = null;
			if (params.manualModelId) {
				try {
					const { getAutoAssemblyService } = require("./relay/autoAssemblyService.js");
					const diagErr = getAutoAssemblyService(this.db).noMatchError({ projectId: params.projectId || "default", modelId: params.manualModelId, channelPref: params.manualSiteId || "auto" }); if (diagErr) throw diagErr;
				} catch (err) {
					if (err && err.code === "NO_MATCHING_MODEL") p621Error = { code: err.code, modelId: err.modelId, projectId: err.projectId, reasons: err.reasons || [], suggestions: err.suggestions || [] };
				}
			}
			// #endregion p621-route
			return {
				purpose: params.purpose,
				strategy: params.strategy,
				selected: null,
				error: p621Error,
				fallbackToLocal: true,
				reason,
				estimatedNanoCny: null,
				pricingKnown: false,
				requiresBudgetConfirmation: false,
				candidatesConsidered: 0
			};
		}
		const selected = [...candidates].sort((a, b) => {
			if (params.strategy === "economy" || params.purpose === "enhance") {
				const aCost = parseNanoCny(a.estimatedNanoCny);
				const bCost = parseNanoCny(b.estimatedNanoCny);
				if (aCost !== null && bCost !== null && aCost !== bCost) return aCost < bCost ? -1 : 1;
				if (aCost !== null && bCost === null) return -1;
				if (aCost === null && bCost !== null) return 1;
				if (a.effectiveCnyPerOfficialUsd !== b.effectiveCnyPerOfficialUsd) return a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd;
				return a.groupMultiplier - b.groupMultiplier;
			}
			if (params.strategy === "quality") {
				const qa = qualityScore(a.qualityTags, a.modelId);
				const qb = qualityScore(b.qualityTags, b.modelId);
				if (qa !== qb) return qb - qa;
				return a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd;
			}
			const qa = qualityScore(a.qualityTags, a.modelId);
			const qb = qualityScore(b.qualityTags, b.modelId);
			const scoreA = qa - a.effectiveCnyPerOfficialUsd * 18;
			return qb - b.effectiveCnyPerOfficialUsd * 18 - scoreA;
		})[0];
		const estNano = parseNanoCny(selected.estimatedNanoCny);
		const strictBudget = params.remainingBudgetNanoCny !== void 0 && params.remainingBudgetNanoCny !== null;
		let requiresBudgetConfirmation = false;
		let reason = `已按「${params.strategy}」策略选择 ${selected.siteName} · ${selected.groupName} (${selected.groupMultiplier}x) · ${selected.modelId}`;
		if (strictBudget) {
			if (!selected.pricingKnown || estNano === null) {
				if (!params.allowUnknownCostUnderStrictBudget) {
					requiresBudgetConfirmation = true;
					reason += "；但该通道缺少官方价格，严格预算模式下需暂停确认";
				}
			} else if (estNano > params.remainingBudgetNanoCny) {
				requiresBudgetConfirmation = true;
				reason += "；但预估费用超出剩余任务预算，需追加预算或切低成本通道";
			}
		}
		if (params.purpose === "enhance" && effectiveMaxMult !== void 0) reason = `满足 <= ${effectiveMaxMult}x 低成本约束且实付人民币最低：${selected.siteName} · ${selected.groupName} (${selected.groupMultiplier}x) · ${selected.modelId}`;
		return {
			purpose: params.purpose,
			strategy: params.strategy,
			selected,
			fallbackToLocal: false,
			reason,
			estimatedNanoCny: selected.estimatedNanoCny,
			pricingKnown: selected.pricingKnown,
			requiresBudgetConfirmation,
			candidatesConsidered: candidates.length
		};
	}
};
module.exports = { TOOL_CAPABLE_PREFIXES, inferSupportsTools, qualityScore, PatterCostPolicyRouter };
