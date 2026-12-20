import type { DatabaseSync } from "node:sqlite";

export interface RawMemoryRow {
  id: string;
  project_key: string;
  title: string;
  content_enc: string;
  enabled: number;
  priority: number;
  updated_at: string;
  last_used_at: string | null;
}

export interface DecryptedMemory {
  id: string;
  projectKey: string;
  title: string;
  content: string;
  priority: number;
  updatedAt: string;
  lastUsedAt: string | null;
}

export class DecryptedMemoryCache {
  private readonly cache = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  getOrDecrypt(
    id: string,
    updatedAt: string,
    contentEnc: string,
    decryptFn: (enc: string) => string
  ): string {
    const key = `${id}::${updatedAt}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const plain = decryptFn(contentEnc);
    this.cache.set(key, plain);
    if (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    return plain;
  }

  invalidate(id: string): void {
    const prefix = `${id}::`;
    for (const k of this.cache.keys()) {
      if (k.startsWith(prefix)) this.cache.delete(k);
    }
  }

  clear(): void {
    this.cache.clear();
  }
}

function tokenizeQuery(text: string): Set<string> {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/[a-z0-9_.-]{2,}/g)) tokens.add(m[0]);
  for (const m of lower.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const seg = m[0];
    for (let i = 0; i < seg.length - 1; i++) tokens.add(seg.slice(i, i + 2));
  }
  return tokens;
}

export function retrieveRelevantMemories(opts: {
  db: DatabaseSync;
  projectKey: string;
  query: string;
  cache: DecryptedMemoryCache;
  decryptFn: (enc: string) => string;
  maxMemories?: number;
  maxChars?: number;
}): DecryptedMemory[] {
  const maxMemories = opts.maxMemories ?? 6;
  const maxChars = opts.maxChars ?? 2400;

  const rows = opts.db
    .prepare(
      `SELECT id, project_key, title, content_enc, enabled, priority, updated_at, last_used_at
       FROM project_memories
       WHERE enabled = 1 AND (project_key = ? OR project_key = 'global')
       ORDER BY priority DESC, updated_at DESC
       LIMIT 120`
    )
    .all(opts.projectKey) as unknown as RawMemoryRow[];

  if (rows.length === 0) return [];

  const queryTokens = tokenizeQuery(opts.query);
  const nowMs = Date.now();

  const scored = rows.map((row) => {
    const content = opts.cache.getOrDecrypt(row.id, row.updated_at, row.content_enc, opts.decryptFn);
    const titleTokens = tokenizeQuery(row.title);
    const bodyTokens = tokenizeQuery(content);

    let lexicalScore = 0;
    for (const qt of queryTokens) {
      if (titleTokens.has(qt)) lexicalScore += 3.0;
      else if (bodyTokens.has(qt)) lexicalScore += 1.2;
    }
    const priorityBoost = row.priority >= 80 ? 5.0 + row.priority / 100 : row.priority / 50;
    const ageDays = Math.max(0, (nowMs - Date.parse(row.updated_at || "")) / 86_400_000);
    const recencyBoost = 1 / (1 + ageDays / 30);

    return {
      memory: {
        id: row.id,
        projectKey: row.project_key,
        title: row.title,
        content,
        priority: row.priority,
        updatedAt: row.updated_at,
        lastUsedAt: row.last_used_at,
      },
      score: lexicalScore + priorityBoost + recencyBoost,
      hasMatch: lexicalScore > 0 || row.priority >= 80,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: DecryptedMemory[] = [];
  let usedChars = 0;
  for (const item of scored) {
    if (!item.hasMatch) continue;
    if (selected.length >= maxMemories) break;
    const blockLen = item.memory.title.length + item.memory.content.length + 16;
    if (selected.length > 0 && usedChars + blockLen > maxChars) continue;
    selected.push(item.memory);
    usedChars += blockLen;
  }

  if (selected.length > 0) {
    touchMemoriesBatch(opts.db, selected.map((m) => m.id));
  }
  return selected;
}

export function touchMemoriesBatch(db: DatabaseSync, ids: string[]): void {
  if (ids.length === 0) return;
  const nowIso = new Date().toISOString();
  const placeholders = ids.map(() => "?").join(", ");
  db.prepare(`UPDATE project_memories SET last_used_at = ? WHERE id IN (${placeholders})`).run(
    nowIso,
    ...ids
  );
}
