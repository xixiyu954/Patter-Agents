// out/main/services/agents/loopLagWorker.js
"use strict";

function runLoopLagWorker(port, intervalMs) {
  if (!port || typeof port.postMessage !== "function") return;

  const interval = Number.isFinite(intervalMs)
    ? Math.max(10, Math.trunc(intervalMs))
    : 1_000;

  let stopped = false;
  let pending = false;
  let sequence = 0;

  function probe() {
    if (stopped || pending) return;

    pending = true;
    sequence += 1;

    try {
      port.postMessage({
        type: "probe",
        sequence,
        sentAt: Date.now()
      });
    } catch {
      stop();
    }
  }

  const timer = setInterval(probe, interval);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);

    try {
      port.close();
    } catch {
      // The parent may already have disconnected.
    }
  }

  port.on("message", (message) => {
    if (!message || typeof message !== "object") return;

    if (message.type === "stop") {
      stop();
    } else if (
      message.type === "ack" &&
      message.sequence === sequence
    ) {
      pending = false;
    }
  });

  port.on("close", stop);
  probe();
}

module.exports = { runLoopLagWorker };

// Requiring this file on the main thread is deliberately inert.
try {
  const {
    isMainThread,
    parentPort,
    workerData
  } = require("node:worker_threads");

  if (
    !isMainThread &&
    parentPort &&
    workerData?.patterWorker === "p621-loop-lag"
  ) {
    runLoopLagWorker(parentPort, workerData.intervalMs);
  }
} catch {
  // worker_threads may be unavailable in constrained runtimes.
}
