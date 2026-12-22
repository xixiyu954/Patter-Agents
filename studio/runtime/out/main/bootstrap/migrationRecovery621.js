"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const store = require("./dataBootstrapStore621.js");
const location = require("./dataLocation621.js");

const PHASES = new Set([
  "planned",
  "copying",
  "verifying",
  "switching",
  "validating",
  "committed",
  "rolled_back",
]);

const PATH_FIELDS = [
  "sourceLogicalPath",
  "sourceRealPath",
  "targetRequestedPath",
  "targetRealPath",
  "stagingPath",
  "manifestPath",
];

const IDENTITY_FIELDS = [
  "sourceIdentity",
  "targetIdentity",
  "stagingIdentity",
];

const COUNT_FIELDS = ["fileCount", "totalBytes", "verifiedFiles"];
const TIME_FIELDS = ["createdAt", "updatedAt"];

const REQUIRED_FIELDS = [
  "schemaVersion",
  "migrationId",
  "phase",
  ...PATH_FIELDS,
  "previousLocation",
  ...IDENTITY_FIELDS,
  "targetWasEmpty",
  ...COUNT_FIELDS,
  ...TIME_FIELDS,
];

function fail(code, message, cause) {
  const error = new Error(message);
  error.code = code;
  if (cause) error.cause = cause;
  throw error;
}

function own(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonnegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validDate(value) {
  return typeof value === "string" &&
    value.trim() !== "" &&
    Number.isFinite(Date.parse(value));
}

function checkedAbsolute(value, name, code) {
  try {
    return location.absolutePath(value, name);
  } catch (error) {
    fail(code, `${name} 不是有效的绝对路径`, error);
  }
}

function validatePointerShape(pointer, code = "LOCATION_POINTER_INVALID") {
  if (
    !isObject(pointer) ||
    !own(pointer, "schemaVersion") ||
    !own(pointer, "activeUserDataDir") ||
    !own(pointer, "previousUserDataDir") ||
    !own(pointer, "lastMigrationId") ||
    pointer.schemaVersion !== 1
  ) {
    fail(code, "数据目录指针缺少必要字段或版本无效");
  }

  checkedAbsolute(pointer.activeUserDataDir, "activeUserDataDir", code);

  if (pointer.previousUserDataDir !== null) {
    checkedAbsolute(pointer.previousUserDataDir, "previousUserDataDir", code);
  }

  if (
    pointer.lastMigrationId !== null &&
    typeof pointer.lastMigrationId !== "string"
  ) {
    fail(code, "数据目录指针中的迁移 ID 无效");
  }

  return pointer;
}

function readPreviousLocation(bootstrapDir) {
  const file = path.join(bootstrapDir, store.LOCATION_FILE);
  const entry = location.statOrNull(file, false);

  if (!entry) return null;

  if (!entry.isFile() || entry.isSymbolicLink()) {
    fail("LOCATION_POINTER_INVALID", "活动数据目录指针不是普通文件");
  }

  const current = store.readLocation(bootstrapDir);
  if (!current) {
    fail("LOCATION_POINTER_INVALID", "活动数据目录指针损坏或不可读");
  }

  return validatePointerShape(current);
}

function assertPreviousLocation(bootstrapDir, transaction) {
  if (!own(transaction, "previousLocation")) {
    fail("MIGRATION_JOURNAL_INVALID", "迁移日志缺少原数据目录指针快照");
  }

  const previous = transaction.previousLocation;
  if (previous !== null) {
    validatePointerShape(previous, "MIGRATION_JOURNAL_INVALID");
  }

  const current = readPreviousLocation(bootstrapDir);

  if (!isDeepStrictEqual(current, previous)) {
    fail(
      "LOCATION_CHANGED",
      "迁移期间数据目录指针已被其他操作修改，已停止切换"
    );
  }
}

function overlaps(left, right) {
  return location.samePath(left, right) ||
    location.isDescendant(left, right) ||
    location.isDescendant(right, left);
}

function assertTransactionPaths(transaction, bootstrapDir) {
  const code = "MIGRATION_JOURNAL_INVALID";

  for (const field of PATH_FIELDS) {
    checkedAbsolute(transaction[field], `migration.${field}`, code);

    // 禁止通过非规范路径绕开派生路径检查。
    if (transaction[field].split(/[\\/]/).includes("..")) {
      fail(code, `迁移日志路径包含上级目录跳转：${field}`);
    }
  }

  const expectedStaging =
    `${transaction.targetRealPath}.migrating-${transaction.migrationId}`;
  const expectedManifest = path.join(
    bootstrapDir,
    `manifest-${transaction.migrationId}.json`
  );

  if (
    !location.samePath(transaction.stagingPath, expectedStaging) ||
    !location.samePath(transaction.manifestPath, expectedManifest) ||
    location.samePath(
      transaction.targetRequestedPath,
      path.parse(transaction.targetRequestedPath).root
    ) ||
    location.samePath(
      transaction.targetRealPath,
      path.parse(transaction.targetRealPath).root
    ) ||
    location.samePath(
      transaction.sourceRealPath,
      path.parse(transaction.sourceRealPath).root
    )
  ) {
    fail(code, "迁移日志中的目标、暂存或清单路径与事务 ID 不匹配");
  }

  const directories = [
    transaction.sourceRealPath,
    transaction.targetRealPath,
    transaction.stagingPath,
    location.canonicalPath(bootstrapDir),
  ];

  for (let left = 0; left < directories.length; left++) {
    for (let right = left + 1; right < directories.length; right++) {
      if (overlaps(directories[left], directories[right])) {
        fail(code, "迁移源、目标、暂存目录及引导目录之间存在重叠");
      }
    }
  }
}

function validateTransactionShape(bootstrapDir, transaction) {
  const code = "MIGRATION_JOURNAL_INVALID";

  if (!isObject(transaction)) {
    fail(code, "迁移日志不是有效对象");
  }

  for (const key of REQUIRED_FIELDS) {
    if (!own(transaction, key)) {
      fail(code, `迁移日志缺少必要字段：${key}`);
    }
  }

  if (
    transaction.schemaVersion !== 1 ||
    typeof transaction.migrationId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(transaction.migrationId) ||
    !PHASES.has(transaction.phase)
  ) {
    fail(code, "迁移日志版本、迁移 ID 或事务阶段无效");
  }

  if (transaction.previousLocation !== null) {
    validatePointerShape(transaction.previousLocation, code);
  }

  for (const field of IDENTITY_FIELDS) {
    if (
      transaction[field] !== null &&
      (typeof transaction[field] !== "string" || !transaction[field])
    ) {
      fail(code, `迁移日志中的目录身份无效：${field}`);
    }
  }

  if (typeof transaction.targetWasEmpty !== "boolean") {
    fail(code, "迁移日志缺少目标目录原始状态");
  }

  for (const field of COUNT_FIELDS) {
    if (!nonnegativeInteger(transaction[field])) {
      fail(code, `迁移日志计数无效：${field}`);
    }
  }

  if (transaction.verifiedFiles > transaction.fileCount) {
    fail(code, "迁移日志中的已校验文件数超过文件总数");
  }

  for (const field of TIME_FIELDS) {
    if (!validDate(transaction[field])) {
      fail(code, `迁移日志时间字段无效：${field}`);
    }
  }

  try {
    assertTransactionPaths(transaction, bootstrapDir);
  } catch (error) {
    if (error && error.code === code) throw error;
    fail(code, "无法确认迁移日志中的目录关系", error);
  }

  return transaction;
}

function classifyPointer(bootstrapDir, transaction) {
  const current = readPreviousLocation(bootstrapDir);

  if (isDeepStrictEqual(current, transaction.previousLocation)) {
    return { current, switched: false };
  }

  const belongsToTransaction = Boolean(
    current &&
    current.lastMigrationId === transaction.migrationId &&
    typeof current.activeUserDataDir === "string" &&
    typeof current.previousUserDataDir === "string" &&
    location.samePath(current.activeUserDataDir, transaction.targetRealPath) &&
    location.samePath(current.previousUserDataDir, transaction.sourceRealPath)
  );

  if (!belongsToTransaction) {
    fail(
      "POINTER_RECOVERY_CONFLICT",
      "活动指针与原指针快照不一致，且不能确认属于本次迁移，拒绝覆盖"
    );
  }

  if (
    transaction.phase !== "switching" &&
    transaction.phase !== "validating"
  ) {
    fail(
      "POINTER_RECOVERY_CONFLICT",
      `迁移仍处于 ${transaction.phase} 阶段，但活动指针已被切换`
    );
  }

  return { current, switched: true };
}

function safeRelative(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.includes("\0") ||
    value.includes("\\") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    return false;
  }

  const parts = value.split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

function validateManifest(manifest, transaction) {
  const code = "MANIFEST_INVALID";

  if (
    !isObject(manifest) ||
    manifest.schemaVersion !== 1 ||
    manifest.migrationId !== transaction.migrationId ||
    !Array.isArray(manifest.files) ||
    !Array.isArray(manifest.directories) ||
    !Array.isArray(manifest.excluded) ||
    !nonnegativeInteger(manifest.fileCount) ||
    !nonnegativeInteger(manifest.totalBytes) ||
    manifest.fileCount !== manifest.files.length ||
    manifest.fileCount !== transaction.fileCount ||
    manifest.totalBytes !== transaction.totalBytes
  ) {
    fail(code, "迁移完整性清单缺失、格式错误或与事务计数不一致");
  }

  if (
    (own(manifest, "algorithm") && manifest.algorithm !== "sha256") ||
    (own(manifest, "sourceRealPath") &&
      (typeof manifest.sourceRealPath !== "string" ||
       !path.isAbsolute(manifest.sourceRealPath) ||
       !location.samePath(manifest.sourceRealPath, transaction.sourceRealPath))) ||
    (own(manifest, "targetRealPath") &&
      (typeof manifest.targetRealPath !== "string" ||
       !path.isAbsolute(manifest.targetRealPath) ||
       !location.samePath(manifest.targetRealPath, transaction.targetRealPath)))
  ) {
    fail(code, "迁移清单中的算法或源目标路径与事务不一致");
  }

  const names = new Set();
  const keyFor = (name) => process.platform === "win32"
    ? name.toLowerCase()
    : name;

  for (const directory of manifest.directories) {
    if (!safeRelative(directory) || names.has(keyFor(directory))) {
      fail(code, "迁移清单包含非法或重复的相对目录");
    }
    names.add(keyFor(directory));
  }

  const excluded = new Set();
  for (const name of manifest.excluded) {
    if (
      typeof name !== "string" ||
      !["SingletonLock", "SingletonCookie", "SingletonSocket"].includes(name) ||
      excluded.has(name)
    ) {
      fail(code, "迁移清单包含未经授权的排除项");
    }
    excluded.add(name);
  }

  let bytes = 0;
  for (const file of manifest.files) {
    if (
      !isObject(file) ||
      !safeRelative(file.path) ||
      !nonnegativeInteger(file.bytes) ||
      typeof file.sha256 !== "string" ||
      !/^[A-Fa-f0-9]{64}$/.test(file.sha256) ||
      names.has(keyFor(file.path))
    ) {
      fail(code, "迁移清单包含非法文件路径、字节数、重复项或 SHA-256");
    }

    names.add(keyFor(file.path));
    bytes += file.bytes;

    if (!Number.isSafeInteger(bytes)) {
      fail(code, "迁移清单总字节数超出安全计数范围");
    }
  }

  if (bytes !== transaction.totalBytes || bytes !== manifest.totalBytes) {
    fail(code, "迁移清单逐文件字节数之和与事务不一致");
  }

  return manifest;
}

function readManifest(transaction, required = true) {
  const entry = location.statOrNull(transaction.manifestPath, false);

  if (!entry) {
    if (!required) return null;
    fail("MANIFEST_MISSING", "迁移完整性清单不存在");
  }

  if (!entry.isFile() || entry.isSymbolicLink()) {
    fail("MANIFEST_INVALID", "迁移完整性清单不是普通文件");
  }

  const manifest = store.readJsonObject(transaction.manifestPath);

  if (!manifest) {
    fail("MANIFEST_INVALID", "迁移完整性清单损坏或不可读");
  }

  return validateManifest(manifest, transaction);
}

function assertOrdinaryDirectory(directory, identity, label, requireIdentity = false) {
  const entry = location.statOrNull(directory, false);

  if (
    !entry ||
    !entry.isDirectory() ||
    entry.isSymbolicLink() ||
    !location.samePath(location.realpathNative(directory), directory)
  ) {
    fail(
      "RECOVERY_VALIDATION_FAILED",
      `${label}不存在、不是普通目录或真实路径已发生变化`
    );
  }

  const actual = location.directoryIdentity(directory);

  if (
    (requireIdentity && (!identity || !actual)) ||
    (identity !== null && actual !== identity)
  ) {
    fail("RECOVERY_VALIDATION_FAILED", `${label}的文件系统身份不匹配`);
  }

  return actual;
}

function validateSource(bootstrapDir, transaction) {
  assertOrdinaryDirectory(
    transaction.sourceRealPath,
    transaction.sourceIdentity,
    "原数据目录"
  );

  const logicalEntry = location.statOrNull(transaction.sourceLogicalPath, false);
  if (
    !logicalEntry ||
    !location.samePath(
      location.realpathNative(transaction.sourceLogicalPath),
      transaction.sourceRealPath
    )
  ) {
    fail("RECOVERY_VALIDATION_FAILED", "原数据目录的逻辑入口已消失或指向其他位置");
  }

  const inspection = location.inspectDataDirectory(transaction.sourceRealPath, {
    scratchDir: bootstrapDir,
    shadowOnly: true,
    fresh: true,
  });

  if (!inspection.ok) {
    fail(
      inspection.code || "DATABASE_INVALID",
      `无法确认原数据目录可安全恢复：${inspection.message}`
    );
  }

  return inspection;
}

function assertStagingIdentity(transaction, requireIdentity = true) {
  return assertOrdinaryDirectory(
    transaction.stagingPath,
    transaction.stagingIdentity,
    "迁移暂存目录",
    requireIdentity
  );
}

function assertPublished(transaction) {
  return assertOrdinaryDirectory(
    transaction.targetRealPath,
    transaction.stagingIdentity,
    "已发布的迁移副本",
    true
  );
}

function assertOriginalEmptyTarget(transaction) {
  if (!transaction.targetWasEmpty || !transaction.targetIdentity) {
    fail("RECOVERY_VALIDATION_FAILED", "无法确认目标是原有的空目录");
  }

  assertOrdinaryDirectory(
    transaction.targetRealPath,
    transaction.targetIdentity,
    "原空目标目录",
    true
  );

  if (fs.readdirSync(transaction.targetRealPath).length !== 0) {
    fail("RECOVERY_VALIDATION_FAILED", "原空目标目录已被其他文件占用");
  }
}

function assertInitialTarget(transaction) {
  const entry = location.statOrNull(transaction.targetRealPath, false);

  if (!entry) {
    if (transaction.targetWasEmpty) {
      fail("RECOVERY_VALIDATION_FAILED", "迁移前已存在的空目标目录已消失");
    }
    return;
  }

  if (
    transaction.stagingIdentity &&
    location.directoryIdentity(transaction.targetRealPath) ===
      transaction.stagingIdentity
  ) {
    fail("RECOVERY_VALIDATION_FAILED", "当前阶段不允许目标已经被发布");
  }

  assertOriginalEmptyTarget(transaction);
}

function assertActivePathRelations(transaction, bootstrapDir) {
  const target = location.canonicalPath(transaction.targetRequestedPath);
  const staging = location.canonicalPath(transaction.stagingPath);
  const bootstrap = location.canonicalPath(bootstrapDir);

  if (
    !location.samePath(target, transaction.targetRealPath) ||
    !location.samePath(staging, transaction.stagingPath)
  ) {
    fail(
      "RECOVERY_VALIDATION_FAILED",
      "迁移目标或暂存目录已通过联接、符号链接或父目录重定向"
    );
  }

  const logicalTarget = location.statOrNull(transaction.targetRequestedPath, false);
  if (logicalTarget && logicalTarget.isSymbolicLink()) {
    fail("RECOVERY_VALIDATION_FAILED", "迁移目标入口已变为目录联接或符号链接");
  }

  const directories = [
    transaction.sourceRealPath,
    target,
    staging,
    bootstrap,
  ];

  const identities = new Set();

  for (let index = 0; index < directories.length; index++) {
    const directory = directories[index];

    for (let other = index + 1; other < directories.length; other++) {
      if (overlaps(directory, directories[other])) {
        fail("RECOVERY_VALIDATION_FAILED", "实际迁移路径之间存在重叠");
      }
    }

    const identity = location.directoryIdentity(directory);
    if (identity) {
      if (identities.has(identity)) {
        fail("RECOVERY_VALIDATION_FAILED", "迁移目录出现相同的物理身份");
      }
      identities.add(identity);
    }
  }
}

function validateRecoveryPlan(bootstrapDir, transaction, verifyCopy) {
  validateTransactionShape(bootstrapDir, transaction);

  if (transaction.phase === "committed" || transaction.phase === "rolled_back") {
    fail("RECOVERY_VALIDATION_FAILED", "不得对已经结束的迁移事务执行回滚");
  }

  const pointer = classifyPointer(bootstrapDir, transaction);
  validateSource(bootstrapDir, transaction);
  assertActivePathRelations(transaction, bootstrapDir);

  const plan = {
    pointerAction: pointer.switched
      ? (transaction.previousLocation === null ? "remove" : "restore")
      : "none",
    current: pointer.current,
    movePublishedToStaging: false,
    recreateEmptyTarget: false,
    copyPath: null,
    manifest: null,
  };

  const staging = location.statOrNull(transaction.stagingPath, false);
  const target = location.statOrNull(transaction.targetRealPath, false);

  if (transaction.phase === "planned") {
    if (staging || location.statOrNull(transaction.manifestPath, false)) {
      fail("RECOVERY_VALIDATION_FAILED", "仅规划的事务已出现未经确认的暂存目录或清单");
    }

    return plan;
  }

  if (transaction.phase === "copying") {
    assertInitialTarget(transaction);

    const manifest = readManifest(transaction, false);

    if (staging) {
      assertStagingIdentity(transaction, transaction.stagingIdentity !== null);
    }

    if (manifest) {
      if (!staging) {
        fail("RECOVERY_VALIDATION_FAILED", "复制阶段已有完整清单，但暂存目录缺失");
      }

      verifyCopy(transaction.stagingPath, manifest);
      plan.manifest = manifest;
      plan.copyPath = transaction.stagingPath;
    }

    return plan;
  }

  const manifest = readManifest(transaction, true);
  plan.manifest = manifest;

  if (transaction.phase === "verifying") {
    assertInitialTarget(transaction);
    assertStagingIdentity(transaction);
    verifyCopy(transaction.stagingPath, manifest);
    plan.copyPath = transaction.stagingPath;
    return plan;
  }

  // switching / validating：必须存在能够逐文件证明完整性的唯一副本。
  if (target) {
    if (target.isSymbolicLink() || !target.isDirectory()) {
      fail("RECOVERY_VALIDATION_FAILED", "已发布目标不是普通目录");
    }

    const targetIdentity = location.directoryIdentity(transaction.targetRealPath);

    if (
      transaction.stagingIdentity &&
      targetIdentity === transaction.stagingIdentity
    ) {
      if (staging) {
        fail("RECOVERY_VALIDATION_FAILED", "已发布目标与暂存目录同时存在，拒绝覆盖");
      }

      assertPublished(transaction);
      verifyCopy(transaction.targetRealPath, manifest);

      plan.copyPath = transaction.targetRealPath;
      plan.movePublishedToStaging = true;
      plan.recreateEmptyTarget = transaction.targetWasEmpty;
      return plan;
    }

    // switching 可在移除原空目录之前中断；仅原始身份匹配时允许。
    if (
      !staging ||
      pointer.switched ||
      transaction.phase !== "switching" ||
      !transaction.targetWasEmpty ||
      targetIdentity !== transaction.targetIdentity
    ) {
      fail("RECOVERY_VALIDATION_FAILED", "目标目录身份与已发布副本或原空目录不匹配");
    }

    assertOriginalEmptyTarget(transaction);
  }

  if (!staging) {
    fail("RECOVERY_VALIDATION_FAILED", "已发布副本与迁移暂存目录均不存在");
  }

  assertStagingIdentity(transaction);
  verifyCopy(transaction.stagingPath, manifest);

  plan.copyPath = transaction.stagingPath;
  plan.recreateEmptyTarget = Boolean(transaction.targetWasEmpty && !target);

  return plan;
}

function assertPointerUnchanged(bootstrapDir, plan) {
  if (!isDeepStrictEqual(readPreviousLocation(bootstrapDir), plan.current)) {
    fail("POINTER_RECOVERY_CONFLICT", "恢复执行前活动指针再次发生变化");
  }
}

function assertRestoredPointer(bootstrapDir, transaction) {
  const current = readPreviousLocation(bootstrapDir);
  const previous = transaction.previousLocation;

  if (!isDeepStrictEqual(current, previous)) {
    fail("POINTER_VERIFY_FAILED", "恢复后的活动数据目录指针回读不一致");
  }

  if (
    previous === null &&
    location.statOrNull(path.join(bootstrapDir, store.LOCATION_FILE), false)
  ) {
    fail("POINTER_VERIFY_FAILED", "原先没有活动指针，但恢复后指针文件仍存在");
  }
}

function returnPublishedToStaging(transaction) {
  assertPublished(transaction);

  if (location.statOrNull(transaction.stagingPath, false)) {
    fail("RECOVERY_VALIDATION_FAILED", "暂存目录已被占用，拒绝覆盖已存在的内容");
  }

  fs.renameSync(transaction.targetRealPath, transaction.stagingPath);
  store.syncDirectory(path.dirname(transaction.targetRealPath));

  assertStagingIdentity(transaction);

  if (location.statOrNull(transaction.targetRealPath, false)) {
    fail("RECOVERY_VALIDATION_FAILED", "迁移副本移回暂存目录后，目标入口仍存在");
  }
}

function recreateEmptyTarget(transaction) {
  if (location.statOrNull(transaction.targetRealPath, false)) {
    fail("RECOVERY_VALIDATION_FAILED", "无法重建原空目标目录：目标路径已被占用");
  }

  fs.mkdirSync(transaction.targetRealPath, { mode: 0o700 });
  store.syncDirectory(path.dirname(transaction.targetRealPath));

  assertOrdinaryDirectory(transaction.targetRealPath, null, "重建的空目标目录");

  if (fs.readdirSync(transaction.targetRealPath).length !== 0) {
    fail("RECOVERY_VALIDATION_FAILED", "重建后的目标目录不是空目录");
  }
}

function restorePreviousPointer(bootstrapDir, transaction, plan) {
  assertPointerUnchanged(bootstrapDir, plan);

  if (plan.pointerAction === "restore") {
    store.writeLocationAtomic(bootstrapDir, transaction.previousLocation);
  } else if (plan.pointerAction === "remove") {
    store.removeLocationAtomic(bootstrapDir);
  } else if (plan.pointerAction !== "none") {
    fail("RECOVERY_VALIDATION_FAILED", "未知的指针恢复操作");
  }

  assertRestoredPointer(bootstrapDir, transaction);
}

function undoPointerChange(bootstrapDir, transaction, originalBytes) {
  if (!originalBytes) return;

  const file = path.join(bootstrapDir, store.LOCATION_FILE);
  const currentEntry = location.statOrNull(file, false);

  if (currentEntry) {
    if (!currentEntry.isFile() || currentEntry.isSymbolicLink()) {
      fail("POINTER_RECOVERY_CONFLICT", "指针补偿前检测到不可信的指针入口");
    }

    const currentBytes = fs.readFileSync(file);
    if (currentBytes.equals(originalBytes)) return;
  }

  if (!isDeepStrictEqual(readPreviousLocation(bootstrapDir), transaction.previousLocation)) {
    fail("POINTER_RECOVERY_CONFLICT", "指针补偿前检测到第三方修改，拒绝覆盖");
  }

  // writeLocationAtomic/removeLocationAtomic 在修改前保留原始字节备份。
  const backup = `${file}.bak`;
  const entry = location.statOrNull(backup, false);

  if (
    !entry ||
    !entry.isFile() ||
    entry.isSymbolicLink() ||
    !fs.readFileSync(backup).equals(originalBytes)
  ) {
    fail("POINTER_RECOVERY_CONFLICT", "无法核对原活动指针的字节备份");
  }

  fs.renameSync(backup, file);
  store.syncDirectory(bootstrapDir);

  if (!fs.readFileSync(file).equals(originalBytes)) {
    fail("POINTER_VERIFY_FAILED", "原活动指针字节补偿校验失败");
  }
}

function applyRecoveryPlan(
  bootstrapDir,
  transaction,
  plan,
  checkpoint,
  finish
) {
  checkpoint();
  assertPointerUnchanged(bootstrapDir, plan);

  const pointerFile = path.join(bootstrapDir, store.LOCATION_FILE);
  const originalBytes = plan.pointerAction === "none"
    ? null
    : fs.readFileSync(pointerFile);

  // 先完成可能失败的目录操作，再执行指针切换。全程持有迁移锁。
  // 若旧版本已恢复指针但尚未移动副本，同一计划仍可继续完成。
  if (plan.movePublishedToStaging) {
    checkpoint();
    returnPublishedToStaging(transaction);
  }

  if (plan.recreateEmptyTarget) {
    checkpoint();
    recreateEmptyTarget(transaction);
  }

  if (plan.copyPath) {
    assertStagingIdentity(transaction, transaction.stagingIdentity !== null);
  }

  if (
    plan.movePublishedToStaging &&
    !transaction.targetWasEmpty &&
    location.statOrNull(transaction.targetRealPath, false)
  ) {
    fail("RECOVERY_VALIDATION_FAILED", "回滚后目标路径仍然存在");
  }

  checkpoint();
  assertPointerUnchanged(bootstrapDir, plan);

  let pointerAttempted = false;

  try {
    pointerAttempted = plan.pointerAction !== "none";
    restorePreviousPointer(bootstrapDir, transaction, plan);
    checkpoint();
    assertRestoredPointer(bootstrapDir, transaction);

    // 只有所有目录及指针回读均通过后，调用方才可以提交 rolled_back。
    finish();
  } catch (error) {
    if (pointerAttempted) {
      try {
        checkpoint();
        undoPointerChange(bootstrapDir, transaction, originalBytes);
      } catch (compensationError) {
        const combined = new Error(
          `恢复执行失败，且无法安全补偿活动指针：${compensationError.message}。请保留现场，勿删除任何目录`
        );
        combined.code = "RECOVERY_FAILED";
        combined.cause = error;
        combined.compensationError = compensationError;
        throw combined;
      }
    }

    throw error;
  }
}

module.exports = {
  validateTransactionShape,
  readPreviousLocation,
  assertPreviousLocation,
  validateManifest,
  readManifest,
  validateSource,
  assertStagingIdentity,
  assertPublished,
  validateRecoveryPlan,
  applyRecoveryPlan,
};
