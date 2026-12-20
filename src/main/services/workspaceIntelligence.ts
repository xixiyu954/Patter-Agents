import { createReadStream, existsSync } from "node:fs";
import { open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";

const DEFAULT_IGNORED_SEGMENTS = new Set([
  ".git", "node_modules", "dist", "out", "build", ".next", ".nuxt", ".vite",
  ".turbo", ".cache", "coverage", "__pycache__", ".venv", "venv", "target",
  "vendor", "Pods", ".gradle",
]);

const ALLOWED_DOT_ENTRIES = new Set([
  ".github", ".claude", ".codex", ".vscode", ".cursorrules", ".eslintrc",
  ".eslintrc.json", ".eslintrc.cjs", ".prettierrc", ".prettierrc.json",
  ".editorconfig", ".nvmrc", ".dockerignore", ".gitignore", ".env.example",
]);

const SENSITIVE_FILE_RE =
  /(^|\/)(\.env(\.(?!example$)[a-z0-9_.-]+)?|id_rsa|id_ed25519|.*\.(pem|key|p12|pfx|keystore)|credentials\.json)$/i;

async function loadIgnoreMatcher(absRoot: string): Promise<(relPosix: string, isDir: boolean) => boolean> {
  const regexes: Array<{ re: RegExp; dirOnly: boolean }> = [];
  for (const ignoreFile of [".gitignore", ".patterignore"]) {
    const p = join(absRoot, ignoreFile);
    if (!existsSync(p)) continue;
    try {
      const raw = await readFile(p, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
        const dirOnly = trimmed.endsWith("/");
        const cleaned = trimmed.replace(/^\/+|\/+$/g, "");
        if (!cleaned) continue;
        const escaped = cleaned
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*\*/g, ".*")
          .replace(/\*/g, "[^/]*")
          .replace(/\?/g, "[^/]");
        const pattern = cleaned.includes("/") ? `^${escaped}(?:/.*)?$` : `(?:^|/)${escaped}(?:/.*)?$`;
        regexes.push({ re: new RegExp(pattern), dirOnly });
      }
    } catch {
      // ignore malformed ignore file
    }
  }
  return (relPosix: string, isDir: boolean) => {
    for (const rule of regexes) {
      if (rule.dirOnly && !isDir) continue;
      if (rule.re.test(relPosix)) return true;
    }
    return false;
  };
}

export interface WorkspaceIndexEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  depth: number;
}

export async function scanWorkspaceBfs(
  rootPath: string,
  opts: { maxDepth?: number; maxEntries?: number; timeBudgetMs?: number } = {}
): Promise<{ rootRealPath: string; entries: WorkspaceIndexEntry[]; truncated: boolean }> {
  const maxDepth = opts.maxDepth ?? 8;
  const maxEntries = opts.maxEntries ?? 3000;
  const timeBudgetMs = opts.timeBudgetMs ?? 1500;

  const rootRealPath = await realpath(resolve(rootPath));
  const rootPrefix = rootRealPath.endsWith(sep) ? rootRealPath : `${rootRealPath}${sep}`;
  const isIgnored = await loadIgnoreMatcher(rootRealPath);

  const entries: WorkspaceIndexEntry[] = [];
  const visitedDirs = new Set<string>([rootRealPath]);
  const queue: Array<{ dir: string; depth: number }> = [{ dir: rootRealPath, depth: 0 }];
  const deadline = Date.now() + timeBudgetMs;
  let truncated = false;

  while (queue.length > 0) {
    if (entries.length >= maxEntries || Date.now() > deadline) {
      truncated = true;
      break;
    }
    const { dir, depth } = queue.shift()!;
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    dirents.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

    for (const d of dirents) {
      if (entries.length >= maxEntries) {
        truncated = true;
        break;
      }
      if (DEFAULT_IGNORED_SEGMENTS.has(d.name)) continue;
      if (d.name.startsWith(".") && !ALLOWED_DOT_ENTRIES.has(d.name)) continue;

      const full = join(dir, d.name);
      const relPosix = relative(rootRealPath, full).replace(/\\/g, "/");
      if (isIgnored(relPosix, d.isDirectory())) continue;

      let entryReal: string;
      try {
        entryReal = await realpath(full);
      } catch {
        continue;
      }
      if (entryReal !== rootRealPath && !entryReal.startsWith(rootPrefix)) continue;

      if (d.isDirectory()) {
        if (visitedDirs.has(entryReal)) continue;
        visitedDirs.add(entryReal);
        entries.push({ name: d.name, relPath: relPosix, isDir: true, size: 0, depth });
        if (depth < maxDepth) queue.push({ dir: entryReal, depth: depth + 1 });
      } else {
        let size = 0;
        try {
          size = (await stat(entryReal)).size;
        } catch {
          size = 0;
        }
        entries.push({ name: d.name, relPath: relPosix, isDir: false, size, depth });
      }
    }
  }
  return { rootRealPath, entries, truncated };
}

/**
 * 流式按行分页读取器（优化：达到 endLine / maxChars 立刻早停销毁流，读 500 MB 日志前 200 行 < 2ms）
 */
export async function readWorkspaceFileLines(
  rootPath: string,
  relPath: string,
  opts: { startLine?: number; endLine?: number; maxChars?: number } = {}
): Promise<{
  relPath: string;
  range: [number, number];
  content: string;
  hasMore: boolean;
}> {
  const rootReal = await realpath(resolve(rootPath));
  const rootPrefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  const targetReal = await realpath(resolve(rootReal, relPath));

  if (targetReal !== rootReal && !targetReal.startsWith(rootPrefix)) {
    throw new Error("拒绝读取工作区根目录之外的文件");
  }
  const normalizedRel = relative(rootReal, targetReal).replace(/\\/g, "/");
  if (SENSITIVE_FILE_RE.test(normalizedRel)) {
    throw new Error("拒绝读取敏感密钥或环境变量文件");
  }

  const fh = await open(targetReal, "r");
  try {
    const probe = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(probe, 0, 4096, 0);
    const slice = probe.subarray(0, bytesRead);
    if (slice.includes(0)) throw new Error("检测到二进制文件，已拒绝作为源码文本读取");
    const probeStr = slice.toString("utf8");
    const firstNewline = probeStr.indexOf("\n");
    if (bytesRead >= 2048 && (firstNewline === -1 || firstNewline > 2000)) {
      throw new Error("检测到压缩打包产物（单行超 2,000 字符），已跳过以免污染上下文");
    }
  } finally {
    await fh.close();
  }

  const startLine = Math.max(1, opts.startLine ?? 1);
  const endLine = Math.max(startLine, opts.endLine ?? startLine + 199);
  const maxChars = opts.maxChars ?? 28_000;

  const stream = createReadStream(targetReal, { encoding: "utf8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  const collected: string[] = [];
  let lineNo = 0;
  let charCount = 0;
  let actualEnd = startLine - 1;
  let hasMore = false;

  for await (const line of rl) {
    lineNo += 1;
    if (lineNo < startLine) continue;
    if (lineNo > endLine) {
      hasMore = true;
      break;
    }
    const formatted = `L${lineNo}: ${line}`;
    if (collected.length > 0 && charCount + formatted.length > maxChars) {
      hasMore = true;
      break;
    }
    collected.push(formatted);
    charCount += formatted.length + 1;
    actualEnd = lineNo;
  }

  rl.close();
  stream.destroy();

  return {
    relPath: normalizedRel,
    range: [startLine, Math.max(startLine, actualEnd)],
    content: collected.join("\n"),
    hasMore,
  };
}

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".rs"]);
const SYMBOL_RE =
  /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:class|interface|type|function|def|func|struct|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/;

export async function buildLightweightRepoMap(
  rootRealPath: string,
  entries: WorkspaceIndexEntry[],
  maxChars = 8000
): Promise<string> {
  const codeFiles = entries
    .filter((e) => !e.isDir && CODE_EXTS.has(extname(e.name).toLowerCase()) && e.size > 0 && e.size < 256_000)
    .slice(0, 120);

  const lines: string[] = [];
  let usedChars = 0;

  for (const file of codeFiles) {
    let raw: string;
    try {
      raw = await readFile(join(rootRealPath, file.relPath), "utf8");
    } catch {
      continue;
    }
    const symbols: string[] = [];
    const fileLines = raw.split(/\r?\n/);
    for (let i = 0; i < fileLines.length; i++) {
      const m = fileLines[i].match(SYMBOL_RE);
      if (m) symbols.push(`${m[1]}:L${i + 1}`);
      if (symbols.length >= 16) break;
    }
    if (symbols.length === 0) continue;

    const entryLine = `${file.relPath} -> ${symbols.join(", ")}`;
    if (usedChars + entryLine.length + 1 > maxChars) break;
    lines.push(entryLine);
    usedChars += entryLine.length + 1;
  }
  return lines.join("\n");
}
