"use strict";

// Only read explicit 5-hour and 7-day windows from the response to a pinned
// request. Retry-After, request/token rate limits and balances are unrelated.
const intervals = {short:300, week:10080};
function readQuota(headers, at = Date.now()) {
  const result = {at};
  const read = key => headers.get(key)?.trim() ?? "";
  const seen = new Set();
  function add(name, raw, reset, ratio) {
    // Discard ambiguous windows. A proxy may expose limits for two upstreams.
    if (seen.has(name)) {
      delete result[name];
      return;
    }
    seen.add(name);
    const used = /^\d{1,3}(?:\.\d{1,9})?$/.test(raw) ? Number(raw) : NaN;
    const valid = used >= 0 && used <= (ratio ? 1 : 100);
    const until = /^\d{10}$/.test(reset) ? Number(reset)*1000 : null;
    if (reset && (!until || until <= at || until > at+intervals[name]*60000+60000)) return;
    if (!valid && !until) return;
    result[name] = {remaining:valid ? 100-used*(ratio?100:1) : null, until};
  }
  try {
    for (const scope of ["primary","secondary"]) {
      const base = "x-codex-"+scope+"-";
      const minutes = read(base+"window-minutes");
      if (minutes === "300" || minutes === "10080")
        add(minutes === "300" ? "short" : "week", read(base+"used-percent"), read(base+"reset-at"), false);
    }
    for (const [name,label] of [["short","5h"],["week","7d"]]) {
      const base = "anthropic-ratelimit-unified-"+label+"-";
      const value = read(base+"utilization"), reset = read(base+"reset");
      if (value || reset) add(name,value,reset,true);
    }
  } catch { return null; }
  return result.short || result.week ? result : null;
}

// Volatile and bounded. The database schema, chat contents, subscriptions,
// network requests and stream events stay unchanged. Never store raw headers.
function quotaMemory() {
  const byConversation = new Map();
  return {
    remember(conv, msg, input, quota) {
      if (!quota || !conv.id || !input.siteId || !input.keyId || input.model !== msg.model ||
          input.workerKind !== msg.authorWorker || msg.conversationId !== conv.id) return;
      byConversation.delete(conv.id);
      byConversation.set(conv.id, {
        id:msg.id, workspacePath:conv.workspacePath || "", model:msg.model,
        workerKind:msg.authorWorker, siteId:input.siteId, keyId:input.keyId, quota
      });
      if (byConversation.size > 64) byConversation.delete(byConversation.keys().next().value);
    },
    attach(db, id, messages) {
      const entry = byConversation.get(id), last = messages.at(-1);
      if (!entry || !last || entry.id !== last.id || last.conversationId !== id ||
          last.sender !== "assistant" || entry.model !== last.model || entry.workerKind !== last.authorWorker)
        return messages;
      try {
        const conv = db.getConversation(id);
        if (conv.id !== id || entry.workspacePath !== (conv.workspacePath || "") ||
            ["siteId","keyId","workerKind","model"].some(k=>conv[k] !== entry[k])) return messages;
        const rows = messages.slice();
        rows[rows.length-1] = {...last, channelQuota:entry.quota};
        return rows;
      } catch { return messages; }
    }
  };
}

module.exports = {readQuota, quotaMemory};
