"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const store = require("./dataBootstrapStore621.js");
const location = require("./dataLocation621.js");

const LOCK_FILE = "migration.lock.json";
const AUDIT_FILE = "migration-audit.jsonl";
const DEFAULT_HEARTBEAT_MS = 5000;
const DEFAULT_STALE_MS = 30 * 60 * 1000;
const UNREADABLE_GRACE_MS = 10000;
const HOSTNAME = os.hostname();
const registry = new Map();

function timestamp() {
  return new Date().toISOString();
}

function positiveInterval(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function bootstrapFor(options) {
  return location.absolutePath(
    options.bootstrapDir || store.bootstrapDirFor(),
    "bootstrapDir"
  );
}

function appendMigrationAudit(bootstrapDir, event) {
  let fd;
  try {
    const directory = location.absolutePath(bootstrapDir, "bootstrapDir");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

    const file = path.join(directory, AUDIT_FILE);
    const entry = location.statOrNull(file, false);
    if (entry && (!entry.isFile() || entry.isSymbolicLink())) return false;

    const line = JSON.stringify({
      timestamp: timestamp(),
      pid: process.pid,
      ...event,
    }) + "\n";

    const flags =
      fs.constants.O_WRONLY |
      fs.constants.O_APPEND |
      fs.constants.O_CREAT |
      (fs.constants.O_NOFOLLOW || 0);

    fd = fs.openSync(file, flags, 0o600);
    const opened = fs.fstatSync(fd);
    if (!opened.isFile()) return false;

    fs.writeFileSync(fd, line, "utf8");
    fs.fsyncSync(fd);
    return true;
  } catch {
    // 审计失败不能替换原始迁移/恢复错误。
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function validPid(pid) {
  return Number.isSafeInteger(pid) && pid > 0 && pid <= 0x7fffffff;
}

function pidState(pid) {
  try {
    process.kill(pid, 0);
    return "alive";
  } catch (error) {
    if (error && error.code === "ESRCH") return "dead";
    if (error && error.code === "EPERM") return "alive";
    return "unknown";
  }
}

function readSnapshot(file) {
  let entry;
  try {
    entry = fs.lstatSync(file);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    return { unsafe: true, unreadable: true, holder: null };
  }

  if (!entry.isFile() || entry.isSymbolicLink()) {
    return { unsafe: true, unreadable: true, holder: null, entry };
  }

  const snapshot = {
    entry,
    holder: null,
    unreadable: true,
    unsafe: false,
    bytes: null,
  };

  let fd;
  try {
    fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)
    );

    const opened = fs.fstatSync(fd);
    if (
      !opened.isFile() ||
      (entry.ino && opened.ino &&
        (entry.ino !== opened.ino || entry.dev !== opened.dev))
    ) {
      snapshot.unsafe = true;
      return snapshot;
    }

    snapshot.bytes = fs.readFileSync(fd);
    const holder = JSON.parse(
      snapshot.bytes.toString("utf8").replace(/^\uFEFF/, "")
    );

    if (
      !holder ||
      typeof holder !== "object" ||
      Array.isArray(holder) ||
      !validPid(holder.pid)
    ) {
      return snapshot;
    }

    // 即使旧版锁缺少 token，也不能回收一个能够确认仍存活的 PID。
    snapshot.holder = holder;
    snapshot.unreadable = false;
    return snapshot;
  } catch {
    return snapshot;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function isReclaimable(snapshot, staleMs) {
  if (!snapshot || snapshot.unsafe) return false;

  if (snapshot.unreadable) {
    return Boolean(
      snapshot.entry &&
      Number.isFinite(snapshot.entry.mtimeMs) &&
      Date.now() - snapshot.entry.mtimeMs >= UNREADABLE_GRACE_MS
    );
  }

  const holder = snapshot.holder;
  if (
    holder.hostname == null ||
    holder.hostname === "" ||
    (typeof holder.hostname === "string" &&
      holder.hostname.toLowerCase() === HOSTNAME.toLowerCase())
  ) {
    // 同机永远以 PID 存活性为准，不以心跳时间抢占活进程。
    return pidState(holder.pid) === "dead";
  }

  if (typeof holder.hostname !== "string") return false;

  const heartbeat = Date.parse(holder.heartbeatAt);
  return Number.isFinite(heartbeat) && Date.now() - heartbeat > staleMs;
}

function inspectMigrationLock(options = {}) {
  const file = path.join(bootstrapFor(options), LOCK_FILE);
  const snapshot = readSnapshot(file);
  const staleMs = positiveInterval(options.staleMs, DEFAULT_STALE_MS);

  return {
    locked: Boolean(snapshot),
    stale: isReclaimable(snapshot, staleMs),
    holder: snapshot && snapshot.holder ? { ...snapshot.holder } : null,
  };
}

function lockedResult(snapshot) {
  return {
    ok: false,
    code: "MIGRATION_LOCKED",
    holder: snapshot && snapshot.holder ? { ...snapshot.holder } : null,
    stale: false,
  };
}

function sameSnapshot(before, after) {
  if (
    !before ||
    !after ||
    before.unsafe ||
    after.unsafe ||
    before.unreadable !== after.unreadable ||
    !before.entry ||
    !after.entry
  ) {
    return false;
  }

  if (
    before.entry.size !== after.entry.size ||
    before.entry.mtimeMs !== after.entry.mtimeMs ||
    (before.entry.ino && after.entry.ino &&
      (before.entry.dev !== after.entry.dev ||
       before.entry.ino !== after.entry.ino))
  ) {
    return false;
  }

  if (
    before.bytes &&
    after.bytes &&
    !before.bytes.equals(after.bytes)
  ) {
    return false;
  }

  if (before.unreadable) {
    return Boolean(before.bytes) === Boolean(after.bytes);
  }

  return (
    before.holder.pid === after.holder.pid &&
    before.holder.token === after.holder.token &&
    before.holder.heartbeatAt === after.holder.heartbeatAt &&
    before.holder.hostname === after.holder.hostname
  );
}

function restoreTombstone(tombstone, file) {
  // link 是无覆盖发布；不能用无条件 rename 覆盖后来取得的新锁。
  try {
    fs.linkSync(tombstone, file);
    fs.unlinkSync(tombstone);
    return true;
  } catch (error) {
    if (error && error.code === "EEXIST") return false;
  }

  // 某些 Windows 文件系统不支持硬链接。
  try {
    if (location.statOrNull(file, false)) return false;
    fs.renameSync(tombstone, file);
    return true;
  } catch {
    // 无法安全恢复时保留 tombstone，不删除其他进程的记录。
    return false;
  }
}

function reclaimStaleLock(directory, file, snapshot, staleMs) {
  const holder = snapshot.holder;
  const token = holder && typeof holder.token === "string"
    ? holder.token.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128)
    : "unreadable";

  const tombstone = `${file}.stale-${token || "unknown"}-${holder ? holder.pid : 0}-${crypto.randomUUID()}`;

  // 缩小读取、判断和 rename 之间的竞争窗口；rename 后仍须重新核对。
  const current = readSnapshot(file);
  if (!sameSnapshot(snapshot, current) || !isReclaimable(current, staleMs)) {
    return false;
  }

  try {
    fs.renameSync(file, tombstone);
  } catch {
    return false;
  }

  const moved = readSnapshot(tombstone);
  if (!sameSnapshot(current, moved) || !isReclaimable(moved, staleMs)) {
    restoreTombstone(tombstone, file);
    return false;
  }

  appendMigrationAudit(directory, {
    event: "stale-lock-reclaimed",
    holderPid: holder ? holder.pid : null,
    holderToken: holder && typeof holder.token === "string" ? holder.token : null,
    holderHostname: holder ? holder.hostname || null : null,
    purpose: holder ? holder.purpose || null : null,
    migrationId: holder ? holder.migrationId || null : null,
    unreadable: snapshot.unreadable,
  });

  try {
    fs.unlinkSync(tombstone);
    store.syncDirectory(directory);
  } catch {
    // 唯一、已核对的死锁墓碑可以留作诊断，不得因此删除活动锁。
  }

  return true;
}

function createExclusive(file, holder) {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(holder, null, 2)}\n`, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  store.syncDirectory(path.dirname(file));
}

function ownsFile(record) {
  const snapshot = readSnapshot(record.file);
  return Boolean(
    snapshot &&
    !snapshot.unsafe &&
    !snapshot.unreadable &&
    snapshot.holder.token === record.token &&
    snapshot.holder.pid === process.pid
  );
}

function markLost(record) {
  record.lost = true;
  if (record.timer) {
    clearInterval(record.timer);
    record.timer = null;
  }

  if (registry.get(record.file) === record) {
    registry.delete(record.file);
  }
}

function heartbeatRecord(record, force) {
  if (record.lost || record.refs <= 0) return false;

  const currentTime = Date.now();
  if (
    !force &&
    currentTime >= record.lastHeartbeat &&
    currentTime - record.lastHeartbeat < record.heartbeatMs
  ) {
    return true;
  }

  try {
    if (!ownsFile(record)) {
      markLost(record);
      return false;
    }

    const next = {
      ...record.holder,
      heartbeatAt: timestamp(),
    };

    store.writeJsonAtomic(record.file, next);

    if (!ownsFile(record)) {
      markLost(record);
      return false;
    }

    record.holder = next;
    record.lastHeartbeat = currentTime;
    return true;
  } catch {
    markLost(record);
    return false;
  }
}

function makeHandle(record) {
  record.refs++;
  let released = false;

  return {
    ok: true,
    token: record.token,
    get holder() {
      return { ...record.holder };
    },
    get lost() {
      return record.lost;
    },
    heartbeat(force = false) {
      if (released) return false;
      return heartbeatRecord(record, force === true);
    },
    release() {
      if (released) return;
      released = true;
      record.refs--;

      if (record.refs !== 0) return;

      if (record.timer) {
        clearInterval(record.timer);
        record.timer = null;
      }

      if (registry.get(record.file) === record) {
        registry.delete(record.file);
      }

      try {
        if (ownsFile(record)) {
          fs.unlinkSync(record.file);
          store.syncDirectory(path.dirname(record.file));
        }
      } catch {
        // 不掩盖原错误；残留文件由后续 PID 存活性检查处理。
      }
    },
  };
}

function acquireMigrationLock(options = {}) {
  const directory = bootstrapFor(options);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

  const file = path.join(location.realpathNative(directory), LOCK_FILE);
  const existing = registry.get(file);

  if (existing) {
    if (!existing.lost && ownsFile(existing)) {
      return makeHandle(existing);
    }

    markLost(existing);
    return lockedResult(readSnapshot(file));
  }

  const heartbeatMs = positiveInterval(options.heartbeatMs, DEFAULT_HEARTBEAT_MS);
  const staleMs = positiveInterval(options.staleMs, DEFAULT_STALE_MS);
  const startedAt = timestamp();

  const holder = {
    schemaVersion: 1,
    token: crypto.randomUUID(),
    pid: process.pid,
    hostname: HOSTNAME,
    purpose: typeof options.purpose === "string" && options.purpose
      ? options.purpose
      : "migration",
    migrationId: typeof options.migrationId === "string"
      ? options.migrationId
      : null,
    startedAt,
    heartbeatAt: startedAt,
  };

  try {
    createExclusive(file, holder);
  } catch (error) {
    if (!error || error.code !== "EEXIST") throw error;

    const snapshot = readSnapshot(file);

    if (
      !isReclaimable(snapshot, staleMs) ||
      !reclaimStaleLock(directory, file, snapshot, staleMs)
    ) {
      return lockedResult(readSnapshot(file) || snapshot);
    }

    // 回收仅给予重新竞争的机会，不代表已取得锁。
    try {
      createExclusive(file, holder);
    } catch (retryError) {
      if (retryError && retryError.code === "EEXIST") {
        return lockedResult(readSnapshot(file));
      }
      throw retryError;
    }
  }

  const record = {
    file,
    holder,
    token: holder.token,
    heartbeatMs,
    lastHeartbeat: Date.now(),
    refs: 0,
    lost: false,
    timer: null,
  };

  if (!ownsFile(record)) {
    return lockedResult(readSnapshot(file));
  }

  registry.set(file, record);
  const handle = makeHandle(record);

  record.timer = setInterval(() => {
    heartbeatRecord(record, true);
  }, heartbeatMs);

  if (typeof record.timer.unref === "function") record.timer.unref();

  return handle;
}

module.exports = {
  LOCK_FILE,
  acquireMigrationLock,
  inspectMigrationLock,
  appendMigrationAudit,
};
