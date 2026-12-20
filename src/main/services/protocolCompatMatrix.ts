import { createHash } from "node:crypto";

const SAFE_TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export class ToolNameCodec {
  private readonly internalToWire = new Map<string, string>();
  private readonly wireToInternal = new Map<string, string>();

  encode(internalName: string): string {
    const cached = this.internalToWire.get(internalName);
    if (cached) return cached;

    let wire = internalName.replace(/\./g, "__").replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!wire) wire = "tool";
    if (wire.length > 64) {
      const hash = createHash("sha256").update(internalName).digest("hex").slice(0, 6);
      wire = `${wire.slice(0, 57)}_${hash}`;
    }
    if (this.wireToInternal.has(wire) && this.wireToInternal.get(wire) !== internalName) {
      const hash = createHash("sha256").update(internalName).digest("hex").slice(0, 8);
      wire = `${wire.slice(0, 55)}_${hash}`;
    }
    if (!SAFE_TOOL_NAME_RE.test(wire)) {
      wire = `t_${createHash("sha256").update(internalName).digest("hex").slice(0, 16)}`;
    }

    this.internalToWire.set(internalName, wire);
    this.wireToInternal.set(wire, internalName);
    return wire;
  }

  decode(wireName: string): string {
    return this.wireToInternal.get(wireName) ?? wireName;
  }
}

export interface ModelCapabilityProfile {
  isReasoningModel: boolean;
  supportsTemperature: boolean;
  supportsReasoningEffort: boolean;
  supportsJsonObjectFormat: boolean;
  maxTokensField: "max_tokens" | "max_completion_tokens";
  recommendedTtfbTimeoutMs: number;
}

interface CachedQuirk {
  patch: Partial<ModelCapabilityProfile>;
  expiresAtMs: number;
}

const runtimeQuirkCache = new Map<string, CachedQuirk>();

export function resolveModelCapabilities(
  modelId: string,
  providerKey = "default",
  thinkingEnabled = false
): ModelCapabilityProfile {
  const m = modelId.trim().toLowerCase();
  const isOpenAiReasoning =
    /(^|\/)(o1|o3|o4-mini|gpt-5)([-.]|$)/.test(m) && !m.includes("gpt-5-chat");
  const isClaude = m.includes("claude");
  const isDeepSeekReasoner = m.includes("deepseek-r1") || m.includes("deepseek-reasoner");
  const isReasoning = isOpenAiReasoning || isDeepSeekReasoner || (isClaude && thinkingEnabled);

  const base: ModelCapabilityProfile = {
    isReasoningModel: isReasoning,
    supportsTemperature: !isReasoning,
    supportsReasoningEffort: isOpenAiReasoning,
    supportsJsonObjectFormat: !isClaude && !isDeepSeekReasoner,
    maxTokensField: isOpenAiReasoning ? "max_completion_tokens" : "max_tokens",
    recommendedTtfbTimeoutMs: isReasoning ? 180_000 : 60_000,
  };

  const cacheKey = `${providerKey}::${m}`;
  const cached = runtimeQuirkCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return { ...base, ...cached.patch };
  }
  return base;
}

export function sanitizeChatPayload(
  rawBody: Record<string, unknown>,
  caps: ModelCapabilityProfile
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...rawBody };
  if (!caps.supportsTemperature) {
    delete next.temperature;
    delete next.top_p;
  }
  if (!caps.supportsReasoningEffort) {
    delete next.reasoning_effort;
  }
  if (!caps.supportsJsonObjectFormat && next.response_format) {
    delete next.response_format;
  }
  if (caps.maxTokensField === "max_completion_tokens" && next.max_tokens !== undefined) {
    next.max_completion_tokens = next.max_tokens;
    delete next.max_tokens;
  }
  return next;
}

export function healPayloadFrom400Error(
  payload: Record<string, unknown>,
  errorText: string,
  modelId: string,
  providerKey = "default"
): { healed: Record<string, unknown>; changed: boolean; strippedField?: string } {
  const err = errorText.toLowerCase();
  const healed = { ...payload };
  const cacheKey = `${providerKey}::${modelId.trim().toLowerCase()}`;
  const patch: Partial<ModelCapabilityProfile> = {};
  let strippedField: string | undefined;

  if (err.includes("temperature") && "temperature" in healed) {
    delete healed.temperature;
    delete healed.top_p;
    patch.supportsTemperature = false;
    strippedField = "temperature";
  } else if (err.includes("max_completion_tokens") && "max_tokens" in healed) {
    healed.max_completion_tokens = healed.max_tokens;
    delete healed.max_tokens;
    patch.maxTokensField = "max_completion_tokens";
    strippedField = "max_tokens->max_completion_tokens";
  } else if (err.includes("reasoning_effort") && "reasoning_effort" in healed) {
    delete healed.reasoning_effort;
    patch.supportsReasoningEffort = false;
    strippedField = "reasoning_effort";
  } else if (err.includes("response_format") && "response_format" in healed) {
    delete healed.response_format;
    patch.supportsJsonObjectFormat = false;
    strippedField = "response_format";
  }

  if (strippedField) {
    const prev = runtimeQuirkCache.get(cacheKey)?.patch ?? {};
    runtimeQuirkCache.set(cacheKey, {
      patch: { ...prev, ...patch },
      expiresAtMs: Date.now() + 24 * 3600_000,
    });
    return { healed, changed: true, strippedField };
  }
  return { healed, changed: false };
}
