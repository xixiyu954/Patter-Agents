"use strict";

/**
 * Patter v7.0.0 — Electron Boot Profiler, Lazy Module Loader & SQLite WAL/Integrity Optimizer
 */

const SQLITE_TUNING_PRAGMAS = Object.freeze([
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  "PRAGMA temp_store = MEMORY;",
  "PRAGMA mmap_size = 268435456;",
  "PRAGMA busy_timeout = 5000;",
  "PRAGMA cache_size = -32000;"
]);

const DEFAULT_PERF_BUDGET = Object.freeze({
  maxBootMs: 1800,
  maxIdleRssMb: 450,
  maxHeapUsedMb: 220
});

/**
 * Applies SQLite WAL & performance PRAGMAs and verifies database integrity.
 * Works with Node 22+ node:sqlite DatabaseSync or compatible test mocks.
 */
function tuneAndVerifySqlite(sqlite, options = {}) {
  if (!sqlite || typeof sqlite.exec !== "function") {
    throw new TypeError("tuneAndVerifySqlite requires a DatabaseSync-compatible handle");
  }
  const applied = [];
  for (const pragma of SQLITE_TUNING_PRAGMAS) {
    sqlite.exec(pragma);
    applied.push(pragma);
  }

  let integrityOk = true;
  let integrityDetail = "ok";
  if (typeof sqlite.prepare === "function") {
    const checkSql = options.fullCheck ? "PRAGMA integrity_check;" : "PRAGMA quick_check;";
    try {
      const row = sqlite.prepare(checkSql).get();
      const firstVal = row ? Object.values(row)[0] : "ok";
      integrityOk = String(firstVal).toLowerCase() === "ok";
      integrityDetail = String(firstVal);
    } catch (err) {
      integrityOk = false;
      integrityDetail = err && err.message ? err.message : String(err);
    }
  }

  try {
    sqlite.exec("PRAGMA optimize;");
  } catch {
    // Non-fatal on restricted environments
  }

  return {
    appliedCount: applied.length,
    journalMode: "wal",
    integrityOk,
    integrityDetail
  };
}

/**
 * Lightweight main-process cold-boot stage profiler & memory budget evaluator.
 */
function createBootProfiler(budget = DEFAULT_PERF_BUDGET) {
  const startNs = process.hrtime.bigint();
  const marks = [];

  function mark(stage) {
    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    const entry = { stage: String(stage), elapsedMs: Math.round(elapsedMs * 100) / 100 };
    marks.push(entry);
    return entry;
  }

  function snapshot(ipcModulesLoaded = 0) {
    const mem = process.memoryUsage();
    const bootMs = marks.length ? marks[marks.length - 1].elapsedMs : Math.round((Number(process.hrtime.bigint() - startNs) / 1e6) * 100) / 100;
    const rssMb = Math.round((mem.rss / (1024 * 1024)) * 100) / 100;
    const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 100) / 100;
    const warnings = [];
    if (bootMs > budget.maxBootMs) warnings.push(`boot_ms ${bootMs} exceeds budget ${budget.maxBootMs}`);
    if (rssMb > budget.maxIdleRssMb) warnings.push(`rss_mb ${rssMb} exceeds budget ${budget.maxIdleRssMb}`);
    if (heapUsedMb > budget.maxHeapUsedMb) warnings.push(`heap_used_mb ${heapUsedMb} exceeds budget ${budget.maxHeapUsedMb}`);

    return {
      bootMs,
      rssMb,
      heapUsedMb,
      ipcModulesLoaded,
      marks: marks.slice(),
      withinBudget: warnings.length === 0,
      warnings
    };
  }

  return { mark, snapshot };
}

/**
 * Defers heavy feature module require() until first IPC invocation to slash cold-start latency.
 */
function createLazyModuleLoader(factories) {
  const cache = new Map();
  const loadTimesMs = new Map();

  function get(name) {
    if (cache.has(name)) return cache.get(name);
    const factory = Object.hasOwn(factories,name) ? factories[name] : undefined;
    if (typeof factory !== "function") {
      throw new Error(`Unknown lazy module: ${name}`);
    }
    const t0 = process.hrtime.bigint();
    const instance = factory();
    const dt = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    cache.set(name, instance);
    loadTimesMs.set(name, dt);
    return instance;
  }

  function isLoaded(name) {
    return cache.has(name);
  }

  function stats() {
    return {
      registered: Object.keys(factories),
      loaded: Array.from(cache.keys()),
      loadTimesMs: Object.fromEntries(loadTimesMs.entries())
    };
  }

  return { get, isLoaded, stats };
}

module.exports = {
  SQLITE_TUNING_PRAGMAS,
  DEFAULT_PERF_BUDGET,
  tuneAndVerifySqlite,
  createBootProfiler,
  createLazyModuleLoader
};
