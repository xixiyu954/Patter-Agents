"use strict";

const crypto = require("node:crypto");

const DEFAULT_MIN_KAPPA = 0.6;
const DEFAULT_MAX_POSITION_FLIP_RATE = 0.05;
const DEFAULT_MAX_REGRESSION_DROP = 0.02;
const DEFAULT_MAX_ERROR_RATE = 0.1;

function pinJudgeContract(config) {
  const { judgeModelId, judgeFamily, generatorFamily, rubricVersion, promptTemplate } = config || {};
  if (!judgeModelId || !judgeFamily || !generatorFamily || !rubricVersion || !promptTemplate) {
    throw new TypeError("Missing required judge contract fields");
  }
  if (String(judgeFamily).toLowerCase() === String(generatorFamily).toLowerCase()) {
    throw new Error(
      `Self-preference bias violation: judgeFamily (${judgeFamily}) must differ from generatorFamily (${generatorFamily})`
    );
  }
  const promptTemplateHash = crypto
    .createHash("sha256")
    .update(String(promptTemplate), "utf8")
    .digest("hex");

  const contractHash = crypto
    .createHash("sha256")
    .update(`${judgeModelId}|${rubricVersion}|${promptTemplateHash}`, "utf8")
    .digest("hex");

  return {
    judgeModelId,
    judgeFamily,
    generatorFamily,
    rubricVersion,
    promptTemplateHash,
    contractHash
  };
}

function evaluatePairwiseWithSwapGuard(pairVerdicts, options = {}) {
  const maxFlipRate = options.maxPositionFlipRate ?? DEFAULT_MAX_POSITION_FLIP_RATE;
  if (!Array.isArray(pairVerdicts) || pairVerdicts.length === 0) {
    throw new TypeError("pairVerdicts must be a non-empty array");
  }
  if (!Number.isFinite(maxFlipRate) || maxFlipRate < 0 || maxFlipRate > 1) {
    throw new TypeError("Invalid maxPositionFlipRate");
  }

  let flipCount = 0;
  const seen = new Set();
  const valid = new Set(["A", "B", "tie"]);
  const resolved = Array.from(pairVerdicts, item => {
    if (!valid.has(item?.forward) || !valid.has(item?.swapped)) throw new TypeError("Invalid pair verdict");
    if (item.pairId !== undefined) {
      if (seen.has(item.pairId)) throw new TypeError("Duplicate pairId");
      seen.add(item.pairId);
    }
    // forward: 'A' | 'B' | 'tie' (when order is [A, B])
    // swapped: 'A' | 'B' | 'tie' (winner expressed in canonical A/B labels when presented as [B, A])
    const consistent = item.forward === item.swapped;
    if (!consistent) {
      flipCount += 1;
      return { pairId: item.pairId, verdict: "tie", flipped: true };
    }
    return { pairId: item.pairId, verdict: item.forward, flipped: false };
  });

  const positionFlipRate = flipCount / pairVerdicts.length;
  return {
    totalPairs: pairVerdicts.length,
    flipCount,
    positionFlipRate,
    positionBiasDetected: positionFlipRate > maxFlipRate,
    resolved
  };
}

function computeCohenKappa(humanLabels, judgeLabels) {
  if (!Array.isArray(humanLabels) || !Array.isArray(judgeLabels) || humanLabels.length !== judgeLabels.length || humanLabels.length === 0) {
    throw new TypeError("humanLabels and judgeLabels must be non-empty arrays of equal length");
  }
  const n = humanLabels.length;
  const classes = new Set([...humanLabels, ...judgeLabels]);
  let agree = 0;
  const humanCounts = new Map();
  const judgeCounts = new Map();

  for (const c of classes) {
    // A missing label is not a new class on which two judges can agree.
    if (c == null || (typeof c === "string" && !c.trim())) return null;
    if (!Number.isFinite(c) && typeof c !== "string" && typeof c !== "boolean") {
      throw new TypeError("Invalid calibration label");
    }
    humanCounts.set(c, 0);
    judgeCounts.set(c, 0);
  }

  for (let i = 0; i < n; i += 1) {
    const h = humanLabels[i];
    const j = judgeLabels[i];
    if (h === j) agree += 1;
    humanCounts.set(h, humanCounts.get(h) + 1);
    judgeCounts.set(j, judgeCounts.get(j) + 1);
  }

  const po = agree / n;
  let pe = 0;
  for (const c of classes) {
    pe += (humanCounts.get(c) / n) * (judgeCounts.get(c) / n);
  }
  // Expected agreement of one leaves kappa undefined.
  if (pe >= 1) return null;
  return (po - pe) / (1 - pe);
}

function auditJudgeCalibration(params) {
  const minKappa = params.minKappa ?? DEFAULT_MIN_KAPPA;
  if (!Number.isFinite(minKappa) || minKappa < -1 || minKappa > 1) throw new TypeError("Invalid minKappa");
  const maxPositionFlipRate = params.maxPositionFlipRate ?? DEFAULT_MAX_POSITION_FLIP_RATE;
  const kappa = computeCohenKappa(params.humanLabels, params.judgeLabels);
  const swapAudit = evaluatePairwiseWithSwapGuard(params.pairVerdicts, { maxPositionFlipRate });
  const calibratedOk = kappa !== null && kappa >= minKappa && !swapAudit.positionBiasDetected;

  return {
    cohenKappa: kappa === null ? null : Number(kappa.toFixed(4)),
    calibrationStatus: kappa === null ? "unverified" : calibratedOk ? "passed" : "failed",
    positionFlipRate: Number(swapAudit.positionFlipRate.toFixed(4)),
    positionBiasDetected: swapAudit.positionBiasDetected,
    calibratedOk
  };
}

function evaluateReleaseGate(params) {
  const {
    trialsByCase,
    baselinePassPowK,
    maxDrop = DEFAULT_MAX_REGRESSION_DROP,
    maxErrorRate = DEFAULT_MAX_ERROR_RATE,
    requireCompleteTelemetry = true
  } = params || {};

  if (!Array.isArray(trialsByCase) || trialsByCase.length === 0) {
    throw new TypeError("trialsByCase must be a non-empty array");
  }
  const thresholds = [maxDrop, maxErrorRate];
  if (baselinePassPowK !== undefined) thresholds.push(baselinePassPowK);
  if (thresholds.some(rate => !Number.isFinite(rate) || rate < 0 || rate > 1) ||
      typeof requireCompleteTelemetry !== "boolean") {
    throw new TypeError("Invalid release gate thresholds");
  }

  let totalTrials = 0;
  let passedFirstTrial = 0;
  let passedAllK = 0;
  let errorTrials = 0;
  let incompleteCells = 0;
  // Every case must supply the same k. A shorter row cannot earn full
  // credit simply because the missing trials were never run.
  const seen = new Set();
  let kTrials = 0;
  for (const entry of trialsByCase) {
    if (entry?.caseId !== undefined) {
      if (seen.has(entry.caseId)) throw new TypeError("Duplicate caseId");
      seen.add(entry.caseId);
    }
    if (Array.isArray(entry?.trials)) kTrials = Math.max(kTrials, entry.trials.length);
  }

  for (const entry of trialsByCase) {
    const trials = Array.isArray(entry?.trials) ? entry.trials : [];
    let caseAllPass = true;
    let caseIncomplete = trials.length === 0 || trials.length !== kTrials;
    for (let idx = 0; idx < trials.length; idx += 1) {
      const t = trials[idx];
      if (typeof t?.passed !== "boolean" ||
          (t.errored !== undefined && typeof t.errored !== "boolean") ||
          (t.telemetryIncomplete !== undefined && typeof t.telemetryIncomplete !== "boolean")) {
        caseIncomplete = true;
        continue;
      }
      totalTrials += 1;
      if (t.telemetryIncomplete) caseIncomplete = true;
      if (t.errored) errorTrials += 1;
      const passed = t.passed && !t.errored && !t.telemetryIncomplete;
      if (idx === 0 && passed) passedFirstTrial += 1;
      if (!passed) caseAllPass = false;
    }

    if (caseIncomplete) {
      incompleteCells += 1;
    }
    if (caseAllPass && !caseIncomplete) {
      passedAllK += 1;
    }
  }

  const caseCount = trialsByCase.length;
  const passAt1 = passedFirstTrial / caseCount;
  const passPowK = passedAllK / caseCount;
  const errorRate = totalTrials > 0 ? errorTrials / totalTrials : 1;

  let gateStatus = "passed";
  let blockReason = null;

  if (requireCompleteTelemetry && incompleteCells > 0) {
    gateStatus = "rejected_incomplete";
    blockReason = `incomplete_telemetry_cells:${incompleteCells}`;
  } else if (errorRate > maxErrorRate) {
    gateStatus = "failed_error_budget";
    blockReason = `error_rate_exceeded:${errorRate.toFixed(3)}>${maxErrorRate}`;
  } else if (baselinePassPowK !== undefined && baselinePassPowK - passPowK > maxDrop + Number.EPSILON) {
    gateStatus = "failed_regression";
    blockReason = `pass_pow_k_regression:${passPowK.toFixed(3)}<${(baselinePassPowK - maxDrop).toFixed(3)}`;
  }

  return {
    caseCount,
    kTrials,
    passAt1: Number(passAt1.toFixed(4)),
    passPowK: Number(passPowK.toFixed(4)),
    errorRate: Number(errorRate.toFixed(4)),
    incompleteCells,
    gateStatus,
    approved: gateStatus === "passed",
    blockReason
  };
}

module.exports = {
  DEFAULT_MIN_KAPPA,
  DEFAULT_MAX_POSITION_FLIP_RATE,
  DEFAULT_MAX_REGRESSION_DROP,
  DEFAULT_MAX_ERROR_RATE,
  pinJudgeContract,
  evaluatePairwiseWithSwapGuard,
  computeCohenKappa,
  auditJudgeCalibration,
  evaluateReleaseGate
};
