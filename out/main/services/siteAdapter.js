// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/siteAdapter.ts
let electron = require("electron");
// Stage 1+2 (PR-3/PR-4): exact-origin login capture, optional login-window
// hardening, site error classification, relay admin headers (flagged).
const electronGuard = require("../../stage12/main/security/electronRuntimeGuard.js");
const networkTransport = require("../../stage12/main/services/resilientNetworkTransport.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
// src/main/services/siteAdapter.ts
function inferVendor(raw) {
	const lower = raw.toLowerCase();
	if (lower.includes("openai") || lower.includes("gpt") || lower.includes("codex")) return "openai";
	if (lower.includes("anthropic") || lower.includes("claude")) return "anthropic";
	if (lower.includes("gemini") || lower.includes("google")) return "google";
	if (lower.includes("deepseek")) return "deepseek";
	if (lower.includes("grok")) return "grok";
	if (lower.includes("qwen") || lower.includes("glm") || lower.includes("kimi") || lower.includes("国产")) return "domestic";
	return "other";
}
var SiteService = class {
	db;
	network;
	loginWindows = /* @__PURE__ */ new Map();
	flags = disabledFeatureFlags();
	constructor(db, network) {
		this.db = db;
		this.network = network;
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	async fetchJsonWithTimeout(url, init = {}, timeoutMs = 12e3) {
		const res = this.network ? await this.network.fetch(url, {
			...init,
			timeoutMs
		}) : await (async () => {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			try {
				return await fetch(url, {
					...init,
					signal: controller.signal
				});
			} finally {
				clearTimeout(timer);
			}
		})();
		const text = await res.text();
		let data = null;
		try {
			data = text ? JSON.parse(text) : null;
		} catch {
			data = text;
		}
		return {
			status: res.status,
			ok: res.ok,
			data,
			headers: res.headers,
			text: text.slice(0, 512)
		};
	}
	async probeSite(siteId) {
		const site = this.db.getSite(siteId);
		if (!site) throw new Error("站点不存在");
		if (!site.baseUrl) return {
			siteId,
			ok: false,
			detectedPanel: "catalog-only",
			latencyMs: 0,
			message: "未填域名（仅比价记录）"
		};
		const start = Date.now();
		let detectedPanel = site.panelKind;
		let healthPayload;
		let publicSettings;
		try {
			const [healthRes, publicRes] = await Promise.all([this.fetchJsonWithTimeout(`${site.baseUrl}/health`).catch(() => null), this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/settings/public`).catch(() => null)]);
			const latencyMs = Date.now() - start;
			if (healthRes?.ok && typeof healthRes.data === "object" && healthRes.data !== null) healthPayload = healthRes.data;
			if (publicRes?.ok && typeof publicRes.data === "object" && publicRes.data !== null) {
				publicSettings = publicRes.data;
				detectedPanel = "sub2api";
			}
			if (detectedPanel !== "sub2api") {
				const statusRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/api/status`).catch(() => null);
				if (statusRes?.ok && typeof statusRes.data === "object" && statusRes.data !== null) {
					detectedPanel = "new-api";
					publicSettings = statusRes.data;
				}
			}
			const ok = Boolean(healthRes?.ok || publicRes?.ok || detectedPanel === "new-api");
			const version = (publicSettings?.data)?.version ?? publicSettings?.version ?? "";
			const speedWord = latencyMs < 600 ? "极速" : latencyMs < 1500 ? "畅通" : "稳定";
			let message = ok ? `连通正常 · ${speedWord} · ${detectedPanel}${version ? ` v${version}` : ""}` : `未响应预期面板接口（HTTP ${healthRes?.status ?? publicRes?.status ?? "超时"}）`;
			if (!ok) {
				const probeRes = healthRes ?? publicRes;
				if (probeRes?.headers) {
					const kind = networkTransport.classifySiteHttpError(probeRes.status, probeRes.headers, probeRes.text || "");
					if (kind !== "OTHER") message += ` [${kind}]`;
				}
			}
			this.db.updateSite(siteId, {
				panelKind: detectedPanel,
				lastProbeOk: ok,
				lastProbeLatencyMs: latencyMs,
				lastProbeMessage: message
			});
			return {
				siteId,
				ok,
				detectedPanel,
				latencyMs,
				healthPayload,
				publicSettings,
				message
			};
		} catch (err) {
			const latencyMs = Date.now() - start;
			const message = `探测失败：${err instanceof Error ? err.message : String(err)}`;
			this.db.updateSite(siteId, {
				lastProbeOk: false,
				lastProbeLatencyMs: latencyMs,
				lastProbeMessage: message
			});
			return {
				siteId,
				ok: false,
				detectedPanel,
				latencyMs,
				message
			};
		}
	}
	openLoginWindow(siteId) {
		const site = this.db.getSite(siteId);
		if (!site || !site.baseUrl) throw new Error("站点未配置有效地址");
		const existing = this.loginWindows.get(siteId);
		if (existing && !existing.isDestroyed()) {
			existing.focus();
			return { opened: true };
		}
		const partition = `persist:site-${siteId}`;
		const siteSession = electron.session.fromPartition(partition);
		if (this.network) this.network.registerSession(siteSession);
		const win = new electron.BrowserWindow({
			width: 1120,
			height: 760,
			title: `登录 ${site.name} — Patter 淅语（隔离会话窗口）`,
			backgroundColor: "#0E1318",
			autoHideMenuBar: true,
			webPreferences: {
				partition,
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true
			}
		});
		if (this.flags.isEnabled("hardenThirdPartyLoginWindow")) {
			electronGuard.hardenThirdPartyLoginWindow(win, siteSession, site.baseUrl, { partition });
		}
		win.loadURL(`${site.baseUrl}/dashboard`);
		const tryCaptureToken = async () => {
			if (win.isDestroyed()) return;
			try {
				// Exact-origin check (always on): the v5 startsWith(origin)
				// test could be bypassed by a look-alike host prefix.
				if (!electronGuard.isSameOriginExact(win.webContents.getURL(), site.baseUrl)) return;
				const token = await win.webContents.executeJavaScript(`
          (() => {
            const keys = ['auth_token', 'token', 'access_token', 'sub2api_token', 'jwt'];
            for (const k of keys) {
              const v = localStorage.getItem(k);
              if (v && v.length > 16) return v;
            }
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              const v = localStorage.getItem(k);
              if (v && /^eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/.test(v)) return v;
            }
            return null;
          })()
        `);
				if (token && !win.isDestroyed() && electronGuard.isSameOriginExact(win.webContents.getURL(), site.baseUrl)) this.db.saveSiteSession(siteId, token);
			} catch {}
		};
		win.webContents.on("did-navigate", tryCaptureToken);
		win.webContents.on("did-navigate-in-page", tryCaptureToken);
		win.on("closed", () => {
			this.loginWindows.delete(siteId);
		});
		this.loginWindows.set(siteId, win);
		return { opened: true };
	}
	async syncFromSession(siteId) {
		const site = this.db.getSite(siteId);
		if (!site || !site.baseUrl) return {
			siteId,
			ok: false,
			balanceUsd: null,
			userConcurrency: null,
			syncedGroups: 0,
			message: "站点地址无效"
		};
		const win = this.loginWindows.get(siteId);
		if (win && !win.isDestroyed()) try {
			if (electronGuard.isSameOriginExact(win.webContents.getURL(), site.baseUrl)) {
				const freshToken = await win.webContents.executeJavaScript(`
            (() => {
              const keys = ['auth_token', 'token', 'access_token', 'sub2api_token', 'jwt'];
              for (const k of keys) {
                const v = localStorage.getItem(k);
                if (v && v.length > 16) return v;
              }
              for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k);
                if (v && /^eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/.test(v)) return v;
              }
              return null;
            })()
          `);
				if (freshToken && !win.isDestroyed() && electronGuard.isSameOriginExact(win.webContents.getURL(), site.baseUrl)) this.db.saveSiteSession(siteId, freshToken);
			}
		} catch {}
		const token = this.db.getSiteSessionPlain(siteId);
		const partition = `persist:site-${siteId}`;
		const cookieHeader = (await electron.session.fromPartition(partition).cookies.get({ url: site.baseUrl })).map((c) => `${c.name}=${c.value}`).join("; ");
		if (!token && !cookieHeader) {
			// Key-only fallback: when user configured an API key without browser login,
			// probe standard relay key-billing endpoints on the site's own origin without
			// ever overwriting an existing balance with 0 on unsupported relays.
			const siteKeys = (this.db.listApiKeys?.() ?? []).filter((k) => k.siteId === siteId && k.enabled);
			const firstKey = siteKeys[0] ? this.db.getApiKeyPlain?.(siteKeys[0].id)?.plainKey : null;
			if (firstKey) {
				const keyHeaders = { Accept: "application/json", Authorization: `Bearer ${firstKey}` };
				try {
					const subRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/v1/dashboard/billing/subscription`, { headers: keyHeaders }, 8e3).catch(() => null);
					const hardLimit = Number(subRes?.data?.hard_limit_usd ?? subRes?.data?.system_hard_limit_usd ?? NaN);
					if (subRes?.ok && Number.isFinite(hardLimit) && hardLimit >= 0) {
						let remaining = hardLimit;
						const today = new Date();
						const startD = new Date(today.getTime() - 99 * 86400e3);
						const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
						const useRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/v1/dashboard/billing/usage?start_date=${fmt(startD)}&end_date=${fmt(today)}`, { headers: keyHeaders }, 8e3).catch(() => null);
						const totalUsageCents = Number(useRes?.data?.total_usage ?? NaN);
						if (useRes?.ok && Number.isFinite(totalUsageCents) && totalUsageCents >= 0) {
							remaining = Math.max(0, Number((hardLimit - totalUsageCents / 100).toFixed(4)));
						}
						this.db.updateSite(siteId, { balanceUsd: remaining, balanceUpdatedAt: new Date().toISOString() });
						return {
							siteId,
							ok: true,
							balanceUsd: remaining,
							userConcurrency: site.userConcurrency,
							syncedGroups: 0,
							message: `已通过 API Key 同步剩余额度 $${remaining.toFixed(2)}`
						};
					}
				} catch {}
			}
			return {
				siteId,
				ok: false,
				balanceUsd: site.balanceUsd ?? null,
				userConcurrency: null,
				syncedGroups: 0,
				message: firstKey
					? "该中转站暂未开放 Key 级余额查询，请点击「登录同步」或在司库额度池「手工校准」"
					: "尚未检测到登录态或 API 密钥，请先登录站点或填入密钥"
			};
		}
		const headers = { Accept: "application/json" };
		if (token) headers.Authorization = `Bearer ${token}`;
		if (cookieHeader) headers.Cookie = cookieHeader;
		let balanceUsd = null;
		let userConcurrency = null;
		let syncedGroups = 0;
		let syncedSubs = 0;
		try {
			const meRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/auth/me`, { headers });
			if (meRes.ok && typeof meRes.data === "object" && meRes.data !== null) {
				const root = meRes.data;
				const payload = root.data ?? root;
				if (typeof payload.balance === "number") balanceUsd = payload.balance;
				if (typeof payload.concurrency === "number") userConcurrency = payload.concurrency;
			}
			if (this.flags.isEnabled("relayAdminHeaders") && token && (site.panelKind === "new-api" || site.panelKind === "one-api")) {
				const mePayload = meRes?.ok ? (meRes.data?.data ?? meRes.data) : null;
				const uid = mePayload?.id ?? mePayload?.user_id;
				if (uid !== undefined && uid !== null && String(uid).trim()) Object.assign(headers, networkTransport.buildRelayAdminHeaders(token, uid));
			}
			const grpRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/groups/available`, { headers }).catch(() => null);
			if (grpRes?.ok && typeof grpRes.data === "object" && grpRes.data !== null) {
				const root = grpRes.data;
				const list = Array.isArray(root.data) ? root.data : Array.isArray(root) ? root : [];
				for (const item of list) {
					const groupName = String(item.name || item.display_name || "").trim();
					if (!groupName) continue;
					const multiplier = Number(item.rate_multiplier ?? item.multiplier ?? 1);
					const platform = String(item.platform || item.vendor || groupName);
					const desc = String(item.description || "");
					const tags = [];
					if (desc.includes("官") || groupName.includes("官")) tags.push("官Key");
					if (desc.includes("不降智") || groupName.includes("不降智")) tags.push("不降智");
					if (desc.includes("0注入") || groupName.includes("0注入")) tags.push("0注入");
					if (desc.includes("逆向") || groupName.includes("逆向")) tags.push("逆向");
					if (desc.includes("福利") || groupName.includes("福利")) tags.push("福利");
					const models = Array.isArray(item.models) ? item.models.map(String) : [];
					const stableId = `sync-${siteId}-${groupName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, "-").slice(0, 32)}`;
					this.db.upsertGroup({
						id: stableId,
						siteId,
						groupName,
						vendor: inferVendor(platform),
						multiplier: Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1,
						billingMode: "token",
						perImageUsd: null,
						qualityTags: tags,
						models,
						notes: desc
					});
					syncedGroups++;
				}
			}
			const subRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/subscriptions`, { headers }).catch(() => null) ?? await this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/user/subscriptions`, { headers }).catch(() => null);
			if (subRes?.ok && typeof subRes.data === "object" && subRes.data !== null) {
				const root = subRes.data;
				const items = Array.isArray(root.data) ? root.data : Array.isArray(root.data?.items) ? root.data.items : Array.isArray(root) ? root : [];
				for (const item of items) {
					const planName = String(item.name || item.plan_name || item.group_name || "").trim();
					if (!planName) continue;
					const statusRaw = String(item.status || "active").toLowerCase();
					const status = statusRaw.includes("expir") ? "expired" : statusRaw.includes("exhaust") || statusRaw.includes("used") ? "exhausted" : "active";
					const subId = `sync-sub-${siteId}-${String(item.id ?? planName).replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, "-").slice(0, 28)}`;
					this.db.v3.upsertSubscription({
						id: subId,
						siteId,
						planName,
						status,
						quotaUsd: typeof item.quota_usd === "number" ? item.quota_usd : typeof item.limit_usd === "number" ? item.limit_usd : null,
						remainingUsd: typeof item.remaining_usd === "number" ? item.remaining_usd : typeof item.balance_usd === "number" ? item.balance_usd : null,
						expiresAt: item.expires_at ? String(item.expires_at) : null
					});
					syncedSubs++;
				}
			}
			const discoveredKeys = [];
			const keysRes = await this.fetchJsonWithTimeout(`${site.baseUrl}/api/v1/keys`, { headers }).catch(() => null) ?? await this.fetchJsonWithTimeout(`${site.baseUrl}/api/token/?p=0&size=20`, { headers }).catch(() => null);
			if (keysRes?.ok && typeof keysRes.data === "object" && keysRes.data !== null) {
				const root = keysRes.data;
				const rawList = Array.isArray(root.data) ? root.data : Array.isArray(root.data?.items) ? root.data.items : Array.isArray(root) ? root : [];
				for (const item of rawList.slice(0, 12)) {
					const name = String(item.name || item.label || "未命名密钥").trim();
					const rawKey = String(item.key || item.key_prefix || item.masked_key || "");
					const mask = rawKey.length >= 8 ? `${rawKey.slice(0, 5)}…${rawKey.slice(-4)}` : rawKey ? `${rawKey}…` : "sk-****";
					discoveredKeys.push({
						name,
						keyMask: mask,
						groupName: item.group_name ? String(item.group_name) : item.group ? String(item.group) : null,
						status: String(item.status ?? "active")
					});
				}
			}
			if (balanceUsd !== null || userConcurrency !== null) this.db.updateSite(siteId, {
				balanceUsd: balanceUsd ?? site.balanceUsd,
				balanceUpdatedAt: (/* @__PURE__ */ new Date()).toISOString(),
				userConcurrency: userConcurrency ?? site.userConcurrency
			});
			if (balanceUsd === null && syncedGroups === 0 && syncedSubs === 0) return {
				siteId,
				ok: false,
				balanceUsd: null,
				userConcurrency: null,
				syncedGroups: 0,
				discoveredKeys,
				message: `登录态可能已过期（/api/v1/auth/me 返回 HTTP ${meRes.status}），请重新在登录窗口登录`
			};
			const keyHint = discoveredKeys.length > 0 ? `，发现面板密钥 ${discoveredKeys.length} 把（可一键粘贴绑定）` : "";
			return {
				siteId,
				ok: true,
				balanceUsd,
				userConcurrency,
				syncedGroups,
				discoveredKeys,
				message: `同步完成：余额 ${balanceUsd !== null ? `$${balanceUsd.toFixed(2)}` : "未返回"}，分组 ${syncedGroups} 个${syncedSubs ? `，订阅 ${syncedSubs} 项` : ""}${keyHint}`
			};
		} catch (err) {
			return {
				siteId,
				ok: false,
				balanceUsd: null,
				userConcurrency: null,
				syncedGroups: 0,
				message: `同步失败：${err instanceof Error ? err.message : String(err)}`
			};
		}
	}
	async clearSession(siteId) {
		this.db.saveSiteSession(siteId, null);
		const partition = `persist:site-${siteId}`;
		await electron.session.fromPartition(partition).clearStorageData();
	}
	async testKeyModels(keyId) {
		const found = this.db.getApiKeyPlain(keyId);
		if (!found) throw new Error("密钥不存在");
		const site = this.db.getSite(found.record.siteId);
		if (!site || !site.openaiBase) throw new Error("所属站点未配置接口地址");
		try {
			const res = await this.fetchJsonWithTimeout(`${site.openaiBase}/models`, { headers: {
				Authorization: `Bearer ${found.plainKey}`,
				Accept: "application/json"
			} });
			if (!res.ok) {
				this.db.markKeyTest(keyId, false);
				return {
					ok: false,
					modelCount: 0,
					sampleModels: [],
					message: `拉取模型失败（HTTP ${res.status}）`
				};
			}
			const root = res.data;
			const ids = (Array.isArray(root?.data) ? root.data : []).map((m) => String(m.id || "")).filter(Boolean);
			this.db.markKeyTest(keyId, true);
			return {
				ok: true,
				modelCount: ids.length,
				sampleModels: ids.slice(0, 12),
				message: `验证通过，返回 ${ids.length} 个可用模型`
			};
		} catch (err) {
			this.db.markKeyTest(keyId, false);
			return {
				ok: false,
				modelCount: 0,
				sampleModels: [],
				message: `请求失败：${err instanceof Error ? err.message : String(err)}`
			};
		}
	}
};
module.exports = { inferVendor, SiteService };
