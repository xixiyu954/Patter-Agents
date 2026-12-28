"use strict";

const crypto = require("node:crypto");
const { verifyAuthenticodeReport } = require("./azureSigningPipeline900");

const PLACEHOLDER_TOKENS = new Set(["tbd", "todo", "placeholder", "none", "null", "changeme", "test"]);

function isValidUserSignoffToken(token) {
  if (typeof token !== "string") return false;
  const trimmed = token.trim();
  if (trimmed.length < 12) return false;
  if (PLACEHOLDER_TOKENS.has(trimmed.toLowerCase())) return false;
  return true;
}

function runL6GaReleaseGate({
  version = "9.0.0",
  schemaIds = [],
  authenticodeEntries = [],
  smartAppControlPassed = false,
  latestYmlTouched = false,
  userSignoffToken = null
}) {
  const blockers = [];

  const hasDuplicates = Array.isArray(schemaIds) && new Set(schemaIds).size !== schemaIds.length;
  const schemasOk =
    Array.isArray(schemaIds) &&
    !hasDuplicates &&
    schemaIds.length === 28 &&
    schemaIds[schemaIds.length - 1] === "p621.99p-ga-release-attestation" &&
    schemaIds.every((id, i) => i === 0 || schemaIds[i - 1] < id);
  if (!schemasOk) {
    blockers.push(hasDuplicates ? "SCHEMA_DUPLICATE_ID" : "SCHEMA_GA_SEQUENCE_INCOMPLETE");
  }

  const signRes = verifyAuthenticodeReport(authenticodeEntries);
  if (!signRes.ok) {
    blockers.push(...signRes.failures);
  }

  if (smartAppControlPassed !== true) {
    blockers.push("SMART_APP_CONTROL_NOT_VERIFIED");
  }

  const hasExplicitSignoff = isValidUserSignoffToken(userSignoffToken);
  if (latestYmlTouched) {
    blockers.push("LATEST_YML_UNAUTHORIZED_TOUCH");
  }

  const gaBuildReady = blockers.length === 0;
  // Text tokens alone never grant release authority in the local profile.
  const latestYmlPublishAllowed = false;
  const attestationDigest = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      version,
      schemaCount: Array.isArray(schemaIds) ? schemaIds.length : 0,
      authenticodeVerifiedCount: signRes.verifiedCount,
      smartAppControlPassed: Boolean(smartAppControlPassed),
      gaBuildReady
    }), "utf8")
    .digest("hex");

  return {
    attestationId: crypto.randomUUID(),
    attestationDigest,
    version,
    gaBuildReady,
    latestYmlPublishAllowed,
    schemaCount: Array.isArray(schemaIds) ? schemaIds.length : 0,
    authenticodeVerifiedCount: signRes.verifiedCount,
    smartAppControlPassed: Boolean(smartAppControlPassed),
    blockers,
    attestedAt: new Date().toISOString()
  };
}

module.exports = {
  isValidUserSignoffToken,
  runL6GaReleaseGate
};
