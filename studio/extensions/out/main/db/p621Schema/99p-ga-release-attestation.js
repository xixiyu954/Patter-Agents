"use strict";

/**
 * Patter v9.0.0 (Windows GA) — Final Release Attestation & Signing Gate Schema.
 * ASCII order: strictly after 99o-safe-migration.js (28th & final GA schema).
 */

module.exports = {
  id: "p621.99p-ga-release-attestation",
  sql: [
    `CREATE TABLE IF NOT EXISTS p900_ga_release_attestations (
      attestation_id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      installer_filename TEXT NOT NULL,
      installer_sha256 TEXT NOT NULL,
      signing_provider TEXT NOT NULL DEFAULT 'azure_artifact_signing',
      cert_thumbprint TEXT NOT NULL,
      sha256_only INTEGER NOT NULL DEFAULT 1 CHECK (sha256_only IN (0, 1)),
      sequential_signing INTEGER NOT NULL DEFAULT 1 CHECK (sequential_signing IN (0, 1)),
      authenticode_verified_count INTEGER NOT NULL DEFAULT 0,
      smart_app_control_passed INTEGER NOT NULL DEFAULT 0 CHECK (smart_app_control_passed IN (0, 1)),
      latest_yml_published INTEGER NOT NULL DEFAULT 0 CHECK (latest_yml_published IN (0, 1)),
      attested_at TEXT NOT NULL
    );`
  ]
};
