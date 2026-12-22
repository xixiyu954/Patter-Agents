"use strict";
// Stage 5 (PR-20) HUD preload: minimal privilege, single-file sandbox
// preload. Exposes only HUD state subscription + pause/emergency-stop;
// never the main window's 161-channel surface. Main verifies the sender
// is the HUD webContents before acting.
let electron = require("electron");
electron.contextBridge.exposeInMainWorld("patterHud", {
	onState: (cb) => {
		const handler = (_e, payload) => cb(payload);
		electron.ipcRenderer.on("patter:hud:state", handler);
		return () => electron.ipcRenderer.removeListener("patter:hud:state", handler);
	},
	getState: () => electron.ipcRenderer.invoke("patter:hud:getState"),
	togglePause: () => electron.ipcRenderer.invoke("patter:hud:togglePause"),
	emergencyStop: () => electron.ipcRenderer.invoke("patter:hud:emergencyStop")
});
