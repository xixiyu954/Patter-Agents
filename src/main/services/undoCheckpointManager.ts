/**
 * PR-14 file-level undo checkpoints (stage 3 integration).
 *
 * Boundary (must be stated wherever this is surfaced): only files
 * captured here before a write can be restored. Network requests,
 * messages, MCP/command side effects and external-app changes are NOT
 * undoable through this manager.
 *
 * Hardening vs the pack original (xhigh pre-review P0-07):
 *  - checkpoint ids and directory names are hash-derived; raw runId /
 *    stepId / manifest paths never decide filesystem targets;
 *  - an atomic manifest is persisted per run (restart-safe) with
 *    workspace identity, normalized relative path, before/after/backup
 *    hashes, order and commit state (prepared -> committed);
 *  - rollback re-verifies workspace, path chain, backup integrity and
 *    current content; a file changed after the checkpoint is skipped
 *    (conflict) and earlier records for that file are not restored;
 *  - new files are deleted only when identity+hash still match;
 *  - restore is atomic; repeat rollback is idempotent;
 *  - backup/manifest files are user-private (0600/0700 best effort).
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

export type CheckpointState = "prepared" | "committed" | "rolled_back" | "conflict";

export interface FileCheckpointRecord {
  checkpointId: string;
  runId: string;
  stepId: string;
  /** Normalized workspace-relative path (posix separators). */
  relPath: string;
  existedBefore: boolean;
  beforeHash: string | null;
  /** Expected hash after the approved write; set at capture when known. */
  expectedAfterHash: string | null;
  /** Actual hash verified after the write committed. */
  afterHash: string | null;
  backupFileName: string | null;
  backupHash: string | null;
  state: CheckpointState;
  seq: number;
  createdAt: string;
}

interface RunManifest {
  schemaVersion: 1;
  runId: string;
  workspaceRootRealPath: string;
  records: FileCheckpointRecord[];
}

export interface RollbackReport {
  restoredCount: number;
  removedNewFiles: number;
  conflicts: Array<{ relPath: string; reason: string }>;
  skipped: number;
}

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function safeRunDirName(runId: string): string {
  return `run-${createHash("sha256").update(runId).digest("hex").slice(0, 24)}`;
}

function normalizeRel(relPath: string): string {
  const posix = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!posix || posix === "." || posix.split("/").some((s) => s === ".." || s === "")) {
    throw new Error(`Invalid checkpoint relative path: ${relPath}`);
  }
  return posix;
}

async function writePrivateAtomic(target: string, content: Buffer | string): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const tmp = `${target}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  await writeFile(tmp, content, { mode: 0o600 });
  await rename(tmp, target);
  await chmod(target, 0o600).catch(() => undefined);
}

export function rollbackPlanDigest(
  checkpoints: FileCheckpointRecord[],
  workspacePath: string
): string {
  const plan = checkpoints.map((c) => ({
    checkpointId: c.checkpointId,
    relPath: c.relPath,
    seq: c.seq,
    state: c.state,
    beforeHash: c.beforeHash,
    expectedAfterHash: c.expectedAfterHash,
    afterHash: c.afterHash,
    backupHash: c.backupHash,
  }));
  return sha256(JSON.stringify({ workspacePath, plan }));
}

export class UndoCheckpointManager {
  private readonly runLocks = new Map<string, Promise<unknown>>();
  constructor(private readonly checkpointDir: string) {}

  private async withRunLock<T>(runId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.runLocks.get(runId) ?? Promise.resolve();
    const run = previous.then(operation, operation);
    const tracked = run.catch(() => undefined);
    this.runLocks.set(runId, tracked);
    try {
      return await run;
    } finally {
      if (this.runLocks.get(runId) === tracked) this.runLocks.delete(runId);
    }
  }

  /**
   * Consume exactly the approved rollback plan: digest is recomputed
   * inside the manager under the per-run lock, so capture/commit
   * cannot expand the approved set between check and execution.
   */
  async rollbackApprovedPlan(
    runId: string,
    workspaceRoot: string,
    approvedPlanDigest: string
  ): Promise<RollbackReport> {
    return this.withRunLock(runId, async () => {
      const manifest = await this.loadManifest(runId);
      const records = manifest ? manifest.records : [];
      if (rollbackPlanDigest(records, workspaceRoot) !== approvedPlanDigest) {
        throw new Error("UNDO_PLAN_CHANGED: 回滚集合在审批后发生变化，拒绝执行旧计划");
      }
      return this.rollbackRunLocked(runId, workspaceRoot, manifest ?? undefined);
    });
  }

  private runDir(runId: string): string {
    return join(this.checkpointDir, safeRunDirName(runId));
  }

  private manifestPath(runId: string): string {
    return join(this.runDir(runId), "manifest.json");
  }

  private async loadManifest(runId: string): Promise<RunManifest | null> {
    try {
      const raw = await readFile(this.manifestPath(runId), "utf8");
      const parsed = JSON.parse(raw) as RunManifest;
      if (parsed.schemaVersion !== 1 || parsed.runId !== runId || !Array.isArray(parsed.records)) {
        throw new Error("Checkpoint manifest identity mismatch");
      }
      return parsed;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  private async saveManifest(manifest: RunManifest): Promise<void> {
    await writePrivateAtomic(
      this.manifestPath(manifest.runId),
      `${JSON.stringify(manifest, null, 2)}\n`
    );
  }

  /**
   * Capture a file before an approved write. `workspaceRoot` is the
   * trusted authorized root; `relPath` is workspace-relative. The
   * prepared record is persisted BEFORE the caller writes, so a crash
   * never presents an unconfirmed write as committed.
   */
  async captureBeforeWrite(opts: {
    runId: string;
    stepId: string;
    workspaceRoot: string;
    relPath: string;
    expectedAfterHash?: string | null;
  }): Promise<FileCheckpointRecord> {
    const rootReal = await realpath(resolve(opts.workspaceRoot));
    const relPath = normalizeRel(opts.relPath);
    const absPath = resolve(rootReal, relPath);
    const relCheck = relative(rootReal, absPath);
    if (relCheck.startsWith("..") || resolve(rootReal, relCheck) !== absPath) {
      throw new Error("Checkpoint target escapes the workspace");
    }
    // Reject symlink/junction anywhere in the existing chain.
    let cursor = rootReal;
    for (const seg of relPath.split("/")) {
      cursor = join(cursor, seg);
      try {
        const st = await lstat(cursor);
        if (st.isSymbolicLink()) throw new Error(`SYMLINK_DETECTED: ${relPath}`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") break;
        throw err;
      }
    }

    const manifest: RunManifest =
      (await this.loadManifest(opts.runId)) ?? {
        schemaVersion: 1,
        runId: opts.runId,
        workspaceRootRealPath: rootReal,
        records: [],
      };
    if (manifest.workspaceRootRealPath !== rootReal) {
      throw new Error("Checkpoint workspace identity changed for this run");
    }

    const checkpointId = `chk-${randomUUID()}`;
    const existedBefore = existsSync(absPath);
    let beforeHash: string | null = null;
    let backupFileName: string | null = null;
    let backupHash: string | null = null;
    if (existedBefore) {
      const st = await lstat(absPath);
      if (!st.isFile()) throw new Error("Checkpoint target is not a regular file");
      const content = await readFile(absPath);
      beforeHash = sha256(content);
      backupFileName = `${checkpointId}.bak`;
      backupHash = beforeHash;
      await writePrivateAtomic(join(this.runDir(opts.runId), backupFileName), content);
    }
    const record: FileCheckpointRecord = {
      checkpointId,
      runId: opts.runId,
      stepId: opts.stepId,
      relPath,
      existedBefore,
      beforeHash,
      expectedAfterHash: opts.expectedAfterHash ?? null,
      afterHash: null,
      backupFileName,
      backupHash,
      state: "prepared",
      seq: manifest.records.length + 1,
      createdAt: new Date().toISOString(),
    };
    manifest.records.push(record);
    await this.saveManifest(manifest);
    return { ...record };
  }

  /** Mark a prepared checkpoint committed after verifying the write. */
  async commitCheckpoint(
    runId: string,
    checkpointId: string,
    actualAfterHash: string
  ): Promise<FileCheckpointRecord> {
    const manifest = await this.loadManifest(runId);
    if (!manifest) throw new Error("Checkpoint manifest not found");
    const record = manifest.records.find((r) => r.checkpointId === checkpointId);
    if (!record) throw new Error("Checkpoint record not found");
    if (record.expectedAfterHash && record.expectedAfterHash !== actualAfterHash) {
      throw new Error("Checkpoint after-hash does not match the approved write");
    }
    record.afterHash = actualAfterHash;
    record.state = "committed";
    await this.saveManifest(manifest);
    return { ...record };
  }

  async listCheckpoints(runId: string): Promise<FileCheckpointRecord[]> {
    const manifest = await this.loadManifest(runId);
    return manifest ? manifest.records.map((r) => ({ ...r })) : [];
  }

  /**
   * Roll back committed checkpoints for a run, newest first. A file
   * whose current hash differs from the recorded afterHash is a
   * conflict: it is skipped (never overwritten) and earlier records
   * for the same file are not restored either.
   */
  async rollbackRun(runId: string, workspaceRoot: string): Promise<RollbackReport> {
    return this.withRunLock(runId, () => this.rollbackRunLocked(runId, workspaceRoot));
  }

  private async rollbackRunLocked(runId: string, workspaceRoot: string, approvedManifest?: RunManifest): Promise<RollbackReport> {
    const manifest = approvedManifest ?? (await this.loadManifest(runId));
    const report: RollbackReport = { restoredCount: 0, removedNewFiles: 0, conflicts: [], skipped: 0 };
    if (!manifest) return report;
    const rootReal = await realpath(resolve(workspaceRoot));
    if (manifest.workspaceRootRealPath !== rootReal) {
      throw new Error("Rollback workspace identity does not match the checkpoint manifest");
    }
    const conflictedPaths = new Set<string>();
    const targets = [...manifest.records].sort((a, b) => b.seq - a.seq);
    for (const record of targets) {
      if (record.state === "rolled_back") {
        report.skipped += 1;
        continue;
      }
      if (record.state !== "committed") {
        report.skipped += 1;
        continue;
      }
      if (conflictedPaths.has(record.relPath)) {
        report.skipped += 1;
        continue;
      }
      const relPath = normalizeRel(record.relPath);
      const absPath = resolve(rootReal, relPath);
      if (!absPath.startsWith(rootReal + sep) && absPath !== rootReal) {
        conflictedPaths.add(record.relPath);
        report.conflicts.push({ relPath, reason: "path escapes workspace" });
        continue;
      }
      // Symlink chain re-verification.
      let symlinkFound = false;
      let cursor = rootReal;
      for (const seg of relPath.split("/")) {
        cursor = join(cursor, seg);
        try {
          if ((await lstat(cursor)).isSymbolicLink()) symlinkFound = true;
        } catch {
          break;
        }
      }
      if (symlinkFound) {
        conflictedPaths.add(record.relPath);
        report.conflicts.push({ relPath, reason: "symlink in path chain" });
        continue;
      }
      const currentExists = existsSync(absPath);
      const currentHash = currentExists ? sha256(await readFile(absPath)) : null;
      if (record.afterHash !== null && currentHash !== record.afterHash) {
        conflictedPaths.add(record.relPath);
        record.state = "conflict";
        report.conflicts.push({
          relPath,
          reason: "file changed after the checkpointed write; not overwritten",
        });
        continue;
      }
      if (record.existedBefore) {
        if (!record.backupFileName || !/^[a-zA-Z0-9-]+\.bak$/.test(record.backupFileName)) {
          conflictedPaths.add(record.relPath);
          report.conflicts.push({ relPath, reason: "backup reference invalid" });
          continue;
        }
        const backupPath = join(this.runDir(runId), record.backupFileName);
        if (!existsSync(backupPath)) {
          conflictedPaths.add(record.relPath);
          report.conflicts.push({ relPath, reason: "backup missing" });
          continue;
        }
        const backupContent = await readFile(backupPath);
        if (record.backupHash && sha256(backupContent) !== record.backupHash) {
          conflictedPaths.add(record.relPath);
          report.conflicts.push({ relPath, reason: "backup integrity check failed" });
          continue;
        }
        await mkdir(dirname(absPath), { recursive: true });
        const tmp = `${absPath}.patter-undo-${process.pid}-${randomUUID().slice(0, 8)}`;
        await writeFile(tmp, backupContent);
        await rename(tmp, absPath);
        if (sha256(await readFile(absPath)) !== record.beforeHash) {
          conflictedPaths.add(record.relPath);
          report.conflicts.push({ relPath, reason: "restored content hash mismatch" });
          continue;
        }
        record.state = "rolled_back";
        report.restoredCount += 1;
      } else {
        // File created by the approved write: delete only on exact match
        // (hash equality already verified above when afterHash is set).
        if (currentExists) {
          if (record.afterHash === null) {
            conflictedPaths.add(record.relPath);
            report.conflicts.push({ relPath, reason: "created-file identity unverified" });
            continue;
          }
          await unlink(absPath);
          report.removedNewFiles += 1;
        }
        record.state = "rolled_back";
      }
    }
    await this.saveManifest(manifest);
    return report;
  }
}
