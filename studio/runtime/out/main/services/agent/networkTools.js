// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agent/networkTools.ts
let zod = require("zod");
const { buildComparisonRows } = require("../../../shared/pricingMath.js");
const { isSafePublicHttpUrl } = require("../network/networkProxyService.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/agent/networkTools.ts
var webSearchInputSchema = zod.z.object({
	query: zod.z.string().min(1).max(300),
	limit: zod.z.number().int().min(1).max(10).default(5)
});
var webFetchInputSchema = zod.z.object({
	url: zod.z.string().url().max(1500),
	maxChars: zod.z.number().int().min(500).max(24e3).default(12e3)
});
var pricingCompareInputSchema = zod.z.object({ modelQuery: zod.z.string().max(120).optional() });
var usageSummaryInputSchema = zod.z.object({ includeSites: zod.z.boolean().default(true) });
function decodeHtmlEntities(input) {
	return input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, " ");
}
var TRACKING_PARAMS = /* @__PURE__ */ new Set([
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_term",
	"utm_content",
	"fbclid",
	"gclid",
	"spm",
	"ref",
	"ref_src",
	"mc_cid",
	"mc_eid"
]);
function normalizeSearchUrl(rawUrl) {
	try {
		const u = new URL(rawUrl.trim());
		if (u.protocol !== "http:" && u.protocol !== "https:") return "";
		for (const key of Array.from(u.searchParams.keys())) if (TRACKING_PARAMS.has(key.toLowerCase())) u.searchParams.delete(key);
		u.hash = "";
		return u.toString().replace(/\/$/, "");
	} catch {
		return "";
	}
}
function normalizeAndDedupeSearchItems(items, limit) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const item of items) {
		const normUrl = normalizeSearchUrl(item.url);
		if (!normUrl) continue;
		const dedupeKey = normUrl.toLowerCase();
		if (seen.has(dedupeKey)) continue;
		seen.add(dedupeKey);
		out.push({
			...item,
			url: normUrl,
			title: item.title.replace(/\s+/g, " ").trim(),
			snippet: item.snippet.replace(/\s+/g, " ").trim().slice(0, 340)
		});
		if (out.length >= limit) break;
	}
	return out;
}
function extractReadableTextFromHtml(html) {
	const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
	const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) : "";
	const text = decodeHtmlEntities(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<nav[\s\S]*?<\/nav>/gi, " ").replace(/<header[\s\S]*?<\/header>/gi, " ").replace(/<footer[\s\S]*?<\/footer>/gi, " ").replace(/<aside[\s\S]*?<\/aside>/gi, " ").replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|tr|section|article|br)>/gi, "\n").replace(/<[^>]+>/g, " ")).split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
	return {
		title,
		text,
		likelyJsShell: text.length < 120 && /(enable javascript|请开启\s*javascript|__next_data__|id=["']root["']|captcha|verify you are human)/i.test(html)
	};
}
function parseDuckDuckGoHtml(html, limit) {
	const results = [];
	const now = (/* @__PURE__ */ new Date()).toISOString();
	const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
	const snippetRegex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
	const snippets = [];
	let sm;
	while ((sm = snippetRegex.exec(html)) !== null) {
		const raw = (sm[1] || sm[2] || "").replace(/<[^>]+>/g, " ");
		snippets.push(decodeHtmlEntities(raw).replace(/\s+/g, " ").trim());
	}
	let m;
	let idx = 0;
	while ((m = linkRegex.exec(html)) !== null && results.length < limit * 2) {
		let href = decodeHtmlEntities(m[1]);
		if (href.startsWith("//")) href = `https:${href}`;
		if (href.includes("uddg=")) try {
			const uddg = new URL(href.startsWith("http") ? href : `https://duckduckgo.com${href}`).searchParams.get("uddg");
			if (uddg) href = uddg;
		} catch {}
		const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
		if (title && /^https?:\/\//i.test(href)) results.push({
			title,
			url: href,
			snippet: snippets[idx] ?? "",
			retrievedAt: now,
			sourceProvider: "DuckDuckGo"
		});
		idx++;
	}
	return normalizeAndDedupeSearchItems(results, limit);
}
function parseBingRssXml(xml, limit) {
	const results = [];
	const now = (/* @__PURE__ */ new Date()).toISOString();
	const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
	let match;
	while ((match = itemRegex.exec(xml)) !== null && results.length < limit * 2) {
		const block = match[1];
		const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
		const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
		const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
		const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, " ")).trim() : "";
		const url = linkMatch ? decodeHtmlEntities(linkMatch[1]).trim() : "";
		const snippet = descMatch ? decodeHtmlEntities(descMatch[1].replace(/<[^>]+>/g, " ")).trim() : "";
		if (title && /^https?:\/\//i.test(url)) results.push({
			title,
			url,
			snippet,
			retrievedAt: now,
			sourceProvider: "Bing RSS"
		});
	}
	return normalizeAndDedupeSearchItems(results, limit);
}
function parseWikipediaOpenSearch(json, limit, lang) {
	if (!Array.isArray(json) || json.length < 4) return [];
	const titles = Array.isArray(json[1]) ? json[1] : [];
	const descs = Array.isArray(json[2]) ? json[2] : [];
	const urls = Array.isArray(json[3]) ? json[3] : [];
	const now = (/* @__PURE__ */ new Date()).toISOString();
	const out = [];
	for (let i = 0; i < titles.length && out.length < limit; i++) {
		if (!titles[i] || !urls[i]) continue;
		out.push({
			title: String(titles[i]),
			url: String(urls[i]),
			snippet: String(descs[i] || "维基百科词条参考"),
			retrievedAt: now,
			sourceProvider: lang === "zh" ? "Wikipedia 中文（百科降级源）" : "Wikipedia EN（百科降级源）"
		});
	}
	return normalizeAndDedupeSearchItems(out, limit);
}
async function executeWebSearch(params) {
	const settings = params.db.v3.getNetworkSettings();
	if (!settings.allowNetworkTools) return {
		ok: false,
		summary: "联网搜索已禁用",
		errorCode: "NETWORK_TOOLS_DISABLED",
		errorMessage: "已在「网络与代理」关闭联网工具权限，请先开启后再试"
	};
	const now = (/* @__PURE__ */ new Date()).toISOString();
	const searchKey = params.db.v3.getSearchApiKeyPlain();
	const attemptedProviders = [];
	const failureReasons = [];
	if (settings.searchProvider === "brave" && searchKey) {
		attemptedProviders.push("Brave Search");
		try {
			const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(params.query)}&count=${params.limit}`;
			const res = await params.network.fetch(url, {
				headers: {
					Accept: "application/json",
					"X-Subscription-Token": searchKey
				},
				signal: params.signal,
				timeoutMs: 1e4
			});
			if (res.ok) {
				const items = normalizeAndDedupeSearchItems(((await res.json()).web?.results ?? []).map((r) => ({
					title: String(r.title || ""),
					url: String(r.url || ""),
					snippet: String(r.description || ""),
					retrievedAt: now,
					sourceProvider: "Brave Search"
				})), params.limit);
				if (items.length > 0) return {
					ok: true,
					summary: `通过 Brave Search 检索到 ${items.length} 条实时结果`,
					data: {
						items,
						provider: "Brave Search",
						attemptedProviders
					}
				};
			} else failureReasons.push(`Brave HTTP ${res.status}`);
		} catch (err) {
			failureReasons.push(`Brave: ${err instanceof Error ? err.message : String(err)}`);
		}
	}
	if (settings.searchProvider === "tavily" && searchKey) {
		attemptedProviders.push("Tavily");
		try {
			const res = await params.network.fetch("https://api.tavily.com/search", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					api_key: searchKey,
					query: params.query,
					max_results: params.limit
				}),
				signal: params.signal,
				timeoutMs: 1e4
			});
			if (res.ok) {
				const items = normalizeAndDedupeSearchItems(((await res.json()).results ?? []).map((r) => ({
					title: String(r.title || ""),
					url: String(r.url || ""),
					snippet: String(r.content || "").slice(0, 320),
					retrievedAt: now,
					sourceProvider: "Tavily"
				})), params.limit);
				if (items.length > 0) return {
					ok: true,
					summary: `通过 Tavily 检索到 ${items.length} 条实时结果`,
					data: {
						items,
						provider: "Tavily",
						attemptedProviders
					}
				};
			} else failureReasons.push(`Tavily HTTP ${res.status}`);
		} catch (err) {
			failureReasons.push(`Tavily: ${err instanceof Error ? err.message : String(err)}`);
		}
	}
	attemptedProviders.push("DuckDuckGo");
	try {
		const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(params.query)}`;
		const res = await params.network.fetch(ddgUrl, {
			headers: {
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
				Accept: "text/html"
			},
			signal: params.signal,
			timeoutMs: 6500
		});
		if (res.ok) {
			const items = parseDuckDuckGoHtml(await res.text(), params.limit);
			if (items.length > 0) return {
				ok: true,
				summary: `通过 DuckDuckGo 检索「${params.query}」返回 ${items.length} 条实时结果`,
				data: {
					items,
					provider: "DuckDuckGo",
					attemptedProviders
				}
			};
			failureReasons.push("DuckDuckGo 未解析到有效条目");
		} else failureReasons.push(`DuckDuckGo HTTP ${res.status}`);
	} catch (err) {
		failureReasons.push(`DuckDuckGo: ${err instanceof Error ? err.message : String(err)}`);
	}
	attemptedProviders.push("Bing RSS");
	try {
		const bingUrl = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(params.query)}`;
		const res = await params.network.fetch(bingUrl, {
			headers: {
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
				Accept: "application/rss+xml, application/xml, text/xml"
			},
			signal: params.signal,
			timeoutMs: 6500
		});
		if (res.ok) {
			const items = parseBingRssXml(await res.text(), params.limit);
			if (items.length > 0) return {
				ok: true,
				summary: `DuckDuckGo 未命中，已自动切换 Bing RSS 检索「${params.query}」返回 ${items.length} 条实时结果`,
				data: {
					items,
					provider: "Bing RSS",
					attemptedProviders
				}
			};
			failureReasons.push("Bing RSS 未返回条目");
		} else failureReasons.push(`Bing RSS HTTP ${res.status}`);
	} catch (err) {
		failureReasons.push(`Bing RSS: ${err instanceof Error ? err.message : String(err)}`);
	}
	const wikiLang = /[\u4e00-\u9fff]/.test(params.query) ? "zh" : "en";
	attemptedProviders.push(`Wikipedia(${wikiLang})`);
	try {
		const wikiUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=opensearch&format=json&limit=${params.limit}&search=${encodeURIComponent(params.query)}`;
		const res = await params.network.fetch(wikiUrl, {
			headers: {
				Accept: "application/json",
				"User-Agent": "Patter-Desktop/3.5 (ReadOnly WebSearch)"
			},
			signal: params.signal,
			timeoutMs: 5500
		});
		if (res.ok) {
			const items = parseWikipediaOpenSearch(await res.json(), params.limit, wikiLang);
			if (items.length > 0) return {
				ok: true,
				summary: `常规搜索引擎暂不可用，已降级使用 Wikipedia 百科参考源返回 ${items.length} 条词条（非实时网页检索）`,
				data: {
					items,
					provider: `Wikipedia (${wikiLang} 百科降级源)`,
					attemptedProviders
				}
			};
			failureReasons.push("Wikipedia 无匹配词条");
		} else failureReasons.push(`Wikipedia HTTP ${res.status}`);
	} catch (err) {
		failureReasons.push(`Wikipedia: ${err instanceof Error ? err.message : String(err)}`);
	}
	return {
		ok: false,
		summary: `多源联网检索均未成功（已依次尝试 ${attemptedProviders.join(" → ")}）`,
		errorCode: "WEB_SEARCH_ALL_FAILED",
		errorMessage: `请检查「网络与代理」配置，或在网络设置填入 Brave/Tavily Key。详情：${failureReasons.join("；")}`
	};
}
async function executeWebFetch(params) {
	if (!params.db.v3.getNetworkSettings().allowNetworkTools) return {
		ok: false,
		summary: "联网网页抓取已禁用",
		errorCode: "NETWORK_TOOLS_DISABLED",
		errorMessage: "已在「网络与代理」关闭联网工具权限"
	};
	const safety = isSafePublicHttpUrl(params.url);
	if (!safety.ok) return {
		ok: false,
		summary: `拒绝抓取不安全 URL：${safety.reason}`,
		errorCode: "SSRF_BLOCKED",
		errorMessage: safety.reason ?? "禁止访问私网或非法协议 URL"
	};
	const res = await params.network.fetch(params.url, {
		headers: {
			"User-Agent": "Patter-Desktop/3.5 (ReadOnly WebFetch)",
			Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5"
		},
		credentials: "omit",
		signal: params.signal,
		timeoutMs: 2e4
	});
	const finalUrl = res.url || params.url;
	const finalCheck = isSafePublicHttpUrl(finalUrl);
	if (!finalCheck.ok) return {
		ok: false,
		summary: `重定向目标命中安全拦截：${finalCheck.reason}`,
		errorCode: "SSRF_REDIRECT_BLOCKED",
		errorMessage: finalCheck.reason
	};
	const contentType = (res.headers.get("content-type") || "").toLowerCase();
	const rawBuffer = await res.arrayBuffer();
	const MAX_BYTES = 2097152;
	const slice = rawBuffer.byteLength > MAX_BYTES ? rawBuffer.slice(0, MAX_BYTES) : rawBuffer;
	const rawText = new TextDecoder("utf-8", { fatal: false }).decode(slice);
	let title = finalUrl;
	let body = rawText;
	let likelyJsShell = false;
	if (contentType.includes("text/html") || /<html[\s>]/i.test(rawText.slice(0, 600))) {
		const parsed = extractReadableTextFromHtml(rawText);
		if (parsed.title) title = parsed.title;
		body = parsed.text;
		likelyJsShell = parsed.likelyJsShell;
	}
	const truncated = rawBuffer.byteLength > MAX_BYTES || body.length > params.maxChars;
	const content = likelyJsShell ? `[提示：该页面为前端动态渲染或需登录验证，静态抓取正文极少]\n${body.slice(0, params.maxChars)}` : body.slice(0, params.maxChars);
	return {
		ok: res.ok,
		truncated,
		summary: `已抓取「${title.slice(0, 48)}」（HTTP ${res.status}，${content.length} 字符${likelyJsShell ? "，动态/受限页" : truncated ? "，已截断" : ""}）`,
		data: {
			url: params.url,
			finalUrl,
			title,
			content,
			fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
			truncated,
			statusCode: res.status
		}
	};
}
function executePricingCompare(params) {
	const rows = buildComparisonRows({
		sites: params.db.listSites(),
		lots: params.db.listPurchaseLots(),
		groups: params.db.listGroups(),
		officialPrices: params.db.listOfficialPrices()
	});
	const q = params.modelQuery?.trim().toLowerCase();
	const filtered = q ? rows.filter((r) => r.model.toLowerCase().includes(q) || r.siteName.toLowerCase().includes(q) || r.groupName.toLowerCase().includes(q)) : rows;
	const top = filtered.slice(0, 12).map((r) => ({
		siteName: r.siteName,
		groupName: r.groupName,
		model: r.model,
		multiplier: r.multiplier,
		effectiveCnyPerOfficialUsd: r.effectiveCnyPerOfficialUsd,
		inputCnyPer1M: r.inputCnyPer1M,
		outputCnyPer1M: r.outputCnyPer1M,
		isCheapest: r.isCheapestForModel,
		qualityTags: r.qualityTags
	}));
	const subs = params.db.v3.listSubscriptions();
	const availableOffers = params.offers.listOffers(params.modelQuery).filter((o) => o.available).length;
	return {
		ok: true,
		summary: `比价完成：匹配 ${filtered.length} 条分组报价（${availableOffers} 个当前可直接调用通道，${subs.length} 个订阅）`,
		data: {
			totalMatched: filtered.length,
			availableOffers,
			subscriptions: subs,
			topRows: top
		}
	};
}
function executeUsageSummary(params) {
	const today = params.db.getUsageTodaySummary();
	const sites = params.includeSites ? params.db.listSites().map((s) => ({
		id: s.id,
		name: s.name,
		balanceUsd: s.balanceUsd,
		balanceUpdatedAt: s.balanceUpdatedAt,
		hasLoginSession: s.hasLoginSession,
		lastProbeOk: s.lastProbeOk
	})) : [];
	return {
		ok: true,
		summary: `今日已发起 ${today.requestCount} 次请求，实付 ¥${today.totalCostCny.toFixed(4)}，较官价省 ¥${today.estimatedSavedCny.toFixed(4)}`,
		data: {
			today,
			sites
		}
	};
}
module.exports = { webSearchInputSchema, webFetchInputSchema, pricingCompareInputSchema, usageSummaryInputSchema, decodeHtmlEntities, TRACKING_PARAMS, normalizeSearchUrl, normalizeAndDedupeSearchItems, extractReadableTextFromHtml, parseDuckDuckGoHtml, parseBingRssXml, parseWikipediaOpenSearch, executeWebSearch, executeWebFetch, executePricingCompare, executeUsageSummary };
