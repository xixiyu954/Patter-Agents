// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/db/patter5Store.ts
let node_crypto = require("node:crypto");
const { computeSiteUnitPrice } = require("../../shared/pricingMath.js");
// src/main/db/patter5Store.ts
var USD_TO_CNY_REF = 7.25;
function normalizeEffort(raw) {
	const s = String(raw || "high");
	if (s === "off" || s === "low" || s === "medium" || s === "high" || s === "xhigh") return s;
	return "high";
}
function normalizeBudgetK(raw) {
	const n = Number(raw);
	if (n === 32 || n === 128 || n === 200 || n === 256 || n === 1e3) return n;
	return 128;
}
function normalizeStatus(raw) {
	const s = String(raw || "todo");
	if (s === "todo" || s === "in_progress" || s === "review" || s === "done") return s;
	return "todo";
}
function normalizePriority(raw) {
	const n = Number(raw);
	if (n === 0 || n === 1 || n === 2) return n;
	return 1;
}
function formatLocalDate(d) {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
var Patter5Store = class {
	db;
	vault;
	constructor(db, vault) {
		this.db = db;
		this.vault = vault;
		this.ensureDefaultQuotaSettings();
	}
	ensureDefaultQuotaSettings() {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT OR IGNORE INTO quota_pool_settings (
          id, auto_key_failover, auto_relay_failover, strategy, max_attempts, cooldown_seconds, max_price_increase_percent, updated_at
        ) VALUES ('default', 1, 1, 'balanced', 3, 90, 25, ?)`).run(now);
	}
	getQuotaPoolSettings() {
		this.ensureDefaultQuotaSettings();
		const r = this.db.prepare(`SELECT * FROM quota_pool_settings WHERE id = 'default'`).get();
		const rawStrategy = String(r.strategy || "balanced");
		const strategy = rawStrategy === "priority" || rawStrategy === "cost" || rawStrategy === "latency" || rawStrategy === "balanced" ? rawStrategy : "balanced";
		return {
			autoKeyFailover: Boolean(r.auto_key_failover),
			autoRelayFailover: Boolean(r.auto_relay_failover),
			strategy,
			maxAttempts: Math.max(1, Math.min(8, Number(r.max_attempts ?? 3))),
			cooldownSeconds: Math.max(15, Math.min(3600, Number(r.cooldown_seconds ?? 90))),
			maxPriceIncreasePercent: Math.max(0, Math.min(200, Number(r.max_price_increase_percent ?? 25))),
			updatedAt: String(r.updated_at)
		};
	}
	updateQuotaPoolSettings(patch) {
		const cur = this.getQuotaPoolSettings();
		const next = {
			autoKeyFailover: patch.autoKeyFailover ?? cur.autoKeyFailover,
			autoRelayFailover: patch.autoRelayFailover ?? cur.autoRelayFailover,
			strategy: patch.strategy ?? cur.strategy,
			maxAttempts: Math.max(1, Math.min(8, Math.round(patch.maxAttempts ?? cur.maxAttempts))),
			cooldownSeconds: Math.max(15, Math.min(3600, Math.round(patch.cooldownSeconds ?? cur.cooldownSeconds))),
			maxPriceIncreasePercent: Math.max(0, Math.min(200, Math.round(patch.maxPriceIncreasePercent ?? cur.maxPriceIncreasePercent))),
			updatedAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.db.prepare(`UPDATE quota_pool_settings SET
          auto_key_failover = ?,
          auto_relay_failover = ?,
          strategy = ?,
          max_attempts = ?,
          cooldown_seconds = ?,
          max_price_increase_percent = ?,
          updated_at = ?
         WHERE id = 'default'`).run(next.autoKeyFailover ? 1 : 0, next.autoRelayFailover ? 1 : 0, next.strategy, next.maxAttempts, next.cooldownSeconds, next.maxPriceIncreasePercent, next.updatedAt);
		return next;
	}
	mapTask(r) {
		return {
			id: String(r.id),
			title: String(r.title),
			description: String(r.description || ""),
			status: normalizeStatus(r.status),
			priority: normalizePriority(r.priority),
			sortOrder: Number(r.sort_order ?? 0),
			workspacePath: r.workspace_path ? String(r.workspace_path) : null,
			expertId: String(r.expert_id || "builtin.general"),
			routeOfferId: r.route_offer_id ? String(r.route_offer_id) : null,
			externalAgentId: r.external_agent_id ? String(r.external_agent_id) : null,
			modelId: r.model_id ? String(r.model_id) : null,
			siteName: r.site_name ? String(r.site_name) : null,
			reasoningEffort: normalizeEffort(r.reasoning_effort),
			contextBudgetK: normalizeBudgetK(r.context_budget_k),
			conversationId: r.conversation_id ? String(r.conversation_id) : null,
			latestRunId: r.latest_run_id ? String(r.latest_run_id) : null,
			settledCny: Number(r.settled_cny ?? 0),
			artifactCount: Number(r.artifact_count ?? 0),
			costLimitCny: r.cost_limit_cny === null || r.cost_limit_cny === void 0 ? null : Number(r.cost_limit_cny),
			lastError: r.last_error ? String(r.last_error) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at),
			completedAt: r.completed_at ? String(r.completed_at) : null
		};
	}
	listTasks() {
		return this.db.prepare(`SELECT * FROM board_tasks ORDER BY priority ASC, sort_order ASC, updated_at DESC`).all().map((r) => this.mapTask(r));
	}
	getTask(id) {
		const r = this.db.prepare(`SELECT * FROM board_tasks WHERE id = ?`).get(id);
		return r ? this.mapTask(r) : null;
	}
	createTask(input) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const id = `task-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const countRow = this.db.prepare(`SELECT COUNT(*) AS c FROM board_tasks`).get();
		const sortOrder = Number(countRow?.c ?? 0);
		this.db.prepare(`INSERT INTO board_tasks (
          id, title, description, status, priority, sort_order, workspace_path, expert_id,
          route_offer_id, external_agent_id, model_id, site_name, reasoning_effort, context_budget_k,
          cost_limit_cny, created_at, updated_at
        ) VALUES (?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.title.trim() || "未命名任务", (input.description || "").trim(), normalizePriority(input.priority ?? 1), sortOrder, input.workspacePath ?? null, input.expertId || "builtin.general", input.routeOfferId ?? null, input.externalAgentId ?? null, input.modelId ?? null, input.siteName ?? null, normalizeEffort(input.reasoningEffort ?? "high"), normalizeBudgetK(input.contextBudgetK ?? 128), input.costLimitCny ?? null, now, now);
		return this.getTask(id);
	}
	updateTask(input) {
		const cur = this.getTask(input.id);
		if (!cur) throw new Error(`Board task not found: ${input.id}`);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const nextStatus = input.status ? normalizeStatus(input.status) : cur.status;
		const completedAt = nextStatus === "done" ? cur.completedAt || now : input.status && input.status !== "done" ? null : cur.completedAt;
		this.db.prepare(`UPDATE board_tasks SET
          title = ?,
          description = ?,
          status = ?,
          priority = ?,
          sort_order = ?,
          workspace_path = ?,
          expert_id = ?,
          route_offer_id = ?,
          external_agent_id = ?,
          model_id = ?,
          site_name = ?,
          reasoning_effort = ?,
          context_budget_k = ?,
          cost_limit_cny = ?,
          completed_at = ?,
          updated_at = ?
         WHERE id = ?`).run(input.title !== void 0 ? input.title.trim() || cur.title : cur.title, input.description !== void 0 ? input.description : cur.description, nextStatus, input.priority !== void 0 ? normalizePriority(input.priority) : cur.priority, input.sortOrder !== void 0 ? input.sortOrder : cur.sortOrder, input.workspacePath !== void 0 ? input.workspacePath : cur.workspacePath, input.expertId !== void 0 ? input.expertId : cur.expertId, input.routeOfferId !== void 0 ? input.routeOfferId : cur.routeOfferId, input.externalAgentId !== void 0 ? input.externalAgentId : cur.externalAgentId, input.modelId !== void 0 ? input.modelId : cur.modelId, input.siteName !== void 0 ? input.siteName : cur.siteName, input.reasoningEffort !== void 0 ? normalizeEffort(input.reasoningEffort) : cur.reasoningEffort, input.contextBudgetK !== void 0 ? normalizeBudgetK(input.contextBudgetK) : cur.contextBudgetK, input.costLimitCny !== void 0 ? input.costLimitCny : cur.costLimitCny, completedAt, now, input.id);
		return this.getTask(input.id);
	}
	linkTaskRun(taskId, conversationId, runId, meta) {
		if (!this.getTask(taskId)) return null;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`UPDATE board_tasks SET
          status = 'in_progress',
          conversation_id = ?,
          latest_run_id = ?,
          model_id = COALESCE(?, model_id),
          site_name = COALESCE(?, site_name),
          last_error = NULL,
          updated_at = ?
         WHERE id = ?`).run(conversationId, runId, meta?.modelId ?? null, meta?.siteName ?? null, now, taskId);
		return this.getTask(taskId);
	}
	syncTaskOnRunFinished(runId, outcome, settledCny, artifactCount, errorMessage) {
		const row = this.db.prepare(`SELECT id, status, settled_cny, artifact_count FROM board_tasks WHERE latest_run_id = ?`).get(runId);
		if (!row) return null;
		const taskId = String(row.id);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const nextStatus = outcome === "completed" ? "review" : "todo";
		const nextSettled = Math.max(0, Number(row.settled_cny ?? 0) + (Number.isFinite(settledCny) ? settledCny : 0));
		const nextArtifacts = Math.max(Number(row.artifact_count ?? 0), artifactCount);
		this.db.prepare(`UPDATE board_tasks SET
          status = ?,
          settled_cny = ?,
          artifact_count = ?,
          last_error = ?,
          updated_at = ?
         WHERE id = ?`).run(nextStatus, nextSettled, nextArtifacts, outcome === "completed" ? null : errorMessage || "执行未完成", now, taskId);
		return this.getTask(taskId);
	}
	deleteTask(id) {
		this.db.prepare(`DELETE FROM board_tasks WHERE id = ?`).run(id);
	}
	listExternalAgentConfigs() {
		const rows = this.db.prepare(`SELECT * FROM external_agent_configs`).all();
		const map = /* @__PURE__ */ new Map();
		for (const r of rows) {
			const agentId = String(r.agent_id);
			map.set(agentId, {
				agentId,
				enabled: Boolean(r.enabled),
				customPath: r.custom_path ? String(r.custom_path) : null,
				detectedPath: r.detected_path ? String(r.detected_path) : null,
				detectedVersion: r.detected_version ? String(r.detected_version) : null,
				gatewayConnected: Boolean(r.gateway_connected),
				lastDetectedAt: r.last_detected_at ? String(r.last_detected_at) : null,
				updatedAt: String(r.updated_at)
			});
		}
		return map;
	}
	upsertExternalAgentConfig(agentId, patch) {
		const existing = this.listExternalAgentConfigs().get(agentId);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const next = {
			agentId,
			enabled: patch.enabled ?? existing?.enabled ?? true,
			customPath: patch.customPath !== void 0 ? patch.customPath : existing?.customPath ?? null,
			detectedPath: patch.detectedPath !== void 0 ? patch.detectedPath : existing?.detectedPath ?? null,
			detectedVersion: patch.detectedVersion !== void 0 ? patch.detectedVersion : existing?.detectedVersion ?? null,
			gatewayConnected: patch.gatewayConnected ?? existing?.gatewayConnected ?? false,
			lastDetectedAt: patch.lastDetectedAt !== void 0 ? patch.lastDetectedAt : existing?.lastDetectedAt ?? null,
			updatedAt: now
		};
		this.db.prepare(`INSERT INTO external_agent_configs (
          agent_id, enabled, custom_path, detected_path, detected_version, gateway_connected, last_detected_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(agent_id) DO UPDATE SET
          enabled = excluded.enabled,
          custom_path = excluded.custom_path,
          detected_path = excluded.detected_path,
          detected_version = excluded.detected_version,
          gateway_connected = excluded.gateway_connected,
          last_detected_at = excluded.last_detected_at,
          updated_at = excluded.updated_at`).run(next.agentId, next.enabled ? 1 : 0, next.customPath, next.detectedPath, next.detectedVersion, next.gatewayConnected ? 1 : 0, next.lastDetectedAt, next.updatedAt);
		return next;
	}
	mapAccount(r) {
		let cooldownUntil = r.cooldown_until ? String(r.cooldown_until) : null;
		const rawHealth = String(r.health_state || "ready");
		let healthState = rawHealth === "cooldown" || rawHealth === "auth_required" || rawHealth === "exhausted" || rawHealth === "unknown" ? rawHealth : "ready";
		if (healthState === "cooldown" && cooldownUntil && Date.parse(cooldownUntil) <= Date.now()) {
			healthState = "ready";
			cooldownUntil = null;
			this.db.prepare(`UPDATE account_profiles
           SET health_state = 'ready', cooldown_until = NULL, updated_at = ?
           WHERE id = ? AND health_state = 'cooldown'`).run((/* @__PURE__ */ new Date()).toISOString(), String(r.id));
		}
		return {
			id: String(r.id),
			ownerKind: r.owner_kind === "agent" ? "agent" : "relay",
			ownerId: String(r.owner_id),
			ownerName: String(r.owner_name || r.owner_id),
			label: String(r.label),
			authKind: r.auth_kind === "oauth-profile" || r.auth_kind === "external-profile" ? r.auth_kind : "api-key",
			keyTail: r.key_tail ? String(r.key_tail) : null,
			priority: Number(r.priority ?? 10),
			enabled: Boolean(r.enabled),
			healthState,
			cooldownUntil,
			lastError: r.last_error ? String(r.last_error) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		};
	}
	listAccounts(filter) {
		let sql = `SELECT * FROM account_profiles`;
		const clauses = [];
		const params = [];
		if (filter?.ownerKind) {
			clauses.push(`owner_kind = ?`);
			params.push(filter.ownerKind);
		}
		if (filter?.ownerId) {
			clauses.push(`owner_id = ?`);
			params.push(filter.ownerId);
		}
		if (clauses.length) sql += ` WHERE ${clauses.join(" AND ")}`;
		sql += ` ORDER BY owner_kind ASC, owner_id ASC, priority ASC, created_at ASC`;
		return this.db.prepare(sql).all(...params).map((r) => this.mapAccount(r));
	}
	getAccount(id) {
		const r = this.db.prepare(`SELECT * FROM account_profiles WHERE id = ?`).get(id);
		return r ? this.mapAccount(r) : null;
	}
	getAccountSecretPlain(id) {
		const r = this.db.prepare(`SELECT secret_enc FROM account_profiles WHERE id = ?`).get(id);
		if (!r?.secret_enc) return null;
		try {
			return this.vault.decrypt(String(r.secret_enc));
		} catch {
			return null;
		}
	}
	addAccount(input) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const id = `acct-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const secretTrimmed = input.secretPlain?.trim() || "";
		const secretEnc = secretTrimmed ? this.vault.encrypt(secretTrimmed) : null;
		const keyTail = secretTrimmed ? secretTrimmed.slice(-4) : null;
		this.db.prepare(`INSERT INTO account_profiles (
          id, owner_kind, owner_id, owner_name, label, auth_kind, secret_enc, key_tail,
          priority, enabled, health_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ready', ?, ?)`).run(id, input.ownerKind, input.ownerId, input.ownerName || input.ownerId, input.label.trim() || "备用账号", input.authKind, secretEnc, keyTail, Math.max(1, Math.min(99, Number(input.priority ?? 10))), now, now);
		return this.getAccount(id);
	}
	updateAccount(id, patch) {
		const cur = this.getAccount(id);
		if (!cur) throw new Error(`Account profile not found: ${id}`);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const nextHealth = patch.healthState ?? cur.healthState;
		const nextCooldown = nextHealth === "ready" ? null : cur.cooldownUntil;
		this.db.prepare(`UPDATE account_profiles SET
          label = ?,
          priority = ?,
          enabled = ?,
          health_state = ?,
          cooldown_until = ?,
          updated_at = ?
         WHERE id = ?`).run(patch.label !== void 0 ? patch.label.trim() || cur.label : cur.label, patch.priority !== void 0 ? Math.max(1, Math.min(99, patch.priority)) : cur.priority, patch.enabled !== void 0 ? patch.enabled ? 1 : 0 : cur.enabled ? 1 : 0, nextHealth, nextCooldown, now, id);
		return this.getAccount(id);
	}
	markAccountCooldown(id, cooldownSeconds, lastError) {
		const now = Date.now();
		const until = new Date(now + Math.max(15, cooldownSeconds) * 1e3).toISOString();
		this.db.prepare(`UPDATE account_profiles SET health_state = 'cooldown', cooldown_until = ?, last_error = ?, updated_at = ? WHERE id = ?`).run(until, lastError.slice(0, 280), new Date(now).toISOString(), id);
	}
	deleteAccount(id) {
		this.db.prepare(`DELETE FROM account_profiles WHERE id = ?`).run(id);
	}
	getUsageAnalytics(args) {
		const settings = this.getQuotaPoolSettings();
		const unitMap = new Map(args.sites.map((s) => [s.id, computeSiteUnitPrice(s, args.lots)]));
		const today = /* @__PURE__ */ new Date();
		const todayStr = formatLocalDate(today);
		const sevenDaysAgo = new Date(today);
		sevenDaysAgo.setHours(0, 0, 0, 0);
		sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
		const startIso = sevenDaysAgo.toISOString();
		const usageRows = this.db.prepare(`SELECT site_id, site_name, model, prompt_tokens, completion_tokens, cost_cny, official_usd, latency_ms, ok, created_at
         FROM usage_logs
         WHERE created_at >= ?
         ORDER BY created_at ASC`).all(startIso);
		const dailyMap = /* @__PURE__ */ new Map();
		for (let i = 6; i >= 0; i--) {
			const d = new Date(today);
			d.setDate(d.getDate() - i);
			const dateStr = formatLocalDate(d);
			dailyMap.set(dateStr, {
				date: dateStr,
				label: dateStr.slice(5),
				paidCny: 0,
				officialCny: 0,
				savingCny: 0,
				calls: 0,
				tokens: 0
			});
		}
		let todayPaidCny = 0;
		let todayOfficialCny = 0;
		let todayCalls = 0;
		let todayTokens = 0;
		let total7dPaidCny = 0;
		let total7dOfficialCny = 0;
		let latencySum = 0;
		let latencyCount = 0;
		const modelAgg = /* @__PURE__ */ new Map();
		const siteAgg = /* @__PURE__ */ new Map();
		for (const r of usageRows) {
			const createdAt = String(r.created_at || "");
			const createdDate = new Date(createdAt);
			const dateKey = Number.isNaN(createdDate.getTime()) ? createdAt.slice(0, 10) : formatLocalDate(createdDate);
			const paid = Math.max(0, Number(r.cost_cny ?? 0));
			const officialUsd = Math.max(0, Number(r.official_usd ?? 0));
			const officialCny = officialUsd > 0 ? officialUsd * USD_TO_CNY_REF : paid;
			const tokens = Math.max(0, Number(r.prompt_tokens ?? 0) + Number(r.completion_tokens ?? 0));
			const lat = Number(r.latency_ms ?? 0);
			const model = String(r.model || "unknown");
			const siteKey = r.site_id ? String(r.site_id) : String(r.site_name || "local");
			const siteLabel = String(r.site_name || siteKey);
			total7dPaidCny += paid;
			total7dOfficialCny += officialCny;
			if (lat > 0) {
				latencySum += lat;
				latencyCount += 1;
			}
			const day = dailyMap.get(dateKey);
			if (day) {
				day.paidCny += paid;
				day.officialCny += officialCny;
				day.savingCny += Math.max(0, officialCny - paid);
				day.calls += 1;
				day.tokens += tokens;
			}
			const isToday = dateKey === todayStr;
			if (isToday) {
				todayPaidCny += paid;
				todayOfficialCny += officialCny;
				todayCalls += 1;
				todayTokens += tokens;
			}
			const m = modelAgg.get(model) || {
				paidCny: 0,
				officialCny: 0,
				calls: 0,
				tokens: 0
			};
			m.paidCny += paid;
			m.officialCny += officialCny;
			m.calls += 1;
			m.tokens += tokens;
			modelAgg.set(model, m);
			const s = siteAgg.get(siteKey) || {
				label: siteLabel,
				paidCny: 0,
				officialCny: 0,
				calls: 0,
				tokens: 0,
				todayPaid: 0,
				todayCalls: 0,
				latSum: 0,
				latCount: 0
			};
			s.paidCny += paid;
			s.officialCny += officialCny;
			s.calls += 1;
			s.tokens += tokens;
			if (isToday) {
				s.todayPaid += paid;
				s.todayCalls += 1;
			}
			if (lat > 0) {
				s.latSum += lat;
				s.latCount += 1;
			}
			siteAgg.set(siteKey, s);
		}
		const totalModelMetric = Array.from(modelAgg.values()).reduce((sum, x) => sum + (x.paidCny > 0 ? x.paidCny : x.calls), 0) || 1;
		const byModel = Array.from(modelAgg.entries()).map(([key, v]) => ({
			key,
			label: key,
			paidCny: Number(v.paidCny.toFixed(4)),
			officialCny: Number(v.officialCny.toFixed(4)),
			calls: v.calls,
			tokens: v.tokens,
			sharePercent: Math.round((v.paidCny > 0 ? v.paidCny : v.calls) / totalModelMetric * 100)
		})).sort((a, b) => b.paidCny - a.paidCny || b.calls - a.calls).slice(0, 8);
		const totalSiteMetric = Array.from(siteAgg.values()).reduce((sum, x) => sum + (x.paidCny > 0 ? x.paidCny : x.calls), 0) || 1;
		const bySite = Array.from(siteAgg.entries()).map(([key, v]) => ({
			key,
			label: v.label,
			paidCny: Number(v.paidCny.toFixed(4)),
			officialCny: Number(v.officialCny.toFixed(4)),
			calls: v.calls,
			tokens: v.tokens,
			sharePercent: Math.round((v.paidCny > 0 ? v.paidCny : v.calls) / totalSiteMetric * 100)
		})).sort((a, b) => b.paidCny - a.paidCny || b.calls - a.calls).slice(0, 8);
		let totalBalanceUsd = 0;
		let balanceSiteCount = 0;
		let verifiableAssetCny = 0;
		let unpricedUsd = 0;
		const pools = args.sites.map((site) => {
			const unit = unitMap.get(site.id);
			const siteKeys = args.keys.filter((k) => k.siteId === site.id);
			const enabledKeys = siteKeys.filter((k) => k.enabled);
			const activeSub = args.subscriptions.find((sub) => sub.siteId === site.id && sub.status === "active");
			const agg = siteAgg.get(site.id);
			const unitPrice = unit?.unitPriceCnyPerUsd ?? USD_TO_CNY_REF;
			const hasLots = (unit?.lotCount ?? 0) > 0;
			let balanceUsd = site.balanceUsd;
			if (balanceUsd === null && activeSub?.remainingUsd !== null && activeSub?.remainingUsd !== void 0) balanceUsd = activeSub.remainingUsd;
			let estimatedBalanceCny = null;
			if (balanceUsd !== null && Number.isFinite(balanceUsd)) {
				totalBalanceUsd += Math.max(0, balanceUsd);
				balanceSiteCount += 1;
				if (hasLots) {
					estimatedBalanceCny = Number((balanceUsd * unitPrice).toFixed(2));
					verifiableAssetCny += Math.max(0, balanceUsd * unitPrice);
				} else unpricedUsd += Math.max(0, balanceUsd);
			}
			const purchasedBaseline = unit && unit.totalReceivedUsd > 0 ? unit.totalReceivedUsd : activeSub?.quotaUsd ?? null;
			const baselineUsd = purchasedBaseline !== null ? Math.max(purchasedBaseline, balanceUsd ?? 0) : balanceUsd !== null && balanceUsd > 0 ? balanceUsd : null;
			const balanceRatio = balanceUsd !== null && baselineUsd !== null && baselineUsd > 0 ? Math.max(0, Math.min(1, balanceUsd / baselineUsd)) : null;
			let health = "unconfigured";
			if (enabledKeys.length > 0 || site.hasLoginSession) {
				if (balanceUsd !== null && balanceUsd <= 1) health = "low_balance";
				else if (site.lastProbeOk === false) health = "cooldown";
				else health = "healthy";
			}
			return {
				siteId: site.id,
				siteName: site.name,
				baseUrl: site.baseUrl,
				panelKind: site.panelKind,
				balanceUsd,
				baselineUsd,
				balanceRatio,
				unitPriceCnyPerUsd: Number(unitPrice.toFixed(4)),
				estimatedBalanceCny,
				keyCount: siteKeys.length,
				enabledKeyCount: enabledKeys.length,
				userConcurrency: site.userConcurrency,
				spend7dCny: Number((agg?.paidCny ?? 0).toFixed(4)),
				spendTodayCny: Number((agg?.todayPaid ?? 0).toFixed(4)),
				callsToday: agg?.todayCalls ?? 0,
				avgTtftMs: agg && agg.latCount > 0 ? Math.round(agg.latSum / agg.latCount) : site.lastProbeLatencyMs,
				health,
				hasLoginSession: site.hasLoginSession,
				subscriptionName: activeSub?.planName ?? null,
				balanceUpdatedAt: site.balanceUpdatedAt
			};
		});
		const todaySavingCny = Math.max(0, todayOfficialCny - todayPaidCny);
		const todaySavingPercent = todayOfficialCny > 0 ? Math.max(0, Math.min(99, Math.round(todaySavingCny / todayOfficialCny * 100))) : 0;
		return {
			totalBalanceUsd: Number(totalBalanceUsd.toFixed(2)),
			balanceSiteCount,
			verifiableAssetCny: Number(verifiableAssetCny.toFixed(2)),
			unpricedUsd: Number(unpricedUsd.toFixed(2)),
			todayPaidCny: Number(todayPaidCny.toFixed(4)),
			todayOfficialCny: Number(todayOfficialCny.toFixed(4)),
			todaySavingCny: Number(todaySavingCny.toFixed(4)),
			todaySavingPercent,
			todayCalls,
			todayTokens,
			avgTtftMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
			total7dPaidCny: Number(total7dPaidCny.toFixed(4)),
			total7dSavingCny: Number(Math.max(0, total7dOfficialCny - total7dPaidCny).toFixed(4)),
			dailyTrend: Array.from(dailyMap.values()).map((d) => ({
				...d,
				paidCny: Number(d.paidCny.toFixed(4)),
				officialCny: Number(d.officialCny.toFixed(4)),
				savingCny: Number(d.savingCny.toFixed(4))
			})),
			byModel,
			bySite,
			pools,
			settings
		};
	}
};
module.exports = { USD_TO_CNY_REF, normalizeEffort, normalizeBudgetK, normalizeStatus, normalizePriority, formatLocalDate, Patter5Store };
