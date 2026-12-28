"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const LOCATION_FILE = "location.json";
const MIGRATION_FILE = "migration.json";

function bootstrapDirFor(
  env = process.env,
  platform = process.platform,
  homeDir = os.homedir()
) {
  const override = env && env.PATTER_BOOTSTRAP_DIR;

  if (typeof override === "string" && override.trim()) {
    const value = override.trim();
    if (platform === "win32" && path.win32.isAbsolute(value)) {
      return path.win32.normalize(value);
    }
    return path.resolve(value);
  }

  if (platform === "win32") {
    const localAppData =
      typeof env.LOCALAPPDATA === "string" && env.LOCALAPPDATA.trim()
        ? env.LOCALAPPDATA.trim()
        : path.win32.join(homeDir, "AppData", "Local");

    return path.win32.join(localAppData, "Patter-Bootstrap");
  }

  return path.join(homeDir, ".local", "share", "Patter-Bootstrap");
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function lstatOrNull(file) {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

function assertRegularFile(file) {
  const stat = lstatOrNull(file);

  if (stat && (!stat.isFile() || stat.isSymbolicLink())) {
    const error = new Error(`Bootstrap entry is not a regular file: ${file}`);
    error.code = "UNSAFE_BOOTSTRAP_ENTRY";
    throw error;
  }

  return stat;
}

function readJsonObject(file) {
  try {
    if (!assertRegularFile(file)) return null;

    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const value = JSON.parse(text);

    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

function syncDirectory(directory) {
  // Directory fsync is not supported on all Windows/filesystem combinations.
  let fd;
  try {
    fd = fs.openSync(directory, "r");
    fs.fsyncSync(fd);
  } catch {
    // The file itself has already been fsynced before rename.
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function replaceBytesAtomic(file, bytes) {
  const directory = path.dirname(file);
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );

  let fd;
  let created = false;

  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    created = true;
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    assertRegularFile(file);
    fs.renameSync(temporary, file);
    created = false;
    syncDirectory(directory);
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }

    if (created) {
      try {
        fs.unlinkSync(temporary);
      } catch {}
    }
  }
}

function writeJsonAtomic(file, value, options = {}) {
  if (!isObject(value)) {
    throw new TypeError("Bootstrap JSON value must be an object");
  }

  const serialized = JSON.stringify(value, null, 2);
  if (typeof serialized !== "string") {
    throw new TypeError("Bootstrap JSON value is not serializable");
  }

  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

  const existing = assertRegularFile(file);

  // Back up the previous bytes without first removing the live pointer.
  // A crash before the final rename therefore leaves the old pointer usable.
  if (options.backup && existing) {
    const previous = fs.readFileSync(file);
    replaceBytesAtomic(`${file}.bak`, previous);
  }

  replaceBytesAtomic(file, Buffer.from(`${serialized}\n`, "utf8"));
  return value;
}

function readLocation(dir) {
  return readJsonObject(path.join(dir, LOCATION_FILE));
}

function writeLocationAtomic(dir, value) {
  return writeJsonAtomic(path.join(dir, LOCATION_FILE), value, {
    backup: true,
  });
}

function readMigration(dir) {
  return readJsonObject(path.join(dir, MIGRATION_FILE));
}

function writeMigration(dir, value) {
  return writeJsonAtomic(path.join(dir, MIGRATION_FILE), value, {
    backup: true,
  });
}

function removeLocationAtomic(dir) {
  const file = path.join(dir, LOCATION_FILE);

  if (!assertRegularFile(file)) return;

  replaceBytesAtomic(`${file}.bak`, fs.readFileSync(file));
  fs.unlinkSync(file);
  syncDirectory(dir);
}

module.exports = {
  LOCATION_FILE,
  MIGRATION_FILE,
  bootstrapDirFor,
  readLocation,
  writeLocationAtomic,
  readMigration,
  writeMigration,
  writeMigrationAtomic: writeMigration,
  removeLocationAtomic,
  readJsonObject,
  writeJsonAtomic,
  syncDirectory,
};
