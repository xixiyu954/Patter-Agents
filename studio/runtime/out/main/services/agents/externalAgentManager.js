// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agents/externalAgentManager.ts
let node_fs = require("node:fs");
let node_child_process = require("node:child_process");
let node_util = require("node:util");
const { EXTERNAL_AGENT_CATALOG, getExternalAgentManifest } = require("../../../shared/externalAgentCatalog.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/agents/externalAgentManager.ts
var execFileAsync$2 = (0, node_util.promisify)(node_child_process.execFile);
// Stage 1+2 (PR-3): controlled Windows CLI execution (no shell:true).
const { execCliBinarySafely } = require("../../../stage12/main/security/safeExecWindows.js");
function buildSanitizedEnv(extra) {
	const out = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (!v) continue;
		if (/(_API_KEY|_SECRET|_TOKEN|PATTER_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY)$/i.test(k)) continue;
		out[k] = v;
	}
	if (extra) Object.assign(out, extra);
	return out;
}
function parseVersionString(raw) {
	const line = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
	if (!line) return null;
	const semver = line.match(/v?\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.-]+)?/);
	if (semver) return semver[0].replace(/^v/, "");
	return line.slice(0, 32);
}
var ExternalAgentManager = class {
	db;
	tools;
	network;
	cached = null;
	scanningPromise = null;
	constructor(db, tools, network) {
		this.db = db;
		this.tools = tools;
		this.network = network;
	}
	async list(forceRescan = false) {
		if (!forceRescan && this.cached) return this.mergeWithPersisted(this.cached);
		if (this.scanningPromise) return this.scanningPromise;
		this.scanningPromise = this.scanAllInternal().finally(() => {
			this.scanningPromise = null;
		});
		return this.scanningPromise;
	}
	mergeWithPersisted(records) {
		const configs = this.db.v5.listExternalAgentConfigs();
		const accounts = this.db.v5.listAccounts({ ownerKind: "agent" });
		const acctCountByAgent = /* @__PURE__ */ new Map();
		for (const a of accounts) acctCountByAgent.set(a.ownerId, (acctCountByAgent.get(a.ownerId) ?? 0) + 1);
		return records.map((rec) => {
			const cfg = configs.get(rec.manifest.id);
			const enabled = cfg ? cfg.enabled : true;
			const customPath = cfg?.customPath ?? rec.customPath;
			const gatewayConnected = cfg ? cfg.gatewayConnected : rec.gatewayConnected;
			const installed = rec.installed || Boolean(customPath && (0, node_fs.existsSync)(customPath));
			let status = rec.status;
			let statusLabel = rec.statusLabel;
			if (!installed) {
				status = "not_installed";
				statusLabel = "未安装";
			} else if (!enabled) {
				status = "disabled";
				statusLabel = "已停用";
			} else if (gatewayConnected) {
				status = "ready";
				statusLabel = "已接入网关";
			} else {
				status = "installed";
				statusLabel = "本机已就绪";
			}
			return {
				...rec,
				installed,
				enabled,
				customPath,
				gatewayConnected,
				status,
				statusLabel,
				accountCount: acctCountByAgent.get(rec.manifest.id) ?? 0
			};
		});
	}
	async probeBinary(bin, versionArgs) {
		const env = buildSanitizedEnv();
		const isWin = process.platform === "win32";
		let foundPath = null;
		if ((0, node_fs.existsSync)(bin)) foundPath = bin;
		else try {
			const { stdout } = await execFileAsync$2(isWin ? "where.exe" : "which", [bin], {
				timeout: 1800,
				windowsHide: true,
				env
			});
			const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
			if (first) foundPath = first;
		} catch {
			foundPath = null;
		}
		if (!foundPath) return {
			installed: false,
			detectedPath: null,
			detectedVersion: null
		};
		let detectedVersion = null;
		if (versionArgs.length > 0) try {
			const { stdout, stderr } = isWin && /\.(cmd|bat)$/i.test(foundPath) ? await execCliBinarySafely(foundPath, versionArgs, { timeoutMs: 2200, env }) : await execFileAsync$2(foundPath, versionArgs, {
				timeout: 2200,
				windowsHide: true,
				env
			});
			detectedVersion = parseVersionString(`${stdout}\n${stderr}`);
		} catch {
			detectedVersion = null;
		}
		return {
			installed: true,
			detectedPath: foundPath,
			detectedVersion
		};
	}
	async scanOne(manifest, envReport, customPath) {
		if (customPath && (0, node_fs.existsSync)(customPath)) return this.probeBinary(customPath, manifest.versionArgs);
		if (manifest.id === "ext:antigravity") return {
			installed: envReport.antigravity.cliInstalled || envReport.antigravity.desktopInstalled,
			detectedPath: envReport.antigravity.cliPath ?? envReport.antigravity.desktopPath ?? null,
			detectedVersion: envReport.antigravity.cliVersion ?? null
		};
		if (manifest.id === "ext:codex") return {
			installed: envReport.codex.installed,
			detectedPath: envReport.codex.binaryPath,
			detectedVersion: envReport.codex.version
		};
		for (const bin of manifest.detectBinaries) {
			const res = await this.probeBinary(bin, manifest.versionArgs);
			if (res.installed) return res;
		}
		return {
			installed: false,
			detectedPath: null,
			detectedVersion: null
		};
	}
	async scanAllInternal() {
		const configs = this.db.v5.listExternalAgentConfigs();
		const envReport = await this.tools.detectEnvironment();
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const results = new Array(EXTERNAL_AGENT_CATALOG.length);
		let cursor = 0;
		const concurrency = 4;
		const worker = async () => {
			while (cursor < EXTERNAL_AGENT_CATALOG.length) {
				const idx = cursor++;
				const manifest = EXTERNAL_AGENT_CATALOG[idx];
				const cfg = configs.get(manifest.id);
				const probe = await this.scanOne(manifest, envReport, cfg?.customPath ?? null);
				let gatewayConnected = cfg?.gatewayConnected ?? false;
				if (manifest.id === "ext:antigravity") gatewayConnected = envReport.antigravity.patterMcpRegistered;
				else if (manifest.id === "ext:codex") gatewayConnected = Boolean(envReport.codex.currentBaseUrl?.includes("127.0.0.1"));
				if (probe.installed || cfg) this.db.v5.upsertExternalAgentConfig(manifest.id, {
					detectedPath: probe.detectedPath,
					detectedVersion: probe.detectedVersion,
					gatewayConnected,
					lastDetectedAt: now
				});
				const enabled = cfg ? cfg.enabled : true;
				results[idx] = {
					manifest,
					installed: probe.installed,
					enabled,
					status: !probe.installed ? "not_installed" : !enabled ? "disabled" : gatewayConnected ? "ready" : "installed",
					statusLabel: !probe.installed ? "未安装" : !enabled ? "已停用" : gatewayConnected ? "已接入网关" : "本机已就绪",
					detectedPath: probe.detectedPath,
					customPath: cfg?.customPath ?? null,
					detectedVersion: probe.detectedVersion,
					gatewayConnected,
					accountCount: 0,
					lastDetectedAt: now
				};
			}
		};
		await Promise.all(Array.from({ length: concurrency }, () => worker()));
		this.cached = results;
		return this.mergeWithPersisted(results);
	}
	async setEnabled(agentId, enabled) {
		if (!getExternalAgentManifest(agentId)) throw new Error(`未知外部智能体: ${agentId}`);
		this.db.v5.upsertExternalAgentConfig(agentId, { enabled });
		return this.list(false);
	}
	async setCustomPath(agentId, customPath) {
		if (!getExternalAgentManifest(agentId)) throw new Error(`未知外部智能体: ${agentId}`);
		const clean = customPath?.trim() || null;
		this.db.v5.upsertExternalAgentConfig(agentId, { customPath: clean });
		return this.list(true);
	}
	/**
	* 声明式终端安全安装：
	* 仅允许执行 EXTERNAL_AGENT_CATALOG 内置白名单 installCommand，绝不接受渲染层任意 shell 字符串！
	* 自动继承 Patter 当前代理设置并剥离敏感 API Key。
	*/
	launchInstallInTerminal(agentId) {
		const manifest = getExternalAgentManifest(agentId);
		if (!manifest) return {
			ok: false,
			message: `未找到外部智能体定义：${agentId}`
		};
		if (!manifest.installCommand) return {
			ok: false,
			message: `${manifest.name} 需要从官方页面手动下载安装：${manifest.installDisplayText}`
		};
		const proxyExtra = {};
		const activeProf = (this.network?.getSettings())?.activeProfile;
		if (activeProf && (activeProf.kind === "http" || activeProf.kind === "https" || activeProf.kind === "socks5") && activeProf.host && activeProf.port) {
			const proxyUrl = `${activeProf.kind}://${activeProf.host}:${activeProf.port}`;
			proxyExtra.HTTP_PROXY = proxyUrl;
			proxyExtra.HTTPS_PROXY = proxyUrl;
			proxyExtra.ALL_PROXY = proxyUrl;
			proxyExtra.npm_config_proxy = proxyUrl;
			proxyExtra.npm_config_https_proxy = proxyUrl;
			if (activeProf.bypassLocal !== false) proxyExtra.NO_PROXY = "127.0.0.1,localhost";
		}
		const cmd = manifest.installCommand;
		const env = buildSanitizedEnv(proxyExtra);
		try {
			if (process.platform === "win32") {
				const psScript = [
					`$Host.UI.RawUI.WindowTitle = 'Patter 淅语 · 安装 ${manifest.name.replace(/'/g, "")}'`,
					`Write-Host '=== Patter 淅语外部智能体安装器 ===' -ForegroundColor Cyan`,
					`Write-Host '目标: ${manifest.name.replace(/'/g, "")}'`,
					`Write-Host '命令: ${cmd.replace(/'/g, "''")}' -ForegroundColor Yellow`,
					`Write-Host ''`,
					cmd,
					`Write-Host ''`,
					`Write-Host '执行完毕后，请回到 Patter 淅语点击「重新检测」刷新状态。' -ForegroundColor Green`
				].join("; ");
				(0, node_child_process.spawn)("powershell.exe", [
					"-NoProfile",
					"-NoExit",
					"-Command",
					psScript
				], {
					detached: true,
					stdio: "ignore",
					windowsHide: false,
					env
				}).unref();
			} else (0, node_child_process.spawn)("sh", ["-c", cmd], {
				detached: true,
				stdio: "ignore",
				env
			}).unref();
			return {
				ok: true,
				command: cmd,
				message: `已在终端启动 ${manifest.name} 安装命令（已自动应用当前网络代理配置），完成后点击「重新检测」。`
			};
		} catch (err) {
			return {
				ok: false,
				command: cmd,
				message: `无法唤起终端：${err instanceof Error ? err.message : String(err)}，请复制命令手动安装。`
			};
		}
	}
	async applyGatewayForAgent(agentId, gatewayPort, localKey) {
		const manifest = getExternalAgentManifest(agentId);
		if (!manifest) return {
			ok: false,
			message: `未知外部智能体: ${agentId}`
		};
		if (manifest.gatewayMode === "antigravity_mcp") {
			const res = await this.tools.applyAntigravityMcp(gatewayPort);
			if (res.ok) {
				this.db.v5.upsertExternalAgentConfig(agentId, { gatewayConnected: true });
				await this.list(true);
			}
			return {
				ok: res.ok,
				message: res.message
			};
		}
		if (manifest.gatewayMode === "codex_toml") {
			const res = await this.tools.applyCodexConfig({
				target: "gateway",
				model: "gpt-6.3-astra",
				enableWebsocketV2: false,
				gatewayPort,
				apiKeyPlain: localKey
			});
			if (res.ok) {
				this.db.v5.upsertExternalAgentConfig(agentId, { gatewayConnected: true });
				await this.list(true);
			}
			return {
				ok: res.ok,
				message: res.message
			};
		}
		if (manifest.gatewayMode === "anthropic_env") {
			const snippet = [
				`# 在终端为 ${manifest.name} 注入 Patter 本地比价网关（PowerShell）：`,
				`$env:ANTHROPIC_BASE_URL = "http://127.0.0.1:${gatewayPort}"`,
				`$env:ANTHROPIC_API_KEY = "${localKey}"`
			].join("\n");
			this.db.v5.upsertExternalAgentConfig(agentId, { gatewayConnected: true });
			return {
				ok: true,
				snippet,
				message: `已生成 ${manifest.name} 的 Anthropic 网关环境变量脚本（指向 127.0.0.1:${gatewayPort}）。`
			};
		}
		if (manifest.gatewayMode === "openai_env") {
			const snippet = [
				`# 在终端为 ${manifest.name} 注入 Patter 本地比价网关（PowerShell）：`,
				`$env:OPENAI_BASE_URL = "http://127.0.0.1:${gatewayPort}/v1"`,
				`$env:OPENAI_API_KEY = "${localKey}"`
			].join("\n");
			this.db.v5.upsertExternalAgentConfig(agentId, { gatewayConnected: true });
			return {
				ok: true,
				snippet,
				message: `已生成 ${manifest.name} 的 OpenAI 网关环境变量脚本（指向 127.0.0.1:${gatewayPort}/v1）。`
			};
		}
		return {
			ok: true,
			snippet: manifest.gatewayHint,
			message: `${manifest.name} 使用独立登录态：${manifest.gatewayHint}`
		};
	}
};
module.exports = { execFileAsync$2, buildSanitizedEnv, parseVersionString, ExternalAgentManager };
// Branch ④: managed-process liveness / hard restart (own processes only).
const pt621ManagedProcesses = new Map();

function pt621RememberManagedChild(child, detached = false) {
  try {
    const pid = child?.pid;
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 1 ||
      pid === process.pid ||
      typeof child.once !== "function" ||
      typeof child.kill !== "function"
    ) return child;

    const record = {
      child,
      detached: detached === true,
      terminating: null
    };

    pt621ManagedProcesses.set(pid, record);

    const forget = () => {
      if (pt621ManagedProcesses.get(pid) === record) {
        pt621ManagedProcesses.delete(pid);
      }
    };

    child.once("exit", forget);
    child.once("close", forget);

    return child;
  } catch {
    return child;
  }
}

function isAlive(pid) {
  try {
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 1 ||
      pid === process.pid
    ) return false;

    const record = pt621ManagedProcesses.get(pid);
    if (
      record &&
      (
        record.child.exitCode !== null &&
        record.child.exitCode !== undefined
      )
    ) return false;

    if (record?.child?.signalCode) return false;

    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function killProcessTree(pid) {
  try {
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 1 ||
      pid === process.pid
    ) return false;

    const record = pt621ManagedProcesses.get(pid);

    if (
      !record ||
      record.child.pid !== pid ||
      record.child.exitCode !== null ||
      record.child.signalCode ||
      !isAlive(pid)
    ) return false;

    if (record.terminating) return await record.terminating;

    record.terminating = (async () => {
      try {
        if (
          pt621ManagedProcesses.get(pid) !== record ||
          record.child.exitCode !== null ||
          record.child.signalCode
        ) return false;

        if (process.platform === "win32") {
          const { execFile } = require("node:child_process");
          const path = require("node:path");

          const taskkill = path.join(
            process.env.SystemRoot || "C:\\Windows",
            "System32",
            "taskkill.exe"
          );

          return await new Promise((resolve) => {
            execFile(
              taskkill,
              ["/PID", String(pid), "/T", "/F"],
              {
                windowsHide: true,
                timeout: 10_000,
                shell: false
              },
              (error) => resolve(!error || !isAlive(pid))
            );
          });
        }

        if (record.detached) {
          // Negative PID is permitted only for our own isolated process group.
          process.kill(-pid, "SIGKILL");
          return true;
        }

        // Never kill a shared process group belonging to the Patter process.
        return record.child.kill("SIGKILL") === true;
      } catch {
        return !isAlive(pid);
      }
    })();

    const completed = await record.terminating;
    record.terminating = null;

    if (completed && pt621ManagedProcesses.get(pid) === record) {
      pt621ManagedProcesses.delete(pid);
    }

    return completed;
  } catch {
    return false;
  }
}

module.exports.isAlive = isAlive;
module.exports.killProcessTree = killProcessTree;
