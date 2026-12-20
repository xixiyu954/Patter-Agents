/**
 * Stage 1+2 feature flags (xhigh pre-review §3).
 *
 * Every new capability defaults OFF so the upgraded build behaves like
 * v5.0.0 until a flag is explicitly enabled in the DB settings table
 * (`feature.<name>` = "true"/"false"). Locked flags cannot be enabled on a
 * real user database at all this stage (v2 vault writes would be unreadable
 * after downgrading to v5.0.0; destructive DB maintenance / orphan-attachment
 * deletion are irreversible). Environment overrides
 * (PATTER_FEATURE_<NAME>=1/0) are honoured only in an unpackaged build with
 * PATTER_FEATURE_TEST_MODE=1, i.e. isolated verification runs.
 *
 * Two-phase wiring: the database constructor reads `sqliteHardening`
 * through readRawFlag() before services exist; everything else receives an
 * immutable snapshot via loadFeatureFlags() after the DB is open. Flags are
 * not hot-switched at runtime.
 */

export interface FeatureFlagDef {
  /** Default when the setting is missing/invalid. 6.2.0: the trilogy group (engineeringHarness/openUiCards/editorialDiagrams/unifiedApproval) defaults ON; explicit DB values still win, and the one-time 6.2.0 migration flips stored "false" for exactly those four (see ecosystem/migration620.ts). */
  defaultValue: boolean;
  /** Locked flags stay off on real databases regardless of settings/env. */
  locked?: boolean;
  description: string;
}

export const FEATURE_FLAGS = {
  sqliteHardening: { defaultValue: false, description: "PR-1 pragmas + indexes + migration ledger" },
  dbMaintenance: { defaultValue: false, locked: true, description: "PR-1 destructive rollup/prune maintenance" },
  vaultV2Write: { defaultValue: false, locked: true, description: "PR-3 write v2: vault ciphertext (downgrade-unsafe)" },
  vaultStrictNoPlaintext: { defaultValue: false, description: "PR-3 refuse plaintext vault fallback" },
  secureIpc: { defaultValue: false, description: "PR-3 sender/frame validation on all IPC handlers" },
  hardenMainWindow: { defaultValue: false, description: "PR-3 main-window navigation/webview/permission hardening" },
  hardenThirdPartyLoginWindow: { defaultValue: false, description: "PR-3 login-window hardening (exact-origin fix is always on)" },
  externalUrlIdnGuard: { defaultValue: false, description: "PR-3 block xn-- external URLs" },
  gatewayHostGuard: { defaultValue: false, description: "PR-2 Host header validation" },
  gatewayBodyLimit: { defaultValue: false, description: "PR-2 16MB bounded request body" },
  gatewayCorsStrict: { defaultValue: false, description: "PR-2 strict CORS allowlist instead of *" },
  gatewayAuth: { defaultValue: false, description: "PR-2 require local gateway API key" },
  gatewayUsageMeter: { defaultValue: false, description: "PR-2 record real token usage from upstream" },
  gatewayForwardHeaders: { defaultValue: false, description: "PR-2 forward allowlisted upstream headers" },
  gatewayCircuitBreaker: { defaultValue: false, description: "PR-2 skip circuit-broken credentials" },
  gatewayStreamUsageInject: { defaultValue: false, description: "PR-2 inject stream_options.include_usage" },
  protocolCompat: { defaultValue: false, description: "PR-4 payload sanitize / 400 heal / tool-name codec" },
  proxyBypassPrivate: { defaultValue: false, description: "PR-4 bypass proxy for private/.local/.lan hosts" },
  sseIdleWatchdog: { defaultValue: false, description: "PR-4 SSE idle-stream watchdog" },
  relayAdminHeaders: { defaultValue: false, description: "PR-4 New-Api-User style relay admin headers" },
  streamCoalescing: { defaultValue: false, description: "PR-7 33ms delta coalescing (legacy event shape)" },
  promptCacheSticky: { defaultValue: false, description: "PR-9 sticky prompt-cache routing (not wired: no conversationId)" },
  smartMemoryRetrieval: { defaultValue: false, description: "PR-9 relevance-ranked project memory retrieval" },
  attachmentTextDecode: { defaultValue: false, description: "PR-10 UTF-16/GB18030 attachment text decoding" },
  attachmentImageOptimize: { defaultValue: false, description: "PR-10 optimize staged images for vision" },
  multimodalPipeline: { defaultValue: false, description: "PR-10 provider multimodal content builder" },
  attachmentOrphanSweep: { defaultValue: false, locked: true, description: "PR-10 physical orphan attachment deletion" },
  workspaceIntelligence: { defaultValue: false, description: "PR-11 BFS workspace scan / line reader / repo map" },
  adaptiveEnhancer: { defaultValue: false, description: "PR-11 adaptive prompt enhancer parsing/anchors" },
  // Stage 3 (PR-14/12/13/15/16): all default off. Side-effect capabilities
  // additionally require unifiedApproval at registration AND execution time
  // (fail-closed interlock, xhigh pre-review P0-01/P0-12).
  unifiedApproval: { defaultValue: true, description: "PR-14 deterministic approval gate in ToolRegistry.invoke" },
  undoCheckpoints: { defaultValue: false, description: "PR-14 file-level undo checkpoints (mandatory for applyPatch)" },
  skillBundleInstall: { defaultValue: false, description: "PR-12 full skill directory bundle install + lock verification" },
  engineeringTools: { defaultValue: false, description: "PR-13 workspace grep/applyPatch/runCommand tools (requires unifiedApproval)" },
  mcpClientTools: { defaultValue: false, description: "PR-13 MCP HTTP client tools (requires unifiedApproval; stdio not started)" },
  worktreeIsolation: { defaultValue: false, description: "PR-15 git worktree isolation service (requires unifiedApproval)" },
  acpReviewPipeline: { defaultValue: false, description: "PR-15 ACP heterogeneous review pipeline (requires unifiedApproval)" },
  crossToolConfigSync: { defaultValue: false, description: "PR-16 cross-tool config sync coordinator (requires unifiedApproval)" },
  // Stage 4 (PR-22A/17A): both default off. workstationDb alone only
  // creates the four workstation tables + repository (no execution).
  // nativeAgentRuntime additionally requires unifiedApproval AND
  // workstationDb AND a healthy applied migration, checked at
  // construction and again at runGoal time (fail-closed interlock,
  // stage4 xhigh pre-review Q1). The production model adapter is not
  // wired in stage 4 (NATIVE_MODEL_NOT_WIRED); no IPC entry exists.
  workstationDb: { defaultValue: false, description: "PR-22A workstation tables + WorkstationRepository" },
  nativeAgentRuntime: { defaultValue: false, description: "PR-17A native agent runtime skeleton (requires unifiedApproval + workstationDb)" },
  // Stage 5 (PR-19/17B/18/20+22B/21): all default off, fail-closed
  // interlocks checked at registration AND execution time.
  //  - localScriptTools: script.run tool (requires unifiedApproval;
  //    controlled local execution, NOT an OS sandbox, per-call approval).
  //  - windowsGuiAutomation: GUI engine + gui.executeGoal tool
  //    (requires unifiedApproval + workstationDb audit + win32 +
  //    registered emergency kill switch + wired vision provider;
  //    production vision is not wired, so the tool stays unregistered).
  //  - workflowScheduler: DAG/cron/file-watch scheduler (requires
  //    unifiedApproval + workstationDb + six-condition startup gate;
  //    script/gui nodes still approve per execution via ToolRegistry).
  //  - workstationHud: independent non-focus-stealing HUD window.
  //  - workstationStudio: renderer Studio/Drawer/security-center panel
  //    + workstation IPC (mutations capability-checked; safety-lowering
  //    changes additionally require unifiedApproval).
  //  - imRemoteBridge: IM skeleton only; no official channel transport
  //    is wired, handleIncoming always refuses (never fake-connected).
  localScriptTools: { defaultValue: false, description: "PR-17B script.run tool, controlled local execution non-sandbox (requires unifiedApproval)" },
  windowsGuiAutomation: { defaultValue: false, description: "PR-19 Windows GUI engine + gui.executeGoal (requires unifiedApproval + workstationDb + kill switch + vision)" },
  workflowScheduler: { defaultValue: false, description: "PR-18 workflow scheduler DAG/cron/file-watch (requires unifiedApproval + workstationDb + startup gate)" },
  workstationHud: { defaultValue: false, description: "PR-20 independent HUD overlay window (focusable:false, minimal preload)" },
  workstationStudio: { defaultValue: false, description: "PR-20+22B Workflow Studio / Artifact Drawer / security center panel + IPC" },
  imRemoteBridge: { defaultValue: false, description: "PR-21 IM remote bridge skeleton (no channel transport wired; always refuses)" },
  // Stage 6+7 (PR-24B/25/23/26/27 + Suzhou v9): all default off,
  // fail-closed interlocks checked at registration AND execution time.
  //  - designRegistry: Design Registry + system-prompt injection.
  //    Read-only; Patter's own DESIGN.md is never injected into user
  //    projects (explicit preset -> workspace DESIGN.md -> null).
  //  - engineeringHarness: six-phase gate (requires unifiedApproval;
  //    gate runs inside ToolRegistry.invoke, PR-14 + PR-25 both must
  //    pass; state persisted in patter.db settings, survives restart).
  //  - agentFleet: Fleet orchestration (requires unifiedApproval +
  //    worktreeIsolation + nativeAgentRuntime + workstationDb; worker
  //    execution only via stage4 runGoal, production model not wired
  //    so launch fails closed; merge via stage3 attest+merge).
  //  - openUiCards: OpenUI stream cards in the message pipeline
  //    (typed actions only, unified approval + idempotency in main).
  //  - editorialDiagrams: 10-category diagram generation + preview;
  //    model tool requires unifiedApproval, export requires approval.
  //  - suzhouUi: Suzhou v9 three-layer UI + MoonGate/WaterTank bound
  //    to real state; legacy light/paper/dark setting is preserved
  //    (not overwritten) and only visually normalized while on.
  designRegistry: { defaultValue: false, description: "PR-24B Design Registry + prompt injection (explicit preset -> workspace DESIGN.md -> null)" },
  engineeringHarness: { defaultValue: true, description: "PR-25 six-phase engineering gate, persisted state (requires unifiedApproval)" },
  agentFleet: { defaultValue: false, description: "PR-23 Fleet orchestration via stage3 worktree + stage4 runtime (requires unifiedApproval + worktreeIsolation + nativeAgentRuntime + workstationDb)" },
  openUiCards: { defaultValue: true, description: "PR-26 OpenUI stream cards, typed actions via unified approval + idempotency" },
  editorialDiagrams: { defaultValue: true, description: "PR-27 editorial diagram generation, 10 categories (tool/export require unifiedApproval)" },
  suzhouUi: { defaultValue: false, description: "Stage 7 Suzhou v9 UI: workbench/welcome/garden, MoonGate + real water level, legacy theme preserved" },
} as const satisfies Record<string, FeatureFlagDef>;

export type FeatureFlagName = keyof typeof FEATURE_FLAGS;

export interface FeatureFlagSnapshot {
  isEnabled(name: FeatureFlagName): boolean;
  values(): Record<FeatureFlagName, boolean>;
  testMode: boolean;
  /** Isolated test data directory declared for locked-flag execution. */
  testDataDir: string | null;
}

/**
 * Locked (destructive / downgrade-unsafe) flags may only execute inside an
 * explicitly declared isolated test data directory, never merely because
 * the process is unpackaged or in feature-test mode. Execution points must
 * call this with their real data directory (defence in depth: the registry
 * alone is not proof of isolation).
 */
export function isLockedExecutionAllowed(
  snapshot: FeatureFlagSnapshot,
  dataDir: string | null | undefined
): boolean {
  if (!snapshot.testMode || !snapshot.testDataDir || !dataDir) return false;
  try {
    // Real-path boundary check (P1-R07): resolve symlinks/junctions and
    // compare with platform-correct case sensitivity, not string prefix.
    const { realpathSync } = require("node:fs") as typeof import("node:fs");
    const { resolve, sep, dirname, basename, join } = require("node:path") as typeof import("node:path");
    const realResolve = (p: string): string => {
      let current = resolve(p);
      const rest: string[] = [];
      for (;;) {
        try {
          return join(realpathSync(current), ...rest.reverse());
        } catch {
          const parent = dirname(current);
          if (parent === current) throw new Error("unresolvable path");
          rest.push(basename(current));
          current = parent;
        }
      }
    };
    const root = realResolve(snapshot.testDataDir);
    const dir = realResolve(dataDir);
    const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
    const rootFolded = fold(root);
    const dirFolded = fold(dir);
    return dirFolded === rootFolded || dirFolded.startsWith(`${rootFolded}${sep}`);
  } catch {
    return false;
  }
}

function envOverride(name: FeatureFlagName): boolean | null {
  const key = `PATTER_FEATURE_${name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;
  const raw = process.env[key];
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return null;
}

export function isFeatureTestMode(isPackaged: boolean): boolean {
  return !isPackaged && process.env.PATTER_FEATURE_TEST_MODE === "1";
}

function resolveFlag(
  name: FeatureFlagName,
  settingValue: string | null,
  testMode: boolean
): boolean {
  const def: FeatureFlagDef = FEATURE_FLAGS[name];
  // Locked flags additionally require a declared isolated test data dir;
  // execution points re-verify the real directory via
  // isLockedExecutionAllowed().
  if (def.locked && !(testMode && process.env.PATTER_FEATURE_TEST_DATA_DIR)) {
    return false;
  }
  if (testMode) {
    const env = envOverride(name);
    if (env !== null) return env;
  }
  if (settingValue === "true") return true;
  if (settingValue === "false") return false;
  return def.defaultValue;
}

/**
 * Read one flag straight from a raw DatabaseSync connection (used by the DB
 * constructor before the settings service exists). Missing table/row or any
 * read error resolves to the registry default.
 */
export function readRawFlag(
  db: { prepare(sql: string): { get(...args: unknown[]): unknown } },
  name: FeatureFlagName,
  isPackaged: boolean
): boolean {
  let settingValue: string | null = null;
  try {
    const row = db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(`feature.${name}`) as { value?: unknown } | undefined;
    if (row && typeof row.value === "string") settingValue = row.value;
  } catch {
    settingValue = null;
  }
  return resolveFlag(name, settingValue, isFeatureTestMode(isPackaged));
}

export function loadFeatureFlags(opts: {
  getSetting: (key: string, fallback: string) => string;
  isPackaged: boolean;
}): FeatureFlagSnapshot {
  const testMode = isFeatureTestMode(opts.isPackaged);
  const resolved = {} as Record<FeatureFlagName, boolean>;
  for (const name of Object.keys(FEATURE_FLAGS) as FeatureFlagName[]) {
    let settingValue: string | null = null;
    try {
      const raw = opts.getSetting(`feature.${name}`, "");
      settingValue = raw === "" ? null : raw;
    } catch {
      settingValue = null;
    }
    resolved[name] = resolveFlag(name, settingValue, testMode);
  }
  return {
    isEnabled: (name) => resolved[name] === true,
    values: () => ({ ...resolved }),
    testMode,
    testDataDir: testMode
      ? process.env.PATTER_FEATURE_TEST_DATA_DIR || null
      : null,
  };
}

/** All-off snapshot used before wiring / in unit tests. */
export function disabledFeatureFlags(): FeatureFlagSnapshot {
  const resolved = {} as Record<FeatureFlagName, boolean>;
  for (const name of Object.keys(FEATURE_FLAGS) as FeatureFlagName[]) {
    resolved[name] = false;
  }
  return {
    isEnabled: () => false,
    values: () => ({ ...resolved }),
    testMode: false,
    testDataDir: null,
  };
}
