"use strict";

const crypto = require("node:crypto");

const ENVELOPE_VERSION = 1;
const CIPHER_ALG = "aes-256-gcm";
const KDF_ALG = "pbkdf2-hmac-sha256";
const DEFAULT_PBKDF2_ITERATIONS = 600000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const DEFAULT_MAX_SYNC_PAYLOAD_BYTES = 512 * 1024;

const ALLOWED_SYNC_ENTITIES = new Set([
  "task_checkpoint",
  "memory_entry",
  "workflow_dsl",
  "assistant_config"
]);

const BLOCKED_SYNC_PATTERNS = [
  /raw_tool_trace/i,
  /workspace_binary/i,
  /\.sqlite(-wal|-shm)?$/i,
  /latest\.yml$/i
];

function generateMasterKey() {
  return crypto.randomBytes(KEY_BYTES);
}

function wrapMasterKey(masterKey, passphrase, options = {}) {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_BYTES) {
    throw new TypeError("masterKey must be a 32-byte Buffer");
  }
  if (typeof passphrase !== "string" || passphrase.length < 8) {
    throw new TypeError("passphrase must be a string with at least 8 characters");
  }
  const iterations = Number.isInteger(options.iterations) && options.iterations >= 10000
    ? options.iterations
    : DEFAULT_PBKDF2_ITERATIONS;
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const kek = crypto.pbkdf2Sync(passphrase, salt, iterations, KEY_BYTES, "sha256");

  const header = {
    v: ENVELOPE_VERSION,
    alg: CIPHER_ALG,
    kdf: KDF_ALG,
    iter: iterations,
    kind: "master_key_wrap"
  };
  const aad = Buffer.from(JSON.stringify(header), "utf8");
  const cipher = crypto.createCipheriv(CIPHER_ALG, kek, iv, { authTagLength: AUTH_TAG_BYTES });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(masterKey), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    header,
    saltB64: salt.toString("base64"),
    ivB64: iv.toString("base64"),
    authTagB64: authTag.toString("base64"),
    ciphertextB64: ciphertext.toString("base64")
  };
}

function unwrapMasterKey(wrapped, passphrase) {
  if (!wrapped || !wrapped.header || typeof passphrase !== "string") {
    throw new TypeError("Invalid wrapped key envelope");
  }
  const { header, saltB64, ivB64, authTagB64, ciphertextB64 } = wrapped;
  const salt = Buffer.from(saltB64, "base64");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");
  const kek = crypto.pbkdf2Sync(passphrase, salt, header.iter, KEY_BYTES, "sha256");

  const aad = Buffer.from(JSON.stringify(header), "utf8");
  const decipher = crypto.createDecipheriv(CIPHER_ALG, kek, iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function deriveRecordKey(masterKey, salt, contextInfo) {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_BYTES) {
    throw new TypeError("masterKey must be a 32-byte Buffer");
  }
  return Buffer.from(
    crypto.hkdfSync("sha256", masterKey, salt, Buffer.from(String(contextInfo), "utf8"), KEY_BYTES)
  );
}

function createRecordEncryptor(masterKey) {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_BYTES) {
    throw new TypeError("masterKey must be a 32-byte Buffer");
  }
  const seenIvs = new Set();

  function encryptPayload(plaintextObj, meta) {
    if (!meta || !meta.entityType || !meta.entityId || !meta.fieldKey || !meta.hlc || !meta.deviceId) {
      throw new TypeError("Missing required AAD metadata fields");
    }
    const salt = crypto.randomBytes(SALT_BYTES);
    let iv = crypto.randomBytes(IV_BYTES);
    let ivHex = iv.toString("hex");
    while (seenIvs.has(ivHex)) {
      iv = crypto.randomBytes(IV_BYTES);
      ivHex = iv.toString("hex");
    }
    seenIvs.add(ivHex);

    const aadObj = {
      v: ENVELOPE_VERSION,
      alg: CIPHER_ALG,
      entityType: String(meta.entityType),
      entityId: String(meta.entityId),
      fieldKey: String(meta.fieldKey),
      hlc: String(meta.hlc),
      deviceId: String(meta.deviceId)
    };
    const aadJson = JSON.stringify(aadObj);
    const recordKey = deriveRecordKey(masterKey, salt, `${aadObj.entityType}:${aadObj.entityId}`);
    const plaintextBuf = Buffer.from(JSON.stringify(plaintextObj), "utf8");

    const cipher = crypto.createCipheriv(CIPHER_ALG, recordKey, iv, { authTagLength: AUTH_TAG_BYTES });
    cipher.setAAD(Buffer.from(aadJson, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      saltB64: salt.toString("base64"),
      ivB64: iv.toString("base64"),
      authTagB64: authTag.toString("base64"),
      ciphertextB64: ciphertext.toString("base64"),
      aadJson
    };
  }

  function decryptPayload(envelope, expectedMeta) {
    if (!envelope || !envelope.aadJson || !envelope.ciphertextB64) {
      throw new TypeError("Invalid encrypted payload envelope");
    }
    const aadObj = JSON.parse(envelope.aadJson);
    if (expectedMeta) {
      for (const key of ["entityType", "entityId", "fieldKey"]) {
        if (expectedMeta[key] && aadObj[key] !== expectedMeta[key]) {
          throw new Error(`AAD metadata mismatch on ${key}`);
        }
      }
    }
    const salt = Buffer.from(envelope.saltB64, "base64");
    const iv = Buffer.from(envelope.ivB64, "base64");
    const authTag = Buffer.from(envelope.authTagB64, "base64");
    const ciphertext = Buffer.from(envelope.ciphertextB64, "base64");

    const recordKey = deriveRecordKey(masterKey, salt, `${aadObj.entityType}:${aadObj.entityId}`);
    const decipher = crypto.createDecipheriv(CIPHER_ALG, recordKey, iv, { authTagLength: AUTH_TAG_BYTES });
    decipher.setAAD(Buffer.from(envelope.aadJson, "utf8"));
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8"));
  }

  function getNonceCount() {
    return seenIvs.size;
  }

  return {
    encryptPayload,
    decryptPayload,
    getNonceCount
  };
}

function isSyncEligible(item, options = {}) {
  const maxBytes = options.maxPayloadBytes || DEFAULT_MAX_SYNC_PAYLOAD_BYTES;
  if (!item || !ALLOWED_SYNC_ENTITIES.has(item.entityType)) {
    return { eligible: false, reason: "unsupported_entity_type" };
  }
  const sourcePath = String(item.sourcePath || item.fieldKey || "");
  for (const pat of BLOCKED_SYNC_PATTERNS) {
    if (pat.test(sourcePath)) {
      return { eligible: false, reason: "blocked_local_only_artifact" };
    }
  }
  const serialized = JSON.stringify(item.value === undefined ? null : item.value);
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (byteLength > maxBytes) {
    return { eligible: false, reason: "payload_exceeds_sync_limit", byteLength, maxBytes };
  }
  return { eligible: true, byteLength };
}

module.exports = {
  ENVELOPE_VERSION,
  CIPHER_ALG,
  KDF_ALG,
  DEFAULT_PBKDF2_ITERATIONS,
  DEFAULT_MAX_SYNC_PAYLOAD_BYTES,
  ALLOWED_SYNC_ENTITIES,
  generateMasterKey,
  wrapMasterKey,
  unwrapMasterKey,
  deriveRecordKey,
  createRecordEncryptor,
  isSyncEligible
};
