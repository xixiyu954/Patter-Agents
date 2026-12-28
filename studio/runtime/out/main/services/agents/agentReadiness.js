// out/main/services/agents/agentReadiness.js
"use strict";

const { safeId, safeLabel } = require("./agentHealthPrivacy.js");

const LOCAL_ASSEMBLY_NOTE =
  "装配服务尚未就绪，当前依据本地启用密钥及站点判断，未执行实时路由装配。";

const FAILED_ASSEMBLY_NOTE =
  "装配服务暂时不可用，当前依据本地启用密钥及站点判断，未执行实时路由装配。";

const ID_MAP = Object.freeze({
  codex: "codex_cli",
  codex_cli: "codex_cli",
  "claude-code": "claude_cli",
  claude: "claude_cli",
  claude_cli: "claude_cli",
  native: "native"
});

function normalizeAgentId(value) {
  const id = safeId(value, "unknown");
  return Object.prototype.hasOwnProperty.call(ID_MAP, id)
    ? ID_MAP[id]
    : id;
}

function item(id, kind, label) {
  return { id, kind, label };
}

function result(agentId, agentName, config, missing, assemblyNote) {
  return {
    agentId,
    agentName,
    config,
    health: "idle",
    missing,
    schedulable: config === "ready" && missing.length === 0,
    // Blueprint 10: external agents are visually dashed + task-only data.
    external: agentId !== "native",
    ...(assemblyNote ? { assemblyNote } : {})
  };
}

function enabled(record) {
  return Boolean(
    record &&
    typeof record === "object" &&
    record.enabled !== false &&
    record.enabled !== 0 &&
    record.enabled !== "0" &&
    record.disabled !== true &&
    record.deleted !== true &&
    record.revoked !== true &&
    record.status !== "disabled" &&
    record.status !== "revoked" &&
    record.status !== "expired" &&
    record.status !== "deleted"
  );
}

function usableKey(record) {
  if (!enabled(record)) return false;
  if (record.hasSecret === false || record.configured === false) return false;

  if (
    Object.prototype.hasOwnProperty.call(record, "enabled") &&
    ![true, 1, "1", "true"].includes(record.enabled)
  ) return false;

  return true;
}

function usableSite(record) {
  return enabled(record) &&
    record.callable !== false &&
    record.status !== "invalid" &&
    record.status !== "offline";
}

function matchesSite(key, site) {
  const keySite = key.siteId ?? key.site_id ?? key.channelId ?? key.channel_id;
  const siteId = site.id ?? site.siteId ?? site.channelId;

  if (keySite === undefined || keySite === null || keySite === "") {
    return false;
  }

  return siteId !== undefined && String(keySite) === String(siteId);
}

async function readList(db, method) {
  if (!db || typeof db[method] !== "function") {
    return { ok: false, items: [] };
  }

  try {
    const value = await db[method]();
    return Array.isArray(value)
      ? { ok: true, items: value }
      : { ok: false, items: [] };
  } catch {
    return { ok: false, items: [] };
  }
}

async function setting(db, key, fallback) {
  try {
    if (!db || typeof db.getSetting !== "function") return fallback;
    const value = await db.getSetting(key, fallback);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function externalReadiness(raw) {
  const manifest = raw && raw.manifest ? raw.manifest : raw || {};
  const agentId = normalizeAgentId(manifest.id ?? raw?.id);
  const agentName = safeLabel(
    manifest.displayName ?? raw?.name ?? manifest.name,
    agentId
  );
  const status = String(raw?.status ?? "").toLowerCase();

  if (
    raw?.installed === false ||
    raw?.installed === 0 ||
    ["not_installed", "missing", "not_found"].includes(status)
  ) {
    return result(agentId, agentName, "unconfigured", [
      item("executable", "executable", "安装智能体执行程序")
    ]);
  }

  if (
    raw?.enabled === false ||
    raw?.enabled === 0 ||
    status === "disabled"
  ) {
    return result(agentId, agentName, "disabled", [
      item("enabled", "setting", "启用该智能体")
    ]);
  }

  if (raw?.installed !== true && raw?.installed !== 1) {
    return result(agentId, agentName, "unconfigured", [
      item("executable", "executable", "检测智能体执行程序")
    ]);
  }

  if (
    raw?.authenticated === false ||
    raw?.authorized === false ||
    raw?.authRequired === true ||
    [
      "unauthorized",
      "unauthenticated",
      "not_authenticated",
      "not_logged_in",
      "login_required",
      "needs_login",
      "auth_required",
      "auth_failed"
    ].includes(status)
  ) {
    return result(agentId, agentName, "unconfigured", [
      item("auth", "auth", "登录或授权智能体")
    ]);
  }

  if (
    [
      "error",
      "invalid",
      "broken",
      "misconfigured",
      "invalid_config",
      "unavailable",
      "failed"
    ].includes(status)
  ) {
    return result(agentId, agentName, "misconfigured", [
      item("configuration", "setting", "检查执行程序及智能体配置")
    ]);
  }

  return result(agentId, agentName, "ready", []);
}

function createAgentReadiness(options = {}) {
  const {
    db,
    planAssembly,
    applyAssembly,
    listExternalAgents
  } = options;

  async function readExternal() {
    if (typeof listExternalAgents !== "function") {
      return { ok: false, items: [] };
    }

    try {
      const agents = await listExternalAgents();
      if (!Array.isArray(agents)) return { ok: false, items: [] };

      const unique = new Map();

      for (const raw of agents) {
        if (!raw || typeof raw !== "object") continue;
        const entry = externalReadiness(raw);
        if (entry.agentId === "native" || entry.agentId === "unknown") {
          continue;
        }
        if (!unique.has(entry.agentId)) unique.set(entry.agentId, entry);
      }

      return { ok: true, items: Array.from(unique.values()) };
    } catch {
      return { ok: false, items: [] };
    }
  }

  async function inspectNative(selection = {}) {
    const [keysResult, sitesResult, nativeEnabled, projectId, modelId] =
      await Promise.all([
        readList(db, "listApiKeys"),
        readList(db, "listSites"),
        setting(db, "agents.native.enabled", true),
        selection.projectId !== undefined
          ? Promise.resolve(selection.projectId)
          : setting(db, "currentProjectId", ""),
        selection.modelId !== undefined
          ? Promise.resolve(selection.modelId)
          : setting(db, "modelId", "")
      ]);

    const keys = keysResult.items.filter(usableKey);
    const sites = sitesResult.items.filter(usableSite);
    const localRoute = keys.some(
      (key) => sites.some((site) => matchesSite(key, site))
    );

    const sel = {
      projectId: typeof projectId === "string" ? projectId : "",
      modelId: typeof modelId === "string" ? modelId : "",
      channelPref: "auto"
    };

    let plan = null;
    let assemblyNote;
    let authoritative = false;

    if (typeof planAssembly === "function") {
      try {
        const candidate = await planAssembly(sel);
        if (
          !candidate ||
          typeof candidate !== "object" ||
          !Object.prototype.hasOwnProperty.call(candidate, "chosen") ||
          (
            candidate.chosen !== null &&
            (!candidate.chosen || typeof candidate.chosen !== "object")
          )
        ) {
          assemblyNote = FAILED_ASSEMBLY_NOTE;
        } else if (candidate.disabled) {
          assemblyNote = LOCAL_ASSEMBLY_NOTE;
        } else {
          plan = candidate;
          authoritative = true;
        }
      } catch {
        assemblyNote = FAILED_ASSEMBLY_NOTE;
      }
    } else {
      assemblyNote = LOCAL_ASSEMBLY_NOTE;
    }

    if (nativeEnabled === false || nativeEnabled === 0) {
      return {
        entry: result("native", "内置智能体", "disabled", [
          item("enabled", "setting", "启用内置智能体")
        ], assemblyNote),
        plan,
        sel
      };
    }

    const missing = [];
    const hasKey = keys.length > 0;
    const hasRoute = authoritative ? plan.chosen !== null : localRoute;

    if (!hasKey) {
      missing.push(item("apiKey", "secret", "添加并启用 API 密钥"));
    }
    if (!hasRoute) {
      missing.push(item("route", "route", "配置可用模型路由及站点"));
    }

    if (!keysResult.ok || (!authoritative && !sitesResult.ok)) {
      missing.push(item("configuration", "setting", "检查本地配置存储"));
    }

    const config = missing.length === 0
      ? "ready"
      : !keysResult.ok || (!authoritative && !sitesResult.ok)
        ? "misconfigured"
        : !hasKey
          ? "unconfigured"
          : "misconfigured";

    return {
      entry: result("native", "内置智能体", config, missing, assemblyNote),
      plan,
      sel
    };
  }

  async function check(agentId, selection = {}) {
    const id = normalizeAgentId(agentId);

    if (id === "native") {
      return (await inspectNative(selection)).entry;
    }

    const external = await readExternal();
    const found = external.items.find((entry) => entry.agentId === id);
    if (found) return found;

    return result(
      id,
      id,
      external.ok ? "unconfigured" : "misconfigured",
      external.ok
        ? [item("executable", "executable", "安装智能体执行程序")]
        : [item("agentManager", "setting", "检查外部智能体管理服务")]
    );
  }

  async function checkAll(selection = {}) {
    const [native, external] = await Promise.all([
      inspectNative(selection),
      readExternal()
    ]);

    return [native.entry, ...external.items];
  }

  async function quickConfig(agentId, request = {}) {
    const id = normalizeAgentId(agentId);

    const native = id === "native"
      ? await inspectNative(request)
      : null;

    const entry = native ? native.entry : await check(id, request);
    const first = entry.missing[0];

    const section = id === "native"
      ? first?.kind === "route"
        ? "channels"
        : first?.kind === "setting"
          ? "agents"
          : "api-keys"
      : "external-agents";

    const reply = {
      agentId: id,
      action: "open-settings",
      focus: first?.id ?? (id === "native" ? "route" : "configuration"),
      section,
      missing: entry.missing.map((missing) => ({ ...missing })),
      fakeReady: false,
      autoApply: false,
      message: first
        ? `请先${first.label}。`
        : "当前配置已就绪，可查看或调整配置。"
    };

    // Automatic assembly requires explicit caller opt-in and an explicit
    // safety declaration from the assembly provider.
    if (
      request.autoApply === true &&
      native &&
      entry.schedulable &&
      entry.missing.length === 0 &&
      native.plan?.chosen &&
      native.plan.chosen.safeToAutoApply === true &&
      typeof applyAssembly === "function"
    ) {
      try {
        const applied = await applyAssembly(native.plan, native.sel);

        if (
          applied === true ||
          (applied && typeof applied === "object" && applied.ok === true)
        ) {
          const verified = await check(id, request);

          if (verified.schedulable) {
            return {
              ...reply,
              action: "applied",
              autoApply: true,
              message: "已安全装配现有配置，并重新检查就绪状态。"
            };
          }
        }
      } catch {
        // Fall through to the explicit configuration entry.
      }
    }

    return reply;
  }

  return {
    check,
    checkAll,
    quickConfig,
    normalizeAgentId
  };
}

module.exports = {
  createAgentReadiness,
  normalizeAgentId
};
