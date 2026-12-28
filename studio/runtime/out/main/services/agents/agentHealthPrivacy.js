// out/main/services/agents/agentHealthPrivacy.js
"use strict";

const SECRET_PATTERN =
  /(?:\bBearer\s+|\bBasic\s+[A-Za-z0-9+/=]+|(?:sk|rk|pk|ghp|gho|xox[baprs])[-_][A-Za-z0-9._-]{6,}|AKIA[A-Z0-9]{16}|-----BEGIN|(?:api[_-]?key|access[_-]?token|password|authorization|secret)\s*[:=]|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)/i;

const EVENTS = new Set([
  "heartbeat_missed",
  "heartbeat_restored",
  "frozen",
  "restart_started",
  "restart_failed",
  "recovered",
  "quarantined"
]);

const HEALTH = new Set([
  "idle",
  "running",
  "waiting_user",
  "stalled",
  "restarting",
  "quarantined"
]);

const REASONS = new Set([
  "heartbeat_timeout",
  "heartbeat_received",
  "progress_stall",
  "restart_budget_exhausted",
  "restart_handler_unavailable",
  "restart_rejected",
  "restart_exception",
  "restart_failed",
  "side_effect_confirmation_required",
  "instance_recovered"
]);

const ACTIONS = new Set([
  "none",
  "recheck",
  "inspect_instance",
  "restart_instance_only",
  "restart_instance",
  "stop_recovery",
  "manual_intervention",
  "await_confirmation",
  "resume_checkpoint"
]);

const STEP_LABELS = new Set([
  "等待模型响应",
  "模型请求",
  "模型响应",
  "生成中",
  "执行",
  "执行中",
  "工具执行",
  "工具执行中",
  "工具执行完成",
  "工具执行结束",
  "等待审批",
  "审批完成",
  "等待用户确认",
  "发送消息",
  "准备执行",
  "任务启动",
  "舰队执行",
  "舰队进度",
  "步骤切换",
  "恢复实例",
  "恢复检查点",
  "完成",
  "model",
  "tool",
  "approval",
  "worker",
  "running"
]);

function safeId(value, fallback = "") {
  if (
    typeof value !== "string" &&
    typeof value !== "number"
  ) return fallback;

  const text = String(value);

  if (
    !text ||
    text.length > 192 ||
    SECRET_PATTERN.test(text) ||
    !/^[\p{L}\p{N}_.:@/-]+$/u.test(text)
  ) {
    return fallback;
  }

  return text;
}

function safeLabel(value, fallback = "") {
  if (typeof value !== "string") return fallback;

  const text = value.trim();
  if (
    !text ||
    text.length > 80 ||
    SECRET_PATTERN.test(text) ||
    !/^[\p{L}\p{N} _.·()（）+#/-]+$/u.test(text)
  ) {
    return fallback;
  }

  return text;
}

function safeStepLabel(value) {
  return STEP_LABELS.has(value) ? value : value ? "步骤切换" : "";
}

function numeric(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : fallback;
}

function safeSnapshot(entry) {
  const agentId = safeId(entry.agentId, "unknown");

  return {
    runId: safeId(entry.runId, "unknown"),
    agentId,
    agentName: safeLabel(entry.agentName, agentId),
    taskId: safeId(entry.taskId),
    stepId: safeId(entry.stepId),
    stepName: safeStepLabel(entry.stepName),
    health: HEALTH.has(entry.health) ? entry.health : "idle",
    generation: numeric(entry.generation, 1),
    restartCount: numeric(entry.restartCount),
    needsConfirmation: entry.needsConfirmation === true,
    sideEffectPending: entry.sideEffectPending === true,
    lastHeartbeatAt: numeric(entry.lastHeartbeatAt),
    lastProgressAt: numeric(entry.lastProgressAt),
    failureType: entry.failureType === "watchdog_timeout"
      ? "watchdog_timeout"
      : null
  };
}

function safeEvent(entry) {
  const agentId = safeId(entry.agentId, "unknown");

  // Never spread runtime metadata, errors, checkpoints, prompts or tool inputs.
  return {
    timestamp: numeric(entry.timestamp),
    event: EVENTS.has(entry.event) ? entry.event : "frozen",
    agentId,
    agentName: safeLabel(entry.agentName, agentId),
    taskId: safeId(entry.taskId),
    runId: safeId(entry.runId, "unknown"),
    generation: numeric(entry.generation, 1),
    stepId: safeId(entry.stepId),
    stepName: safeStepLabel(entry.stepName),
    healthState: HEALTH.has(entry.healthState) ? entry.healthState : "idle",
    lastHeartbeatAt: numeric(entry.lastHeartbeatAt),
    lastProgressAt: numeric(entry.lastProgressAt),
    reason: REASONS.has(entry.reason) ? entry.reason : "unknown",
    restartCount: numeric(entry.restartCount),
    recoveryAction: ACTIONS.has(entry.recoveryAction)
      ? entry.recoveryAction
      : "none",
    failureType: entry.failureType === "watchdog_timeout"
      ? "watchdog_timeout"
      : null
  };
}

module.exports = {
  safeId,
  safeLabel,
  safeStepLabel,
  safeSnapshot,
  safeEvent
};
