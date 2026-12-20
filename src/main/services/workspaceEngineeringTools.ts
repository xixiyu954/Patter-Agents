/**
 * PR-13 workspace engineering tools (stage 3 integration).
 *
 * These functions are NOT an execution system: they are only reachable
 * through ToolRegistry.invoke, which enforces the PR-14 approval gate
 * (grep = trusted read-only; applyPatch/runCommand = fixed L2).
 *
 * Hardening vs the pack original (xhigh pre-review P0-05/P0-06):
 *  - grep: trusted rg resolution, --no-config, no link following,
 *    explicit `--` parameter boundary, glob validation, sensitive
 *    paths excluded by structured path check on each result;
 *  - applyPatch: existing regular UTF-8 text files only, size cap,
 *    sensitive-path and symlink-chain rejection, unique non-empty
 *    anchor, before/after hashes, same-path serialization, commit-time
 *    version re-check, atomic replace, summary-only result;
 *  - runCommand: structured argv, shell:false, executable resolved to
 *    a real path (workspace-local programs rejected unless explicitly
 *    path-qualified inside the workspace and still L2), minimal
 *    environment allowlist (credentials stripped), AbortSignal kills
 *    the process tree, timeout/output caps. This is NOT an OS sandbox.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, readdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const MAX_PATCH_FILE_BYTES = 1024 * 1024;
export const MAX_COMMAND_OUTPUT_CHARS = 16_000;
export const MAX_COMMAND_TIMEOUT_MS = 120_000;

const SENSITIVE_BASENAME_RE =
  /^(\.env(\..+)?|id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.p12|.*\.pfx|credentials\.json|auth\.json|secrets?\..*|.*\.kdbx)$/i;
const SENSITIVE_DIR_SEGMENTS = new Set([".ssh", ".aws", ".gnupg", ".git", "node_modules"]);

export function isSensitiveRelPath(relPath: string): boolean {
  const segments = relPath.replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter(Boolean);
  for (const seg of segments) if (SENSITIVE_DIR_SEGMENTS.has(seg.toLowerCase())) return true;
  const last = segments[segments.length - 1] ?? "";
  if (last === ".env.example" || last === ".env.sample") return false;
  return SENSITIVE_BASENAME_RE.test(last);
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

async function resolveWorkspaceRoot(rootPath: string): Promise<string> {
  const rootReal = await realpath(resolve(rootPath));
  const st = await stat(rootReal);
  if (!st.isDirectory()) throw new Error("Workspace root is not a directory");
  return rootReal;
}

async function assertInsideWorkspace(rootReal: string, relPath: string): Promise<string> {
  if (!relPath || relPath.includes("\0") || isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) {
    throw new Error(`PATH_ESCAPE: 非法相对路径（${relPath}）`);
  }
  const target = resolve(rootReal, relPath.replace(/\\/g, "/"));
  const rel = relative(rootReal, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`PATH_ESCAPE: 路径越出工作区边界（${relPath}）`);
  }
  let cursor = rootReal;
  for (const seg of rel.split(sep)) {
    cursor = join(cursor, seg);
    try {
      const st = await lstat(cursor);
      if (st.isSymbolicLink()) throw new Error(`SYMLINK_DETECTED: ${relPath}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") break;
      throw err;
    }
  }
  return target;
}

/** Resolve a bare program name against PATH to a real file, or null. */
export function resolveExecutableOnPath(command: string): string | null {
  if (!command || command.includes("\0")) return null;
  const hasSep = command.includes("/") || command.includes("\\");
  const candidates: string[] = [];
  if (hasSep || isAbsolute(command)) {
    candidates.push(resolve(command));
  } else {
    const exts =
      process.platform === "win32"
        ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
        : [""];
    for (const dir of (process.env.PATH || "").split(delimiter).filter(Boolean)) {
      for (const ext of exts) {
        candidates.push(join(dir, command.toLowerCase().endsWith(ext.toLowerCase()) ? command : command + ext));
      }
      candidates.push(join(dir, command));
    }
  }
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      // keep searching
    }
  }
  return null;
}

const ENV_ALLOWLIST = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
  "LANG", "LC_ALL", "TZ", "TERM", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
  "OS", "COMPUTERNAME", "USERNAME", "LOGNAME", "SHELL", "PWD",
]);

/** Minimal environment: credentials and behaviour-altering vars stripped. */
export function buildMinimalEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (ENV_ALLOWLIST.has(key.toUpperCase())) env[key] = value;
  }
  env.CI = "1";
  env.NO_COLOR = "1";
  for (const [k, v] of Object.entries(extra)) env[k] = v;
  return env;
}

export function killProcessTree(child: ChildProcess): void {
  if (!child.pid || child.killed) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, shell: false });
      return;
    } catch {
      // fall through
    }
  }
  try {
    if (child.pid) process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }
}

function compileGlobMatcher(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  let rx = "^";
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === "*" && normalized[i + 1] === "*") {
      if (normalized[i + 2] === "/") {
        rx += "(?:.*/)?";
        i += 2;
      } else {
        rx += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      rx += "[^/]*";
    } else if (ch === "?") {
      rx += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      rx += "\\" + ch;
    } else {
      rx += ch;
    }
  }
  rx += "$";
  return new RegExp(rx, process.platform === "win32" ? "i" : "");
}

async function workspaceGrepNodeFallback(
  rootReal: string,
  pattern: string,
  opts: { glob?: string; maxMatches: number; signal?: AbortSignal }
): Promise<{ matches: string[]; truncated: boolean }> {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(escaped);
  }
  const globRx = opts.glob ? compileGlobMatcher(opts.glob) : null;
  const maxMatches = opts.maxMatches;
  const maxFiles = 4000;
  const maxFileBytes = 1024 * 1024;
  const maxPerFile = 20;
  const deadline = Date.now() + 8_000;
  const matches: string[] = [];
  let truncated = false;
  let scannedFiles = 0;
  const queue: string[] = [""];

  while (queue.length > 0 && scannedFiles < maxFiles) {
    if (opts.signal?.aborted) throw new Error("ABORTED: grep 已取消");
    if (Date.now() > deadline) {
      truncated = true;
      break;
    }
    const relDir = queue.shift()!;
    const absDir = relDir ? join(rootReal, relDir) : rootReal;
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (opts.signal?.aborted) throw new Error("ABORTED: grep 已取消");
      if (entry.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (isSensitiveRelPath(rel)) continue;
      const absPath = join(absDir, entry.name);
      if (entry.isDirectory()) {
        queue.push(rel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (globRx && !globRx.test(rel) && !globRx.test(entry.name)) continue;
      scannedFiles += 1;
      if (scannedFiles > maxFiles) {
        truncated = true;
        break;
      }
      let st;
      try {
        st = await lstat(absPath);
      } catch {
        continue;
      }
      if (!st.isFile() || st.isSymbolicLink() || st.size > maxFileBytes) continue;
      let buf: Buffer;
      try {
        buf = await readFile(absPath);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue;
      const lines = buf.toString("utf8").split(/\r?\n/);
      let fileHits = 0;
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!regex.test(line)) continue;
        if (matches.length >= maxMatches) {
          truncated = true;
          return { matches, truncated };
        }
        matches.push(`./${rel}:${i + 1}:${line}`);
        fileHits += 1;
        if (fileHits >= maxPerFile) break;
      }
    }
  }
  return { matches, truncated };
}

export async function workspaceGrep(
  rootPath: string,
  pattern: string,
  opts: { glob?: string; maxMatches?: number; signal?: AbortSignal } = {}
): Promise<{ matches: string[]; truncated: boolean }> {
  if (!pattern || pattern.includes("\0") || pattern.length > 500) {
    throw new Error("grep pattern 非法或过长");
  }
  if (opts.glob !== undefined) {
    if (
      !opts.glob ||
      opts.glob.includes("\0") ||
      opts.glob.startsWith("-") ||
      opts.glob.includes("..") ||
      isAbsolute(opts.glob)
    ) {
      throw new Error("grep glob 非法");
    }
  }
  const rootReal = await resolveWorkspaceRoot(rootPath);
  const maxMatches = Math.min(Math.max(opts.maxMatches ?? 80, 1), 200);
  const rgPath = resolveExecutableOnPath("rg");
  if (!rgPath) {
    return workspaceGrepNodeFallback(rootReal, pattern, {
      glob: opts.glob,
      maxMatches,
      signal: opts.signal,
    });
  }
  const args = [
    "--no-config",
    "--line-number",
    "--no-heading",
    "--color=never",
    "--no-follow",
    "--max-count=20",
    "--max-filesize=1M",
  ];
  if (opts.glob) args.push("--glob", opts.glob);
  args.push("--", pattern, ".");
  return await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(rgPath, args, {
      cwd: rootReal,
      shell: false,
      windowsHide: true,
      env: buildMinimalEnv(),
      detached: process.platform !== "win32",
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      killProcessTree(child);
    }, 8_000);
    const onAbort = () => killProcessTree(child);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < 2 * 1024 * 1024) stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 8192) stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      rejectPromise(new Error(`workspace_grep 执行失败：${err.message}`));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      if (opts.signal?.aborted) {
        rejectPromise(new Error("ABORTED: grep 已取消"));
        return;
      }
      if (code !== 0 && code !== 1) {
        rejectPromise(new Error(`workspace_grep 执行失败（exit=${code}）：${stderr.slice(0, 300)}`));
        return;
      }
      const lines = stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .filter((line) => {
          // Structured path check: rg prints ./rel/path:line:content
          const m = line.match(/^\.?\/?(.+?):\d+:/);
          if (!m) return false;
          return !isSensitiveRelPath(m[1]);
        });
      resolvePromise({
        matches: lines.slice(0, maxMatches),
        truncated: lines.length > maxMatches,
      });
    });
  });
}

const patchLocks = new Map<string, Promise<unknown>>();

export interface PatchPlan {
  relPath: string;
  absPath: string;
  rootReal: string;
  beforeHash: string;
  afterHash: string;
  beforeContent: string;
  afterContent: string;
}

/** Compute (but do not apply) a patch against the current file version. */
export async function planWorkspacePatch(
  rootPath: string,
  relPath: string,
  oldSnippet: string,
  newSnippet: string
): Promise<PatchPlan> {
  if (!oldSnippet) throw new Error("补丁锚点不能为空");
  if (oldSnippet.length > 64 * 1024 || newSnippet.length > 256 * 1024) {
    throw new Error("补丁内容超出上限");
  }
  const normalizedRel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (isSensitiveRelPath(normalizedRel)) {
    throw new Error(`SENSITIVE_PATH: 拒绝修改敏感文件（${normalizedRel}）`);
  }
  const rootReal = await resolveWorkspaceRoot(rootPath);
  const absPath = await assertInsideWorkspace(rootReal, normalizedRel);
  const st = await lstat(absPath).catch(() => null);
  if (!st || !st.isFile() || st.isSymbolicLink()) {
    throw new Error(`补丁目标不是已存在的常规文件：${normalizedRel}`);
  }
  if (st.size > MAX_PATCH_FILE_BYTES) throw new Error("补丁目标文件超出 1MB 上限");
  const buf = await readFile(absPath);
  if (buf.includes(0)) throw new Error("补丁目标是二进制文件，拒绝修改");
  const beforeContent = buf.toString("utf8");
  if (Buffer.from(beforeContent, "utf8").length !== buf.length) {
    throw new Error("补丁目标不是有效 UTF-8 文本，拒绝修改");
  }
  const firstIdx = beforeContent.indexOf(oldSnippet);
  if (firstIdx === -1) throw new Error(`补丁锚点未命中：文件 ${normalizedRel} 中不存在完全匹配的 oldSnippet`);
  if (beforeContent.indexOf(oldSnippet, firstIdx + 1) !== -1) {
    throw new Error(`补丁锚点不唯一：文件 ${normalizedRel} 中存在多处匹配，请补充更多上下文行`);
  }
  const afterContent =
    beforeContent.slice(0, firstIdx) + newSnippet + beforeContent.slice(firstIdx + oldSnippet.length);
  return {
    relPath: normalizedRel,
    absPath,
    rootReal,
    beforeHash: sha256Text(beforeContent),
    afterHash: sha256Text(afterContent),
    beforeContent,
    afterContent,
  };
}

/**
 * Apply a previously planned (and approved) patch. Re-verifies the file
 * still matches the planned before-hash immediately before the atomic
 * replace; any concurrent modification aborts without overwriting.
 */
export async function applyPlannedPatch(
  plan: PatchPlan,
  opts: { signal?: AbortSignal } = {}
): Promise<{ ok: true; relPath: string; beforeHash: string; afterHash: string }> {
  const key = plan.absPath.toLowerCase();
  const previous = patchLocks.get(key) ?? Promise.resolve();
  const run = previous.then(async () => {
    if (opts.signal?.aborted) throw new Error("ABORTED: 补丁已取消，未写入");
    const current = await readFile(plan.absPath, "utf8").catch(() => null);
    if (current === null || sha256Text(current) !== plan.beforeHash) {
      throw new Error("PATCH_CONFLICT: 文件在审批后已被修改，已拒绝覆盖，请重新读取后重试");
    }
    const tmp = join(
      dirname(plan.absPath),
      `.patter-patch-${process.pid}-${randomUUID().slice(0, 8)}.tmp`
    );
    try {
      await writeFile(tmp, plan.afterContent, "utf8");
      if (opts.signal?.aborted) throw new Error("ABORTED: 补丁已取消，未写入");
      const recheck = await readFile(plan.absPath, "utf8").catch(() => null);
      if (recheck === null || sha256Text(recheck) !== plan.beforeHash) {
        throw new Error("PATCH_CONFLICT: 文件在提交前已被修改，已拒绝覆盖");
      }
      await rename(tmp, plan.absPath);
    } catch (err) {
      await unlink(tmp).catch(() => undefined);
      throw err;
    }
    const written = await readFile(plan.absPath, "utf8");
    if (sha256Text(written) !== plan.afterHash) {
      throw new Error("PATCH_VERIFY_FAILED: 写入后哈希校验失败");
    }
    return { ok: true as const, relPath: plan.relPath, beforeHash: plan.beforeHash, afterHash: plan.afterHash };
  });
  patchLocks.set(key, run.catch(() => undefined));
  return run;
}

export async function workspaceApplyPatch(
  rootPath: string,
  relPath: string,
  oldSnippet: string,
  newSnippet: string
): Promise<{ ok: true; relPath: string; beforeHash: string; afterHash: string }> {
  const plan = await planWorkspacePatch(rootPath, relPath, oldSnippet, newSnippet);
  return applyPlannedPatch(plan);
}

export interface RunCommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  resolvedExecutable: string;
}

export async function workspaceRunCommand(
  rootPath: string,
  command: string,
  args: string[],
  opts: { timeoutMs?: number; maxOutputChars?: number; signal?: AbortSignal } = {}
): Promise<RunCommandResult> {
  if (!command || command.includes("\0") || args.some((a) => a.includes("\0"))) {
    throw new Error("命令或参数包含非法字符");
  }
  if (args.length > 64 || args.some((a) => a.length > 4096)) {
    throw new Error("命令参数超出上限");
  }
  const rootReal = await resolveWorkspaceRoot(rootPath);
  const resolved = resolveExecutableOnPath(command);
  if (!resolved) throw new Error(`命令未找到：${command}`);
  const resolvedReal = await realpath(resolved).catch(() => resolved);
  // A bare name must not resolve to a program inside the workspace
  // (PATH hijack by repo content); an explicit workspace path is
  // allowed but remains fixed-L2 approved by the registry gate.
  const commandHasSep = command.includes("/") || command.includes("\\");
  if (!commandHasSep && (resolvedReal === rootReal || resolvedReal.startsWith(rootReal + sep))) {
    throw new Error("拒绝执行工作区内的同名程序（PATH 劫持防护）");
  }
  const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 30_000, 100), MAX_COMMAND_TIMEOUT_MS);
  const maxOutputChars = Math.min(opts.maxOutputChars ?? MAX_COMMAND_OUTPUT_CHARS, MAX_COMMAND_OUTPUT_CHARS);

  // Windows batch shims need the controlled executor; importing it here
  // would create a stage12-internal cycle, so the registry layer routes
  // .cmd/.bat through execCliBinarySafely before calling this function
  // with a resolved node/script pair. Direct .cmd/.bat is refused.
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(resolvedReal)) {
    throw new Error("WINDOWS_BATCH_REQUIRES_CONTROLLED_EXECUTOR");
  }

  return await new Promise<RunCommandResult>((resolvePromise, rejectPromise) => {
    const child = spawn(resolvedReal, args, {
      cwd: rootReal,
      shell: false,
      windowsHide: true,
      env: buildMinimalEnv(),
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const appendCapped = (prev: string, chunk: Buffer): string => {
      const next = prev + chunk.toString("utf8");
      if (next.length <= maxOutputChars) return next;
      const head = next.slice(0, Math.floor(maxOutputChars * 0.4));
      const tail = next.slice(-Math.floor(maxOutputChars * 0.55));
      return `${head}\n...[输出已截断]...\n${tail}`;
    };
    child.stdout?.on("data", (d: Buffer) => (stdout = appendCapped(stdout, d)));
    child.stderr?.on("data", (d: Buffer) => (stderr = appendCapped(stderr, d)));
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);
    const onAbort = () => killProcessTree(child);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      rejectPromise(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolvePromise({ exitCode: code, stdout, stderr, timedOut, resolvedExecutable: resolvedReal });
    });
  });
}
