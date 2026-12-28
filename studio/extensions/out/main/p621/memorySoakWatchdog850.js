"use strict";

/**
 * Patter v8.5.0 — Memory Soak Leak Watchdog & Self-Healing Eviction Guard
 * Tracks sliding-window heapUsed/RSS samples, detects monotonic leak slope,
 * and triggers registered cache/listener cleanup callbacks automatically.
 */

function createMemorySoakWatchdog(options = {}) {
  const windowSize = options.windowSize ?? 5;
  const maxHeapMb = options.maxHeapMb ?? 768;
  const leakSlopeThresholdMb = options.leakSlopeThresholdMb ?? 15;
  const clearHeapMb = options.clearHeapMb ?? maxHeapMb * 0.9;
  if (!Number.isSafeInteger(windowSize) || windowSize < 2 || windowSize > 10000 ||
      !Number.isFinite(maxHeapMb) || !Number.isFinite(leakSlopeThresholdMb) ||
      maxHeapMb <= 0 || leakSlopeThresholdMb <= 0 ||
      !Number.isFinite(clearHeapMb) || clearHeapMb < 0 || clearHeapMb >= maxHeapMb) {
    throw new RangeError("Invalid memory monitoring thresholds");
  }
  let alarmed = false;
  const samples = [];
  const healers = [];

  function registerHealer(name, fn) {
    healers.push({ name, fn });
  }

  function recordSample({ heapUsedMb, rssMb, activeListeners = 0, nowMs = Date.now() }) {
    if (![heapUsedMb, rssMb].every(n => Number.isFinite(n) && n >= 0) ||
        !Number.isSafeInteger(activeListeners) || activeListeners < 0 ||
        !Number.isSafeInteger(nowMs) || nowMs < 0 || nowMs < (samples.at(-1)?.nowMs ?? 0)) {
      throw new RangeError("Invalid or out-of-order memory sample");
    }
    samples.push({ heapUsedMb, rssMb, activeListeners, nowMs });
    if (samples.length > windowSize) samples.shift();

    let monotonicIncreases = 0;
    for (let i = 1; i < samples.length; i++) {
      if (samples[i].heapUsedMb > samples[i - 1].heapUsedMb) monotonicIncreases++;
    }
    const deltaMb = samples.length >= 2
      ? Number((samples[samples.length - 1].heapUsedMb - samples[0].heapUsedMb).toFixed(2))
      : 0;

    const leakSuspected = samples.length >= windowSize &&
      monotonicIncreases === samples.length - 1 &&
      deltaMb >= leakSlopeThresholdMb;
    const ceilingBreached = heapUsedMb >= maxHeapMb;

    const healedActions = [];
    const triggered = !alarmed && (leakSuspected || ceilingBreached);
    const cleared = alarmed && !leakSuspected && heapUsedMb <= clearHeapMb;
    if (cleared) alarmed = false;
    if (triggered) {
      alarmed = true;
      for (const h of healers) {
        try {
          h.fn({ heapUsedMb, rssMb, deltaMb });
          healedActions.push(h.name);
        } catch (_) {
          // isolate healer errors
        }
      }
    }

    return {
      heapUsedMb,
      rssMb,
      deltaMb,
      leakSuspected,
      ceilingBreached,
      triggered,
      cleared,
      state: alarmed ? "alarmed" : "normal",
      healedActions
    };
  }

  return { registerHealer, recordSample, getSamples: () => structuredClone(samples) };
}

module.exports = { createMemorySoakWatchdog };
