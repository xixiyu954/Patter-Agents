"use strict";

// Patter 6.2.1 D0 registry — integration merge of branch 5 (async diag,
// _resetForTests) and branch 2 (builtin loading, per-db idempotency, name
// validation). Single copy retained; branch 3/4 duplicates removed.
const ipcModules = new Map();
const diagProviders = new Map();
const installedByDb = new WeakMap();
const installingByDb = new WeakMap();
const installedNoDb = new Set();
let builtinsLoaded = false;

function validateName(name, kind) {
  if (typeof name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(name)) {
    throw new TypeError(kind + " 名称无效");
  }
}

function registerIpcModule(name, installFn) {
  validateName(name, "IPC 模块");
  if (typeof installFn !== "function") throw new TypeError("IPC 模块安装器必须是函数");
  const existing = ipcModules.get(name);
  if (existing && existing !== installFn) throw new Error("IPC 模块重复注册：" + name);
  ipcModules.set(name, installFn);
  return installFn;
}

function registerDiagProvider(name, fn) {
  validateName(name, "诊断提供器");
  if (typeof fn !== "function") throw new TypeError("诊断提供器必须是函数");
  diagProviders.set(name, fn);
  return () => { if (diagProviders.get(name) === fn) diagProviders.delete(name); };
}

function loadBuiltins() {
  if (builtinsLoaded) return;
  builtinsLoaded = true;
  for (const mod of ["./quotaIpc.js", "./titleIpc.js", "./integrationIpc.js"]) {
    try { require(mod); } catch { /* partial tree: degrade */ }
  }
  try {
    const agentIpc = require("./agentIpc.js");
    if (!ipcModules.has("agent")) registerIpcModule("agent", (ctx) => agentIpc.install(ctx));
  } catch { /* degrade */ }
}

function installAll(ctx) {
  if (!ctx || typeof ctx !== "object") throw new TypeError("installAll 缺少上下文");
  loadBuiltins();
  let installed = installedNoDb;
  let installing = new Set();
  if (ctx.db && typeof ctx.db === "object") {
    installed = installedByDb.get(ctx.db);
    if (!installed) { installed = new Set(); installedByDb.set(ctx.db, installed); }
    installing = installingByDb.get(ctx.db);
    if (!installing) { installing = new Set(); installingByDb.set(ctx.db, installing); }
  }
  const pending = [];
  const result = [];
  for (const [name, installFn] of ipcModules) {
    if (installed.has(name) || installing.has(name)) continue;
    installing.add(name);
    try {
      const value = installFn(ctx);
      if (value && typeof value.then === "function") {
        pending.push(Promise.resolve(value).then(
          () => { installing.delete(name); installed.add(name); },
          (error) => { installing.delete(name); throw error; }
        ));
      } else {
        installing.delete(name);
        installed.add(name);
        result.push(name);
      }
    } catch (error) {
      installing.delete(name);
      result.push(name + ":failed:" + (error && error.message ? error.message : String(error)));
      if (typeof ctx.log === "function") {
        try { ctx.log("p621", "模块 " + name + " 安装失败（隔离，不阻塞启动）", error instanceof Error ? error : new Error(String(error))); } catch {}
      }
    }
  }
  if (pending.length) return Promise.all(pending).then(() => result);
  return result;
}

async function collectDiagState() {
  const entries = await Promise.all(
    Array.from(diagProviders, async ([name, fn]) => {
      try { return [name, await fn()]; }
      catch (error) { return [name, { error: error && error.message ? error.message : String(error) }]; }
    })
  );
  return Object.fromEntries(entries);
}

function _resetForTests() {
  ipcModules.clear();
  diagProviders.clear();
  installedNoDb.clear();
  builtinsLoaded = false;
}

module.exports = { registerIpcModule, installAll, registerDiagProvider, collectDiagState, _resetForTests };
