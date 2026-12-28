"use strict";

const fs = require("node:fs");
const path = require("node:path");
const store = require("./dataBootstrapStore621.js");

function locationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function absolutePath(value, name = "directory") {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.includes("\0") ||
    !path.isAbsolute(value)
  ) {
    throw locationError("INVALID_ABSOLUTE_PATH", `${name} 必须是绝对路径`);
  }

  if (process.platform === "win32") {
    if (
      /^[\\/](?![\\/])/.test(value) ||
      /^\\\\[.?]\\/.test(value)
    ) {
      throw locationError("INVALID_ABSOLUTE_PATH", `${name} 必须是完整磁盘或 UNC 路径`);
    }
  }

  return path.resolve(value);
}

function statOrNull(file, followLinks = true) {
  try {
    return followLinks ? fs.statSync(file) : fs.lstatSync(file);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

function realpathNative(file) {
  if (typeof fs.realpathSync.native === "function") {
    try {
      return path.resolve(fs.realpathSync.native(file));
    } catch (error) {
      if (
        error &&
        error.code !== "ENOSYS" &&
        error.code !== "ENOTSUP" &&
        error.code !== "EINVAL"
      ) {
        throw error;
      }
    }
  }

  return path.resolve(fs.realpathSync(file));
}

function samePath(a, b) {
  return path.relative(path.resolve(a), path.resolve(b)) === "";
}

function canonicalPath(value) {
  // Resolve the closest existing ancestor, including any junctions in it.
  // A dangling link is an error, not an absent directory to be recreated.
  const absolute = absolutePath(value);
  let cursor = absolute;
  const suffix = [];

  while (true) {
    const entry = statOrNull(cursor, false);
    if (entry) {
      const real = realpathNative(cursor);
      const stat = fs.statSync(real);

      if (suffix.length && !stat.isDirectory()) {
        throw locationError("PARENT_NOT_DIRECTORY", `路径父级不是目录：${cursor}`);
      }

      return suffix.length ? path.join(real, ...suffix.reverse()) : real;
    }

    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw locationError("PATH_ROOT_UNAVAILABLE", `路径根目录不可用：${absolute}`);
    }

    suffix.push(path.basename(cursor));
    cursor = parent;
  }
}

function directoryIdentity(value) {
  let stat;

  try {
    stat = fs.statSync(value, { bigint: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    if (!(error instanceof TypeError)) throw error;
    stat = fs.statSync(value);
  }

  if (!stat.isDirectory()) return null;

  // Some filesystems report zero or otherwise unusable inode values.
  if (stat.ino === 0 || stat.ino === 0n) return null;

  if (
    typeof stat.ino === "number" &&
    (!Number.isSafeInteger(stat.ino) || !Number.isSafeInteger(stat.dev))
  ) {
    return null;
  }

  return `${String(stat.dev)}:${String(stat.ino)}`;
}

function samePhysicalDirectory(a, b) {
  const left = absolutePath(a);
  const right = absolutePath(b);

  const leftId = directoryIdentity(left);
  const rightId = directoryIdentity(right);

  if (leftId && rightId) return leftId === rightId;

  return samePath(canonicalPath(left), canonicalPath(right));
}

function isDescendant(parent, candidate) {
  const relative = path.relative(parent, candidate);

  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function inspectDataDirectory(directory, options = {}) {
  let databasePath = null;
  function absent(state, message) {
    return {
      state, ok: false, databasePath, sizeBytes: 0, tables: [],
      code: state === "invalid-db" ? "DATABASE_INVALID" : "DATABASE_MISSING",
      message,
    };
  }
  try {
    const root = absolutePath(directory, "数据目录");
    databasePath = path.join(root, "data", "patter.db");
    if (!statOrNull(root, false)) return absent("missing-dir", "数据目录不存在");
    const real = realpathNative(root);
    if (!fs.statSync(real).isDirectory()) return absent("invalid-db", "数据路径不是目录");
    const dataDir = path.join(real, "data");
    databasePath = path.join(dataDir, "patter.db");
    const entry = statOrNull(dataDir, false);
    if (!entry) {
      return fs.readdirSync(real).length === 0
        ? absent("empty", "数据目录为空")
        : absent("missing-db", "已有数据档案，但缺少 data/patter.db");
    }
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      return absent("invalid-db", "data 必须是普通目录，不能是目录联接或符号链接");
    }
    return require("./databaseCheck621.js").inspectDatabaseFile(databasePath, options);
  } catch (error) {
    return absent("invalid-db", `无法检查数据目录：${error.message || String(error)}`);
  }
}

function hasPatterData(directory) {
  return inspectDataDirectory(directory).state === "valid";
}

function parseExeConfig(text) {
  let value;
  try {
    value = typeof text === "string"
      ? JSON.parse(text.replace(/^\uFEFF/, ""))
      : text;
  } catch {
    throw locationError("INVALID_EXE_CONFIG", "patter-data.json 不是有效的 JSON");
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw locationError("INVALID_EXE_CONFIG", "patter-data.json 必须是 JSON 对象");
  }

  const keys = Object.keys(value).sort();

  if (
    keys.length !== 2 ||
    keys[0] !== "schemaVersion" ||
    keys[1] !== "userDataDir" ||
    value.schemaVersion !== 1
  ) {
    throw locationError(
      "INVALID_EXE_CONFIG",
      "patter-data.json 只允许 schemaVersion: 1 和 userDataDir 两个字段"
    );
  }

  return {
    schemaVersion: 1,
    userDataDir: absolutePath(value.userDataDir, "patter-data.json.userDataDir"),
  };
}

function readExeConfig(exeDir) {
  const file = path.join(exeDir, "patter-data.json");
  const entry = statOrNull(file, false);

  if (!entry) return null;
  if (!entry.isFile() || entry.isSymbolicLink()) {
    throw locationError("INVALID_EXE_CONFIG", "patter-data.json 必须是普通文件");
  }

  return parseExeConfig(fs.readFileSync(file, "utf8"));
}

function validatePointer(pointer) {
  if (!pointer || pointer.schemaVersion !== 1) {
    throw locationError("INVALID_LOCATION_POINTER", "数据目录指针版本无效");
  }

  const activeUserDataDir = absolutePath(
    pointer.activeUserDataDir,
    "location.json.activeUserDataDir"
  );

  const previousUserDataDir = pointer.previousUserDataDir == null
    ? null
    : absolutePath(pointer.previousUserDataDir, "location.json.previousUserDataDir");

  return { ...pointer, activeUserDataDir, previousUserDataDir };
}

function ensureUsableDirectory(directory, create) {
  let entry = statOrNull(directory, false);

  if (!entry && create) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    entry = fs.lstatSync(directory);
  }

  if (!entry) {
    throw locationError("DIRECTORY_MISSING", `数据目录不存在：${directory}`);
  }

  const real = realpathNative(directory);
  const stat = fs.statSync(real);

  if (!stat.isDirectory()) {
    throw locationError("NOT_A_DIRECTORY", `数据路径不是目录：${directory}`);
  }

  fs.accessSync(real, fs.constants.R_OK | fs.constants.W_OK);
  return real;
}

function isolatedPathFor(options, defaultDir) {
  if (typeof options.isolatedUserDataDir === "string" && options.isolatedUserDataDir) {
    return absolutePath(options.isolatedUserDataDir, "isolatedUserDataDir");
  }

  if (typeof options.isolatedDir === "string" && options.isolatedDir) {
    return absolutePath(options.isolatedDir, "isolatedDir");
  }

  if (typeof options.isolated === "string" && options.isolated) {
    return absolutePath(options.isolated, "isolated");
  }

  if (options.isolated === true || options.isIsolated === true) {
    return defaultDir;
  }

  return null;
}

function resolveDataLocation(options = {}) {
  const env = options.env || process.env;
  const exeDir = absolutePath(
    options.exeDir || options.programDir || path.dirname(process.execPath),
    "exeDir"
  );

  const defaultDir = absolutePath(
    options.defaultUserDataDir ||
      options.isolatedUserDataDir ||
      options.isolatedDir ||
      (typeof options.isolated === "string" ? options.isolated : undefined),
    "defaultUserDataDir"
  );

  const bootstrapDir = absolutePath(
    options.bootstrapDir ||
      store.bootstrapDirFor(env, options.platform, options.homeDir),
    "bootstrapDir"
  );

  const isolatedDir = isolatedPathFor(options, defaultDir);

  const base = {
    schemaVersion: 1,
    programDir: exeDir,
    exeDir,
    bootstrapDir,
    defaultUserDataDir: defaultDir,
    logicalUserDataDir: defaultDir,
    configuredUserDataDir: null,
    effectiveUserDataDir: defaultDir,
    userDataDir: defaultDir,
    realUserDataDir: defaultDir,
    databaseDir: path.join(defaultDir, "data"),
    sessionDataDir: defaultDir,
    source: "default",
    available: true,
    warning: null,
    warnings: [],
    samePhysicalDirectory: false,
    requiresMigration: false,
    pendingTargetDir: null,
    migrationState: "none",
    lastMigrationId: null,
    copiedFiles: 0,
    verifiedFiles: 0,
    sourceRetained: true,
  };

  function result(logical, effective, fields = {}) {
    const warning = fields.warning || null;
    return {
      ...base,
      logicalUserDataDir: logical,
      effectiveUserDataDir: effective,
      userDataDir: effective,
      realUserDataDir: effective,
      databaseDir: path.join(effective, "data"),
      sessionDataDir: effective,
      ...fields,
      warning,
      warnings: warning ? [warning] : [],
    };
  }

  function unavailable(directory, source, warning, fields = {}) {
    let effective = directory;

    try {
      effective = canonicalPath(directory);
    } catch {
      // Keep the requested path visible for early-boot error reporting.
    }

    return result(directory, effective, {
      source,
      configuredUserDataDir: source === "default" ? null : directory,
      available: false,
      warning,
      migrationState: "unavailable",
      ...fields,
    });
  }

  // Isolation must not read production configuration or production data.
  if (isolatedDir) {
    try {
      const real = ensureUsableDirectory(isolatedDir, true);
      return result(isolatedDir, real, {
        source: "isolated",
        configuredUserDataDir: isolatedDir,
      });
    } catch {
      return unavailable(isolatedDir, "isolated", "isolated-directory-unavailable");
    }
  }

  let source = "default";
  let target = null;
  let pointer = null;

  if (
    typeof env.PATTER_USER_DATA_DIR === "string" &&
    env.PATTER_USER_DATA_DIR.trim()
  ) {
    source = "environment";
    target = absolutePath(env.PATTER_USER_DATA_DIR.trim(), "PATTER_USER_DATA_DIR");
  } else {
    const exeConfig = readExeConfig(exeDir);

    if (exeConfig) {
      source = "exe_config";
      target = exeConfig.userDataDir;
    }
  }

  let configuredPointer = null;
  try {
    const entry = statOrNull(path.join(bootstrapDir, store.LOCATION_FILE), false);
    if (entry) {
      if (!entry.isFile() || entry.isSymbolicLink()) throw new Error("数据目录指针不是普通文件");
      configuredPointer = validatePointer(store.readLocation(bootstrapDir));
      if (!target) {
        pointer = configuredPointer;
        source = "user_setting";
        target = pointer.activeUserDataDir;
      }
    }
  } catch {
    return unavailable(target || defaultDir, target ? source : "user_setting", "database-pointer-invalid");
  }

  function fresh(info) {
    return info.state === "empty" || info.state === "missing-dir";
  }

  function databaseWarning(info) {
    return info.state === "invalid-db" ? "database-invalid" : "database-missing";
  }

  if (!target) {
    try {
      const logicalEntry = statOrNull(defaultDir, false);
      const profile = inspectDataDirectory(defaultDir);
      const junction = Boolean(logicalEntry && (
        logicalEntry.isSymbolicLink() || !samePath(defaultDir, realpathNative(defaultDir))
      ));
      if (!profile.ok && (junction || !fresh(profile))) {
        return unavailable(defaultDir, junction ? "junction" : "default", databaseWarning(profile));
      }
      const real = ensureUsableDirectory(defaultDir, profile.state === "missing-dir");
      const confirmed = inspectDataDirectory(real);
      if (profile.ok ? !confirmed.ok : confirmed.state !== "empty") {
        return unavailable(defaultDir, "default", databaseWarning(confirmed));
      }

      return result(defaultDir, real, {
        source: junction ? "junction" : "default",
        samePhysicalDirectory: junction,
        migrationState: junction ? "already_migrated" : "none",
      });
    } catch {
      return unavailable(defaultDir, "default", "database-default-directory-unavailable");
    }
  }

  // Review P0-03: a higher-priority config must not hide the committed
  // active directory; empty targets migrate from the real active data.
  const committedActive = !pointer && configuredPointer?.lastMigrationId != null
    ? configuredPointer.activeUserDataDir
    : null;

  const selected = {
    source,
    configuredUserDataDir: target,
    lastMigrationId: pointer ? pointer.lastMigrationId || null : null,
  };

  function pending(previous, warning) {
    const real = ensureUsableDirectory(previous, false);
    const info = inspectDataDirectory(real);
    if (!info.ok) return unavailable(previous, source, databaseWarning(info), selected);

    return result(previous, real, {
      ...selected,
      requiresMigration: true,
      pendingTargetDir: target,
      migrationState: "pending",
      warning,
    });
  }

  function previousWithData(warning) {
    const candidates = new Set([
      !pointer && configuredPointer ? configuredPointer.activeUserDataDir : null,
      configuredPointer?.previousUserDataDir,
      defaultDir,
    ]);
    let invalid = null;
    for (const candidate of candidates) {
      if (!candidate) continue;
      const info = inspectDataDirectory(candidate);
      if (info.ok) return pending(candidate, warning);
      // 已提交活动目录不可用时，不能退到更旧的数据分支。
      if (candidate === committedActive) {
        return unavailable(candidate, source, databaseWarning(info), selected);
      }
      if (!fresh(info) || statOrNull(candidate, false)?.isSymbolicLink()) {
        invalid = unavailable(candidate, source, databaseWarning(info), selected);
      }
    }
    return invalid;
  }

  try {
    const profile = inspectDataDirectory(target);
    if (!profile.ok && !fresh(profile)) {
      return unavailable(target, source, databaseWarning(profile), selected);
    }
    const targetEntry = statOrNull(target, false);
    if (Boolean(targetEntry) !== (profile.state !== "missing-dir")) {
      return unavailable(target, source, "database-directory-changed", selected);
    }

    let samePhysical = false;

    try {
      const defaultEntry = statOrNull(defaultDir, false);

      if (targetEntry && defaultEntry) {
        samePhysical = samePhysicalDirectory(defaultDir, target);
      }
    } catch (error) {
      // A valid, populated selected directory can still be used even when
      // the old default directory has disappeared or become inaccessible.
      if (!profile.ok) throw error;
    }

    if (samePhysical || profile.ok) {
      if (!profile.ok) return unavailable(target, source, databaseWarning(profile), selected);
      const real = ensureUsableDirectory(target, false);
      const confirmed = inspectDataDirectory(real);
      if (!confirmed.ok) return unavailable(target, source, databaseWarning(confirmed), selected);
      return result(target, real, {
        ...selected,
        samePhysicalDirectory: samePhysical,
        migrationState: samePhysical ? "already_migrated" :
          (pointer?.lastMigrationId != null ? "committed" : "none"),
      });
    }

    if (pointer?.lastMigrationId != null || targetEntry?.isSymbolicLink()) {
      return unavailable(target, source, "database-missing", selected);
    }
    const previous = previousWithData(!pointer ? "migration-required" :
      (targetEntry ? "pointer-target-empty" : "pointer-target-missing"));
    if (previous) return previous;
    if (pointer && !targetEntry) {
      return unavailable(target, source, "database-pointer-target-missing", selected);
    }

    const real = ensureUsableDirectory(target, !targetEntry);
    if (inspectDataDirectory(real).state !== "empty") {
      return unavailable(target, source, "database-first-install-conflict", selected);
    }
    return result(target, real, selected);
  } catch {
    return unavailable(
      target,
      source,
      "database-directory-unavailable",
      selected
    );
  }
}

function getDataLocationInfo(resolved, extra = {}) {
  if (!resolved || typeof resolved !== "object") {
    throw new TypeError("getDataLocationInfo requires a resolved data location");
  }

  const effective =
    resolved.effectiveUserDataDir ||
    resolved.realUserDataDir ||
    resolved.userDataDir;

  const info = {
    ...resolved,
    programDir: resolved.programDir || resolved.exeDir || path.dirname(process.execPath),
    userDataDir: effective,
    effectiveUserDataDir: effective,
    realUserDataDir: resolved.realUserDataDir || effective,
    databaseDir: resolved.databaseDir || path.join(effective, "data"),
    sessionDataDir: resolved.sessionDataDir || effective,
    copiedFiles: resolved.copiedFiles ?? 0,
    verifiedFiles: resolved.verifiedFiles ?? 0,
    sourceRetained: resolved.sourceRetained !== false,
    available: resolved.available !== false,
    requiresMigration: Boolean(resolved.requiresMigration),
    samePhysicalDirectory: Boolean(resolved.samePhysicalDirectory),
    ...extra,
  };

  if (Array.isArray(info.warnings)) info.warnings = [...info.warnings];

  return info;
}

module.exports = {
  resolveDataLocation,
  getDataLocationInfo,
  parseExeConfig,
  validatePointer,
  absolutePath,
  statOrNull,
  realpathNative,
  canonicalPath,
  directoryIdentity,
  samePath,
  samePhysicalDirectory,
  inspectDataDirectory,
  isDescendant,
  hasPatterData,
};
