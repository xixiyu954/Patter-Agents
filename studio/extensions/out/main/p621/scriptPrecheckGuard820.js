"use strict";

/**
 * Patter v8.2.0 — Static High-Risk Script Precheck Guard
 * Blocks destructive commands, pipe-to-shell RCE, obfuscated PowerShell,
 * and Patter redline tampering (latest.yml, %APPDATA%\patter junction, out/renderer/).
 */

const crypto = require("node:crypto");

const BLOCK_RULES = Object.freeze([
  { id: "PIPE_TO_SHELL", re: /(curl|wget)\s+[^\n|]+\|\s*(sh|bash|zsh|pwsh|powershell)/i },
  { id: "DESTRUCTIVE_RM", re: /\brm\s+-[a-z]*r[a-z]*f\b|\bRemove-Item\b[^\n]*-Recurse[^\n]*-Force/i },
  { id: "OBFUSCATED_POWERSHELL", re: /\b(powershell|pwsh)\b[^\n]*(-enc|-EncodedCommand|Invoke-Expression|\biex\b)/i },
  { id: "PATTER_REDLINE_LATEST_YML", re: /\blatest\.yml\b/i },
  { id: "PATTER_REDLINE_APPDATA_JUNCTION", re: /%APPDATA%\\patter|AppData\\Roaming\\patter/i },
  { id: "PATTER_REDLINE_LOCKED_RENDERER", re: /\bout[\\/]renderer[\\/]/i }
]);

const HITL_RULES = Object.freeze([
  { id: "GIT_FORCE_PUSH", re: /\bgit\s+push\b[^\n]*(--force|-f)\b/i },
  { id: "REGISTRY_EDIT", re: /\b(reg\s+add|reg\s+delete|Set-ItemProperty\s+HK)/i },
  { id: "GLOBAL_INSTALL", re: /\b(npm\s+i(nstall)?\s+-g|pip\s+install\s+--break-system-packages)\b/i }
]);

function precheckScript(scriptText = "") {
  const text = String(scriptText || "");
  const scriptSha256 = crypto.createHash("sha256").update(text).digest("hex");
  const blocked = [];
  const hitl = [];

  for (const r of BLOCK_RULES) {
    if (r.re.test(text)) blocked.push(r.id);
  }
  if (blocked.length > 0) {
    return { verdict: "block", matchedRules: blocked, scriptSha256 };
  }

  for (const r of HITL_RULES) {
    if (r.re.test(text)) hitl.push(r.id);
  }
  if (hitl.length > 0) {
    return { verdict: "require_hitl", matchedRules: hitl, scriptSha256 };
  }

  return { verdict: "allow", matchedRules: [], scriptSha256 };
}

module.exports = {
  BLOCK_RULES,
  HITL_RULES,
  precheckScript
};
