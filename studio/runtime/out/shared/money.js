// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/money.ts
// D:/反重力/antigravity/scratch/patter/src/shared/money.ts
/**
* Patter 2.0 统一高精度金额模块（整型 nano-CNY）
* 1 CNY = 1,000,000,000 nano-CNY
*
* 约束：
* - 内部运算优先使用 bigint，避免 IEEE-754 浮点误差。
* - SQLite INTEGER 支持 64 位有符号整数（约 ±9.22 × 10^9 CNY）。
* - JS 安全整数上限 Number.MAX_SAFE_INTEGER 约 9,007,199 CNY；超界时使用十进制字符串传输。
* - 未知费用统一用 null 表示，严禁把未知费用记为 0。
*/
var NANO_CNY_PER_CNY = 1000000000n;
var MAX_SAFE_NANO_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
function parseNanoCny(value) {
	if (value === null || value === void 0) return null;
	if (typeof value === "bigint") return value;
	if (typeof value === "number") {
		if (!Number.isFinite(value)) return null;
		return BigInt(Math.round(value));
	}
	const trimmed = value.trim();
	if (!trimmed || !/^-?\d+$/.test(trimmed)) return null;
	return BigInt(trimmed);
}
/**
* 将人民币浮点金额转为整型 nano-CNY（四舍五入到最近 1 nano-CNY）。
*/
function cnyToNanoBigInt(cny) {
	if (cny === null || cny === void 0 || !Number.isFinite(cny)) return null;
	const negative = cny < 0;
	const [intPart, fracPart = ""] = Math.abs(cny).toFixed(9).split(".");
	const padded = fracPart.padEnd(9, "0").slice(0, 9);
	const nano = BigInt(intPart) * NANO_CNY_PER_CNY + BigInt(padded);
	return negative ? -nano : nano;
}
function nanoToSafeNumber(nano) {
	const big = parseNanoCny(nano);
	if (big === null) return null;
	if (big > MAX_SAFE_NANO_BIGINT || big < -MAX_SAFE_NANO_BIGINT) throw new RangeError(`nano-CNY 超出安全整数范围，请改用十进制字符串: ${big.toString()}`);
	return Number(big);
}
function nanoToCnyNumber(nano) {
	const big = parseNanoCny(nano);
	if (big === null) return null;
	const negative = big < 0n;
	const abs = negative ? -big : big;
	const intPart = abs / NANO_CNY_PER_CNY;
	const fracPart = abs % NANO_CNY_PER_CNY;
	const num = Number(`${intPart.toString()}.${fracPart.toString().padStart(9, "0")}`);
	return negative ? -num : num;
}
/**
* 计算 Token 级别的人民币费用（整型 nano-CNY）。
* 若缺少官方单价或站点单价/倍率不合法，返回 null（绝不伪造为 0）。
*/
function computeTokenCostNanoCny(params) {
	const { inputTokens, outputTokens, cacheReadTokens = 0, inputUsdPer1M, outputUsdPer1M, cacheReadUsdPer1M = 0, groupMultiplier, siteUnitPriceCnyPerUsd, discountFactor = 1 } = params;
	if (inputUsdPer1M === null || inputUsdPer1M === void 0 || outputUsdPer1M === null || outputUsdPer1M === void 0 || groupMultiplier === null || groupMultiplier === void 0 || siteUnitPriceCnyPerUsd === null || siteUnitPriceCnyPerUsd === void 0 || !Number.isFinite(inputUsdPer1M) || !Number.isFinite(outputUsdPer1M) || !Number.isFinite(groupMultiplier) || !Number.isFinite(siteUnitPriceCnyPerUsd) || groupMultiplier < 0 || siteUnitPriceCnyPerUsd < 0) return null;
	const safeIn = Math.max(0, Math.floor(inputTokens));
	const safeOut = Math.max(0, Math.floor(outputTokens));
	const safeCache = Math.max(0, Math.floor(cacheReadTokens));
	const safeCachePrice = cacheReadUsdPer1M && Number.isFinite(cacheReadUsdPer1M) ? cacheReadUsdPer1M : 0;
	const officialUsd = safeIn / 1e6 * inputUsdPer1M + safeOut / 1e6 * outputUsdPer1M + safeCache / 1e6 * safeCachePrice;
	const costNanoCny = cnyToNanoBigInt(officialUsd * groupMultiplier * siteUnitPriceCnyPerUsd * discountFactor);
	if (costNanoCny === null) return null;
	return {
		officialUsd,
		costNanoCny
	};
}
/**
* 面向界面展示格式化 nano-CNY：
* - null -> '待确认'（可自定义 unknownLabel）
* - 0 -> '¥0.00'
* - 极小正费用（> 0 但 < ¥0.0001）-> '< ¥0.0001'
*/
function formatNanoCny(nano, options) {
	const unknownLabel = options?.unknownLabel ?? "待确认";
	const big = parseNanoCny(nano);
	if (big === null) return unknownLabel;
	if (big === 0n) return "¥0.00";
	const negative = big < 0n;
	const abs = negative ? -big : big;
	const sign = negative ? "-" : "";
	if (abs < 100000n) return `${sign}< ¥0.0001`;
	const cny = nanoToCnyNumber(abs) ?? 0;
	const digits = options?.digits ?? (cny >= 10 ? 2 : cny >= .1 ? 3 : 4);
	return `${sign}¥${cny.toFixed(digits)}`;
}
module.exports = { NANO_CNY_PER_CNY, MAX_SAFE_NANO_BIGINT, parseNanoCny, cnyToNanoBigInt, nanoToSafeNumber, nanoToCnyNumber, computeTokenCostNanoCny, formatNanoCny };
