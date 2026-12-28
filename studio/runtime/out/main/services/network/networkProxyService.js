// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/network/networkProxyService.ts
// Stage 1+2 (PR-4): private-host proxy bypass + SSE idle watchdog (flagged).
const networkTransport = require("../../../stage12/main/services/resilientNetworkTransport.js");
const { disabledFeatureFlags } = require("../../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/network/networkProxyService.ts
var DEFAULT_BYPASS_RULES = "localhost,127.0.0.1,[::1],<local>";
/**
* 校验并标准化代理主机与端口，阻止代理规则字符串注入。
*/
function validateProxyProfile(profile) {
	if (profile.kind === "direct" || profile.kind === "system") return { kind: profile.kind };
	const host = (profile.host || "").trim();
	if (!host || /[\s;,/\\@'"<>]/.test(host) || host.length > 255) throw new Error(`代理主机地址不合法：${host || "(空)"}`);
	const port = Number(profile.port);
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`代理端口必须在 1-65535 之间：${String(profile.port)}`);
	return {
		kind: profile.kind,
		host,
		port,
		bypassLocal: profile.bypassLocal !== false
	};
}
/**
* 将 ProxyProfile 映射为 Electron session.setProxy 所需的 ProxyConfig。
*/
function toElectronProxyConfig(profile) {
	const valid = validateProxyProfile(profile);
	if (valid.kind === "direct") return { mode: "direct" };
	if (valid.kind === "system") return { mode: "system" };
	return {
		mode: "fixed_servers",
		proxyRules: `${valid.kind === "socks5" ? "socks5" : valid.kind}://${valid.host}:${valid.port}`,
		proxyBypassRules: valid.bypassLocal !== false ? DEFAULT_BYPASS_RULES : void 0
	};
}
function formatProxyProfileLabel(profile) {
	if (profile.kind === "direct") return "直连（Direct）";
	if (profile.kind === "system") return "系统代理（System）";
	return `${profile.kind.toUpperCase()} ${profile.host}:${profile.port}`;
}
/**
* SSRF / 私有地址防护：仅允许公共 HTTP(S) URL，禁止回环、内网、链路本地与非 HTTP 协议。
*/
function isSafePublicHttpUrl(rawUrl) {
	let url;
	try {
		url = new URL(rawUrl.trim());
	} catch {
		return {
			ok: false,
			reason: "URL 格式无效"
		};
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return {
		ok: false,
		reason: `禁止非 HTTP(S) 协议：${url.protocol}`
	};
	const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (!host) return {
		ok: false,
		reason: "缺少主机名"
	};
	if (host === "localhost" || host === "0.0.0.0" || host === "::" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return {
		ok: false,
		reason: `禁止访问本机或内网域名：${host}`
	};
	const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (ipv4Match) {
		const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
		if (a === 127 || a === 10 || a === 0 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 169 && b === 254 || a === 100 && b >= 64 && b <= 127) return {
			ok: false,
			reason: `禁止访问私有/回环 IPv4 地址：${host}`
		};
	}
	if (host.includes(":")) {
		if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host === "::1") return {
			ok: false,
			reason: `禁止访问私有/链路本地 IPv6 地址：${host}`
		};
	}
	return {
		ok: true,
		url
	};
}
function tryLoadElectronSession() {
	try {
		return require("electron")?.session ?? null;
	} catch {
		return null;
	}
}
var NetworkProxyService = class {
	db;
	managedSessions = /* @__PURE__ */ new Set();
	netSession = null;
	listeners = /* @__PURE__ */ new Set();
	fallbackFetch;
	gatewayPortProvider;
	flags = disabledFeatureFlags();
	constructor(db, options) {
		this.db = db;
		this.fallbackFetch = options?.fetchImpl ?? ((url, init) => fetch(url, init));
		this.gatewayPortProvider = options?.gatewayPortProvider ?? (() => Number(this.db.getSetting("gatewayPort", "8787")) || 8787);
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	onChange(cb) {
		this.listeners.add(cb);
		return () => this.listeners.delete(cb);
	}
	emitChange(settings) {
		for (const cb of this.listeners) try {
			cb(settings);
		} catch {}
	}
	/**
	* 在 Electron app.whenReady() 后调用，将已保存的全局代理应用到 defaultSession 和专用网络分区。
	*/
	async initialize() {
		const settings = this.db.v3.getNetworkSettings();
		const electronSession = tryLoadElectronSession();
		if (electronSession) try {
			this.managedSessions.add(electronSession.defaultSession);
			this.netSession = electronSession.fromPartition("persist:patter-net");
			this.managedSessions.add(this.netSession);
			await this.applyToManagedSessions(settings.activeProfile);
		} catch {}
		return settings;
	}
	/**
	* 为中转站隔离登录窗口的 partition session 注册并同步当前全局代理。
	*/
	async registerSession(ses) {
		this.managedSessions.add(ses);
		const settings = this.db.v3.getNetworkSettings();
		await ses.setProxy(toElectronProxyConfig(settings.activeProfile));
	}
	async applyToManagedSessions(profile) {
		const cfg = toElectronProxyConfig(profile);
		const tasks = [];
		for (const ses of this.managedSessions) tasks.push(ses.setProxy(cfg).catch(() => {}));
		await Promise.all(tasks);
	}
	getSettings() {
		return this.db.v3.getNetworkSettings();
	}
	async applyProfile(rawProfile) {
		const validated = validateProxyProfile(rawProfile);
		await this.applyToManagedSessions(validated);
		const saved = this.db.v3.saveNetworkSettings({ activeProfile: validated });
		this.emitChange(saved);
		return saved;
	}
	updateOptions(patch) {
		const saved = this.db.v3.saveNetworkSettings(patch);
		this.emitChange(saved);
		return saved;
	}
	/**
	* 统一网络出口：
	* - 在 Electron 运行时中优先通过 `this.netSession.fetch`（遵循全局代理 HTTP/HTTPS/SOCKS5/System/Direct）。
	* - 代理失败时**绝不静默降级直连**，避免暴露用户真实出口或产生假阳性。
	* - 若未处于 Electron 运行时（如 Vitest），使用注入的 fetchImpl。
	*/
	async fetch(url, init = {}) {
		const settings = this.db.v3.getNetworkSettings();
		const timeoutMs = init.timeoutMs ?? settings.requestTimeoutMs;
		const controller = new AbortController();
		const externalSignal = init.signal;
		const onExternalAbort = () => controller.abort();
		if (externalSignal) {
			if (externalSignal.aborted) controller.abort();
			else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
		}
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		const cleanInit = {
			...init,
			signal: controller.signal
		};
		delete cleanInit.timeoutMs;
		delete cleanInit.bypassProxy;
		try {
			let isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/|$)/i.test(url);
			if (!isLocal && this.flags.isEnabled("proxyBypassPrivate")) {
				// PR-4: private/.local/.lan hosts bypass the proxy only when
				// explicitly enabled; proxy failure still never falls back
				// to a silent direct connection for other hosts.
				isLocal = networkTransport.shouldBypassProxy(url, "inherit");
			}
			const doFetch = () => !init.bypassProxy && !isLocal && this.netSession && typeof this.netSession.fetch === "function" ? this.netSession.fetch(url, cleanInit) : this.fallbackFetch(url, cleanInit);
			const res = await doFetch();
			clearTimeout(timer);
			// Keep the external-abort chain alive until the body is fully
			// consumed/cancelled (P1-06), not just until headers arrive.
			const releaseAbort = () => {
				if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
			};
			if (!res.body) {
				releaseAbort();
				return res;
			}
			let body = res.body;
			if (this.flags.isEnabled("sseIdleWatchdog") && (res.headers.get("content-type") || "").toLowerCase().includes("text/event-stream")) {
				const idleMs = Math.max(35e3, settings.requestTimeoutMs || 0);
				body = networkTransport.wrapStreamWithIdleWatchdog(body, idleMs, () => controller.abort());
			}
			const reader = body.getReader();
			const tracked = new ReadableStream({
				async pull(streamController) {
					try {
						const { done, value } = await reader.read();
						if (done) {
							releaseAbort();
							streamController.close();
						} else streamController.enqueue(value);
					} catch (err) {
						releaseAbort();
						streamController.error(err);
					}
				},
				async cancel(reason) {
					releaseAbort();
					try { await reader.cancel(reason); } catch {}
				}
			});
			return new Response(tracked, { status: res.status, statusText: res.statusText, headers: res.headers });
		} catch (err) {
			clearTimeout(timer);
			if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
			throw err;
		}
	}
	async probeTarget(target, overrideProfile) {
		const settings = this.db.v3.getNetworkSettings();
		const activeProfile = overrideProfile ? validateProxyProfile(overrideProfile) : settings.activeProfile;
		const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
		const start = Date.now();
		let proxyResolved = target.isLocal ? "DIRECT (local)" : formatProxyProfileLabel(activeProfile);
		let testSes = null;
		if (!target.isLocal && overrideProfile) {
			const electronSession = tryLoadElectronSession();
			if (electronSession) {
				testSes = electronSession.fromPartition("patter-proxy-probe");
				await testSes.setProxy(toElectronProxyConfig(activeProfile));
				try {
					proxyResolved = await testSes.resolveProxy(target.url) || proxyResolved;
				} catch {}
			}
		} else if (!target.isLocal && this.netSession) try {
			proxyResolved = await this.netSession.resolveProxy(target.url) || proxyResolved;
		} catch {}
		try {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), Math.min(settings.connectTimeoutMs, 1e4));
			let res;
			try {
				const headers = {
					"User-Agent": "Patter-Desktop/3.0",
					...target.headers ?? {}
				};
				if (testSes && typeof testSes.fetch === "function") res = await testSes.fetch(target.url, {
					method: "GET",
					headers,
					signal: controller.signal
				});
				else res = await this.fetch(target.url, {
					method: "GET",
					headers,
					signal: controller.signal,
					bypassProxy: target.isLocal,
					timeoutMs: Math.min(settings.connectTimeoutMs, 1e4)
				});
			} finally {
				clearTimeout(timer);
			}
			const latencyMs = Date.now() - start;
			if (res.status === 401 || res.status === 403) return {
				targetId: target.targetId,
				label: target.label,
				url: target.url,
				status: "auth_required",
				httpStatus: res.status,
				latencyMs,
				proxyResolved,
				message: `网络可达（HTTP ${res.status}），需要登录态或 API Token`,
				checkedAt
			};
			if (res.ok || res.status >= 200 && res.status < 400) return {
				targetId: target.targetId,
				label: target.label,
				url: target.url,
				status: "connected",
				httpStatus: res.status,
				latencyMs,
				proxyResolved,
				message: `连通正常 · HTTP ${res.status}（${latencyMs} ms）`,
				checkedAt
			};
			return {
				targetId: target.targetId,
				label: target.label,
				url: target.url,
				status: "unreachable",
				httpStatus: res.status,
				latencyMs,
				proxyResolved,
				message: `服务端返回 HTTP ${res.status}（${latencyMs} ms）`,
				checkedAt
			};
		} catch (err) {
			const latencyMs = Date.now() - start;
			const rawMsg = err instanceof Error ? err.message : String(err);
			const friendly = rawMsg.includes("abort") || rawMsg.includes("AbortError") ? `连接超时（>${Math.min(settings.connectTimeoutMs, 1e4)} ms）` : rawMsg;
			return {
				targetId: target.targetId,
				label: target.label,
				url: target.url,
				status: "unreachable",
				httpStatus: null,
				latencyMs,
				proxyResolved,
				message: `无法连接：${friendly}`,
				checkedAt
			};
		}
	}
	buildDiagnosticTargets() {
		const targets = [];
		const ghToken = this.db.v3.getGitHubTokenPlain();
		targets.push({
			targetId: "github",
			label: "GitHub API（SkillHub 收集器）",
			url: "https://api.github.com/rate_limit",
			headers: ghToken ? {
				Authorization: `Bearer ${ghToken}`,
				Accept: "application/vnd.github+json"
			} : { Accept: "application/vnd.github+json" }
		});
		for (const site of this.db.listSites()) {
			if (!site.baseUrl) continue;
			targets.push({
				targetId: `site:${site.id}`,
				label: `中转站 · ${site.name}`,
				url: `${site.baseUrl}/health`
			});
		}
		targets.push({
			targetId: "web_search",
			label: "全网联网检索入口",
			url: "https://html.duckduckgo.com/html/?q=patter"
		});
		const port = this.gatewayPortProvider();
		targets.push({
			targetId: "local_gateway",
			label: `本地网关（127.0.0.1:${port}）`,
			url: `http://127.0.0.1:${port}/health`,
			isLocal: true
		});
		return targets;
	}
	async testOne(targetId, overrideProfile) {
		const found = this.buildDiagnosticTargets().find((t) => t.targetId === targetId);
		if (!found) return {
			targetId,
			label: targetId,
			url: "",
			status: "unconfigured",
			httpStatus: null,
			latencyMs: 0,
			proxyResolved: "N/A",
			message: "未找到对应检测目标",
			checkedAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		return this.probeTarget(found, overrideProfile);
	}
	async testAll(overrideProfile) {
		const targets = this.buildDiagnosticTargets();
		return Promise.all(targets.map((t) => this.probeTarget(t, overrideProfile)));
	}
};
module.exports = { DEFAULT_BYPASS_RULES, validateProxyProfile, toElectronProxyConfig, formatProxyProfileLabel, isSafePublicHttpUrl, tryLoadElectronSession, NetworkProxyService };
