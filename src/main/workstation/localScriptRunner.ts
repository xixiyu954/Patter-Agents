/**
 * 受控本地脚本执行，非 OS 级沙箱。
 *
 * 子进程继承当前用户权限；环境过滤、工作区校验、超时、
 * 输出上限及进程树终止不提供文件系统、网络或账户隔离。
 *
 * 本模块不执行审批。生产调用者必须是统一审批完成后的
 * ToolRegistry 工具执行路径。
 */

import {
  execFile,
  spawn,
} from "node:child_process";

import {
  createHash,
  randomUUID,
} from "node:crypto";

import {
  accessSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";

import {
  basename,
  delimiter,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import { TextDecoder } from "node:util";

import type { ProducedArtifact } from "./types";

export const SCRIPT_WARNING =
  "受控本地脚本执行，非 OS 级沙箱，继承当前用户权限，不可 Undo";

export const MAX_SCRIPT_FILE_BYTES = 1024 * 1024;
export const MAX_INLINE_SCRIPT_BYTES = 256 * 1024;
export const MAX_SCRIPT_OUTPUT_BYTES = 128 * 1024;
export const MAX_SCRIPT_ARTIFACTS = 64;

const MAX_SNAPSHOT_ENTRIES = 512;
const MAX_SNAPSHOT_DEPTH = 4;
const DEFAULT_TIMEOUT_MS = 60_000;

export type ScriptRuntime = "python" | "node";

export interface ScriptExecutionRequest {
  runtime: ScriptRuntime;
  workspaceRoot: string;
  outputSubdir?: string;
  scriptPath?: string;
  inlineCode?: string;
  args?: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ScriptBindings {
  readonly scriptHash: string;
  readonly runtime: ScriptRuntime;
  readonly args: readonly string[];
  readonly workspaceRoot: string;
  readonly outputSubdir: string;
  readonly timeoutMs: number;
  readonly interpreterPath: string;
  readonly interpreterMode:
    | "system"
    | "node-host"
    | "electron-run-as-node";
  readonly sourceMode: "file" | "inline";
}

export interface ApprovedScriptExecutionRequest
  extends ScriptExecutionRequest {
  expectedHash: string;
  expectedBindings?: ScriptBindings;
}

export interface ScriptExecutionResponse {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
  outputTruncated: boolean;
  artifacts: ProducedArtifact[];
  durationMs: number;
  treeTerminationFailed?: boolean;
}

export interface LocalScriptRunnerOptions {
  /**
   * 只允许主进程可信配置传入，不能来自工具输入。
   */
  pythonBin?: string;
  nodeBin?: string;

  /**
   * 仅在打包配置已确认 RunAsNode Fuse 开启时设置 true。
   */
  electronRunAsNodeEnabled?: boolean;
}

interface ResolvedInterpreter {
  path: string;
  mode: ScriptBindings["interpreterMode"];
}

interface InspectedScript {
  bytes: Buffer;
  root: string;
  directory: string;
  extension: string;
  outputDir: string;
  bindings: ScriptBindings;
}

interface FileSnapshot {
  path: string;
  size: number;
  mtimeMs: number;
  signature: string;
}

interface OwnedTempFile {
  path: string;
  dev: number;
  ino: number;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  ".pdf": "application/pdf",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".html": "text/html",
};

function fail(code: string): never {
  throw new Error(code);
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    fail("SCRIPT_CANCELLED");
  }
}

function sha256(bytes: Buffer): string {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

function isContained(root: string, path: string): boolean {
  const rel = relative(root, path);

  return (
    !isAbsolute(rel) &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`)
  );
}

function requireContained(
  root: string,
  path: string
): string {
  if (!isContained(root, path)) {
    fail("SCRIPT_PATH_OUTSIDE_WORKSPACE");
  }

  return path;
}

function canonicalRoot(input: string): string {
  if (
    typeof input !== "string" ||
    !input ||
    input.includes("\0") ||
    !isAbsolute(input)
  ) {
    fail("SCRIPT_WORKSPACE_REQUIRED");
  }

  const root = realpathSync(input);
  const stat = lstatSync(root);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail("SCRIPT_INVALID_WORKSPACE");
  }

  return root;
}

function validateRelativeParts(path: string): void {
  const parts = path.split(/[\\/]/u);

  for (const part of parts) {
    if (
      part === ".." ||
      part === "." ||
      part.length === 0 ||
      part.includes("\0")
    ) {
      fail("SCRIPT_INVALID_PATH_COMPONENT");
    }

    if (
      process.platform === "win32" &&
      (
        /[:*?"<>|]/u.test(part) ||
        /[ .]$/u.test(part) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu
          .test(part)
      )
    ) {
      fail("SCRIPT_INVALID_WINDOWS_PATH");
    }
  }
}

/**
 * 所有现存组件均拒绝符号链接及 junction。
 * 允许最后若干目录尚未创建，但不允许越过工作区。
 */
function checkedPath(
  root: string,
  candidate: string,
  relativeOnly = false
): string {
  if (
    typeof candidate !== "string" ||
    !candidate ||
    candidate.includes("\0") ||
    candidate.length > 4096 ||
    candidate.split(/[\\/]/u).includes("..")
  ) {
    fail("SCRIPT_INVALID_PATH");
  }

  if (relativeOnly && isAbsolute(candidate)) {
    fail("SCRIPT_OUTPUT_MUST_BE_RELATIVE");
  }

  if (
    process.platform === "win32" &&
    (
      candidate.startsWith("\\\\") ||
      /^[a-z]:[^\\/]/iu.test(candidate)
    )
  ) {
    fail("SCRIPT_INVALID_WINDOWS_PATH");
  }

  const path = requireContained(
    root,
    resolve(root, candidate)
  );

  const rel = relative(root, path);

  if (!rel) {
    fail("SCRIPT_PATH_MUST_NOT_BE_ROOT");
  }

  validateRelativeParts(rel);

  let current = root;

  for (const part of rel.split(sep)) {
    current = join(current, part);

    const entry = lstatSync(current, {
      throwIfNoEntry: false,
    });

    if (!entry) break;

    if (entry.isSymbolicLink()) {
      fail("SCRIPT_LINK_NOT_ALLOWED");
    }

    const actual = realpathSync(current);

    requireContained(root, actual);

    if (relative(current, actual) !== "") {
      fail("SCRIPT_REDIRECT_NOT_ALLOWED");
    }
  }

  return path;
}

function ensureOutputDirectory(
  root: string,
  outputDir: string
): void {
  const rel = relative(root, outputDir);
  let current = root;

  for (const part of rel.split(sep)) {
    current = checkedPath(root, join(current, part));

    const existing = lstatSync(current, {
      throwIfNoEntry: false,
    });

    if (!existing) {
      mkdirSync(current, {
        recursive: false,
        mode: 0o700,
      });
    }

    checkedPath(root, current);

    const stat = lstatSync(current);

    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      fail("SCRIPT_INVALID_OUTPUT_DIRECTORY");
    }
  }
}

function readBoundedRegularFile(
  root: string,
  path: string,
  maximum: number
): Buffer {
  const checked = checkedPath(root, path);
  const before = lstatSync(checked);

  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1
  ) {
    fail("SCRIPT_REGULAR_FILE_REQUIRED");
  }

  if (before.size > maximum) {
    fail("SCRIPT_FILE_TOO_LARGE");
  }

  const noFollow =
    process.platform === "win32"
      ? 0
      : constants.O_NOFOLLOW ?? 0;

  const fd = openSync(
    checked,
    constants.O_RDONLY | noFollow
  );

  try {
    const stat = fstatSync(fd);

    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino
    ) {
      fail("SCRIPT_FILE_IDENTITY_CHANGED");
    }

    if (stat.size > maximum) {
      fail("SCRIPT_FILE_TOO_LARGE");
    }

    const buffer = Buffer.alloc(maximum + 1);
    let offset = 0;

    while (offset < buffer.length) {
      const n = readSync(
        fd,
        buffer,
        offset,
        buffer.length - offset,
        offset
      );

      if (n === 0) break;

      offset += n;
    }

    if (offset > maximum) {
      fail("SCRIPT_FILE_TOO_LARGE");
    }

    const after = fstatSync(fd);

    if (
      after.size !== offset ||
      after.mtimeMs !== stat.mtimeMs ||
      after.ctimeMs !== stat.ctimeMs
    ) {
      fail("SCRIPT_FILE_CHANGED_DURING_READ");
    }

    return Buffer.from(buffer.subarray(0, offset));
  } finally {
    closeSync(fd);
  }
}

function validateArguments(
  value: readonly string[] | undefined
): readonly string[] {
  const args = value ?? [];

  if (
    !Array.isArray(args) ||
    args.length > 64 ||
    args.some((arg) =>
      typeof arg !== "string" ||
      arg.includes("\0") ||
      Buffer.byteLength(arg, "utf8") > 4096
    ) ||
    Buffer.byteLength(JSON.stringify(args), "utf8") >
      24 * 1024
  ) {
    fail("SCRIPT_INVALID_ARGUMENTS");
  }

  return Object.freeze([...args]);
}

function normalizeTimeout(value?: number): number {
  const timeout = value ?? DEFAULT_TIMEOUT_MS;

  if (!Number.isFinite(timeout)) {
    fail("SCRIPT_INVALID_TIMEOUT");
  }

  return Math.max(
    1000,
    Math.min(600_000, Math.trunc(timeout))
  );
}

function validBinary(
  path: string,
  root: string
): string | undefined {
  try {
    if (!isAbsolute(path)) return undefined;

    const real = realpathSync(path);

    if (isContained(root, real)) {
      return undefined;
    }

    const stat = lstatSync(real);

    if (!stat.isFile()) return undefined;

    if (
      process.platform === "win32" &&
      extname(real).toLowerCase() !== ".exe"
    ) {
      return undefined;
    }

    accessSync(
      real,
      process.platform === "win32"
        ? constants.F_OK
        : constants.X_OK
    );

    return real;
  } catch {
    return undefined;
  }
}

function resolveFromPath(
  names: string[],
  root: string
): string | undefined {
  for (const directory of (
    process.env.PATH ?? ""
  ).split(delimiter)) {
    const clean = directory.replace(/^"|"$/gu, "");

    if (
      !clean ||
      !isAbsolute(clean) ||
      isContained(root, resolve(clean))
    ) {
      continue;
    }

    for (const name of names) {
      const found = validBinary(
        join(clean, name),
        root
      );

      if (found) return found;
    }
  }

  return undefined;
}

function safeEnvironment(
  root: string,
  output: string,
  interpreter: ResolvedInterpreter
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};

  /*
   * 白名单继承，不使用容易遗漏的密钥变量黑名单。
   * 不继承 NODE_OPTIONS、NODE_PATH、PYTHONPATH、
   * ELECTRON_*、代理凭据或云服务凭据。
   */
  for (const key of [
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TZ",
  ]) {
    const value = process.env[key];

    if (value !== undefined) {
      env[key] = value;
    }
  }

  const trustedDirectories = new Set<string>([
    dirname(interpreter.path),
  ]);

  if (process.platform === "win32") {
    if (env.SystemRoot) {
      trustedDirectories.add(
        join(env.SystemRoot, "System32")
      );

      trustedDirectories.add(env.SystemRoot);
    }
  } else {
    trustedDirectories.add("/usr/bin");
    trustedDirectories.add("/bin");
  }

  env.PATH = [...trustedDirectories].join(delimiter);
  env.PATTER_WORKSPACE_ROOT = root;
  env.PATTER_OUTPUT_DIR = output;

  env.PYTHONIOENCODING = "utf-8";
  env.PYTHONUTF8 = "1";
  env.PYTHONDONTWRITEBYTECODE = "1";

  if (interpreter.mode === "electron-run-as-node") {
    env.ELECTRON_RUN_AS_NODE = "1";
  }

  return env;
}

function createOwnedScript(
  inspected: InspectedScript
): OwnedTempFile {
  const path = checkedPath(
    inspected.root,
    join(
      inspected.directory,
      `.patter-exec-${randomUUID()}${inspected.extension}`
    )
  );

  const fd = openSync(path, "wx", 0o600);

  const stat = fstatSync(fd);

  const owned: OwnedTempFile = {
    path,
    dev: stat.dev,
    ino: stat.ino,
  };

  let written = false;

  try {
    writeFileSync(fd, inspected.bytes);
    fsyncSync(fd);

    written = true;

    return owned;
  } finally {
    closeSync(fd);

    if (!written) {
      removeOwnedScript(owned);
    }
  }
}

function removeOwnedScript(owned: OwnedTempFile): void {
  const stat = lstatSync(owned.path, {
    throwIfNoEntry: false,
  });

  if (!stat) return;

  if (
    stat.isFile() &&
    !stat.isSymbolicLink() &&
    stat.dev === owned.dev &&
    stat.ino === owned.ino
  ) {
    unlinkSync(owned.path);
    return;
  }

  fail("SCRIPT_TEMP_IDENTITY_CHANGED");
}

function snapshotFiles(
  root: string,
  directory: string
): Map<string, FileSnapshot> {
  const result = new Map<string, FileSnapshot>();

  let visited = 0;

  const walk = (
    current: string,
    depth: number
  ): void => {
    if (
      depth > MAX_SNAPSHOT_DEPTH ||
      visited >= MAX_SNAPSHOT_ENTRIES
    ) {
      return;
    }

    checkedPath(root, current);

    const directoryStat = lstatSync(current);

    if (
      directoryStat.isSymbolicLink() ||
      !directoryStat.isDirectory()
    ) {
      fail("SCRIPT_OUTPUT_DIRECTORY_CHANGED");
    }

    const dir = opendirSync(current);

    try {
      while (visited < MAX_SNAPSHOT_ENTRIES) {
        const entry = dir.readSync();

        if (!entry) break;

        visited += 1;

        if (
          entry.name.startsWith(".") ||
          entry.name === "node_modules" ||
          entry.name === "__pycache__" ||
          entry.isSymbolicLink()
        ) {
          continue;
        }

        const full = join(current, entry.name);
        const stat = lstatSync(full, {
          throwIfNoEntry: false,
        });

        if (!stat || stat.isSymbolicLink()) {
          continue;
        }

        if (stat.isDirectory()) {
          walk(full, depth + 1);
          continue;
        }

        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          !isContained(root, realpathSync(full))
        ) {
          continue;
        }

        result.set(full, {
          path: full,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          signature: [
            stat.dev,
            stat.ino,
            stat.size,
            stat.mtimeMs,
            stat.ctimeMs,
          ].join(":"),
        });
      }
    } finally {
      dir.closeSync();
    }
  };

  walk(directory, 0);

  return result;
}

function changedArtifacts(
  root: string,
  before: Map<string, FileSnapshot>,
  after: Map<string, FileSnapshot>
): ProducedArtifact[] {
  const artifacts: ProducedArtifact[] = [];

  for (const [path, current] of after) {
    if (artifacts.length >= MAX_SCRIPT_ARTIFACTS) {
      break;
    }

    if (
      before.get(path)?.signature === current.signature
    ) {
      continue;
    }

    const relativePath =
      relative(root, path).replace(/\\/gu, "/");

    const extension = extname(path).toLowerCase();

    artifacts.push({
      id: createHash("sha256")
        .update(relativePath)
        .update(":")
        .update(current.signature)
        .digest("hex")
        .slice(0, 24),

      name: basename(path),
      relativePath,
      absolutePath: path,
      mimeType:
        MIME_BY_EXTENSION[extension] ??
        "application/octet-stream",
      sizeBytes: current.size,
      createdAt: new Date(current.mtimeMs).toISOString(),
    });
  }

  return artifacts;
}

/**
 * 先按原始字节总量截取，再解码。
 * stream:true 不输出截断位置残留的不完整 UTF-8 字符。
 */
function decodeCapped(
  buffers: Buffer[],
  maximum: number
): string {
  if (maximum <= 0) return "";

  const decoder = new TextDecoder("utf-8");
  const bytes = Buffer.concat(buffers);

  const decoded = decoder.decode(
    bytes.subarray(0, maximum),
    { stream: true }
  );

  const encoded = Buffer.from(decoded, "utf8");

  if (encoded.length <= maximum) {
    return decoded;
  }

  return new TextDecoder("utf-8").decode(
    encoded.subarray(0, maximum),
    { stream: true }
  );
}

function terminateProcessTree(
  pid: number,
  killDirect: () => void
): Promise<boolean> {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return Promise.resolve(false);
  }

  if (process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGKILL");
      return Promise.resolve(true);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code === "ESRCH"
      ) {
        return Promise.resolve(true);
      }

      try {
        killDirect();
      } catch {
        // 不把直接子进程的终止误报为进程树终止成功。
      }

      return Promise.resolve(false);
    }
  }

  const systemRoot = process.env.SystemRoot;

  if (!systemRoot || !/^[a-z]:\\/iu.test(systemRoot)) {
    try {
      killDirect();
    } catch {
      // 由返回值声明清理未确认。
    }

    return Promise.resolve(false);
  }

  const executable = join(
    systemRoot,
    "System32",
    "taskkill.exe"
  );

  return new Promise<boolean>((resolvePromise) => {
    execFile(
      executable,
      ["/PID", String(pid), "/T", "/F"],
      {
        shell: false,
        timeout: 10_000,
        windowsHide: true,
        maxBuffer: 32 * 1024,
      },
      (error) => {
        if (error) {
          try {
            killDirect();
          } catch {
            // 仅回退直接子进程，不能声称完整清理成功。
          }

          resolvePromise(false);
          return;
        }

        resolvePromise(true);
      }
    );
  });
}

export class LocalScriptRunner {
  constructor(
    private readonly options: LocalScriptRunnerOptions = {}
  ) {}

  private interpreter(
    runtime: ScriptRuntime,
    root: string
  ): ResolvedInterpreter {
    const explicit =
      runtime === "python"
        ? this.options.pythonBin
        : this.options.nodeBin;

    if (explicit !== undefined) {
      const binary = validBinary(explicit, root);

      if (!binary) {
        fail("SCRIPT_CONFIGURED_RUNTIME_UNAVAILABLE");
      }

      if (
        runtime === "node" &&
        process.versions.electron &&
        binary === realpathSync(process.execPath)
      ) {
        if (
          this.options.electronRunAsNodeEnabled !== true
        ) {
          fail("SCRIPT_ELECTRON_RUN_AS_NODE_NOT_CONFIRMED");
        }

        return {
          path: binary,
          mode: "electron-run-as-node",
        };
      }

      return {
        path: binary,
        mode: "system",
      };
    }

    const windows = process.platform === "win32";

    const names =
      runtime === "python"
        ? windows
          ? ["python.exe", "python3.exe"]
          : ["python3", "python"]
        : windows
          ? ["node.exe"]
          : ["node"];

    const binary = resolveFromPath(names, root);

    if (binary) {
      const isElectronHost =
        !!process.versions.electron &&
        binary === realpathSync(process.execPath);

      if (!isElectronHost) {
        return {
          path: binary,
          mode: "system",
        };
      }
    }

    if (runtime === "python") {
      fail("SCRIPT_PYTHON_RUNTIME_UNAVAILABLE");
    }

    const host = validBinary(process.execPath, root);

    if (!host) {
      fail("SCRIPT_NODE_RUNTIME_UNAVAILABLE");
    }

    if (!process.versions.electron) {
      return {
        path: host,
        mode: "node-host",
      };
    }

    if (
      this.options.electronRunAsNodeEnabled !== true
    ) {
      fail("SCRIPT_ELECTRON_RUN_AS_NODE_NOT_CONFIRMED");
    }

    return {
      path: host,
      mode: "electron-run-as-node",
    };
  }

  private inspect(
    req: ScriptExecutionRequest
  ): InspectedScript {
    checkAbort(req.signal);

    if (
      req.runtime !== "node" &&
      req.runtime !== "python"
    ) {
      fail("SCRIPT_INVALID_RUNTIME");
    }

    const hasFile = req.scriptPath !== undefined;
    const hasInline = req.inlineCode !== undefined;

    if (hasFile === hasInline) {
      fail("SCRIPT_EXACTLY_ONE_SOURCE_REQUIRED");
    }

    const root = canonicalRoot(req.workspaceRoot);

    const outputDir = checkedPath(
      root,
      req.outputSubdir ?? "patter-output",
      true
    );

    const existingOutput = lstatSync(outputDir, {
      throwIfNoEntry: false,
    });

    if (
      existingOutput &&
      (
        !existingOutput.isDirectory() ||
        existingOutput.isSymbolicLink()
      )
    ) {
      fail("SCRIPT_INVALID_OUTPUT_DIRECTORY");
    }

    let bytes: Buffer;
    let directory: string;
    let extension: string;

    if (hasFile) {
      const inputPath = req.scriptPath;

      if (
        typeof inputPath !== "string" ||
        inputPath.length === 0
      ) {
        fail("SCRIPT_INVALID_FILE_PATH");
      }

      const scriptFile = checkedPath(root, inputPath);

      extension = extname(scriptFile).toLowerCase();

      const allowed =
        req.runtime === "python"
          ? [".py"]
          : [".js", ".mjs", ".cjs"];

      if (!allowed.includes(extension)) {
        fail("SCRIPT_EXTENSION_MISMATCH");
      }

      bytes = readBoundedRegularFile(
        root,
        scriptFile,
        MAX_SCRIPT_FILE_BYTES
      );

      directory = dirname(scriptFile);
    } else {
      const source = req.inlineCode;

      if (
        typeof source !== "string" ||
        source.trim().length === 0
      ) {
        fail("SCRIPT_INLINE_REQUIRED");
      }

      if (
        Buffer.byteLength(source, "utf8") >
          MAX_INLINE_SCRIPT_BYTES
      ) {
        fail("SCRIPT_INLINE_TOO_LARGE");
      }

      bytes = Buffer.from(source, "utf8");
      directory = root;
      extension =
        req.runtime === "python" ? ".py" : ".mjs";
    }

    checkAbort(req.signal);

    const interpreter = this.interpreter(
      req.runtime,
      root
    );

    const bindings: ScriptBindings = Object.freeze({
      scriptHash: sha256(bytes),
      runtime: req.runtime,
      args: validateArguments(req.args),
      workspaceRoot: root,
      outputSubdir: relative(root, outputDir)
        .replace(/\\/gu, "/"),
      timeoutMs: normalizeTimeout(req.timeoutMs),
      interpreterPath: interpreter.path,
      interpreterMode: interpreter.mode,
      sourceMode: hasFile ? "file" : "inline",
    });

    return {
      bytes,
      root,
      directory,
      extension,
      outputDir,
      bindings,
    };
  }

  /**
   * 审批准备阶段：只检查和读取，不创建输出目录、
   * 不写临时文件、不启动解释器。
   */
  prepare(req: ScriptExecutionRequest): ScriptBindings {
    return this.inspect(req).bindings;
  }

  async run(
    req: ApprovedScriptExecutionRequest
  ): Promise<ScriptExecutionResponse> {
    const start = Date.now();

    checkAbort(req.signal);

    if (
      typeof req.expectedHash !== "string" ||
      !/^[a-f0-9]{64}$/u.test(req.expectedHash)
    ) {
      fail("SCRIPT_EXPECTED_HASH_REQUIRED");
    }

    /*
     * 不复用准备阶段缓存的脚本内容。
     * 再次检查真实根目录、路径、文件身份、大小及内容。
     */
    const inspected = this.inspect(req);

    if (
      inspected.bindings.scriptHash !== req.expectedHash
    ) {
      fail("SCRIPT_HASH_MISMATCH");
    }

    if (
      req.expectedBindings &&
      JSON.stringify(req.expectedBindings) !==
        JSON.stringify(inspected.bindings)
    ) {
      fail("SCRIPT_APPROVAL_BINDINGS_CHANGED");
    }

    checkAbort(req.signal);

    ensureOutputDirectory(
      inspected.root,
      inspected.outputDir
    );

    const before = snapshotFiles(
      inspected.root,
      inspected.outputDir
    );

    checkAbort(req.signal);

    const owned = createOwnedScript(inspected);

    try {
      const verifiedCopy = readBoundedRegularFile(
        inspected.root,
        owned.path,
        MAX_SCRIPT_FILE_BYTES
      );

      if (sha256(verifiedCopy) !== req.expectedHash) {
        fail("SCRIPT_STAGED_HASH_MISMATCH");
      }

      checkAbort(req.signal);

      const bindings = inspected.bindings;

      const interpreter: ResolvedInterpreter = {
        path: bindings.interpreterPath,
        mode: bindings.interpreterMode,
      };

      const execution = await this.executeChild(
        interpreter,
        owned.path,
        inspected.root,
        inspected.outputDir,
        bindings,
        req.signal
      );

      const after = snapshotFiles(
        inspected.root,
        inspected.outputDir
      );

      return {
        ...execution,
        artifacts: changedArtifacts(
          inspected.root,
          before,
          after
        ),
        durationMs: Date.now() - start,
      };
    } finally {
      removeOwnedScript(owned);
    }
  }

  private async executeChild(
    interpreter: ResolvedInterpreter,
    scriptFile: string,
    root: string,
    outputDirectory: string,
    bindings: ScriptBindings,
    signal?: AbortSignal
  ): Promise<
    Omit<
      ScriptExecutionResponse,
      "artifacts" | "durationMs"
    >
  > {
    checkAbort(signal);

    const env = safeEnvironment(
      root,
      outputDirectory,
      interpreter
    );

    const args = [
      scriptFile,
      ...bindings.args,
    ];

    checkAbort(signal);

    return new Promise((resolvePromise, rejectPromise) => {
      let child: ReturnType<typeof spawn>;

      try {
        child = spawn(
          interpreter.path,
          args,
          {
            cwd: root,
            env,
            shell: false,
            detached: process.platform !== "win32",
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
          }
        );
      } catch {
        rejectPromise(new Error("SCRIPT_SPAWN_FAILED"));
        return;
      }

      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];

      let remaining = MAX_SCRIPT_OUTPUT_BYTES;
      let truncated = false;
      let timedOut = false;
      let cancelled = false;
      let spawnFailed = false;
      let finished = false;

      let termination: Promise<boolean> | undefined;

      const append = (
        destination: Buffer[],
        chunk: Buffer
      ): void => {
        if (remaining <= 0) {
          truncated = true;
          return;
        }

        const count = Math.min(
          chunk.length,
          remaining
        );

        destination.push(
          Buffer.from(chunk.subarray(0, count))
        );

        remaining -= count;

        if (count !== chunk.length) {
          truncated = true;
        }
      };

      child.stdout?.on("data", (chunk: Buffer) => {
        append(stdout, chunk);
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        append(stderr, chunk);
      });

      const stop = (
        reason: "timeout" | "cancelled"
      ): void => {
        if (finished || termination) return;

        if (reason === "timeout") {
          timedOut = true;
        } else {
          cancelled = true;
        }

        if (child.pid === undefined) {
          try {
            child.kill("SIGKILL");
          } catch {
            // spawn error/close 负责完成。
          }
          return;
        }

        termination = terminateProcessTree(
          child.pid,
          () => {
            child.kill("SIGKILL");
          }
        );
      };

      const onAbort = (): void => stop("cancelled");

      const timer = setTimeout(
        () => stop("timeout"),
        bindings.timeoutMs
      );

      signal?.addEventListener("abort", onAbort, {
        once: true,
      });

      if (signal?.aborted) {
        onAbort();
      }

      child.on("error", () => {
        spawnFailed = true;
      });

      child.on("close", (code) => {
        if (finished) return;

        finished = true;

        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);

        void (async () => {
          const terminated = termination
            ? await termination
            : true;

          const decodedOut = decodeCapped(
            stdout,
            MAX_SCRIPT_OUTPUT_BYTES
          );

          const available =
            MAX_SCRIPT_OUTPUT_BYTES -
            Buffer.byteLength(decodedOut, "utf8");

          let decodedErr = decodeCapped(
            stderr,
            available
          );

          if (spawnFailed && !decodedErr) {
            decodedErr = decodeCapped(
              [Buffer.from("SCRIPT_SPAWN_FAILED")],
              available
            );
          }

          resolvePromise({
            ok:
              !spawnFailed &&
              !timedOut &&
              !cancelled &&
              terminated &&
              code === 0,

            exitCode: spawnFailed ? -1 : code,
            stdout: decodedOut,
            stderr: decodedErr,
            timedOut,
            cancelled,
            outputTruncated: truncated,
            treeTerminationFailed: !terminated,
          });
        })().catch(() => {
          rejectPromise(
            new Error("SCRIPT_TERMINATION_FAILED")
          );
        });
      });
    });
  }
}
