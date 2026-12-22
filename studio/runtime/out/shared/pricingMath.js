// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/pricingMath.ts
// D:/反重力/antigravity/scratch/patter/src/shared/pricingMath.ts
function computeSiteUnitPrice(site, lots) {
	const siteLots = lots.filter((l) => l.siteId === site.id && l.receivedUsd > 0 && l.paidCny >= 0).sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt));
	const totalPaidCny = siteLots.reduce((acc, item) => acc + item.paidCny, 0);
	const totalReceivedUsd = siteLots.reduce((acc, item) => acc + item.receivedUsd, 0);
	let unitPriceCnyPerUsd = 1;
	if (siteLots.length > 0) {
		if (site.pricingMode === "weighted" && totalReceivedUsd > 0) unitPriceCnyPerUsd = totalPaidCny / totalReceivedUsd;
		else unitPriceCnyPerUsd = siteLots[0].paidCny / siteLots[0].receivedUsd;
	}
	return {
		siteId: site.id,
		siteName: site.name,
		mode: site.pricingMode,
		unitPriceCnyPerUsd,
		lotCount: siteLots.length,
		totalPaidCny,
		totalReceivedUsd,
		estimatedBalanceCny: site.balanceUsd !== null ? Number((site.balanceUsd * unitPriceCnyPerUsd).toFixed(4)) : null
	};
}
function getBestDiscountFactor(site) {
	if (!site.discountWindows || site.discountWindows.length === 0) return null;
	return Math.min(...site.discountWindows.map((w) => w.factor));
}
function buildComparisonRows(params) {
	const { sites, lots, groups, officialPrices } = params;
	const siteMap = new Map(sites.map((s) => [s.id, s]));
	const unitMap = new Map(sites.map((s) => [s.id, computeSiteUnitPrice(s, lots)]));
	const priceMap = new Map(officialPrices.map((p) => [p.model.toLowerCase(), p]));
	const rawRows = [];
	for (const group of groups) {
		const site = siteMap.get(group.siteId);
		const unit = unitMap.get(group.siteId);
		if (!site || !unit) continue;
		const discountFactor = getBestDiscountFactor(site);
		const effectiveCnyPerOfficialUsd = group.billingMode === "per_image" ? (group.perImageUsd ?? 0) * unit.unitPriceCnyPerUsd : group.multiplier * unit.unitPriceCnyPerUsd;
		const nightCnyPerOfficialUsd = discountFactor !== null ? effectiveCnyPerOfficialUsd * discountFactor : null;
		const models = group.models.length > 0 ? group.models : ["(未列明模型)"];
		for (const model of models) {
			const official = priceMap.get(model.toLowerCase());
			const inputCnyPer1M = group.billingMode === "token" && official ? official.inputUsdPer1M * effectiveCnyPerOfficialUsd : null;
			const outputCnyPer1M = group.billingMode === "token" && official ? official.outputUsdPer1M * effectiveCnyPerOfficialUsd : null;
			const perImageCny = group.billingMode === "per_image" && group.perImageUsd !== null ? group.perImageUsd * unit.unitPriceCnyPerUsd : null;
			rawRows.push({
				id: `${group.id}::${model}`,
				siteId: site.id,
				siteName: site.name,
				groupId: group.id,
				groupName: group.groupName,
				vendor: group.vendor,
				model,
				billingMode: group.billingMode,
				multiplier: group.multiplier,
				siteUnitPriceCny: unit.unitPriceCnyPerUsd,
				effectiveCnyPerOfficialUsd,
				nightCnyPerOfficialUsd,
				inputCnyPer1M,
				outputCnyPer1M,
				perImageCny,
				qualityTags: group.qualityTags,
				notes: group.notes,
				isCheapestForModel: false,
				ratioVsCheapest: 1
			});
		}
	}
	const minByModel = /* @__PURE__ */ new Map();
	for (const row of rawRows) {
		const key = `${row.billingMode}::${row.model.toLowerCase()}`;
		const prev = minByModel.get(key);
		if (prev === void 0 || row.effectiveCnyPerOfficialUsd < prev) minByModel.set(key, row.effectiveCnyPerOfficialUsd);
	}
	for (const row of rawRows) {
		const key = `${row.billingMode}::${row.model.toLowerCase()}`;
		const min = minByModel.get(key) ?? row.effectiveCnyPerOfficialUsd;
		row.isCheapestForModel = Math.abs(row.effectiveCnyPerOfficialUsd - min) < 1e-9;
		row.ratioVsCheapest = min > 0 ? row.effectiveCnyPerOfficialUsd / min : 1;
	}
	return rawRows.sort((a, b) => {
		if (a.model !== b.model) return a.model.localeCompare(b.model);
		return a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd;
	});
}
/**
* Generates Patter's "今日最优省钱配方" across all collected relay stations:
* - Coding (不降智 GPT)
* - Testing (极低价 GPT)
* - Research / Docs (极低价国产 / DeepSeek)
* - Review / Planning (反重力或纯净 Claude)
*/
function buildSmartStackRecipe(params) {
	const rows = buildComparisonRows(params).filter((r) => r.billingMode === "token");
	const items = [];
	const cleanGpt = rows.filter((r) => r.vendor === "openai" && (r.model.includes("6.2") || r.model.includes("6.3")) && r.qualityTags.some((t) => t.includes("不降智") || t.includes("官"))).sort((a, b) => a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd)[0];
	if (cleanGpt) items.push({
		slotId: "coding",
		slotTitle: "主力写代码（不降智）",
		roleId: "role-coder",
		workerKind: "codex",
		siteId: cleanGpt.siteId,
		siteName: cleanGpt.siteName,
		groupName: cleanGpt.groupName,
		model: cleanGpt.model,
		effectiveCnyPerOfficialUsd: cleanGpt.effectiveCnyPerOfficialUsd,
		reason: "质量稳不降智，且实付单价全库最低"
	});
	const cheapGpt = rows.filter((r) => r.vendor === "openai" && !r.model.includes("image")).sort((a, b) => a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd)[0];
	if (cheapGpt) items.push({
		slotId: "testing",
		slotTitle: "跑测试 / 批量改小活",
		roleId: "role-tester",
		workerKind: "codex",
		siteId: cheapGpt.siteId,
		siteName: cheapGpt.siteName,
		groupName: cheapGpt.groupName,
		model: cheapGpt.model,
		effectiveCnyPerOfficialUsd: cheapGpt.effectiveCnyPerOfficialUsd,
		reason: "反复重试、跑测试几乎不心疼额度"
	});
	const cheapDomestic = rows.filter((r) => r.vendor === "domestic" || r.vendor === "deepseek").sort((a, b) => a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd)[0];
	if (cheapDomestic) items.push({
		slotId: "research",
		slotTitle: "读长文档 / 调研写总结",
		roleId: "role-researcher",
		workerKind: "api",
		siteId: cheapDomestic.siteId,
		siteName: cheapDomestic.siteName,
		groupName: cheapDomestic.groupName,
		model: cheapDomestic.model,
		effectiveCnyPerOfficialUsd: cheapDomestic.effectiveCnyPerOfficialUsd,
		reason: "超低单价，读完整个项目也只需几分钱"
	});
	const cleanClaude = rows.filter((r) => r.vendor === "anthropic" && (r.model.includes("sonnet") || r.model.includes("opus"))).sort((a, b) => a.effectiveCnyPerOfficialUsd - b.effectiveCnyPerOfficialUsd)[0];
	if (params.hasLocalAntigravity) items.push({
		slotId: "review",
		slotTitle: "拆需求 / 异源审代码",
		roleId: "role-reviewer",
		workerKind: "antigravity",
		siteId: null,
		siteName: "本机反重力（直连）",
		groupName: "走现有反重力配额",
		model: "gemini-4-neon",
		effectiveCnyPerOfficialUsd: 0,
		reason: "与 Codex 异源防盲区，且不扣中转站余额"
	});
	else if (cleanClaude) items.push({
		slotId: "review",
		slotTitle: "拆需求 / 异源审代码",
		roleId: "role-reviewer",
		workerKind: "api",
		siteId: cleanClaude.siteId,
		siteName: cleanClaude.siteName,
		groupName: cleanClaude.groupName,
		model: cleanClaude.model,
		effectiveCnyPerOfficialUsd: cleanClaude.effectiveCnyPerOfficialUsd,
		reason: "Claude 与 GPT 异源复核，最容易捉出逻辑坑"
	});
	return items;
}
function formatCny(value, digits = 4) {
	if (value === null || Number.isNaN(value)) return "—";
	if (value === 0) return "¥0.00";
	if (value >= 10) return `¥${value.toFixed(2)}`;
	if (value >= .1) return `¥${value.toFixed(Math.min(digits, 3))}`;
	return `¥${value.toFixed(digits)}`;
}
function formatUsd(value, digits = 2) {
	if (value === null || Number.isNaN(value)) return "—";
	return `$${value.toFixed(digits)}`;
}
module.exports = { computeSiteUnitPrice, getBestDiscountFactor, buildComparisonRows, buildSmartStackRecipe, formatCny, formatUsd };

// #region p621-blended-unit-cost
// 6.2.1: blended unit cost in nano-CNY per 1M tokens, BigInt only (no float compare).
// offer: {inputCnyPerMillion, outputCnyPerMillion} or {inputCnyPer1M, outputCnyPer1M}
//        or USD {inputUsdPer1M, outputUsdPer1M, unitPriceCnyPerUsd, multiplier}
function blendedUnitCost(offer, inputShare) {
  if (!offer || typeof offer !== "object") return null;
  // Review P1-22: accept {numerator, denominator} (BigInt) usage share.
  let share = 0.75;
  if (inputShare && typeof inputShare === "object" && inputShare.denominator != null) {
    const den = Number(inputShare.denominator);
    const num = Number(inputShare.numerator);
    if (Number.isFinite(den) && den > 0 && Number.isFinite(num)) share = Math.min(1, Math.max(0, num / den));
  } else if (Number.isFinite(Number(inputShare))) {
    share = Math.min(1, Math.max(0, Number(inputShare)));
  }
  let inCny = offer.inputCnyPerMillion ?? offer.inputCnyPer1M;
  let outCny = offer.outputCnyPerMillion ?? offer.outputCnyPer1M;
  if (inCny == null || outCny == null) {
    const inUsd = offer.inputUsdPer1M ?? offer.inputUsdPerMillion;
    const outUsd = offer.outputUsdPer1M ?? offer.outputUsdPerMillion;
    if (inUsd == null || outUsd == null) return null;
    const unit = Number(offer.unitPriceCnyPerUsd ?? offer.siteUnitPriceCnyPerUsd ?? 1);
    const mult = Number(offer.multiplier ?? offer.groupMultiplier ?? 1);
    inCny = Number(inUsd) * unit * mult;
    outCny = Number(outUsd) * unit * mult;
  }
  // Review P1-23: CNY quotes that exclude multiplier must apply it too.
  if (offer.priceIncludesMultiplier !== true && offer.inputCnyPerMillion != null) {
    const mult = Number(offer.multiplier ?? offer.groupMultiplier ?? 1);
    if (Number.isFinite(mult) && mult > 0) { inCny = Number(inCny) * mult; outCny = Number(outCny) * mult; }
  }
  if (!Number.isFinite(Number(inCny)) || !Number.isFinite(Number(outCny)) || Number(inCny) < 0 || Number(outCny) < 0) return null;
  const blendedCny = Number(inCny) * share + Number(outCny) * (1 - share);
  const scaled = Math.round(blendedCny * 1e9);
  return BigInt(scaled);
}
// #endregion p621-blended-unit-cost
module.exports.blendedUnitCost = blendedUnitCost;
