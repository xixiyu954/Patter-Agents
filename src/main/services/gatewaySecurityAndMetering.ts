import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";

export class PayloadTooLargeError extends Error {
  readonly statusCode = 413;
  constructor(limitBytes: number) {
    super(`Request body exceeded ${(limitBytes / 1048576).toFixed(1)} MB limit`);
    this.name = "PayloadTooLargeError";
  }
}

export interface GatewayAuthResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
  matchedOrigin?: string | null;
}

export function ensureGatewayLocalKey(
  getSetting: (k: string, fallback: string) => string,
  setSetting: (k: string, v: string) => void
): string {
  const existing = getSetting("gatewayLocalKey", "").trim();
  if (existing && existing !== "patter-local-key" && existing.length >= 24) {
    return existing;
  }
  const fresh = `pt_local_${randomBytes(24).toString("base64url")}`;
  setSetting("gatewayLocalKey", fresh);
  return fresh;
}

function safeEqualSecret(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function extractClientSecret(headers: IncomingHttpHeaders): string {
  const auth = typeof headers.authorization === "string" ? headers.authorization.trim() : "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  const xApiKey = typeof headers["x-api-key"] === "string" ? headers["x-api-key"].trim() : "";
  if (xApiKey) return xApiKey;
  const xGoogKey = typeof headers["x-goog-api-key"] === "string" ? headers["x-goog-api-key"].trim() : "";
  if (xGoogKey) return xGoogKey;
  return "";
}

export function verifyGatewayRequestSecurity(
  req: IncomingMessage,
  listenPort: number,
  validSecrets: string[],
  allowedOrigins: Set<string> = new Set()
): GatewayAuthResult {
  const host = (req.headers.host || "").trim().toLowerCase();
  const validHosts = new Set([
    `127.0.0.1:${listenPort}`,
    `localhost:${listenPort}`,
    `[::1]:${listenPort}`,
  ]);
  if (!validHosts.has(host)) {
    return { ok: false, statusCode: 403, error: "Forbidden Host header" };
  }

  const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
  if (origin && !allowedOrigins.has(origin)) {
    return { ok: false, statusCode: 403, error: `Cross-origin request blocked: ${origin}` };
  }

  if (req.method === "OPTIONS") {
    return { ok: true, matchedOrigin: origin || null };
  }

  const supplied = extractClientSecret(req.headers);
  if (!supplied) {
    return { ok: false, statusCode: 401, error: "Missing local gateway API key" };
  }
  const matched = validSecrets.some((sec) => sec && safeEqualSecret(supplied, sec));
  if (!matched) {
    return { ok: false, statusCode: 401, error: "Invalid local gateway API key" };
  }
  return { ok: true, matchedOrigin: origin || null };
}

export function applyStrictCorsHeaders(
  res: ServerResponse,
  matchedOrigin: string | null | undefined
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  if (matchedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", matchedOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, x-api-key, x-goog-api-key, anthropic-version, anthropic-beta"
    );
  }
}

export async function readBoundedBody(
  req: IncomingMessage,
  maxBytes = 16 * 1024 * 1024
): Promise<Buffer> {
  const declaredLen = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    req.resume();
    throw new PayloadTooLargeError(maxBytes);
  }

  const chunks: Buffer[] = [];
  let total = 0;

  return await new Promise<Buffer>((resolve, reject) => {
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const FORWARD_HEADER_ALLOWLIST = new Set([
  "anthropic-version",
  "anthropic-beta",
  "openai-beta",
  "x-request-id",
]);

export function extractForwardedUpstreamHeaders(
  incoming: IncomingHttpHeaders
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(incoming)) {
    const key = rawKey.toLowerCase();
    if (!FORWARD_HEADER_ALLOWLIST.has(key) && !key.startsWith("x-stainless-")) continue;
    if (typeof rawVal === "string" && rawVal.trim()) {
      out[key] = rawVal.trim();
    } else if (Array.isArray(rawVal) && rawVal.length > 0) {
      out[key] = rawVal.join(", ");
    }
  }
  return out;
}

export interface MeteredUsage {
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  hasRealUsage: boolean;
}

export function injectOpenAiStreamUsage(body: Record<string, unknown>): void {
  if (body.stream === true) {
    const opts =
      typeof body.stream_options === "object" && body.stream_options !== null
        ? (body.stream_options as Record<string, unknown>)
        : {};
    if (opts.include_usage === undefined) {
      body.stream_options = { ...opts, include_usage: true };
    }
  }
}

export class SseUsageMeter {
  private remainder = "";
  private promptTokens = 0;
  private completionTokens = 0;
  private cacheReadTokens = 0;
  private cacheCreationTokens = 0;
  private hasRealUsage = false;

  feedChunk(textChunk: string): void {
    const combined = this.remainder + textChunk;
    const lines = combined.split(/\r?\n/);
    this.remainder = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        this.absorbJson(JSON.parse(payload));
      } catch {
        // ignore partial non-JSON lines
      }
    }
  }

  absorbJson(obj: Record<string, any>): void {
    const u = obj?.usage ?? obj?.response?.usage;
    if (u && typeof u === "object") {
      const p = Number(u.prompt_tokens ?? u.input_tokens ?? 0);
      const c = Number(u.completion_tokens ?? u.output_tokens ?? 0);
      const cr = Number(
        u.prompt_tokens_details?.cached_tokens ??
          u.input_tokens_details?.cached_tokens ??
          u.cache_read_input_tokens ??
          0
      );
      const cc = Number(u.cache_creation_input_tokens ?? 0);
      if (p > 0 || c > 0 || cr > 0 || cc > 0) {
        if (p > 0) this.promptTokens = Math.max(this.promptTokens, p);
        if (c > 0) this.completionTokens = Math.max(this.completionTokens, c);
        if (cr > 0) this.cacheReadTokens = Math.max(this.cacheReadTokens, cr);
        if (cc > 0) this.cacheCreationTokens = Math.max(this.cacheCreationTokens, cc);
        this.hasRealUsage = true;
      }
    }

    const msgUsage = obj?.message?.usage;
    if (msgUsage && typeof msgUsage === "object") {
      const p = Number(msgUsage.input_tokens ?? 0);
      const cr = Number(msgUsage.cache_read_input_tokens ?? 0);
      const cc = Number(msgUsage.cache_creation_input_tokens ?? 0);
      if (p > 0 || cr > 0 || cc > 0) {
        this.promptTokens = Math.max(this.promptTokens, p);
        this.cacheReadTokens = Math.max(this.cacheReadTokens, cr);
        this.cacheCreationTokens = Math.max(this.cacheCreationTokens, cc);
        this.hasRealUsage = true;
      }
    }

    const gm = obj?.usageMetadata;
    if (gm && typeof gm === "object") {
      const p = Number(gm.promptTokenCount ?? 0);
      const c = Number(gm.candidatesTokenCount ?? 0);
      const cr = Number(gm.cachedContentTokenCount ?? 0);
      if (p > 0 || c > 0) {
        this.promptTokens = Math.max(this.promptTokens, p);
        this.completionTokens = Math.max(this.completionTokens, c);
        this.cacheReadTokens = Math.max(this.cacheReadTokens, cr);
        this.hasRealUsage = true;
      }
    }
  }

  finish(): MeteredUsage {
    if (this.remainder.trim().startsWith("data:")) {
      this.feedChunk("\n");
    }
    return {
      promptTokens: this.promptTokens,
      completionTokens: this.completionTokens,
      cacheReadTokens: this.cacheReadTokens,
      cacheCreationTokens: this.cacheCreationTokens,
      hasRealUsage: this.hasRealUsage,
    };
  }
}

export function extractUsageFromNonStreamJson(obj: Record<string, any>): MeteredUsage {
  const meter = new SseUsageMeter();
  meter.absorbJson(obj);
  return meter.finish();
}

interface CircuitEntry {
  failures: number;
  openUntilMs: number;
  lastStatus: number;
}

export class GatewayCircuitBreaker {
  private readonly entries = new Map<string, CircuitEntry>();

  static credentialKey(siteId: string, accountId: string | null, apiKeyId?: string | null): string {
    if (accountId) return `acct:${accountId}`;
    if (apiKeyId) return `key:${apiKeyId}`;
    return `site:${siteId}`;
  }

  isAvailable(credKey: string, nowMs = Date.now()): boolean {
    const entry = this.entries.get(credKey);
    if (!entry) return true;
    return nowMs >= entry.openUntilMs;
  }

  recordSuccess(credKey: string): void {
    this.entries.delete(credKey);
  }

  recordFailure(credKey: string, httpStatus: number, nowMs = Date.now()): number {
    const prev = this.entries.get(credKey);
    const failures = (prev?.failures ?? 0) + 1;
    let cooldownMs: number;
    if (httpStatus === 401 || httpStatus === 402) {
      cooldownMs = 10 * 60_000;
    } else if (httpStatus === 429 || httpStatus >= 500 || httpStatus === 0) {
      const schedule = [15_000, 45_000, 120_000, 300_000];
      cooldownMs = schedule[Math.min(failures - 1, schedule.length - 1)];
    } else {
      return 0;
    }
    this.entries.set(credKey, { failures, openUntilMs: nowMs + cooldownMs, lastStatus: httpStatus });
    return cooldownMs;
  }
}

/** Host-header allowlist check, split out for host-guard-only wiring. */
export function isAllowedGatewayHost(
  hostHeader: string | undefined,
  listenPort: number
): boolean {
  const host = (hostHeader || "").trim().toLowerCase();
  return (
    host === `127.0.0.1:${listenPort}` ||
    host === `localhost:${listenPort}` ||
    host === `[::1]:${listenPort}`
  );
}
