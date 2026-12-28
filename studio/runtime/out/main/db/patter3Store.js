// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/db/patter3Store.ts
let node_crypto = require("node:crypto");
// D:/反重力/antigravity/scratch/patter/src/main/db/patter3Store.ts
var DEFAULT_NETWORK_SETTINGS = {
	activeProfile: { kind: "system" },
	connectTimeoutMs: 1e4,
	requestTimeoutMs: 6e4,
	allowNetworkTools: true,
	searchProvider: "builtin_duckduckgo",
	revision: 1
};
var Patter3Store = class {
	db;
	vault;
	constructor(db, vault) {
		this.db = db;
		this.vault = vault;
	}
	getSettingRaw(key) {
		const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
		return row ? String(row.value) : null;
	}
	setSettingRaw(key, value) {
		this.db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
	}
	deleteSettingRaw(key) {
		this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
	}
	getNetworkSettings() {
		const raw = this.getSettingRaw("network_settings_v3");
		let parsed = {};
		if (raw) try {
			parsed = JSON.parse(raw);
		} catch {
			parsed = {};
		}
		return {
			activeProfile: parsed.activeProfile && typeof parsed.activeProfile === "object" && "kind" in parsed.activeProfile ? parsed.activeProfile : DEFAULT_NETWORK_SETTINGS.activeProfile,
			connectTimeoutMs: typeof parsed.connectTimeoutMs === "number" && parsed.connectTimeoutMs >= 2e3 ? parsed.connectTimeoutMs : DEFAULT_NETWORK_SETTINGS.connectTimeoutMs,
			requestTimeoutMs: typeof parsed.requestTimeoutMs === "number" && parsed.requestTimeoutMs >= 5e3 ? parsed.requestTimeoutMs : DEFAULT_NETWORK_SETTINGS.requestTimeoutMs,
			allowNetworkTools: typeof parsed.allowNetworkTools === "boolean" ? parsed.allowNetworkTools : DEFAULT_NETWORK_SETTINGS.allowNetworkTools,
			searchProvider: parsed.searchProvider === "brave" || parsed.searchProvider === "tavily" || parsed.searchProvider === "custom" ? parsed.searchProvider : "builtin_duckduckgo",
			searchApiKeyConfigured: Boolean(this.getSettingRaw("search_api_key_enc")),
			githubTokenConfigured: Boolean(this.getSettingRaw("github_token_enc")),
			revision: typeof parsed.revision === "number" && parsed.revision >= 1 ? parsed.revision : 1
		};
	}
	saveNetworkSettings(patch) {
		const cur = this.getNetworkSettings();
		if (patch.githubTokenPlain !== void 0) {
			if (patch.githubTokenPlain && patch.githubTokenPlain.trim()) this.setSettingRaw("github_token_enc", this.vault.encrypt(patch.githubTokenPlain.trim()));
			else this.deleteSettingRaw("github_token_enc");
		}
		if (patch.searchApiKeyPlain !== void 0) {
			if (patch.searchApiKeyPlain && patch.searchApiKeyPlain.trim()) this.setSettingRaw("search_api_key_enc", this.vault.encrypt(patch.searchApiKeyPlain.trim()));
			else this.deleteSettingRaw("search_api_key_enc");
		}
		const next = {
			activeProfile: patch.activeProfile ?? cur.activeProfile,
			connectTimeoutMs: patch.connectTimeoutMs ?? cur.connectTimeoutMs,
			requestTimeoutMs: patch.requestTimeoutMs ?? cur.requestTimeoutMs,
			allowNetworkTools: patch.allowNetworkTools ?? cur.allowNetworkTools,
			searchProvider: patch.searchProvider ?? cur.searchProvider,
			revision: cur.revision + 1
		};
		this.setSettingRaw("network_settings_v3", JSON.stringify(next));
		return this.getNetworkSettings();
	}
	getGitHubTokenPlain() {
		const enc = this.getSettingRaw("github_token_enc");
		if (!enc) return null;
		try {
			return this.vault.decrypt(enc);
		} catch {
			return null;
		}
	}
	getSearchApiKeyPlain() {
		const enc = this.getSettingRaw("search_api_key_enc");
		if (!enc) return null;
		try {
			return this.vault.decrypt(enc);
		} catch {
			return null;
		}
	}
	getDefaultPermissionMode() {
		const raw = this.getSettingRaw("permission_mode_v3");
		if (raw === "workspace_auto" || raw === "full_access") return raw;
		return "ask";
	}
	setDefaultPermissionMode(mode) {
		this.setSettingRaw("permission_mode_v3", mode);
		return mode;
	}
	listSubscriptions(siteId) {
		return (siteId ? this.db.prepare("SELECT * FROM relay_subscriptions WHERE site_id = ? ORDER BY updated_at DESC").all(siteId) : this.db.prepare("SELECT * FROM relay_subscriptions ORDER BY updated_at DESC").all()).map((r) => ({
			id: String(r.id),
			siteId: String(r.site_id),
			planName: String(r.plan_name),
			status: r.status || "active",
			quotaUsd: r.quota_usd === null || r.quota_usd === void 0 ? null : Number(r.quota_usd),
			remainingUsd: r.remaining_usd === null || r.remaining_usd === void 0 ? null : Number(r.remaining_usd),
			expiresAt: r.expires_at ? String(r.expires_at) : null,
			updatedAt: String(r.updated_at)
		}));
	}
	upsertSubscription(input) {
		const id = input.id?.trim() || `sub-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
		const status = input.status ?? "active";
		this.db.prepare(`INSERT INTO relay_subscriptions (id, site_id, plan_name, status, quota_usd, remaining_usd, expires_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           plan_name = excluded.plan_name,
           status = excluded.status,
           quota_usd = excluded.quota_usd,
           remaining_usd = excluded.remaining_usd,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`).run(id, input.siteId, input.planName.trim(), status, input.quotaUsd ?? null, input.remainingUsd ?? null, input.expiresAt ?? null, updatedAt);
		return {
			id,
			siteId: input.siteId,
			planName: input.planName.trim(),
			status,
			quotaUsd: input.quotaUsd ?? null,
			remainingUsd: input.remainingUsd ?? null,
			expiresAt: input.expiresAt ?? null,
			updatedAt
		};
	}
	deleteSubscription(id) {
		this.db.prepare("DELETE FROM relay_subscriptions WHERE id = ?").run(id);
	}
	listSkillSources() {
		return this.db.prepare("SELECT * FROM skill_sources ORDER BY official DESC, label ASC").all().map((r) => ({
			id: String(r.id),
			owner: String(r.owner),
			repo: String(r.repo),
			branch: String(r.branch || "main"),
			label: String(r.label),
			description: String(r.description || ""),
			category: r.category || "development",
			sourceKind: r.source_kind || "multi_skill_repo",
			official: Boolean(r.official),
			lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
			lastCommitSha: r.last_commit_sha ? String(r.last_commit_sha) : null,
			skillCount: Number(r.skill_count || 0)
		}));
	}
	upsertSkillSource(source) {
		this.db.prepare(`INSERT INTO skill_sources (
          id, owner, repo, branch, label, description, category, source_kind, official,
          last_synced_at, last_commit_sha, skill_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(owner, repo) DO UPDATE SET
          branch = excluded.branch,
          label = excluded.label,
          description = excluded.description,
          category = excluded.category,
          source_kind = excluded.source_kind,
          official = excluded.official`).run(source.id, source.owner, source.repo, source.branch, source.label, source.description, source.category, source.sourceKind, source.official ? 1 : 0, source.lastSyncedAt ?? null, source.lastCommitSha ?? null, source.skillCount ?? 0);
		return this.listSkillSources().find((s) => s.owner === source.owner && s.repo === source.repo);
	}
	updateSkillSourceSync(sourceId, commitSha, skillCount) {
		this.db.prepare(`UPDATE skill_sources SET last_synced_at = ?, last_commit_sha = ?, skill_count = ? WHERE id = ?`).run((/* @__PURE__ */ new Date()).toISOString(), commitSha, skillCount, sourceId);
	}
	listSkillCatalog(filter) {
		const installations = this.listSkillInstallations();
		const installedByCatalog = /* @__PURE__ */ new Map();
		const installedByName = /* @__PURE__ */ new Map();
		for (const inst of installations) {
			if (inst.catalogId) installedByCatalog.set(inst.catalogId, inst);
			const tail = inst.skillId.split(":").pop()?.toLowerCase();
			if (tail) installedByName.set(tail, inst);
		}
		let items = this.db.prepare("SELECT * FROM skill_catalog ORDER BY official DESC, COALESCE(stars, 0) DESC, display_name ASC").all().map((r) => {
			const id = String(r.id);
			const name = String(r.name);
			const inst = installedByCatalog.get(id) ?? installedByName.get(name.toLowerCase());
			return {
				id,
				sourceId: String(r.source_id),
				owner: String(r.owner),
				repo: String(r.repo),
				branch: String(r.branch || "main"),
				commitSha: r.commit_sha ? String(r.commit_sha) : null,
				skillPath: String(r.skill_path),
				name,
				displayName: String(r.display_name),
				description: String(r.description || ""),
				category: r.category || "development",
				tags: JSON.parse(String(r.tags_json || "[]")),
				rawUrl: String(r.raw_url),
				repoUrl: String(r.repo_url),
				stars: r.stars === null || r.stars === void 0 ? null : Number(r.stars),
				official: Boolean(r.official),
				hasScripts: Boolean(r.has_scripts),
				installed: Boolean(inst),
				installedSkillId: inst?.skillId ?? null,
				updatedAt: String(r.updated_at)
			};
		});
		if (filter?.sourceId) items = items.filter((i) => i.sourceId === filter.sourceId);
		if (filter?.category && filter.category !== "all") items = items.filter((i) => i.category === filter.category);
		if (filter?.query?.trim()) {
			const q = filter.query.trim().toLowerCase();
			items = items.filter((i) => i.name.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || `${i.owner}/${i.repo}`.toLowerCase().includes(q) || i.tags.some((t) => t.toLowerCase().includes(q)));
		}
		return items;
	}
	getCatalogItem(id) {
		return this.listSkillCatalog().find((i) => i.id === id) ?? null;
	}
	upsertCatalogItems(items) {
		const stmt = this.db.prepare(`INSERT INTO skill_catalog (
        id, source_id, owner, repo, branch, commit_sha, skill_path, name, display_name,
        description, category, tags_json, raw_url, repo_url, stars, official, has_scripts, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        branch = excluded.branch,
        commit_sha = excluded.commit_sha,
        skill_path = excluded.skill_path,
        name = excluded.name,
        display_name = excluded.display_name,
        description = excluded.description,
        category = excluded.category,
        tags_json = excluded.tags_json,
        raw_url = excluded.raw_url,
        repo_url = excluded.repo_url,
        stars = COALESCE(excluded.stars, skill_catalog.stars),
        official = excluded.official,
        has_scripts = excluded.has_scripts,
        updated_at = excluded.updated_at`);
		for (const item of items) stmt.run(item.id, item.sourceId, item.owner, item.repo, item.branch, item.commitSha, item.skillPath, item.name, item.displayName, item.description, item.category, JSON.stringify(item.tags), item.rawUrl, item.repoUrl, item.stars, item.official ? 1 : 0, item.hasScripts ? 1 : 0, item.updatedAt);
	}
	listSkillInstallations() {
		return this.db.prepare("SELECT * FROM skill_installations ORDER BY installed_at DESC").all().map((r) => ({
			skillId: String(r.skill_id),
			catalogId: r.catalog_id ? String(r.catalog_id) : null,
			sourceId: String(r.source_id),
			owner: String(r.owner),
			repo: String(r.repo),
			commitSha: r.commit_sha ? String(r.commit_sha) : null,
			localPath: String(r.local_path),
			digest: String(r.digest),
			installedAt: String(r.installed_at),
			updatedAt: String(r.updated_at)
		}));
	}
	upsertSkillInstallation(rec) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO skill_installations (
          skill_id, catalog_id, source_id, owner, repo, commit_sha, local_path, digest, installed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(skill_id) DO UPDATE SET
          catalog_id = excluded.catalog_id,
          commit_sha = excluded.commit_sha,
          local_path = excluded.local_path,
          digest = excluded.digest,
          updated_at = excluded.updated_at`).run(rec.skillId, rec.catalogId, rec.sourceId, rec.owner, rec.repo, rec.commitSha, rec.localPath, rec.digest, now, now);
		return this.listSkillInstallations().find((i) => i.skillId === rec.skillId);
	}
	deleteSkillInstallation(skillId) {
		const existing = this.listSkillInstallations().find((i) => i.skillId === skillId) ?? null;
		if (existing) this.db.prepare("DELETE FROM skill_installations WHERE skill_id = ?").run(skillId);
		return existing;
	}
	listRemoteConnectors() {
		return this.db.prepare("SELECT * FROM remote_connectors ORDER BY created_at DESC").all().map((r) => ({
			id: String(r.id),
			category: r.category || "remote_service",
			displayName: String(r.display_name),
			endpointUrl: String(r.endpoint_url),
			protocol: r.protocol || "openai",
			hasSecret: Boolean(r.secret_enc),
			notes: String(r.notes || ""),
			enabled: Boolean(r.enabled),
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		}));
	}
	addRemoteConnector(input) {
		const id = `conn-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const secretEnc = input.secretPlain?.trim() ? this.vault.encrypt(input.secretPlain.trim()) : null;
		this.db.prepare(`INSERT INTO remote_connectors (
          id, category, display_name, endpoint_url, protocol, secret_enc, notes, enabled, created_at, updated_at
        ) VALUES (?, 'remote_service', ?, ?, ?, ?, ?, 1, ?, ?)`).run(id, input.displayName.trim(), input.endpointUrl.trim().replace(/\/+$/, ""), input.protocol, secretEnc, input.notes?.trim() ?? "", now, now);
		return this.listRemoteConnectors().find((c) => c.id === id);
	}
	deleteRemoteConnector(id) {
		this.db.prepare("DELETE FROM remote_connectors WHERE id = ?").run(id);
	}
	/**
	* Stage 3 (PR-13) internal-only: fetch one MCP client connector with
	* its decrypted secret for the main-process MCP registry. Not exposed
	* via IPC; caller must verify allowlist + enabled + protocol and must
	* never log or persist the secret.
	*/
	getMcpClientConnector(id) {
		const r = this.db.prepare("SELECT * FROM remote_connectors WHERE id = ?").get(id);
		if (!r || r.protocol !== "mcp" || !r.enabled) return null;
		let secretPlain = null;
		if (r.secret_enc) {
			try { secretPlain = this.vault.decrypt(r.secret_enc); } catch { return null; }
		}
		return {
			id: String(r.id),
			displayName: String(r.display_name),
			endpointUrl: String(r.endpoint_url),
			protocol: "mcp",
			enabled: true,
			secretPlain,
			updatedAt: String(r.updated_at)
		};
	}
};
module.exports = { DEFAULT_NETWORK_SETTINGS, Patter3Store };
