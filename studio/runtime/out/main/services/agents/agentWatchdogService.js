// out/main/services/agents/agentWatchdogService.js
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const schema = require("../../db/p621Schema/40-agent-health.js");
const { safeEvent, safeSnapshot } = require("./agentHealthPrivacy.js");

let singleton = null;

function setAgentWatchdogService(service) {
  singleton = service || null;
  return singleton;
}

function getAgentWatchdogService() {
  return singleton;
}

function invokeObserver(fn, value) {
  if (typeof fn !== "function") return;
  try {
    const output = fn(value);
    if (output && typeof output.then === "function") {
      void Promise.resolve(output).catch(() => undefined);
    }
  } catch {
    // Observers are isolated from the recovery state machine.
  }
}

function dateKey(timestamp) {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, "0");

  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function createAgentWatchdogService(options = {}) {
  const {
    AgentWatchdog
  } = require("../../../stage12/main/ecosystem/agentWatchdog.js");

  const {
    sqlite,
    logDir,
    thresholds = {},
    onEvent,
    onChange,
    onRestart
  } = options;

  const now = typeof options.now === "function" ? options.now : Date.now;

  let insert = null;
  let select = null;
  let directoryReady = false;
  let timer = null;
  let closed = false;
  let loggingErrors = 0;
  let databaseErrors = 0;

  const memory = [];
  const listeners = new Set();
  const eventListeners = new Set();

  function prepareStatements() {
    if (!sqlite || typeof sqlite.prepare !== "function") return;

    try {
      for (const sql of schema.sql) sqlite.exec(sql);

      insert = sqlite.prepare(`
        INSERT INTO agent_health_events (
          timestamp, event, agent_id, agent_name, task_id, run_id,
          generation, step_id, step_name, health_state, last_heartbeat_at,
          last_progress_at, reason, restart_count, recovery_action, failure_type
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      select = sqlite.prepare(`
        SELECT
          timestamp,
          event,
          agent_id AS agentId,
          agent_name AS agentName,
          task_id AS taskId,
          run_id AS runId,
          generation,
          step_id AS stepId,
          step_name AS stepName,
          health_state AS healthState,
          last_heartbeat_at AS lastHeartbeatAt,
          last_progress_at AS lastProgressAt,
          reason,
          restart_count AS restartCount,
          recovery_action AS recoveryAction,
          failure_type AS failureType
        FROM agent_health_events
        ORDER BY id DESC
        LIMIT ?
      `);
    } catch {
      databaseErrors += 1;
      insert = null;
      select = null;
    }
  }

  prepareStatements();

  function changed() {
    if (closed) return;
    invokeObserver(onChange);
    for (const listener of listeners) invokeObserver(listener);
  }

  function persist(raw) {
    if (closed) return;

    const event = safeEvent(raw);

    memory.unshift(event);
    if (memory.length > 500) memory.length = 500;

    if (!insert && sqlite) prepareStatements();

    if (insert) {
      try {
        insert.run(
          event.timestamp,
          event.event,
          event.agentId,
          event.agentName,
          event.taskId,
          event.runId,
          event.generation,
          event.stepId,
          event.stepName,
          event.healthState,
          event.lastHeartbeatAt,
          event.lastProgressAt,
          event.reason,
          event.restartCount,
          event.recoveryAction,
          event.failureType
        );
      } catch {
        databaseErrors += 1;
        insert = null;
        select = null;
      }
    }

    if (typeof logDir === "string" && logDir) {
      try {
        if (!directoryReady) {
          fs.mkdirSync(logDir, { recursive: true, mode: 0o700 });
          directoryReady = true;
        }

        const filename = path.join(
          logDir,
          `agent-watchdog-${dateKey(event.timestamp)}.jsonl`
        );

        fs.appendFileSync(filename, `${JSON.stringify(event)}\n`, {
          encoding: "utf8",
          mode: 0o600
        });
      } catch {
        directoryReady = false;
        loggingErrors += 1;
      }
    }

    invokeObserver(onEvent, { ...event });
    for (const listener of eventListeners) {
      invokeObserver(listener, { ...event });
    }
  }

  const watchdog = new AgentWatchdog({
    heartbeatMs: thresholds.heartbeatMs,
    suspectAfterMs: thresholds.suspectAfterMs,
    frozenAfterMs: thresholds.frozenAfterMs,
    progressStallMs: thresholds.progressStallMs,
    restartWindowMs: thresholds.restartWindowMs,
    maxRestarts: thresholds.maxRestarts,
    backoffMs: thresholds.backoffMs,
    sleep: options.sleep ?? thresholds.sleep,
    now,
    onEvent: persist,
    onChange: changed,
    onRestart: typeof onRestart === "function" ? onRestart : undefined
  });

  function registerRun(runId, meta) {
    if (closed || !meta) return 0;
    return watchdog.register(String(runId), meta);
  }

  function beat(runId, step, generation) {
    if (closed) return false;
    return watchdog.beat(String(runId), step, generation);
  }

  function tick(runId, generation) {
    if (closed) return false;
    return watchdog.tick(String(runId), generation);
  }

  function setWaitingUser(runId, waiting, generation) {
    if (closed) return false;
    return watchdog.setWaitingUser(String(runId), Boolean(waiting), generation);
  }

  function confirmSideEffect(runId, generation) {
    if (closed) return false;
    return watchdog.confirmSideEffect(String(runId), generation);
  }

  function unregisterRun(runId, generation) {
    return watchdog.unregister(String(runId), generation);
  }

  function isCurrent(runId, generation) {
    return !closed && watchdog.isCurrent(String(runId), generation);
  }

  function snapshot() {
    return watchdog.snapshot().map(safeSnapshot);
  }

  function getRun(runId) {
    const entry = watchdog.get(String(runId));
    return entry ? safeSnapshot(entry) : undefined;
  }

  function recentEvents(limit = 30) {
    const n = Number.isFinite(Number(limit))
      ? Math.max(0, Math.min(500, Math.trunc(Number(limit))))
      : 30;

    if (!n) return [];

    if (select) {
      try {
        return select.all(n).map(safeEvent);
      } catch {
        databaseErrors += 1;
        select = null;
      }
    }

    return memory.slice(0, n).map((event) => ({ ...event }));
  }

  async function evaluate() {
    if (closed) return;
    await watchdog.evaluate();
  }

  function start(intervalMs) {
    if (timer || closed) return;

    const interval = Number.isFinite(intervalMs) && intervalMs > 0
      ? Math.max(10, Math.trunc(intervalMs))
      : Math.max(100, Math.min(1_000, watchdog.heartbeatMs));

    timer = setInterval(() => {
      void evaluate().catch(() => undefined);
    }, interval);

    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function subscribeEvents(listener) {
    if (typeof listener !== "function") return () => {};
    eventListeners.add(listener);
    return () => eventListeners.delete(listener);
  }

  function diagnostics() {
    return {
      activeRuns: watchdog.snapshot().length,
      timerRunning: Boolean(timer),
      databaseAvailable: Boolean(insert && select),
      databaseErrors,
      loggingErrors,
      heartbeatMs: watchdog.heartbeatMs,
      suspectAfterMs: watchdog.suspectAfterMs,
      frozenAfterMs: watchdog.frozenAfterMs,
      progressStallMs: watchdog.progressStallMs,
      restartWindowMs: watchdog.restartWindowMs,
      maxRestarts: watchdog.maxRestarts
    };
  }

  function dispose() {
    stop();
    closed = true;

    for (const entry of watchdog.snapshot()) {
      watchdog.unregister(entry.runId, entry.generation);
    }

    listeners.clear();
    eventListeners.clear();

    if (singleton === service) singleton = null;
  }

  const service = {
    registerRun,
    unregisterRun,
    beat,
    tick,
    setWaitingUser,
    confirmSideEffect,
    isCurrent,
    getRun,
    evaluate,
    snapshot,
    recentEvents,
    start,
    stop,
    subscribe,
    subscribeEvents,
    diagnostics,
    dispose,
    heartbeatMs: watchdog.heartbeatMs
  };

  return service;
}

module.exports = {
  createAgentWatchdogService,
  getAgentWatchdogService,
  setAgentWatchdogService
};
