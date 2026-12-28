"use strict";

/**
 * Patter v8.1.0 — Hybrid Local/Cloud Privacy & Power-Aware Router
 * Integrates Electron powerMonitor (on-battery, on-ac, speed-limit-change),
 * localClusterRegistry810, and v7.3.0 modelRouter730 cloud fallback tiers.
 */

const { scoreComplexity } = require("./modelRouter730");
const { computeRequiredVramMb, isHealthyLocalEndpoint, MIN_COLD_VRAM_MB } = require("./localClusterRegistry810");

const PRIVACY_LEVELS = Object.freeze({
  STRICT_LOCAL: "strict_local",
  LOCAL_PREFERRED: "local_preferred",
  CLOUD_PREFERRED: "cloud_preferred"
});

const POWER_PROFILES = Object.freeze({
  AC_FULL: "ac_full",
  BATTERY_BALANCED: "battery_balanced",
  POWER_SAVER_THROTTLE: "power_saver_throttle"
});

function createPowerThermalGuard(initial = {}) {
  const state = {
    powerState: initial.powerState ?? (initial.onBattery ? "discharging" : "charging"),
    onBattery: initial.powerState ? initial.powerState === "discharging" : Boolean(initial.onBattery),
    batteryPercent: Number.isFinite(initial.batteryPercent) ? initial.batteryPercent : 100,
    cpuSpeedLimitPct: Number.isFinite(initial.cpuSpeedLimitPct) ? initial.cpuSpeedLimitPct : 100
  };

  function update(patch = {}) {
    if (typeof patch.onBattery === "boolean") {
      state.onBattery = patch.onBattery;
      state.powerState = patch.onBattery ? "discharging" : "charging";
    }
    if (patch.powerState !== undefined) {
      state.powerState = patch.powerState;
      state.onBattery = patch.powerState === "discharging";
    }
    if (Number.isFinite(patch.batteryPercent)) state.batteryPercent = Math.max(0, Math.min(100, patch.batteryPercent));
    if (Number.isFinite(patch.cpuSpeedLimitPct)) state.cpuSpeedLimitPct = Math.max(0, Math.min(100, patch.cpuSpeedLimitPct));
    return evaluate();
  }

  function evaluate() {
    let profile = POWER_PROFILES.AC_FULL;
    let maxLocalModelMb = Infinity;

    if (state.cpuSpeedLimitPct < 75 || (state.onBattery && state.batteryPercent < 30)) {
      profile = POWER_PROFILES.POWER_SAVER_THROTTLE;
      maxLocalModelMb = 0; // Block heavy local inference under severe thermal/battery constraints
    } else if (state.onBattery || state.cpuSpeedLimitPct < 85) {
      profile = POWER_PROFILES.BATTERY_BALANCED;
      maxLocalModelMb = 8192; // Allow compact <=8GB local models on battery
    }

    return {
      ...state,
      profile,
      maxLocalModelMb
    };
  }

  return { update, evaluate };
}

function selectBestLocalCandidate(registry, req, powerSnap) {
  const modelName = String(req.localModel || "qwen2.5:7b");
  const modelSizeMb = Math.max(1, Number(req.modelSizeMb || 4800));
  const endpoints = registry?.listEndpoints?.();
  const eligible = [];
  const skipReasons = [];
  if (!Array.isArray(endpoints)) return { candidate: null, skipReasons: ["invalid_registry"] };

  for (const ep of endpoints) {
    if (!isHealthyLocalEndpoint(ep)) {
      skipReasons.push("unavailable_endpoint");
      continue;
    }
    const residency = registry.getResidency(ep.endpointId, modelName);
    if (residency && residency.partiallyOffloaded) {
      skipReasons.push(`${ep.endpointId}:partially_offloaded(${residency.vramRatio})`);
      continue;
    }
    const isWarm = Boolean(residency && residency.isWarm && !residency.partiallyOffloaded);
    const requiredMb = computeRequiredVramMb(modelSizeMb, ep.backendType);
    const usableMb = Math.max(0, ep.vramFreeMb - ep.vramReserveMb);

    if (!isWarm && usableMb < Math.max(MIN_COLD_VRAM_MB, requiredMb)) {
      skipReasons.push(`${ep.endpointId}:insufficient_vram`);
      continue;
    }
    if (modelSizeMb > powerSnap.maxLocalModelMb) {
      skipReasons.push(`${ep.endpointId}:power_throttled(${powerSnap.profile})`);
      continue;
    }
    eligible.push({
      endpointId: ep.endpointId,
      backendType: ep.backendType,
      modelName,
      isWarm,
      headroomMb: isWarm ? ep.vramFreeMb : usableMb - requiredMb
    });
  }

  if (eligible.length === 0) return { candidate: null, skipReasons };

  // Prefer warm models first, then larger VRAM headroom
  eligible.sort((a, b) => {
    if (a.isWarm !== b.isWarm) return a.isWarm ? -1 : 1;
    return b.headroomMb - a.headroomMb;
  });
  return { candidate: eligible[0], skipReasons };
}

function routeHybridRequest({ registry, powerGuard, request = {} }) {
  const privacyLevel = request.privacyLevel === undefined ? PRIVACY_LEVELS.LOCAL_PREFERRED : request.privacyLevel;
  const networkOffline = Boolean(request.networkOffline || request.isOfflineMode);
  const powerSnap = powerGuard ? powerGuard.evaluate() : createPowerThermalGuard().evaluate();
  const reject = fallbackReason => ({
    targetType: "rejected", selectedTarget: null, isWarm: false, privacyLevel,
    powerProfile: powerSnap.profile, fallbackReason
  });
  if (!Object.values(PRIVACY_LEVELS).includes(privacyLevel)) return reject("INVALID_PRIVACY_LEVEL");
  if (request.modelSizeMb !== undefined && (!Number.isFinite(request.modelSizeMb) || request.modelSizeMb <= 0)) {
    return reject("INVALID_MODEL_SIZE");
  }
  if (!["charging", "discharging"].includes(powerSnap.powerState)) return reject("UNKNOWN_POWER_STATE");
  const complexity = scoreComplexity(request);

  // 1. STRICT_LOCAL: Hard privacy invariant — NEVER leak to cloud!
  if (privacyLevel === PRIVACY_LEVELS.STRICT_LOCAL) {
    const { candidate, skipReasons } = selectBestLocalCandidate(registry, request, powerSnap);
    if (candidate) {
      return {
        targetType: "local",
        selectedTarget: `${candidate.backendType}:${candidate.endpointId}/${candidate.modelName}`,
        isWarm: candidate.isWarm,
        privacyLevel,
        powerProfile: powerSnap.profile,
        fallbackReason: null
      };
    }
    return {
      targetType: "rejected",
      selectedTarget: null,
      isWarm: false,
      privacyLevel,
      powerProfile: powerSnap.profile,
      fallbackReason: `STRICT_LOCAL_NO_ELIGIBLE_ENDPOINT:${skipReasons.join(",") || "no_endpoints"}`
    };
  }

  // 2. CLOUD_PREFERRED: Route to cloud unless network is offline
  if (privacyLevel === PRIVACY_LEVELS.CLOUD_PREFERRED) {
    if (!networkOffline) {
      return {
        targetType: "cloud",
        selectedTarget: `cloud:${complexity.tier}`,
        isWarm: true,
        privacyLevel,
        powerProfile: powerSnap.profile,
        fallbackReason: null
      };
    }
    const { candidate, skipReasons } = selectBestLocalCandidate(registry, request, powerSnap);
    if (candidate) {
      return {
        targetType: "local",
        selectedTarget: `${candidate.backendType}:${candidate.endpointId}/${candidate.modelName}`,
        isWarm: candidate.isWarm,
        privacyLevel,
        powerProfile: powerSnap.profile,
        fallbackReason: "CLOUD_OFFLINE_FAILOVER_LOCAL"
      };
    }
    return {
      targetType: "rejected",
      selectedTarget: null,
      isWarm: false,
      privacyLevel,
      powerProfile: powerSnap.profile,
      fallbackReason: `OFFLINE_AND_LOCAL_UNAVAILABLE:${skipReasons.join(",")}`
    };
  }

  // A high complexity score cannot override the user's local preference.
  const { candidate, skipReasons } = selectBestLocalCandidate(registry, request, powerSnap);
  if (candidate) {
    return {
      targetType: "local",
      selectedTarget: `${candidate.backendType}:${candidate.endpointId}/${candidate.modelName}`,
      isWarm: candidate.isWarm,
      privacyLevel,
      powerProfile: powerSnap.profile,
      fallbackReason: null
    };
  }

  if (networkOffline || (request.forceLocalOnFrontier === true && complexity.tier === "tier3_frontier")) {
    return {
      targetType: "rejected",
      selectedTarget: null,
      isWarm: false,
      privacyLevel,
      powerProfile: powerSnap.profile,
      fallbackReason: `OFFLINE_AND_LOCAL_UNAVAILABLE:${skipReasons.join(",")}`
    };
  }

  return {
    targetType: "cloud",
    selectedTarget: `cloud:${complexity.tier}`,
    isWarm: true,
    privacyLevel,
    powerProfile: powerSnap.profile,
    fallbackReason: `LOCAL_FALLBACK_TO_CLOUD:${skipReasons.join(",") || "no_endpoints"}`
  };
}

module.exports = {
  PRIVACY_LEVELS,
  POWER_PROFILES,
  createPowerThermalGuard,
  routeHybridRequest
};
