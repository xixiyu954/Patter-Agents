// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/updater/autoUpdateService.ts
// src/main/services/updater/autoUpdateService.ts
var DEFAULT_UPDATE_FEED_URL = "https://patter-releases.chenovo495666.workers.dev/win";
function validateUpdateFeedUrl(raw) {
	const trimmed = raw.trim().replace(/\/+$/, "");
	if (!trimmed) return {
		ok: true,
		normalized: ""
	};
	let u;
	try {
		u = new URL(trimmed);
	} catch {
		return {
			ok: false,
			normalized: trimmed,
			reason: "更新源 URL 格式无效，请输入 https:// 开头的完整地址"
		};
	}
	const isLocalTest = u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
	if (u.protocol !== "https:" && !isLocalTest) return {
		ok: false,
		normalized: trimmed,
		reason: "出于安全考虑，更新源必须使用 HTTPS 协议（本地联调除外）"
	};
	return {
		ok: true,
		normalized: trimmed
	};
}
function compareSemver(a, b) {
	const parse = (v) => v.replace(/^v/i, "").split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
	const pa = parse(a);
	const pb = parse(b);
	for (let i = 0; i < 3; i++) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
		if (diff !== 0) return diff > 0 ? 1 : -1;
	}
	return 0;
}
function parseLatestYmlManifest(yml) {
	const versionMatch = yml.match(/^version:\s*['"]?([^\s'"\r\n]+)['"]?/m);
	const dateMatch = yml.match(/^releaseDate:\s*['"]?([^\r\n'"]+)['"]?/m);
	const notesMatch = yml.match(/^releaseNotes:\s*['"]?([^\r\n]+)['"]?/m);
	return {
		version: versionMatch ? versionMatch[1].trim() : null,
		releaseDate: dateMatch ? dateMatch[1].trim() : null,
		releaseNotes: notesMatch ? notesMatch[1].trim() : null
	};
}
function tryLoadElectronUpdater() {
	try {
		return require("electron-updater")?.autoUpdater ?? null;
	} catch {
		return null;
	}
}
var AutoUpdateService = class {
	db;
	network;
	state;
	listeners = /* @__PURE__ */ new Set();
	updater = null;
	initialized = false;
	onBeforeQuitAndInstall;
	constructor(db, network, options) {
		this.db = db;
		this.network = network;
		this.onBeforeQuitAndInstall = options.onBeforeQuitAndInstall;
		const savedUrl = this.db.getSetting("update_feed_url", DEFAULT_UPDATE_FEED_URL);
		const savedChannel = this.db.getSetting("update_channel", "latest") === "beta" ? "beta" : "latest";
		const autoCheck = this.db.getSetting("update_auto_check", "true") !== "false";
		this.state = {
			phase: "idle",
			currentVersion: options.currentVersion,
			availableVersion: null,
			releaseNotes: null,
			releaseDate: null,
			downloadPercent: 0,
			transferredBytes: 0,
			totalBytes: 0,
			bytesPerSecond: 0,
			feedUrl: savedUrl,
			channel: savedChannel,
			isPreview: Boolean(options.isPreview),
			autoCheckOnStart: !options.isPreview && autoCheck,
			isPackaged: options.isPackaged,
			message: options.isPreview ? "独立预览版 · 数据单独保存，应用内升级已停用" : savedUrl ? `当前版本 v${options.currentVersion}，更新源已就绪` : `当前版本 v${options.currentVersion}（填入你的更新源域名即可开启全自动推送升级）`,
			checkedAt: null
		};
	}
	onStateChange(cb) {
		this.listeners.add(cb);
		return () => this.listeners.delete(cb);
	}
	emit(patch) {
		this.state = {
			...this.state,
			...patch
		};
		for (const cb of this.listeners) try {
			cb(this.state);
		} catch {}
		return this.state;
	}
	getState() {
		return this.state;
	}
	initialize() {
		if (this.initialized) return;
		this.initialized = true;
		if (!this.state.isPackaged) return;
		const autoUpdater = tryLoadElectronUpdater();
		if (!autoUpdater) return;
		this.updater = autoUpdater;
		autoUpdater.autoDownload = false;
		autoUpdater.autoInstallOnAppQuit = true;
		autoUpdater.on("checking-for-update", () => {
			this.emit({
				phase: "checking",
				message: "正在连接更新服务器检查新版本…"
			});
		});
		autoUpdater.on("update-available", (info) => {
			const notes = typeof info.releaseNotes === "string" ? info.releaseNotes : Array.isArray(info.releaseNotes) ? info.releaseNotes.map((n) => typeof n === "string" ? n : n.note ?? "").join("\n") : null;
			this.emit({
				phase: "available",
				availableVersion: info.version,
				releaseNotes: notes,
				releaseDate: info.releaseDate ?? null,
				downloadPercent: 0,
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `发现新版本 v${info.version}，点击「立即下载升级」即可无损更新`
			});
		});
		autoUpdater.on("update-not-available", () => {
			this.emit({
				phase: "not_available",
				availableVersion: null,
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `当前已是最新版本 v${this.state.currentVersion}`
			});
		});
		autoUpdater.on("download-progress", (prog) => {
			this.emit({
				phase: "downloading",
				downloadPercent: Math.round(prog.percent || 0),
				transferredBytes: prog.transferred || 0,
				totalBytes: prog.total || 0,
				bytesPerSecond: prog.bytesPerSecond || 0,
				message: `正在下载升级包 ${Math.round(prog.percent || 0)}%`
			});
		});
		autoUpdater.on("update-downloaded", (info) => {
			this.emit({
				phase: "downloaded",
				availableVersion: info.version,
				downloadPercent: 100,
				message: `新版本 v${info.version} 已下载完成，点击「立即重启并安装」即可生效`
			});
		});
		autoUpdater.on("error", (err) => {
			this.emit({
				phase: "error",
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `检查更新失败：${err instanceof Error ? err.message : String(err)}`
			});
		});
		if (this.state.autoCheckOnStart && this.state.feedUrl) setTimeout(() => {
			this.checkForUpdates().catch(() => void 0);
		}, 6e3);
	}
	setConfig(patch) {
		if (this.state.isPreview) return this.state;
		if (patch.feedUrl !== void 0) {
			const check = validateUpdateFeedUrl(patch.feedUrl);
			if (!check.ok) throw new Error(check.reason ?? "更新源地址非法");
			this.db.setSetting("update_feed_url", check.normalized);
			patch.feedUrl = check.normalized;
		}
		if (patch.channel !== void 0) this.db.setSetting("update_channel", patch.channel);
		if (patch.autoCheckOnStart !== void 0) this.db.setSetting("update_auto_check", patch.autoCheckOnStart ? "true" : "false");
		return this.emit({
			feedUrl: patch.feedUrl ?? this.state.feedUrl,
			channel: patch.channel ?? this.state.channel,
			autoCheckOnStart: patch.autoCheckOnStart ?? this.state.autoCheckOnStart,
			message: patch.feedUrl ?? this.state.feedUrl ? "更新源配置已保存，可点击「立即检查更新」验证连通性" : "已清空自定义更新源地址"
		});
	}
	async checkForUpdates() {
		if (this.state.isPreview) return this.state;
		const feedUrl = this.state.feedUrl.trim();
		if (!feedUrl) return this.emit({
			phase: "idle",
			checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
			message: "尚未配置更新源地址：请在下方填入你的更新服务器地址（如阿里云香港 / Cloudflare R2 / OSS 的 latest.yml 所在目录）"
		});
		const check = validateUpdateFeedUrl(feedUrl);
		if (!check.ok) return this.emit({
			phase: "error",
			checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
			message: check.reason ?? "更新源地址无效"
		});
		this.emit({
			phase: "checking",
			message: `正在从 ${check.normalized} 检查新版本…`
		});
		if (this.state.isPackaged && this.updater) try {
			this.updater.setFeedURL({
				provider: "generic",
				url: check.normalized,
				channel: this.state.channel
			});
			await this.updater.checkForUpdates();
			return this.state;
		} catch (err) {
			return this.emit({
				phase: "error",
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `更新服务器访问失败：${err instanceof Error ? err.message : String(err)}`
			});
		}
		try {
			const ymlUrl = `${check.normalized}/${this.state.channel}.yml`;
			const res = await this.network.fetch(ymlUrl, { timeoutMs: 12e3 });
			if (!res.ok) return this.emit({
				phase: "error",
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `拉取 ${this.state.channel}.yml 失败（HTTP ${res.status}），请确认已上传打包产物`
			});
			const parsed = parseLatestYmlManifest(await res.text());
			if (!parsed.version) return this.emit({
				phase: "error",
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `${this.state.channel}.yml 未包含有效的 version 字段`
			});
			if (compareSemver(parsed.version, this.state.currentVersion) > 0) return this.emit({
				phase: "available",
				availableVersion: parsed.version,
				releaseDate: parsed.releaseDate,
				releaseNotes: parsed.releaseNotes,
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `发现新版本 v${parsed.version}（当前 v${this.state.currentVersion}）`
			});
			return this.emit({
				phase: "not_available",
				availableVersion: null,
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `当前已是最新版本 v${this.state.currentVersion}（远端版本 v${parsed.version}）`
			});
		} catch (err) {
			return this.emit({
				phase: "error",
				checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
				message: `无法连接更新服务器：${err instanceof Error ? err.message : String(err)}`
			});
		}
	}
	async downloadUpdate() {
		if (!this.state.isPackaged || !this.updater) return this.emit({
			phase: "error",
			message: "仅通过 Windows 安装包（Setup.exe）安装后的正式版支持应用内增量下载升级"
		});
		try {
			this.emit({
				phase: "downloading",
				downloadPercent: 0,
				message: "开始下载升级包…"
			});
			await this.updater.downloadUpdate();
			return this.state;
		} catch (err) {
			return this.emit({
				phase: "error",
				message: `下载升级包失败：${err instanceof Error ? err.message : String(err)}`
			});
		}
	}
	quitAndInstall() {
		if (!this.state.isPackaged || !this.updater || this.state.phase !== "downloaded") return {
			ok: false,
			message: "暂无已下载完成的升级包可供安装"
		};
		this.onBeforeQuitAndInstall?.();
		setTimeout(() => {
			this.updater?.quitAndInstall(false, true);
		}, 300);
		return {
			ok: true,
			message: "正在退出并启动自动安装升级…"
		};
	}
};
module.exports = { DEFAULT_UPDATE_FEED_URL, validateUpdateFeedUrl, compareSemver, parseLatestYmlManifest, tryLoadElectronUpdater, AutoUpdateService };
