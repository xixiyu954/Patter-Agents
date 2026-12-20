export interface AnchorReport {
  preserved: boolean;
  missingAnchors: string[];
}

export function parseEnhancedPromptResponse(rawContent: string): {
  enhancedPrompt: string;
  rationale: string;
} {
  const trimmed = rawContent.trim();
  const xmlPrompt = trimmed.match(/<enhanced_prompt>([\s\S]*?)<\/enhanced_prompt>/i)?.[1]?.trim();
  if (xmlPrompt) {
    const xmlRationale = trimmed.match(/<rationale>([\s\S]*?)<\/rationale>/i)?.[1]?.trim() ?? "";
    return { enhancedPrompt: xmlPrompt, rationale: xmlRationale };
  }
  const jsonCandidate = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const obj = JSON.parse(jsonCandidate);
    const prompt = String(obj.enhancedPrompt ?? obj.enhanced_prompt ?? obj.prompt ?? "").trim();
    if (prompt) {
      return {
        enhancedPrompt: prompt,
        rationale: String(obj.rationale ?? obj.summary ?? "").trim(),
      };
    }
  } catch {
    // fall back to plain text
  }
  return { enhancedPrompt: trimmed, rationale: "" };
}

export function verifyAnchorPreservation(originalText: string, enhancedText: string): AnchorReport {
  const anchors = new Set<string>();
  for (const m of originalText.matchAll(/`([^`\n]{2,60})`/g)) anchors.add(m[1].trim());
  for (const m of originalText.matchAll(/https?:\/\/[^\s)>"']+/g)) anchors.add(m[0]);
  for (const m of originalText.matchAll(/\b[\w.-]+\/[\w./-]+\.[a-z0-9]{1,8}\b/gi)) anchors.add(m[0]);
  for (const m of originalText.matchAll(/\b\d+(?:\.\d+)?(?:%|ms|s|kb|mb|gb|字|条|轮|次|行)\b/gi)) {
    anchors.add(m[0]);
  }
  const missingAnchors: string[] = [];
  const lowerEnhanced = enhancedText.toLowerCase();
  for (const anchor of anchors) {
    if (!lowerEnhanced.includes(anchor.toLowerCase())) missingAnchors.push(anchor);
  }
  return { preserved: missingAnchors.length === 0, missingAnchors };
}

export function buildEnhancerRouteCriteria(opts: {
  allowPaidOverride?: boolean;
  overrideSiteId?: string;
  overrideModel?: string;
  estInputTokens: number;
  estOutputTokens: number;
}) {
  return {
    purpose: "enhance" as const,
    strategy: opts.allowPaidOverride ? ("manual" as const) : ("economy" as const),
    estimatedInputTokens: opts.estInputTokens,
    estimatedOutputTokens: opts.estOutputTokens,
    maxEstimatedCostCny: opts.allowPaidOverride ? undefined : 0.008,
    manualSiteId: opts.allowPaidOverride ? opts.overrideSiteId : undefined,
    manualModelId: opts.allowPaidOverride ? opts.overrideModel : undefined,
  };
}
