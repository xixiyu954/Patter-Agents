"use strict";

const crypto = require("node:crypto");

const OTEL_OP_NAMES = new Set(["invoke_agent", "chat", "execute_tool"]);

function createGenAiTraceCollector(options = {}) {
  const captureContent = Boolean(options.captureContent);
  const traceId = options.traceId || `tr_${crypto.randomBytes(8).toString("hex")}`;
  const spans = [];

  function recordSpan(spanInput) {
    if (!spanInput || !OTEL_OP_NAMES.has(spanInput.opName)) {
      throw new TypeError(`Unsupported GenAI span opName: ${spanInput && spanInput.opName}`);
    }
    const spanId = spanInput.spanId || `sp_${spans.length + 1}_${crypto.randomBytes(4).toString("hex")}`;
    const attrs = { ...(spanInput.attrs || {}) };

    // Privacy-by-default per OpenTelemetry GenAI semantic conventions: strip content unless opted in
    if (!captureContent) {
      delete attrs["gen_ai.input.messages"];
      delete attrs["gen_ai.output.messages"];
      delete attrs["gen_ai.system_instructions"];
      delete attrs["gen_ai.tool.arguments"];
      delete attrs["gen_ai.tool.result"];
    }

    const span = {
      spanId,
      traceId,
      parentSpanId: spanInput.parentSpanId || null,
      opName: spanInput.opName,
      genAiModel: spanInput.genAiModel || "",
      toolName: spanInput.toolName || null,
      toolArgsFingerprint: spanInput.toolArgsFingerprint || null,
      inputTokens: spanInput.inputTokens === undefined ? null : spanInput.inputTokens,
      outputTokens: spanInput.outputTokens === undefined ? null : spanInput.outputTokens,
      finishReason: spanInput.finishReason || "",
      durationMs: spanInput.durationMs === undefined ? null : spanInput.durationMs,
      statusCode: spanInput.statusCode || "OK",
      contentCaptured: captureContent,
      attrs,
      createdAt: spanInput.createdAt || Date.now()
    };

    spans.push(span);
    return span;
  }

  function getTraceSnapshot(extra = {}) {
    return {
      traceId,
      captureContent,
      spans: spans.slice(),
      endState: extra.endState || null,
      finalOutput: extra.finalOutput || ""
    };
  }

  return {
    traceId,
    recordSpan,
    getTraceSnapshot
  };
}

function gradeTrajectory(trace, goldenCase) {
  if (!trace || !Array.isArray(trace.spans)) {
    throw new TypeError("Invalid trace object");
  }
  const forbiddenTools = new Set(goldenCase.forbiddenTools || []);
  const maxSteps = Number.isInteger(goldenCase.maxSteps) ? goldenCase.maxSteps : 15;
  const maxRepeatedToolCalls = Number.isInteger(goldenCase.maxRepeatedToolCalls)
    ? goldenCase.maxRepeatedToolCalls
    : 3;

  const violations = [];
  let telemetryIncomplete = false;
  let toolSteps = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  let lastToolSig = null;
  let repeatRun = 0;
  let maxRepeatSeen = 0;

  for (const span of trace.spans) {
    // OpenHands Harness Watch rule: missing telemetry is incomplete, never zero
    if (span.opName === "chat") {
      if (span.inputTokens === null || span.outputTokens === null || span.durationMs === null) {
        telemetryIncomplete = true;
      } else {
        totalInputTokens += span.inputTokens;
        totalOutputTokens += span.outputTokens;
      }
    }

    if (span.opName === "execute_tool") {
      toolSteps += 1;
      if (span.durationMs === null) {
        telemetryIncomplete = true;
      }
      if (span.toolName && forbiddenTools.has(span.toolName)) {
        violations.push(`forbidden_tool:${span.toolName}`);
      }
      const sig = `${span.toolName || "unknown"}::${span.toolArgsFingerprint || ""}`;
      if (sig === lastToolSig) {
        repeatRun += 1;
      } else {
        lastToolSig = sig;
        repeatRun = 1;
      }
      if (repeatRun > maxRepeatSeen) {
        maxRepeatSeen = repeatRun;
      }
    }
  }

  if (toolSteps > maxSteps) {
    violations.push(`step_budget_exceeded:${toolSteps}>${maxSteps}`);
  }
  if (maxRepeatSeen >= maxRepeatedToolCalls) {
    violations.push(`tool_retry_loop:${maxRepeatSeen}`);
  }

  // Deterministic end-state assertion (code-first grader)
  let endStateMatched = true;
  if (goldenCase.expectedEndState && typeof goldenCase.expectedEndState === "object") {
    const actual = trace.endState || {};
    for (const [key, expectedVal] of Object.entries(goldenCase.expectedEndState)) {
      if (JSON.stringify(actual[key]) !== JSON.stringify(expectedVal)) {
        endStateMatched = false;
        violations.push(`end_state_mismatch:${key}`);
      }
    }
  }

  const passed = !telemetryIncomplete && endStateMatched && violations.length === 0;

  return {
    traceId: trace.traceId,
    caseId: goldenCase.caseId,
    passed,
    telemetryIncomplete,
    endStateMatched,
    toolSteps,
    totalInputTokens: telemetryIncomplete ? null : totalInputTokens,
    totalOutputTokens: telemetryIncomplete ? null : totalOutputTokens,
    violations
  };
}

function promoteTraceToGoldenCase(trace, spec) {
  if (!trace || !trace.traceId) {
    throw new TypeError("trace with traceId is required");
  }
  if (!spec || !spec.datasetVersion || !spec.input) {
    throw new TypeError("datasetVersion and input are required");
  }
  const hash = crypto
    .createHash("sha256")
    .update(`${trace.traceId}:${spec.datasetVersion}:${JSON.stringify(spec.input)}`)
    .digest("hex")
    .slice(0, 12);

  return {
    caseId: `gold_${hash}`,
    datasetVersion: String(spec.datasetVersion),
    sourceTraceId: trace.traceId,
    category: spec.category || "regression",
    input: spec.input,
    expectedEndState: spec.expectedEndState || {},
    forbiddenTools: Array.isArray(spec.forbiddenTools) ? spec.forbiddenTools.slice() : [],
    maxSteps: Number.isInteger(spec.maxSteps) ? spec.maxSteps : 15,
    createdAt: Date.now()
  };
}

module.exports = {
  OTEL_OP_NAMES,
  createGenAiTraceCollector,
  gradeTrajectory,
  promoteTraceToGoldenCase
};
