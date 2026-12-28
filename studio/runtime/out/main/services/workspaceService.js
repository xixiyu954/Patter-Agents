// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/workspaceService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let electron = require("electron");
let node_child_process = require("node:child_process");
let node_util = require("node:util");
const { isSensitiveRelativePath, resolveExistingPathInWorkspace } = require("../security/pathSafety.js");
// Stage 1+2 (PR-11): BFS scan / line reader / repo map (flagged). The v5
// path-safety boundary stays authoritative; the new code only adds limits.
const workspaceIntelligence = require("../../stage12/main/services/workspaceIntelligence.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/workspaceService.ts
var execFileAsync = (0, node_util.promisify)(node_child_process.execFile);
var IGNORED_DIRS = /* @__PURE__ */ new Set([
	"node_modules",
	".git",
	"dist",
	"out",
	".next",
	".vite",
	"__pycache__",
	".venv",
	"target",
	"build"
]);
async function runGit(cwd, args) {
	try {
		const { stdout } = await execFileAsync("git", args, {
			cwd,
			timeout: 3e3,
			windowsHide: true
		});
		return stdout.trim() || null;
	} catch {
		return null;
	}
}
var WorkspaceService = class {
	flags = disabledFeatureFlags();
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	async pickFolder() {
		const res = await electron.dialog.showOpenDialog({
			title: "选择工作区项目文件夹 — Patter 淅语",
			properties: ["openDirectory"]
		});
		if (res.canceled || !res.filePaths[0]) return null;
		return this.inspectFolder(res.filePaths[0]);
	}
	async inspectFolder(rootPath) {
		if (!rootPath || !(0, node_fs.existsSync)(rootPath)) return null;
		const absRoot = (0, node_path.resolve)(rootPath);
		if (this.flags.isEnabled("workspaceIntelligence")) {
			const rawScan = await workspaceIntelligence.scanWorkspaceBfs(absRoot, { maxDepth: 8, maxEntries: 3000, timeBudgetMs: 1500 });
			// Same sensitive-path policy as readFileSafe for listing/repoMap.
			const scan = { ...rawScan, entries: rawScan.entries.filter((e) => !isSensitiveRelativePath(e.relPath)) };
			const gitBranch = await runGit(absRoot, ["rev-parse", "--abbrev-ref", "HEAD"]);
			const gitStatus = gitBranch ? await runGit(absRoot, ["status", "--short"]) : null;
			const changedCount = gitStatus ? gitStatus.split(/\r?\n/).filter(Boolean).length : 0;
			return {
				rootPath: absRoot,
				folderName: (0, node_path.basename)(absRoot),
				gitBranch,
				changedCount,
				files: scan.entries.map((e) => ({ name: e.name, relPath: e.relPath, isDir: e.isDir, size: e.size })),
				truncated: scan.truncated,
				repoMap: await workspaceIntelligence.buildLightweightRepoMap(scan.rootRealPath, scan.entries)
			};
		}
		const files = [];
		const walk = (dir, depth) => {
			if (depth > 2 || files.length >= 120) return;
			let entries;
			try {
				entries = (0, node_fs.readdirSync)(dir, { withFileTypes: true });
			} catch {
				return;
			}
			entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
			for (const entry of entries) {
				if (files.length >= 120) break;
				if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
				if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
				const full = (0, node_path.join)(dir, entry.name);
				const rel = (0, node_path.relative)(absRoot, full).replace(/\\/g, "/");
				if (entry.isDirectory()) {
					files.push({
						name: entry.name,
						relPath: rel,
						isDir: true,
						size: 0
					});
					walk(full, depth + 1);
				} else {
					let size = 0;
					try {
						size = (0, node_fs.statSync)(full).size;
					} catch {}
					files.push({
						name: entry.name,
						relPath: rel,
						isDir: false,
						size
					});
				}
			}
		};
		walk(absRoot, 0);
		const gitBranch = await runGit(absRoot, [
			"rev-parse",
			"--abbrev-ref",
			"HEAD"
		]);
		const gitStatus = gitBranch ? await runGit(absRoot, ["status", "--short"]) : null;
		const changedCount = gitStatus ? gitStatus.split(/\r?\n/).filter(Boolean).length : 0;
		return {
			rootPath: absRoot,
			folderName: (0, node_path.basename)(absRoot),
			gitBranch,
			changedCount,
			files
		};
	}
	async readFileLines(rootPath, relPath, opts) {
		// PR-11 line reader; gated by the same flag as inspectFolder and
		// bound to the authorized, normalized real path.
		if (!this.flags.isEnabled("workspaceIntelligence")) throw new Error("工作区分行读取未启用（workspaceIntelligence 开关关闭）");
		const { resolvedRealPath, normalizedRelativePath } = resolveExistingPathInWorkspace(rootPath, relPath);
		if (isSensitiveRelativePath(normalizedRelativePath)) throw new Error("拒绝读取敏感配置文件或密钥文件");
		return workspaceIntelligence.readWorkspaceFileLines((0, node_path.dirname)(resolvedRealPath), (0, node_path.basename)(resolvedRealPath), opts);
	}
	readFileSafe(rootPath, relPath) {
		const { resolvedRealPath, normalizedRelativePath } = resolveExistingPathInWorkspace(rootPath, relPath);
		if (isSensitiveRelativePath(normalizedRelativePath)) throw new Error("拒绝读取敏感配置文件或密钥文件");
		const maxBytes = 28e3;
		const buf = (0, node_fs.readFileSync)(resolvedRealPath);
		const truncated = buf.length > maxBytes;
		return {
			relPath: normalizedRelativePath,
			content: (truncated ? buf.subarray(0, maxBytes) : buf).toString("utf8"),
			truncated
		};
	}
};
module.exports = { execFileAsync, IGNORED_DIRS, runGit, WorkspaceService };
