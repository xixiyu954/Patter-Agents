"use strict";

/*
 * Patter v6.4.0 (Round 3) — 跨智能体长期记忆与真实记忆星云引擎
 * 借鉴：OpenClaw 纯文本 Markdown 外化记忆（人类可审阅、可 Git 版本化）
 *      + Hermes Agent 跨会话技能/经验沉淀 + 自动脱敏
 * 输出 buildNebulaSnapshot() 直接驱动玉兆灵枢真实「记忆星云」数据层。
 */

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]{16,}/gi,
  /(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[A-Za-z0-9._-]{8,}['"]?/gi
];

function redactSecrets(text) {
  let out = String(text || "");
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, "[REDACTED_SECRET]");
  }
  return out;
}

function safeSlug(value) {
  return String(value || "mem")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "mem";
}

function createMemoryService({ memoryDir, now = Date.now } = {}) {
  if (!memoryDir) throw new Error("memoryDir is required");
  fs.mkdirSync(memoryDir, { recursive: true });

  const indexFile = path.join(memoryDir, "index.json");

  function loadIndex() {
    try {
      if (!fs.existsSync(indexFile)) return { items: [], links: [] };
      const parsed = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        links: Array.isArray(parsed.links) ? parsed.links : []
      };
    } catch {
      return { items: [], links: [] };
    }
  }

  function saveIndex(data) {
    const tmp = `${indexFile}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, indexFile);
  }

  function remember({ namespace = "global", scopeAgent = "shared", title, content, tags = [], confidence = 0.85 }) {
    const cleanTitle = redactSecrets(String(title || "").trim());
    const cleanContent = redactSecrets(String(content || "").trim());
    if (!cleanTitle || !cleanContent) {
      throw new Error("记忆标题与正文不能为空");
    }

    const id = randomUUID().slice(0, 12);
    const ts = now();
    const relName = `${safeSlug(namespace)}-${safeSlug(cleanTitle)}-${id}.md`;
    const mdPath = path.join(memoryDir, relName);
    const cleanTags = [...new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).trim()).filter(Boolean))];

    const md = [
      "---",
      `id: ${id}`,
      `namespace: ${namespace}`,
      `scope_agent: ${scopeAgent}`,
      `title: "${cleanTitle.replace(/"/g, '\\"')}"`,
      `tags: [${cleanTags.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(", ")}]`,
      `confidence: ${confidence}`,
      `updated_at: ${new Date(ts).toISOString()}`,
      "---",
      "",
      cleanContent,
      ""
    ].join("\n");

    fs.writeFileSync(mdPath, md, "utf8");

    const idx = loadIndex();
    const record = {
      id,
      namespace,
      scopeAgent,
      title: cleanTitle,
      summary: cleanContent.slice(0, 140),
      tags: cleanTags,
      markdownRelpath: relName,
      confidence,
      hitCount: 0,
      createdAt: ts,
      updatedAt: ts
    };
    idx.items.push(record);

    // Auto-link by shared tags (cross-agent knowledge graph)
    for (const existing of idx.items) {
      if (existing.id === id) continue;
      const shared = existing.tags.filter((t) => cleanTags.includes(t));
      if (shared.length > 0) {
        idx.links.push({
          sourceId: id,
          targetId: existing.id,
          relation: shared[0],
          weight: Math.min(1, 0.35 * shared.length)
        });
      }
    }

    saveIndex(idx);
    return record;
  }

  function recall(query, { namespace, limit = 5 } = {}) {
    const tokens = String(query || "")
      .toLowerCase()
      .split(/[\s,，。；;、/]+/)
      .filter(Boolean);
    const idx = loadIndex();
    const scored = [];

    for (const item of idx.items) {
      if (namespace && item.namespace !== namespace) continue;
      const haystack = `${item.title} ${item.summary} ${item.tags.join(" ")}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) score += 1;
      }
      if (tokens.length === 0 || score > 0) {
        scored.push({ item, score: score + item.confidence * 0.25 });
      }
    }

    scored.sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt);
    return scored.slice(0, limit).map((s) => s.item);
  }

  function buildNebulaSnapshot() {
    const idx = loadIndex();
    return {
      mode: idx.items.length > 0 ? "live-data" : "ambient-only",
      totalMemories: idx.items.length,
      nodes: idx.items.slice(-48).map((item) => ({
        id: item.id,
        label: item.title,
        namespace: item.namespace,
        scopeAgent: item.scopeAgent,
        weight: Math.min(1, 0.4 + item.hitCount * 0.1 + item.confidence * 0.3)
      })),
      edges: idx.links.slice(-96)
    };
  }

  return {
    remember,
    recall,
    buildNebulaSnapshot,
    redactSecrets
  };
}

module.exports = {
  createMemoryService,
  redactSecrets
};
