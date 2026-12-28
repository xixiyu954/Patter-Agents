"use strict";

const FROZEN_GA_METADATA = Object.freeze({
  appId: "com.patter.desktop",
  productName: "Patter 淅语",
  nsisGuid: "e2ce8b10-a086-59d2-a9c0-875f99498144",
  artifactName: "Patter-${version}-Setup-x64.exe"
});

function validateUrl(urlStr, allowedProtocols, label) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch (_) {
    throw new TypeError(`Invalid ${label} URL: ${urlStr}`);
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new TypeError(`Disallowed protocol for ${label}: ${parsed.protocol}`);
  }
}

function buildAzureSignConfig({
  endpoint,
  codeSigningAccountName,
  certificateProfileName,
  publisherName,
  timestampRfc3161 = "http://timestamp.acs.microsoft.com"
}) {
  if (!endpoint || !codeSigningAccountName || !certificateProfileName || !publisherName) {
    throw new TypeError("endpoint, codeSigningAccountName, certificateProfileName, and publisherName are required");
  }
  validateUrl(endpoint, ["https:"], "Azure Artifact Signing endpoint");
  validateUrl(timestampRfc3161, ["http:", "https:"], "RFC3161 timestamp server");

  return {
    appId: FROZEN_GA_METADATA.appId,
    productName: FROZEN_GA_METADATA.productName,
    nsis: {
      guid: FROZEN_GA_METADATA.nsisGuid,
      oneClick: false,
      allowToChangeInstallationDirectory: true
    },
    win: {
      artifactName: FROZEN_GA_METADATA.artifactName,
      signingHashAlgorithms: ["sha256"],
      sequentialSigning: true,
      azureSignOptions: {
        publisherName,
        endpoint,
        certificateProfileName,
        codeSigningAccountName,
        timestampRfc3161,
        timestampDigest: "SHA256"
      }
    }
  };
}

function verifyAuthenticodeReport(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { ok: false, verifiedCount: 0, totalCount: 0, failures: ["EMPTY_AUTHENTICODE_REPORT"] };
  }
  const failures = [];
  const seenFiles = new Set();
  let verifiedCount = 0;

  for (const item of entries) {
    const file = String((item && item.file) || "unknown");
    if (!item?.file || !file.trim()) { failures.push("MISSING_FILE"); continue; }
    const key=file.replaceAll("\\","/").toLowerCase();
    if (seenFiles.has(key)) {
      failures.push(`DUPLICATE_BINARY_ENTRY:${file}`);
      continue;
    }
    seenFiles.add(key);

    const status = String((item && item.status) || "");
    const timestamped = item?.timestamped === true;
    const algo = item && item.digestAlgorithm ? String(item.digestAlgorithm).toLowerCase() : "sha256";

    if (status !== "Valid") {
      failures.push(`INVALID_SIGNATURE:${file}:${status || "MISSING"}`);
    } else if (!timestamped) {
      failures.push(`MISSING_TIMESTAMP:${file}`);
    } else if (algo !== "sha256") {
      failures.push(`WEAK_DIGEST_ALGORITHM:${file}:${algo}`);
    } else {
      verifiedCount++;
    }
  }
  return {
    ok: failures.length === 0,
    verifiedCount,
    totalCount: entries.length,
    failures
  };
}

module.exports = {
  FROZEN_GA_METADATA,
  buildAzureSignConfig,
  verifyAuthenticodeReport
};
