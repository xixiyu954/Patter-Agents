/**
 * PR-15 git worktree isolation (stage 3 integration).
 *
 * Rulings applied (xhigh pre-review P0-11, P1-09/P1-10):
 *  - worktrees live under <dataDir>/worktrees/<repoHash>/<taskDir>/,
 *    never inside the user repository (no git-status pollution);
 *  - review produces an IMMUTABLE candidate commit object (temporary
 *    index, worktree index untouched); approval binds the candidate
 *    commit id; merge applies exactly that object via
 *    `git merge --squash <candidate>` and reports "applied and staged,
 *    not finally committed";
 *  - merge never auto-disposes; dispose refuses dirty worktrees unless
 *    an explicitly approved discard is passed; branch deletion only
 *    when merged or approved-discard;
 *  - the registry is persisted and cross-checked against
 *    `git worktree list` on recovery; orphan records are reported,
 *    never auto-deleted;
 *  - diff text is never trimmed; file lists use -z parsing.
 * This service is only reachable through the stage-3 facade, which
 * enforces PR-14 approval for create/merge/discard.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { buildMinimalEnv } from "./workspaceEngineeringTools";

const execFileAsync = promisify(execFile);

async function runGit(
  cwd: string,
  args: string[],
  opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv; trim?: boolean } = {}
): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    timeout: opts.timeoutMs ?? 30_000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    shell: false,
    env: opts.env ?? buildMinimalEnv(),
  });
  return opts.trim === false ? stdout : stdout.trim();
}

export interface TaskWorktreeHandle {
  taskId: string;
  repoRoot: string;
  worktreePath: string;
  branchName: string;
  baseCommit: string;
}

export interface WorktreeReviewBundle {
  taskId: string;
  branchName: string;
  baseCommit: string;
  candidateCommit: string;
  changedFiles: string[];
  diffStat: string;
  unifiedDiff: string;
  diffHash: string;
}

interface RegistryRecord extends TaskWorktreeHandle {
  targetBranch: string;
  createdAt: string;
}

function repoHash(repoReal: string): string {
  return createHash("sha256").update(repoReal.toLowerCase()).digest("hex").slice(0, 16);
}

function taskDirName(taskId: string): string {
  const safe = taskId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "task";
  const suffix = createHash("sha256").update(taskId).digest("hex").slice(0, 8);
  return `${safe}-${suffix}`;
}

function assertValidBranchName(branchName: string): void {
  if (
    !branchName ||
    branchName !== branchName.trim() ||
    branchName.startsWith("-") ||
    branchName === "HEAD" ||
    branchName.includes("@{") ||
    /[\u0000-\u001f\u007f]/.test(branchName)
  ) {
    throw new Error(`Invalid worktree branch name: ${branchName}`);
  }
}

export type RegisteredWorktreeTarget = string | TaskWorktreeHandle;

export class WorktreeIsolationService {
  private readonly handles = new Map<string, RegistryRecord>();
  private readonly busyPaths = new Set<string>();
  private readonly mergingRepos = new Set<string>();
  private readonly baseDir: string;

  constructor(opts: { baseDir: string }) {
    this.baseDir = resolve(opts.baseDir);
    mkdirSync(this.baseDir, { recursive: true });
    this.loadRegistry();
  }

  private registryPath(): string {
    return join(this.baseDir, "registry.json");
  }

  private loadRegistry(): void {
    try {
      const raw = readFileSync(this.registryPath(), "utf8");
      const parsed = JSON.parse(raw) as { records?: RegistryRecord[] };
      for (const record of parsed.records ?? []) {
        if (record && typeof record.worktreePath === "string") {
          this.handles.set(this.pathKey(record.worktreePath), record);
        }
      }
    } catch {
      // Missing/corrupt registry: start empty; git worktrees on disk
      // are reported as orphans, never auto-deleted.
    }
  }

  private saveRegistry(): void {
    const tmp = `${this.registryPath()}.tmp-${process.pid}`;
    writeFileSync(
      tmp,
      `${JSON.stringify({ schemaVersion: 1, records: [...this.handles.values()] }, null, 2)}\n`,
      { mode: 0o600 }
    );
    renameSync(tmp, this.registryPath());
  }

  private pathKey(path: string): string {
    const absolute = resolve(path);
    return process.platform === "win32" ? absolute.toLowerCase() : absolute;
  }

  private targetKey(target: RegisteredWorktreeTarget): string {
    return this.pathKey(typeof target === "string" ? target : target.worktreePath);
  }

  private requireHandle(target: RegisteredWorktreeTarget): RegistryRecord {
    const handle = this.handles.get(this.targetKey(target));
    if (!handle) throw new Error("Unknown or already disposed task worktree.");
    if (
      typeof target !== "string" &&
      (target.taskId !== handle.taskId ||
        target.branchName !== handle.branchName ||
        target.baseCommit !== handle.baseCommit ||
        this.pathKey(target.repoRoot) !== this.pathKey(handle.repoRoot))
    ) {
      throw new Error("Stale or mismatched task worktree handle.");
    }
    return handle;
  }

  private async withPathLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
    if (this.busyPaths.has(key)) throw new Error("A worktree operation is already in progress.");
    this.busyPaths.add(key);
    try {
      return await operation();
    } finally {
      this.busyPaths.delete(key);
    }
  }

  getRegisteredHandle(worktreePath: string): TaskWorktreeHandle | undefined {
    const handle = this.handles.get(this.pathKey(worktreePath));
    return handle ? { ...handle } : undefined;
  }

  listRegistered(): TaskWorktreeHandle[] {
    return [...this.handles.values()].map((h) => ({ ...h }));
  }

  /** Records whose directory no longer exists or is not git-registered. */
  async listOrphaned(): Promise<Array<{ handle: TaskWorktreeHandle; reason: string }>> {
    const orphans: Array<{ handle: TaskWorktreeHandle; reason: string }> = [];
    for (const handle of this.handles.values()) {
      if (!existsSync(handle.worktreePath)) {
        orphans.push({ handle: { ...handle }, reason: "worktree directory missing" });
        continue;
      }
      try {
        const list = await runGit(handle.repoRoot, ["worktree", "list", "--porcelain", "-z"]);
        const registered = list
          .split("\0")
          .some((f) => f.startsWith("worktree ") && this.pathKey(f.slice(9)) === this.pathKey(handle.worktreePath));
        if (!registered) orphans.push({ handle: { ...handle }, reason: "not in git worktree registry" });
      } catch (err) {
        orphans.push({
          handle: { ...handle },
          reason: `git check failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
    return orphans;
  }

  async createTaskWorktree(
    repoRoot: string,
    taskId: string,
    baseRef = "HEAD",
    branchName?: string
  ): Promise<TaskWorktreeHandle> {
    if (!taskId.trim()) throw new Error("A task identifier is required.");
    const repoReal = await realpath(resolve(repoRoot));
    const dirName = taskDirName(taskId);
    const worktreePath = join(this.baseDir, repoHash(repoReal), dirName);
    const key = this.pathKey(worktreePath);
    return this.withPathLock(key, async () => {
      if (this.handles.has(key)) {
        throw new Error("A worktree for this task already exists.");
      }
      const branch = branchName ?? `patter/task-${dirName}`;
      assertValidBranchName(branch);
      if (!baseRef || baseRef.startsWith("-")) throw new Error("Invalid worktree base reference.");
      const checkedBranch = await runGit(repoReal, ["check-ref-format", "--branch", branch]);
      if (checkedBranch !== branch) throw new Error("Git normalized the requested branch unexpectedly.");
      const baseCommit = await runGit(repoReal, [
        "rev-parse",
        "--verify",
        "--end-of-options",
        `${baseRef}^{commit}`,
      ]);
      const targetBranch = await runGit(repoReal, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
      await mkdir(join(this.baseDir, repoHash(repoReal)), { recursive: true });
      if (existsSync(worktreePath)) {
        throw new Error("Worktree directory already exists without a registry record; refusing to reuse.");
      }
      await runGit(repoReal, ["worktree", "add", "-b", branch, worktreePath, baseCommit]);
      const record: RegistryRecord = {
        taskId,
        repoRoot: repoReal,
        worktreePath,
        branchName: branch,
        baseCommit,
        targetBranch,
        createdAt: new Date().toISOString(),
      };
      this.handles.set(key, record);
      this.saveRegistry();
      return { ...record };
    });
  }

  readonly createWorkerWorktree = async (
    repoRoot: string,
    workerId: string,
    branchName: string
  ): Promise<string> => {
    if (!branchName.trim()) throw new Error("A worker branch name is required.");
    const handle = await this.createTaskWorktree(repoRoot, workerId, "HEAD", branchName);
    return handle.worktreePath;
  };

  private async verifyWorkerBranch(handle: RegistryRecord): Promise<void> {
    const currentBranch = await runGit(handle.worktreePath, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "HEAD",
    ]);
    if (currentBranch !== handle.branchName) {
      throw new Error("The worker worktree is no longer on its registered branch.");
    }
  }

  /**
   * Build the immutable candidate commit from the worktree content
   * using a temporary index (the worktree's own index is untouched),
   * then diff base..candidate. Re-running on unchanged content yields
   * the same candidate commit id.
   */
  async collectReviewDiff(target: RegisteredWorktreeTarget): Promise<WorktreeReviewBundle> {
    const key = this.targetKey(target);
    return this.withPathLock(key, async () => {
      const handle = this.requireHandle(target);
      await this.verifyWorkerBranch(handle);
      const indexFile = join(this.baseDir, repoHash(handle.repoRoot), `.candidate-${taskDirName(handle.taskId)}.index`);
      const env = buildMinimalEnv({ GIT_INDEX_FILE: indexFile });
      await runGit(handle.worktreePath, ["add", "-A", "--", "."], { env });
      const tree = await runGit(handle.worktreePath, ["write-tree"], { env });
      const candidateCommit = await runGit(
        handle.worktreePath,
        ["commit-tree", tree, "-p", handle.baseCommit, "-m", `patter candidate ${handle.taskId}`],
        {
          env: buildMinimalEnv({
            GIT_INDEX_FILE: indexFile,
            GIT_AUTHOR_NAME: "Patter",
            GIT_AUTHOR_EMAIL: "patter@localhost",
            GIT_COMMITTER_NAME: "Patter",
            GIT_COMMITTER_EMAIL: "patter@localhost",
            GIT_AUTHOR_DATE: "2026-01-01T00:00:00+00:00",
            GIT_COMMITTER_DATE: "2026-01-01T00:00:00+00:00",
          }),
        }
      );
      const nameStatusZ = await runGit(
        handle.repoRoot,
        ["diff", "--name-status", "-z", handle.baseCommit, candidateCommit],
        { trim: false }
      );
      const changedFiles: string[] = [];
      const fields = nameStatusZ.split("\0").filter(Boolean);
      for (let i = 0; i < fields.length; i++) {
        const status = fields[i];
        if (/^[RC]/.test(status)) {
          // rename/copy: status, old path, new path
          if (fields[i + 2]) changedFiles.push(fields[i + 2]);
          i += 2;
        } else if (fields[i + 1]) {
          changedFiles.push(fields[i + 1]);
          i += 1;
        }
      }
      const diffStat = await runGit(handle.repoRoot, [
        "diff",
        "--stat",
        handle.baseCommit,
        candidateCommit,
      ]);
      const unifiedDiff = await runGit(
        handle.repoRoot,
        ["diff", handle.baseCommit, candidateCommit],
        { trim: false }
      );
      return {
        taskId: handle.taskId,
        branchName: handle.branchName,
        baseCommit: handle.baseCommit,
        candidateCommit,
        changedFiles,
        diffStat,
        unifiedDiff,
        diffHash: createHash("sha256").update(unifiedDiff).digest("hex"),
      };
    });
  }

  readonly getWorktreeDiff = async (
    worktreePath: string
  ): Promise<{ changedFiles: string[]; diffText: string }> => {
    const review = await this.collectReviewDiff(worktreePath);
    return { changedFiles: [...review.changedFiles], diffText: review.unifiedDiff };
  };

  /**
   * Apply exactly the reviewed candidate object. Only callable via the
   * stage-3 facade after PR-14 approval bound to candidateCommit.
   * Result is staged in the main worktree, NOT finally committed.
   * The worktree is retained for explicit dispose.
   */
  async merge(
    target: RegisteredWorktreeTarget,
    _commitMessage: string,
    reviewedBundle: WorktreeReviewBundle
  ): Promise<{ ok: true; mergedBranch: string; candidateCommit: string; staged: true; note: string }> {
    const key = this.targetKey(target);
    return this.withPathLock(key, async () => {
      const handle = this.requireHandle(target);
      const repoKey = this.pathKey(handle.repoRoot);
      if (this.mergingRepos.has(repoKey)) {
        throw new Error("Another worker is already merging into this repository.");
      }
      this.mergingRepos.add(repoKey);
      try {
        await this.verifyWorkerBranch(handle);
        const targetBranch = await runGit(handle.repoRoot, [
          "symbolic-ref",
          "--quiet",
          "--short",
          "HEAD",
        ]);
        if (targetBranch !== handle.targetBranch) {
          throw new Error("The target repository branch changed after worktree creation.");
        }
        const targetHead = await runGit(handle.repoRoot, ["rev-parse", "--verify", "HEAD"]);
        if (targetHead !== handle.baseCommit) {
          throw new Error("The target repository base changed; a new review is required.");
        }
        const mainStatus = await runGit(handle.repoRoot, ["status", "--porcelain"]);
        if (mainStatus) {
          throw new Error("The target repository contains uncommitted changes.");
        }
        if (!reviewedBundle || reviewedBundle.baseCommit !== handle.baseCommit) {
          throw new Error("Reviewed bundle does not match this worktree base.");
        }
        if (reviewedBundle.changedFiles.length === 0) {
          throw new Error("There are no reviewed changes to merge.");
        }
        // The candidate must still be the exact object the current
        // worktree content produces; any drift requires re-review.
        const current = await this.collectReviewDiffLocked(handle);
        if (current.candidateCommit !== reviewedBundle.candidateCommit) {
          throw new Error("The worktree changed after review; merge has been blocked.");
        }
        try {
          await runGit(handle.repoRoot, ["merge", "--squash", reviewedBundle.candidateCommit]);
        } catch (err) {
          // Leave the conflicted state for manual recovery; never
          // force-clean a merge in progress.
          throw new Error(
            `Squash merge failed and was left for manual recovery: ${err instanceof Error ? err.message : String(err)}`
          );
        }
        return {
          ok: true,
          mergedBranch: handle.branchName,
          candidateCommit: reviewedBundle.candidateCommit,
          staged: true,
          note: "已应用并暂存（git merge --squash），尚未最终提交；Worktree 保留待显式清理",
        };
      } finally {
        this.mergingRepos.delete(repoKey);
      }
    });
  }

  private async collectReviewDiffLocked(handle: RegistryRecord): Promise<WorktreeReviewBundle> {
    // collectReviewDiff acquires the path lock; merge already holds it,
    // so call the inner implementation through a lock-free path.
    const indexFile = join(this.baseDir, repoHash(handle.repoRoot), `.candidate-${taskDirName(handle.taskId)}.index`);
    const env = buildMinimalEnv({ GIT_INDEX_FILE: indexFile });
    await runGit(handle.worktreePath, ["add", "-A", "--", "."], { env });
    const tree = await runGit(handle.worktreePath, ["write-tree"], { env });
    const candidateCommit = await runGit(
      handle.worktreePath,
      ["commit-tree", tree, "-p", handle.baseCommit, "-m", `patter candidate ${handle.taskId}`],
      {
        env: buildMinimalEnv({
          GIT_INDEX_FILE: indexFile,
          GIT_AUTHOR_NAME: "Patter",
          GIT_AUTHOR_EMAIL: "patter@localhost",
          GIT_COMMITTER_NAME: "Patter",
          GIT_COMMITTER_EMAIL: "patter@localhost",
          GIT_AUTHOR_DATE: "2026-01-01T00:00:00+00:00",
          GIT_COMMITTER_DATE: "2026-01-01T00:00:00+00:00",
        }),
      }
    );
    return {
      taskId: handle.taskId,
      branchName: handle.branchName,
      baseCommit: handle.baseCommit,
      candidateCommit,
      changedFiles: [],
      diffStat: "",
      unifiedDiff: "",
      diffHash: "",
    };
  }

  /**
   * Dispose a registered worktree. Dirty worktrees are refused unless
   * `approvedDiscard` is true (facade passes it only after a dedicated
   * PR-14 discard approval). Unknown paths are never deleted.
   */
  async dispose(
    target: RegisteredWorktreeTarget,
    opts: { approvedDiscard?: boolean } = {}
  ): Promise<void> {
    const key = this.targetKey(target);
    await this.withPathLock(key, async () => {
      if (!this.handles.has(key)) return; // idempotent; unknown = no-op
      const handle = this.requireHandle(target);
      if (existsSync(handle.worktreePath)) {
        const status = await runGit(handle.worktreePath, ["status", "--porcelain"]).catch(() => "unknown");
        const dirty = status.length > 0;
        if (dirty && !opts.approvedDiscard) {
          throw new Error("Worktree has uncommitted changes; explicit approved discard is required.");
        }
        const args = ["worktree", "remove"];
        if (opts.approvedDiscard) args.push("--force");
        args.push(handle.worktreePath);
        await runGit(handle.repoRoot, args);
      }
      // Branch deletion: only when merged into HEAD or approved discard.
      let branchMerged = false;
      try {
        await runGit(handle.repoRoot, [
          "merge-base",
          "--is-ancestor",
          handle.branchName,
          "HEAD",
        ]);
        branchMerged = true;
      } catch {
        branchMerged = false;
      }
      if (branchMerged || opts.approvedDiscard) {
        const existing = await runGit(handle.repoRoot, [
          "for-each-ref",
          "--format=%(refname)",
          `refs/heads/${handle.branchName}`,
        ]);
        if (existing.split(/\r?\n/).includes(`refs/heads/${handle.branchName}`)) {
          await runGit(handle.repoRoot, ["branch", "-D", "--", handle.branchName]);
        }
      }
      this.handles.delete(key);
      this.saveRegistry();
    });
  }

  readonly cleanupWorktree = async (worktreePath: string): Promise<void> => {
    await this.dispose(worktreePath);
  };
}

// Legacy free-function exports kept for interface compatibility; they
// require an explicit service instance in stage 3 and refuse to act
// as a parallel lifecycle implementation.
export async function createTaskWorktree(): Promise<never> {
  throw new Error("Use WorktreeIsolationService via the stage-3 facade (approval-gated).");
}
export async function collectWorktreeReviewDiff(): Promise<never> {
  throw new Error("Use WorktreeIsolationService via the stage-3 facade (approval-gated).");
}
export async function mergeWorktreeToMain(): Promise<never> {
  throw new Error("Use WorktreeIsolationService via the stage-3 facade (approval-gated).");
}
export async function disposeTaskWorktree(): Promise<never> {
  throw new Error("Use WorktreeIsolationService via the stage-3 facade (approval-gated).");
}

