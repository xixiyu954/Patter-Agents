// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/relay/routeOfferService.ts
const { computeSiteUnitPrice } = require("../../../shared/pricingMath.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/relay/routeOfferService.ts
function inferOfferVendor(raw) {
	const lower = raw.toLowerCase();
	if (lower.includes("gpt") || lower.includes("openai") || lower.includes("o1") || lower.includes("o3") || lower.includes("codex")) return "openai";
	if (lower.includes("claude") || lower.includes("anthropic")) return "anthropic";
	if (lower.includes("gemini") || lower.includes("google")) return "google";
	if (lower.includes("deepseek")) return "deepseek";
	if (lower.includes("grok")) return "grok";
	if (lower.includes("kimi") || lower.includes("qwen") || lower.includes("glm") || lower.includes("minimax") || lower.includes("doubao")) return "domestic";
	return "other";
}
function inferCapabilities(modelId) {
	const lower = modelId.toLowerCase();
	const caps = [
		"chat",
		"tools",
		"structured"
	];
	if (lower.includes("astra") || lower.includes("claude") || lower.includes("gemini") || lower.includes("gpt-5") || lower.includes("gpt-6") || lower.includes("o3") || lower.includes("r1") || lower.includes("pro")) caps.push("reasoning");
	if (lower.includes("gpt-5") || lower.includes("gpt-6") || lower.includes("claude") || lower.includes("gemini") || lower.includes("kimi")) caps.push("vision");
	return caps;
}
var RouteOfferService = class {
	db;
	constructor(db) {
		this.db = db;
	}
	/**
	* 汇总所有可用的中转站订阅/分组模型与本机外部智能体（Antigravity / Codex），
	* 生成与 WorkBuddy 选型浮层一致的一体化 RouteOffer 列表。
	* 严禁二次乘倍率或猜测未知价格。
	*/
	listOffers(query) {
		const sites = this.db.listSites();
		const lots = this.db.listPurchaseLots();
		const groups = this.db.listGroups();
		const officialPrices = this.db.listOfficialPrices();
		const apiKeys = this.db.listApiKeys().filter((k) => k.enabled);
		const subscriptions = this.db.v3.listSubscriptions();
		const officialMap = new Map(officialPrices.map((p) => [p.model.toLowerCase(), p]));
		const siteMap = new Map(sites.map((s) => [s.id, s]));
		const unitMap = new Map(sites.map((s) => [s.id, computeSiteUnitPrice(s, lots)]));
		const keysBySite = /* @__PURE__ */ new Map();
		for (const k of apiKeys) {
			if (!keysBySite.has(k.siteId)) keysBySite.set(k.siteId, []);
			keysBySite.get(k.siteId).push(k);
		}
		// 6.1.2 offers 契约对齐：站点级 hasApiKey 与渲染层 offer.keyId 同口径。
		// 分组绑定密钥优先 → 无分组密钥（同站通用）→ 同站任意启用密钥。
		const pickSiteKeyId = (siteId, groupId) => {
			const siteKeys = keysBySite.get(siteId) ?? [];
			const picked = siteKeys.find((k) => groupId && k.groupId === groupId)
				|| siteKeys.find((k) => !k.groupId)
				|| siteKeys[0];
			return picked ? picked.id : null;
		};
		const activeSubBySite = /* @__PURE__ */ new Map();
		for (const sub of subscriptions) if (sub.status === "active" && !activeSubBySite.has(sub.siteId)) activeSubBySite.set(sub.siteId, sub);
		const offers = [];
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		for (const grp of groups) {
			if (grp.billingMode === "per_image") continue;
			const site = siteMap.get(grp.siteId);
			if (!site || !site.baseUrl) continue;
			const unit = unitMap.get(site.id);
			const siteUnitCny = unit && unit.unitPriceCnyPerUsd > 0 ? unit.unitPriceCnyPerUsd : null;
			const hasApiKey = (keysBySite.get(site.id) ?? []).length > 0;
			const activeSub = activeSubBySite.get(site.id) ?? null;
			const nightWindow = site.discountWindows.find((w) => w.factor > 0 && w.factor < 1) ?? null;
			const models = grp.models.length > 0 ? grp.models : ["gpt-6.3-astra"];
			for (const modelId of models) {
				const official = officialMap.get(modelId.toLowerCase()) ?? null;
				const effectiveCnyPerOfficialUsd = siteUnitCny !== null ? Number((siteUnitCny * grp.multiplier).toFixed(4)) : null;
				const inputCnyPerMillion = official && effectiveCnyPerOfficialUsd !== null ? Number((official.inputUsdPer1M * effectiveCnyPerOfficialUsd).toFixed(3)) : null;
				const outputCnyPerMillion = official && effectiveCnyPerOfficialUsd !== null ? Number((official.outputUsdPer1M * effectiveCnyPerOfficialUsd).toFixed(3)) : null;
				const badges = [];
				if (activeSub) badges.push({
					label: "订阅优先",
					tone: "success"
				});
				if (nightWindow) {
					const zhe = Number((nightWindow.factor * 10).toFixed(1));
					badges.push({
						label: `夜间 ${zhe} 折`,
						tone: "success"
					});
				}
				for (const tag of grp.qualityTags) if (tag === "不降智" || tag === "0注入" || tag === "官Key") badges.push({
					label: tag,
					tone: "accent"
				});
				else if (tag === "福利") badges.push({
					label: "福利低倍",
					tone: "success"
				});
				const offerId = `offer:${site.id}:${grp.id}:${modelId}`;
				offers.push({
					id: offerId,
					providerId: site.id,
					siteId: site.id,
					siteName: site.name,
					groupId: grp.id,
					groupName: grp.groupName,
					subscriptionId: activeSub?.id ?? null,
					subscriptionLabel: activeSub?.planName ?? null,
					modelId,
					displayName: modelId,
					vendor: inferOfferVendor(modelId || grp.vendor),
					workerKind: "api",
					hasApiKey,
					keyId: pickSiteKeyId(site.id, grp.id),
					callable: hasApiKey,
					multiplier: grp.multiplier,
					hasLoginSession: site.hasLoginSession,
					capabilities: inferCapabilities(modelId),
					pricing: {
						billing: activeSub ? "subscription" : "metered",
						multiplier: grp.multiplier,
						siteUnitPriceCnyPerUsd: siteUnitCny,
						effectiveCnyPerOfficialUsd,
						inputCnyPerMillion,
						outputCnyPerMillion,
						nightDiscountFactor: nightWindow?.factor ?? null,
						source: official ? "official" : "adapter",
						updatedAt: grp.updatedAt || nowIso
					},
					badges: badges.slice(0, 3),
					available: hasApiKey,
					unavailableReason: hasApiKey ? void 0 : "需先在「中转站与比价」添加 API Key"
				});
			}
		}
		offers.push({
			id: "offer:local:antigravity:auto",
			providerId: "local-antigravity",
			siteId: null,
			siteName: "本机反重力（Antigravity）",
			groupId: null,
			groupName: "本机 CLI 通道",
			subscriptionId: null,
			subscriptionLabel: "本机已安装",
			modelId: "antigravity-auto",
			displayName: "Antigravity · 本机代理",
			vendor: "local",
			workerKind: "antigravity",
			hasApiKey: true,
			keyId: null,
			callable: true,
			multiplier: 0,
			hasLoginSession: true,
			capabilities: [
				"chat",
				"tools",
				"reasoning",
				"vision"
			],
			pricing: {
				billing: "local",
				multiplier: 0,
				siteUnitPriceCnyPerUsd: 0,
				effectiveCnyPerOfficialUsd: 0,
				inputCnyPerMillion: 0,
				outputCnyPerMillion: 0,
				nightDiscountFactor: null,
				source: "manual",
				updatedAt: nowIso
			},
			badges: [{
				label: "本机零耗",
				tone: "success"
			}, {
				label: "免 Key 直连",
				tone: "accent"
			}],
			available: true,
			pinned: true
		});
		offers.sort((a, b) => {
			if (a.available !== b.available) return a.available ? -1 : 1;
			const aSub = a.pricing.billing === "subscription" ? 1 : 0;
			const bSub = b.pricing.billing === "subscription" ? 1 : 0;
			if (aSub !== bSub) return bSub - aSub;
			const aPrice = a.pricing.effectiveCnyPerOfficialUsd ?? 999;
			const bPrice = b.pricing.effectiveCnyPerOfficialUsd ?? 999;
			if (aPrice !== bPrice) return aPrice - bPrice;
			return (a.pricing.multiplier ?? 99) - (b.pricing.multiplier ?? 99);
		});
		if (!query?.trim()) return offers;
		const q = query.trim().toLowerCase();
		return offers.filter((o) => o.displayName.toLowerCase().includes(q) || o.modelId.toLowerCase().includes(q) || o.siteName.toLowerCase().includes(q) || o.groupName.toLowerCase().includes(q) || o.badges.some((b) => b.label.toLowerCase().includes(q)));
	}
	// #region p621-list-offers-for-model
	listOffersForModel(normalizedModelId) {
		const norm = (v) => String(v || "").trim().toLowerCase().split("/").pop();
		const target = norm(normalizedModelId);
		if (!target) return [];
		return this.listOffers().filter((o) => norm(o.modelId) === target);
	}
	// #endregion p621-list-offers-for-model
	getOfferById(offerId) {
		if (!offerId) return null;
		return this.listOffers().find((o) => o.id === offerId) ?? null;
	}
};
module.exports = { inferOfferVendor, inferCapabilities, RouteOfferService };
