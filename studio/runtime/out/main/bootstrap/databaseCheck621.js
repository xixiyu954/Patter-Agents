"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAGIC = Buffer.from("SQLite format 3\0", "ascii");
const REQUIRED_TABLES = Object.freeze([
  "settings",
  "conversations",
  "sites",
  "api_keys",
]);
const SIDECARS = Object.freeze(["", "-wal", "-shm", "-journal"]);
const CACHE_LIMIT = 64;
const inspectionCache = new Map();

function entryFor(file) {
  try {
    return fs.lstatSync(file, { bigint: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

function failure(databasePath, sizeBytes, message, tables = [], missing = false) {
  return {
    state: missing ? "missing-db" : "invalid-db",
    ok: false,
    code: missing ? "DATABASE_MISSING" : "DATABASE_INVALID",
    message,
    databasePath,
    sizeBytes,
    tables: [...tables],
  };
}

function regularFile(entry) {
  return Boolean(entry && entry.isFile() && !entry.isSymbolicLink());
}

function collectFiles(databasePath) {
  const files = [];

  for (const suffix of SIDECARS) {
    const file = `${databasePath}${suffix}`;
    const entry = entryFor(file);

    if (entry && !regularFile(entry)) {
      throw new Error(
        suffix
          ? `数据库附属文件不是普通文件：patter.db${suffix}`
          : "数据库不是普通文件，或是符号链接"
      );
    }

    files.push({ suffix, file, entry });
  }

  return files;
}

function fingerprint(databasePath, files) {
  return JSON.stringify([
    databasePath,
    ...files.map(({ entry }) => entry
      ? [
          String(entry.dev),
          String(entry.ino),
          String(entry.size),
          String(entry.mtimeMs),
          String(entry.mtimeNs),
          String(entry.ctimeNs),
        ]
      : null),
  ]);
}

function cloneResult(result) {
  return { ...result, tables: [...result.tables] };
}

function remember(databasePath, signature, result) {
  inspectionCache.delete(databasePath);
  inspectionCache.set(databasePath, {
    signature,
    result: cloneResult(result),
  });

  while (inspectionCache.size > CACHE_LIMIT) {
    inspectionCache.delete(inspectionCache.keys().next().value);
  }

  return cloneResult(result);
}

function readHeader(file, entry) {
  const header = Buffer.alloc(100);
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(file, flags);

  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (
      !regularFile(opened) ||
      opened.size !== entry.size ||
      opened.dev !== entry.dev ||
      opened.ino !== entry.ino
    ) {
      throw new Error("数据库在检查期间被替换");
    }

    const bytes = fs.readSync(fd, header, 0, header.length, 0);

    if (
      bytes !== header.length ||
      !header.subarray(0, MAGIC.length).equals(MAGIC)
    ) {
      return null;
    }

    return header;
  } finally {
    fs.closeSync(fd);
  }
}

function checkSqlite(file, readOnly) {
  const { DatabaseSync } = require("node:sqlite");
  let db;

  try {
    db = new DatabaseSync(file, { readOnly });
    db.exec("PRAGMA busy_timeout = 2000");

    const rows = db.prepare("PRAGMA quick_check").all();

    if (
      rows.length !== 1 ||
      String(Object.values(rows[0])[0]).trim().toLowerCase() !== "ok"
    ) {
      return {
        ok: false,
        tables: [],
        message: "数据库 SQLite quick_check 完整性检查未通过",
      };
    }

    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
    ).all().map((row) => String(row.name));

    const present = new Set(tables.map((name) => name.toLowerCase()));
    const missing = REQUIRED_TABLES.filter((name) => !present.has(name));

    if (missing.length) {
      return {
        ok: false,
        tables,
        message: `数据库缺少核心业务表：${missing.join("、")}`,
      };
    }

    return { ok: true, tables, message: "数据库完整性及核心业务表校验通过" };
  } finally {
    if (db) db.close();
  }
}

function isReadonlyRecoveryError(error) {
  if (!error) return false;

  const sqliteCode = Number(error.errcode);
  if (Number.isInteger(sqliteCode)) {
    const primaryCode = sqliteCode & 0xff;
    if (primaryCode === 8 || primaryCode === 14) return true;
    if (primaryCode === 11 || primaryCode === 26) return false;
  }

  return /SQLITE_(?:CANTOPEN|READONLY)|unable to open database file|attempt to write a readonly database|read[- ]only database/i.test(
    `${error.code || ""} ${error.errstr || ""} ${error.message || ""}`
  );
}

function checkShadow(files, scratchDir) {
  const parent = scratchDir ? path.resolve(scratchDir) : os.tmpdir();
  const parentEntry = fs.statSync(parent);

  if (!parentEntry.isDirectory()) {
    throw new Error("数据库校验临时位置不是目录");
  }

  const scratch = fs.mkdtempSync(path.join(parent, ".p621-sqlite-check-"));
  const shadow = path.join(scratch, "patter.db");
  let primaryError = null;

  try {
    fs.chmodSync(scratch, 0o700);

    for (const { suffix, file, entry } of files) {
      if (!entry) continue;

      const before = entryFor(file);
      if (
        !regularFile(before) ||
        before.dev !== entry.dev ||
        before.ino !== entry.ino ||
        before.size !== entry.size ||
        before.mtimeNs !== entry.mtimeNs
      ) {
        throw new Error("数据库或附属文件在影子校验前发生变化");
      }

      const destination = `${shadow}${suffix}`;
      fs.copyFileSync(file, destination, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(destination, 0o600);
    }

    if (!regularFile(entryFor(shadow))) {
      throw new Error("数据库影子副本缺失");
    }

    // 允许 SQLite 只在私有副本中完成 WAL/rollback-journal 恢复。
    // 此处绝不以可写方式打开源库或已经校验过的迁移副本。
    return checkSqlite(shadow, false);
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    let cleanupError = null;

    try {
      const root = fs.lstatSync(scratch);
      if (!root.isDirectory() || root.isSymbolicLink()) {
        throw new Error("数据库校验临时目录身份发生变化");
      }

      for (const name of fs.readdirSync(scratch)) {
        const file = path.join(scratch, name);
        const entry = fs.lstatSync(file);

        if (!entry.isFile() || entry.isSymbolicLink()) {
          throw new Error("数据库校验临时目录中出现非普通文件");
        }

        fs.unlinkSync(file);
      }

      fs.rmdirSync(scratch);
    } catch (error) {
      cleanupError = error;
    }

    if (cleanupError && !primaryError) {
      throw new Error(`无法清理数据库校验影子副本：${cleanupError.message}`);
    }
  }
}

function inspectDatabaseFile(databasePath, options = {}) {
  let sizeBytes = 0;

  try {
    const files = collectFiles(databasePath);
    const main = files[0].entry;

    if (!main) {
      inspectionCache.delete(databasePath);
      return failure(databasePath, 0, "数据档案中缺少 data/patter.db", [], true);
    }

    sizeBytes = Number(main.size);
    const signature = fingerprint(databasePath, files);

    const cached = inspectionCache.get(databasePath);
    if (
      !options.fresh &&
      cached &&
      cached.signature === signature
    ) {
      return cloneResult(cached.result);
    }

    if (main.size < 512n || !Number.isSafeInteger(sizeBytes)) {
      return remember(
        databasePath,
        signature,
        failure(databasePath, sizeBytes, "数据库文件为空、过小或大小异常")
      );
    }

    const header = readHeader(databasePath, main);

    if (!header) {
      return remember(
        databasePath,
        signature,
        failure(databasePath, sizeBytes, "数据库文件头无效，不是可识别的 SQLite 数据库")
      );
    }

    let checked;

    // 离线复制/恢复期间必须保持清单中的 WAL、SHM 字节不变。
    // 普通目录解析默认优先只读检查原文件。
    const preserveFiles = options.shadowOnly === true ||
      (options.preserveFiles === true &&
        (header[18] === 2 || header[19] === 2 ||
          files.slice(1).some(({ entry }) => Boolean(entry))));

    if (preserveFiles) {
      checked = checkShadow(files, options.scratchDir);
    } else {
      try {
        checked = checkSqlite(databasePath, true);
      } catch (error) {
        if (!isReadonlyRecoveryError(error)) throw error;

        const recoveryFiles = collectFiles(databasePath);
        if (!recoveryFiles[0].entry) {
          throw new Error("数据库在只读检查期间消失");
        }

        checked = checkShadow(recoveryFiles, options.scratchDir);
      }
    }

    // 确定性的 quick_check 或缺表失败不得通过影子副本重试放行。
    if (!checked.ok) {
      return remember(
        databasePath,
        signature,
        failure(databasePath, sizeBytes, checked.message, checked.tables)
      );
    }

    const after = collectFiles(databasePath);
    const afterSignature = fingerprint(databasePath, after);

    if (afterSignature !== signature) {
      // 只读打开 WAL 时，SQLite 自身也可能创建或刷新 SHM。
      // 不能把变化前的校验结论缓存到变化后的文件上。
      if (!options._retriedAfterChange) {
        return inspectDatabaseFile(databasePath, {
          ...options,
          fresh: true,
          shadowOnly: true,
          _retriedAfterChange: true,
        });
      }

      throw new Error("数据库或附属文件在校验期间持续发生变化");
    }

    return remember(databasePath, signature, {
      state: "valid",
      ok: true,
      code: null,
      message: checked.message,
      databasePath,
      sizeBytes,
      tables: checked.tables,
    });
  } catch (error) {
    // 不缓存暂时性的访问拒绝、锁冲突或校验环境故障。
    inspectionCache.delete(databasePath);
    return failure(
      databasePath,
      sizeBytes,
      `数据库完整性检查失败：${error instanceof Error ? error.message : String(error)}`
    );
  }
}

module.exports = {
  inspectDatabaseFile,
};
