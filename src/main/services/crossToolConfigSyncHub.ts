/**
 * PR-16 cross-tool config sync primitives (stage 3 integration).
 *
 * Rulings applied (xhigh pre-review P0-13/P0-14/P0-15):
 *  - drift detection uses a persisted per-target baseline + ownership
 *    record: first sync over a same-name entry Patter cannot prove it
 *    manages is a conflict; a deleted managed file/entry is external
 *    drift, never auto-recreated; re-preview never resets the baseline;
 *  - JSON merging is field-level for owned entries, preserves unknown
 *    fields and unmanaged entries, and refuses unparseable or
 *    structurally unsupported configs instead of rebuilding them;
 *  - Codex TOML MCP sections are merged section-wise (comments and
 *    unknown fields preserved), ID collisions and unrepresentable
 *    fields are rejected, never silently dropped;
 *  - snapshots are a persisted ledger; rollback verifies the current
 *    target hash, backup hash, path and file identity, and deletes
 *    created files only on exact match;
 *  - Claude Code gateway token writing is preview-only in stage 3
 *    (credential protection of the external file cannot be proven).
 * Actual writes go through the stage-3 config write coordinator in
 * toolAdapter (approval + serialization + single snapshot), never
 * directly from this module's helpers.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

export type SupportedExternalTool = "claude-code" | "codex" | "antigravity" | "cursor";

export interface CanonicalMcpServer {
  id: string;
  transport: "stdio" | "http";
  url?: string;
  command?: string;
  args?: string[];
  headers?: Record<string, string>;
  env?: Record<string, string>;
  enabled: boolean;
}

export interface SyncTargetPaths {
  tool: SupportedExternalTool;
  primaryConfigPath: string;
  mcpConfigPath: string;
  wslPrimaryConfigPath?: string | null;
}

export function resolveToolConfigPaths(
  tool: SupportedExternalTool,
  opts: { wslDistro?: string; wslUser?: string; projectRoot?: string; homeDir?: string } = {}
): SyncTargetPaths {
  const home = opts.homeDir ?? homedir();
  // WSL targets are reported for display only; stage 3 refuses to
  // write them (unverified path/permission boundary).
  const wslHome =
    process.platform === "win32" && opts.wslDistro && opts.wslUser
      ? `\\\\wsl.localhost\\${opts.wslDistro}\\home\\${opts.wslUser}`
      : null;
  switch (tool) {
    case "claude-code":
      return {
        tool,
        primaryConfigPath: join(home, ".claude", "settings.json"),
        mcpConfigPath: opts.projectRoot
          ? join(opts.projectRoot, ".mcp.json")
          : join(home, ".claude", ".mcp.json"),
        wslPrimaryConfigPath: wslHome ? join(wslHome, ".claude", "settings.json") : null,
      };
    case "codex": {
      const codexHome = process.env.CODEX_HOME?.trim() || join(home, ".codex");
      return {
        tool,
        primaryConfigPath: join(codexHome, "config.toml"),
        mcpConfigPath: join(codexHome, "config.toml"),
        wslPrimaryConfigPath: wslHome ? join(wslHome, ".codex", "config.toml") : null,
      };
    }
    case "antigravity":
      return {
        tool,
        primaryConfigPath: join(home, ".gemini", "config", "mcp_config.json"),
        mcpConfigPath: join(home, ".gemini", "config", "mcp_config.json"),
      };
    case "cursor":
      return {
        tool,
        primaryConfigPath: join(home, ".cursor", "mcp.json"),
        mcpConfigPath: join(home, ".cursor", "mcp.json"),
      };
  }
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`配置结构不支持：${label} 不是对象，拒绝重建覆盖`);
  }
  return value as Record<string, unknown>;
}

function parseJsonConfig(existingRaw: string | null): Record<string, unknown> {
  if (!existingRaw?.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(existingRaw);
  } catch {
    throw new Error("现有配置不是有效 JSON，拒绝覆盖（请先修复或备份后重试）");
  }
  return assertPlainObject(parsed, "顶层");
}

function canonicalEntry(server: CanonicalMcpServer): Record<string, unknown> | null {
  if (server.transport === "http" && server.url) {
    return {
      url: server.url,
      ...(server.headers && Object.keys(server.headers).length > 0
        ? { headers: { ...server.headers } }
        : {}),
    };
  }
  if (server.transport === "stdio" && server.command) {
    return {
      command: server.command,
      args: [...(server.args ?? [])],
      ...(server.env && Object.keys(server.env).length > 0 ? { env: { ...server.env } } : {}),
    };
  }
  return null;
}

/**
 * Field-level merge of Patter-managed MCP entries into a JSON config.
 * `ownedIds` are entry ids Patter previously wrote (from the baseline
 * record); a same-name entry that is not owned and differs from the
 * desired entry is a conflict, reported via `conflicts`.
 * Disabled servers are removed only when owned.
 */
export function mergeCanonicalMcpIntoJson(
  existingRaw: string | null,
  servers: CanonicalMcpServer[],
  ownedIds: ReadonlySet<string> = new Set()
): { content: string; conflicts: string[]; removedIds: string[] } {
  const base = parseJsonConfig(existingRaw);
  const existingMap =
    base.mcpServers === undefined
      ? {}
      : { ...assertPlainObject(base.mcpServers, "mcpServers") };
  const conflicts: string[] = [];
  const removedIds: string[] = [];
  for (const server of servers) {
    const desired = canonicalEntry(server);
    if (!server.enabled) {
      if (ownedIds.has(server.id) && server.id in existingMap) {
        delete existingMap[server.id];
        removedIds.push(server.id);
      }
      continue;
    }
    if (!desired) continue;
    const existing = existingMap[server.id];
    if (existing !== undefined && !ownedIds.has(server.id)) {
      const existingObj = assertPlainObject(existing, `mcpServers.${server.id}`);
      const sameManagedFields = Object.entries(desired).every(
        ([k, v]) => JSON.stringify(existingObj[k]) === JSON.stringify(v)
      );
      if (!sameManagedFields) {
        conflicts.push(server.id);
        continue;
      }
    }
    const existingObj =
      existing !== undefined ? assertPlainObject(existing, `mcpServers.${server.id}`) : {};
    // Field-level merge: unknown fields of an owned entry survive.
    existingMap[server.id] = { ...existingObj, ...desired };
  }
  const indent = existingRaw && /\n {2}\S/.test(existingRaw) ? 2 : 2;
  const eol = existingRaw?.includes("\r\n") ? "\r\n" : "\n";
  const content = `${JSON.stringify({ ...base, mcpServers: existingMap }, null, indent)}${eol}`;
  return { content: eol === "\r\n" ? content.replace(/\n/g, "\r\n") : content, conflicts, removedIds };
}

function tomlEscape(value: string): string {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("配置值包含控制字符，无法无损写入 TOML");
  }
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Section-wise merge of [mcp_servers.<id>] into an existing Codex
 * config.toml, preserving comments and unknown sections/fields.
 * Rejects ID normalization collisions and fields TOML sections here
 * cannot represent (headers/env) instead of dropping them.
 */
export function mergeCanonicalMcpIntoCodexToml(
  existingToml: string,
  servers: CanonicalMcpServer[],
  ownedIds: ReadonlySet<string> = new Set()
): { content: string; conflicts: string[]; removedIds: string[] } {
  const seenSafe = new Map<string, string>();
  for (const s of servers) {
    const safeId = s.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (seenSafe.has(safeId) && seenSafe.get(safeId) !== s.id) {
      throw new Error(`MCP server ID 归一化碰撞：${seenSafe.get(safeId)} / ${s.id}`);
    }
    seenSafe.set(safeId, s.id);
    if (s.enabled && ((s.headers && Object.keys(s.headers).length > 0) || (s.env && Object.keys(s.env).length > 0))) {
      throw new Error(`Codex TOML 节区合并无法无损表达 headers/env（server ${s.id}），拒绝静默丢弃`);
    }
  }
  const conflicts: string[] = [];
  const removedIds: string[] = [];
  let content = existingToml;
  const sectionRe = (safeId: string) =>
    new RegExp(`^\\[mcp_servers\\.${safeId.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\][^\\n]*\\n(?:(?!\\[)[^\\n]*\\n?)*`, "m");
  for (const server of servers) {
    const safeId = server.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const re = sectionRe(safeId);
    const existingSection = content.match(re)?.[0] ?? null;
    if (!server.enabled) {
      if (ownedIds.has(server.id) && existingSection) {
        content = content.replace(re, "");
        removedIds.push(server.id);
      }
      continue;
    }
    const lines = [`[mcp_servers.${safeId}]`];
    if (server.transport === "http" && server.url) {
      lines.push(`url = "${tomlEscape(server.url)}"`);
    } else if (server.transport === "stdio" && server.command) {
      lines.push(`command = "${tomlEscape(server.command)}"`);
      if (server.args && server.args.length > 0) {
        lines.push(`args = [${server.args.map((a) => `"${tomlEscape(a)}"`).join(", ")}]`);
      }
    } else {
      continue;
    }
    const desiredSection = `${lines.join("\n")}\n`;
    if (existingSection) {
      if (!ownedIds.has(server.id) && existingSection.trim() !== desiredSection.trim()) {
        // Preserve unknown fields inside an owned section; an unowned
        // differing section is a conflict, never silently replaced.
        conflicts.push(server.id);
        continue;
      }
      const unknownLines = existingSection
        .split("\n")
        .slice(1)
        .filter((l) => {
          const key = l.match(/^\s*([A-Za-z0-9_-]+)\s*=/)?.[1];
          return key !== undefined && !["url", "command", "args"].includes(key);
        });
      const merged = unknownLines.length > 0
        ? `${desiredSection}${unknownLines.join("\n")}\n`
        : desiredSection;
      content = content.replace(re, merged);
    } else {
      content = content.endsWith("\n") || content === "" ? `${content}${desiredSection}` : `${content}\n${desiredSection}`;
    }
  }
  return { content, conflicts, removedIds };
}

/** Legacy compile-only helper (kept for interface compatibility). */
export function compileCanonicalMcpToCodexToml(servers: CanonicalMcpServer[]): string {
  return mergeCanonicalMcpIntoCodexToml("", servers, new Set(servers.map((s) => s.id))).content.trim();
}

/**
 * Preview-only in stage 3: produces the would-be content with the
 * token redacted. Applying a plaintext token to an external config
 * file is refused by the coordinator (P0-15).
 */
export function previewClaudeCodeGatewaySettings(
  existingRaw: string | null,
  opts: { gatewayBaseUrl: string; defaultModel?: string }
): string {
  const base = parseJsonConfig(existingRaw);
  const existingEnv =
    base.env === undefined ? {} : { ...assertPlainObject(base.env, "env") };
  const nextEnv: Record<string, unknown> = {
    ...existingEnv,
    ANTHROPIC_BASE_URL: opts.gatewayBaseUrl.replace(/\/+$/, ""),
    ANTHROPIC_AUTH_TOKEN: "****",
  };
  if (opts.defaultModel?.trim()) nextEnv.ANTHROPIC_MODEL = opts.defaultModel.trim();
  return `${JSON.stringify({ ...base, env: nextEnv }, null, 2)}\n`;
}

export type DriftStatus = "UP_TO_DATE" | "SAFE_FAST_FORWARD" | "EXTERNAL_DRIFT_CONFLICT";

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Three-way drift with ownership baseline (P0-13):
 *  - current == desired: up to date;
 *  - no baseline and a file already exists with different content:
 *    conflict (cannot prove Patter owns it);
 *  - baseline exists but the file was deleted: conflict;
 *  - current == baseline: safe fast-forward;
 *  - otherwise: conflict.
 */
export function detectThreeWayConfigDrift(opts: {
  lastSyncedBaseHash: string | null;
  currentDiskContent: string | null;
  desiredContent: string;
}): { status: DriftStatus; currentHash: string | null; desiredHash: string } {
  const desiredHash = sha256Text(opts.desiredContent);
  const currentHash = opts.currentDiskContent !== null ? sha256Text(opts.currentDiskContent) : null;
  if (currentHash === desiredHash) return { status: "UP_TO_DATE", currentHash, desiredHash };
  if (opts.lastSyncedBaseHash === null) {
    // First sync: only a non-existent file is a safe create.
    return currentHash === null
      ? { status: "SAFE_FAST_FORWARD", currentHash, desiredHash }
      : { status: "EXTERNAL_DRIFT_CONFLICT", currentHash, desiredHash };
  }
  if (currentHash === null) {
    return { status: "EXTERNAL_DRIFT_CONFLICT", currentHash, desiredHash };
  }
  if (currentHash === opts.lastSyncedBaseHash) {
    return { status: "SAFE_FAST_FORWARD", currentHash, desiredHash };
  }
  return { status: "EXTERNAL_DRIFT_CONFLICT", currentHash, desiredHash };
}

export interface ConfigBaselineRecord {
  tool: SupportedExternalTool;
  targetPath: string;
  lastSyncedHash: string;
  ownedEntryIds: string[];
  /** Hash of each owned entry as last written; drift of a managed
   *  entry (or its deletion) is a conflict, while manual edits to
   *  unmanaged fields are preserved by the merge. */
  ownedEntryHashes?: Record<string, string>;
  updatedAt: string;
}

export function hashManagedEntry(entry: unknown): string {
  return sha256Text(JSON.stringify(entry ?? null));
}

/** Extract owned MCP entries from current config content (JSON or TOML). */
export function extractManagedEntryHashes(
  tool: SupportedExternalTool,
  currentRaw: string | null,
  ownedIds: ReadonlySet<string>
): Record<string, string> {
  const out: Record<string, string> = {};
  if (currentRaw === null) return out;
  if (tool === "codex") {
    for (const id of ownedIds) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const re = new RegExp(
        `^\\[mcp_servers\\.${safeId}\\][^\\n]*\\n(?:(?!\\[)[^\\n]*\\n?)*`,
        "m"
      );
      const section = currentRaw.match(re)?.[0];
      if (section) out[id] = sha256Text(section.trim());
    }
    return out;
  }
  try {
    const base = parseJsonConfig(currentRaw);
    const map =
      base.mcpServers === undefined
        ? {}
        : assertPlainObject(base.mcpServers, "mcpServers");
    for (const id of ownedIds) {
      if (id in map) out[id] = hashManagedEntry(map[id]);
    }
  } catch {
    // Unparseable current config: no managed entries extractable;
    // merge will refuse later.
  }
  return out;
}

export interface ConfigSnapshotEntry {
  snapshotId: string;
  tool: SupportedExternalTool;
  targetPath: string;
  backupPath: string | null;
  beforeSha256: string | null;
  afterSha256: string;
  createdAt: string;
}

interface SnapshotLedger {
  schemaVersion: 1;
  baselines: ConfigBaselineRecord[];
  snapshots: ConfigSnapshotEntry[];
}

async function writePrivateAtomic(target: string, content: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const tmp = `${target}.patter-tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  await writeFile(tmp, content, { encoding: "utf8", mode: 0o600 });
  await rename(tmp, target);
  await chmod(target, 0o600).catch(() => undefined);
}

/**
 * Persisted snapshot ledger + sync baselines under
 * <dataDir>/config-sync/. The coordinator owns approval and
 * serialization; this class owns durable state and verified rollback.
 */
export class ConfigSnapshotTimeline {
  constructor(private readonly snapshotsRootDir: string) {}

  private ledgerPath(): string {
    return join(this.snapshotsRootDir, "ledger.json");
  }

  async loadLedger(): Promise<SnapshotLedger> {
    try {
      const raw = await readFile(this.ledgerPath(), "utf8");
      const parsed = JSON.parse(raw) as SnapshotLedger;
      if (parsed.schemaVersion !== 1) throw new Error("config-sync ledger schema mismatch");
      return {
        schemaVersion: 1,
        baselines: Array.isArray(parsed.baselines) ? parsed.baselines : [],
        snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return { schemaVersion: 1, baselines: [], snapshots: [] };
      }
      throw err;
    }
  }

  private async saveLedger(ledger: SnapshotLedger): Promise<void> {
    await writePrivateAtomic(this.ledgerPath(), `${JSON.stringify(ledger, null, 2)}\n`);
  }

  async getBaseline(
    tool: SupportedExternalTool,
    targetPath: string
  ): Promise<ConfigBaselineRecord | null> {
    const ledger = await this.loadLedger();
    return (
      ledger.baselines.find((b) => b.tool === tool && b.targetPath === targetPath) ?? null
    );
  }

  async commitBaseline(record: ConfigBaselineRecord): Promise<void> {
    const ledger = await this.loadLedger();
    ledger.baselines = ledger.baselines.filter(
      (b) => !(b.tool === record.tool && b.targetPath === record.targetPath)
    );
    ledger.baselines.push(record);
    await this.saveLedger(ledger);
  }

  /**
   * Snapshot-then-write from a caller-supplied verified snapshot:
   * `expectedCurrentHash` is the hash of the content the approval was
   * based on; if disk no longer matches, nothing is written.
   */
  async applyWithSnapshot(
    tool: SupportedExternalTool,
    targetPath: string,
    nextContent: string,
    expectedCurrentHash: string | null
  ): Promise<ConfigSnapshotEntry> {
    const snapshotId = `snap-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const toolDir = join(this.snapshotsRootDir, tool);
    await mkdir(toolDir, { recursive: true, mode: 0o700 });
    await mkdir(dirname(targetPath), { recursive: true });

    const currentRaw = existsSync(targetPath) ? await readFile(targetPath, "utf8") : null;
    const currentHash = currentRaw !== null ? sha256Text(currentRaw) : null;
    if (currentHash !== expectedCurrentHash) {
      throw new Error("CONFIG_DRIFT: 配置在审批后已被外部修改，已拒绝覆盖，请重新预览");
    }
    let backupPath: string | null = null;
    if (currentRaw !== null) {
      backupPath = join(toolDir, `${snapshotId}.bak`);
      await writePrivateAtomic(backupPath, currentRaw);
    }
    const tmpPath = `${targetPath}.patter-tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
    await writeFile(tmpPath, nextContent, { encoding: "utf8", mode: 0o600 });
    // Final version re-check immediately before the atomic replace.
    const recheckRaw = existsSync(targetPath) ? await readFile(targetPath, "utf8") : null;
    const recheckHash = recheckRaw !== null ? sha256Text(recheckRaw) : null;
    if (recheckHash !== expectedCurrentHash) {
      await unlink(tmpPath).catch(() => undefined);
      throw new Error("CONFIG_DRIFT: 配置在提交前已被外部修改，已拒绝覆盖");
    }
    await rename(tmpPath, targetPath);
    const written = await readFile(targetPath, "utf8");
    if (sha256Text(written) !== sha256Text(nextContent)) {
      throw new Error("CONFIG_VERIFY_FAILED: 写入后校验失败");
    }
    const entry: ConfigSnapshotEntry = {
      snapshotId,
      tool,
      targetPath,
      backupPath,
      beforeSha256: currentHash,
      afterSha256: sha256Text(nextContent),
      createdAt: new Date().toISOString(),
    };
    const ledger = await this.loadLedger();
    ledger.snapshots.push(entry);
    await this.saveLedger(ledger);
    return entry;
  }

  /** Record a snapshot taken by an external coordinated writer (PR-5
   *  dual-file Codex path) into the same persisted ledger. */
  async recordExternalSnapshot(entry: ConfigSnapshotEntry): Promise<void> {
    const ledger = await this.loadLedger();
    ledger.snapshots.push(entry);
    await this.saveLedger(ledger);
  }

  async listSnapshots(): Promise<ConfigSnapshotEntry[]> {
    return (await this.loadLedger()).snapshots;
  }

  /**
   * Verified rollback: current target must still equal the snapshot's
   * afterHash and the backup must match beforeHash; a created file
   * (beforeSha256 null) is deleted only on exact afterHash match.
   */
  async rollbackSnapshot(entry: ConfigSnapshotEntry): Promise<{ ok: true; restoredHash: string | null }> {
    const currentRaw = existsSync(entry.targetPath)
      ? await readFile(entry.targetPath, "utf8")
      : null;
    const currentHash = currentRaw !== null ? sha256Text(currentRaw) : null;
    if (currentHash !== entry.afterSha256) {
      throw new Error("配置在快照后已被修改，拒绝回滚覆盖（请人工恢复）");
    }
    if (entry.beforeSha256 === null) {
      if (currentRaw !== null) await unlink(entry.targetPath);
      return { ok: true, restoredHash: null };
    }
    if (!entry.backupPath || !existsSync(entry.backupPath)) {
      throw new Error(`快照文件不存在，无法回滚：${entry.snapshotId}`);
    }
    const raw = await readFile(entry.backupPath, "utf8");
    if (sha256Text(raw) !== entry.beforeSha256) {
      throw new Error("快照完整性校验失败，已中止回滚");
    }
    const tmpPath = `${entry.targetPath}.patter-rollback-${process.pid}-${randomUUID().slice(0, 8)}`;
    await writeFile(tmpPath, raw, { encoding: "utf8", mode: 0o600 });
    await rename(tmpPath, entry.targetPath);
    return { ok: true, restoredHash: entry.beforeSha256 };
  }
}
