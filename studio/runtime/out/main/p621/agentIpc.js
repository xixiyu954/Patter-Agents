// out/main/p621/agentIpc.js
"use strict";

const path = require("node:path");
const { registerDiagProvider } = require("./registry.js");

const {
  createAgentReadiness
} = require("../services/agents/agentReadiness.js");

const {
  createAgentWatchdogService,
  setAgentWatchdogService,
  getAgentWatchdogService
} = require("../services/agents/agentWatchdogService.js");

const {
  createAgentRuntimeHooks
} = require("../services/agents/agentRuntimeHooks.js");

const {
  createLoopLagMonitor
} = require("../services/agents/loopLagMonitor.js");

const CHANNELS = Object.freeze({
  get: "patter:agent:health:get",
  quickConfig: "patter:agent:quick-config",
  changed: "patter:agent:health-changed"
});

const installed = new WeakMap();

const HEALTH_PRIORITY = Object.freeze({
  idle: 0,
  running: 1,
  waiting_user: 2,
  restarting: 3,
  stalled: 4,
  quarantined: 5
});

function method(owner, name) {
  if (!owner || typeof owner[name] !== "function") return undefined;
  return owner[name].bind(owner);
}

function pickMethod(candidates) {
  for (const [owner, name] of candidates) {
    const fn = method(owner, name);
    if (fn) return fn;
  }
  return undefined;
}

function compareHealth(left, right) {
  return (HEALTH_PRIORITY[left] ?? 0) - (HEALTH_PRIORITY[right] ?? 0);
}

function mergeAgents(configured, runs) {
  const all = new Map();

  for (const entry of configured) {
    all.set(entry.agentId, {
      ...entry,
      missing: entry.missing.map((missing) => ({ ...missing })),
      health: "idle",
      activeRuns: 0,
      restartCount: 0,
      needsConfirmation: false
    });
  }

  for (const run of runs) {
    let agent = all.get(run.agentId);

    if (!agent) {
      agent = {
        agentId: run.agentId,
        agentName: run.agentName,
        config: "misconfigured",
        health: "idle",
        missing: [
          {
            id: "configuration",
            kind: "setting",
            label: "检查智能体配置来源"
          }
        ],
        schedulable: false,
        activeRuns: 0,
        restartCount: 0,
        needsConfirmation: false
      };
      all.set(run.agentId, agent);
    }

    agent.activeRuns += 1;
    agent.restartCount += run.restartCount;
    agent.needsConfirmation =
      agent.needsConfirmation || run.needsConfirmation;

    if (compareHealth(run.health, agent.health) > 0) {
      agent.health = run.health;
    }

    if (run.health === "quarantined") {
      agent.schedulable = false;
    }
  }

  return Array.from(all.values());
}

function push(ctx, payload) {
  try {
    if (typeof ctx.sendToRenderer === "function") {
      const output = ctx.sendToRenderer(CHANNELS.changed, payload);
      if (output && typeof output.then === "function") {
        void Promise.resolve(output).catch(() => undefined);
      }
      return;
    }

    const win = typeof ctx.getWindow === "function"
      ? ctx.getWindow()
      : undefined;

    if (
      !win ||
      win.isDestroyed?.() ||
      !win.webContents ||
      win.webContents.isDestroyed?.()
    ) return;

    win.webContents.send(CHANNELS.changed, payload);
  } catch {
    // The window may have been destroyed during shutdown.
  }
}

function install(ctx) {
  if (!ctx?.ipcMain || typeof ctx.ipcMain.handle !== "function") {
    throw new TypeError("agentIpc.install requires ipcMain.handle");
  }

  const previous = installed.get(ctx.ipcMain);
  if (previous) return previous;

  const externalManager =
    ctx.externalAgentManager ??
    ctx.externalAgents ??
    ctx.services?.externalAgentManager;

  let assembly =
    ctx.assembly ??
    ctx.assemblyService ??
    ctx.services?.assembly;

  // Branch ② integration: if ctx did not inject the assembly service but
  // branch ② has landed its module, load it so readiness truly calls
  // planAssembly; absence keeps the understandable local-evidence degrade.
  if (!assembly && typeof ctx.planAssembly !== "function") {
    try {
      assembly = require("../services/relay/autoAssemblyService.js");
    } catch { assembly = undefined; }
  }

  const readiness = createAgentReadiness({
    db: ctx.db,
    planAssembly: pickMethod([
      [ctx, "planAssembly"],
      [assembly, "planAssembly"]
    ]),
    applyAssembly: pickMethod([
      [ctx, "applyAssembly"],
      [assembly, "applyAssembly"]
    ]),
    listExternalAgents: pickMethod([
      [ctx, "listExternalAgents"],
      [externalManager, "listExternalAgents"],
      [externalManager, "listAgents"],
      [externalManager, "list"]
    ])
  });

  const service = createAgentWatchdogService({
    sqlite: ctx.sqlite ?? ctx.db?.db,
    logDir: ctx.userDataPath
      ? path.join(ctx.userDataPath, "logs")
      : undefined,
    now: ctx.now,
    thresholds: ctx.watchdogThresholds,
    onEvent: ctx.onAgentHealthEvent
  });

  const hooks = createAgentRuntimeHooks({
    service,
    readiness,
    restartAgent: pickMethod([
      [ctx, "restartAgentInstance"],
      [ctx, "restartAgent"],
      [externalManager, "restartAgentInstance"]
    ]),
    isWorkerAlive: pickMethod([
      [ctx, "isWorkerAlive"],
      [externalManager, "isWorkerAlive"]
    ])
  });

  service.runtimeHooks = hooks;
  service.readiness = readiness;

  const monitor = createLoopLagMonitor({
    ...(ctx.loopLagOptions || {}),
    onLag: ctx.onMainLoopLag
  });

  let disposed = false;
  let pushTimer = null;
  let revision = 0;
  let fleetBinding = null;

  function notify() {
    if (disposed || pushTimer) return;

    pushTimer = setTimeout(() => {
      pushTimer = null;
      if (disposed) return;

      revision += 1;
      push(ctx, {
        revision,
        runs: service.snapshot(),
        recentEvents: typeof service.recentEvents === "function" ? service.recentEvents(5) : []
      });
    }, 150);

    if (typeof pushTimer.unref === "function") pushTimer.unref();
  }

  const unsubscribe = service.subscribe(notify);

  async function healthGet(_event, request = {}) {
    const selection = {
      ...(typeof request?.projectId === "string"
        ? { projectId: request.projectId }
        : {}),
      ...(typeof request?.modelId === "string"
        ? { modelId: request.modelId }
        : {})
    };

    const configured = await readiness.checkAll(selection);
    const runs = service.snapshot();

    return {
      agents: mergeAgents(configured, runs),
      runs,
      recentEvents: service.recentEvents(30)
    };
  }

  async function quickConfig(_event, request) {
    const id = typeof request === "string"
      ? request
      : request?.agentId;

    if (typeof id !== "string" || !id || id.length > 192) {
      throw new TypeError("Invalid agentId");
    }

    const result = await readiness.quickConfig(id, {
      modelId: typeof request?.modelId === "string"
        ? request.modelId
        : undefined,
      projectId: typeof request?.projectId === "string"
        ? request.projectId
        : undefined,
      autoApply: request?.autoApply === true
    });

    notify();
    return result;
  }

  const unregisterDiag = registerDiagProvider("agent", async () => {
    const state = await healthGet(null, {});

    return {
      agents: state.agents,
      runs: state.runs,
      recentEvents: state.recentEvents.slice(0, 20),
      watchdog: service.diagnostics(),
      loopLag: monitor.snapshot()
    };
  });

  let getRegistered = false;
  let quickRegistered = false;

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = null;

    unsubscribe();
    unregisterDiag();

    try {
      if (getRegistered) ctx.ipcMain.removeHandler?.(CHANNELS.get);
      if (quickRegistered) ctx.ipcMain.removeHandler?.(CHANNELS.quickConfig);
    } catch {
      // IPC may already be unavailable.
    }

    if (getAgentWatchdogService() === service) {
      try {
        fleetBinding?.setDefaultFleetWatchdog?.(undefined);
      } catch {
        // Core runtime may already be unloading.
      }
      setAgentWatchdogService(null);
    }

    monitor.stop();
    hooks.dispose();
    service.dispose();
    installed.delete(ctx.ipcMain);
  }

  try {
    ctx.ipcMain.handle(CHANNELS.get, healthGet);
    getRegistered = true;

    ctx.ipcMain.handle(CHANNELS.quickConfig, quickConfig);
    quickRegistered = true;

    setAgentWatchdogService(service);

    try {
      fleetBinding = require("../../stage12/main/ecosystem/agentFleetWatchdog.js");
      fleetBinding.setDefaultFleetWatchdog(hooks.fleet);
    } catch {
      // A separately built core may not yet contain the optional fleet bridge.
    }

    service.start(ctx.watchdogEvaluationIntervalMs);

    if (ctx.enableLoopLagMonitor !== false) {
      monitor.start();
    }

    const api = {
      readiness,
      watchdog: service,
      monitor,
      hooks,
      healthGet,
      quickConfig,
      dispose
    };

    installed.set(ctx.ipcMain, api);

    if (typeof ctx.app?.once === "function") {
      ctx.app.once("before-quit", dispose);
    }

    return api;
  } catch (error) {
    dispose();
    throw error;
  }
}

module.exports = { install, CHANNELS };
