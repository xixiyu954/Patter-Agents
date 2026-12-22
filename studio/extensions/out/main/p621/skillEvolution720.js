"use strict";

/**
 * Patter v7.2.0 — Local Skill Self-Evolution Engine (Hermes Agent Inspired)
 * Progressive-disclosure SKILL.md parser + protected invariant guardrails +
 * holdout-gated human-review promotion (never auto-overwrites silently).
 */

const crypto = require("node:crypto");

const PROTECTED_LINE_RE = /^\s*[-*]?\s*(Warning|Important|Caution|Incident|Never|红线|严禁)\s*[:：]/i;

function sha256(text) {
  return crypto.createHash("sha256").update(String(text || "")).digest("hex");
}

function parseSkillMarkdown(rawMd) {
  const text = String(rawMd || "");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { valid: false, error: "Missing YAML frontmatter (--- ... ---)" };
  }
  const fmLines = match[1].split(/\r?\n/);
  const meta = {};
  for (const line of fmLines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
    if (kv) meta[kv[1].trim()] = kv[2].trim();
  }
  if (!meta.name || !meta.description) {
    return { valid: false, error: "Frontmatter must include name and description" };
  }
  const body = match[2].trim();
  return {
    valid: true,
    name: meta.name,
    description: meta.description,
    body,
    sha256: sha256(text)
  };
}

/**
 * Hermes-style safety checks on candidate SKILL.md mutations:
 * 1. Both baseline and candidate must parse with valid frontmatter & matching skill name.
 * 2. Candidate cannot delete more than 50% of baseline body length.
 * 3. Protected safety/invariant lines (Warning/Important/Caution/Never/红线/严禁) must remain intact.
 */
function validateEvolvedSkill(baselineMd, candidateMd) {
  const base = parseSkillMarkdown(baselineMd);
  const cand = parseSkillMarkdown(candidateMd);
  const errors = [];

  if (!base.valid) errors.push(`Invalid baseline SKILL.md: ${base.error}`);
  if (!cand.valid) errors.push(`Invalid candidate SKILL.md: ${cand.error}`);
  if (errors.length) return { valid: false, errors };

  if (base.name !== cand.name) {
    errors.push(`Skill name drift blocked: ${base.name} -> ${cand.name}`);
  }
  if (base.body.length > 0 && cand.body.length < base.body.length * 0.5) {
    errors.push("Candidate removed more than 50% of baseline skill body");
  }

  const baseProtected = base.body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => PROTECTED_LINE_RE.test(l));
  const candLines = new Set(cand.body.split(/\r?\n/).map((l) => l.trim()));

  for (const line of baseProtected) {
    if (!candLines.has(line)) {
      errors.push(`Protected invariant line mutated or removed: "${line}"`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    baselineSha256: base.sha256,
    candidateSha256: cand.sha256
  };
}

/**
 * Evaluates a candidate skill on held-out scores and enforces human review before promotion.
 */
function evaluateEvolutionProposal(baselineMd, candidateMd, holdoutPairs = [], options = {}) {
  const guard = validateEvolvedSkill(baselineMd, candidateMd);
  if (!guard.valid) {
    return { status: "rejected_guardrail", errors: guard.errors, applyAllowed: false };
  }
  if (!Array.isArray(holdoutPairs) || holdoutPairs.length < 3) {
    return { status: "insufficient_holdout", errors: ["At least 3 holdout evaluations are required"], applyAllowed: false };
  }

  if ([...holdoutPairs].some(p => !Number.isFinite(p?.baseline) || !Number.isFinite(p?.candidate))) {
    return { status: "invalid_holdout", errors: ["Scores must be finite numbers"], applyAllowed: false };
  }
  const baseMean = holdoutPairs.reduce((acc, p) => acc + p.baseline, 0) / holdoutPairs.length;
  const candMean = holdoutPairs.reduce((acc, p) => acc + p.candidate, 0) / holdoutPairs.length;
  const gain = Math.round((candMean - baseMean) * 10000) / 10000;

  if (!Number.isFinite(gain) || gain <= 0) {
    return {
      status: "rejected_no_gain",
      baselineScore: baseMean,
      candidateScore: candMean,
      gain,
      applyAllowed: false
    };
  }

  return {
    status: options?.humanApproved === true ? "approved_to_apply" : "ready_for_human_review",
    baselineScore: baseMean,
    candidateScore: candMean,
    gain,
    baselineSha256: guard.baselineSha256,
    candidateSha256: guard.candidateSha256,
    applyAllowed: options?.humanApproved === true
  };
}

module.exports = {
  parseSkillMarkdown,
  validateEvolvedSkill,
  evaluateEvolutionProposal
};
