"use strict";

const {
  registerIpcModule,
  registerDiagProvider
} = require("./registry.js");

const {
  getAutoAssemblyService,
  publicPlan
} = require("../services/relay/autoAssemblyService.js");

const REQUEST_CHANNELS = Object.freeze({
  get: "patter:quota:assembly:get",
  apply: "patter:quota:assembly:apply",
  pref: "patter:quota:pref:set",
  summary: "patter:quota:summary:get"
});

const PUSH_CHANNEL =
  "patter:quota:assembly-changed";

const VALID_PREFS = new Set([
  "balanced",
  "cost",
  "latency",
  "priority"
]);

const installedHandlers = new WeakMap();
const installedSubscriptions = new WeakMap();

function isRecord(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return (
    prototype === Object.prototype ||
    prototype === null
  );
}

function requiredString(value, field, maximum) {
  if (typeof value !== "string") {
    throw new TypeError(field + " 必须是字符串");
  }

  const result = value.trim();

  if (
    !result ||
    result.length > maximum ||
    /[\u0000-\u001f\u007f]/.test(result)
  ) {
    throw new TypeError(field + " 无效");
  }

  return result;
}

function validateSelection(value) {
  if (!isRecord(value)) {
    throw new TypeError("额度装配参数必须是对象");
  }

  const allowed = new Set([
    "projectId",
    "modelId",
    "channelPref",
    "seq"
  ]);

  for (const name of Object.keys(value)) {
    if (!allowed.has(name)) {
      throw new TypeError("额度装配包含未允许字段");
    }
  }

  const modelId = requiredString(
    value.modelId,
    "modelId",
    256
  );

  const projectId = value.projectId == null
    ? "default"
    : requiredString(
        value.projectId,
        "projectId",
        256
      );

  const channelPref = value.channelPref == null
    ? "auto"
    : requiredString(
        value.channelPref,
        "channelPref",
        256
      );

  if (
    value.seq !== undefined &&
    (
      !Number.isSafeInteger(value.seq) ||
      value.seq < 0
    )
  ) {
    throw new TypeError("seq 必须是非负安全整数");
  }

  return {
    modelId,
    projectId,
    channelPref
  };
}

function validatePref(value) {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 1 ||
    !Object.prototype.hasOwnProperty.call(value, "pref") ||
    !VALID_PREFS.has(value.pref)
  ) {
    throw new TypeError("调度偏好无效");
  }

  return value.pref;
}

function payloadFromArgs(args) {
  if (args.length >= 2) {
    return args[1];
  }

  return args[0];
}

function createHandler(action) {
  return function quotaHandler(...args) {
    const payload = payloadFromArgs(args);

    return action(payload);
  };
}

function installQuotaIpc(ctx) {
  const db = ctx.db;

  const service = getAutoAssemblyService(
    db,
    ctx.quotaAssemblyOptions || {}
  );

  let installed = installedHandlers.get(db);

  if (!installed) {
    installed = new Set();
    installedHandlers.set(db, installed);
  }

  function register(channel, handler) {
    if (installed.has(channel)) {
      return;
    }

    ctx.handleIpc(channel, handler);

    installed.add(channel);
  }

  register(
    REQUEST_CHANNELS.get,
    createHandler(payload => {
      const selection = validateSelection(payload);
      const plan = service.planAssembly(selection);

      return publicPlan(plan);
    })
  );

  register(
    REQUEST_CHANNELS.apply,
    createHandler(payload => {
      const selection = validateSelection(payload);

      const plan = service.planAssembly(selection);
      const applied = service.applyAssembly(plan);

      return publicPlan(applied);
    })
  );

  register(
    REQUEST_CHANNELS.pref,
    createHandler(payload => {
      const pref = validatePref(payload);

      service.setPref(pref);

      return { ok: true };
    })
  );

  register(
    REQUEST_CHANNELS.summary,
    function quotaSummaryHandler() {
      return service.summary();
    }
  );

  if (!installedSubscriptions.has(db)) {
    const send = typeof ctx.sendToRenderer === "function"
      ? ctx.sendToRenderer.bind(ctx)
      : typeof ctx.send === "function"
        ? ctx.send.bind(ctx)
        : null;

    const unsubscribe = service.subscribe(plan => {
      if (!send) {
        return;
      }

      const result = send(
        PUSH_CHANNEL,
        publicPlan(plan)
      );

      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    });

    installedSubscriptions.set(db, unsubscribe);
  }

  registerDiagProvider("quota", () => service.diagState());

  if (ctx.quotaAssemblyWatch !== false) {
    service.startWatching(
      ctx.quotaAssemblyWatchIntervalMs || 1000
    );
  }
}

registerIpcModule("quota", installQuotaIpc);

module.exports = {
  REQUEST_CHANNELS,
  PUSH_CHANNEL,
  installQuotaIpc,
  validateSelection,
  validatePref
};
