// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze), then
// adapted in stage 1+2 (PR-3): decryption delegates to the stage12
// SecretVault (src/main/security/vault.ts -> out/stage12) for tolerant,
// format-aware reads, while writes stay in the v5.0.0 dpapi-b64:/plain-b64:
// formats so a downgrade to v5.0.0 can still read every credential written
// by this build (xhigh pre-review R04: v2 writes are locked on real DBs).
// Original module: D:/反重力/antigravity/scratch/patter/src/main/security/vault.ts
let electron = require("electron");
const { SecretVault: Stage12SecretVault, VaultUnavailableError, redactSecrets } = require("../../stage12/main/security/vault.js");
const { disabledFeatureFlags, isLockedExecutionAllowed } = require("../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/security/vault.ts
var FALLBACK_PREFIX = "plain-b64:";
var ENCRYPTED_PREFIX = "dpapi-b64:";
var SecretVault = class {
	constructor() {
		this.inner = new Stage12SecretVault();
		this.flags = disabledFeatureFlags();
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	setDataDir(dataDir) {
		this.dataDir = dataDir;
	}
	isEncryptionAvailable() {
		return this.inner.isEncryptionAvailable();
	}
	getBackendName() {
		if (!this.isEncryptionAvailable()) return "unavailable (fallback)";
		if (process.platform === "win32") return "Windows DPAPI (safeStorage)";
		return electron.safeStorage.getSelectedStorageBackend?.() ?? "OS Keychain (safeStorage)";
	}
	encrypt(plaintext) {
		if (!plaintext) return "";
		// v2 writes only in isolated feature-test mode; locked otherwise.
		if (this.flags.isEnabled("vaultV2Write") && isLockedExecutionAllowed(this.flags, this.dataDir)) {
			return this.inner.encrypt(plaintext);
		}
		if (this.isEncryptionAvailable()) {
			// If safeStorage claims availability but encryption itself fails,
			// the error propagates: never silently downgrade to plaintext.
			return `${ENCRYPTED_PREFIX}${electron.safeStorage.encryptString(plaintext).toString("base64")}`;
		}
		if (this.flags.isEnabled("vaultStrictNoPlaintext")) {
			throw new VaultUnavailableError();
		}
		return `${FALLBACK_PREFIX}${Buffer.from(plaintext, "utf8").toString("base64")}`;
	}
	decryptSafe(stored) {
		return this.inner.decryptSafe(stored);
	}
	decrypt(stored) {
		// Compatibility surface: a single corrupted record yields "" instead
		// of throwing and taking down the caller (bad-record isolation).
		// Callers that must distinguish failure use decryptSafe().
		const res = this.inner.decryptSafe(stored);
		return res.ok ? res.value : "";
	}
	unlockWithPassphrase(passphrase, saltHex) {
		this.inner.unlockWithPassphrase(passphrase, saltHex);
	}
	maskSecret(secret) {
		return this.inner.maskSecret(secret);
	}
	selfTest(sampleText) {
		const text = sampleText.trim() || "patter-dpapi-check-sk-demo1234";
		const backend = this.getBackendName();
		try {
			const encrypted = this.encrypt(text);
			const matched = this.decrypt(encrypted) === text;
			const isPlainFallback = encrypted.startsWith(FALLBACK_PREFIX);
			const rawCipher = encrypted.replace(ENCRYPTED_PREFIX, "").replace(FALLBACK_PREFIX, "");
			return {
				ok: matched && this.isEncryptionAvailable(),
				backend,
				plaintextLength: text.length,
				// Never expose a reversible preview of the sample when the
				// plaintext fallback was used.
				ciphertextBase64Preview: isPlainFallback ? "(plain fallback — preview withheld)" : rawCipher.length > 44 ? `${rawCipher.slice(0, 24)}…${rawCipher.slice(-16)}` : rawCipher,
				roundTripMatched: matched,
				message: matched ? `加密与解密往返校验通过（${backend}）` : "加解密结果不一致，请检查系统凭据服务"
			};
		} catch (err) {
			return {
				ok: false,
				backend,
				plaintextLength: text.length,
				ciphertextBase64Preview: "",
				roundTripMatched: false,
				message: `加密自检失败：${err instanceof Error ? err.message : String(err)}`
			};
		}
	}
};
module.exports = { FALLBACK_PREFIX, ENCRYPTED_PREFIX, SecretVault, VaultUnavailableError, redactSecrets };
