// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agents/agentConnectorRegistry.ts
let node_child_process = require("node:child_process");
let node_util = require("node:util");
// D:/反重力/antigravity/scratch/patter/src/main/services/agents/agentConnectorRegistry.ts
var execFileAsync$3 = (0, node_util.promisify)(node_child_process.execFile);
// Stage 1+2 (PR-3): controlled Windows CLI execution for .cmd/.bat shims.
const { execCliBinarySafely } = require("../../../stage12/main/security/safeExecWindows.js");
async function detectOptionalCli(cmd) {
	try {
		const { stdout } = await execFileAsync$3("where.exe", [cmd], {
			timeout: 2500,
			windowsHide: true
		});
		const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
		if (!first) return {
			installed: false,
			path: null,
			version: null
		};
		let version = null;
		try {
			const verRes = process.platform === "win32" && /\.(cmd|bat)$/i.test(first) ? await execCliBinarySafely(first, ["--version"], { timeoutMs: 2500, env: process.env }) : await execFileAsync$3(first, ["--version"], {
				timeout: 2500,
				windowsHide: true
			});
			version = (verRes.stdout || verRes.stderr || "").trim().split(/\r?\n/)[0]?.slice(0, 48) || null;
		} catch {
			version = null;
		}
		return {
			installed: true,
			path: first,
			version
		};
	} catch {
		return {
			installed: false,
			path: null,
			version: null
		};
	}
}
var AgentConnectorRegistry = class {
	db;
	toolAdapter;
	constructor(db, toolAdapter) {
		this.db = db;
		this.toolAdapter = toolAdapter;
	}
	/**
	* Antumi 式统一连接器视图：
	* 1. 中转站账号（登录态 + 余额 + 密钥）
	* 2. 外部智能体 CLI（Antigravity / Codex / Claude Code / Gemini CLI）
	* 3. 远程服务（OpenAI 兼容远程 Agent & Remote MCP）
	*/
	async listAll() {
		const connectors = [];
		const sites = this.db.listSites();
		const apiKeys = this.db.listApiKeys().filter((k) => k.enabled);
		const keysBySite = /* @__PURE__ */ new Map();
		for (const k of apiKeys) keysBySite.set(k.siteId, (keysBySite.get(k.siteId) ?? 0) + 1);
		for (const site of sites) {
			if (!site.baseUrl) continue;
			const keyCount = keysBySite.get(site.id) ?? 0;
			const connected = keyCount > 0 || site.hasLoginSession;
			const balanceText = site.balanceUsd !== null ? `$${site.balanceUsd.toFixed(2)}` : null;
			connectors.push({
				id: `relay:${site.id}`,
				category: "relay",
				displayName: site.name,
				description: `${site.panelKind.toUpperCase()} 中转站 · 支持应用内登录同步余额、分组与订阅`,
				status: connected ? "connected" : "not_authorized",
				statusLabel: keyCount > 0 && site.hasLoginSession ? `已登录 · ${keyCount} 把密钥` : keyCount > 0 ? `已配 ${keyCount} 把密钥` : site.hasLoginSession ? "已登录站点（待配 Key）" : "未授权",
				version: null,
				endpointOrPath: site.baseUrl,
				managedByExternal: false,
				capabilities: [
					"应用内登录同步",
					"模型选型直连",
					"分组比价"
				],
				siteId: site.id,
				balanceText,
				actionHint: site.hasLoginSession ? "一键同步余额与分组" : "打开登录窗口或添加密钥"
			});
		}
		const [env, claudeCli, geminiCli, openCodeCli, aiderCli] = await Promise.all([
			this.toolAdapter.detectEnvironment(),
			detectOptionalCli("claude"),
			detectOptionalCli("gemini"),
			detectOptionalCli("opencode"),
			detectOptionalCli("aider")
		]);
		connectors.push({
			id: "ext:antigravity",
			category: "external_agent",
			displayName: "Antigravity（反重力）",
			description: "接管本机已安装的 Antigravity agy CLI 与 MCP，零中转站额度消耗即可执行复杂分析与代码评审。",
			status: env.antigravity.cliInstalled ? "connected" : env.antigravity.desktopInstalled ? "detected" : "not_installed",
			statusLabel: env.antigravity.cliInstalled ? env.antigravity.patterMcpRegistered ? "CLI + MCP 已就绪" : "CLI 已就绪" : env.antigravity.desktopInstalled ? "已装桌面端（未检出 CLI）" : "未检出",
			version: env.antigravity.cliVersion,
			endpointOrPath: env.antigravity.cliPath ?? env.antigravity.desktopPath,
			managedByExternal: true,
			capabilities: [
				"本机零额度调用",
				"MCP 双向接入",
				"共享全局 Skills"
			],
			actionHint: env.antigravity.patterMcpRegistered ? "测试 CLI 连通性" : "一键写入 Patter MCP 配置"
		});
		connectors.push({
			id: "ext:codex",
			category: "external_agent",
			displayName: "OpenAI Codex CLI",
			description: "将本机 Codex CLI 接入 Patter 本地网关（127.0.0.1:8787），自动按最省钱中转站分组路由。",
			status: env.codex.installed ? env.codex.configTomlExists ? "connected" : "detected" : "not_installed",
			statusLabel: env.codex.installed ? env.codex.currentBaseUrl?.includes("127.0.0.1") ? "已接入 Patter 网关" : "已检出（待切换网关）" : "未安装",
			version: env.codex.version,
			endpointOrPath: env.codex.binaryPath ?? env.codex.configDir,
			managedByExternal: true,
			capabilities: [
				"网关自动切站",
				"config.toml 一键写入",
				"自动备份回滚"
			],
			actionHint: env.codex.installed ? "一键写入网关配置" : "安装 @openai/codex 后点击刷新"
		});
		connectors.push({
			id: "ext:claude-code",
			category: "external_agent",
			displayName: "Claude Code CLI",
			description: "检测本机 Claude Code CLI，可通过 Patter 本地 Anthropic 兼容网关复用中转站 Claude 通道。",
			status: claudeCli.installed ? "detected" : "not_installed",
			statusLabel: claudeCli.installed ? "已检出 CLI" : "未安装",
			version: claudeCli.version,
			endpointOrPath: claudeCli.path,
			managedByExternal: true,
			capabilities: ["Anthropic 网关兼容", "多中转站比价路由"],
			actionHint: claudeCli.installed ? "在终端配置 ANTHROPIC_BASE_URL=http://127.0.0.1:8787" : "可选外部 CLI（安装后自动识别）"
		});
		connectors.push({
			id: "ext:gemini-cli",
			category: "external_agent",
			displayName: "Gemini CLI",
			description: "检测本机 Google Gemini CLI，并共享 ~/.gemini/config/skills 技能目录。",
			status: geminiCli.installed ? "detected" : "not_installed",
			statusLabel: geminiCli.installed ? "已检出 CLI" : "未安装",
			version: geminiCli.version,
			endpointOrPath: geminiCli.path,
			managedByExternal: true,
			capabilities: ["共享技能目录", "联网代理协同"],
			actionHint: geminiCli.installed ? "已自动同步技能目录" : "可选外部 CLI（安装后自动识别）"
		});
		connectors.push({
			id: "ext:opencode",
			category: "external_agent",
			displayName: "OpenCode CLI",
			description: "检测本机开源终端编码智能体 OpenCode，可直接对接 Patter 本地 OpenAI 兼容比价网关。",
			status: openCodeCli.installed ? "detected" : "not_installed",
			statusLabel: openCodeCli.installed ? "已检出 CLI" : "未安装",
			version: openCodeCli.version,
			endpointOrPath: openCodeCli.path,
			managedByExternal: true,
			capabilities: ["OpenAI 网关兼容", "多中转站路由"],
			actionHint: openCodeCli.installed ? "配置 OPENAI_BASE_URL=http://127.0.0.1:8787/v1" : "可选外部 CLI（安装后自动识别）"
		});
		connectors.push({
			id: "ext:aider",
			category: "external_agent",
			displayName: "Aider CLI",
			description: "检测本机 Aider AI 编程助手，支持通过 Patter 本地网关自动路由至最低成本代码模型。",
			status: aiderCli.installed ? "detected" : "not_installed",
			statusLabel: aiderCli.installed ? "已检出 CLI" : "未安装",
			version: aiderCli.version,
			endpointOrPath: aiderCli.path,
			managedByExternal: true,
			capabilities: ["Git 自动提交协同", "OpenAI 网关兼容"],
			actionHint: aiderCli.installed ? "启动时附加 --openai-api-base http://127.0.0.1:8787/v1" : "可选外部 CLI（安装后自动识别）"
		});
		for (const remote of this.db.v3.listRemoteConnectors()) connectors.push({
			id: remote.id,
			category: "remote_service",
			displayName: remote.displayName,
			description: remote.notes || `自定义远程 ${remote.protocol.toUpperCase()} 智能体 / MCP 端点`,
			status: remote.enabled ? "connected" : "not_authorized",
			statusLabel: `${remote.protocol.toUpperCase()} · ${remote.hasSecret ? "已加密凭证" : "无密钥"}`,
			version: null,
			endpointOrPath: remote.endpointUrl,
			managedByExternal: false,
			capabilities: [remote.protocol === "mcp" ? "Remote MCP" : "远程模型推理", "遵循全局代理"],
			actionHint: "可随时移除或测试连通"
		});
		return connectors;
	}
};
module.exports = { execFileAsync$3, detectOptionalCli, AgentConnectorRegistry };
