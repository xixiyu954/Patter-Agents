export interface RouteCandidateScoreInput {
  siteId: string;
  groupId: string | null;
  credentialKey: string;
  modelId: string;
  effectiveInputCnyPer1M: number;
  cacheReadFactor?: number;
  cacheWriteFactor?: number;
  isHealthy: boolean;
}

interface StickyLease {
  siteId: string;
  groupId: string | null;
  credentialKey: string;
  modelId: string;
  cachedPrefixTokens: number;
  expiresAtMs: number;
}

export class PromptCacheStickyRouter {
  private readonly leases = new Map<string, StickyLease>();
  private readonly defaultTtlMs: number;

  constructor(defaultTtlMs = 5 * 60_000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  private leaseKey(conversationId: string, modelId: string): string {
    return `${conversationId}::${modelId.trim().toLowerCase()}`;
  }

  selectBestCandidate<T extends RouteCandidateScoreInput>(
    conversationId: string,
    candidates: T[],
    estimatedPrefixTokens: number,
    estimatedNewInputTokens: number,
    nowMs = Date.now()
  ): { selected: T | null; stickyHit: boolean; estimatedCostCny: number } {
    const healthy = candidates.filter((c) => c.isHealthy);
    if (healthy.length === 0) {
      return { selected: null, stickyHit: false, estimatedCostCny: 0 };
    }

    const lease = this.leases.get(this.leaseKey(conversationId, healthy[0].modelId));
    const activeLease = lease && lease.expiresAtMs > nowMs ? lease : null;

    let best: T | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestIsSticky = false;

    for (const cand of healthy) {
      const isStickyMatch = Boolean(
        activeLease &&
          activeLease.siteId === cand.siteId &&
          activeLease.credentialKey === cand.credentialKey
      );
      const readFactor = cand.cacheReadFactor ?? 0.1;
      const writeFactor = cand.cacheWriteFactor ?? 1.0;

      const prefixCost = isStickyMatch
        ? (estimatedPrefixTokens / 1_000_000) * cand.effectiveInputCnyPer1M * readFactor
        : (estimatedPrefixTokens / 1_000_000) * cand.effectiveInputCnyPer1M * writeFactor;
      const deltaCost = (estimatedNewInputTokens / 1_000_000) * cand.effectiveInputCnyPer1M;
      const totalEstimated = prefixCost + deltaCost;

      if (totalEstimated < bestCost) {
        bestCost = totalEstimated;
        best = cand;
        bestIsSticky = isStickyMatch;
      }
    }

    return {
      selected: best,
      stickyHit: bestIsSticky,
      estimatedCostCny: Number.isFinite(bestCost) ? bestCost : 0,
    };
  }

  recordLease(
    conversationId: string,
    cand: Pick<RouteCandidateScoreInput, "siteId" | "groupId" | "credentialKey" | "modelId">,
    prefixTokens: number,
    ttlMs = this.defaultTtlMs
  ): void {
    this.leases.set(this.leaseKey(conversationId, cand.modelId), {
      siteId: cand.siteId,
      groupId: cand.groupId,
      credentialKey: cand.credentialKey,
      modelId: cand.modelId,
      cachedPrefixTokens: prefixTokens,
      expiresAtMs: Date.now() + ttlMs,
    });
  }

  invalidateCredential(credentialKey: string): void {
    for (const [k, lease] of this.leases.entries()) {
      if (lease.credentialKey === credentialKey) this.leases.delete(k);
    }
  }
}

export function buildCacheStableAnthropicSystem(opts: {
  staticSystemPrompt: string;
  dynamicRuntimeContext?: string;
}): Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }> {
  const blocks: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }> = [];
  if (opts.staticSystemPrompt.trim()) {
    blocks.push({
      type: "text",
      text: opts.staticSystemPrompt.trim(),
      cache_control: { type: "ephemeral" },
    });
  }
  if (opts.dynamicRuntimeContext?.trim()) {
    blocks.push({ type: "text", text: opts.dynamicRuntimeContext.trim() });
  }
  return blocks;
}
