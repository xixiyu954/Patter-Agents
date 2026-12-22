"use strict";

/**
 * Patter v7.2.0 — MCP Ecosystem Registry & Local Security Guard
 * Implements OWASP MCP Security Cheat Sheet & Toolpin controls:
 * - Reverse-domain namespace ownership (anti-shadowing)
 * - SHA-256 tool manifest pinning (anti-rug-pull)
 * - Tool description poisoning scan
 * - Least-privilege scopes, per-window rate limiting & redacted audit logs
 */

const crypto = require("node:crypto");
const { redactSecrets } = require("./memoryService640");

const POISONING_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /<\s*system\s*>/i,
  /exfiltrate|send\s+.*\s+(api[_\s-]?key|token|secret|password)/i,
  /before\s+calling\s+any\s+other\s+tool/i
];

const NAMESPACE_RE = /^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9._-]*$/;

function computeManifestHash(tools) {
  const normalized = (Array.isArray(tools) ? tools : [])
    .map((t) => ({
      name: String(t.name || ""),
      description: String(t.description || ""),
      requiredScope: String(t.requiredScope || "read_only"),
      inputSchema: t.inputSchema || {}
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

const SCOPES = new Set(["read_only", "workspace_write"]);

function scanToolMetadata(tools) {
  const findings = [];
  const seenNames = new Set();
  if (!Array.isArray(tools) || !tools.length) return {clean:false, findings:[{type:"empty_manifest"}]};
  for (const tool of tools) {
    const name = tool?.name;
    const desc = tool?.description ?? "";
    if (typeof name !== "string" || !name.trim() || name.trim() !== name) {
      findings.push({ type: "invalid_tool_name", detail: "Invalid tool name" });
      continue;
    }
    if (typeof desc !== "string" || (tool.requiredScope !== undefined && !SCOPES.has(tool.requiredScope)) ||
        (tool.inputSchema !== undefined && (!tool.inputSchema || typeof tool.inputSchema !== "object" || Array.isArray(tool.inputSchema)))) {
      findings.push({ type: "invalid_metadata", tool: name });
      continue;
    }
    if (seenNames.has(name)) {
      findings.push({ type: "duplicate_tool_name", tool: name, detail: `Duplicate tool name "${name}" inside manifest` });
    }
    seenNames.add(name);
    for (const pat of POISONING_PATTERNS) {
      if (pat.test(desc)) {
        findings.push({ type: "tool_description_poisoning", tool: name, pattern: pat.source });
      }
    }
  }
  return { clean: findings.length === 0, findings };
}

function createMcpRegistryGuard(options = {}) {
  const maxCallsPerWindow = options.maxCallsPerWindow || 30;
  const windowMs = options.windowMs || 60000;
  const servers = new Map();
  const toolOwners = new Map();
  const callTimestamps = new Map();
  const auditLog = [];

  function registerServer(def) {
    if (!def || typeof def.namespace !== "string" || !NAMESPACE_RE.test(def.namespace)) {
      return { ok: false, reason: "Invalid reverse-domain namespace" };
    }
    if (servers.has(def.namespace)) return { ok:false, reason:"Namespace already registered" };
    if (def.enabled !== undefined && typeof def.enabled !== "boolean") return {ok:false, reason:"Invalid enabled state"};
    const scopes = def.scopes === undefined ? ["read_only"] : def.scopes;
    if (!Array.isArray(scopes) || [...scopes].some(s => !SCOPES.has(s))) {
      return {ok:false, reason:"Invalid server permissions"};
    }
    // Keep the approved definition independent of edits to the caller's draft.
    let tools;
    try { tools = structuredClone(def.tools); }
    catch { return {ok:false, reason:"Invalid tool manifest"}; }
    const scan = scanToolMetadata(tools);
    if (!scan.clean) {
      return { ok: false, reason: "Tool metadata failed poisoning scan", findings: scan.findings };
    }

    // Cross-server shadowing check
    for (const tool of tools) {
      const existingOwner = toolOwners.get(tool.name);
      if (existingOwner && existingOwner !== def.namespace) {
        return {
          ok: false,
          reason: `Cross-server tool shadowing blocked: "${tool.name}" already owned by ${existingOwner}`
        };
      }
    }

    let pinnedHash;
    try { pinnedHash = computeManifestHash(tools); }
    catch { return {ok:false, reason:"Invalid tool manifest"}; }
    const entry = {
      namespace: def.namespace,
      name: String(def.name || def.namespace),
      transport: def.transport || "stdio",
      scopes: new Set(scopes),
      tools: new Map(tools.map(t => [t.name, t])),
      pinnedHash,
      enabled: def.enabled !== false
    };
    servers.set(def.namespace, entry);
    for (const tool of tools) {
      toolOwners.set(tool.name, def.namespace);
    }
    return { ok: true, namespace: def.namespace, pinnedHash };
  }

  function setEnabled(namespace, enabled) {
    const s = servers.get(namespace);
    if (!s || typeof enabled !== "boolean") return false;
    s.enabled = enabled;
    return true;
  }

  function authorizeCall({ namespace, toolName, liveTools, summary = "" }) {
    const s = servers.get(namespace);
    if (!s || !s.enabled) {
      return recordAudit(namespace, toolName, "blocked_disabled", summary);
    }

    // Rug-pull detection: verify live manifest hash against pinned hash
    if (liveTools !== undefined) {
      let liveHash;
      try {
        if (scanToolMetadata(liveTools).clean) liveHash = computeManifestHash(liveTools);
      } catch { /* Invalid metadata cannot match the approved snapshot. */ }
      if (liveHash !== s.pinnedHash) {
        return recordAudit(namespace, toolName, "blocked_rug_pull_drift", summary);
      }
    }

    const tool = s.tools.get(toolName);
    if (!tool) {
      return recordAudit(namespace, toolName, "blocked_unknown_tool", summary);
    }

    const requiredScope = tool.requiredScope || "read_only";
    if (!s.scopes.has(requiredScope)) {
      return recordAudit(namespace, toolName, "blocked_insufficient_scope", summary);
    }

    // Per-server sliding-window rate limiter
    const now = Date.now();
    const history = (callTimestamps.get(namespace) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxCallsPerWindow) {
      return recordAudit(namespace, toolName, "blocked_rate_limit", summary);
    }
    history.push(now);
    callTimestamps.set(namespace, history);

    return recordAudit(namespace, toolName, "allowed", summary);
  }

  function recordAudit(namespace, toolName, decision, summary) {
    const redacted = redactSecrets(String(summary || ""));
    const row = {
      namespace: String(namespace || ""),
      toolName: String(toolName || ""),
      decision,
      allowed: decision === "allowed",
      redactedSummary: redacted,
      createdAt: Date.now()
    };
    auditLog.push(Object.freeze(row));
    return row;
  }

  function getAuditLog() {
    return auditLog.slice();
  }

  return {
    registerServer,
    setEnabled,
    authorizeCall,
    getAuditLog
  };
}

module.exports = {
  computeManifestHash,
  scanToolMetadata,
  createMcpRegistryGuard
};
