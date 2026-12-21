// Patter v6.0 Suzhou Cockpit shared types, bridge accessors, zero-ms health formatters,
// and safe Markdown-to-React renderer (host-injected React, zero second React copy).

type P6TabId = "cockpit" | "kanban" | "treasury" | "skills" | "ops";
type P6CenterView = "mirror" | "conversation";
type P6VisualState = "idle" | "thinking" | "done";

interface P6Site {
  id: string;
  name: string;
  baseUrl: string;
  panelKind: string;
  balanceUsd: number | null;
  userConcurrency: number;
  hasLoginSession: boolean;
  lastProbeOk: boolean | null;
  lastProbeLatencyMs: number | null;
  lastProbeMessage: string | null;
  balanceUpdatedAt: string | null;
}

interface P6ApiKey {
  id: string;
  siteId: string;
  groupId: string | null;
  label: string;
  keyTail: string;
  enabled: boolean;
  lastTestOk: boolean | null;
}

interface P6Lot {
  id: string;
  siteId: string;
  paidCny: number;
  receivedUsd: number;
  note: string;
  purchasedAt: string;
}

interface P6Group {
  id: string;
  siteId: string;
  groupName: string;
  vendor: string;
  multiplier: number;
  models: string[];
}

interface P6PoolItem {
  siteId: string;
  siteName: string;
  baseUrl: string;
  panelKind: string;
  balanceUsd: number | null;
  baselineUsd: number | null;
  balanceRatio: number | null;
  unitPriceCnyPerUsd: number;
  estimatedBalanceCny: number | null;
  keyCount: number;
  enabledKeyCount: number;
  userConcurrency: number;
  spend7dCny: number;
  spendTodayCny: number;
  callsToday: number;
  avgTtftMs: number | null;
  health: string;
  hasLoginSession: boolean;
  subscriptionName: string | null;
  balanceUpdatedAt: string | null;
}

interface P6QuotaAnalytics {
  totalBalanceUsd: number;
  balanceSiteCount: number;
  verifiableAssetCny: number;
  unpricedUsd: number;
  todayPaidCny: number;
  todayOfficialCny: number;
  todaySavingCny: number;
  todaySavingPercent: number;
  todayCalls: number;
  todayTokens: number;
  total7dPaidCny: number;
  total7dSavingCny: number;
  dailyTrend: Array<{
    date: string;
    label: string;
    paidCny: number;
    officialCny: number;
    savingCny: number;
    calls: number;
    tokens: number;
  }>;
  byModel: Array<{ key: string; label: string; paidCny: number; calls: number; sharePercent: number }>;
  bySite: Array<{ key: string; label: string; paidCny: number; calls: number; sharePercent: number }>;
  pools: P6PoolItem[];
  settings: {
    autoKeyFailover: boolean;
    autoRelayFailover: boolean;
    strategy: string;
    maxAttempts: number;
    cooldownSeconds: number;
    maxPriceIncreasePercent: number;
  };
}

interface P6Conversation {
  id: string;
  title: string;
  model: string;
  siteId?: string | null;
  reasoningEffort?: string;
  contextBudgetK?: number;
  workspacePath?: string | null;
  updatedAt?: string;
}

interface P6Message {
  id: string;
  conversationId: string;
  sender: string;
  content: string;
  model?: string | null;
  siteName?: string | null;
  costCny?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  createdAt?: string;
  streaming?: boolean;
}

interface P6Task {
  id: string;
  title: string;
  description?: string;
  status: string;
  priority: number;
  modelId?: string | null;
  siteName?: string | null;
  reasoningEffort?: string;
  contextBudgetK?: number;
  settledCny?: number;
}

interface P6ExternalAgent {
  id: string;
  name: string;
  family?: string;
  installed: boolean;
  enabled: boolean;
  version?: string | null;
  gatewayConnected?: boolean;
  installHint?: string;
  description?: string;
}

interface P6Skill {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  trust?: string;
  source?: string;
  category?: string;
}

interface P6Offer {
  id: string;
  modelId: string;
  siteId: string;
  siteName: string;
  groupName?: string;
  multiplier?: number;
  effectiveCnyPerOfficialUsd?: number;
  callable?: boolean;
  supportsVision?: boolean;
}

interface P6PendingApproval {
  id: string;
  runId?: string | null;
  conversationId?: string | null;
  actionType?: string;
  riskLevel?: string;
  status: string;
  targetDisplay?: string;
  createdAt?: string;
  expiresAt?: string;
  payload?: {
    toolName?: string;
    requesterLabel?: string;
    riskNotice?: string;
    previewSnippet?: string;
    undoable?: boolean;
    tier?: string;
    reason?: string;
  };
}

interface P6FleetWorkerLog {
  seq: number;
  at: string;
  level: "info" | "step" | "tool" | "warn" | "error";
  text: string;
}

interface P6FleetAnnotation {
  id: string;
  filePath: string;
  lineNumber: number;
  comment: string;
  createdAt: string;
  diffHash?: string;
  stale?: boolean;
}

interface P6FleetWorker {
  workerId: string;
  taskId: string;
  title: string;
  engine: "native" | "codex_cli" | "claude_cli";
  worktreePath: string;
  branchName?: string;
  dependsOn?: string[];
  blockedBy?: string[];
  modelId?: string;
  resolvedModelId?: string;
  dispatchMode?: "split" | "race";
  raceGroupId?: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "aborted";
  phase?: string;
  reviewStatus?: "pending" | "attested" | "acp_passed" | "acp_blocked" | "merged" | "discarded";
  revisionNumber?: number;
  viewMode: "chat" | "terminal";
  linkHealth: string;
  summary: string;
  changedFiles: string[];
  diffText: string;
  diffHash?: string;
  annotations: P6FleetAnnotation[];
  logs?: P6FleetWorkerLog[];
  lastLogSeq?: number;
  updatedAt: string;
}

interface P6FleetSession {
  canRetry?: boolean;
  shareResults?: boolean;
  retryOf?: string;
  fleetId: string;
  goal: string;
  repoRoot: string;
  dispatchMode?: "split" | "race";
  workers: P6FleetWorker[];
  status: "planning" | "running" | "reviewing" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

interface P6AcpSuggestion {
  id: string;
  filePath: string;
  lineNumber: number;
  severity: string;
  comment: string;
  diffHash?: string;
  reviewerModel?: string;
}

interface P6AcpReviewResult {
  passed: boolean;
  summary: string;
  blockingIssues: string[];
  suggestions: P6AcpSuggestion[];
  reviewerModel: string;
  diffHash?: string;
}

interface P6FleetPrefill {
  goal: string;
  repoRoot?: string;
  mode?: "split" | "race";
  nonce: number;
}

function p6Bridge(): Record<string, any> | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { patter?: Record<string, any> }).patter ?? null;
}

function p6FmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  return `$${val.toFixed(2)}`;
}

function p6FmtCny(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "¥0.00";
  return `¥${val.toFixed(digits)}`;
}

// DESIGN.md rule #3: NEVER display raw ms numbers in cockpit status labels.
function p6HealthWord(pool: P6PoolItem): { label: string; tone: "ok" | "warn" | "muted" } {
  if (pool.enabledKeyCount === 0 && !pool.hasLoginSession) {
    return { label: "待配密钥", tone: "warn" };
  }
  if (pool.health === "cooldown") return { label: "冷却中", tone: "warn" };
  if (pool.health === "low_balance") return { label: "低额预警", tone: "warn" };
  if (typeof pool.avgTtftMs === "number" && pool.avgTtftMs > 0) {
    if (pool.avgTtftMs < 600) return { label: "极速", tone: "ok" };
    if (pool.avgTtftMs < 1500) return { label: "畅通", tone: "ok" };
    return { label: "稳定", tone: "ok" };
  }
  return { label: "就绪", tone: "ok" };
}

function p6ComputePoolWaterPercent(analytics: P6QuotaAnalytics | null): number | null {
  // M26 真实水位：无数据返回 null（待同步空槽），禁最低装饰水位（DESIGN §6.1）
  if (!analytics || !Array.isArray(analytics.pools) || analytics.pools.length === 0) return null;
  let totalBal = 0;
  let totalBase = 0;
  for (const p of analytics.pools) {
    if (typeof p.balanceUsd === "number" && Number.isFinite(p.balanceUsd) && p.balanceUsd >= 0) {
      totalBal += p.balanceUsd;
      const base = typeof p.baselineUsd === "number" && p.baselineUsd > 0 ? p.baselineUsd : Math.max(p.balanceUsd, 10);
      totalBase += base;
    }
  }
  if (totalBase <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((totalBal / totalBase) * 100)));
}

function p6EffortLabel(effort: string): string {
  const map: Record<string, string> = {
    off: "关闭",
    low: "轻量",
    medium: "均衡",
    high: "深入",
    xhigh: "极深"
  };
  return map[effort] || effort;
}

function p6BudgetLabel(k: number): string {
  return k >= 1000 ? "1M" : `${k}K`;
}

// Lightweight, XSS-safe Markdown renderer (paragraphs, headings, fenced code blocks,
// lists, blockquotes, inline code & bold) using host jsx without dangerouslySetInnerHTML.
function p6RenderInline(
  host: { jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown },
  text: string,
  keyPrefix: string
): unknown[] {
  const parts: unknown[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(host.jsx("code", { children: tok.slice(1, -1) }, `${keyPrefix}-c-${idx++}`));
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(host.jsx("strong", { children: tok.slice(2, -2) }, `${keyPrefix}-b-${idx++}`));
    }
    last = match.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function p6RenderMarkdown(
  host: { jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown },
  content: string
): unknown {
  const raw = String(content || "");
  if (!raw.trim()) return null;
  const blocks: unknown[] = [];
  const fenceParts = raw.split(/```/);
  fenceParts.forEach((seg, segIdx) => {
    if (segIdx % 2 === 1) {
      const nl = seg.indexOf("\n");
      const lang = nl >= 0 ? seg.slice(0, nl).trim() : "";
      const code = nl >= 0 ? seg.slice(nl + 1) : seg;
      blocks.push(
        host.jsxs("pre", {
          children: [
            lang ? host.jsx("div", {
              style: { fontSize: 10.5, color: "var(--p6-muted)", marginBottom: 4, textTransform: "uppercase" },
              children: lang
            }) : null,
            host.jsx("code", { children: code.replace(/\n$/, "") })
          ]
        }, `code-${segIdx}`)
      );
      return;
    }
    const lines = seg.split(/\r?\n/);
    let listBuf: string[] = [];
    const flushList = (k: string) => {
      if (!listBuf.length) return;
      blocks.push(
        host.jsx("ul", {
          style: { margin: "6px 0", paddingLeft: 20 },
          children: listBuf.map((item, i) =>
            host.jsx("li", { style: { marginBottom: 3 }, children: p6RenderInline(host, item, `${k}-${i}`) }, `${k}-li-${i}`)
          )
        }, k)
      );
      listBuf = [];
    };
    lines.forEach((line, lIdx) => {
      const trimmed = line.trim();
      const key = `b-${segIdx}-${lIdx}`;
      if (!trimmed) {
        flushList(`${key}-ul`);
        return;
      }
      if (/^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
        listBuf.push(trimmed.replace(/^([-*•]|\d+\.)\s+/, ""));
        return;
      }
      flushList(`${key}-ul`);
      if (trimmed.startsWith("### ")) {
        blocks.push(host.jsx("h4", { style: { margin: "10px 0 4px", fontSize: 14.5, fontWeight: 700 }, children: p6RenderInline(host, trimmed.slice(4), key) }, key));
      } else if (trimmed.startsWith("## ")) {
        blocks.push(host.jsx("h3", { style: { margin: "12px 0 5px", fontSize: 15.5, fontWeight: 700, color: "var(--p6-primary)" }, children: p6RenderInline(host, trimmed.slice(3), key) }, key));
      } else if (trimmed.startsWith("# ")) {
        blocks.push(host.jsx("h2", { style: { margin: "12px 0 6px", fontSize: 17, fontWeight: 700 }, children: p6RenderInline(host, trimmed.slice(2), key) }, key));
      } else if (trimmed.startsWith("> ")) {
        blocks.push(host.jsx("blockquote", {
          style: { margin: "6px 0", padding: "6px 10px", borderRadius: 10, background: "rgba(238,244,242,0.7)", color: "var(--p6-muted)", fontSize: 13 },
          children: p6RenderInline(host, trimmed.slice(2), key)
        }, key));
      } else {
        blocks.push(host.jsx("p", { style: { margin: "4px 0" }, children: p6RenderInline(host, line, key) }, key));
      }
    });
    flushList(`end-ul-${segIdx}`);
  });
  return host.jsx(host.Fragment, { children: blocks });
}
