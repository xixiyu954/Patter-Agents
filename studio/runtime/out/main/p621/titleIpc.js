"use strict";

const { registerIpcModule, registerDiagProvider } = require("./registry.js");
const { createTitleService } = require("../services/titleService.js");

let installedService = null;

function installTitleIpc(ctx = {}) {
  const service = ctx?.titleService || (ctx?.db && createTitleService(ctx.db, {
    onTitleChanged: evt => ctx.emit?.("patter:title-changed", evt)
  }));

  installedService = service || null;
  if (!service) return { ok: false, error: "title service unavailable" };

  function on(channel, fn) {
    const handler = (eventOrPayload, payload = eventOrPayload) => {
      const {
        entityType = "conversation",
        entityId,
        conversationId,
        title
      } = payload ?? {};
      return fn(entityType, entityId ?? conversationId ?? payload?.taskId, title);
    };

    if (typeof ctx.handleIpc === "function") {
      ctx.handleIpc(channel, handler);
    } else {
      ctx.ipcMain?.handle?.(channel, handler);
    }
  }

  on("patter:title:rename", (entityType, entityId, rawTitle) => {
    const title = String(rawTitle ?? "").trim();
    if (!title) return { ok: false, error: "标题不能为空" };

    const result = service.markUserRenamed(entityType, entityId, title);
    if (!result || result.changed !== true) return { ok: false, error: result?.reason || "rename failed" };

    // markUserRenamed already emitted via onTitleChanged when this
    // module created the service; only emit here for injected services.
    if (ctx.titleService) {
      ctx.emit?.("patter:title-changed", { entityType, entityId, title, source: "user" });
    }

    return { ok: true, title, source: "user" };
  });

  on("patter:title:get", (entityType, entityId) => ({
    ok: true,
    meta: service.getMeta(entityType, entityId)
  }));

  return { ok: true, service };
}

registerIpcModule("title", installTitleIpc);
registerDiagProvider("titles", () => ({
  recent: installedService ? installedService.recent() : []
}));

module.exports = { installTitleIpc };
