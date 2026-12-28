// out/main/services/agents/agentRuntimeHooks.js
"use strict";

const {
  getAgentWatchdogService
} = require("./agentWatchdogService.js");

const {
  normalizeAgentId
} = require("./agentReadiness.js");

function ignoreFailure(fn) {
  try {
    const value = fn();
    if (value && typeof value.then === "function") {
      void Promise.resolve(value).catch(() => undefined);
    }
    return value;
  } catch {
    return undefined;
  }
}

function createAgentRuntimeHooks(options) {
  const {
    service,
    readiness,
    restartAgent,
    isWorkerAlive
  } = options;

  const local = new Map();
  const fleet = new Map();
  const signals = new WeakMap();

  function stopHeartbeat(ticket) {
    if (ticket.timer) clearInterval(ticket.timer);
    ticket.timer = null;
  }

  function current(ticket) {
    if (!ticket || ticket.ended || ticket.expired) return false;
    if (!ticket.generation) return true;
    return service.isCurrent(ticket.runId, ticket.generation);
  }

  function startHeartbeat(ticket, probe) {
    if (ticket.timer || !ticket.generation || typeof probe !== "function") {
      return;
    }

    let checking = false;

    ticket.timer = setInterval(() => {
      if (!current(ticket)) {
        stopHeartbeat(ticket);
        return;
      }

      if (checking) return;
      checking = true;

      void Promise.resolve()
        .then(() => probe())
        .then((alive) => {
          if (alive === true && current(ticket)) {
            service.tick(ticket.runId, ticket.generation);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          checking = false;
        });
    }, service.heartbeatMs);

    if (typeof ticket.timer.unref === "function") ticket.timer.unref();
  }

  function createTicket(runId, agentId, taskId, context) {
    return {
      runId,
      agentId,
      taskId,
      context,
      generation: 0,
      ended: false,
      expired: false,
      waiting: false,
      lastStep: null,
      controller: null,
      timer: null,
      checked: false
    };
  }

  function restartFor(ticket, specificRestart) {
    const handler = typeof specificRestart === "function"
      ? specificRestart
      : typeof restartAgent === "function"
        ? restartAgent
        : null;

    if (!handler) return undefined;

    return async (entry) => {
      if (!entry.isCurrent()) return false;

      const generation = entry.generation;

      // The replacement instance receives a generation-scoped lease.
      // An old controller cannot unregister or heartbeat the new instance.
      const lease = {
        tick: () => service.tick(ticket.runId, generation),
        beat: (step) => service.beat(ticket.runId, step, generation),
        setWaitingUser: (waiting) =>
          service.setWaitingUser(ticket.runId, waiting, generation),
        confirmSideEffect: () =>
          service.confirmSideEffect(ticket.runId, generation),
        unregister: () => service.unregisterRun(ticket.runId, generation),
        isCurrent: () => service.isCurrent(ticket.runId, generation)
      };

      return handler({
        ...entry,
        lease,
        replayAllowed: !entry.needsConfirmation,
        instanceOnly: entry.needsConfirmation
      });
    };
  }

  function registerTicket(ticket, meta) {
    if (ticket.ended || ticket.expired || ticket.generation) return;

    const generation = service.registerRun(ticket.runId, {
      agentId: ticket.agentId,
      agentName: meta.agentName || ticket.agentId,
      taskId: ticket.taskId,
      stepId: meta.stepId,
      stepName: meta.stepName,
      context: ticket.context,
      sideEffectPending: meta.sideEffectPending === true,
      restart: restartFor(ticket, meta.restart)
    });

    if (!generation) return;

    ticket.generation = generation;

    if (ticket.lastStep) {
      service.beat(ticket.runId, ticket.lastStep, generation);
    }

    if (ticket.waiting) {
      service.setWaitingUser(ticket.runId, true, generation);
    }
  }

  function localProbe(ticket) {
    return () => Boolean(
      ticket.controller &&
      !ticket.controller.signal.aborted &&
      !ticket.ended &&
      !ticket.expired
    );
  }

  function beginLocal(run, input = {}, controller) {
    const runId = typeof run === "string" ? run : run?.id;
    if (!runId) return undefined;

    const id = String(runId);
    let ticket = local.get(id);

    if (ticket && (ticket.ended || ticket.expired)) {
      return ticket;
    }

    if (!ticket) {
      const executor = typeof input.executor === "string"
        ? input.executor
        : "native";

      const agentId = [
        "native",
        "codex",
        "codex_cli",
        "claude",
        "claude-code",
        "claude_cli",
        "antigravity",
        "gemini"
      ].includes(executor)
        ? normalizeAgentId(executor)
        : "native";

      ticket = createTicket(
        id,
        agentId,
        String(input.taskId ?? run?.taskId ?? input.conversationId ?? id),
        {
          runId: id,
          conversationId: input.conversationId ?? run?.conversationId,
          executor,
          checkpoint: input.checkpoint ?? run?.checkpoint
        }
      );

      local.set(id, ticket);
    }

    if (controller?.signal) {
      ticket.controller = controller;
      signals.set(controller.signal, ticket);
    }

    const owned = ticket;

    if (!owned.checked) {
      owned.checked = true;

      void Promise.resolve()
        .then(() => readiness.check(owned.agentId, {
          modelId: input.modelId,
          projectId: input.projectId
        }))
        .then((state) => {
          if (
            !state?.schedulable ||
            owned.ended ||
            owned.expired ||
            local.get(id) !== owned
          ) return;

          registerTicket(owned, {
            agentName: state.agentName,
            stepId: "run",
            stepName: "任务启动",
            restart: input.restartAgent
          });

          if (owned.controller) {
            startHeartbeat(owned, localProbe(owned));
          }
        })
        .catch(() => undefined);
    } else if (owned.controller && owned.generation) {
      startHeartbeat(owned, localProbe(owned));
    }

    return owned;
  }

  function findLocal(reference) {
    if (!reference) return undefined;

    if (typeof reference === "string") return local.get(reference);

    if (typeof reference === "object") {
      if (signals.has(reference)) return signals.get(reference);
      if (reference.signal && signals.has(reference.signal)) {
        return signals.get(reference.signal);
      }
      if (reference.runId && local.get(reference.runId) === reference) {
        return reference;
      }
      if (reference.id) return local.get(String(reference.id));
    }

    return undefined;
  }

  function progress(reference, step) {
    const ticket = findLocal(reference);
    if (!ticket || ticket.ended || ticket.expired) return false;

    if (step && Object.prototype.hasOwnProperty.call(step, "context")) {
      ticket.context = step.context;
    }

    ticket.lastStep = step;

    return ticket.generation
      ? service.beat(ticket.runId, step, ticket.generation)
      : true;
  }

  function heartbeat(reference) {
    const ticket = findLocal(reference);
    if (!ticket || !ticket.generation || !current(ticket)) return false;
    return service.tick(ticket.runId, ticket.generation);
  }

  function waiting(reference, value) {
    const ticket = findLocal(reference);
    if (!ticket || ticket.ended || ticket.expired) return false;

    ticket.waiting = value === true;

    return ticket.generation
      ? service.setWaitingUser(ticket.runId, ticket.waiting, ticket.generation)
      : true;
  }

  function beginTool(reference) {
    return progress(reference, {
      stepId: "tool",
      stepName: "工具执行中",
      // Conservative default until a definitive tool result arrives.
      sideEffectPending: true
    });
  }

  function endTool(reference, completed) {
    return progress(reference, {
      stepId: "tool",
      stepName: "工具执行结束",
      sideEffectPending: completed !== true
    });
  }

  function finishLocal(reference) {
    const ticket = findLocal(reference);
    if (!ticket || ticket.ended) return false;

    ticket.ended = true;
    stopHeartbeat(ticket);

    if (ticket.controller?.signal) {
      signals.delete(ticket.controller.signal);
    }

    if (local.get(ticket.runId) === ticket) {
      local.delete(ticket.runId);
    }

    // A retired generation cannot remove its replacement or quarantine.
    if (ticket.expired || !ticket.generation) return false;
    return service.unregisterRun(ticket.runId, ticket.generation);
  }

  function acceptResult(reference) {
    const ticket = findLocal(reference);
    if (!ticket) return true;
    return current(ticket);
  }

  function invalidate(event) {
    if (event.event !== "frozen") return;

    const ticket = local.get(event.runId) ?? fleet.get(event.runId);

    if (
      !ticket ||
      ticket.generation !== event.generation ||
      ticket.expired
    ) return;

    ticket.expired = true;
    stopHeartbeat(ticket);

    if (ticket.controller && !ticket.controller.signal.aborted) {
      ignoreFailure(() => {
        const failure = Object.assign(new Error("watchdog_timeout"), {
          code: "watchdog_timeout",
          failureType: "watchdog_timeout"
        });
        ticket.controller.abort(failure);
      });
    }
  }

  const unsubscribe = service.subscribeEvents(invalidate);

  const fleetHooks = {
    async checkReady(engine, modelId) {
      const id = normalizeAgentId(engine);
      const state = await readiness.check(id, { modelId });

      const quarantined = service.snapshot().some((entry) =>
        entry.agentId === id && entry.health === "quarantined"
      );

      if (quarantined) {
        return {
          ...state,
          schedulable: false,
          config: "misconfigured",
          missing: [
            ...state.missing,
            { id: "quarantine", kind: "setting", label: "检查已隔离实例" }
          ]
        };
      }

      return state;
    },

    onWorkerStart(entry) {
      if (fleet.has(entry.runId)) return;

      const ticket = createTicket(
        entry.runId,
        normalizeAgentId(entry.engine),
        entry.workerId,
        {
          workerId: entry.workerId,
          engine: entry.engine,
          modelId: entry.modelId
        }
      );

      fleet.set(entry.runId, ticket);

      registerTicket(ticket, {
        agentName: ticket.agentId,
        stepId: "worker",
        stepName: "舰队执行"
      });

      // No synthetic heartbeat for an unobservable remote worker.
      if (typeof isWorkerAlive === "function") {
        startHeartbeat(ticket, () => isWorkerAlive(entry));
      }
    },

    onWorkerProgress(entry) {
      const ticket = fleet.get(entry.runId);

      if (!ticket || !ticket.generation || !current(ticket)) return;

      if (entry.heartbeatOnly) {
        service.tick(ticket.runId, ticket.generation);
      } else {
        service.beat(ticket.runId, {
          stepId: "worker",
          stepName: "舰队进度"
        }, ticket.generation);
      }
    },

    onWorkerEnd(entry) {
      const ticket = fleet.get(entry.runId);
      if (!ticket) return;

      ticket.ended = true;
      stopHeartbeat(ticket);
      fleet.delete(entry.runId);

      if (!ticket.expired && ticket.generation) {
        service.unregisterRun(ticket.runId, ticket.generation);
      }
    },

    isCurrent(entry) {
      const ticket = fleet.get(entry.runId);
      return !ticket || current(ticket);
    }
  };

  function dispose() {
    unsubscribe();

    for (const ticket of [...local.values(), ...fleet.values()]) {
      stopHeartbeat(ticket);
      if (!ticket.expired && ticket.generation) {
        service.unregisterRun(ticket.runId, ticket.generation);
      }
      ticket.ended = true;
    }

    local.clear();
    fleet.clear();
  }

  return {
    beginLocal,
    finishLocal,
    progress,
    heartbeat,
    waiting,
    beginTool,
    endTool,
    acceptResult,
    fleet: fleetHooks,
    dispose
  };
}

function runtimeHook(method, ...args) {
  try {
    const service = getAgentWatchdogService();
    const hooks = service?.runtimeHooks;
    const fn = hooks?.[method];
    if (typeof fn !== "function") return undefined;
    return fn.apply(hooks, args);
  } catch {
    return undefined;
  }
}

module.exports = {
  createAgentRuntimeHooks,
  runtimeHook
};
