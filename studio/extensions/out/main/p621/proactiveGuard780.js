"use strict";

function createPowerLifecycleGuard() {
  let appReady = false;
  let listenersAttached = false;
  const state = {
    suspended: false,
    screenLocked: false,
    onBattery: false,
    thermalState: "nominal"
  };

  function markAppReady() {
    appReady = true;
  }

  function attachPowerMonitor(powerMonitorLike) {
    // Guard against Electron #40694 SIGTRAP crash when registering powerMonitor before app.whenReady()
    if (!appReady) {
      throw new Error("powerMonitor listeners must only be attached after app.whenReady()");
    }
    if (listenersAttached) return { attached: true, alreadyAttached: true };
    if (typeof powerMonitorLike?.on !== "function") {
      return { attached: false, alreadyAttached: false };
    }
    powerMonitorLike.on("suspend", () => { state.suspended = true; });
    powerMonitorLike.on("resume", () => { state.suspended = false; });
    powerMonitorLike.on("lock-screen", () => { state.screenLocked = true; });
    powerMonitorLike.on("unlock-screen", () => { state.screenLocked = false; });
    powerMonitorLike.on("on-battery", () => { state.onBattery = true; });
    powerMonitorLike.on("on-ac", () => { state.onBattery = false; });
    listenersAttached = true;
    return { attached: true, alreadyAttached: false };
  }

  function updateState(patch) {
    Object.assign(state, patch || {});
  }

  function getState() {
    return { ...state, appReady, listenersAttached };
  }

  return { markAppReady, attachPowerMonitor, updateState, getState };
}

function evaluateBackgroundExecution(trigger, runtime) {
  const blocked = reason => ({ allowed: false, decision: "blocked", reason });
  if (!runtime || typeof runtime !== "object") return blocked("invalid_runtime");
  const nowMs = runtime.nowMs === undefined ? Date.now() : runtime.nowMs;
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) return blocked("invalid_clock");

  if (runtime.killSwitchActive) {
    return { allowed: false, decision: "blocked", reason: "global_kill_switch_active" };
  }
  if (trigger?.enabled !== true) {
    return { allowed: false, decision: "blocked", reason: "trigger_disabled" };
  }
  if (runtime.suspended) {
    return { allowed: false, decision: "deferred", reason: "system_suspended" };
  }
  if (trigger.permissionExpiresAt !== undefined &&
      (!Number.isSafeInteger(trigger.permissionExpiresAt) || nowMs >= trigger.permissionExpiresAt)) {
    return { allowed: false, decision: "blocked", reason: "permission_ttl_expired" };
  }
  // Claude Cowork desktop safety rule: never click/type GUI while screen is locked
  if (trigger.requiresGui && runtime.screenLocked) {
    return { allowed: false, decision: "deferred", reason: "gui_blocked_while_screen_locked" };
  }
  if (trigger.heavyTask && (runtime.onBattery || runtime.thermalState === "critical")) {
    return { allowed: false, decision: "deferred", reason: "power_or_thermal_throttle" };
  }
  if (trigger.permissionExpiresAt === undefined) return blocked("permission_required");
  for (const count of [trigger.maxDailyRuns, runtime.runsToday]) {
    if (count !== undefined && (!Number.isSafeInteger(count) || count < 0)) return blocked("invalid_run_count");
  }
  for (const amount of [trigger.dailyBudgetUsd, runtime.spendTodayUsd]) {
    if (amount !== undefined && (!Number.isFinite(amount) || amount < 0)) return blocked("invalid_budget");
  }
  if (typeof trigger.maxDailyRuns === "number" && (runtime.runsToday || 0) >= trigger.maxDailyRuns) {
    return { allowed: false, decision: "blocked", reason: "daily_run_cap_reached" };
  }
  if (typeof trigger.dailyBudgetUsd === "number" && (runtime.spendTodayUsd || 0) >= trigger.dailyBudgetUsd) {
    return { allowed: false, decision: "blocked", reason: "daily_budget_exhausted" };
  }

  return { allowed: true, decision: "execute", reason: "ok" };
}

function isWithinQuietHours(localHour, quietStartHour, quietEndHour) {
  if (quietStartHour === quietEndHour) return false;
  if (quietStartHour > quietEndHour) {
    return localHour >= quietStartHour || localHour < quietEndHour;
  }
  return localHour >= quietStartHour && localHour < quietEndHour;
}

function routeProactiveBriefing(briefing, options = {}) {
  const localHour = options.localHour ?? 12;
  const quietStartHour = options.quietStartHour ?? 23;
  const quietEndHour = options.quietEndHour ?? 7;
  const priority = briefing.priority || "normal";

  const inQuiet = isWithinQuietHours(localHour, quietStartHour, quietEndHour);
  if (inQuiet && priority !== "urgent") {
    return {
      deliverNow: false,
      deferredQuietHours: true,
      briefingId: briefing.briefingId,
      reason: "deferred_to_morning_digest"
    };
  }

  return {
    deliverNow: true,
    deferredQuietHours: false,
    briefingId: briefing.briefingId,
    reason: priority === "urgent" && inQuiet ? "urgent_bypass_quiet_hours" : "active_window"
  };
}

module.exports = {
  createPowerLifecycleGuard,
  evaluateBackgroundExecution,
  isWithinQuietHours,
  routeProactiveBriefing
};
