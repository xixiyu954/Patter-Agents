// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/usageSettlementService.ts
const { computeTokenCostNanoCny, nanoToCnyNumber, parseNanoCny } = require("../../shared/money.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/usageSettlementService.ts
var UsageSettlementService = class {
	db;
	budgetService;
	constructor(db, budgetService) {
		this.db = db;
		this.budgetService = budgetService;
	}
	settleAttempt(params) {
		const attempt = this.db.v2.getRoutingAttempt(params.attemptId);
		if (!attempt) throw new Error(`Routing attempt not found: ${params.attemptId}`);
		const reservedNano = parseNanoCny(attempt.reservedNanoCny) ?? 0n;
		const snap = params.pricingSnapshot ?? attempt.pricingSnapshot;
		let settledNano = null;
		let officialUsd = 0;
		if (params.status === "succeeded" && params.inputTokens !== null && params.outputTokens !== null && snap && snap.pricingKnown) {
			const calc = computeTokenCostNanoCny({
				inputTokens: params.inputTokens,
				outputTokens: params.outputTokens,
				inputUsdPer1M: snap.officialInputUsdPer1M,
				outputUsdPer1M: snap.officialOutputUsdPer1M,
				groupMultiplier: snap.groupMultiplier,
				siteUnitPriceCnyPerUsd: snap.siteUnitPriceCnyPerUsd,
				discountFactor: snap.discountFactor
			});
			if (calc) {
				settledNano = calc.costNanoCny;
				officialUsd = calc.officialUsd;
			}
		}
		const updated = this.db.v2.updateRoutingAttempt(params.attemptId, {
			inputTokens: params.inputTokens,
			outputTokens: params.outputTokens,
			settledNanoCny: settledNano !== null ? settledNano.toString() : null,
			reservedNanoCny: "0",
			status: params.status,
			fallbackReason: params.fallbackReason ?? null,
			errorCode: params.errorCode ?? null,
			finishedAt: (/* @__PURE__ */ new Date()).toISOString()
		});
		if (params.runId) this.budgetService.settleAndRelease(params.runId, reservedNano, settledNano);
		if (params.recordUsageLog && params.status === "succeeded" && settledNano !== null && snap) this.db.recordUsage({
			source: attempt.purpose === "ensemble" ? "ensemble" : attempt.purpose === "arena" ? "arena" : "chat",
			siteId: attempt.siteId,
			siteName: snap.siteName,
			model: attempt.modelId,
			promptTokens: params.inputTokens ?? 0,
			completionTokens: params.outputTokens ?? 0,
			costCny: nanoToCnyNumber(settledNano) ?? 0,
			officialUsd,
			latencyMs: params.latencyMs ?? 0,
			ok: true
		});
		return updated;
	}
};
module.exports = { UsageSettlementService };
