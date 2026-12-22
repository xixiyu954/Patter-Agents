// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/desktop/desktopLifecycleService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let electron = require("electron");
// D:/反重力/antigravity/scratch/patter/src/main/desktop/desktopLifecycleService.ts
var DEFAULT_GLOBAL_SHORTCUT = "CommandOrControl+Alt+Space";
function resolveBrandIconPath(fileName) {
	const candidates = [
		(0, node_path.join)(process.resourcesPath, "brand", fileName),
		(0, node_path.join)(electron.app.getAppPath(), "resources", "brand", fileName),
		(0, node_path.join)(process.cwd(), "resources", "brand", fileName),
		(0, node_path.join)(__dirname, "../../../resources/brand" /* Phase0: __dirname depth adjusted for split layout, was "../../resources/brand" */, fileName)
	];
	for (const p of candidates) if ((0, node_fs.existsSync)(p)) return p;
	return null;
}
var DesktopLifecycleService = class {
	db;
	network;
	callbacks;
	tray = null;
	quitReason = "none";
	shortcutRegistered = false;
	shortcutError = null;
	activeShortcut;
	closeToTray;
	isHeadlessTest;
	constructor(db, network, callbacks) {
		this.db = db;
		this.network = network;
		this.callbacks = callbacks;
		this.isHeadlessTest = process.argv.includes("--p3-accept") || process.argv.includes("--p1-accept") || process.argv.includes("--smoke-test");
		this.activeShortcut = db.getSetting("desktop_global_shortcut", DEFAULT_GLOBAL_SHORTCUT);
		this.closeToTray = db.getSetting("desktop_close_to_tray", "true") !== "false";
	}
	// Stage 5 (PR-19): tray emergency-stop entry. HUD must never be the
	// only way to stop GUI automation; the tray item appears once the
	// stage-5 facade registers its handler.
	setEmergencyStopHandler(fn) {
		this.emergencyStopHandler = typeof fn === "function" ? fn : null;
		this.refreshTrayMenu();
	}
	getQuitReason() {
		return this.quitReason;
	}
	setQuitReason(reason) {
		this.quitReason = reason;
	}
	shouldInterceptCloseToTray() {
		if (this.isHeadlessTest) return false;
		if (this.quitReason !== "none") return false;
		return this.closeToTray && Boolean(this.tray);
	}
	getPreferences() {
		return {
			globalShortcut: this.activeShortcut,
			closeToTray: this.closeToTray,
			shortcutRegistered: this.shortcutRegistered,
			shortcutError: this.shortcutError
		};
	}
	setPreferences(patch) {
		if (patch.closeToTray !== void 0) {
			this.closeToTray = Boolean(patch.closeToTray);
			this.db.setSetting("desktop_close_to_tray", this.closeToTray ? "true" : "false");
		}
		if (patch.globalShortcut !== void 0) {
			const nextShortcut = patch.globalShortcut.trim();
			this.registerShortcut(nextShortcut);
			this.db.setSetting("desktop_global_shortcut", this.activeShortcut);
		}
		this.refreshTrayMenu();
		return this.getPreferences();
	}
	initialize() {
		if (this.isHeadlessTest) return;
		this.createTray();
		this.registerShortcut(this.activeShortcut);
		this.network.onChange(() => {
			this.refreshTrayMenu();
		});
	}
	dispose() {
		// Stage 5: release only this service's own shortcut. The GUI
		// emergency kill switch (PR-19) is registered by another owner;
		// unregistering everything would silently remove that protection.
		try {
			if (this.registeredAccelerator) electron.globalShortcut.unregister(this.registeredAccelerator);
		} catch {}
		this.registeredAccelerator = null;
		this.shortcutRegistered = false;
		if (this.tray) {
			this.tray.destroy();
			this.tray = null;
		}
	}
	showAndFocus(action) {
		const win = this.callbacks.getMainWindow() ?? this.callbacks.ensureMainWindow();
		if (win.isMinimized()) win.restore();
		if (!win.isVisible()) win.show();
		win.focus();
		if (action) this.callbacks.dispatchAction(action);
	}
	toggleWindowVisibility() {
		const win = this.callbacks.getMainWindow();
		if (!win || win.isDestroyed()) {
			this.showAndFocus({ type: "focus-composer" });
			return;
		}
		if (win.isVisible() && win.isFocused()) win.hide();
		else this.showAndFocus({ type: "focus-composer" });
	}
	registerShortcut(accelerator) {
		// Stage 5: only release our own previous registration (see dispose).
		try {
			if (this.registeredAccelerator) electron.globalShortcut.unregister(this.registeredAccelerator);
		} catch {}
		this.registeredAccelerator = null;
		this.activeShortcut = accelerator;
		this.shortcutRegistered = false;
		this.shortcutError = null;
		if (!accelerator) return;
		try {
			if (electron.globalShortcut.register(accelerator, () => {
				this.toggleWindowVisibility();
			})) {
				this.registeredAccelerator = accelerator;
				this.shortcutRegistered = true;
				this.shortcutError = null;
			} else {
				this.shortcutRegistered = false;
				this.shortcutError = `快捷键「${accelerator}」可能已被其他软件占用，请在设置中更换组合键`;
			}
		} catch (err) {
			this.shortcutRegistered = false;
			this.shortcutError = `快捷键格式无效：${err instanceof Error ? err.message : String(err)}`;
		}
	}
	createTray() {
		if (this.tray) return;
		const iconPath = resolveBrandIconPath("tray.ico") ?? resolveBrandIconPath("patter.ico") ?? resolveBrandIconPath("tray-32.png");
		const icon = iconPath ? electron.nativeImage.createFromPath(iconPath) : electron.nativeImage.createEmpty();
		this.tray = new electron.Tray(icon);
		this.tray.setToolTip("Patter · 淅语 — AI 多代理工作台");
		this.tray.on("click", () => {
			this.showAndFocus({ type: "focus-composer" });
		});
		this.tray.on("double-click", () => {
			this.showAndFocus({ type: "focus-composer" });
		});
		this.refreshTrayMenu();
	}
	refreshTrayMenu() {
		if (!this.tray) return;
		const net = this.network.getSettings();
		const profileKind = net.activeProfile.kind;
		const shortcutLabel = this.activeShortcut ? ` (${this.activeShortcut.replace("CommandOrControl", "Ctrl")})` : "";
		const menu = electron.Menu.buildFromTemplate([
			{
				label: `打开淅语${shortcutLabel}`,
				click: () => this.showAndFocus({ type: "focus-composer" })
			},
			{
				label: "新建对话任务",
				click: () => this.showAndFocus({ type: "new-task" })
			},
			{ type: "separator" },
			{
				label: "网络代理模式",
				submenu: [
					{
						label: "跟随系统代理（推荐）",
						type: "radio",
						checked: profileKind === "system",
						click: () => void this.network.applyProfile({ kind: "system" })
					},
					{
						label: "直连网络（不走代理）",
						type: "radio",
						checked: profileKind === "direct",
						click: () => void this.network.applyProfile({ kind: "direct" })
					},
					...net.activeProfile.kind === "http" || net.activeProfile.kind === "https" || net.activeProfile.kind === "socks5" ? [{
						label: `自定义 ${net.activeProfile.kind.toUpperCase()} (${net.activeProfile.host}:${net.activeProfile.port})`,
						type: "radio",
						checked: true
					}] : []
				]
			},
			{
				label: "检查软件更新",
				click: () => this.showAndFocus({ type: "check-update" })
			},
			{
				label: "偏好设置",
				click: () => this.showAndFocus({ type: "open-settings" })
			},
			...(this.emergencyStopHandler ? [{
				label: "紧急停止桌面操控",
				click: () => {
					try { this.emergencyStopHandler("tray"); } catch {}
				}
			}] : []),
			{ type: "separator" },
			{
				label: "退出淅语",
				click: () => {
					this.setQuitReason("user-exit");
					this.callbacks.requestQuit("user-exit");
				}
			}
		]);
		this.tray.setContextMenu(menu);
	}
};
module.exports = { DEFAULT_GLOBAL_SHORTCUT, resolveBrandIconPath, DesktopLifecycleService };
