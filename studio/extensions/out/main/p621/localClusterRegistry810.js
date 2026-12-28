"use strict";

/**
 * Patter v8.1.0 — Local Model Cluster Registry (Ollama / llama.cpp / vLLM)
 * Implements:
 *  - Backend-specific VRAM headroom modeling (vLLM paged KV cache > Ollama > llama.cpp)
 *  - Warm/cold detection & <90% VRAM partial-offload eviction guard (JunOS pattern)
 *  - Liveness vs inference readiness separation (prevents ollama-herd fast-/api/ps false-healthy trap)
 *  - Idempotent cold-start prewarm planner
 */

const BACKEND_VRAM_MULTIPLIERS = Object.freeze({
  llamacpp: 1.05,
  ollama: 1.10,
  vllm: 1.25
});

const PARTIAL_OFFLOAD_MIN_RATIO = 0.90;
const MIN_COLD_VRAM_MB = 1024;
const validMb = value => Number.isFinite(value) && value >= 0;

function isLocalUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
      (["localhost", "[::1]"].includes(url.hostname) || /^127\.\d+\.\d+\.\d+$/.test(url.hostname));
  } catch {
    return false;
  }
}

function isHealthyLocalEndpoint(ep) {
  return ep && typeof ep.endpointId === "string" && ep.endpointId.length > 0 &&
    ep.status === "healthy" && ep.livenessOk === true && isLocalUrl(ep.baseUrl) &&
    Object.hasOwn(BACKEND_VRAM_MULTIPLIERS, ep.backendType) &&
    validMb(ep.vramTotalMb) && validMb(ep.vramFreeMb) && validMb(ep.vramReserveMb) &&
    ep.vramTotalMb >= ep.vramFreeMb;
}

function computeRequiredVramMb(modelSizeMb, backendType) {
  const mult = BACKEND_VRAM_MULTIPLIERS[backendType] || 1.15;
  return Math.ceil(Math.max(0, Number(modelSizeMb || 0)) * mult);
}

function inspectModelResidency(entry = {}) {
  const sizeMb = Math.max(1, Number(entry.sizeMb || 0));
  const vramMb = Math.max(0, Number(entry.vramMb || 0));
  const vramRatio = Math.min(1, Number((vramMb / sizeMb).toFixed(4)));
  const isWarm = Boolean(entry.isWarm);
  const partiallyOffloaded = isWarm && vramRatio < PARTIAL_OFFLOAD_MIN_RATIO;
  return {
    endpointId: String(entry.endpointId || ""),
    modelName: String(entry.modelName || ""),
    sizeMb,
    vramMb,
    vramRatio,
    isWarm,
    partiallyOffloaded,
    evictRecommended: partiallyOffloaded,
    evictPayload: partiallyOffloaded ? { model: String(entry.modelName || ""), keep_alive: 0 } : null
  };
}

function createLocalClusterRegistry(options = {}) {
  const maxInferenceFailures = Number.isFinite(options.maxInferenceFailures) ? options.maxInferenceFailures : 2;
  const endpoints = new Map();
  const residencies = new Map(); // endpointId -> modelName -> last verified residency

  function registerEndpoint(ep) {
    if (typeof ep?.endpointId !== "string" || !ep.endpointId.trim()) throw new TypeError("endpointId is required");
    const backendType = ep.backendType || "ollama";
    if (!Object.hasOwn(BACKEND_VRAM_MULTIPLIERS, backendType)) {
      throw new RangeError(`Unsupported backendType: ${backendType}`);
    }
    const total = ep.vramTotalMb === undefined ? ep.vramFreeMb : ep.vramTotalMb;
    const reserve = ep.vramReserveMb === undefined ? 1024 : ep.vramReserveMb;
    if (!validMb(total) || !validMb(ep.vramFreeMb) || ep.vramFreeMb > total || !validMb(reserve)) {
      throw new RangeError("Invalid endpoint VRAM");
    }
    const baseUrl = ep.baseUrl ?? "http://127.0.0.1:11434";
    if (!isLocalUrl(baseUrl)) throw new TypeError("Expected a loopback endpoint");
    const record = {
      endpointId: String(ep.endpointId),
      backendType,
      baseUrl: String(baseUrl),
      vramTotalMb: total,
      vramFreeMb: ep.vramFreeMb,
      vramReserveMb: reserve,
      status: ep.status || "healthy",
      livenessOk: ep.status !== "offline",
      inferenceFailures: 0,
      lastProbeMs: Number.isFinite(ep.nowMs) ? ep.nowMs : Date.now(),
      lastError: null
    };
    endpoints.set(record.endpointId, record);
    residencies.delete(record.endpointId);
    return { ...record };
  }

  /**
   * Lightweight liveness probe (/api/ps or /v1/models).
   * Intentionally DOES NOT clear inferenceFailures when endpoint is already degraded
   * (prevents ollama-herd trap where /api/ps replies in <1ms while inference hangs).
   */
  function recordProbeResult(endpointId, probe = {}) {
    const ep = endpoints.get(endpointId);
    if (!ep) throw new Error(`Unknown endpoint: ${endpointId}`);
    if (probe.vramFreeMb !== undefined && (!validMb(probe.vramFreeMb) || probe.vramFreeMb > ep.vramTotalMb)) {
      throw new RangeError("Invalid probe VRAM");
    }
    if (typeof probe.ok !== "boolean") throw new TypeError("Expected a boolean probe outcome");
    if (probe.loadedModels !== undefined && !Array.isArray(probe.loadedModels)) throw new TypeError("Invalid loadedModels");
    const fresh = new Map();
    if (probe.ok && probe.loadedModels) {
      for (const m of probe.loadedModels) {
        if (typeof m?.modelName !== "string" || !m.modelName.trim() || !validMb(m.sizeMb) || m.sizeMb === 0 ||
            !validMb(m.vramMb) || m.vramMb > ep.vramTotalMb) throw new RangeError("Invalid model residency");
        fresh.set(m.modelName, inspectModelResidency({ ...m, endpointId, isWarm: true }));
      }
    }
    ep.lastProbeMs = Number.isFinite(probe.nowMs) ? probe.nowMs : Date.now();
    if (probe.vramFreeMb !== undefined) ep.vramFreeMb = probe.vramFreeMb;

    if (probe.ok === false) {
      ep.livenessOk = false;
      ep.status = "offline";
      ep.lastError = String(probe.error || "probe_failed");
    } else {
      ep.livenessOk = true;
      if (ep.inferenceFailures < maxInferenceFailures) {
        ep.status = "healthy";
      } else {
        ep.status = "degraded";
      }
    }

    if (!probe.ok || probe.loadedModels) residencies.set(endpointId, fresh);
    return { ...ep };
  }

  function recordInferenceOutcome(endpointId, outcome = {}) {
    const ep = endpoints.get(endpointId);
    if (!ep) throw new Error(`Unknown endpoint: ${endpointId}`);
    if (outcome.ok) {
      ep.inferenceFailures = 0;
      ep.lastError = null;
      if (ep.livenessOk) ep.status = "healthy";
    } else {
      ep.inferenceFailures += 1;
      ep.lastError = String(outcome.error || "inference_failed");
      if (ep.inferenceFailures >= maxInferenceFailures) {
        ep.status = "degraded";
      }
    }
    return { ...ep };
  }

  function getResidency(endpointId, modelName) {
    return structuredClone(residencies.get(endpointId)?.get(modelName) ?? null);
  }

  function listEndpoints() {
    return Array.from(endpoints.values()).map((ep) => ({ ...ep }));
  }

  function planPrewarm(req = {}) {
    const modelName = String(req.modelName || "");
    const modelSizeMb = req.modelSizeMb === undefined ? 4096 : req.modelSizeMb;
    if (!modelName.trim() || !validMb(modelSizeMb) || modelSizeMb === 0) throw new RangeError("Invalid model request");
    const keepAliveSec = Number.isFinite(req.keepAliveSec) ? req.keepAliveSec : 300;
    const candidates = [];

    for (const ep of endpoints.values()) {
      if (!isHealthyLocalEndpoint(ep)) continue;
      const res = getResidency(ep.endpointId, modelName);
      if (res?.partiallyOffloaded) continue;
      if (res && res.isWarm && !res.partiallyOffloaded) {
        return {
          action: "already_warm",
          endpointId: ep.endpointId,
          backendType: ep.backendType,
          modelName,
          vramRatio: res.vramRatio
        };
      }
      const requiredMb = computeRequiredVramMb(modelSizeMb, ep.backendType);
      const usableVramMb = Math.max(0, ep.vramFreeMb - ep.vramReserveMb);
      if (usableVramMb >= Math.max(MIN_COLD_VRAM_MB, requiredMb)) {
        candidates.push({ ep, requiredMb, headroomMb: usableVramMb - requiredMb });
      }
    }

    if (candidates.length === 0) {
      return {
        action: "insufficient_vram",
        endpointId: null,
        modelName,
        reason: "No healthy local endpoint meets VRAM headroom budget"
      };
    }

    candidates.sort((a, b) => b.headroomMb - a.headroomMb);
    const best = candidates[0];
    return {
      action: "prewarm",
      endpointId: best.ep.endpointId,
      backendType: best.ep.backendType,
      modelName,
      requiredVramMb: best.requiredMb,
      headroomMb: best.headroomMb,
      requestPayload: best.ep.backendType === "ollama"
        ? { endpoint: "/api/generate", model: modelName, prompt: "", keep_alive: `${keepAliveSec}s` }
        : { endpoint: "/v1/models", model: modelName, warmProbe: true }
    };
  }

  return {
    registerEndpoint,
    recordProbeResult,
    recordInferenceOutcome,
    getResidency,
    listEndpoints,
    planPrewarm
  };
}

module.exports = {
  MIN_COLD_VRAM_MB,
  isHealthyLocalEndpoint,
  BACKEND_VRAM_MULTIPLIERS,
  PARTIAL_OFFLOAD_MIN_RATIO,
  computeRequiredVramMb,
  inspectModelResidency,
  createLocalClusterRegistry
};
