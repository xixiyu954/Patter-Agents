"use strict";

/**
 * Patter v8.5.0 — Deterministic Chaos Fault Injector & Node.js Runtime Security Floor Checker
 * Verifies resilience under transient faults and checks Node.js 2026-10-21 security baseline
 * (22.x >= 22.23.4, 24.x >= 24.22.1, 26.x >= 26.12.1; flags EOL <= 20.x).
 */

function checkNodeRuntimeSecurityFloor(versionStr) {
  const m = String(versionStr || "").replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return { ok: false, status: "invalid", reason: "Unparseable version" };
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (major <= 20) return { ok: false, status: "eol", reason: `Node ${major}.x is EOL` };
  if (major === 22) {
    const ok = minor > 23 || (minor === 23 && patch >= 4);
    return { ok, status: ok ? "patched" : "vulnerable", floor: "22.23.4" };
  }
  if (major === 24) {
    const ok = minor > 22 || (minor === 22 && patch >= 1);
    return { ok, status: ok ? "patched" : "vulnerable", floor: "24.22.1" };
  }
  if (major >= 26) {
    const ok = major > 26 || minor > 12 || (minor === 12 && patch >= 1);
    return { ok, status: ok ? "patched" : "vulnerable", floor: "26.12.1" };
  }
  return { ok: false, status: "unsupported_odd", reason: `Odd Node ${major}.x line` };
}

function createChaosFaultInjector(schedule = []) {
  // schedule: array of { attempt: number, fault: 'timeout' | 'rate_limit' | 'ok' }
  const plan = new Map(schedule.map((s) => [s.attempt, s.fault]));
  async function runWithChaos(fn, { maxRetries = 3 } = {}) {
    if (!Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 1000) {
      throw new RangeError("maxRetries must be an integer from 0 to 1000");
    }
    let attempts = 0;
    let injected = 0;
    let lastErr = null;
    for (let i = 1; i <= maxRetries + 1; i++) {
      attempts++;
      const fault = plan.get(attempts) || "ok";
      try {
        if (fault === "timeout") {
          injected++;
          throw new Error("CHAOS_INJECTED_TIMEOUT");
        }
        if (fault === "rate_limit") {
          injected++;
          throw new Error("CHAOS_INJECTED_429");
        }
        const value = await fn(attempts);
        return { ok: true, value, attempts, injected };
      } catch (err) {
        lastErr = err;
      }
    }
    return { ok: false, error: lastErr ? lastErr.message : "UNKNOWN", attempts, injected };
  }

  return { runWithChaos };
}

module.exports = {
  checkNodeRuntimeSecurityFloor,
  createChaosFaultInjector
};
