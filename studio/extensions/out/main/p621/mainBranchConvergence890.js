"use strict";

const crypto = require("node:crypto");

const FROZEN_IDENTITY = Object.freeze({
  appId: "com.patter.desktop",
  nsisGuid: "e2ce8b10-a086-59d2-a9c0-875f99498144",
  productName: "Patter 淅语",
  artifactName: "Patter-${version}-Setup-x64.exe"
});

function auditMainMergeReadiness({
  sourceBranch = "release/v8.6.0-local.2",
  targetBranch = "main",
  identity = FROZEN_IDENTITY,
  schemaIds = [],
  touchedFiles = []
}) {
  const violations = [];

  const identityFrozen =
    identity &&
    identity.appId === FROZEN_IDENTITY.appId &&
    identity.nsisGuid === FROZEN_IDENTITY.nsisGuid &&
    identity.productName === FROZEN_IDENTITY.productName &&
    (!identity.artifactName || identity.artifactName === FROZEN_IDENTITY.artifactName);
  if (!identityFrozen) {
    violations.push("IDENTITY_FROZEN_VIOLATION: appId/NSIS GUID/productName/artifactName mismatch");
  }

  const normalizedFiles = touchedFiles.map((f) => String(f).replace(/\\/g, "/"));
  const rendererTouched = normalizedFiles.some((f) => /^out\/renderer(\/|$)/.test(f));
  if (rendererTouched) {
    violations.push("RENDERER_LOCK_VIOLATION: locked out/renderer/ must never be modified");
  }

  const latestYmlTouched = normalizedFiles.some((f) => /(^|\/)latest\.yml$/i.test(f));
  if (latestYmlTouched) {
    violations.push("LATEST_YML_VIOLATION: production latest.yml requires explicit user sign-off");
  }

  const hasDuplicates = Array.isArray(schemaIds) && new Set(schemaIds).size !== schemaIds.length;
  let schemaOrdered = Array.isArray(schemaIds) && schemaIds.length >= 27 && !hasDuplicates;
  if (schemaOrdered) {
    for (let i = 1; i < schemaIds.length; i++) {
      if (!(schemaIds[i - 1] < schemaIds[i])) {
        schemaOrdered = false;
        break;
      }
    }
  }
  if (!schemaOrdered) {
    violations.push(
      hasDuplicates
        ? "SCHEMA_DUPLICATE_ID_VIOLATION: duplicate schema ids detected"
        : "SCHEMA_ASCII_ORDER_VIOLATION: schemas must be strictly sorted and >= 27"
    );
  }

  return {
    checkId: crypto.randomUUID(),
    sourceBranch,
    targetBranch,
    schemaCount: Array.isArray(schemaIds) ? schemaIds.length : 0,
    identityFrozen,
    rendererUntouched: !rendererTouched,
    latestYmlUntouched: !latestYmlTouched,
    schemaOrdered,
    readyToMerge: violations.length === 0,
    violations,
    checkedAt: new Date().toISOString()
  };
}

module.exports = {
  FROZEN_IDENTITY,
  auditMainMergeReadiness
};
