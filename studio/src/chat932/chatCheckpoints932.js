"use strict";

// Keep metadata separate from conversation text. During a send the marker is
// durable, but hidden from active consumers. On restart an unfinished marker is
// an unknown result, not a queued request or a signal to resume automatically.
function routeLedger(db) {
  const raw = db.getRawDb?.();
  if (!raw) return null;
  raw.exec('CREATE TABLE IF NOT EXISTS studio_chat_route_errors (message TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE, details TEXT NOT NULL)');
  const save = raw.prepare('INSERT OR REPLACE INTO studio_chat_route_errors(message,details) VALUES (?,?)');
  const remove = raw.prepare('DELETE FROM studio_chat_route_errors WHERE message=?');
  const query = raw.prepare('SELECT message,details FROM studio_chat_route_errors JOIN messages ON messages.id=message WHERE messages.conversation_id=?');
  const active = new Set();
  return {
    begin(id) {
      save.run(id,'{"pending":true}');
      active.add(id);
    },
    end(id,error) {
      try {
        if (error) {
          // Only normalized, bounded diagnostics are persisted. No exception
          // text, upstream payloads or credential data belongs here.
          const {code, partial, status, retryAfterSec} = error;
          const info = {code,partial:Boolean(partial),status};
          if (Number.isSafeInteger(retryAfterSec)) info.retryAt = Date.now()+retryAfterSec*1000;
          save.run(id, JSON.stringify(info));
        } else remove.run(id);
      } finally { active.delete(id); }
    },
    hydrate(id,messages) {
      if (!messages.length) return messages;
      const rows = new Map(query.all(id).map(r=>[r.message,r.details]));
      return messages.map(m=>{
        if (!rows.has(m.id) || active.has(m.id)) return m;
        let info;
        try { info = JSON.parse(rows.get(m.id)); } catch {}
        if (!info || info.pending || typeof info.code !== "string") {
          return {...m, siteName:"中断 · 待核实", content:m.content || "上一次发送未正常结束，请核实原任务，未自动重试。",
            routeError:{code:m.content ? "INCOMPLETE" : "RESULT_UNKNOWN", partial:Boolean(m.content)}};
        }
        if (Number.isSafeInteger(info.retryAt))
          info.retryAfterSec = Math.max(0, Math.ceil((info.retryAt-Date.now())/1000));
        return {...m,routeError:info};
      });
    }
  };
}
module.exports={routeLedger};
