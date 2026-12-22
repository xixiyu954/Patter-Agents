"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const store = require("./dataBootstrapStore621.js");
const location = require("./dataLocation621.js");
const { isDeepStrictEqual: sameJson } = require("node:util");
const { acquireMigrationLock, appendMigrationAudit } = require("./migrationLock621.js");
const recovery = require("./migrationRecovery621.js");
const { readPreviousLocation, assertPreviousLocation, assertStagingIdentity } = recovery;

const EXCLUDED_ROOT_ENTRIES = new Set([
  "SingletonLock",
  "SingletonCookie",
  "SingletonSocket",
]);

const TERMINAL_PHASES = new Set(["committed", "rolled_back"]);
const CHUNK_SIZE = 1024 * 1024;

function now() {
  return new Date().toISOString();
}

function migrationError(code, message, cause) {
  const error = new Error(message);
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error, fallback = "MIGRATION_FAILED") {
  return error && typeof error.code === "string" ? error.code : fallback;
}

function safeLog(log, level, message, fields) {
  try {
    if (typeof log === "function") {
      log(message, fields);
    } else if (log && typeof log[level] === "function") {
      log[level](message, fields);
    }
  } catch {}
}

function rejectPreflight(code, reason) {
  return {
    ok: false,
    code,
    failureCode: code,
    reason,
    message: reason,
    samePhysical: false,
    samePhysicalDirectory: false,
  };
}

function pathsOverlap(a, b) {
  return (
    location.samePath(a, b) ||
    location.isDescendant(a, b) ||
    location.isDescendant(b, a)
  );
}

function identityInAncestors(identity, directory) {
  if (!identity) return false;

  let cursor = path.dirname(directory);

  while (true) {
    const stat = location.statOrNull(cursor, false);

    if (stat && location.directoryIdentity(cursor) === identity) {
      return true;
    }

    const parent = path.dirname(cursor);
    if (parent === cursor) return false;
    cursor = parent;
  }
}

function checkWritableAncestor(directory) {
  let cursor = directory;

  while (true) {
    const stat = location.statOrNull(cursor, false);

    if (stat) {
      const real = location.realpathNative(cursor);
      if (!fs.statSync(real).isDirectory()) {
        throw migrationError("PARENT_NOT_DIRECTORY", `目标父级不是目录：${cursor}`);
      }
      fs.accessSync(real, fs.constants.R_OK | fs.constants.W_OK);
      return;
    }

    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw migrationError("TARGET_PARENT_UNAVAILABLE", "目标目录所在磁盘不可用");
    }
    cursor = parent;
  }
}

function preflightMigration(options = {}) {
  try {
    const sourceLogicalPath = location.absolutePath(options.sourceDir, "sourceDir");
    const targetRequestedPath = location.absolutePath(options.targetDir, "targetDir");
    const bootstrapDir = location.absolutePath(
      options.bootstrapDir || store.bootstrapDirFor(),
      "bootstrapDir"
    );
    const programDir = location.absolutePath(
      options.programDir || path.dirname(process.execPath),
      "programDir"
    );

    const sourceEntry = location.statOrNull(sourceLogicalPath, false);

    if (!sourceEntry) {
      return rejectPreflight("DATABASE_MISSING", "源数据目录不存在，无法确认数据库");
    }

    const sourceRealPath = location.realpathNative(sourceLogicalPath);
    const sourceStat = fs.statSync(sourceRealPath);

    if (!sourceStat.isDirectory()) {
      return rejectPreflight("SOURCE_NOT_DIRECTORY", "源数据路径不是目录");
    }

    if (location.samePath(sourceRealPath, path.parse(sourceRealPath).root)) {
      return rejectPreflight("SOURCE_IS_ROOT", "禁止将磁盘根目录作为迁移源");
    }

    fs.accessSync(sourceRealPath, fs.constants.R_OK);

    const targetEntry = location.statOrNull(targetRequestedPath, false);
    const targetRealPath = location.canonicalPath(targetRequestedPath);
    const bootstrapRealPath = location.canonicalPath(bootstrapDir);
    const programRealPath = location.canonicalPath(programDir);

    if (
      location.samePath(targetRequestedPath, path.parse(targetRequestedPath).root) ||
      location.samePath(targetRealPath, path.parse(targetRealPath).root)
    ) {
      return rejectPreflight("TARGET_IS_ROOT", "禁止将数据目录迁移到磁盘根目录");
    }

    if (
      location.samePath(targetRealPath, programRealPath) ||
      pathsOverlap(programRealPath, targetRealPath) ||
      (targetEntry && location.samePhysicalDirectory(targetRequestedPath, programDir))
    ) {
      return rejectPreflight("TARGET_IS_PROGRAM", "禁止将数据目录迁移到程序目录或其子目录");
    }

    if (
      pathsOverlap(targetRealPath, bootstrapRealPath) ||
      (targetEntry && location.samePhysicalDirectory(targetRequestedPath, bootstrapDir))
    ) {
      return rejectPreflight(
        "TARGET_BOOTSTRAP_OVERLAP",
        "目标目录不得与引导配置目录重叠"
      );
    }

    if (pathsOverlap(sourceRealPath, bootstrapRealPath)) {
      return rejectPreflight(
        "SOURCE_BOOTSTRAP_OVERLAP",
        "引导配置目录必须独立于源数据目录"
      );
    }

    if (targetEntry && !fs.statSync(targetRequestedPath).isDirectory()) {
      return rejectPreflight("TARGET_NOT_DIRECTORY", "目标路径不是目录");
    }

    const sourceIdentity = location.directoryIdentity(sourceRealPath);
    const targetIdentity = targetEntry
      ? location.directoryIdentity(targetRequestedPath)
      : null;

    const samePhysical = Boolean(
      targetEntry &&
      location.samePhysicalDirectory(sourceLogicalPath, targetRequestedPath)
    );

    const common = {
      ok: true,
      code: null,
      reason: null,
      sourceDir: sourceLogicalPath,
      targetDir: targetRequestedPath,
      sourceLogicalPath,
      sourceRealPath,
      sourceIdentity,
      targetRequestedPath,
      targetRealPath,
      targetIdentity,
      targetExists: Boolean(targetEntry),
      targetWasEmpty: Boolean(targetEntry && !samePhysical),
      bootstrapDir,
      bootstrapRealPath,
      programDir,
      samePhysical,
      samePhysicalDirectory: samePhysical,
    };

    const sourceDb = location.inspectDataDirectory(sourceRealPath, { preserveFiles: true });
    if (!sourceDb.ok) return rejectPreflight(sourceDb.code, `源数据库校验失败：${sourceDb.message}`);

    if (samePhysical) {
      const targetDb = location.inspectDataDirectory(targetRealPath, { preserveFiles: true });
      if (!targetDb.ok) return rejectPreflight(targetDb.code, `目标数据库校验失败：${targetDb.message}`);
      return {
        ...common,
        state: "already_migrated",
        message: "源目录与目标目录指向同一物理目录，无需复制",
      };
    }

    if (targetEntry && targetEntry.isSymbolicLink()) {
      return rejectPreflight(
        "TARGET_IS_LINK",
        "目标是符号链接或目录联接，请选择其真实目录"
      );
    }

    if (
      pathsOverlap(sourceRealPath, targetRealPath) ||
      identityInAncestors(sourceIdentity, targetRealPath) ||
      identityInAncestors(targetIdentity, sourceRealPath)
    ) {
      return rejectPreflight(
        "SOURCE_TARGET_OVERLAP",
        "源目录与目标目录不得互为上级或下级目录"
      );
    }

    if (targetEntry && fs.readdirSync(targetRealPath).length !== 0) {
      return rejectPreflight(
        "TARGET_NOT_EMPTY",
        "目标目录非空，不能覆盖或合并已有文件"
      );
    }

    checkWritableAncestor(path.dirname(targetRealPath));
    checkWritableAncestor(bootstrapDir);

    if (targetEntry) {
      fs.accessSync(targetRealPath, fs.constants.R_OK | fs.constants.W_OK);
    }

    return {
      ...common,
      state: "ready",
      message: "预检通过，将在退出后离线复制并校验全部数据",
    };
  } catch (error) {
    return rejectPreflight(
      errorCode(error, "PREFLIGHT_FAILED"),
      `迁移预检失败：${messageOf(error)}`
    );
  }
}

function requirePreflight(options) {
  const preflight = preflightMigration(options);

  if (!preflight.ok) {
    const error = migrationError(preflight.code, preflight.reason);
    error.preflight = preflight;
    throw error;
  }

  return preflight;
}

function alreadyMigrated(preflight) {
  return {
    state: "already_migrated",
    phase: "already_migrated",
    migrationId: null,
    sourceDir: preflight.sourceRealPath,
    targetDir: preflight.targetRealPath,
    sourceLogicalPath: preflight.sourceLogicalPath,
    sourceRealPath: preflight.sourceRealPath,
    targetRequestedPath: preflight.targetRequestedPath,
    targetRealPath: preflight.targetRealPath,
    samePhysical: true,
    samePhysicalDirectory: true,
    copiedFiles: 0,
    copyCount: 0,
    fileCount: 0,
    totalBytes: 0,
    verifiedFiles: 0,
    sourceRetained: true,
    failureCode: null,
    message: "已位于同一物理数据目录，未复制或删除任何文件",
  };
}

function readExistingJournal(bootstrapDir) {
  let journal = null;
  try {
    const file = path.join(bootstrapDir, store.MIGRATION_FILE);
    const entry = location.statOrNull(file, false);
    if (!entry) return null;
    if (!entry.isFile() || entry.isSymbolicLink()) {
      throw migrationError("MIGRATION_JOURNAL_INVALID", "迁移日志不是普通文件");
    }
    journal = store.readMigration(bootstrapDir);
    return recovery.validateTransactionShape(bootstrapDir, journal);
  } catch (error) {
    throw recoveryError(bootstrapDir, journal, error);
  }
}

function recoveryError(bootstrapDir, transaction, error, executing = false) {
  const code = errorCode(error, executing ? "RECOVERY_FAILED" : "RECOVERY_VALIDATION_FAILED");
  appendMigrationAudit(bootstrapDir, {
    event: executing ? "recovery-failed" : "recovery-validation-failed",
    migrationId: transaction?.migrationId || null,
    phase: transaction?.phase || null,
    code, message: messageOf(error),
  });
  return migrationError(code, `迁移恢复${executing ? "执行" : "校验"}失败：${messageOf(error)}。请保留现场，勿删除任何数据目录`, error);
}

function saveTransaction(bootstrapDir, transaction, fields = {}) {
  const next = {
    ...transaction,
    ...fields,
    updatedAt: now(),
  };

  store.writeMigration(bootstrapDir, next);
  Object.assign(transaction, next);

  return transaction;
}

function createTransaction(preflight) {
  const migrationId = crypto.randomUUID();
  const createdAt = now();
  const previousLocation = readPreviousLocation(preflight.bootstrapDir);

  const transaction = {
    schemaVersion: 1,
    migrationId,
    phase: "planned",
    sourceLogicalPath: preflight.sourceLogicalPath,
    sourceRealPath: preflight.sourceRealPath,
    sourceIdentity: preflight.sourceIdentity,
    targetRequestedPath: preflight.targetRequestedPath,
    targetRealPath: preflight.targetRealPath,
    targetIdentity: preflight.targetIdentity,
    targetWasEmpty: preflight.targetWasEmpty,
    stagingPath: `${preflight.targetRealPath}.migrating-${migrationId}`,
    stagingIdentity: null,
    previousLocation,
    manifestPath: path.join(
      preflight.bootstrapDir,
      `manifest-${migrationId}.json`
    ),
    fileCount: 0,
    totalBytes: 0,
    verifiedFiles: 0,
    createdAt,
    updatedAt: createdAt,
    failureCode: null,
    failureMessage: null,
    sourceRetained: true,
  };

  recovery.validateTransactionShape(preflight.bootstrapDir, transaction);
  if (location.statOrNull(transaction.manifestPath, false)) {
    throw migrationError("MANIFEST_EXISTS", "迁移清单已存在，拒绝覆盖");
  }
  if (location.statOrNull(transaction.stagingPath, false)) {
    throw migrationError("STAGING_EXISTS", "迁移暂存目录已存在");
  }

  store.writeMigration(preflight.bootstrapDir, transaction);
  return transaction;
}

function matchesPreflight(transaction, preflight) {
  return (
    location.samePath(transaction.sourceRealPath, preflight.sourceRealPath) &&
    location.samePath(transaction.targetRealPath, preflight.targetRealPath) &&
    location.samePath(transaction.targetRequestedPath, preflight.targetRequestedPath) &&
    (!transaction.sourceIdentity || transaction.sourceIdentity === preflight.sourceIdentity) &&
    transaction.targetWasEmpty === preflight.targetWasEmpty &&
    transaction.targetIdentity === preflight.targetIdentity
  );
}

// 所有 run 均为同步内部函数；异步公开接口仅在同步操作完成后返回 Promise。
function withMigrationLock(options, purpose, run) {
  const bootstrapDir = location.absolutePath(
    options.bootstrapDir || store.bootstrapDirFor(),
    "bootstrapDir"
  );
  const lock = acquireMigrationLock({ bootstrapDir, purpose, migrationId: options.migrationId });
  if (!lock.ok) {
    const holder = lock.holder || {};
    throw migrationError(
      "MIGRATION_LOCKED",
      `数据迁移正在进行中（PID：${holder.pid || "未知"}，用途：${holder.purpose || "未知"}），请等待完成后重试`
    );
  }
  try {
    return run({ ...options, bootstrapDir, lock });
  } finally {
    lock.release();
  }
}

function heartbeat(lock, force = false) {
  if (!lock.heartbeat(force)) {
    throw migrationError("MIGRATION_LOCKED", "迁移锁已失效或被替换，已停止操作，请保留现场");
  }
}

function planMigration(options = {}) {
  return withMigrationLock(options, "plan", planLocked);
}

function planLocked(options) {
  const preflight = requirePreflight(options);

  const existing = readExistingJournal(preflight.bootstrapDir);

  if (existing && !TERMINAL_PHASES.has(existing.phase)) {
    if (
      existing.phase === "planned" &&
      !preflight.samePhysical &&
      matchesPreflight(existing, preflight)
    ) {
      validatedPlan(existing, options);
      return { ...existing, state: "planned" };
    }

    throw migrationError("MIGRATION_PENDING", "已有未完成的迁移事务，请先恢复或取消");
  }

  heartbeat(options.lock, true);
  if (preflight.samePhysical) return alreadyMigrated(preflight);
  const transaction = createTransaction(preflight);

  safeLog(options.log, "info", "已规划数据目录离线迁移", {
    migrationId: transaction.migrationId,
    targetDir: transaction.targetRequestedPath,
  });

  return { ...transaction, state: "planned" };
}

function cancelPlannedMigration(options = {}) {
  return withMigrationLock(options, "cancel", cancelLocked);
}

function cancelLocked(options) {
  const { bootstrapDir } = options;
  const transaction = readExistingJournal(bootstrapDir);

  if (
    !transaction ||
    transaction.phase !== "planned" ||
    (options.migrationId && options.migrationId !== transaction.migrationId)
  ) {
    return false;
  }

  rollbackTransaction(bootstrapDir, transaction, migrationError(
    options.failureCode || "RESTART_CANCELLED",
    options.message || "未能启动离线迁移"
  ), options);

  return true;
}

function assertDirectoryEntry(directory) {
  const stat = fs.lstatSync(directory);

  if (stat.isSymbolicLink()) {
    throw migrationError(
      "LINK_IN_TREE",
      `迁移树中存在符号链接或目录联接：${directory}`
    );
  }

  if (!stat.isDirectory()) {
    throw migrationError("NOT_A_DIRECTORY", `路径不是目录：${directory}`);
  }

  return stat;
}

function assertSameFile(before, after, file) {
  if (
    !after.isFile() ||
    (before.ino && after.ino &&
      (before.dev !== after.dev || before.ino !== after.ino))
  ) {
    throw migrationError("FILE_CHANGED", `文件在迁移期间被替换：${file}`);
  }
}

function hashAndOptionallyCopy(source, destination, before, buffer) {
  let input;
  let output;
  let bytes = 0;

  const hash = crypto.createHash("sha256");
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);

  try {
    input = fs.openSync(source, flags);

    const opened = fs.fstatSync(input);
    assertSameFile(before, opened, source);

    if (destination) {
      output = fs.openSync(destination, "wx", 0o600);
    }

    while (true) {
      const read = fs.readSync(input, buffer, 0, buffer.length, null);
      if (read === 0) break;

      hash.update(buffer.subarray(0, read));

      if (output !== undefined) {
        let offset = 0;

        while (offset < read) {
          const written = fs.writeSync(
            output,
            buffer,
            offset,
            read - offset,
            null
          );

          if (written <= 0) {
            throw migrationError("SHORT_WRITE", `无法完整写入文件：${destination}`);
          }

          offset += written;
        }
      }

      bytes += read;

      if (!Number.isSafeInteger(bytes)) {
        throw migrationError("FILE_TOO_LARGE", `文件大小超出安全计数范围：${source}`);
      }
    }

    const finished = fs.fstatSync(input);
    assertSameFile(opened, finished, source);

    if (
      opened.size !== bytes ||
      finished.size !== bytes ||
      opened.mtimeMs !== finished.mtimeMs
    ) {
      throw migrationError("FILE_CHANGED", `文件在迁移期间发生变化：${source}`);
    }

    if (output !== undefined) {
      fs.fsyncSync(output);
    }

    return { bytes, sha256: hash.digest("hex") };
  } finally {
    try {
      if (output !== undefined) fs.closeSync(output);
    } finally {
      if (input !== undefined) fs.closeSync(input);
    }
  }
}

function scanTree(root, options = {}) {
  const destination = options.destination || null;
  const excludeSingletons = Boolean(options.excludeSingletons);
  const files = [];
  const directories = [];
  const excluded = [];
  const buffer = Buffer.allocUnsafe(CHUNK_SIZE);

  let totalBytes = 0;

  assertDirectoryEntry(root);
  if (destination) assertDirectoryEntry(destination);

  function walk(directory, outputDirectory, relativeDirectory) {
    assertDirectoryEntry(directory);

    const entries = fs.readdirSync(directory).sort();

    for (const name of entries) {
      const source = path.join(directory, name);
      const relative = relativeDirectory
        ? `${relativeDirectory}/${name}`
        : name;

      const entry = fs.lstatSync(source);

      if (
        excludeSingletons &&
        !relativeDirectory &&
        EXCLUDED_ROOT_ENTRIES.has(name) &&
        !entry.isDirectory()
      ) {
        excluded.push(relative);
        safeLog(options.log, "info", "迁移排除 Chromium 单实例临时入口", {
          excluded: relative,
        });
        continue;
      }

      if (entry.isSymbolicLink()) {
        throw migrationError(
          "LINK_IN_TREE",
          `禁止跟随迁移树内的符号链接或目录联接：${relative}`
        );
      }

      const output = outputDirectory
        ? path.join(outputDirectory, name)
        : null;

      if (entry.isDirectory()) {
        directories.push(relative);

        if (output) fs.mkdirSync(output, { mode: 0o700 });

        walk(source, output, relative);

        if (output) store.syncDirectory(output);
        continue;
      }

      if (!entry.isFile()) {
        throw migrationError(
          "UNSUPPORTED_FILE_TYPE",
          `迁移树中存在不受支持的特殊文件：${relative}`
        );
      }

      const digest = hashAndOptionallyCopy(source, output, entry, buffer);

      totalBytes += digest.bytes;
      if (!Number.isSafeInteger(totalBytes)) {
        throw migrationError("TREE_TOO_LARGE", "迁移总字节数超出安全计数范围");
      }

      files.push({
        path: relative,
        bytes: digest.bytes,
        sha256: digest.sha256,
      });

      if (typeof options.onFile === "function") {
        options.onFile(files.length, totalBytes);
      }
    }
  }

  walk(root, destination, "");

  if (destination) store.syncDirectory(destination);

  return {
    fileCount: files.length,
    totalBytes,
    directories,
    files,
    excluded,
  };
}

function compareInventory(expected, actual, label) {
  if (
    expected.fileCount !== actual.fileCount ||
    expected.totalBytes !== actual.totalBytes ||
    expected.files.length !== actual.files.length
  ) {
    throw migrationError(
      "MANIFEST_COUNT_MISMATCH",
      `${label}文件数量或总字节数与清单不一致`
    );
  }

  if (!sameJson(expected.directories, actual.directories)) {
    throw migrationError("MANIFEST_DIRECTORY_MISMATCH", `${label}目录结构与清单不一致`);
  }

  for (let index = 0; index < expected.files.length; index++) {
    const left = expected.files[index];
    const right = actual.files[index];

    if (
      left.path !== right.path ||
      left.bytes !== right.bytes ||
      left.sha256 !== right.sha256
    ) {
      throw migrationError(
        "MANIFEST_HASH_MISMATCH",
        `${label}文件 SHA-256 校验失败：${right.path}`
      );
    }
  }
}

function quickCheckDatabase(directory, bootstrapDir, fresh = true) {
  const inspection = location.inspectDataDirectory(directory, {
    scratchDir: bootstrapDir, shadowOnly: true, fresh,
  });
  if (!inspection.ok) throw migrationError(inspection.code, inspection.message);
}

function verifyCopy(directory, manifest, options) {
  const inventory = scanTree(directory, {
    onFile: () => heartbeat(options.lock),
  });
  compareInventory(manifest, inventory, "迁移副本");
  quickCheckDatabase(directory, options.bootstrapDir);
  return inventory;
}

function verifyStaging(transaction, options) {
  assertStagingIdentity(transaction);
  const manifest = recovery.readManifest(transaction);

  const sourceInventory = scanTree(transaction.sourceRealPath, {
    excludeSingletons: true,
    onFile: () => heartbeat(options.lock),
  });

  compareInventory(manifest, sourceInventory, "源目录");

  const stagedInventory = verifyCopy(transaction.stagingPath, manifest, options);

  safeLog(options.log, "info", "迁移完整性校验通过", {
    migrationId: transaction.migrationId,
    fileCount: stagedInventory.fileCount,
    totalBytes: stagedInventory.totalBytes,
    databaseChecked: true,
  });

  return {
    verifiedFiles: stagedInventory.fileCount,
    databaseChecked: true,
  };
}

function recheckDestination(transaction, options) {
  const preflight = requirePreflight({
    sourceDir: transaction.sourceLogicalPath,
    targetDir: transaction.targetRequestedPath,
    bootstrapDir: options.bootstrapDir,
    programDir: options.programDir,
  });

  if (preflight.samePhysical || !matchesPreflight(transaction, preflight)) {
    throw migrationError("MIGRATION_PATH_CHANGED", "迁移期间源目录或目标目录发生变化");
  }

  if (transaction.targetWasEmpty !== preflight.targetWasEmpty) {
    throw migrationError("TARGET_CHANGED", "目标目录的存在状态已发生变化");
  }

  if (
    transaction.targetIdentity &&
    preflight.targetIdentity !== transaction.targetIdentity
  ) {
    throw migrationError("TARGET_CHANGED", "空目标目录已被替换");
  }

  assertStagingIdentity(transaction);
  assertPreviousLocation(options.bootstrapDir, transaction);

  return preflight;
}

function publishStaging(transaction, options) {
  const preflight = recheckDestination(transaction, options);

  if (preflight.targetWasEmpty) {
    heartbeat(options.lock, true);
    const entry = fs.lstatSync(transaction.targetRealPath);

    if (
      entry.isSymbolicLink() ||
      !entry.isDirectory() ||
      fs.readdirSync(transaction.targetRealPath).length !== 0
    ) {
      throw migrationError("TARGET_NOT_EMPTY", "目标目录不再是普通空目录");
    }

    // Never unlink/rm a junction. rmdir is intentionally non-recursive.
    fs.rmdirSync(transaction.targetRealPath);
  }

  if (location.statOrNull(transaction.targetRealPath, false)) {
    throw migrationError("TARGET_CHANGED", "目标目录在切换前已被占用");
  }

  heartbeat(options.lock, true);
  fs.renameSync(transaction.stagingPath, transaction.targetRealPath);
  store.syncDirectory(path.dirname(transaction.targetRealPath));

  recovery.assertPublished(transaction);
}

function checkpoint(transaction, options) {
  heartbeat(options.lock, true);
  if (!sameJson(store.readMigration(options.bootstrapDir), transaction)) {
    throw migrationError("MIGRATION_JOURNAL_INVALID", "迁移日志已被其他操作修改，拒绝继续");
  }
}

function validatedPlan(transaction, options) {
  try {
    checkpoint(transaction, options);
    const plan = recovery.validateRecoveryPlan(
      options.bootstrapDir,
      transaction,
      (directory, manifest) => verifyCopy(directory, manifest, options)
    );
    checkpoint(transaction, options);
    return plan;
  } catch (error) {
    throw recoveryError(options.bootstrapDir, transaction, error);
  }
}

function resultFor(transaction, extra = {}) {
  return {
    ...transaction,
    state: transaction.phase,
    sourceDir: transaction.sourceRealPath,
    targetDir: transaction.targetRealPath,
    copiedFiles: transaction.fileCount || 0,
    copyCount: transaction.fileCount || 0,
    verifiedFiles: transaction.verifiedFiles || 0,
    sourceRetained: true,
    samePhysical: false,
    samePhysicalDirectory: false,
    ...extra,
  };
}

function rollbackTransaction(bootstrapDir, transaction, error, options = {}) {
  const failureCode = errorCode(error);
  const failureMessage = messageOf(error);
  const failedPhase = transaction.phase;

  // 内部入口：execute/recover/cancel 已持锁。校验全部通过前不得改写现场。
  const plan = validatedPlan(transaction, options);
  try {
    recovery.applyRecoveryPlan(
      bootstrapDir, transaction, plan,
      () => heartbeat(options.lock, true),
      () => {
        checkpoint(transaction, options);
        saveTransaction(bootstrapDir, transaction, {
          phase: "rolled_back", failedPhase, failureCode, failureMessage, sourceRetained: true,
        });
      }
    );
  } catch (cause) {
    throw recoveryError(bootstrapDir, transaction, cause, true);
  }
  appendMigrationAudit(bootstrapDir, {
    event: "rollback-committed", migrationId: transaction.migrationId, failedPhase, failureCode,
  });

  safeLog(options.log, "error", "数据目录迁移已回滚，源目录保留", {
    migrationId: transaction.migrationId,
    failedPhase,
    failureCode,
    stagingPath: transaction.stagingPath,
  });

  return resultFor(transaction, {
    message: `迁移失败，已回滚并保留源目录：${failureMessage}`,
  });
}

function injectFailure(hooks, phase) {
  if (hooks && hooks.failAt === phase) {
    throw migrationError(
      `INJECTED_${phase.toUpperCase()}`,
      `测试注入失败：${phase}`
    );
  }
}

async function executeMigration(options = {}) {
  return withMigrationLock(options, "offline-migrate", executeLocked);
}

function executeLocked(options) {
  const { bootstrapDir, lock } = options;

  const existing = readExistingJournal(bootstrapDir);
  const active = existing && !TERMINAL_PHASES.has(existing.phase)
    ? existing
    : null;

  if (!active && !options.sourceDir && !options.targetDir) {
    throw migrationError(existing ? "MIGRATION_NOT_PLANNED" : "MIGRATION_JOURNAL_MISSING",
      "未找到待执行的离线迁移事务");
  }

  const sourceDir = options.sourceDir || (active && active.sourceLogicalPath);
  const targetDir = options.targetDir || (active && active.targetRequestedPath);

  // Preflight errors intentionally reject the promise. No transaction has been
  // started for a new request at this point.
  const preflight = requirePreflight({
    sourceDir,
    targetDir,
    bootstrapDir,
    programDir: options.programDir,
  });

  if (active && options.migrationId && active.migrationId !== options.migrationId) {
    throw migrationError("MIGRATION_ID_MISMATCH", "离线迁移事务 ID 不匹配");
  }

  if (preflight.samePhysical) {
    if (active) {
      throw migrationError(
        "MIGRATION_PATH_CHANGED",
        "未完成迁移的目录已指向同一物理位置，请先恢复事务"
      );
    }
    // Design 5.4.4(3): persist the confirmed real-dir pointer so a later
    // junction removal cannot strand the data. Copy count stays 0 and the
    // junction entry itself is never touched.
    const previous = readPreviousLocation(bootstrapDir);
    quickCheckDatabase(preflight.targetRealPath, bootstrapDir);
    if (!location.samePhysicalDirectory(preflight.sourceLogicalPath, preflight.targetRequestedPath) ||
        !location.samePath(location.realpathNative(preflight.targetRequestedPath), preflight.targetRealPath)) {
      throw migrationError("MIGRATION_PATH_CHANGED", "源目录或目标目录的物理位置已发生变化");
    }
    heartbeat(lock, true);
    if (!previous || !location.samePath(previous.activeUserDataDir, preflight.targetRealPath)) {
      if (previous?.lastMigrationId != null &&
          !location.samePhysicalDirectory(previous.activeUserDataDir, preflight.targetRealPath)) {
        throw migrationError("LOCATION_CHANGED", "已有其他已提交活动目录，拒绝覆盖其指针");
      }
      const pointer = {
        schemaVersion: 1,
        activeUserDataDir: preflight.targetRealPath,
        previousUserDataDir: preflight.sourceLogicalPath,
        lastMigrationId: previous?.lastMigrationId ?? null,
        committedAt: now(),
      };
      assertPreviousLocation(bootstrapDir, { previousLocation: previous });
      store.writeLocationAtomic(bootstrapDir, pointer);
      if (!sameJson(readPreviousLocation(bootstrapDir), pointer)) {
        throw migrationError("POINTER_VERIFY_FAILED", "保护性数据目录指针回读校验失败");
      }
    }
    return alreadyMigrated(preflight);
  }

  let transaction;

  if (active) {
    if (active.phase !== "planned" && active.phase !== "verifying") {
      throw migrationError(
        "RECOVERY_REQUIRED",
        "存在未完成的迁移，请先调用 recoverMigration"
      );
    }

    if (!matchesPreflight(active, preflight)) {
      throw migrationError("MIGRATION_CONFLICT", "当前请求与未完成的迁移事务不匹配");
    }

    validatedPlan(active, options);
    transaction = active;
  } else {
    if (options.migrationId) {
      throw migrationError("MIGRATION_NOT_PLANNED", "指定的离线迁移事务不存在或已结束");
    }

    heartbeat(lock, true);
    transaction = createTransaction(preflight);
  }

  const operationOptions = {
    ...options,
    bootstrapDir,
    programDir: preflight.programDir,
  };

  try {
    checkpoint(transaction, operationOptions);
    assertPreviousLocation(bootstrapDir, transaction);

    if (transaction.phase === "planned") {
      saveTransaction(bootstrapDir, transaction, { phase: "copying" });
      injectFailure(options.hooks, "copying");

      const parent = path.dirname(transaction.targetRealPath);
      fs.mkdirSync(parent, { recursive: true, mode: 0o700 });

      if (!location.samePath(location.realpathNative(parent), parent)) {
        throw migrationError("TARGET_PARENT_CHANGED", "目标父目录发生变化");
      }

      if (location.statOrNull(transaction.stagingPath, false)) {
        throw migrationError("STAGING_EXISTS", "暂存目录已存在，拒绝覆盖");
      }

      fs.mkdirSync(transaction.stagingPath, { mode: 0o700 });
      const stagingIdentity = location.directoryIdentity(transaction.stagingPath);

      heartbeat(lock, true);
      saveTransaction(bootstrapDir, transaction, { stagingIdentity });
      assertStagingIdentity(transaction);

      const inventory = scanTree(transaction.sourceRealPath, {
        destination: transaction.stagingPath,
        excludeSingletons: true,
        log: options.log,
        onFile: () => heartbeat(lock),
      });

      const manifest = {
        schemaVersion: 1,
        migrationId: transaction.migrationId,
        algorithm: "sha256",
        sourceRealPath: transaction.sourceRealPath,
        targetRealPath: transaction.targetRealPath,
        createdAt: now(),
        ...inventory,
      };

      if (location.statOrNull(transaction.manifestPath, false)) {
        throw migrationError("MANIFEST_EXISTS", "迁移清单已存在，拒绝覆盖");
      }

      checkpoint(transaction, operationOptions);
      // 先持久化计数，保证清单落盘而 phase 尚为 copying 的中断窗口可校验。
      saveTransaction(bootstrapDir, transaction, {
        fileCount: inventory.fileCount,
        totalBytes: inventory.totalBytes,
        verifiedFiles: 0,
        excluded: inventory.excluded,
      });
      recovery.validateManifest(manifest, transaction);
      store.writeJsonAtomic(transaction.manifestPath, manifest);
      saveTransaction(bootstrapDir, transaction, { phase: "verifying" });
    }

    injectFailure(options.hooks, "verifying");

    const verification = verifyStaging(transaction, operationOptions);
    checkpoint(transaction, operationOptions);

    saveTransaction(bootstrapDir, transaction, {
      phase: "switching",
      verifiedFiles: verification.verifiedFiles,
      databaseChecked: verification.databaseChecked,
    });

    checkpoint(transaction, operationOptions);
    publishStaging(transaction, operationOptions);
    recovery.validateSource(bootstrapDir, transaction);
    quickCheckDatabase(transaction.targetRealPath, bootstrapDir);

    const pointer = {
      schemaVersion: 1,
      activeUserDataDir: transaction.targetRealPath,
      previousUserDataDir: transaction.sourceRealPath,
      lastMigrationId: transaction.migrationId,
      committedAt: now(),
    };

    checkpoint(transaction, operationOptions);
    assertPreviousLocation(bootstrapDir, transaction);
    store.writeLocationAtomic(bootstrapDir, pointer);

    // Exercise the more dangerous crash window: new pointer written, journal
    // not committed. Recovery must restore the previous pointer in this case.
    injectFailure(options.hooks, "switching");

    saveTransaction(bootstrapDir, transaction, { phase: "validating" });
    injectFailure(options.hooks, "validating");

    const written = readPreviousLocation(bootstrapDir);

    if (!sameJson(written, pointer)) {
      throw migrationError("POINTER_VERIFY_FAILED", "新数据目录指针回读校验失败");
    }

    recovery.assertPublished(transaction);
    quickCheckDatabase(transaction.sourceRealPath, bootstrapDir, false);
    quickCheckDatabase(transaction.targetRealPath, bootstrapDir, false);
    checkpoint(transaction, operationOptions);

    saveTransaction(bootstrapDir, transaction, {
      phase: "committed",
      failureCode: null,
      failureMessage: null,
      committedAt: pointer.committedAt,
      sourceRetained: true,
    });

    safeLog(options.log, "info", "数据目录迁移已提交，源目录完整保留", {
      migrationId: transaction.migrationId,
      copiedFiles: transaction.fileCount,
      verifiedFiles: transaction.verifiedFiles,
      totalBytes: transaction.totalBytes,
    });

    return resultFor(transaction, {
      message: "迁移完成，全部文件校验通过，原数据目录已保留",
    });
  } catch (error) {
    if (error?.code === "MIGRATION_LOCKED") throw error;
    return rollbackTransaction(bootstrapDir, transaction, error, operationOptions);
  }
}

function recoverMigration(options = {}) {
  return withMigrationLock(options, "recover", recoverLocked);
}

function recoverLocked(options) {
  const { bootstrapDir } = options;

  const transaction = readExistingJournal(bootstrapDir);

  if (!transaction) {
    return { action: "none", phase: null, migration: null };
  }

  if (TERMINAL_PHASES.has(transaction.phase)) {
    return {
      action: "none",
      phase: transaction.phase,
      migrationId: transaction.migrationId,
      migration: transaction,
      sourceRetained: true,
    };
  }

  if (transaction.phase === "planned" || transaction.phase === "verifying") {
    validatedPlan(transaction, options);
    const planned = transaction.phase === "planned";
    return {
      action: planned ? "none" : "resume-verify",
      phase: transaction.phase,
      ...(planned ? { planned: true } : {}),
      migrationId: transaction.migrationId,
      sourceDir: transaction.sourceLogicalPath,
      targetDir: transaction.targetRequestedPath,
      migration: transaction,
    };
  }

  if (
    transaction.phase === "copying" ||
    transaction.phase === "switching" ||
    transaction.phase === "validating"
  ) {
    const previousPhase = transaction.phase;

    const result = rollbackTransaction(
      bootstrapDir,
      transaction,
      migrationError(
        "INTERRUPTED_MIGRATION",
        `检测到未提交的迁移事务：${previousPhase}`
      ),
      options
    );

    return {
      ...result,
      action: "rollback",
      previousPhase,
      migration: transaction,
    };
  }

  throw migrationError(
    "MIGRATION_PHASE_INVALID",
    `未知迁移阶段：${transaction.phase}`
  );
}

function recordMigrationAudit(sqlite, transaction) {
  if (!sqlite || typeof sqlite.prepare !== "function") {
    throw new TypeError("recordMigrationAudit requires a SQLite connection");
  }

  if (!transaction || !transaction.migrationId) return false;

  const state = transaction.phase || transaction.state;
  const sourceDir = transaction.sourceRealPath || transaction.sourceDir;
  const targetDir = transaction.targetRealPath || transaction.targetDir;

  if (!state || !sourceDir || !targetDir) {
    throw new TypeError("Incomplete migration audit transaction");
  }

  const statement = sqlite.prepare(`
    INSERT INTO p621_migration_log (
      id, state, source_dir, target_dir, copied_files, verified_files,
      created_at, updated_at, failure_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      state = excluded.state,
      source_dir = excluded.source_dir,
      target_dir = excluded.target_dir,
      copied_files = excluded.copied_files,
      verified_files = excluded.verified_files,
      updated_at = excluded.updated_at,
      failure_code = excluded.failure_code
  `);

  statement.run(
    transaction.migrationId,
    state,
    sourceDir,
    targetDir,
    transaction.fileCount ?? transaction.copiedFiles ?? 0,
    transaction.verifiedFiles ?? 0,
    transaction.createdAt || now(),
    transaction.updatedAt || now(),
    transaction.failureCode || null
  );

  return true;
}

module.exports = {
  preflightMigration,
  planMigration,
  cancelPlannedMigration,
  executeMigration,
  recoverMigration,
  recordMigrationAudit,
};
