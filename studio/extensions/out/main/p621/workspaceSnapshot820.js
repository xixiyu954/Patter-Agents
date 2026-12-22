"use strict";

// Internal rehearsal only. Snapshots are bounded and process-local. Restore
// requires a reviewed manifest, stages files on the same volume and uses
// compensating renames for I/O failures. No crash-atomic guarantee is implied.
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

function assertInsideRoot(rootDir, targetPath) {
  const root = path.resolve(rootDir);
  const target = path.resolve(root, targetPath);
  const rel = path.relative(root, target);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new Error("Path escape blocked");
  }
  return target;
}

function directory(dir) {
  if (!stat(dir)?.isDirectory() || fs.realpathSync.native(dir) !== dir) {
    throw new Error("Expected an ordinary, unredirected directory");
  }
}

function fileInfo(file) {
  const info = stat(file);
  if (!info?.isFile() || info.nlink !== 1 || fs.realpathSync.native(file) !== file) {
    throw new Error("Snapshot requires a regular, unlinked file");
  }
  return info;
}

function limit(value, max) {
  if (value === undefined) return max;
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new RangeError("Invalid snapshot limit");
  return value;
}

function createWorkspaceSnapshotManager(workspaceRoot, options = {}) {
  if (!workspaceRoot) throw new TypeError("workspaceRoot is required");
  const parent = path.resolve(options.allowedRoot || os.tmpdir());
  const root = assertInsideRoot(parent, path.resolve(workspaceRoot));
  if (!path.relative(parent, root)) throw new Error("Cannot snapshot the allowed root itself");
  directory(parent);
  directory(root);
  const maxFiles = limit(options.maxFiles, 5000);
  const maxBytes = limit(options.maxBytes, 200 * 1024 * 1024);
  const maxSnapshots = limit(options.maxSnapshots, 10);
  const snapshots = new Map();
  let storedBytes = 0;

  function scan(keepBytes = false, transaction = null) {
    const files = new Map();
    let bytes = 0;
    function walk(dir) {
      directory(dir);
      for (const name of fs.readdirSync(dir).sort()) {
        if ([".git", "node_modules"].includes(name.toLowerCase())) continue;
        const file = assertInsideRoot(root, path.join(dir, name));
        if (file === transaction) continue;
        if (name.startsWith(".patter-restore-")) throw new Error("Unresolved restore transaction");
        if (stat(file)?.isDirectory()) {
          walk(file);
          continue;
        }
        if (files.size >= maxFiles) throw new RangeError("Snapshot file limit exceeded");
        const { size, mode } = fileInfo(file);
        bytes += size;
        if (bytes > maxBytes || (keepBytes && storedBytes + bytes > maxBytes)) {
          throw new RangeError("Snapshot byte limit exceeded");
        }
        const data = fs.readFileSync(file);
        if (data.length !== size) throw new Error("File changed while scanning");
        const rel = path.relative(root, file).split(path.sep).join("/");
        files.set(rel, { sha256: sha256(data), mode: mode & 0o777, data: keepBytes ? data : undefined });
      }
    }
    walk(root);
    const manifestSha256 = sha256(JSON.stringify(Array.from(files, ([rel, info]) => [rel, info.sha256])));
    return { manifestSha256, files, bytes };
  }

  function captureSnapshot(label = "checkpoint") {
    if (snapshots.size >= maxSnapshots) throw new RangeError("Snapshot count limit exceeded");
    const snapshotId = "snap_" + crypto.randomUUID();
    const { files, bytes, manifestSha256 } = scan(true);
    const meta = { snapshotId, label: String(label), manifestSha256, fileCount: files.size, bytes };
    snapshots.set(snapshotId, { ...meta, files });
    storedBytes += bytes;
    return meta;
  }

  function releaseSnapshot(snapshotId) {
    const snap = snapshots.get(snapshotId);
    if (!snap) return false;
    storedBytes -= snap.bytes;
    return snapshots.delete(snapshotId);
  }

  function review(snapshotId) {
    const snap = snapshots.get(snapshotId);
    if (!snap) throw new Error("Unknown snapshot");
    const current = scan();
    const restore = [...snap.files.keys()].filter(rel => current.files.get(rel)?.sha256 !== snap.files.get(rel).sha256);
    const remove = [...current.files.keys()].filter(rel => !snap.files.has(rel));
    const plan = {
      snapshotId, manifestSha256: snap.manifestSha256, currentManifestSha256: current.manifestSha256,
      restoreCount: restore.length, removeCount: remove.length,
      status: restore.length || remove.length ? "conflict_blocked" : "unchanged"
    };
    return { plan, current, snap, restore, remove };
  }

  // Recheck each path component just before a write. Never follow a link or
  // silently replace a directory with a file. Only missing directories are made.
  function target(rel, created) {
    directory(root);
    const file = assertInsideRoot(root, rel);
    let dir = root;
    for (const name of rel.split("/").slice(0, -1)) {
      dir = path.join(dir, name);
      if (stat(dir)) directory(dir);
      else if (created) {
        fs.mkdirSync(dir);
        created.push(dir);
      }
    }
    if (stat(file)) fileInfo(file);
    return file;
  }

  function cleanup(transaction) {
    directory(root);
    directory(transaction);
    if (path.dirname(transaction) !== root || !/^\.patter-restore-[A-Za-z0-9]{6}$/.test(path.basename(transaction))) {
      throw new Error("Unexpected restore directory");
    }
    for (const name of fs.readdirSync(transaction)) {
      if (!/^(new|old)-\d+$/.test(name)) throw new Error("Unexpected transaction artifact");
      const file = assertInsideRoot(transaction, name);
      fileInfo(file);
      fs.unlinkSync(file);
    }
    fs.rmdirSync(transaction);
  }

  function rollbackToSnapshot(snapshotId, { expectedManifestSha256 } = {}) {
    const { plan, current, snap, restore, remove } = review(snapshotId);
    if (plan.status === "unchanged") return { ...plan, restored: 0, removed: 0 };
    if (expectedManifestSha256 !== current.manifestSha256) return plan;
    for (const rel of restore) target(rel);
    const transaction = fs.mkdtempSync(path.join(root, ".patter-restore-"));
    const staged = new Map();
    const backups = new Map();
    const installed = [];
    const created = [];
    let keepBackup = false;
    try {
      directory(transaction);
      for (const rel of restore) {
        const info = snap.files.get(rel);
        const next = path.join(transaction, "new-" + staged.size);
        fs.writeFileSync(next, info.data, { flag: "wx", mode: info.mode });
        if (sha256(fs.readFileSync(next)) !== info.sha256) throw new Error("Staging verification failed");
        staged.set(rel, next);
      }
      if (scan(false, transaction).manifestSha256 !== current.manifestSha256) {
        throw new Error("Workspace changed since approval");
      }
      for (const rel of [...remove, ...restore]) {
        if (!current.files.has(rel)) continue;
        const from = target(rel);
        const saved = path.join(transaction, "old-" + backups.size);
        if (sha256(fs.readFileSync(from)) !== current.files.get(rel).sha256) throw new Error("Concurrent edit");
        fs.renameSync(from, saved);
        backups.set(rel, saved);
      }
      for (const [rel, next] of staged) {
        const to = target(rel, created);
        if (stat(to)) throw new Error("Concurrent edit");
        fs.renameSync(next, to);
        installed.push(rel);
      }
      if (scan(false, transaction).manifestSha256 !== snap.manifestSha256) {
        throw new Error("Restore verification failed");
      }
    } catch (error) {
      const failures = [];
      function attempt(fn) { try { fn(); } catch (e) { failures.push(e); } }
      for (const rel of installed.reverse()) attempt(() => {
        const file = target(rel);
        if (sha256(fs.readFileSync(file)) !== snap.files.get(rel).sha256) throw new Error("Concurrent edit");
        fs.unlinkSync(file);
      });
      for (const [rel, saved] of backups) attempt(() => {
        const to = target(rel);
        if (stat(to)) throw new Error("Recovery target occupied");
        fileInfo(saved);
        fs.renameSync(saved, to);
      });
      for (const dir of created.reverse()) attempt(() => { directory(dir); fs.rmdirSync(dir); });
      if (failures.length) {
        keepBackup = true;
        throw new AggregateError([error, ...failures], "Recovery incomplete. Local backup retained.");
      }
      throw error;
    } finally {
      if (!keepBackup) cleanup(transaction);
    }
    return { snapshotId, status: "rolled_back", restored: restore.length, removed: remove.length, manifestSha256: snap.manifestSha256 };
  }

  return {
    assertInsideRoot: p => assertInsideRoot(root, p), captureSnapshot, releaseSnapshot,
    planRollback: id => review(id).plan, rollbackToSnapshot
  };
}

module.exports = { assertInsideRoot, createWorkspaceSnapshotManager };
