"use strict";

const path = require("node:path");
const registry = require("./registry.js");
const store = require("../bootstrap/dataBootstrapStore621.js");
const location = require("../bootstrap/dataLocation621.js");
const migration = require("../bootstrap/dataMigration621.js");

const CHANNELS = Object.freeze({
  getInfo: "patter:datadir:get-info",
  preflight: "patter:datadir:preflight",
  migrate: "patter:datadir:migrate",
  choose: "patter:datadir:choose",
  open: "patter:datadir:open",
});

let installedContext = null;

function log(ctx, level, message, details) {
  try {
    if (typeof ctx.log === "function") {
      ctx.log(message, details);
    } else if (ctx.log && typeof ctx.log[level] === "function") {
      ctx.log[level](message, details);
    }
  } catch {}
}

function ipcError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function payloadFrom(args) {
  // Accept both handleIpc(channel, payloadHandler) and Electron's
  // ipcMain.handle(channel, (event, payload) => ...).
  return args.length >= 2 ? args[1] : args[0];
}

function targetFrom(payload) {
  const targetDir = typeof payload === "string"
    ? payload
    : payload && payload.targetDir;

  if (typeof targetDir !== "string" || !targetDir.trim()) {
    throw ipcError("TARGET_REQUIRED", "请选择目标数据目录");
  }

  return location.absolutePath(targetDir, "目标目录");
}

function openKindFrom(payload) {
  if (payload === "program" || payload === "data") return payload;

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const keys = Object.keys(payload);

    if (
      keys.length === 1 &&
      (keys[0] === "kind" || keys[0] === "target" || keys[0] === "which") &&
      (payload[keys[0]] === "program" || payload[keys[0]] === "data")
    ) {
      return payload[keys[0]];
    }
  }

  throw ipcError(
    "INVALID_OPEN_KIND",
    "只允许打开程序目录或当前数据目录，不接受自定义路径"
  );
}

async function readInfo(ctx) {
  if (!ctx || typeof ctx.getDataLocationInfo !== "function") {
    throw ipcError("LOCATION_NOT_READY", "数据目录服务尚未就绪");
  }

  const raw = await ctx.getDataLocationInfo();

  if (!raw || typeof raw !== "object") {
    throw ipcError("LOCATION_NOT_READY", "未取得当前数据目录信息");
  }

  return location.getDataLocationInfo(raw);
}

function migrationOptions(ctx, info, targetDir) {
  const sourceDir =
    info.realUserDataDir ||
    info.effectiveUserDataDir ||
    info.userDataDir;

  const bootstrapDir =
    info.bootstrapDir ||
    ctx.bootstrapDir ||
    store.bootstrapDirFor();

  const programDir =
    info.programDir ||
    ctx.programDir ||
    path.dirname(process.execPath);

  return {
    sourceDir,
    targetDir,
    bootstrapDir,
    programDir,
    log: ctx.log,
  };
}

function assertMigrationAllowed(info) {
  if (info.source === "environment") {
    throw ipcError(
      "ENVIRONMENT_OVERRIDE",
      "当前数据目录由环境变量 PATTER_USER_DATA_DIR 指定。请先移除该环境变量并重启，再进行目录迁移。"
    );
  }

  if (info.source === "isolated") {
    throw ipcError(
      "ISOLATED_PROFILE",
      "当前为隔离运行环境，不能修改正式数据目录指针。"
    );
  }

  if (info.available === false) {
    throw ipcError("LOCATION_UNAVAILABLE", "当前数据目录不可用，无法安全迁移");
  }
}

async function recordAuditIfAvailable(ctx, transaction) {
  if (!transaction || !transaction.migrationId || typeof ctx.getDb !== "function") {
    return;
  }

  try {
    const db = await ctx.getDb();

    if (!db) return;

    if (typeof db.recordMigrationAudit === "function") {
      await db.recordMigrationAudit(transaction);
      return;
    }

    const sqlite = typeof db.prepare === "function"
      ? db
      : db.sqlite && typeof db.sqlite.prepare === "function"
        ? db.sqlite
        : null;

    if (sqlite) migration.recordMigrationAudit(sqlite, transaction);
  } catch (error) {
    log(ctx, "warn", "迁移审计记录写入失败，bootstrap 事务仍有效", {
      migrationId: transaction.migrationId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

async function provideDataDiag() {
  if (!installedContext) {
    throw ipcError("DATADIR_NOT_INSTALLED", "数据目录 IPC 尚未安装");
  }

  return readInfo(installedContext);
}

async function provideUpdateDiag() {
  const ctx = installedContext;

  if (!ctx || typeof ctx.getAutoUpdateService !== "function") {
    throw ipcError("UPDATER_NOT_READY", "更新服务尚未就绪");
  }

  const service = await ctx.getAutoUpdateService();

  if (!service || typeof service.getState !== "function") {
    throw ipcError("UPDATER_NOT_READY", "更新服务尚未就绪");
  }

  const state = service.getState();

  // Feed URLs can contain private deployment information. Diagnostics only
  // need the version decision and generation, not the deployment URL.
  return {
    channel: state.channel,
    currentVersion: state.currentVersion,
    offeredVersion: state.offeredVersion ?? state.availableVersion ?? null,
    availableVersion: state.availableVersion ?? null,
    downloadedVersion: state.downloadedVersion ?? null,
    generation: state.generation ?? 0,
    phase: state.phase,
    eligible: state.eligible === true,
    reason: state.reason ?? null,
    checkedAt: state.checkedAt ?? null,
    isPackaged: Boolean(state.isPackaged),
    isPreview: Boolean(state.isPreview),
  };
}

function installDatadir(ctx) {
  if (!ctx || typeof ctx.handleIpc !== "function") {
    throw new TypeError("installDatadir requires ctx.handleIpc");
  }

  installedContext = ctx;
  let migrationInProgress = false;

  ctx.handleIpc(CHANNELS.getInfo, async () => readInfo(ctx));

  ctx.handleIpc(CHANNELS.preflight, async (...args) => {
    const info = await readInfo(ctx);
    const targetDir = targetFrom(payloadFrom(args));

    if (info.available === false) {
      return {
        ok: false,
        code: "LOCATION_UNAVAILABLE",
        reason: "当前数据目录不可用，无法进行迁移预检",
        message: "当前数据目录不可用，无法进行迁移预检",
        samePhysical: false,
        samePhysicalDirectory: false,
      };
    }

    return migration.preflightMigration(migrationOptions(ctx, info, targetDir));
  });

  ctx.handleIpc(CHANNELS.choose, async () => {
    if (typeof ctx.showOpenDialog !== "function") {
      throw ipcError("DIALOG_UNAVAILABLE", "目录选择器不可用");
    }

    const info = await readInfo(ctx);

    const selected = await ctx.showOpenDialog({
      title: "选择新的 Patter 数据目录",
      defaultPath: info.pendingTargetDir || info.realUserDataDir,
      properties: ["openDirectory", "createDirectory"],
    });

    if (
      !selected ||
      selected.canceled ||
      !Array.isArray(selected.filePaths) ||
      !selected.filePaths.length
    ) {
      return { canceled: true, targetDir: null };
    }

    return {
      canceled: false,
      targetDir: location.absolutePath(selected.filePaths[0], "选择的目录"),
    };
  });

  ctx.handleIpc(CHANNELS.open, async (...args) => {
    const kind = openKindFrom(payloadFrom(args));

    if (typeof ctx.shellOpenPath !== "function") {
      throw ipcError("SHELL_UNAVAILABLE", "系统目录打开服务不可用");
    }

    const info = await readInfo(ctx);

    const trustedDirectory = kind === "program"
      ? info.programDir
      : info.realUserDataDir || info.effectiveUserDataDir || info.userDataDir;

    // No renderer-supplied filesystem path is ever passed to shellOpenPath.
    const directory = location.absolutePath(trustedDirectory, "当前目录");
    const errorMessage = await ctx.shellOpenPath(directory);

    if (typeof errorMessage === "string" && errorMessage) {
      throw ipcError("OPEN_FAILED", `打开目录失败：${errorMessage}`);
    }

    return { ok: true, kind };
  });

  ctx.handleIpc(CHANNELS.migrate, async (...args) => {
    if (migrationInProgress) {
      throw ipcError("MIGRATION_BUSY", "迁移请求正在处理中，请勿重复提交");
    }

    migrationInProgress = true;
    let restartAccepted = false;

    try {
      const info = await readInfo(ctx);
      assertMigrationAllowed(info);

      const targetDir = targetFrom(payloadFrom(args));
      const options = migrationOptions(ctx, info, targetDir);
      const preflight = migration.preflightMigration(options);

      if (!preflight.ok) {
        throw ipcError(preflight.code, preflight.reason);
      }

      if (preflight.samePhysical) {
        return await migration.executeMigration(options);
      }

      // An exe configuration has higher precedence than location.json. Only
      // its configured destination can become effective while it remains set.
      if (
        info.source === "exe_config" &&
        info.configuredUserDataDir &&
        !location.samePath(
          location.canonicalPath(info.configuredUserDataDir),
          preflight.targetRealPath
        )
      ) {
        throw ipcError(
          "EXE_CONFIG_OVERRIDE",
          "程序目录中的 patter-data.json 已指定数据目录。请先修改或移除该配置，再迁移到其他位置。"
        );
      }

      if (typeof ctx.requestMigrationRestart !== "function") {
        throw ipcError("RESTART_UNAVAILABLE", "当前运行环境无法请求离线迁移重启");
      }

      const planned = migration.planMigration(options);

      await recordAuditIfAvailable(ctx, planned);

      try {
        const accepted = await ctx.requestMigrationRestart(targetDir);

        if (accepted === false || (accepted && accepted.ok === false)) {
          throw ipcError(
            "RESTART_REJECTED",
            accepted && accepted.message
              ? accepted.message
              : "应用未接受迁移重启请求"
          );
        }

        restartAccepted = true;
      } catch (error) {
        migration.cancelPlannedMigration({
          bootstrapDir: options.bootstrapDir,
          migrationId: planned.migrationId,
          failureCode: "RESTART_FAILED",
          message: error instanceof Error ? error.message : String(error),
        });

        const rolledBack = store.readMigration(options.bootstrapDir);
        await recordAuditIfAvailable(ctx, rolledBack);

        throw error;
      }

      log(ctx, "info", "已请求数据目录迁移重启", {
        migrationId: planned.migrationId,
        targetDir,
      });

      return { state: "planned", restarting: true };
    } finally {
      // Once accepted the app is shutting down. Keep duplicate requests out.
      if (!restartAccepted) migrationInProgress = false;
    }
  });
}

function registerDatadirModule() {
  registry.registerIpcModule("datadir", installDatadir);
  registry.registerDiagProvider("data", provideDataDiag);
  registry.registerDiagProvider("update", provideUpdateDiag);
}

module.exports = {
  CHANNELS,
  registerDatadirModule,
  installDatadir,
};
