/**
 * Patter v8.8.0 — Layer 3 Renderer Extension Contract (Ru Celadon 「雨过天青 · 粉墙水镜」)
 * Strictly lives in renderer-extension/ (NEVER touches locked out/renderer/).
 * Maps Plan/Execute dispatch phases to Moon-Gate states with zero millisecond clutter.
 */

export type MoonGateDispatchPhase = "灵枢推演" | "玉润落成" | "已熔断" | "已拦截";

export interface V880ScopeGrantCardModel {
  phaseLabel: MoonGateDispatchPhase;
  sealChar: "筹" | "成";
  workspaceSummary: string;
  toolsSummary: string;
  budgetCapLabel: string;
  actions: readonly ["授权落成", "仅留推演"];
}

export interface V880ProvenanceBadgeModel {
  badgeText: string;
  pageNumber: number;
  isTableRow: boolean;
  verifiedHashPrefix: string;
}

export function buildScopeGrantCard(input: {
  workspaceRoot: string;
  allowedTools: string[];
  maxSpendCents: number;
  phase: "plan_only" | "awaiting_grant" | "executing" | "completed" | "aborted" | "blocked";
}): V880ScopeGrantCardModel {
  const phaseMap: Record<typeof input.phase, MoonGateDispatchPhase> = {
    plan_only: "灵枢推演",
    awaiting_grant: "灵枢推演",
    executing: "玉润落成",
    completed: "玉润落成",
    aborted: "已熔断",
    blocked: "已拦截"
  };
  const yuan = (input.maxSpendCents / 100).toFixed(2);
  return {
    phaseLabel: phaseMap[input.phase],
    sealChar: input.phase === "completed" ? "成" : "筹",
    workspaceSummary: input.workspaceRoot,
    toolsSummary: input.allowedTools.join("、"),
    budgetCapLabel: `单次封顶 ¥${yuan}`,
    actions: ["授权落成", "仅留推演"] as const
  };
}

export function buildProvenanceBadge(input: {
  badge: string;
  pageNumber: number;
  chunkKind: "text" | "table_row";
  contentSha256: string;
}): V880ProvenanceBadgeModel {
  return {
    badgeText: input.badge,
    pageNumber: input.pageNumber,
    isTableRow: input.chunkKind === "table_row",
    verifiedHashPrefix: input.contentSha256.slice(0, 8)
  };
}
