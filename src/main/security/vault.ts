import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { safeStorage } from "electron";

// 与 Patter v5.0.0 L5042-L5043 实测前缀完全一致，保证老库无缝只读兼容
const LEGACY_ENC_PREFIX = "dpapi-b64:";
const LEGACY_PLAIN_PREFIX = "plain-b64:";
const V2_SAFE_PREFIX = "v2:safe:";
const V2_GCM_PREFIX = "v2:gcm:";

// Integration adaptation (stage 1+2, xhigh pre-review R04): Node's base64
// decoder is lenient and silently drops invalid characters, so stored
// ciphertext is validated strictly before decoding. Unknown versioned
// prefixes (v3:, foo-b64:) are reported CORRUPTED instead of being treated
// as plaintext credentials; only genuinely unprefixed legacy values keep
// the v5.0.0 plaintext-read behaviour.
const STRICT_B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const VERSIONED_PREFIX_RE = /^(v\d+:[a-z]+:|[a-z0-9_-]+-b64:)/i;

function decodeStrictBase64(text: string): Buffer | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !STRICT_B64_RE.test(trimmed)) {
    return null;
  }
  return Buffer.from(trimmed, "base64");
}

export type DecryptResult =
  | { ok: true; value: string; needsUpgrade: boolean }
  | { ok: false; reason: "KEYCHAIN_UNAVAILABLE" | "PASSPHRASE_REQUIRED" | "CORRUPTED" };

export class VaultUnavailableError extends Error {
  constructor() {
    super("系统密钥链不可用，且未设置本地主口令；为防止明文泄露已拒绝落盘");
    this.name = "VaultUnavailableError";
  }
}

export class SecretVault {
  private passphraseKey: Buffer | null = null;

  isEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  unlockWithPassphrase(passphrase: string, saltHex: string): void {
    const salt = Buffer.from(saltHex, "hex");
    this.passphraseKey = scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  }

  getBackendName(): string {
    if (this.isEncryptionAvailable()) {
      if (process.platform === "win32") return "Windows DPAPI (safeStorage)";
      return safeStorage.getSelectedStorageBackend?.() ?? "OS Keychain (safeStorage)";
    }
    if (this.passphraseKey) return "Passphrase AES-256-GCM (scrypt)";
    return "unavailable (write-locked)";
  }

  encrypt(plaintext: string): string {
    if (!plaintext) return "";
    if (this.isEncryptionAvailable()) {
      return `${V2_SAFE_PREFIX}${safeStorage.encryptString(plaintext).toString("base64")}`;
    }
    if (this.passphraseKey) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", this.passphraseKey, iv);
      const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `${V2_GCM_PREFIX}${Buffer.concat([iv, tag, enc]).toString("base64")}`;
    }
    throw new VaultUnavailableError();
  }

  decryptSafe(stored: string): DecryptResult {
    if (!stored) return { ok: true, value: "", needsUpgrade: false };
    try {
      if (stored.startsWith(V2_SAFE_PREFIX)) {
        if (!this.isEncryptionAvailable()) return { ok: false, reason: "KEYCHAIN_UNAVAILABLE" };
        const buf = decodeStrictBase64(stored.slice(V2_SAFE_PREFIX.length));
        if (!buf) return { ok: false, reason: "CORRUPTED" };
        return { ok: true, value: safeStorage.decryptString(buf), needsUpgrade: false };
      }
      if (stored.startsWith(V2_GCM_PREFIX)) {
        if (!this.passphraseKey) return { ok: false, reason: "PASSPHRASE_REQUIRED" };
        const raw = decodeStrictBase64(stored.slice(V2_GCM_PREFIX.length));
        if (!raw) return { ok: false, reason: "CORRUPTED" };
        if (raw.length < 28) return { ok: false, reason: "CORRUPTED" };
        const decipher = createDecipheriv("aes-256-gcm", this.passphraseKey, raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        const dec = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
        return { ok: true, value: dec, needsUpgrade: false };
      }
      if (stored.startsWith(LEGACY_ENC_PREFIX)) {
        if (!this.isEncryptionAvailable()) return { ok: false, reason: "KEYCHAIN_UNAVAILABLE" };
        const buf = decodeStrictBase64(stored.slice(LEGACY_ENC_PREFIX.length));
        if (!buf) return { ok: false, reason: "CORRUPTED" };
        return { ok: true, value: safeStorage.decryptString(buf), needsUpgrade: true };
      }
      if (stored.startsWith(LEGACY_PLAIN_PREFIX)) {
        const buf = decodeStrictBase64(stored.slice(LEGACY_PLAIN_PREFIX.length));
        if (!buf) return { ok: false, reason: "CORRUPTED" };
        return { ok: true, value: buf.toString("utf8"), needsUpgrade: true };
      }
      if (VERSIONED_PREFIX_RE.test(stored)) {
        return { ok: false, reason: "CORRUPTED" };
      }
      return { ok: true, value: stored, needsUpgrade: true };
    } catch {
      return { ok: false, reason: "CORRUPTED" };
    }
  }

  decrypt(stored: string): string {
    const res = this.decryptSafe(stored);
    return res.ok ? res.value : "";
  }

  maskSecret(secret: string): string {
    const trimmed = secret.trim();
    if (trimmed.length <= 8) return "****";
    return `${trimmed.startsWith("sk-") ? trimmed.slice(0, 6) : trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
  }
}

export function redactSecrets(input: string): string {
  return input
    .replace(/\b(sk-[a-zA-Z0-9_-]{12,}|pt_local_[a-zA-Z0-9_-]{12,})\b/g, (m) => `${m.slice(0, 6)}****${m.slice(-4)}`)
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]")
    .replace(/((?:cookie|set-cookie|x-api-key)\s*[:=]\s*)[^\r\n;]+/gi, "$1[REDACTED]");
}
