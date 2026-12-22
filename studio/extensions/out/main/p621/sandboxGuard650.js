"use strict";

/*
 * Patter v6.5.0 (Round 4) — 外部 Agent 安全沙箱与二次审核护栏
 * 借鉴：OpenClaw ClawHavoc/提示注入安全教训、Hermes Agent 危险命令二次审核、
 *      OpenHands 隔离执行边界，真正强制落实 ui_external_agent_boundary="task-only"。
 */

const fs = require("node:fs");
const path = require("node:path");

const BLOCKED_COMMAND_PATTERNS = [
  { id: "destructive-rm", re: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(\/|\*|\.\.)/i, reason: "禁止递归强制删除根目录或上级目录" },
  { id: "windows-del-tree", re: /\b(rmdir|rd)\s+\/s\s+\/q|\bdel\s+\/f\s+\/s\s+\/q/i, reason: "禁止无确认批量强制删除目录树" },
  { id: "pipe-to-shell", re: /\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(sh|bash|zsh|pwsh|powershell|iex)\b/i, reason: "禁止远程脚本直接管道执行" },
  { id: "release-latest-yml", re: /latest\.yml|patter-releases/i, reason: "命中发布红线：禁止外部 Agent 触碰正式通道 latest.yml 或发布桶" },
  { id: "junction-delete", re: /(rmdir|unlink|Remove-Item).*(\\AppData\\Roaming\\patter|Patter-Data)/i, reason: "命中数据红线：禁止删除 Patter junction 联接或数据目录" }
];

const CONFIRM_COMMAND_PATTERNS = [
  { id: "git-force-push", re: /\bgit\s+push\b.*(--force|-f\b)/i, reason: "强推 Git 分支需人工二次确认" },
  { id: "pkg-global-install", re: /\b(npm\s+i(nstall)?\s+-g|pip\s+install|choco\s+install|winget\s+install)\b/i, reason: "全局安装软件包需人工确认" },
  { id: "network-upload", re: /\b(curl|scp|rsync)\b.*(-F\b|-d\b|--data|--upload-file)/i, reason: "向外网上传本地数据需人工确认" }
];

const SENSITIVE_PATH_SEGMENTS = [
  ".ssh",
  ".aws",
  ".gnupg",
  "patter-data",
  "patter-bootstrap",
  ".env"
];

function evaluateCommand(command) {
  const cmd = typeof command === "string" && !command.includes("\0") ? command.trim() : "";
  if (!cmd) return { decision: "blocked", ruleId: "empty", reason: "空命令拒绝执行" };

  for (const rule of BLOCKED_COMMAND_PATTERNS) {
    if (rule.re.test(cmd)) {
      return { decision: "blocked", ruleId: rule.id, reason: rule.reason };
    }
  }
  for (const rule of CONFIRM_COMMAND_PATTERNS) {
    if (rule.re.test(cmd)) {
      return { decision: "needs_confirmation", ruleId: rule.id, reason: rule.reason };
    }
  }
  // A missing deny-list match alone is not authorization to run a command.
  if (["git status", "git diff --stat", "node --version", "npm run verify:621-b1"].includes(cmd)) {
    return { decision: "allow", ruleId: null, reason: "命令通过静态预检，尚未执行" };
  }
  return { decision: "needs_confirmation", ruleId: "unlisted", reason: "未登记的命令需要单独确认" };
}

function resolveTarget(target) {
  // Resolve the closest existing parent as well for a file yet to be created.
  const missing = [];
  let current = target;
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...missing);
    } catch (error) {
      if (error.code !== "ENOENT" || path.dirname(current) === current) throw error;
      missing.unshift(path.basename(current));
      current = path.dirname(current);
    }
  }
}

function evaluatePathAccess(request) {
  const { targetPath, taskWorkspaceDir, boundary = "task-only", operation = "read" } = request || {};
  if (!["task-only", "read-only"].includes(boundary) || !["read", "write"].includes(operation)) {
    return { allowed: false, reason: "未知任务边界或文件操作" };
  }
  if (boundary === "read-only" && operation !== "read") {
    return { allowed: false, reason: "只读任务不允许写入" };
  }
  if (![targetPath, taskWorkspaceDir].every(p => typeof p === "string" && p.trim() && !p.includes("\0"))) {
    return { allowed: false, reason: "无效目标路径或工作区" };
  }
  let realRoot, realTarget;
  try {
    realRoot = fs.realpathSync(taskWorkspaceDir);
    if (!fs.statSync(realRoot).isDirectory()) throw new Error();
    realTarget = resolveTarget(path.resolve(realRoot, targetPath));
  } catch {
    return { allowed: false, reason: "无法核验本地工作区或目标路径" };
  }
  const lower = realTarget.toLowerCase();

  for (const seg of SENSITIVE_PATH_SEGMENTS) {
    if (lower.includes(path.sep + seg) || lower.endsWith(seg)) {
      return { allowed: false, reason: `路径命中敏感目录/凭据黑名单 (${seg})` };
    }
  }

  const rel = path.relative(realRoot, realTarget);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    return { allowed: false, reason: "任务边界拦截：目标路径超出当前任务工作区" };
  }

  return { allowed: true, realTarget };
}

function wrapUntrustedInput(sourceLabel, rawText) {
  const label = String(sourceLabel || "external").replace(/[^A-Za-z0-9_.:-]/g, "_");
  const safe = String(rawText || "").replace(/<\/untrusted_data>/gi, "[/untrusted_data]");
  return `<untrusted_data source="${label}">\n${safe}\n</untrusted_data>`;
}

module.exports = {
  evaluateCommand,
  evaluatePathAccess,
  wrapUntrustedInput
};
