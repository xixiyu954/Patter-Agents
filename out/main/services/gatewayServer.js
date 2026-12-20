// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/gatewayServer.ts
let node_crypto = require("node:crypto");
let node_http = require("node:http");
const { buildComparisonRows, buildSmartStackRecipe, computeSiteUnitPrice, formatCny, formatUsd } = require("../../shared/pricingMath.js");
// Stage 1+2 (PR-2): gateway security/metering from the isolated stage12
// tree. Every behaviour change is behind a default-off feature flag; with
// all flags off this server is byte-for-byte the v5.0.0 behaviour.
const gatewaySecurity = require("../../stage12/main/services/gatewaySecurityAndMetering.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
var CORS_ORIGIN = Symbol("patterCorsOrigin");
// src/main/services/gatewayServer.ts
async function readBody(req) {
	const chunks = [];
	for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
	return Buffer.concat(chunks).toString("utf8");
}
function writeJson(res, status, body) {
	const payload = JSON.stringify(body);
	const headers = { "Content-Type": "application/json; charset=utf-8" };
	// undefined = legacy v5 behaviour (*); null = strict mode, no CORS grant;
	// string = strict mode, reflect the exact allowlisted Origin.
	const corsOrigin = res[CORS_ORIGIN];
	if (corsOrigin === undefined) headers["Access-Control-Allow-Origin"] = "*";
	else if (typeof corsOrigin === "string" && corsOrigin) {
		headers["Access-Control-Allow-Origin"] = corsOrigin;
		headers["Vary"] = "Origin";
	}
	res.writeHead(status, headers);
	res.end(payload);
}
var LocalGatewayServer = class {
	db;
	server = null;
	port = 8787;
	totalRequests = 0;
	mcpCalls = 0;
	recentTraffic = [];
	onTraffic;
	fetchImpl;
	imWebhookHandler = null;
	flags = disabledFeatureFlags();
	circuitBreaker = new gatewaySecurity.GatewayCircuitBreaker();
	constructor(db, onTraffic, fetchImpl) {
		this.db = db;
		this.onTraffic = onTraffic;
		this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
		this.port = Number(db.getSetting("gatewayPort", "8787")) || 8787;
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	allowedBrowserOrigins() {
		return new Set(String(this.db.getSetting("gatewayBrowserOrigins", "")).split(",").map((o) => o.trim()).filter(Boolean));
	}
	async readRequestBody(req) {
		if (!this.flags.isEnabled("gatewayBodyLimit")) return readBody(req);
		const buf = await gatewaySecurity.readBoundedBody(req, 16 * 1024 * 1024);
		return buf.toString("utf8");
	}
	setFetchImpl(fn) {
		this.fetchImpl = fn;
	}
	setImWebhookHandler(fn) {
		this.imWebhookHandler = typeof fn === "function" ? fn : null;
	}
	getStatus() {
		return {
			running: Boolean(this.server?.listening),
			port: this.port,
			baseUrl: `http://127.0.0.1:${this.port}/v1`,
			mcpUrl: `http://127.0.0.1:${this.port}/mcp`,
			localKey: this.db.getSetting("gatewayLocalKey", "patter-local-key"),
			totalRequests: this.totalRequests,
			mcpCalls: this.mcpCalls,
			recentTraffic: this.recentTraffic.slice(0, 30)
		};
	}
	async start(port) {
		if (port && port !== this.port) {
			await this.stop();
			this.port = port;
			this.db.setSetting("gatewayPort", String(port));
		}
		if (this.server?.listening) return this.getStatus();
		this.server = (0, node_http.createServer)((req, res) => {
			this.handleRequest(req, res);
		});
		await new Promise((resolve, reject) => {
			this.server.once("error", reject);
			this.server.listen(this.port, "127.0.0.1", () => resolve());
		}).catch(async () => {
			this.server = (0, node_http.createServer)((req, res) => {
				this.handleRequest(req, res);
			});
			await new Promise((resolve, reject) => {
				this.server.once("error", reject);
				this.server.listen(0, "127.0.0.1", () => {
					const addr = this.server.address();
					if (addr && typeof addr === "object") this.port = addr.port;
					resolve();
				});
			});
		});
		return this.getStatus();
	}
	async stop() {
		if (!this.server) return this.getStatus();
		const srv = this.server;
		this.server = null;
		await new Promise((resolve) => srv.close(() => resolve()));
		return this.getStatus();
	}
	pushTraffic(item) {
		const full = {
			...item,
			id: `gw-${(0, node_crypto.randomUUID)().slice(0, 8)}`,
			timestamp: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.totalRequests++;
		if (item.protocol === "mcp") this.mcpCalls++;
		this.recentTraffic = [full, ...this.recentTraffic].slice(0, 50);
		this.onTraffic?.(full);
	}
	pickCandidatesForModel(requestedModel) {
		const sites = this.db.listSites();
		const lots = this.db.listPurchaseLots();
		const groups = this.db.listGroups();
		const credentials = this.db.listApiKeys().filter((k) => k.enabled).map((k) => ({
			siteId: k.siteId,
			groupId: k.groupId,
			accountId: null,
			plainKey: this.db.getApiKeyPlain(k.id)?.plainKey ?? ""
		}));
		for (const account of this.db.v5.listAccounts({ ownerKind: "relay" })) {
			if (!account.enabled || account.authKind !== "api-key" || account.healthState !== "ready" && account.healthState !== "unknown") continue;
			credentials.push({
				siteId: account.ownerId,
				groupId: null,
				accountId: account.id,
				plainKey: this.db.v5.getAccountSecretPlain(account.id) ?? ""
			});
		}
		const candidates = [];
		const seenCredentials = /* @__PURE__ */ new Set();
		for (const credential of credentials) {
			const site = sites.find((s) => s.id === credential.siteId);
			const plain = credential.plainKey;
			if (!site || !site.baseUrl || !plain) continue;
			const fingerprint = `${site.id}\0${plain}`;
			if (seenCredentials.has(fingerprint)) continue;
			seenCredentials.add(fingerprint);
			const unit = computeSiteUnitPrice(site, lots);
			const mult = ((credential.groupId ? groups.find((g) => g.id === credential.groupId) : null) ?? groups.filter((g) => g.siteId === site.id && g.models.some((m) => m.toLowerCase() === requestedModel.toLowerCase())).sort((a, b) => a.multiplier - b.multiplier)[0])?.multiplier ?? 1;
			candidates.push({
				siteId: site.id,
				siteName: site.name,
				baseUrl: site.baseUrl,
				openaiBase: site.openaiBase,
				anthropicBase: site.anthropicBase,
				plainKey: plain,
				accountId: credential.accountId,
				effectiveCny: mult * unit.unitPriceCnyPerUsd,
				multiplier: mult,
				unitPriceCny: unit.unitPriceCnyPerUsd
			});
		}
		return candidates.sort((a, b) => a.effectiveCny - b.effectiveCny);
	}
	async handleRequest(req, res) {
		const method = req.method || "GET";
		const urlPath = (req.url || "/").split("?")[0];
		const ua = String(req.headers["user-agent"] || "local-client").slice(0, 32);
		const flags = this.flags;
		const corsStrict = flags.isEnabled("gatewayCorsStrict");
		const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
		const allowedOrigins = corsStrict ? this.allowedBrowserOrigins() : null;
		if (corsStrict) res[CORS_ORIGIN] = origin && allowedOrigins.has(origin) ? origin : null;
		if ((flags.isEnabled("gatewayHostGuard") || flags.isEnabled("gatewayAuth")) && !gatewaySecurity.isAllowedGatewayHost(req.headers.host, this.port)) {
			writeJson(res, 403, { error: { message: "Forbidden Host header" } });
			return;
		}
		if (corsStrict && origin && !allowedOrigins.has(origin)) {
			writeJson(res, 403, { error: { message: `Cross-origin request blocked: ${origin}` } });
			return;
		}
		if (method === "OPTIONS") {
			const headers = {
				"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
				"Access-Control-Allow-Headers": corsStrict ? "Content-Type, Authorization, x-api-key, x-goog-api-key, anthropic-version, anthropic-beta" : "Content-Type, Authorization"
			};
			if (!corsStrict) headers["Access-Control-Allow-Origin"] = "*";
			else if (origin) {
				headers["Access-Control-Allow-Origin"] = origin;
				headers["Vary"] = "Origin";
			}
			res.writeHead(204, headers);
			res.end();
			return;
		}
		if (flags.isEnabled("gatewayAuth") && !(method === "GET" && urlPath === "/health")) {
			// Auth before body read / routing / upstream. The legacy default
			// key is not a valid strong secret and is never auto-rotated:
			// protected routes refuse service until a strong key is set.
			const secret = String(this.db.getSetting("gatewayLocalKey", "")).trim();
			if (!secret || secret === "patter-local-key" || secret.length < 24) {
				writeJson(res, 503, { error: { message: "Patter gateway auth is enabled but no strong local key is configured (set gatewayLocalKey, >=24 chars)" } });
				return;
			}
			const verdict = gatewaySecurity.verifyGatewayRequestSecurity(req, this.port, [secret], corsStrict ? allowedOrigins : new Set(origin ? [origin] : []));
			if (!verdict.ok) {
				writeJson(res, verdict.statusCode || 401, { error: { message: verdict.error || "Unauthorized" } });
				return;
			}
		}
		if (urlPath === "/health") {
			if (flags.isEnabled("gatewayAuth")) {
				writeJson(res, 200, { status: "ok" });
				return;
			}
			writeJson(res, 200, {
				status: "ok",
				app: "Patter (淅语)",
				port: this.port,
				mcp: `http://127.0.0.1:${this.port}/mcp`,
				totalRequests: this.totalRequests
			});
			return;
		}
		if (urlPath === "/v1/models" && method === "GET") {
			const start = Date.now();
			const allModels = Array.from(/* @__PURE__ */ new Set([...this.db.listOfficialPrices().map((p) => p.model), ...this.db.listGroups().flatMap((g) => g.models)])).sort();
			this.pushTraffic({
				protocol: "models",
				clientHint: ua,
				modelOrTool: `${allModels.length} models`,
				routedSite: "Patter 本地目录",
				status: 200,
				latencyMs: Date.now() - start,
				costCny: 0
			});
			writeJson(res, 200, {
				object: "list",
				data: allModels.map((id) => ({
					id,
					object: "model",
					created: 0x67748580,
					owned_by: "patter-router"
				}))
			});
			return;
		}
		if (urlPath === "/mcp" && method === "POST") {
			await this.handleMcpRpc(req, res, ua);
			return;
		}
		if (method === "POST" && /^\/im\/webhook\/(feishu|wecom|telegram)$/.test(urlPath)) {
			if (!flags.isEnabled("imRemoteBridge") || !this.imWebhookHandler) {
				writeJson(res, 503, { ok: false, reason: "IM_DISABLED" });
				return;
			}
			let rawBody = "";
			try {
				const buf = await gatewaySecurity.readBoundedBody(req, 64 * 1024);
				rawBody = buf.toString("utf8");
			} catch (err) {
				writeJson(res, 413, { ok: false, reason: err instanceof Error ? err.message : "IM_BODY_TOO_LARGE" });
				return;
			}
			const provider = urlPath.split("/")[3];
			const parsedUrl = new URL(req.url || urlPath, `http://127.0.0.1:${this.port}`);
			const query = Object.fromEntries(parsedUrl.searchParams.entries());
			const result = await this.imWebhookHandler({ provider, headers: req.headers, query, rawBody });
			writeJson(res, result?.status || 200, result?.body ?? { ok: false });
			return;
		}
		if (method === "POST" && (urlPath === "/v1/chat/completions" || urlPath === "/v1/responses" || urlPath === "/v1/messages")) {
			await this.handleProxyPost(req, res, urlPath, ua);
			return;
		}
		writeJson(res, 404, { error: { message: `Patter gateway: unknown route ${method} ${urlPath}` } });
	}
	async handleProxyPost(req, res, urlPath, ua) {
		const start = Date.now();
		let rawBody;
		try {
			rawBody = await this.readRequestBody(req);
		} catch (err) {
			if (err instanceof gatewaySecurity.PayloadTooLargeError) {
				writeJson(res, 413, { error: { message: err.message } });
				return;
			}
			throw err;
		}
		let model = "gpt-6.2-astra";
		try {
			const parsed = JSON.parse(rawBody);
			if (parsed.model) model = parsed.model;
		} catch {
			writeJson(res, 400, { error: { message: "Invalid JSON request body" } });
			return;
		}
		const candidates = this.pickCandidatesForModel(model);
		const poolSettings = this.db.v5.getQuotaPoolSettings();
		if (candidates.length === 0) {
			this.pushTraffic({
				protocol: urlPath === "/v1/responses" ? "openai-responses" : urlPath === "/v1/messages" ? "anthropic" : "openai-chat",
				clientHint: ua,
				modelOrTool: model,
				routedSite: "无可用密钥",
				status: 503,
				latencyMs: Date.now() - start,
				costCny: 0
			});
			writeJson(res, 503, { error: { message: "Patter 本地网关尚未配置任何中转站 API Key，请在淅语「站点与 Key」添加至少一把 sk- 密钥。" } });
			return;
		}
		const primarySiteId = candidates[0].siteId;
		const maxRelayPrice = candidates[0].effectiveCny * (1 + poolSettings.maxPriceIncreasePercent / 100);
		const poolCandidates = candidates.filter((c, idx) => {
			if (idx === 0) return true;
			if (c.siteId === primarySiteId) return poolSettings.autoKeyFailover;
			return poolSettings.autoRelayFailover && c.effectiveCny <= maxRelayPrice + 1e-9;
		});
		const protocol = urlPath === "/v1/responses" ? "openai-responses" : urlPath === "/v1/messages" ? "anthropic" : "openai-chat";
		let effectiveCandidates = poolCandidates;
		if (this.flags.isEnabled("gatewayCircuitBreaker")) {
			// Exclude broken credentials BEFORE limiting attempts, so a
			// healthy later candidate is never hidden by the slice.
			effectiveCandidates = poolCandidates.filter((c) => this.circuitBreaker.isAvailable(gatewaySecurity.GatewayCircuitBreaker.credentialKey(c.siteId, c.accountId)));
			if (effectiveCandidates.length === 0) {
				// No unconditional fallback to broken credentials.
				this.pushTraffic({
					protocol,
					clientHint: ua,
					modelOrTool: model,
					routedSite: "全部凭据熔断中",
					status: 503,
					latencyMs: Date.now() - start,
					costCny: 0
				});
				writeJson(res, 503, { error: { message: "Patter gateway: all upstream credentials are circuit-broken, retry later" } });
				return;
			}
		}
		let lastStatus = 502;
		let lastErrorBody = "All upstream relays failed";
		effectiveCandidates = effectiveCandidates.slice(0, Math.max(1, poolSettings.maxAttempts));
		for (const ch of effectiveCandidates) {
			const targetUrl = urlPath === "/v1/messages" ? `${ch.anthropicBase}/v1/messages` : `${ch.openaiBase}${urlPath.replace(/^\/v1/, "")}`;
			const headers = { "Content-Type": "application/json" };
			if (this.flags.isEnabled("gatewayForwardHeaders")) {
				for (const [k, v] of Object.entries(gatewaySecurity.extractForwardedUpstreamHeaders(req.headers))) {
					if (!(k in headers)) headers[k] = v;
				}
			}
			if (urlPath === "/v1/messages") {
				headers["x-api-key"] = ch.plainKey;
				headers["anthropic-version"] = String(req.headers["anthropic-version"] || "2023-06-01");
			} else headers.Authorization = `Bearer ${ch.plainKey}`;
			let upstreamBody = rawBody;
			if (this.flags.isEnabled("gatewayStreamUsageInject") && urlPath === "/v1/chat/completions") {
				try {
					const parsedBody = JSON.parse(rawBody);
					gatewaySecurity.injectOpenAiStreamUsage(parsedBody);
					upstreamBody = JSON.stringify(parsedBody);
				} catch {}
			}
			const abortCtrl = new AbortController();
			const onClientClose = () => {
				if (!res.writableEnded) abortCtrl.abort();
			};
			req.once("close", onClientClose);
			try {
				const upstream = await this.fetchImpl(targetUrl, {
					method: "POST",
					headers,
					body: upstreamBody,
					signal: abortCtrl.signal,
					timeoutMs: 18e4
				});
				if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403 || upstream.status === 429 || upstream.status >= 500) {
					if (this.flags.isEnabled("gatewayCircuitBreaker")) this.circuitBreaker.recordFailure(gatewaySecurity.GatewayCircuitBreaker.credentialKey(ch.siteId, ch.accountId), upstream.status);
					req.removeListener("close", onClientClose);
					lastStatus = upstream.status;
					lastErrorBody = await upstream.text().catch(() => "");
					if (ch.accountId) {
						if (upstream.status === 401 || upstream.status === 403) this.db.v5.updateAccount(ch.accountId, { healthState: "auth_required" });
						else this.db.v5.markAccountCooldown(ch.accountId, poolSettings.cooldownSeconds, `网关上游 HTTP ${upstream.status}`);
					}
					continue;
				}
				const contentType = upstream.headers.get("content-type") || "application/json";
				const isSse = contentType.toLowerCase().includes("text/event-stream");
				res.writeHead(upstream.status, {
					"Content-Type": contentType,
					"X-Patter-Routed-Site": encodeURIComponent(ch.siteName),
					...typeof res[CORS_ORIGIN] === "string" && res[CORS_ORIGIN] ? {
						"Access-Control-Allow-Origin": res[CORS_ORIGIN],
						"Vary": "Origin"
					} : {},
					...isSse ? {
						"Cache-Control": "no-cache, no-transform",
						Connection: "keep-alive",
						"X-Accel-Buffering": "no"
					} : {}
				});
				const meter = this.flags.isEnabled("gatewayUsageMeter") ? new gatewaySecurity.SseUsageMeter() : null;
				const meterDecoder = meter ? new TextDecoder() : null;
				let meterJsonText = meter && !isSse ? "" : null;
				if (upstream.body) {
					const reader = upstream.body.getReader();
					try {
						while (true) {
							if (abortCtrl.signal.aborted || res.destroyed) {
								await reader.cancel().catch(() => void 0);
								break;
							}
							const { done, value } = await reader.read();
							if (done) break;
							if (meter) {
								try {
									const decoded = meterDecoder.decode(value, { stream: true });
									if (meterJsonText !== null && meterJsonText.length < 2 * 1024 * 1024) meterJsonText += decoded;
									else meter.feedChunk(decoded);
								} catch {}
							}
							if (!res.write(Buffer.from(value)) && !res.destroyed) await new Promise((resolve) => res.once("drain", resolve));
						}
					} finally {
						try {
							reader.releaseLock();
						} catch {}
					}
					if (!res.writableEnded) res.end();
				} else {
					const text = await upstream.text();
					if (meter) {
						try { meter.absorbJson(JSON.parse(text)); } catch {}
					}
					res.end(text);
				}
				if (meter && meterJsonText !== null) {
					try { meter.absorbJson(JSON.parse(meterJsonText)); } catch {}
				}
				const metered = meter ? meter.finish() : null;
				if (this.flags.isEnabled("gatewayCircuitBreaker") && upstream.ok) this.circuitBreaker.recordSuccess(gatewaySecurity.GatewayCircuitBreaker.credentialKey(ch.siteId, ch.accountId));
				req.removeListener("close", onClientClose);
				if (ch.accountId && upstream.ok) this.db.v5.updateAccount(ch.accountId, { healthState: "ready" });
				const latencyMs = Date.now() - start;
				this.pushTraffic({
					protocol,
					clientHint: ua,
					modelOrTool: model,
					routedSite: ch.siteName,
					status: upstream.status,
					latencyMs,
					costCny: 0
				});
				this.db.recordUsage({
					source: "gateway",
					siteId: ch.siteId,
					siteName: ch.siteName,
					model,
					promptTokens: metered?.hasRealUsage ? metered.promptTokens : 0,
					completionTokens: metered?.hasRealUsage ? metered.completionTokens : 0,
					costCny: 0,
					officialUsd: 0,
					latencyMs,
					ok: upstream.ok
				});
				return;
			} catch (err) {
				req.removeListener("close", onClientClose);
				if (abortCtrl.signal.aborted) {
					if (!res.writableEnded) res.end();
					return;
				}
				lastErrorBody = err instanceof Error ? err.message : String(err);
				if (this.flags.isEnabled("gatewayCircuitBreaker")) this.circuitBreaker.recordFailure(gatewaySecurity.GatewayCircuitBreaker.credentialKey(ch.siteId, ch.accountId), 0);
				if (ch.accountId) this.db.v5.markAccountCooldown(ch.accountId, poolSettings.cooldownSeconds, lastErrorBody);
			}
		}
		const latencyMs = Date.now() - start;
		this.pushTraffic({
			protocol,
			clientHint: ua,
			modelOrTool: model,
			routedSite: "全部中转失败",
			status: lastStatus,
			latencyMs,
			costCny: 0
		});
		writeJson(res, lastStatus, { error: { message: lastErrorBody.slice(0, 500) } });
	}
	/**
	* Real Streamable HTTP MCP JSON-RPC 2.0 endpoint for Antigravity (反重力).
	*/
	async handleMcpRpc(req, res, ua) {
		const start = Date.now();
		let raw;
		try {
			raw = await this.readRequestBody(req);
		} catch (err) {
			if (err instanceof gatewaySecurity.PayloadTooLargeError) {
				writeJson(res, 413, { error: { message: err.message } });
				return;
			}
			throw err;
		}
		let rpc;
		try {
			rpc = JSON.parse(raw);
		} catch {
			writeJson(res, 400, {
				jsonrpc: "2.0",
				id: null,
				error: {
					code: -32700,
					message: "Parse error"
				}
			});
			return;
		}
		const id = rpc.id ?? null;
		const method = rpc.method || "";
		if (method === "initialize") {
			writeJson(res, 200, {
				jsonrpc: "2.0",
				id,
				result: {
					protocolVersion: "2025-03-26",
					serverInfo: {
						name: "patter-mcp",
						version: "0.2.0"
					},
					capabilities: { tools: {} }
				}
			});
			return;
		}
		if (method === "notifications/initialized") {
			res.writeHead(202);
			res.end();
			return;
		}
		const toolsDef = [
			{
				name: "patter_get_balances",
				description: "查询 Patter（淅语）中所有中转站余额、买入单价和折合人民币金额",
				inputSchema: {
					type: "object",
					properties: {}
				}
			},
			{
				name: "patter_compare_model_price",
				description: "横向对比指定 AI 模型在各中转站的真实人民币单价（已乘以分组倍率与实付汇率）",
				inputSchema: {
					type: "object",
					properties: { model: {
						type: "string",
						description: "模型名，例如 gpt-6.2-astra、claude-opus-5-5、deepseek-v4.1-flash"
					} },
					required: ["model"]
				}
			},
			{
				name: "patter_get_smart_recipe",
				description: "获取 Patter 基于全库价格计算的「今日最优多 Agent 分工省钱配方」",
				inputSchema: {
					type: "object",
					properties: {}
				}
			},
			{
				name: "patter_list_sites",
				description: "列出当前已登记的所有中转站及其接口地址、并发限制与健康探测状态",
				inputSchema: {
					type: "object",
					properties: {}
				}
			}
		];
		if (method === "tools/list") {
			this.pushTraffic({
				protocol: "mcp",
				clientHint: ua,
				modelOrTool: "mcp:tools/list",
				routedSite: "Patter MCP",
				status: 200,
				latencyMs: Date.now() - start,
				costCny: 0
			});
			writeJson(res, 200, {
				jsonrpc: "2.0",
				id,
				result: { tools: toolsDef }
			});
			return;
		}
		if (method === "tools/call") {
			const toolName = String(rpc.params?.name || "");
			const args = rpc.params?.arguments || {};
			let text = "";
			if (toolName === "patter_get_balances") {
				const sites = this.db.listSites();
				const lots = this.db.listPurchaseLots();
				text = `Patter 中转站余额汇总：\n${sites.map((s) => {
					const u = computeSiteUnitPrice(s, lots);
					return `- ${s.name}: 余额 ${formatUsd(s.balanceUsd)} (折合 ${formatCny(u.estimatedBalanceCny, 2)}) | 单价 ${formatCny(u.unitPriceCnyPerUsd, 4)}/$`;
				}).join("\n")}`;
			} else if (toolName === "patter_compare_model_price") {
				const q = String(args.model || "").trim().toLowerCase();
				const rows = buildComparisonRows({
					sites: this.db.listSites(),
					lots: this.db.listPurchaseLots(),
					groups: this.db.listGroups(),
					officialPrices: this.db.listOfficialPrices()
				}).filter((r) => r.model.toLowerCase().includes(q));
				if (rows.length === 0) text = `价格库中暂未找到包含 "${args.model}" 的渠道。`;
				else {
					const lines = rows.slice(0, 8).map((r, i) => `${i + 1}. ${r.siteName} · ${r.groupName} (${r.multiplier}x) → ${formatCny(r.effectiveCnyPerOfficialUsd, 4)}/官方$${r.isCheapestForModel ? " [最省钱]" : ""} [${r.qualityTags.join("/") || "常规"}]`);
					text = `模型 "${args.model}" 跨站真实人民币比价：\n${lines.join("\n")}`;
				}
			} else if (toolName === "patter_get_smart_recipe") text = "Patter 今日最优多 Agent 省钱配方：\n" + buildSmartStackRecipe({
				sites: this.db.listSites(),
				lots: this.db.listPurchaseLots(),
				groups: this.db.listGroups(),
				officialPrices: this.db.listOfficialPrices(),
				hasLocalAntigravity: true
			}).map((r) => `- ${r.slotTitle}: ${r.siteName} · ${r.groupName} (${r.model}) → ${r.effectiveCnyPerOfficialUsd === 0 ? "¥0（本机配额）" : `${formatCny(r.effectiveCnyPerOfficialUsd, 3)}/官方$`}`).join("\n");
			else if (toolName === "patter_list_sites") text = this.db.listSites().map((s) => `- ${s.name} (${s.panelKind}) | ${s.baseUrl || "仅比价"} | 并发 ${s.userConcurrency} | 审计风险: ${s.hasInputAudit ? "有" : "无"}`).join("\n");
			else {
				writeJson(res, 200, {
					jsonrpc: "2.0",
					id,
					error: {
						code: -32601,
						message: `Unknown MCP tool: ${toolName}`
					}
				});
				return;
			}
			this.pushTraffic({
				protocol: "mcp",
				clientHint: ua,
				modelOrTool: `mcp:${toolName}`,
				routedSite: "Patter MCP",
				status: 200,
				latencyMs: Date.now() - start,
				costCny: 0
			});
			writeJson(res, 200, {
				jsonrpc: "2.0",
				id,
				result: { content: [{
					type: "text",
					text
				}] }
			});
			return;
		}
		writeJson(res, 200, {
			jsonrpc: "2.0",
			id,
			error: {
				code: -32601,
				message: `Unsupported MCP method: ${method}`
			}
		});
	}
};
module.exports = { readBody, writeJson, LocalGatewayServer };
