"use strict";

// Patter 6.2.1 integration module (Muse test/delivery lead).
// Blueprint gaps closed here:
//  4  task auto-archive after 7 days (switchable, restorable, no deletion)
//  8  assembly toast data comes from quota assembly-changed push (renderer)
// 10  external-agent data boundary interface (default: task-only)
// plus ui_* settings bridge (DB-backed, replaces localStorage-only prefs)
// and decompose prototype wiring (generate via assembled channel,
// commitFleet via stage67 fleetLaunch injected through ctx).
const { registerIpcModule, registerDiagProvider } = require("./registry.js");

const UI_SETTING_KEYS = new Set([
  "ui_night_mode", "ui_agent_presence", "ui_quota_warning", "ui_dock_state",
  "ui_memory_nebula", "ui_auto_archive", "ui_assembly_toast",
  "ui_external_agent_boundary", "ui_watchdog_toast",
]);
const UI_DEFAULTS = {
  ui_night_mode: "auto",
  ui_agent_presence: "on",
  ui_quota_warning: "on",
  ui_memory_nebula: "on",
  ui_auto_archive: "on",
  ui_assembly_toast: "on",
  ui_external_agent_boundary: "task-only",
  ui_watchdog_toast: "on",
};

function getUiSetting(db, key) {
  if (!UI_SETTING_KEYS.has(key)) return null;
  let stored = "";
  try { stored = db && typeof db.getSetting === "function" ? db.getSetting("p621." + key, "") : ""; } catch { stored = ""; }
  return stored || UI_DEFAULTS[key] || null;
}

function setUiSetting(db, key, value) {
  if (!UI_SETTING_KEYS.has(key)) return { ok: false, error: "unknown ui setting" };
  const v = String(value ?? "").slice(0, 64);
  try { if (db && typeof db.setSetting === "function") db.setSetting("p621." + key, v); } catch { return { ok: false, error: "settings unavailable" }; }
  return { ok: true, key, value: v };
}

// Blueprint 10: default boundary — an external agent may only access data
// belonging to the task it was assigned to. This is the enforcement
// interface; full external-agent productisation stays a later phase.
function checkExternalAgentDataAccess(db, { taskId, resourceTaskId } = {}) {
  const boundary = getUiSetting(db, "ui_external_agent_boundary") || "task-only";
  if (boundary === "open") return { allowed: true, boundary };
  const allowed = Boolean(taskId) && taskId === resourceTaskId;
  return { allowed, boundary, reason: allowed ? undefined : "外部 Agent 默认仅可访问其指定任务的数据" };
}

function archiveDb(db) { return db && (db.db || db); }

function runAutoArchive(db, now = Date.now()) {
  if (getUiSetting(db, "ui_auto_archive") === "off") return { ok: true, archived: 0, skipped: "disabled" };
  const sqlite = archiveDb(db);
  if (!sqlite || typeof sqlite.prepare !== "function") return { ok: false, archived: 0, error: "db unavailable" };
  const cutoff = new Date(now - 7 * 24 * 3600 * 1000).toISOString();
  const rows = sqlite.prepare(
    "SELECT id FROM conversations WHERE status IN ('done','idle','completed') AND pinned = 0 AND updated_at < ? " +
    "AND id NOT IN (SELECT conversation_id FROM task_archive)"
  ).all(cutoff);
  const insert = sqlite.prepare(
    "INSERT OR IGNORE INTO task_archive (conversation_id, archived_at, reason) VALUES (?, ?, 'auto-7d')"
  );
  const at = new Date(now).toISOString();
  for (const row of rows) insert.run(row.id, at);
  return { ok: true, archived: rows.length, cutoff };
}

function listArchived(db) {
  const sqlite = archiveDb(db);
  if (!sqlite || typeof sqlite.prepare !== "function") return [];
  return sqlite.prepare(
    "SELECT c.id, c.title, c.updated_at AS updatedAt, a.archived_at AS archivedAt, a.reason " +
    "FROM task_archive a JOIN conversations c ON c.id = a.conversation_id WHERE a.reason != 'restored' ORDER BY a.archived_at DESC"
  ).all();
}

function restoreArchived(db, conversationId) {
  const sqlite = archiveDb(db);
  if (!sqlite || typeof sqlite.prepare !== "function") return { ok: false };
  // Keep a 'restored' marker so auto-archive does not re-archive it.
  const info = sqlite.prepare(
    "UPDATE task_archive SET reason = 'restored', archived_at = ? WHERE conversation_id = ? AND reason != 'restored'"
  ).run(new Date().toISOString(), String(conversationId || ""));
  return { ok: true, restored: Number(info.changes || 0) };
}

async function decomposeGenerate(ctx, goal, selection = {}) {
  const db = ctx.db;
  const { buildDecomposePrompt } = require("./decomposePrototype.js");
  const modelId = selection.modelId ||
    (typeof db.listConversations === "function" ? db.listConversations()[0]?.model : null) ||
    "gpt-6.3-astra";
  const { getAutoAssemblyService } = require("../services/relay/autoAssemblyService.js");
  const svc = getAutoAssemblyService(db);
  const resolved = svc.resolveForSend({
    projectId: selection.projectId || "default",
    modelId,
    channelPref: selection.channelPref || "auto",
  });
  if (!resolved || resolved.disabled || !resolved.channelId) {
    throw new Error("拆解原型：当前模型没有已装配渠道，请先在司库页完成装配");
  }
  const site = typeof db.getSite === "function" ? db.getSite(resolved.channelId) : null;
  const plainKey = resolved.keyId
    ? db.getApiKeyPlain?.(resolved.keyId)?.plainKey
    : db.v5?.getAccountSecretPlain?.(resolved.accountId);
  if (!site || !plainKey) throw new Error("拆解原型：已装配渠道缺少站点或凭据");
  const base = String(site.openaiBase || (site.baseUrl + "/v1")).replace(/\/+$/, "");
  const baseUrl = new URL(base);
  const isLocal = ["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname);
  if (baseUrl.protocol !== "https:" && !isLocal) {
    throw new Error("拆解原型：渠道不是 HTTPS，拒绝发送凭据");
  }
  const fetchFn = typeof ctx.fetch === "function" ? ctx.fetch : globalThis.fetch;
  const res = await fetchFn(base + "/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(120000),
    headers: { "content-type": "application/json", authorization: "Bearer " + plainKey },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "user", content: buildDecomposePrompt(goal) }],
      stream: false,
    }),
  });
  if (!res.ok) throw new Error("拆解原型：模型调用失败 HTTP " + res.status);
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content || "";
  if (!text) throw new Error("拆解原型：模型未返回内容");
  return text;
}

function installIntegration(ctx) {
  const db = ctx.db;
  const on = (channel, fn) => ctx.handleIpc(channel, (_event, payload) => fn(payload ?? {}));
  // payload may arrive without event when queued shim strips it; tolerate both
  const onFlex = (channel, fn) => ctx.handleIpc(channel, (...args) => fn(args.length > 1 ? args[1] : args[0] ?? {}));

  onFlex("patter:ui-settings:get", (p) => {
    if (p && p.key) return { ok: true, key: p.key, value: getUiSetting(db, p.key) };
    const all = {};
    const storedKeys = [];
    for (const key of UI_SETTING_KEYS) {
      all[key] = getUiSetting(db, key);
      let raw = "";
      try { raw = db.getSetting("p621." + key, ""); } catch {}
      if (raw) storedKeys.push(key);
    }
    return { ok: true, settings: all, storedKeys };
  });
  onFlex("patter:ui-settings:set", (p) => setUiSetting(db, p.key, p.value));

  onFlex("patter:archive:list", () => ({ ok: true, items: listArchived(db) }));
  onFlex("patter:archive:restore", (p) => restoreArchived(db, p.conversationId || p.id));
  onFlex("patter:archive:run-auto", () => runAutoArchive(db));

  // Decompose prototype (switch default off; enabled read lazily).
  const { createDecomposeService } = require("./decomposePrototype.js");
  let pendingSelection = {};
  const decompose = createDecomposeService({
    enabled: () => typeof ctx.isFeatureEnabled === "function"
      ? ctx.isFeatureEnabled("taskDecomposePrototype") === true
      : false,
    generate: (goal) => decomposeGenerate(ctx, goal, pendingSelection || {}),
    commitFleet: async (spec) => {
      if (typeof ctx.fleetLaunch !== "function") throw new Error("拆解原型：舰队入口未就绪");
      const result = await ctx.fleetLaunch({
        goal: spec.goal, repoRoot: pendingSelection.repoRoot || spec.repoRoot, tasks: spec.tasks,
        dispatchMode: "分工舰队", source: "prototype",
      });
      const fleetId = result && (result.fleetId || result.id || result.sessionId);
      if (!result || result.accepted === false || result.ok === false || !fleetId) {
        return { accepted: false, reason: "舰队未明确接受本次提交，请核对舰队列表" };
      }
      return { accepted: true, fleetId: String(fleetId) };
    },
  });
  onFlex("patter:decompose:preview", async (p) => {
    pendingSelection = { modelId: p.modelId, projectId: p.projectId, channelPref: p.channelPref, repoRoot: p.repoRoot };
    try { return { ok: true, draft: await decompose.preview(p.goal) }; }
    catch (err) { return { ok: false, error: err.message, code: err.code }; }
  });
  onFlex("patter:decompose:commit", async (p) => {
    const edits = { ...(p.edits || {}) };
    delete edits.goal;
    try { return { ok: true, result: await decompose.commit(p.draftId, { ...edits, repoRoot: pendingSelection.repoRoot || edits.repoRoot }) }; }
    catch (err) { return { ok: false, error: err.message, code: err.code }; }
  });
  onFlex("patter:decompose:discard", (p) => {
    try { return { ok: true, result: decompose.discard(p.draftId) }; }
    catch (err) { return { ok: false, error: err.message, code: err.code }; }
  });

  // Startup auto-archive sweep (non-blocking, switchable).
  try { runAutoArchive(db); } catch {}

  registerDiagProvider("integration", () => ({
    uiSettings: Object.fromEntries([...UI_SETTING_KEYS].map((k) => [k, getUiSetting(db, k)])),
    archivedCount: (() => { try { return listArchived(db).length; } catch { return null; } })(),
    externalAgentBoundary: getUiSetting(db, "ui_external_agent_boundary"),
    externalAgentBoundaryEnforced: "interface-only",
  }));
  return { ok: true };
}

registerIpcModule("integration", installIntegration);

module.exports = {
  installIntegration, getUiSetting, setUiSetting, checkExternalAgentDataAccess,
  runAutoArchive, listArchived, restoreArchived, UI_SETTING_KEYS, UI_DEFAULTS,
};
