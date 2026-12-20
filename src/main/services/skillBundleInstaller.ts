/**
 * PR-12 skill bundle installer (stage 3 integration).
 *
 * Install != trust != execution (xhigh pre-review P0-08/P0-09):
 *  - a branch ref is first resolved to a fixed commit SHA; the tree and
 *    every file come from that same commit (tree SHA is never used as
 *    a commit SHA); truncated trees are rejected;
 *  - only regular-file blobs; symlink/submodule modes, traversal,
 *    duplicate paths, case/platform-normalization collisions and a
 *    bundle-supplied skill-lock.json are rejected;
 *  - GitHub Authorization is sent only to api.github.com, never to
 *    raw.githubusercontent.com;
 *  - downloads are byte-limited while streaming;
 *  - risk scanning never grants reviewed/verified trust: scan results
 *    are quarantined (high findings) or untrusted_read_only; enabling
 *    requires the existing human trust mechanism;
 *  - replacement is a recoverable transaction: staging fully validated,
 *    old directory renamed to a backup, staging renamed into place,
 *    backup removed only after the caller commits registry state
 *    (see installSkillDirectoryFromGitHub's onCommitted contract via
 *    the returned finalize/rollback handles in the hub layer);
 *  - verified resource reads require an exact lock entry; a missing
 *    entry is a refusal, never a legacy fallback.
 * Scripts in a bundle are never executed by this module or the registry.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";

export type SkillTrustLevel = "verified" | "reviewed" | "untrusted_read_only" | "quarantined";

export interface SkillLockFileEntry {
  relPath: string;
  sizeBytes: number;
  sha256: string;
}

export interface SkillLockManifest {
  schemaVersion: 1;
  skillId: string;
  sourceRepo: string;
  commitSha: string;
  skillSubdir: string;
  installedAt: string;
  trustLevel: SkillTrustLevel;
  riskFindings: string[];
  files: SkillLockFileEntry[];
}

export const MAX_FILES_PER_SKILL = 60;
export const MAX_SINGLE_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_TOTAL_BUNDLE_BYTES = 10 * 1024 * 1024;
const BLOCKED_BINARY_EXTS = new Set([".exe", ".dll", ".msi", ".scr", ".com", ".sys", ".drv", ".vbs"]);

const RISK_PATTERNS: Array<{ label: string; severity: "high" | "medium"; re: RegExp }> = [
  { label: "远程管道直接执行脚本 (curl|sh / iex)", severity: "high", re: /\b(?:curl|wget)\b[^\n|]+\|\s*(?:ba)?sh\b|\b(?:iex|Invoke-Expression)\b/i },
  { label: "混淆编码命令执行 (powershell -enc / base64 -d)", severity: "high", re: /powershell[^\n]+-e(?:nc(?:odedcommand)?)?\b|base64\s+-d[^\n]+\|\s*(?:ba)?sh/i },
  { label: "敏感凭据路径访问 (~/.ssh / .env / Chrome Login Data)", severity: "high", re: /~\/\.ssh|id_rsa|\.aws\/credentials|Login Data|\.env\b/i },
  { label: "外联可疑 Webhook 或数据外传指令", severity: "medium", re: /discord\.com\/api\/webhooks|webhook\.site|ngrok\.io|requestbin/i },
];

/**
 * Risk scan only. A clean scan does NOT grant reviewed/verified trust
 * and must not auto-enable a skill (P0-09).
 */
export function auditSkillFilesRisk(
  files: Array<{ relPath: string; content: Buffer }>
): { trustLevel: SkillTrustLevel; findings: string[]; quarantined: boolean } {
  const findings: string[] = [];
  let hasHigh = false;
  for (const f of files) {
    if (f.content.includes(0)) continue;
    const text = f.content.toString("utf8");
    for (const rule of RISK_PATTERNS) {
      if (rule.re.test(text)) {
        findings.push(`[${rule.severity.toUpperCase()}] ${f.relPath}: ${rule.label}`);
        if (rule.severity === "high") hasHigh = true;
      }
    }
  }
  if (hasHigh) return { trustLevel: "quarantined", findings, quarantined: true };
  return { trustLevel: "untrusted_read_only", findings, quarantined: false };
}

export function sanitizeBundleRelPath(relPath: string): string {
  const posix = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const norm = normalize(posix).replace(/\\/g, "/");
  if (
    !norm ||
    norm === "." ||
    norm.startsWith("../") ||
    norm === ".." ||
    norm.includes("/../") ||
    /^[a-zA-Z]:/.test(norm) ||
    norm.includes("\0")
  ) {
    throw new Error(`技能包包含非法穿越路径：${relPath}`);
  }
  if (BLOCKED_BINARY_EXTS.has(extname(norm).toLowerCase())) {
    throw new Error(`安全拦截：技能包不允许包含可执行二进制文件（${norm}）`);
  }
  if (norm.toLowerCase() === "skill-lock.json") {
    throw new Error("技能包不得自带 skill-lock.json（锁文件由安装器生成）");
  }
  return norm;
}

async function readResponseLimited(res: Response, maxBytes: number, label: string): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") || "0");
  if (declared > maxBytes) throw new Error(`${label} 超出大小上限（${declared} > ${maxBytes}）`);
  const body = res.body as unknown as {
    getReader?: () => { read(): Promise<{ done: boolean; value?: Uint8Array }> };
  } | null;
  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.length;
        if (total > maxBytes) throw new Error(`${label} 超出大小上限（流式限额）`);
        chunks.push(Buffer.from(value));
      }
    }
    return Buffer.concat(chunks);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`${label} 超出大小上限`);
  return buf;
}

export interface SkillInstallResult {
  installDir: string;
  manifest: SkillLockManifest;
  /** Previous installation backup dir (null if none). Caller must call
   *  exactly one of finalizeInstall/rollbackInstall after registry
   *  state is committed or has failed. */
  backupDir: string | null;
  finalizeInstall: () => Promise<void>;
  rollbackInstall: () => Promise<void>;
}

export async function installSkillDirectoryFromGitHub(opts: {
  owner: string;
  repo: string;
  ref: string;
  skillSubdir: string;
  skillId: string;
  skillsRootDir: string;
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  githubToken?: string;
}): Promise<SkillInstallResult> {
  if (!/^[A-Za-z0-9_.-]+$/.test(opts.owner) || !/^[A-Za-z0-9_.-]+$/.test(opts.repo)) {
    throw new Error("非法 GitHub owner/repo");
  }
  const apiHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Patter-SkillHub/5.3",
  };
  if (opts.githubToken) apiHeaders.Authorization = `Bearer ${opts.githubToken}`;
  const rawHeaders: Record<string, string> = { "User-Agent": "Patter-SkillHub/5.3" };

  // 1. Resolve ref (branch/tag/sha) to a fixed commit SHA first.
  const commitUrl = `https://api.github.com/repos/${opts.owner}/${opts.repo}/commits/${encodeURIComponent(opts.ref)}`;
  const commitRes = await opts.fetchImpl(commitUrl, { headers: apiHeaders });
  if (!commitRes.ok) throw new Error(`解析 GitHub 提交失败（HTTP ${commitRes.status}）`);
  const commitJson = (await commitRes.json()) as { sha?: string };
  const commitSha = String(commitJson.sha || "");
  if (!/^[0-9a-f]{40}$/i.test(commitSha)) throw new Error("GitHub 未返回有效的固定 commit SHA");

  // 2. Tree of that exact commit.
  const treeUrl = `https://api.github.com/repos/${opts.owner}/${opts.repo}/git/trees/${commitSha}?recursive=1`;
  const treeRes = await opts.fetchImpl(treeUrl, { headers: apiHeaders });
  if (!treeRes.ok) throw new Error(`拉取 GitHub 技能目录树失败（HTTP ${treeRes.status}）`);
  const treeJson = (await treeRes.json()) as {
    truncated?: boolean;
    tree?: Array<{ path: string; type: string; mode?: string; size?: number }>;
  };
  if (treeJson.truncated) throw new Error("GitHub 目录树被截断（truncated），拒绝不完整安装");
  const subdirPrefix = opts.skillSubdir.replace(/^\/+|\/+$/g, "");
  const prefixWithSlash = subdirPrefix ? `${subdirPrefix}/` : "";
  const entries = (treeJson.tree ?? []).filter(
    (n) => !prefixWithSlash || n.path.startsWith(prefixWithSlash)
  );
  for (const entry of entries) {
    if (entry.type === "commit") throw new Error(`技能包包含子模块，拒绝安装：${entry.path}`);
    if (entry.type === "blob" && entry.mode && !["100644", "100755"].includes(entry.mode)) {
      throw new Error(`技能包包含非常规文件模式（${entry.mode}）：${entry.path}`);
    }
  }
  const blobs = entries.filter((n) => n.type === "blob");
  if (blobs.length === 0) throw new Error(`未在路径 ${subdirPrefix || "/"} 找到任何技能文件`);
  if (blobs.length > MAX_FILES_PER_SKILL) {
    throw new Error(`技能包文件数超出上限（${blobs.length} > ${MAX_FILES_PER_SKILL}）`);
  }

  // 3. Download with duplicate/collision checks and streaming limits.
  const seenExact = new Set<string>();
  const seenFolded = new Set<string>();
  let totalBytes = 0;
  const downloaded: Array<{ relPath: string; content: Buffer; sha256: string }> = [];
  for (const blob of blobs) {
    const relRaw = prefixWithSlash ? blob.path.slice(prefixWithSlash.length) : blob.path;
    const relPath = sanitizeBundleRelPath(relRaw);
    if (seenExact.has(relPath)) throw new Error(`技能包包含重复路径：${relPath}`);
    const folded = relPath.toLowerCase();
    if (seenFolded.has(folded)) throw new Error(`技能包包含大小写/平台规范化碰撞路径：${relPath}`);
    seenExact.add(relPath);
    seenFolded.add(folded);
    if ((blob.size ?? 0) > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`单文件超出 2 MB 上限：${relPath}`);
    }
    const encodedPath = blob.path.split("/").map(encodeURIComponent).join("/");
    const rawUrl = `https://raw.githubusercontent.com/${opts.owner}/${opts.repo}/${commitSha}/${encodedPath}`;
    const fileRes = await opts.fetchImpl(rawUrl, { headers: rawHeaders });
    if (!fileRes.ok) throw new Error(`下载技能附属文件失败：${relPath}（HTTP ${fileRes.status}）`);
    const content = await readResponseLimited(fileRes, MAX_SINGLE_FILE_BYTES, relPath);
    totalBytes += content.length;
    if (totalBytes > MAX_TOTAL_BUNDLE_BYTES) throw new Error("技能包总大小超出 10 MB 安全上限");
    downloaded.push({
      relPath,
      content,
      sha256: createHash("sha256").update(content).digest("hex"),
    });
  }
  if (!downloaded.some((d) => d.relPath === "SKILL.md")) {
    throw new Error("目录包缺少必需的 SKILL.md 主定义文件");
  }

  const { trustLevel, findings } = auditSkillFilesRisk(downloaded);
  if (!/^[A-Za-z0-9_-]+$/.test(opts.skillId)) {
    throw new Error(`非法技能安装 ID：${opts.skillId}`);
  }
  const safeSkillId = opts.skillId;
  const finalDir = join(opts.skillsRootDir, safeSkillId);
  const stagingDir = join(opts.skillsRootDir, `.staging-${safeSkillId}-${randomUUID().slice(0, 8)}`);
  const backupDir = join(opts.skillsRootDir, `.backup-${safeSkillId}-${randomUUID().slice(0, 8)}`);
  await mkdir(stagingDir, { recursive: true });
  let swapped = false;
  let hadPrevious = false;
  try {
    for (const f of downloaded) {
      const target = join(stagingDir, f.relPath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, f.content);
    }
    const manifest: SkillLockManifest = {
      schemaVersion: 1,
      skillId: safeSkillId,
      sourceRepo: `${opts.owner}/${opts.repo}`,
      commitSha,
      skillSubdir: subdirPrefix,
      installedAt: new Date().toISOString(),
      trustLevel,
      riskFindings: findings,
      files: downloaded.map((f) => ({
        relPath: f.relPath,
        sizeBytes: f.content.length,
        sha256: f.sha256,
      })),
    };
    await writeFile(join(stagingDir, "skill-lock.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    // Recoverable swap: old -> backup, staging -> final. Backup is
    // removed only by finalizeInstall() after registry commit.
    hadPrevious = existsSync(finalDir);
    if (hadPrevious) await rename(finalDir, backupDir);
    try {
      await rename(stagingDir, finalDir);
      swapped = true;
    } catch (err) {
      if (hadPrevious && existsSync(backupDir) && !existsSync(finalDir)) {
        await rename(backupDir, finalDir).catch(() => undefined);
      }
      throw err;
    }
    let settled = false;
    return {
      installDir: finalDir,
      manifest,
      backupDir: hadPrevious ? backupDir : null,
      finalizeInstall: async () => {
        if (settled) return;
        settled = true;
        if (hadPrevious) await rm(backupDir, { recursive: true, force: true });
      },
      rollbackInstall: async () => {
        if (settled) return;
        settled = true;
        await rm(finalDir, { recursive: true, force: true });
        if (hadPrevious && existsSync(backupDir)) await rename(backupDir, finalDir);
      },
    };
  } catch (err) {
    if (!swapped) await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

export function skillLockDigest(manifest: SkillLockManifest): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        skillId: manifest.skillId,
        sourceRepo: manifest.sourceRepo,
        commitSha: manifest.commitSha,
        trustLevel: manifest.trustLevel,
        files: manifest.files,
      })
    )
    .digest("hex");
}

export async function readSkillLockManifest(skillDir: string): Promise<SkillLockManifest> {
  const raw = await readFile(join(skillDir, "skill-lock.json"), "utf8");
  const lock = JSON.parse(raw) as SkillLockManifest;
  if (lock.schemaVersion !== 1 || !Array.isArray(lock.files)) {
    throw new Error("skill-lock.json 结构无效");
  }
  return lock;
}

export async function readVerifiedSkillResource(
  skillDir: string,
  relPath: string
): Promise<{ content: string; trustLevel: SkillTrustLevel }> {
  const safeRel = sanitizeBundleRelPath(relPath);
  const rootReal = await realpath(resolve(skillDir));
  const rootPrefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  const targetReal = await realpath(resolve(rootReal, safeRel));
  if (targetReal !== rootReal && !targetReal.startsWith(rootPrefix)) {
    throw new Error("拒绝越界读取技能目录之外的资源");
  }
  const lock = await readSkillLockManifest(rootReal);
  if (lock.trustLevel === "quarantined") {
    throw new Error("该技能处于高风险隔离态（quarantined），已禁止加载其资源");
  }
  const expected = lock.files.find((f) => f.relPath === safeRel);
  if (!expected) {
    throw new Error(`技能资源不在锁文件清单内，拒绝读取：${safeRel}`);
  }
  const buf = await readFile(targetReal);
  if (buf.length !== expected.sizeBytes || createHash("sha256").update(buf).digest("hex") !== expected.sha256) {
    throw new Error(`技能资源完整性校验失败（文件可能被篡改）：${safeRel}`);
  }
  return { content: buf.toString("utf8"), trustLevel: lock.trustLevel };
}

/** Verify every locked file (used before body injection). */
export async function verifySkillBundleIntegrity(
  skillDir: string
): Promise<{ ok: boolean; trustLevel: SkillTrustLevel; reason?: string }> {
  try {
    const lock = await readSkillLockManifest(skillDir);
    if (lock.trustLevel === "quarantined") {
      return { ok: false, trustLevel: lock.trustLevel, reason: "quarantined" };
    }
    for (const entry of lock.files) {
      const safeRel = sanitizeBundleRelPath(entry.relPath);
      const buf = await readFile(join(skillDir, safeRel));
      if (buf.length !== entry.sizeBytes || createHash("sha256").update(buf).digest("hex") !== entry.sha256) {
        return { ok: false, trustLevel: lock.trustLevel, reason: `integrity mismatch: ${entry.relPath}` };
      }
    }
    return { ok: true, trustLevel: lock.trustLevel };
  } catch (err) {
    return {
      ok: false,
      trustLevel: "quarantined",
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
