"use strict";

const crypto = require("node:crypto");
const {
  evaluateUpdate,
} = require("../services/updater/autoUpdateService.js");

const EXIT_CODES = Object.freeze({
  passed: 0,
  assertionFailed: 1,
  unknownScenario: 2,
  environmentFailed: 3,
  timeout: 4,
  isolationViolation: 5,
  evidenceFailed: 6,
  missingConditions: 7,
});

const SCENARIOS = Object.freeze([
  "home",
  "layout",
  "routing",
  "title",
  "markdown",
  "watchdog",
  "data-location",
  "updater",
  "release",
  "all",
]);

const SCENARIO_SET = new Set(SCENARIOS);
const SECRET_KEY = /api[-_]?key|token|secret|cookie|password|authorization/i;
const COUNT_SUFFIX = /count$/i;

function parseAcceptanceArg(argv = process.argv) {
  if (!Array.isArray(argv)) return null;

  const args = argv.filter((argument) =>
    typeof argument === "string" &&
    (argument === "--acceptance" || argument.startsWith("--acceptance="))
  );

  if (args.length === 0) return null;

  if (args.length !== 1 || args[0] === "--acceptance") {
    return {
      error: "必须且只能指定一个 --acceptance=<scenario>",
      exitCode: EXIT_CODES.unknownScenario,
    };
  }

  const scenario = args[0].slice("--acceptance=".length);

  if (!SCENARIO_SET.has(scenario)) {
    return {
      error: `未知验收场景：${scenario || "(empty)"}`,
      exitCode: EXIT_CODES.unknownScenario,
    };
  }

  return { scenario };
}

function redact(value, ancestors = new WeakSet()) {
  if (value === null) return null;

  if (typeof value === "bigint") return value.toString();

  if (typeof value === "string") {
    return value
      .replace(/\b(?:sk|rk|pk|ghp|gho|github_pat|xox[baprs])[-_][A-Za-z0-9._-]{8,}/gi, "[redacted]")
      .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]");
  }
  if (typeof value === "boolean" || typeof value === "number") return value;

  if (typeof value !== "object") return undefined;

  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }

  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return { byteLength: value.byteLength };
  }

  if (ancestors.has(value)) return "[Circular]";

  ancestors.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const sanitized = redact(item, ancestors);
        return sanitized === undefined ? null : sanitized;
      });
    }

    const entries = [];

    for (const key of Object.keys(value)) {
      if (SECRET_KEY.test(key) && !COUNT_SUFFIX.test(key)) continue;

      if (
        key === "__proto__" ||
        key === "prototype" ||
        key === "constructor" ||
        key === "toJSON"
      ) {
        continue;
      }

      const descriptor = Object.getOwnPropertyDescriptor(value, key);

      // Diagnostic snapshots should not invoke arbitrary getters.
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        continue;
      }

      const sanitized = redact(descriptor.value, ancestors);

      if (sanitized !== undefined) entries.push([key, sanitized]);
    }

    return Object.fromEntries(entries);
  } finally {
    ancestors.delete(value);
  }
}

function buildStateSnapshot(input = {}) {
  return redact({
    schemaVersion: 1,
    runId: input.runId || crypto.randomUUID(),
    scenario: input.scenario || null,
    app: input.app || {},
    update: input.update || {},
    data: input.data || {},
    diag: input.diag || {},
    capturedAt: input.capturedAt || new Date().toISOString(),
  });
}

function runAcceptanceAssertions(scenario, state = {}) {
  const assertions = [];

  function assert(id, expected, actual, passed) {
    assertions.push({
      id,
      expected,
      actual: actual === undefined ? null : actual,
      passed: Boolean(passed),
    });
  }

  if (scenario === "data-location") {
    const data = state.data || {};

    assert(
      "data-location.realUserDataDir",
      "non-empty string",
      data.realUserDataDir,
      typeof data.realUserDataDir === "string" &&
        data.realUserDataDir.trim().length > 0
    );

    assert(
      "data-location.sourceRetained",
      "not false",
      data.sourceRetained,
      data.sourceRetained !== false
    );
  } else if (scenario === "updater") {
    const update = state.update || {};

    assert(
      "updater.channel",
      ["latest", "beta"],
      update.channel,
      update.channel === "latest" || update.channel === "beta"
    );

    if (update.eligible === true) {
      const offeredVersion = update.offeredVersion ?? update.availableVersion;

      const evaluation = evaluateUpdate({
        currentVersion: update.currentVersion,
        channel: update.channel,
        offeredVersion,
      });

      assert(
        "updater.eligibleVersion",
        "strictly higher SemVer allowed by channel",
        {
          currentVersion: update.currentVersion ?? null,
          offeredVersion: offeredVersion ?? null,
          reason: evaluation.reason,
        },
        evaluation.eligible
      );
    }
  } else {
    return {
      status: "blocked",
      exitCode: EXIT_CODES.missingConditions,
      assertions,
    };
  }

  const passed = assertions.every((assertion) => assertion.passed);

  return {
    status: passed ? "passed" : "failed",
    exitCode: passed ? EXIT_CODES.passed : EXIT_CODES.assertionFailed,
    assertions,
  };
}

module.exports = {
  EXIT_CODES,
  SCENARIOS,
  parseAcceptanceArg,
  buildStateSnapshot,
  runAcceptanceAssertions,
};
