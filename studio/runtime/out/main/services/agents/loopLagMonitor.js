// out/main/services/agents/loopLagMonitor.js
"use strict";

function createLoopLagMonitor(options = {}) {
  const intervalMs = Number.isFinite(options.intervalMs)
    ? Math.max(10, Math.trunc(options.intervalMs))
    : 1_000;

  const thresholdMs = Number.isFinite(options.thresholdMs)
    ? Math.max(1, Math.trunc(options.thresholdMs))
    : 2_000;

  let running = false;
  let mode = "stopped";
  let timer = null;
  let worker = null;
  let epoch = 0;
  let latest = 0;
  let maximum = 0;
  let detected = 0;
  let lastSampleAt = 0;
  let lastDetectedAt = 0;
  let samples = 0;

  function record(value) {
    if (!running) return;

    latest = Math.max(0, Math.round(Number(value) || 0));
    maximum = Math.max(maximum, latest);
    samples += 1;
    lastSampleAt = Date.now();

    if (latest < thresholdMs) return;

    detected += 1;
    lastDetectedAt = lastSampleAt;

    if (typeof options.onLag === "function") {
      try {
        const output = options.onLag(latest, {
          mode,
          timestamp: lastSampleAt,
          thresholdMs
        });

        if (output && typeof output.then === "function") {
          void Promise.resolve(output).catch(() => undefined);
        }
      } catch {
        // Diagnostic callbacks are isolated.
      }
    }
  }

  function startLocal(token) {
    if (!running || token !== epoch || timer) return;

    mode = "local";
    let expected = Date.now() + intervalMs;

    timer = setInterval(() => {
      if (!running || token !== epoch) return;
      const now = Date.now();
      record(Math.max(0, now - expected));
      expected = now + intervalMs;
    }, intervalMs);

    if (typeof timer.unref === "function") timer.unref();
  }

  function terminate(target) {
    if (!target) return;

    try {
      const output = target.terminate();
      if (output && typeof output.catch === "function") {
        void output.catch(() => undefined);
      }
    } catch {
      // An exited worker does not need termination.
    }
  }

  function start() {
    if (running) return;

    running = true;
    epoch += 1;
    const token = epoch;

    try {
      const { Worker } = require("node:worker_threads");
      if (typeof Worker !== "function") {
        startLocal(token);
        return;
      }

      const instance = new Worker(require.resolve("./loopLagWorker.js"), {
        workerData: {
          patterWorker: "p621-loop-lag",
          intervalMs
        }
      });

      worker = instance;
      mode = "worker";

      function fallback() {
        if (!running || token !== epoch || worker !== instance) return;
        worker = null;
        terminate(instance);
        startLocal(token);
      }

      instance.on("message", (message) => {
        if (
          !running ||
          token !== epoch ||
          worker !== instance ||
          message?.type !== "probe" ||
          !Number.isFinite(message.sentAt)
        ) return;

        record(Date.now() - message.sentAt);

        try {
          instance.postMessage({
            type: "ack",
            sequence: message.sequence
          });
        } catch {
          fallback();
        }
      });

      instance.on("error", fallback);
      instance.on("exit", fallback);

      if (typeof instance.unref === "function") instance.unref();
    } catch {
      if (worker) {
        terminate(worker);
        worker = null;
      }
      startLocal(token);
    }
  }

  function stop() {
    if (!running && !timer && !worker) return;

    running = false;
    epoch += 1;
    mode = "stopped";

    if (timer) clearInterval(timer);
    timer = null;

    const instance = worker;
    worker = null;

    if (instance) {
      try {
        instance.postMessage({ type: "stop" });
      } catch {
        // Already stopped.
      }
      terminate(instance);
    }
  }

  function lastLagMs() {
    return latest;
  }

  function snapshot() {
    return {
      running,
      mode,
      intervalMs,
      thresholdMs,
      lastLagMs: latest,
      maxLagMs: maximum,
      detected,
      samples,
      lastSampleAt,
      lastDetectedAt
    };
  }

  return { start, stop, lastLagMs, snapshot };
}

module.exports = { createLoopLagMonitor };
