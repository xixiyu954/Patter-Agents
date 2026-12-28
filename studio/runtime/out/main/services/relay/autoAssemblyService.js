"use strict";

const { createHash } = require("node:crypto");
const {
  computeSiteUnitPrice,
  blendedUnitCost
} = require("../../../shared/pricingMath.js");

const assignmentSchema = require(
  "../../db/p621Schema/20-route-assignments.js"
);

const POLICIES = new Set([
  "balanced",
  "cost",
  "latency",
  "priority"
]);

const EXCLUDE_REASONS = new Set([
  "model_not_offered",
  "no_key",
  "insufficient_balance",
  "unhealthy",
  "protocol_incompatible"
]);

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const COOLDOWN_MS = 10 * 60 * 1000;
const MIN_BALANCE_USD = 0.1;
const DEFAULT_PROJECT = "default";
const ENABLED_SETTING = "quota_auto_assembly_enabled";
const NANO = 1000000000n;

const sharedServices = new WeakMap();

function normalizeModelId(value) {
  const text = String(value == null ? "" : value)
    .trim()
    .toLowerCase();

  const slash = text.lastIndexOf("/");
  return slash < 0 ? text : text.slice(slash + 1);
}

function selectionOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("装配选择必须是对象");
  }

  const modelId = String(value.modelId == null ? "" : value.modelId).trim();
  const projectId = String(
    value.projectId == null ? DEFAULT_PROJECT : value.projectId
  ).trim() || DEFAULT_PROJECT;

  const channelPref = String(
    value.channelPref == null ? "auto" : value.channelPref
  ).trim() || "auto";

  if (
    !modelId ||
    !normalizeModelId(modelId) ||
    modelId.length > 256 ||
    projectId.length > 256 ||
    channelPref.length > 256 ||
    /[\u0000-\u001f\u007f]/.test(modelId + projectId + channelPref)
  ) {
    throw new TypeError("装配选择包含无效标识");
  }

  return Object.freeze({
    projectId,
    modelId,
    channelPref
  });
}

function selectionKey(sel) {
  return JSON.stringify([sel.projectId, sel.modelId]);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function optionalList(target, method, argument) {
  if (!target || typeof target[method] !== "function") {
    return [];
  }

  const result = argument === undefined
    ? target[method]()
    : target[method](argument);

  if (result && typeof result.then === "function") {
    throw new TypeError(method + " 必须提供同步数据库接口");
  }

  return asArray(result);
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function finiteNumber(value, fallback = null) {
  if (!hasValue(value)) {
    return fallback;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function timestampMs(value) {
  if (!hasValue(value)) {
    return null;
  }

  if (
    typeof value === "number" ||
    typeof value === "bigint" ||
    (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value))
  ) {
    const number = Number(value);

    if (!Number.isFinite(number)) {
      return null;
    }

    return number < 100000000000 ? number * 1000 : number;
  }

  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function compareText(a, b) {
  const left = String(a);
  const right = String(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumber(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareBigInt(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareSuccess(a, b) {
  const left = BigInt(a.successCount) * BigInt(b.requestCount);
  const right = BigInt(b.successCount) * BigInt(a.requestCount);

  return compareBigInt(right, left);
}

function successProfile(success, total) {
  if (!total) {
    return {
      successCount: 1,
      requestCount: 1
    };
  }

  return {
    successCount: success,
    requestCount: total
  };
}

function maskKeyRef(value) {
  if (!hasValue(value)) {
    return "k_--…";
  }

  const digest = createHash("sha256")
    .update(String(value), "utf8")
    .digest("hex");

  return "k_" + digest.slice(0, 2) + "…";
}

function safeHost(value) {
  if (!hasValue(value)) {
    return "";
  }

  try {
    const url = new URL(String(value));

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }

    return url.host;
  } catch {
    return "";
  }
}

function safeDisplayName(value, fallback) {
  const text = String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\b(?:sk|rk|pk|ghp|gho|github_pat|xox[baprs])[-_][A-Za-z0-9._-]{8,}/gi, "[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]")
    .trim();

  if (!text) {
    return String(fallback);
  }

  if (/^https?:\/\//i.test(text)) {
    return safeHost(text) || String(fallback);
  }

  return text.slice(0, 160);
}

function displayPrice(value) {
  const amount = BigInt(value);
  const negative = amount < 0n;
  const positive = negative ? -amount : amount;

  const whole = positive / NANO;
  const fractional = String(positive % NANO)
    .padStart(9, "0")
    .replace(/0+$/, "");

  const cents = fractional.padEnd(2, "0");

  return (
    (negative ? "-¥" : "¥") +
    whole.toString() +
    "." +
    cents +
    "/百万 tokens"
  );
}

function usdDisplay(value) {
  return value === null
    ? "未知"
    : "$" + Number(value).toFixed(2);
}

function enabledFlag(value, fallback = true) {
  if (value === undefined || value === null) {
    return fallback;
  }

  return !(
    value === false ||
    value === 0 ||
    value === "0" ||
    value === "false"
  );
}

function modelNameOf(value) {
  if (typeof value === "string") {
    return normalizeModelId(value);
  }

  if (!value || typeof value !== "object") {
    return "";
  }

  return normalizeModelId(
    value.modelId ?? value.model ?? value.id ?? value.name
  );
}

function groupModels(group) {
  const models = group && group.models;

  if (Array.isArray(models)) {
    return models;
  }

  if (typeof models === "string") {
    try {
      const parsed = JSON.parse(models);

      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return [models];
    }
  }

  return [];
}

function modelFamily(value) {
  const model = normalizeModelId(value);
  const match = /^[a-z]+/.exec(model);

  if (match) {
    return match[0];
  }

  return model.split(/[-_.:]/, 1)[0];
}

function publicExcluded(value) {
  const reason = EXCLUDE_REASONS.has(value.reason)
    ? value.reason
    : "model_not_offered";

  return {
    channelId: String(value.channelId),
    channelName: safeDisplayName(
      value.channelName,
      value.channelId
    ),
    reason
  };
}

function publicCandidate(value) {
  return {
    channelId: String(value.channelId),
    channelName: safeDisplayName(
      value.channelName,
      value.channelId
    ),
    unitCostDisplay: String(value.unitCostDisplay),
    rank: Number(value.rank)
  };
}

function publicPlan(plan) {
  const result = {
    seq: Number(plan.seq),
    projectId: String(plan.projectId),
    modelId: String(plan.modelId),
    policy: String(plan.policy),

    chosen: plan.chosen
      ? {
          channelId: String(plan.chosen.channelId),
          channelName: safeDisplayName(
            plan.chosen.channelName,
            plan.chosen.channelId
          ),
          keyRefMasked: String(plan.chosen.keyRefMasked),
          protocol: plan.chosen.protocol,
          baseUrlHost: String(plan.chosen.baseUrlHost),
          unitCostDisplay: String(plan.chosen.unitCostDisplay),
          priceStale: Boolean(plan.chosen.priceStale),
          source: plan.chosen.source
        }
      : null,

    candidates: asArray(plan.candidates)
      .slice(0, 5)
      .map(publicCandidate),

    excluded: asArray(plan.excluded).map(publicExcluded),

    savingVsNextPct: plan.savingVsNextPct == null
      ? null
      : Number(plan.savingVsNextPct),

    decidedAt: Number(plan.decidedAt)
  };

  if (plan.disabled === true) {
    result.disabled = true;
  }

  return result;
}

function publicSuggestion(value) {
  return {
    modelId: String(value.modelId),
    channelId: String(value.channelId),
    channelName: safeDisplayName(
      value.channelName,
      value.channelId
    ),
    unitCostDisplay: String(value.unitCostDisplay)
  };
}

function createNoMatchingModelError(
  selection,
  reasons = [],
  suggestions = []
) {
  const modelId = String(selection && selection.modelId || "");
  const projectId = String(
    selection && selection.projectId || DEFAULT_PROJECT
  );

  const error = new Error(
    "NO_MATCHING_MODEL: " +
    modelId +
    " 暂时没有可用渠道"
  );

  error.name = "NoMatchingModelError";
  error.code = "NO_MATCHING_MODEL";
  error.modelId = modelId;
  error.projectId = projectId;
  error.reasons = asArray(reasons).map(publicExcluded);
  error.suggestions = asArray(suggestions)
    .slice(0, 3)
    .map(publicSuggestion);

  return error;
}

function publicRouteError(error) {
  return {
    code: "NO_MATCHING_MODEL",
    modelId: String(error.modelId || ""),
    projectId: String(error.projectId || DEFAULT_PROJECT),
    reasons: asArray(error.reasons).map(publicExcluded),
    suggestions: asArray(error.suggestions)
      .slice(0, 3)
      .map(publicSuggestion)
  };
}

function safeJson(value, fallback) {
  if (value && typeof value === "object") {
    return value;
  }

  try {
    const result = JSON.parse(String(value));

    return result && typeof result === "object"
      ? result
      : fallback;
  } catch {
    return fallback;
  }
}

function queryColumns(raw, table) {
  if (!raw) {
    return new Set();
  }

  try {
    return new Set(
      raw.prepare("PRAGMA table_info(" + table + ")")
        .all()
        .map(row => String(row.name))
    );
  } catch {
    return new Set();
  }
}

function firstColumn(columns, names) {
  for (const name of names) {
    if (columns.has(name)) {
      return name;
    }
  }

  return null;
}

function quotedColumn(column) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(column)) {
    throw new TypeError("非法数据库字段");
  }

  return '"' + column + '"';
}

function readUsageStats(raw, now) {
  const result = {
    inputShare: {
      numerator: 3n,
      denominator: 4n
    },
    sampleCount: 0,
    health: new Map(),
    recentModels: new Map()
  };

  if (!raw) {
    return result;
  }

  const columns = queryColumns(raw, "usage_logs");

  if (!columns.size) {
    return result;
  }

  const siteColumn = firstColumn(columns, [
    "site_id",
    "channel_id",
    "relay_site_id",
    "siteId",
    "channelId"
  ]);

  const okColumn = firstColumn(columns, [
    "ok",
    "success"
  ]);

  const promptColumn = firstColumn(columns, [
    "prompt_tokens",
    "input_tokens",
    "promptTokens",
    "inputTokens"
  ]);

  const completionColumn = firstColumn(columns, [
    "completion_tokens",
    "output_tokens",
    "completionTokens",
    "outputTokens"
  ]);

  const timeColumn = firstColumn(columns, [
    "created_at",
    "createdAt",
    "settled_at",
    "finished_at",
    "timestamp",
    "ts"
  ]);

  const latencyColumn = firstColumn(columns, [
    "latency_ms",
    "duration_ms",
    "elapsed_ms",
    "latencyMs",
    "durationMs"
  ]);

  const modelColumn = firstColumn(columns, [
    "model",
    "model_id",
    "modelId"
  ]);

  if (promptColumn && completionColumn) {
    const prompt = quotedColumn(promptColumn);
    const completion = quotedColumn(completionColumn);

    const sql = [
      "SELECT COUNT(*) AS n,",
      "COALESCE(SUM(CAST(" + prompt + " AS INTEGER)), 0) AS p,",
      "COALESCE(SUM(CAST(" + completion + " AS INTEGER)), 0) AS c",
      "FROM usage_logs",
      "WHERE " + prompt + " IS NOT NULL",
      "AND " + completion + " IS NOT NULL",
      "AND " + prompt + " >= 0",
      "AND " + completion + " >= 0",
      "AND (" + prompt + " + " + completion + ") > 0"
    ].join(" ");

    const statement = raw.prepare(sql);

    if (typeof statement.setReadBigInts === "function") {
      statement.setReadBigInts(true);
    }

    const row = statement.get();

    const count = BigInt(row.n);
    const input = BigInt(row.p);
    const output = BigInt(row.c);

    result.sampleCount = Number(count);

    if (count >= 20n && input + output > 0n) {
      result.inputShare = {
        numerator: input,
        denominator: input + output
      };
    }
  }

  if ((!siteColumn || !okColumn) && !modelColumn) {
    return result;
  }

  const col = (name, fallback) =>
    name ? quotedColumn(name) : fallback;

  const orderId = columns.has("id")
    ? quotedColumn("id")
    : "rowid";

  const fields = [
    col(siteColumn, "NULL") + " AS site_id",
    col(okColumn, "NULL") + " AS ok",
    col(latencyColumn, "NULL") + " AS latency_ms",
    col(timeColumn, "NULL") + " AS event_time",
    col(modelColumn, "NULL") + " AS model_id",
    orderId + " AS event_id"
  ];

  const order = timeColumn
    ? quotedColumn(timeColumn) + " DESC, " + orderId + " DESC"
    : orderId + " DESC";

  const statement = raw.prepare(
    "SELECT " +
    fields.join(", ") +
    " FROM usage_logs ORDER BY " +
    order
  );

  const rows = typeof statement.iterate === "function"
    ? statement.iterate()
    : statement.all();

  for (const row of rows) {
    const eventTime = timestampMs(row.event_time);

    if (
      modelColumn &&
      eventTime !== null &&
      eventTime >= now - WEEK_MS &&
      eventTime <= now &&
      (row.ok == null || enabledFlag(row.ok, false))
    ) {
      const modelId = normalizeModelId(row.model_id);

      if (modelId && !result.recentModels.has(modelId)) {
        result.recentModels.set(modelId, eventTime);
      }
    }

    if (
      !siteColumn ||
      !okColumn ||
      row.site_id == null ||
      row.ok == null
    ) {
      continue;
    }

    const siteId = String(row.site_id);

    let health = result.health.get(siteId);

    if (!health) {
      health = {
        latest: [],
        success: 0,
        total: 0,
        latencies: [],
        p50: null
      };

      result.health.set(siteId, health);
    }

    const succeeded = enabledFlag(row.ok, false);

    if (health.latest.length < 5) {
      health.latest.push({
        ok: succeeded,
        time: eventTime,
        id: String(row.event_id)
      });
    }

    if (
      eventTime !== null &&
      eventTime >= now - DAY_MS &&
      eventTime <= now
    ) {
      health.total += 1;

      if (succeeded) {
        health.success += 1;
      }

      const latency = finiteNumber(row.latency_ms);

      if (succeeded && latency !== null && latency >= 0) {
        health.latencies.push(latency);
      }
    }
  }

  for (const health of result.health.values()) {
    if (health.latencies.length) {
      health.latencies.sort((a, b) => a - b);

      health.p50 = health.latencies[
        Math.floor((health.latencies.length - 1) / 2)
      ];
    }

    delete health.latencies;
  }

  return result;
}

function loadProfileResolver() {
  const paths = [
    "../../../shared/modelCapabilities.js",
    "../modelCapabilities.js",
    "../../modelCapabilities.js"
  ];

  for (const path of paths) {
    let resolved;

    try {
      resolved = require.resolve(path);
    } catch (error) {
      if (error.code === "MODULE_NOT_FOUND") {
        continue;
      }

      throw error;
    }

    const moduleValue = require(resolved);

    if (
      typeof moduleValue.resolveModelCapabilityProfile === "function"
    ) {
      return moduleValue.resolveModelCapabilityProfile;
    }
  }

  return null;
}

function declaredProtocols(record) {
  if (!record) {
    return null;
  }

  const value = record.protocols ?? record.supportedProtocols;

  if (!Array.isArray(value) || !value.length) {
    return null;
  }

  return new Set(value.map(item => String(item).toLowerCase()));
}

function supportsProtocol(record, protocol) {
  const protocols = declaredProtocols(record);

  if (!protocols) {
    return true;
  }

  if (protocol === "responses") {
    return (
      protocols.has("responses") ||
      protocols.has("openai-responses")
    );
  }

  return (
    protocols.has("chat") ||
    protocols.has("openai-chat") ||
    protocols.has("chat-completions")
  );
}

function selectedProtocol(site, group, profile) {
  const protocol = profile && profile.protocol;

  const compatibleHost = safeHost(site.openaiBase);
  const fallbackHost = safeHost(site.baseUrl);

  if (!compatibleHost && !fallbackHost) {
    return null;
  }

  let selected;

  switch (protocol) {
    case "openai-responses":
      selected = "responses";
      break;

    case "openai-chat":
      selected = "chat";
      break;

    case "anthropic-messages":
    case "gemini-native":
      if (!compatibleHost) {
        return null;
      }

      selected = "chat";
      break;

    case "external-agent":
      return null;

    default:
      if (!compatibleHost || protocol) {
        return null;
      }

      selected = "chat";
      break;
  }

  if (
    !supportsProtocol(site, selected) ||
    !supportsProtocol(group, selected)
  ) {
    return null;
  }

  return {
    protocol: selected,
    baseUrlHost: compatibleHost || fallbackHost
  };
}

function accountSiteId(account) {
  return account.siteId ??
    account.relaySiteId ??
    account.ownerId ??
    account.site_id ??
    account.owner_id ??
    null;
}

function buildCredentials(keys, accounts) {
  const bySite = new Map();
  const byKeyId = new Map();

  function add(item) {
    let records = bySite.get(item.siteId);

    if (!records) {
      records = [];
      bySite.set(item.siteId, records);
    }

    records.push(item);
  }

  for (const key of keys) {
    if (!key || !hasValue(key.id) || !hasValue(key.siteId)) {
      continue;
    }

    const keyId = String(key.id);

    if (!enabledFlag(key.enabled, false)) {
      byKeyId.set(keyId, null);
      continue;
    }

    const item = {
      siteId: String(key.siteId),
      keyId,
      accountId: null,
      groupId: hasValue(key.groupId)
        ? String(key.groupId)
        : null,
      keyRef: keyId,
      balanceUsd: finiteNumber(key.balanceUsd),
      priority: finiteNumber(key.priority, 50)
    };

    byKeyId.set(keyId, item);
    add(item);
  }

  for (const account of accounts) {
    if (!account || !hasValue(account.id)) {
      continue;
    }

    if (
      account.ownerKind != null &&
      account.ownerKind !== "relay"
    ) {
      continue;
    }

    if (
      !enabledFlag(account.enabled, true) ||
      !enabledFlag(account.isEnabled, true) ||
      ["disabled", "deleted", "revoked"].includes(
        String(account.status || "").toLowerCase()
      )
    ) {
      continue;
    }

    const siteIdValue = accountSiteId(account);

    if (!hasValue(siteIdValue)) {
      continue;
    }

    const siteId = String(siteIdValue);

    const keyLink = account.apiKeyId ??
      account.keyId ??
      account.api_key_id ??
      null;

    const keyId = hasValue(keyLink) ? String(keyLink) : null;

    if (keyId && byKeyId.has(keyId)) {
      const key = byKeyId.get(keyId);

      if (!key || key.siteId !== siteId) {
        continue;
      }

      if (
        hasValue(account.groupId) &&
        key.groupId &&
        String(account.groupId) !== key.groupId
      ) {
        continue;
      }

      key.accountId = String(account.id);
      key.priority = finiteNumber(account.priority, key.priority);

      if (key.groupId === null && hasValue(account.groupId)) {
        key.groupId = String(account.groupId);
      }

      key.balanceUsd = finiteNumber(
        account.balanceUsd ?? account.availableUsd,
        key.balanceUsd
      );

      continue;
    }

    const accountId = String(account.id);

    const keyRef = account.vaultEntryId ??
      account.vaultRef ??
      account.keyRef ??
      keyId ??
      accountId;

    if (!hasValue(keyRef)) {
      continue;
    }

    add({
      siteId,
      keyId,
      accountId,
      groupId: hasValue(account.groupId)
        ? String(account.groupId)
        : null,
      keyRef: String(keyRef),
      balanceUsd: finiteNumber(
        account.balanceUsd ?? account.availableUsd
      ),
      priority: finiteNumber(account.priority, 50)
    });
  }

  for (const entries of bySite.values()) {
    entries.sort((a, b) => {
      const left = a.balanceUsd === null
        ? Number.NEGATIVE_INFINITY
        : a.balanceUsd;

      const right = b.balanceUsd === null
        ? Number.NEGATIVE_INFINITY
        : b.balanceUsd;

      return compareNumber(right, left) ||
        compareNumber(b.priority, a.priority) ||
        compareText(a.keyRef, b.keyRef);
    });
  }

  return bySite;
}

function groupCredential(entries, groupId) {
  for (const credential of entries) {
    if (
      credential.groupId === null ||
      credential.groupId === String(groupId)
    ) {
      return credential;
    }
  }

  return null;
}

function siteUnitPrice(site, lots) {
  const value = computeSiteUnitPrice(site, lots);

  const unit = value && typeof value === "object"
    ? value.unitPriceCnyPerUsd
    : value;

  if (!hasValue(unit)) {
    return "1";
  }

  const number = finiteNumber(unit);

  if (number === null || number < 0) {
    return null;
  }

  return String(unit);
}

function officialPriceMap(prices) {
  const map = new Map();

  for (const price of prices) {
    if (!price) {
      continue;
    }

    const id = normalizeModelId(
      price.model ?? price.modelId
    );

    if (id && !map.has(id)) {
      map.set(id, price);
    }
  }

  return map;
}

function buildOffer(group, modelEntry, official, unit) {
  const local = modelEntry && typeof modelEntry === "object"
    ? modelEntry
    : {};

  const multiplier = local.multiplier ??
    group.multiplier ??
    1;

  if (
    !Number.isFinite(Number(multiplier)) ||
    Number(multiplier) < 0
  ) {
    return null;
  }

  const inputCny = local.inputCnyPerMillion ??
    local.inputCnyPer1M;

  const outputCny = local.outputCnyPerMillion ??
    local.outputCnyPer1M;

  if (hasValue(inputCny) && hasValue(outputCny)) {
    return {
      inputCnyPerMillion: inputCny,
      outputCnyPerMillion: outputCny,
      multiplier,
      priceIncludesMultiplier:
        local.priceIncludesMultiplier === true
    };
  }

  const inputUsd = local.inputUsdPer1M ??
    local.inputUsdPerMillion ??
    (official && official.inputUsdPer1M) ??
    (official && official.inputUsdPerMillion);

  const outputUsd = local.outputUsdPer1M ??
    local.outputUsdPerMillion ??
    (official && official.outputUsdPer1M) ??
    (official && official.outputUsdPerMillion);

  if (
    !hasValue(inputUsd) ||
    !hasValue(outputUsd) ||
    unit === null
  ) {
    return null;
  }

  return {
    inputUsdPer1M: inputUsd,
    outputUsdPer1M: outputUsd,
    multiplier,
    unitPriceCnyPerUsd: unit
  };
}

function rankingComparator(policy, minimumCost, currentId) {
  const price = (a, b) =>
    compareBigInt(a.unitCostNano, b.unitCostNano);

  const latency = (a, b) =>
    compareNumber(a.p50, b.p50);

  const current = (a, b) =>
    compareNumber(
      b.channelId === currentId ? 1 : 0,
      a.channelId === currentId ? 1 : 0
    );

  const finalOrder = (a, b) =>
    current(a, b) ||
    compareText(a.channelId, b.channelId) ||
    compareText(a.groupId, b.groupId) ||
    compareText(a.keyRef, b.keyRef);

  const costOrder = (a, b) =>
    price(a, b) ||
    compareSuccess(a, b) ||
    latency(a, b) ||
    finalOrder(a, b);

  if (policy === "cost") {
    return costOrder;
  }

  if (policy === "latency") {
    return (a, b) =>
      latency(a, b) ||
      compareSuccess(a, b) ||
      price(a, b) ||
      finalOrder(a, b);
  }

  if (policy === "priority") {
    return (a, b) =>
      compareNumber(b.priority, a.priority) ||
      costOrder(a, b);
  }

  return (a, b) => {
    const firstBandA =
      a.unitCostNano * 100n <= minimumCost * 105n;

    const firstBandB =
      b.unitCostNano * 100n <= minimumCost * 105n;

    if (firstBandA !== firstBandB) {
      return firstBandA ? -1 : 1;
    }

    if (firstBandA) {
      return compareSuccess(a, b) ||
        latency(a, b) ||
        price(a, b) ||
        finalOrder(a, b);
    }

    return costOrder(a, b);
  };
}

function savingPercent(chosen, next) {
  if (
    !chosen ||
    !next ||
    next.unitCostNano <= 0n ||
    chosen.unitCostNano >= next.unitCostNano
  ) {
    return null;
  }

  const difference = next.unitCostNano - chosen.unitCostNano;

  const hundredths = (
    difference * 10000n +
    next.unitCostNano / 2n
  ) / next.unitCostNano;

  return Number(hundredths) / 100;
}

function attachInternal(target, values) {
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(target, name, {
      value,
      enumerable: false,
      configurable: false,
      writable: false
    });
  }

  return target;
}

function snapshotReason(plan) {
  return {
    policy: plan.policy,
    candidates: plan.candidates.map(publicCandidate),
    excluded: plan.excluded.map(publicExcluded),
    balanceUnknown: Boolean(
      plan.chosen && plan.chosen._balanceUnknown
    ),
    priceStale: Boolean(
      plan.chosen && plan.chosen.priceStale
    ),
    inputShareSource: plan._inputShareSource,
    debounceApplied: Boolean(plan._debounceApplied)
  };
}

function diagnosticReason(text) {
  const parsed = safeJson(text, {});

  return JSON.stringify({
    policy: POLICIES.has(parsed.policy)
      ? parsed.policy
      : "balanced",

    candidates: asArray(parsed.candidates)
      .slice(0, 5)
      .filter(item =>
        item &&
        typeof item.channelId === "string" &&
        typeof item.channelName === "string" &&
        typeof item.unitCostDisplay === "string" &&
        Number.isFinite(Number(item.rank))
      )
      .map(publicCandidate),

    excluded: asArray(parsed.excluded)
      .filter(item =>
        item &&
        typeof item.channelId === "string" &&
        typeof item.channelName === "string" &&
        EXCLUDE_REASONS.has(item.reason)
      )
      .map(publicExcluded),

    balanceUnknown: Boolean(parsed.balanceUnknown),
    priceStale: Boolean(parsed.priceStale),

    inputShareSource: parsed.inputShareSource === "usage_logs"
      ? "usage_logs"
      : "default",

    debounceApplied: Boolean(parsed.debounceApplied)
  });
}

class AutoAssemblyService {
  constructor(db, opts = {}) {
    if (!db || typeof db !== "object") {
      throw new TypeError("AutoAssemblyService 缺少 db");
    }

    this.db = db;
    this.opts = opts;

    this._now = typeof opts.now === "function"
      ? opts.now
      : Date.now;

    this._resolveProfile =
      opts.resolveModelCapabilityProfile ||
      loadProfileResolver();

    this._raw = typeof db.getRawDb === "function"
      ? db.getRawDb()
      : (db.db && typeof db.db.prepare === "function" ? db.db : null);

    this._seq = 0;
    this._schemaReady = false;
    this._listeners = new Set();
    this._active = new Map();
    this._lastFingerprints = new Map();
    this._latestPlans = new Map();
    this._blocked = new Map();
    this._observedFailures = new Map();
    this._usageCache = null;
    this._prefOverride = null;
    this._refreshing = false;
    this._timer = null;

    if (typeof opts.onChanged === "function") {
      this._listeners.add(opts.onChanged);
    }

    if (this._raw) {
      this._ensureSchema();
    }
  }

  _ensureSchema() {
    if (this._schemaReady) {
      return;
    }

    if (!this._raw) {
      throw new Error("额度装配缺少 node:sqlite 数据库");
    }

    for (const statement of assignmentSchema.sql) {
      this._raw.exec(statement);
    }

    this._schemaReady = true;
  }

  isEnabled() {
    if (typeof this.db.getSetting !== "function") {
      return true;
    }

    return enabledFlag(this.db.getSetting(ENABLED_SETTING, "1"), true);
  }

  _readPolicy() {
    let settings = {};

    if (
      this.db.v5 &&
      typeof this.db.v5.getQuotaPoolSettings === "function"
    ) {
      settings = this.db.v5.getQuotaPoolSettings() || {};
    } else if (typeof this.db.getSetting === "function") {
      settings = safeJson(
        this.db.getSetting("quota_pool_settings", "{}"),
        {}
      );
    }

    const current = POLICIES.has(settings.strategy)
      ? settings.strategy
      : "balanced";

    if (this._prefOverride) {
      if (current === this._prefOverride.from) {
        return this._prefOverride.to;
      }

      this._prefOverride = null;
    }

    return current;
  }

  setPref(pref) {
    if (!POLICIES.has(pref)) {
      throw new TypeError("不支持的额度调度偏好");
    }

    const previous = this._readPolicy();

    if (
      this.db.v5 &&
      typeof this.db.v5.updateQuotaPoolSettings === "function"
    ) {
      const result = this.db.v5.updateQuotaPoolSettings({
        strategy: pref
      });

      if (result && typeof result.then === "function") {
        throw new TypeError(
          "updateQuotaPoolSettings 必须提供同步接口"
        );
      }

      if (result === false || (result && result.ok === false)) {
        throw new Error("调度偏好保存失败");
      }

      this._prefOverride = null;

      const observed = this._readPolicy();

      if (observed !== pref) {
        this._prefOverride = {
          from: observed,
          to: pref
        };
      }
    } else {
      if (typeof this.db.setSetting !== "function") {
        throw new Error("未提供额度偏好持久化接口");
      }

      const settings = typeof this.db.getSetting === "function"
        ? safeJson(
            this.db.getSetting("quota_pool_settings", "{}"),
            {}
          )
        : {};

      this.db.setSetting(
        "quota_pool_settings",
        JSON.stringify(Object.assign({}, settings, {
          strategy: pref
        }))
      );

      this._prefOverride = null;
    }

    if (previous !== pref) {
      this.onInvalidate("pref_changed");
    }

    return { ok: true };
  }

  subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("装配监听器必须是函数");
    }

    this._listeners.add(listener);

    return () => {
      this._listeners.delete(listener);
    };
  }

  _notify(plan) {
    const payload = publicPlan(plan);

    for (const listener of this._listeners) {
      try {
        listener(payload);
      } catch {
        // 推送失败不得撤销已生效的装配，也不得向日志写入凭据。
      }
    }
  }

  startWatching(intervalMs = 1000) {
    if (this._timer) {
      return;
    }

    const period = Math.max(
      250,
      Number(intervalMs) || 1000
    );

    this._timer = setInterval(() => {
      if (!this._active.size) {
        return;
      }

      try {
        this.onInvalidate("poll");
      } catch {
        // 发送入口仍会重新校验；后台巡检不阻塞应用。
      }
    }, period);

    if (typeof this._timer.unref === "function") {
      this._timer.unref();
    }
  }

  dispose() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }

    this._listeners.clear();
    this._active.clear();
    this._lastFingerprints.clear();
    this._latestPlans.clear();
    this._blocked.clear();
    this._observedFailures.clear();
    this._usageCache = null;
  }

  _usageStats(now) {
    let version = null;

    if (this._raw) {
      try {
        const own = this._raw.prepare(
          "SELECT total_changes() AS changes"
        ).get();

        const external = this._raw.prepare(
          "PRAGMA data_version"
        ).get();

        version =
          String(own.changes) +
          ":" +
          String(external.data_version);
      } catch {
        version = null;
      }
    }

    if (
      version !== null &&
      this._usageCache &&
      this._usageCache.version === version &&
      now - this._usageCache.at < 1000
    ) {
      return this._usageCache.value;
    }

    const value = readUsageStats(this._raw, now);

    this._usageCache = {
      version,
      at: now,
      value
    };

    return value;
  }

  _snapshot() {
    const now = this._now();

    const sites = optionalList(this.db, "listSites");
    const groups = optionalList(this.db, "listGroups");
    const keys = optionalList(this.db, "listApiKeys");
    const accounts = optionalList(
      this.db.v5,
      "listAccounts",
      { ownerKind: "relay" }
    );

    const lots = optionalList(this.db, "listPurchaseLots");
    const prices = optionalList(this.db, "listOfficialPrices");

    const credentials = buildCredentials(keys, accounts);
    const official = officialPriceMap(prices);
    const usage = this._usageStats(now);
    const bySite = new Map();
    const models = new Set();

    for (const group of groups) {
      if (!group || !hasValue(group.siteId)) {
        continue;
      }

      const siteId = String(group.siteId);

      if (!bySite.has(siteId)) {
        bySite.set(siteId, []);
      }

      const entries = new Map();

      for (const entry of groupModels(group)) {
        const normalized = modelNameOf(entry);

        if (normalized && !entries.has(normalized)) {
          entries.set(normalized, entry);
          models.add(normalized);
        }
      }

      bySite.get(siteId).push({
        group,
        entries
      });
    }

    const records = sites
      .filter(site => site && hasValue(site.id))
      .map(site => {
        const id = String(site.id);

        return {
          site,
          id,
          name: safeDisplayName(site.name, id),
          groups: bySite.get(id) || [],
          credentials: credentials.get(id) || [],
          balance: finiteNumber(site.balanceUsd),
          unit: siteUnitPrice(site, lots),
          health: usage.health.get(id) || null
        };
      });

    records.sort((a, b) => compareText(a.id, b.id));

    return {
      now,
      records,
      models,
      official,
      usage,
      policy: this._readPolicy(),
      profiles: new Map()
    };
  }

  _profile(snapshot, normalizedModel) {
    if (snapshot.profiles.has(normalizedModel)) {
      return snapshot.profiles.get(normalizedModel);
    }

    let profile;

    if (typeof this._resolveProfile === "function") {
      try {
        profile = this._resolveProfile(normalizedModel, "api");
      } catch {
        profile = {
          protocol: "unsupported"
        };
      }
    } else {
      profile = null;
    }

    snapshot.profiles.set(normalizedModel, profile);

    return profile;
  }

  _assignment(sel) {
    if (!this._raw) {
      return null;
    }

    this._ensureSchema();

    return this._raw.prepare(
      "SELECT project_id, model_id, channel_id, key_ref, " +
      "protocol, base_url_host, unit_cost, source, " +
      "reason_json, decided_at " +
      "FROM route_assignments " +
      "WHERE project_id = ? AND model_id = ?"
    ).get(sel.projectId, sel.modelId) || null;
  }

  _isUnhealthy(record, currentId, now) {
    if (
      record.site.lastProbeOk === false ||
      record.site.lastProbeOk === 0
    ) {
      return true;
    }

    if (
      typeof this.opts.isCircuitOpen === "function" &&
      this.opts.isCircuitOpen(record.id)
    ) {
      return true;
    }

    const health = record.health;
    const latest = health ? health.latest : [];

    if (
      latest.length >= 3 &&
      latest.slice(0, 3).every(item => !item.ok) &&
      (record.id === currentId || this._blocked.has(record.id))
    ) {
      const event = latest[0];

      const signature = record.id + ":" + event.id;

      if (!this._observedFailures.has(signature)) {
        this._observedFailures.set(
          signature,
          event.time === null ? now : event.time
        );
      }

      const failedAt = this._observedFailures.get(signature);
      const expiresAt = failedAt + COOLDOWN_MS;

      if (expiresAt > now) {
        this._blocked.set(record.id, {
          expiresAt,
          signature
        });
      }
    }

    const block = this._blocked.get(record.id);

    if (block && block.expiresAt > now) {
      return true;
    }

    if (block) {
      this._blocked.delete(record.id);
    }

    return (
      latest.length >= 5 &&
      latest.slice(0, 5).every(item => !item.ok)
    );
  }

  _rank(snapshot, sel, current, overridePolicy) {
    const normalized = normalizeModelId(sel.modelId);
    const pinned = sel.channelPref !== "auto";

    const currentId = current
      ? String(current.channel_id)
      : null;

    const policy = overridePolicy || snapshot.policy;

    const candidates = [];
    const excluded = [];

    const profile = this._profile(snapshot, normalized);

    function exclude(record, reason) {
      excluded.push({
        channelId: record.id,
        channelName: record.name,
        reason
      });
    }

    let pinnedFound = false;

    for (const record of snapshot.records) {
      if (pinned && record.id !== sel.channelPref) {
        continue;
      }

      if (pinned) {
        pinnedFound = true;
      }

      const matches = record.groups.filter(item =>
        item.entries.has(normalized)
      );

      if (!matches.length) {
        exclude(record, "model_not_offered");
        continue;
      }

      const keyedMatches = [];

      for (const item of matches) {
        const selectedKey = groupCredential(
          record.credentials,
          item.group.id
        );

        if (selectedKey) {
          keyedMatches.push({
            item,
            selectedKey
          });
        }
      }

      if (!keyedMatches.length) {
        exclude(record, "no_key");
        continue;
      }

      if (
        record.balance !== null &&
        record.balance < MIN_BALANCE_USD
      ) {
        exclude(record, "insufficient_balance");
        continue;
      }

      if (this._isUnhealthy(record, currentId, snapshot.now)) {
        exclude(record, "unhealthy");
        continue;
      }

      const groupCandidates = [];
      let protocolCompatible = false;

      for (const entry of keyedMatches) {
        const { item, selectedKey } = entry;
        const group = item.group;

        const protocol = selectedProtocol(
          record.site,
          group,
          profile
        );

        if (!protocol) {
          continue;
        }

        protocolCompatible = true;

        const offer = buildOffer(
          group,
          item.entries.get(normalized),
          snapshot.official.get(normalized),
          record.unit
        );

        if (!offer) {
          continue;
        }

        let unitCostNano;

        try {
          unitCostNano = blendedUnitCost(
            offer,
            snapshot.usage.inputShare
          );
        } catch (error) {
          if (
            error instanceof TypeError ||
            error instanceof RangeError
          ) {
            continue;
          }

          throw error;
        }
        if (typeof unitCostNano !== "bigint" || unitCostNano < 0n) continue;

        const updated = timestampMs(group.updatedAt);

        const success = successProfile(
          record.health ? record.health.success : 0,
          record.health ? record.health.total : 0
        );

        const latency = record.health &&
          record.health.p50 !== null
          ? record.health.p50
          : finiteNumber(
              record.site.lastProbeLatencyMs,
              Number.POSITIVE_INFINITY
            );

        groupCandidates.push({
          channelId: record.id,
          channelName: record.name,

          keyId: selectedKey.keyId,
          accountId: selectedKey.accountId,
          keyRef: selectedKey.keyRef,

          groupId: String(group.id),

          protocol: protocol.protocol,
          baseUrlHost: protocol.baseUrlHost,

          priority: selectedKey.priority,
          unitCostNano,

          balanceUnknown: record.balance === null,

          priceStale:
            updated !== null &&
            snapshot.now - updated > DAY_MS,

          successCount: success.successCount,
          requestCount: success.requestCount,

          p50: latency
        });
      }

      if (!groupCandidates.length) {
        exclude(
          record,
          protocolCompatible
            ? "model_not_offered"
            : "protocol_incompatible"
        );

        continue;
      }

      let groupMinimum = groupCandidates[0].unitCostNano;

      for (const entry of groupCandidates) {
        if (entry.unitCostNano < groupMinimum) {
          groupMinimum = entry.unitCostNano;
        }
      }

      groupCandidates.sort(
        rankingComparator(policy, groupMinimum, currentId)
      );

      candidates.push(groupCandidates[0]);
    }

    if (pinned && !pinnedFound) {
      excluded.push({
        channelId: sel.channelPref,
        channelName: sel.channelPref,
        reason: "model_not_offered"
      });
    }

    if (candidates.length) {
      let minimum = candidates[0].unitCostNano;

      for (const candidate of candidates) {
        if (candidate.unitCostNano < minimum) {
          minimum = candidate.unitCostNano;
        }
      }

      candidates.sort(
        rankingComparator(policy, minimum, currentId)
      );
    }

    return {
      candidates,
      excluded
    };
  }

  _disabledPlan(sel, seq) {
    const plan = {
      seq,
      projectId: sel.projectId,
      modelId: sel.modelId,
      policy: this._readPolicy(),
      chosen: null,
      candidates: [],
      excluded: [],
      savingVsNextPct: null,
      decidedAt: this._now(),
      disabled: true
    };

    return attachInternal(plan, {
      _selection: sel,
      _owner: this
    });
  }

  _buildPlan(sel, snapshot, seq, applyDebounce) {
    const current = this._assignment(sel);
    const ranked = this._rank(snapshot, sel, current);

    const candidates = ranked.candidates;
    let chosen = candidates[0] || null;
    let debounceApplied = false;

    if (
      applyDebounce &&
      chosen &&
      current &&
      current.source === "auto" &&
      sel.channelPref === "auto" &&
      chosen.channelId !== String(current.channel_id)
    ) {
      const oldReason = safeJson(current.reason_json, {});

      const samePolicy =
        !oldReason.policy ||
        oldReason.policy === snapshot.policy;

      const incumbent = candidates.find(candidate =>
        candidate.channelId === String(current.channel_id)
      );

      if (
        samePolicy &&
        incumbent &&
        incumbent.unitCostNano > 0n &&
        chosen.unitCostNano < incumbent.unitCostNano &&
        (incumbent.unitCostNano - chosen.unitCostNano) * 100n <
          incumbent.unitCostNano * 2n
      ) {
        chosen = incumbent;
        debounceApplied = true;
      }
    }

    const next = chosen
      ? candidates.find(item =>
          item.channelId !== chosen.channelId
        ) || null
      : null;

    const publicChosen = chosen
      ? {
          channelId: chosen.channelId,
          channelName: chosen.channelName,
          keyRefMasked: maskKeyRef(chosen.keyRef),
          protocol: chosen.protocol,
          baseUrlHost: chosen.baseUrlHost,
          unitCostDisplay: displayPrice(chosen.unitCostNano),
          priceStale: chosen.priceStale,
          source: sel.channelPref === "auto"
            ? "auto"
            : "pinned"
        }
      : null;

    const internal = {
      _keyId: chosen ? chosen.keyId : null,
      _accountId: chosen ? chosen.accountId : null,
      _groupId: chosen ? chosen.groupId : null,
      _keyRef: chosen ? chosen.keyRef : null,
      _unitCostNano: chosen ? chosen.unitCostNano : null,
      _balanceUnknown: chosen
        ? chosen.balanceUnknown
        : false
    };

    if (publicChosen) {
      attachInternal(publicChosen, internal);
    }

    const plan = {
      seq,
      projectId: sel.projectId,
      modelId: sel.modelId,
      policy: snapshot.policy,
      chosen: publicChosen,

      candidates: candidates.slice(0, 5).map((item, index) => ({
        channelId: item.channelId,
        channelName: item.channelName,
        unitCostDisplay: displayPrice(item.unitCostNano),
        rank: index + 1
      })),

      excluded: ranked.excluded.map(publicExcluded),

      savingVsNextPct: savingPercent(chosen, next),
      decidedAt: snapshot.now
    };

    return attachInternal(plan, Object.assign({}, internal, {
      _selection: sel,
      _owner: this,
      _debounceApplied: debounceApplied,

      _inputShareSource:
        snapshot.usage.sampleCount >= 20
          ? "usage_logs"
          : "default"
    }));
  }

  _rememberPlan(plan) {
    const key = selectionKey(plan._selection);

    this._latestPlans.delete(key);
    this._latestPlans.set(key, plan);

    while (this._latestPlans.size > 256) {
      const oldest = this._latestPlans.keys().next().value;
      this._latestPlans.delete(oldest);
    }

    return plan;
  }

  _rememberSelection(sel) {
    const key = selectionKey(sel);

    this._active.delete(key);
    this._active.set(key, sel);

    while (this._active.size > 128) {
      const oldest = this._active.keys().next().value;
      this._active.delete(oldest);
      this._lastFingerprints.delete(oldest);
    }
  }

  planAssembly(selection) {
    const sel = selectionOf(selection);
    const seq = ++this._seq;

    if (!this.isEnabled()) {
      return this._rememberPlan(
        this._disabledPlan(sel, seq)
      );
    }

    const snapshot = this._snapshot();

    return this._rememberPlan(
      this._buildPlan(sel, snapshot, seq, false)
    );
  }

  _fingerprint(plan) {
    const visible = publicPlan(plan);

    delete visible.seq;
    delete visible.decidedAt;

    return JSON.stringify([
      visible,
      plan._keyRef || null,
      plan._accountId || null,
      plan._groupId || null,
      plan._unitCostNano == null
        ? null
        : plan._unitCostNano.toString(),
      Boolean(plan._balanceUnknown),
      Boolean(plan._debounceApplied)
    ]);
  }

  _persist(plan) {
    if (plan.disabled || !plan.chosen) {
      return;
    }

    this._ensureSchema();

    this._raw.prepare(
      "INSERT INTO route_assignments (" +
      "project_id, model_id, channel_id, key_ref, protocol, " +
      "base_url_host, unit_cost, source, reason_json, decided_at" +
      ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(project_id, model_id) DO UPDATE SET " +
      "channel_id = excluded.channel_id, " +
      "key_ref = excluded.key_ref, " +
      "protocol = excluded.protocol, " +
      "base_url_host = excluded.base_url_host, " +
      "unit_cost = excluded.unit_cost, " +
      "source = excluded.source, " +
      "reason_json = excluded.reason_json, " +
      "decided_at = excluded.decided_at"
    ).run(
      plan.projectId,
      plan.modelId,
      plan.chosen.channelId,
      plan._keyRef,
      plan.chosen.protocol,
      plan.chosen.baseUrlHost,
      plan._unitCostNano.toString(),
      plan.chosen.source,
      JSON.stringify(snapshotReason(plan)),
      plan.decidedAt
    );
  }

  _commit(plan, forceWrite) {
    const key = selectionKey(plan._selection);
    const fingerprint = this._fingerprint(plan);
    const previous = this._lastFingerprints.get(key);
    const changed = previous !== fingerprint;

    if (changed || forceWrite) {
      this._persist(plan);
    }

    this._rememberSelection(plan._selection);
    this._rememberPlan(plan);
    this._lastFingerprints.set(key, fingerprint);

    if (changed) {
      this._notify(plan);
    }

    return plan;
  }

  applyAssembly(plan) {
    if (
      !plan ||
      plan._owner !== this ||
      !plan._selection ||
      !Number.isSafeInteger(plan.seq)
    ) {
      throw new TypeError(
        "applyAssembly 只接受本服务签发的 AssemblyPlan"
      );
    }

    const sel = plan._selection;
    const key = selectionKey(sel);
    const latest = this._latestPlans.get(key);

    if (
      latest &&
      latest.seq > plan.seq &&
      latest._selection.channelPref !== sel.channelPref
    ) {
      const error = new Error("当前选择已被更新的装配请求取代");
      error.code = "STALE_ASSEMBLY_PLAN";
      throw error;
    }

    const seq = latest && latest.seq > plan.seq
      ? ++this._seq
      : plan.seq;

    if (!this.isEnabled()) {
      return this._commit(
        this._disabledPlan(sel, seq),
        false
      );
    }

    const snapshot = this._snapshot();

    const checked = this._buildPlan(
      sel,
      snapshot,
      seq,
      true
    );

    return this._commit(checked, true);
  }

  _suggestions(sel, snapshot) {
    const selectedModel = normalizeModelId(sel.modelId);
    const family = modelFamily(selectedModel);
    const results = [];

    for (const modelId of snapshot.models) {
      if (modelId === selectedModel) {
        continue;
      }

      const alternative = {
        projectId: sel.projectId,
        modelId,
        channelPref: "auto"
      };

      const ranked = this._rank(
        snapshot,
        alternative,
        null,
        "cost"
      );

      const best = ranked.candidates[0];

      if (!best) {
        continue;
      }

      const recentAt =
        snapshot.usage.recentModels.get(modelId) || 0;

      const tier = family && modelFamily(modelId) === family
        ? 0
        : recentAt > 0
          ? 1
          : 2;

      results.push({
        tier,
        recentAt,
        modelId,
        channelId: best.channelId,
        channelName: best.channelName,
        unitCostNano: best.unitCostNano,
        unitCostDisplay: displayPrice(best.unitCostNano)
      });
    }

    results.sort((a, b) => {
      const byTier = compareNumber(a.tier, b.tier);

      if (byTier) {
        return byTier;
      }

      if (a.tier === 1) {
        const byRecent = compareNumber(b.recentAt, a.recentAt);

        if (byRecent) {
          return byRecent;
        }
      }

      return compareBigInt(a.unitCostNano, b.unitCostNano) ||
        compareText(a.modelId, b.modelId) ||
        compareText(a.channelId, b.channelId);
    });

    return results.slice(0, 3).map(publicSuggestion);
  }

  noMatchError(selection, reasons) {
    const sel = selectionOf(selection);
    const snapshot = this._snapshot();

    const excluded = Array.isArray(reasons)
      ? reasons
      : this._rank(
          snapshot,
          sel,
          this._assignment(sel)
        ).excluded;

    return createNoMatchingModelError(
      sel,
      excluded,
      this._suggestions(sel, snapshot)
    );
  }

  resolveForSend(selection) {
    if (!this.isEnabled()) {
      return { disabled: true };
    }

    const sel = selectionOf(selection);

    const snapshot = this._snapshot();
    const seq = ++this._seq;

    const plan = this._buildPlan(
      sel,
      snapshot,
      seq,
      true
    );

    this._commit(plan, true);

    if (!plan.chosen) {
      throw createNoMatchingModelError(
        sel,
        plan.excluded,
        this._suggestions(sel, snapshot)
      );
    }

    return {
      plan,
      channelId: plan.chosen.channelId,
      keyId: plan._keyId,
      accountId: plan._accountId,
      groupId: plan._groupId,
      protocol: plan.chosen.protocol,
      source: plan.chosen.source
    };
  }

  // Review P1-26: side-effect-free diagnostic for error explanation paths.
  noMatchError(selection) {
    if (!this.isEnabled()) return null;
    const sel = selectionOf(selection);
    const snapshot = this._snapshot();
    const plan = this._buildPlan(sel, snapshot, ++this._seq, false);
    if (plan.chosen) return null;
    return createNoMatchingModelError(sel, plan.excluded, this._suggestions(sel, snapshot));
  }

  canAssemble(modelId) {
    try {
      if (!this.isEnabled()) {
        return false;
      }

      const sel = selectionOf({
        modelId,
        projectId: DEFAULT_PROJECT,
        channelPref: "auto"
      });

      const snapshot = this._snapshot();

      const ranked = this._rank(
        snapshot,
        sel,
        this._assignment(sel)
      );

      return ranked.candidates.length > 0;
    } catch {
      return false;
    }
  }

  onInvalidate(reason) {
    if (this._refreshing) {
      return 0;
    }

    this._refreshing = true;

    try {
      if (reason !== "poll") {
        this._usageCache = null;
      }

      if (!this._active.size) {
        return 0;
      }

      const enabled = this.isEnabled();
      const snapshot = enabled ? this._snapshot() : null;

      let changed = 0;

      const selections = Array.from(this._active.values());

      for (const sel of selections) {
        const key = selectionKey(sel);
        const seq = ++this._seq;

        const plan = enabled
          ? this._buildPlan(sel, snapshot, seq, true)
          : this._disabledPlan(sel, seq);

        const fingerprint = this._fingerprint(plan);

        if (this._lastFingerprints.get(key) !== fingerprint) {
          this._commit(plan, false);
          changed += 1;
        }
      }

      return changed;
    } finally {
      this._refreshing = false;
    }
  }

  summary() {
    const sites = optionalList(this.db, "listSites");
    const keys = optionalList(this.db, "listApiKeys");

    const accounts = optionalList(
      this.db.v5,
      "listAccounts",
      { ownerKind: "relay" }
    );

    const credentials = buildCredentials(keys, accounts);

    let totalCents = 0n;
    let knownBalances = 0;

    const channels = [];

    for (const site of sites) {
      if (!site || !hasValue(site.id)) {
        continue;
      }

      const id = String(site.id);
      const balance = finiteNumber(site.balanceUsd);
      const keyCount = (credentials.get(id) || []).length;

      if (balance !== null) {
        totalCents += BigInt(Math.round(balance * 100));
        knownBalances += 1;
      }

      let status;

      if (!keyCount) {
        status = "no_key";
      } else if (balance !== null && balance < MIN_BALANCE_USD) {
        status = "insufficient_balance";
      } else if (
        site.lastProbeOk === false ||
        site.lastProbeOk === 0
      ) {
        status = "unhealthy";
      } else if (balance === null) {
        status = "unknown_balance";
      } else if (balance <= 1) {
        status = "low_balance";
      } else {
        status = "ready";
      }

      const channel = {
        id,
        name: safeDisplayName(site.name, id),
        balanceDisplay: usdDisplay(balance),
        keyCount,
        status
      };

      if (typeof this.opts.getGuideText === "function") {
        const guide = this.opts.getGuideText(site);

        if (typeof guide === "string" && guide.trim()) {
          channel.guideText = guide.trim();
        }
      }

      channels.push(channel);
    }

    channels.sort((a, b) => compareText(a.id, b.id));

    const absolute = totalCents < 0n
      ? -totalCents
      : totalCents;

    const totalDisplay = knownBalances
      ? (
          (totalCents < 0n ? "-$" : "$") +
          (absolute / 100n).toString() +
          "." +
          String(absolute % 100n).padStart(2, "0")
        )
      : "未知";

    return {
      totalDisplay,
      channels
    };
  }

  diagState() {
    let rows = [];

    if (this._raw) {
      this._ensureSchema();

      rows = this._raw.prepare(
        "SELECT project_id, model_id, channel_id, key_ref, " +
        "protocol, base_url_host, unit_cost, source, " +
        "reason_json, decided_at " +
        "FROM route_assignments " +
        "ORDER BY project_id, model_id"
      ).all();
    }

    const assignments = rows.map(row => ({
      project_id: String(row.project_id),
      model_id: String(row.model_id),
      channel_id: String(row.channel_id),
      key_ref: maskKeyRef(row.key_ref),
      protocol: String(row.protocol),
      base_url_host: String(row.base_url_host),
      unit_cost: String(row.unit_cost),
      source: String(row.source),
      reason_json: diagnosticReason(row.reason_json),
      decided_at: Number(row.decided_at)
    }));

    return {
      summary: this.summary(),
      assignments,
      lastPlanSeq: this._seq
    };
  }
}

function createAutoAssemblyService(db, opts = {}) {
  return new AutoAssemblyService(db, opts);
}

function getAutoAssemblyService(db, opts = {}) {
  if (!db || typeof db !== "object") {
    throw new TypeError("缺少装配数据库实例");
  }

  let service = sharedServices.get(db);

  if (!service) {
    service = createAutoAssemblyService(db, opts);
    sharedServices.set(db, service);
  }

  return service;
}

module.exports = {
  AutoAssemblyService,
  createAutoAssemblyService,
  getAutoAssemblyService,
  createNoMatchingModelError,
  publicRouteError,
  publicPlan,
  normalizeModelId,
  maskKeyRef
};
