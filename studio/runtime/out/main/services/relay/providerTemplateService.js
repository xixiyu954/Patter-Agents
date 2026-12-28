// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/relay/providerTemplateService.ts
const { getProviderTemplate } = require("../../../shared/providerTemplates.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/relay/providerTemplateService.ts
function normalizeEndpoint(raw) {
	return raw.trim().replace(/\/+$/, "");
}
var ProviderTemplateService = class {
	db;
	network;
	constructor(db, network) {
		this.db = db;
		this.network = network;
	}
	async applyTemplate(input) {
		const tpl = getProviderTemplate(input.templateId);
		if (!tpl) return {
			ok: false,
			siteId: null,
			verified: false,
			discoveredModels: 0,
			message: `未找到服务商模板：${input.templateId}`
		};
		const cleanKey = input.apiKeyPlain?.trim() || "";
		if (tpl.requiresKey && !cleanKey) return {
			ok: false,
			siteId: null,
			verified: false,
			discoveredModels: 0,
			message: `接入 ${tpl.name} 需要填写有效的 API Key`
		};
		const baseUrl = normalizeEndpoint(input.baseUrl || tpl.baseUrl);
		const openaiBase = input.baseUrl ? baseUrl.endsWith("/v1") || baseUrl.endsWith("/v3") || baseUrl.endsWith("/v4") ? baseUrl : `${baseUrl}/v1` : tpl.openaiBase;
		let verified = false;
		let discoveredModels = [];
		let verifyNote = "";
		if (input.verifyConnection !== false) try {
			const fetchFn = this.network ? (u, init) => this.network.fetch(u, {
				...init,
				timeoutMs: 12e3
			}) : (u, init) => fetch(u, init);
			const headers = {};
			if (cleanKey) headers.Authorization = `Bearer ${cleanKey}`;
			const res = await fetchFn(`${openaiBase}/models`, {
				method: "GET",
				headers
			});
			if (res.ok) {
				const ids = ((await res.json().catch(() => null))?.data ?? []).map((m) => String(m.id || "").trim()).filter(Boolean);
				verified = true;
				discoveredModels = ids.slice(0, 60);
				verifyNote = ids.length > 0 ? `已在线验活，发现 ${ids.length} 个可用模型` : "已在线验活连接成功";
			} else verifyNote = `接口返回 HTTP ${res.status}（已保存配置，可稍后重试测活）`;
		} catch (err) {
			verifyNote = `在线验活暂未连通（${err instanceof Error ? err.message.slice(0, 60) : "网络异常"}），已先保存配置`;
		}
		const displayName = (input.displayName || tpl.name).trim();
		const existing = this.db.listSites().find((s) => normalizeEndpoint(s.baseUrl).toLowerCase() === baseUrl.toLowerCase() && s.name.toLowerCase() === displayName.toLowerCase());
		let siteId;
		if (existing) {
			siteId = existing.id;
			this.db.updateSite(siteId, {
				baseUrl,
				panelKind: tpl.panelKind,
				notes: existing.notes || tpl.tagline
			});
		} else siteId = this.db.addSite({
			name: displayName,
			baseUrl,
			panelKind: tpl.panelKind,
			paidCny: input.paidCny && input.paidCny > 0 ? input.paidCny : void 0,
			receivedUsd: input.receivedUsd && input.receivedUsd > 0 ? input.receivedUsd : void 0,
			userConcurrency: 10,
			notes: tpl.tagline
		}).id;
		this.db.getRawDb().prepare(`UPDATE sites SET openai_base = ?, anthropic_base = ? WHERE id = ?`).run(openaiBase, tpl.anthropicBase, siteId);
		const siteGroups = this.db.listGroups().filter((g) => g.siteId === siteId);
		let targetGroupId = siteGroups[0]?.id ?? null;
		if (siteGroups.length === 0) {
			const models = discoveredModels.length > 0 ? discoveredModels : tpl.defaultModels;
			targetGroupId = this.db.upsertGroup({
				siteId,
				groupName: tpl.billingKind === "subscription" ? `${tpl.name} · 套餐池` : "默认分组",
				vendor: tpl.vendor,
				multiplier: tpl.defaultMultiplier,
				billingMode: "token",
				perImageUsd: null,
				qualityTags: tpl.billingKind === "subscription" ? ["订阅优先"] : ["官方直连"],
				models,
				notes: tpl.docsHint
			}).id;
		}
		if (cleanKey) {
			if (!this.db.listApiKeys().filter((k) => k.siteId === siteId).some((k) => this.db.getApiKeyPlain(k.id)?.plainKey === cleanKey)) this.db.addApiKey({
				siteId,
				groupId: targetGroupId,
				label: `${displayName} 主密钥`,
				apiKey: cleanKey
			});
		}
		if (tpl.billingKind === "subscription") {
			if (this.db.v3.listSubscriptions(siteId).length === 0) this.db.v3.upsertSubscription({
				siteId,
				planName: input.planName?.trim() || tpl.name,
				status: "active",
				quotaUsd: input.receivedUsd && input.receivedUsd > 0 ? input.receivedUsd : null,
				remainingUsd: input.receivedUsd && input.receivedUsd > 0 ? input.receivedUsd : null
			});
		}
		return {
			ok: true,
			siteId,
			verified,
			discoveredModels: discoveredModels.length || tpl.defaultModels.length,
			message: verifyNote ? `已接入「${displayName}」· ${verifyNote}` : `已成功接入「${displayName}」并加入比价与额度池`
		};
	}
};
module.exports = { normalizeEndpoint, ProviderTemplateService };
