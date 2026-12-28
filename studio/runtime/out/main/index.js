// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/index.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let electron = require("electron");
let zod = require("zod");
const { IPC_CHANNELS } = require("../shared/ipcChannels.js");
const { cnyToNanoBigInt } = require("../shared/money.js");
const { buildSmartStackRecipe } = require("../shared/pricingMath.js");
const { PROVIDER_TEMPLATE_PRESETS } = require("../shared/providerTemplates.js");
const { enhanceRequestSchema, enhancerMarkActionSchema, skillDeleteBindingSchema, skillLoadResourceSchema, skillMatchSchema, skillSetBindingSchema, skillSetEnabledSchema, skillSetTrustSchema } = require("../shared/schemas/enhancerSchemas.js");
const { artifactExportRequestSchema, artifactListFilterSchema } = require("../shared/schemas/artifactSchemas.js");
const { addBudgetSchema, approvalDecideSchema, routingPreviewSchema, startRunSchema } = require("../shared/schemas/runSchemas.js");
const { addRemoteConnectorSchema, addSubscriptionSchema, compareOrRegenerateSchema, desktopPrefsPatchSchema, memorySetEnabledSchema, memoryUpsertSchema, networkOptionsPatchSchema, networkTestOneSchema, permissionModeV3Schema, proxyProfileSchema, skillHubFilterSchema, skillHubSearchSchema, stageAttachmentSchema } = require("../shared/schemas/p3Schemas.js");
const { layoutPrefsSchema } = require("../shared/schemas/ipcSchemas.js");
const { PatterDatabase } = require("./db/database.js");
const { DesktopLifecycleService, resolveBrandIconPath } = require("./desktop/desktopLifecycleService.js");
const { SecretVault } = require("./security/vault.js");
const { PatterAgentToolLoop } = require("./services/agent/agentToolLoop.js");
const { ApprovalService } = require("./services/agent/approvalService.js");
const { RunEventService } = require("./services/agent/runEventService.js");
const { RunManager } = require("./services/agent/runManager.js");
const { NetworkProxyService } = require("./services/network/networkProxyService.js");
const { ToolRegistry } = require("./services/agent/toolRegistry.js");
const { AgentConnectorRegistry } = require("./services/agents/agentConnectorRegistry.js");
const { ExternalAgentManager } = require("./services/agents/externalAgentManager.js");
const { ArtifactExportService } = require("./services/artifacts/artifactExportService.js");
const { PatterArtifactService } = require("./services/artifacts/artifactService.js");
const { AttachmentService } = require("./services/attachments/attachmentService.js");
const { defaultBriefAndOutPaths, runAstraArchitectTask } = require("./services/astraArchitect.js");
const { BudgetService } = require("./services/budgetService.js");
const { ChatService } = require("./services/chatService.js");
const { PatterCostPolicyRouter } = require("./services/costPolicyRouter.js");
const { ExpertRegistry } = require("./services/experts/expertRegistry.js");
const { LocalGatewayServer } = require("./services/gatewayServer.js");
const { ProjectMemoryService } = require("./services/memory/projectMemoryService.js");
const { PatterPromptEnhancerService } = require("./services/promptEnhancerService.js");
const { ProviderTemplateService } = require("./services/relay/providerTemplateService.js");
const { RouteOfferService } = require("./services/relay/routeOfferService.js");
const { SiteService } = require("./services/siteAdapter.js");
const { GitHubSkillHubService } = require("./services/skillhub/githubSkillHubService.js");
const { SkillRegistryService } = require("./services/skills/skillRegistry.js");
const { ToolAdapterService } = require("./services/toolAdapter.js");
// Stage 3 (PR-14/13/15/16): approval-gated service facade.
const { Stage3Services } = require("./services/stage3Services.js");
// Stage 4 (PR-22A/17A): workstation persistence + native runtime
// skeleton facade. No IPC, no model wiring, no scheduler in stage 4.
const { Stage4Services } = require("./services/stage4Services.js");
// Stage 5 (PR-19/17B/18/20/22B/21): GUI/script/scheduler/HUD/Studio
// facade + IM skeleton. All flags default off; production vision,
// model and ACP reviewer are not wired and fail closed (see facade).
const { Stage5Services } = require("./services/stage5Services.js");
// Stage 6+7 (PR-24B/25/23/26/27 + Suzhou v9): ecosystem facade.
// All flags default off; Fleet/OpenUI/diagram-export side
// effects go through unified approval, no third execution system.
const { Stage67Services } = require("./services/stage67Services.js");
const {
	createProductionModelAdapter,
	createProductionVisionProvider,
	createProductionAcpReviewer,
	createProductionImTransport,
	createProductionFleetCliAdapters
} = require("./services/productionAdapters.js");
const { UndoCheckpointManager } = require("../stage12/main/services/undoCheckpointManager.js");
const { ConfigSnapshotTimeline } = require("../stage12/main/services/crossToolConfigSyncHub.js");
const { AutoUpdateService } = require("./services/updater/autoUpdateService.js");
const { UsageSettlementService } = require("./services/usageSettlementService.js");
const { WorkspaceService } = require("./services/workspaceService.js");
// Stage 1+2: feature flags + Electron hardening from the isolated stage12
// tree. All new behaviour defaults off; startup order and the BOOTSTRAP
// payload shape are unchanged (PR-8 conservative scope).
const { loadFeatureFlags, disabledFeatureFlags } = require("../stage12/main/featureFlags.js");
const electronGuard = require("../stage12/main/security/electronRuntimeGuard.js");
var featureFlags = disabledFeatureFlags();
var stage12Timers = [];
// src/main/index.ts
const isSmokeTest = process.argv.includes("--smoke-test");
const isPreview = require("../../package.json").patterPreview === true;
var mainWindow = null;
var db;
var vault;
var siteService;
var toolService;
var chatService;
var gatewayServer;
var workspaceService;
var costRouter;
var budgetService;
var settlementService;
var skillRegistry;
var promptEnhancer;
var artifactService;
var approvalService;
var artifactExportService;
var toolRegistry;
var runEventService;
var agentToolLoop;
var runManager;
var networkProxyService;
var routeOfferService;
var expertRegistry;
var skillHubService;
var connectorRegistry;
var externalAgentManager;
var providerTemplateService;
var autoUpdateService;
var projectMemoryService;
var attachmentService;
var desktopLifecycle;
var stage3Services;
var stage4Services;
var stage5Services;
var stage67Services;
var stage4QuitState = "idle"; // idle | draining | drained
var stage4QuitInProgress = false;
var quitCleanupStarted = false;
// Stage 5/6+7 route-d renderer: prefer the generated renderer-v55 copy
// whenever present (both Stage 5 and Stage 6+7 panels return null while
// their feature flags are off, while the cloud-direct footer & version
// normalizer runs cleanly for every user); fall back to the untouched
// v5.0.0 renderer only if renderer-v55 is absent.
function stage5RendererEntryPath() {
	const original = (0, node_path.join)(__dirname, "../renderer/index.html");
	const generated = (0, node_path.join)(__dirname, "../renderer-v55/index.html");
	try {
		if ((0, node_fs.existsSync)(generated)) return generated;
	} catch {}
	return original;
}
var addSiteSchema = zod.z.object({
	name: zod.z.string().min(1).max(80),
	baseUrl: zod.z.string().max(300).default(""),
	panelKind: zod.z.enum([
		"sub2api",
		"new-api",
		"one-api",
		"generic-openai",
		"catalog-only"
	]),
	paidCny: zod.z.number().nonnegative().optional(),
	receivedUsd: zod.z.number().positive().optional(),
	userConcurrency: zod.z.number().int().min(1).max(1e3).optional(),
	notes: zod.z.string().max(1e3).optional()
});
var addLotSchema = zod.z.object({
	siteId: zod.z.string().min(1),
	paidCny: zod.z.number().nonnegative(),
	receivedUsd: zod.z.number().positive(),
	note: zod.z.string().max(300).default("")
});
var upsertGroupSchema = zod.z.object({
	id: zod.z.string().optional(),
	siteId: zod.z.string().min(1),
	groupName: zod.z.string().min(1).max(120),
	vendor: zod.z.enum([
		"openai",
		"anthropic",
		"google",
		"deepseek",
		"domestic",
		"grok",
		"other"
	]),
	multiplier: zod.z.number().positive(),
	billingMode: zod.z.enum(["token", "per_image"]),
	perImageUsd: zod.z.number().nonnegative().nullable(),
	qualityTags: zod.z.array(zod.z.string().max(32)),
	models: zod.z.array(zod.z.string().max(120)),
	notes: zod.z.string().max(500).default("")
});
var officialPriceSchema = zod.z.object({
	model: zod.z.string().min(1).max(120),
	vendor: zod.z.enum([
		"openai",
		"anthropic",
		"google",
		"deepseek",
		"domestic",
		"grok",
		"other"
	]),
	inputUsdPer1M: zod.z.number().nonnegative(),
	outputUsdPer1M: zod.z.number().nonnegative(),
	cacheReadUsdPer1M: zod.z.number().nonnegative(),
	contextWindow: zod.z.string().max(40).default("")
});
var addKeySchema = zod.z.object({
	siteId: zod.z.string().min(1),
	groupId: zod.z.string().nullable(),
	label: zod.z.string().min(1).max(80),
	apiKey: zod.z.string().min(4).max(500)
});
var codexApplySchema = zod.z.object({
	target: zod.z.enum(["gateway", "direct-site"]),
	siteId: zod.z.string().optional(),
	model: zod.z.string().min(1).max(120),
	apiKeyPlain: zod.z.string().optional(),
	keyId: zod.z.string().optional(),
	enableWebsocketV2: zod.z.boolean(),
	gatewayPort: zod.z.number().int().min(1024).max(65535)
});
var roleSchema = zod.z.object({
	id: zod.z.string(),
	name: zod.z.string().min(1).max(60),
	avatar: zod.z.string().max(8),
	color: zod.z.string().max(20),
	workerKind: zod.z.enum([
		"api",
		"codex",
		"antigravity"
	]),
	preferredModel: zod.z.string().min(1).max(120),
	scenario: zod.z.enum([
		"think",
		"default",
		"background",
		"longContext"
	]),
	minQualityTags: zod.z.array(zod.z.string()),
	budgetCnyPerTask: zod.z.number().nonnegative(),
	systemPrompt: zod.z.string().max(4e3),
	tools: zod.z.array(zod.z.string()),
	pinned: zod.z.boolean().optional()
});
var arenaSideSchema = zod.z.object({
	workerKind: zod.z.enum([
		"api",
		"codex",
		"antigravity"
	]),
	siteId: zod.z.string().nullable(),
	model: zod.z.string().min(1).max(120)
});
var sendMessageSchema = zod.z.object({
	conversationId: zod.z.string().min(1),
	content: zod.z.string().min(1).max(2e6),
	mode: zod.z.enum([
		"direct",
		"ensemble",
		"arena"
	]).default("direct"),
	workerKind: zod.z.enum([
		"api",
		"codex",
		"antigravity"
	]),
	siteId: zod.z.string().nullable(),
	keyId: zod.z.string().nullable(),
	model: zod.z.string().min(1).max(120),
	permissionMode: zod.z.enum([
		"ask",
		"auto-edit",
		"plan"
	]),
	reasoningEffort: zod.z.enum([
		"off",
		"low",
		"medium",
		"high",
		"xhigh"
	]).optional(),
	contextBudgetK: zod.z.number().int().positive().max(2e3).optional(),
	attachedFiles: zod.z.array(zod.z.object({
		relPath: zod.z.string(),
		content: zod.z.string()
	})).optional(),
	delegatedRoleId: zod.z.string().nullable().optional(),
	teamId: zod.z.string().nullable().optional(),
	requirePlanApproval: zod.z.boolean().optional(),
	arenaLeft: arenaSideSchema.optional(),
	arenaRight: arenaSideSchema.optional()
});
function applyWindowTheme(theme) {
	if (!mainWindow || mainWindow.isDestroyed()) return;
	const c = {
		light: {
			bg: "#F5F8F7",
			bar: "#EDF3F1",
			sym: "#405551"
		},
		paper: {
			bg: "#F6F1E7",
			bar: "#EFE8DB",
			sym: "#514C42"
		},
		dark: {
			bg: "#0E191B",
			bar: "#0B1517",
			sym: "#BDCECB"
		}
	}[theme];
	mainWindow.setBackgroundColor(c.bg);
	try {
		mainWindow.setTitleBarOverlay({
			color: c.bar,
			symbolColor: c.sym,
			height: 40
		});
	} catch {}
}
async function buildBootstrap() {
	const sites = db.listSites();
	const purchaseLots = db.listPurchaseLots();
	const apiKeys = db.listApiKeys();
	const subscriptions = db.v3.listSubscriptions();
	const [connectors, externalAgents] = await Promise.all([connectorRegistry.listAll().catch(() => []), externalAgentManager.list(false).catch(() => [])]);
	return {
		sites,
		purchaseLots,
		groups: db.listGroups(),
		officialPrices: db.listOfficialPrices(),
		apiKeys,
		roles: db.listRoles(),
		teams: db.listTeams(),
		conversations: db.listConversations(),
		usageToday: db.getUsageTodaySummary(),
		recentUsage: db.listRecentUsage(30),
		gateway: gatewayServer.getStatus(),
		vault: {
			encryptionAvailable: vault.isEncryptionAvailable(),
			backend: vault.getBackendName(),
			dbPath: (() => { try { return node_fs.realpathSync.native(db.dbPath); } catch { return db.dbPath; } })(),
			dbSizeBytes: db.getDbSizeBytes(),
			apiKeyCount: apiKeys.length,
			siteCount: sites.length
		},
		theme: db.getTheme(),
		layoutPrefs: db.v2.getLayoutPreferences(),
		schemaVersion: db.getSchemaVersion(),
		skills: skillRegistry.listIndex(),
		skillBindings: skillRegistry.listBindings(),
		recentRuns: db.v2.listRuns({ limit: 30 }),
		recentArtifacts: artifactService.list({ limit: 40 }),
		pendingApprovals: db.v2.listApprovals({
			status: "pending",
			limit: 20
		}),
		networkSettings: networkProxyService.getSettings(),
		routeOffers: routeOfferService.listOffers(),
		subscriptions,
		experts: expertRegistry.list(),
		skillHubSources: skillHubService.listSources(),
		skillHubCatalog: skillHubService.listCatalog(),
		connectors,
		defaultPermissionMode: db.v3.getDefaultPermissionMode(),
		updateState: autoUpdateService.getState(),
		onboarding: {
			completed: db.getSetting("onboarding_completed", "false") === "true" || apiKeys.length > 0 || sites.some((s) => s.hasLoginSession) || process.argv.includes("--p5-accept") || process.argv.includes("--p3-accept") || process.argv.includes("--p1-accept") || process.argv.includes("--smoke-test"),
			completedAt: db.getSetting("onboarding_completed_at", "") || null
		},
		desktopPrefs: desktopLifecycle.getPreferences(),
		memories: projectMemoryService.list(),
		boardTasks: db.v5.listTasks(),
		usageAnalytics: db.v5.getUsageAnalytics({
			sites,
			lots: purchaseLots,
			keys: apiKeys,
			subscriptions
		}),
		providerTemplates: [...PROVIDER_TEMPLATE_PRESETS],
		externalAgents,
		accountProfiles: db.v5.listAccounts()
	};
}
function registerIpc() {
	const rendererEntryPath = stage5RendererEntryPath();
	const devRendererUrl = !electron.app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null;
	const { wrapSensitiveHandler, assertTrustedSender } = require("./p621/sensitiveIpc621.js");
	const p621SenderDeps = {
		getMainWindow: () => mainWindow,
		isAllowedUrl: (url) => electronGuard.isAllowedMainEntryUrl(url, devRendererUrl || rendererEntryPath)
	};
	const handleIpc = featureFlags.isEnabled("secureIpc") ? electronGuard.createSecureIpcRegistrar(() => mainWindow && !mainWindow.isDestroyed() ? mainWindow : null, (url) => electronGuard.isAllowedMainEntryUrl(url, devRendererUrl || rendererEntryPath)) : (channel, handler) => electron.ipcMain.handle(channel, handler);
	// 6.2.1 integration: p621 modules installed once at db creation with a
	// queueing registrar; flush through the (possibly secure) registrar here.
	for (const [p621Channel, p621Handler] of p621PendingIpc.splice(0)) {
		try { handleIpc(p621Channel, wrapSensitiveHandler(p621Channel, p621Handler, p621SenderDeps)); } catch (err) { p6MainLog("p621", `通道 ${p621Channel} 注册失败（隔离）`, err instanceof Error ? err : new Error(String(err))); }
	}
	handleIpc(IPC_CHANNELS.BOOTSTRAP, () => buildBootstrap());
	handleIpc(IPC_CHANNELS.SET_THEME, (_e, raw) => {
		const theme = raw === "dark" || raw === "paper" ? raw : "light";
		db.setSetting("theme", theme);
		applyWindowTheme(theme);
		return theme;
	});
	handleIpc(IPC_CHANNELS.GET_LAYOUT_PREFS, () => db.v2.getLayoutPreferences());
	handleIpc(IPC_CHANNELS.SET_LAYOUT_PREFS, (_e, raw) => {
		const patch = layoutPrefsSchema.parse(raw ?? {});
		return db.v2.setLayoutPreferences(patch);
	});
	handleIpc(IPC_CHANNELS.INSPECT_ALL, async () => {
		const sites = db.listSites().filter((s) => Boolean(s.baseUrl));
		let onlineSites = 0;
		let syncedSites = 0;
		for (const s of sites) {
			if ((await siteService.probeSite(s.id)).ok) onlineSites++;
			if (s.hasLoginSession) {
				if ((await siteService.syncFromSession(s.id)).ok) syncedSites++;
			}
		}
		const env = await toolService.detectEnvironment();
		const gw = gatewayServer.getStatus();
		return {
			probedSites: sites.length,
			onlineSites,
			syncedSites,
			antigravityOk: env.antigravity.cliInstalled,
			codexConfigured: env.codex.configTomlExists,
			gatewayRunning: gw.running,
			summary: `全站巡检完成：${onlineSites}/${sites.length} 站点连通 · 同步 ${syncedSites} 站 · ${gw.running ? `云端直连（已开本地桥接 :${gw.port}）` : "云端直连"} · 反重力${env.antigravity.cliInstalled ? ` v${env.antigravity.cliVersion}` : "未检出"}`
		};
	});
	handleIpc(IPC_CHANNELS.GATEWAY_STATUS, () => gatewayServer.getStatus());
	handleIpc(IPC_CHANNELS.GATEWAY_TOGGLE, async () => {
		// v6.1.1: local gateway entry removed; always stay off (cloud-direct).
		db.setSetting("localGatewayEnabled", "false");
		await gatewayServer.stop();
		return gatewayServer.getStatus();
	});
	handleIpc(IPC_CHANNELS.GATEWAY_TEST_MCP, async () => {
		if (!gatewayServer.getStatus().running) {
			return { ok: false, tools: [], sampleOutput: "本地网关已移除，当前为纯云端直连模式。" };
		}
		const live = gatewayServer.getStatus();
		const tools = ((await (await fetch(live.mcpUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list"
			})
		})).json()).result?.tools ?? []).map((t) => t.name);
		const callJson = await (await fetch(live.mcpUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 2,
				method: "tools/call",
				params: {
					name: "patter_get_smart_recipe",
					arguments: {}
				}
			})
		})).json();
		return {
			ok: tools.length > 0,
			tools,
			sampleOutput: callJson.result?.content?.[0]?.text ?? ""
		};
	});
	handleIpc(IPC_CHANNELS.WORKSPACE_PICK, () => workspaceService.pickFolder());
	handleIpc(IPC_CHANNELS.WORKSPACE_INSPECT, (_e, rootPath) => workspaceService.inspectFolder(String(rootPath)));
	handleIpc(IPC_CHANNELS.WORKSPACE_READ_FILE, (_e, rootPath, relPath) => workspaceService.readFileSafe(String(rootPath), String(relPath)));
	handleIpc(IPC_CHANNELS.CHAT_LIST_MESSAGES, (_e, conversationId) => db.listMessages(String(conversationId)));
	handleIpc(IPC_CHANNELS.CHAT_CREATE_CONV, (_e, input) => db.createConversation(input || {}));
	handleIpc(IPC_CHANNELS.CHAT_UPDATE_CONV, (_e, id, patch) => db.updateConversation(String(id), patch || {}));
	handleIpc(IPC_CHANNELS.CHAT_DELETE_CONV, (_e, id) => db.deleteConversation(String(id)));
	handleIpc(IPC_CHANNELS.CHAT_EXPORT_MD, (_e, id) => db.exportConversationMarkdown(String(id)));
	handleIpc(IPC_CHANNELS.CHAT_SEND, (_e, raw) => chatService.sendMessage(sendMessageSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.CHAT_APPROVE_ENSEMBLE, (_e, convId, msgId) => chatService.approveEnsemble(String(convId), String(msgId)));
	handleIpc(IPC_CHANNELS.CHAT_ABORT, (_e, convId) => chatService.abort(String(convId)));
	handleIpc(IPC_CHANNELS.CHAT_PICK_WINNER, (_e, msgId, side) => chatService.pickArenaWinner(String(msgId), side));
	handleIpc(IPC_CHANNELS.SITES_ADD, (_e, raw) => db.addSite(addSiteSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.SITES_UPDATE, (_e, id, patch) => db.updateSite(String(id), patch));
	handleIpc(IPC_CHANNELS.SITES_DELETE, (_e, id) => db.deleteSite(String(id)));
	handleIpc(IPC_CHANNELS.SITES_PROBE, (_e, siteId) => siteService.probeSite(String(siteId)));
	handleIpc(IPC_CHANNELS.SITES_OPEN_LOGIN, (_e, siteId) => siteService.openLoginWindow(String(siteId)));
	handleIpc(IPC_CHANNELS.SITES_SYNC_SESSION, (_e, siteId) => siteService.syncFromSession(String(siteId)));
	handleIpc(IPC_CHANNELS.SITES_CLEAR_SESSION, (_e, siteId) => siteService.clearSession(String(siteId)));
	handleIpc(IPC_CHANNELS.KEYS_ADD, (_e, raw) => db.addApiKey(addKeySchema.parse(raw)));
	handleIpc(IPC_CHANNELS.KEYS_DELETE, (_e, id) => db.deleteApiKey(String(id)));
	handleIpc(IPC_CHANNELS.KEYS_TEST_MODELS, (_e, id) => siteService.testKeyModels(String(id)));
	handleIpc(IPC_CHANNELS.PRICING_ADD_LOT, (_e, raw) => db.addPurchaseLot(addLotSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.PRICING_DELETE_LOT, (_e, id) => db.deletePurchaseLot(String(id)));
	handleIpc(IPC_CHANNELS.PRICING_UPSERT_GROUP, (_e, raw) => db.upsertGroup(upsertGroupSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.PRICING_DELETE_GROUP, (_e, id) => db.deleteGroup(String(id)));
	handleIpc(IPC_CHANNELS.PRICING_UPSERT_OFFICIAL, (_e, raw) => db.upsertOfficialPrice(officialPriceSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.PRICING_APPLY_RECIPE, async () => {
		const env = await toolService.detectEnvironment();
		const recipe = buildSmartStackRecipe({
			sites: db.listSites(),
			lots: db.listPurchaseLots(),
			groups: db.listGroups(),
			officialPrices: db.listOfficialPrices(),
			hasLocalAntigravity: env.antigravity.cliInstalled
		});
		const roles = db.listRoles();
		let updatedRoles = 0;
		for (const item of recipe) {
			const role = roles.find((r) => r.id === item.roleId);
			if (!role) continue;
			db.upsertRole({
				...role,
				workerKind: item.workerKind,
				preferredModel: item.model
			});
			updatedRoles++;
		}
		return {
			updatedRoles,
			summary: `已按今日最优省钱配方更新 ${updatedRoles} 个 Agent 角色（编码/测试/调研/审查自动落到最划算通道）`
		};
	});
	handleIpc(IPC_CHANNELS.PRICING_EXPORT_JSON, () => JSON.stringify(db.exportPriceBook(), null, 2));
	handleIpc(IPC_CHANNELS.PRICING_IMPORT_JSON, (_e, rawJson) => {
		const parsed = JSON.parse(String(rawJson));
		if (!parsed || parsed.schemaVersion !== 1) throw new Error("无效的 Patter 价格库 JSON 格式（需要 schemaVersion: 1）");
		return db.importPriceBook(parsed);
	});
	handleIpc(IPC_CHANNELS.TOOLS_DETECT, () => toolService.detectEnvironment());
	handleIpc(IPC_CHANNELS.TOOLS_PREVIEW_CODEX, (_e, raw) => {
		const { configToml, authJsonPreview } = toolService.previewCodexConfig(codexApplySchema.parse(raw));
		return {
			configToml,
			authJsonPreview
		};
	});
	handleIpc(IPC_CHANNELS.TOOLS_APPLY_CODEX, (_e, raw) => toolService.applyCodexConfig(codexApplySchema.parse(raw)));
	handleIpc(IPC_CHANNELS.TOOLS_PREVIEW_AGY_MCP, (_e, port) => toolService.previewAntigravityMcp(Number(port)));
	handleIpc(IPC_CHANNELS.TOOLS_APPLY_AGY_MCP, (_e, port) => toolService.applyAntigravityMcp(Number(port)));
	handleIpc(IPC_CHANNELS.TOOLS_TEST_AGY_CLI, () => toolService.testAgyCli());
	handleIpc(IPC_CHANNELS.AGENTS_UPSERT_ROLE, (_e, raw) => db.upsertRole(roleSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.AGENTS_DELETE_ROLE, (_e, id) => db.deleteRole(String(id)));
	handleIpc(IPC_CHANNELS.VAULT_SELF_TEST, (_e, sampleText) => vault.selfTest(String(sampleText || "")));
	handleIpc(IPC_CHANNELS.VAULT_BACKUP_DB, () => ({
		ok: true,
		backupPath: db.backupDatabase()
	}));
	handleIpc(IPC_CHANNELS.VAULT_OPEN_DATA_FOLDER, async () => {
		await electron.shell.openPath(db.dataDir);
	});
	handleIpc(IPC_CHANNELS.SKILLS_LIST, (_e, filter) => ({
		skills: skillRegistry.listIndex(filter),
		report: skillRegistry.getLastScanReport()
	}));
	handleIpc(IPC_CHANNELS.SKILLS_SCAN, async () => {
		const report = await skillRegistry.scanAll();
		return {
			skills: skillRegistry.listIndex(),
			report
		};
	});
	handleIpc(IPC_CHANNELS.SKILLS_GET_DETAIL, (_e, skillId) => skillRegistry.getDetail(String(skillId)));
	handleIpc(IPC_CHANNELS.SKILLS_SET_ENABLED, (_e, raw) => {
		const { skillId, enabled } = skillSetEnabledSchema.parse(raw);
		return skillRegistry.setEnabled(skillId, enabled);
	});
	handleIpc(IPC_CHANNELS.SKILLS_SET_TRUST, (_e, raw) => {
		const { skillId, trust } = skillSetTrustSchema.parse(raw);
		return skillRegistry.setTrust(skillId, trust);
	});
	handleIpc(IPC_CHANNELS.SKILLS_MATCH, (_e, raw) => {
		const parsed = skillMatchSchema.parse(raw ?? {});
		return skillRegistry.matchSkills(parsed);
	});
	handleIpc(IPC_CHANNELS.SKILLS_LOAD_RESOURCE, (_e, raw) => {
		const { skillId, relativePath } = skillLoadResourceSchema.parse(raw);
		return skillRegistry.loadResource(skillId, relativePath);
	});
	handleIpc(IPC_CHANNELS.SKILLS_OPEN_DIR, async (_e, skillId) => {
		const verified = skillRegistry.getVerifiedSkillDirectory(String(skillId));
		if (!verified) return {
			ok: false,
			message: "未找到已校验的技能目录"
		};
		const err = await electron.shell.openPath(verified);
		return {
			ok: !err,
			message: err ? `打开目录失败：${err}` : "已在文件资源管理器中打开技能目录"
		};
	});
	handleIpc(IPC_CHANNELS.SKILLS_LIST_BINDINGS, (_e, roleId) => skillRegistry.listBindings(roleId ? String(roleId) : void 0));
	handleIpc(IPC_CHANNELS.SKILLS_SET_BINDING, (_e, raw) => {
		const { skillId, roleId, bindingMode } = skillSetBindingSchema.parse(raw);
		return skillRegistry.setBinding(skillId, roleId, bindingMode);
	});
	handleIpc(IPC_CHANNELS.SKILLS_DELETE_BINDING, (_e, raw) => {
		const { skillId, roleId } = skillDeleteBindingSchema.parse(raw);
		skillRegistry.deleteBinding(skillId, roleId);
	});
	handleIpc(IPC_CHANNELS.ENHANCER_ENHANCE, (_e, raw) => {
		const parsed = enhanceRequestSchema.parse(raw);
		db.v2.setLayoutPreferences({ lastEnhancementStyle: parsed.style });
		return promptEnhancer.enhance(parsed);
	});
	handleIpc(IPC_CHANNELS.ENHANCER_MARK_ACTION, (_e, raw) => {
		const { enhancementId, action } = enhancerMarkActionSchema.parse(raw);
		return promptEnhancer.markAction(enhancementId, action);
	});
	handleIpc(IPC_CHANNELS.ENHANCER_LIST_HISTORY, (_e, conversationId, limit) => promptEnhancer.listHistory(String(conversationId), limit ? Number(limit) : 20));
	handleIpc(IPC_CHANNELS.ROUTING_PREVIEW, (_e, raw) => {
		const parsed = routingPreviewSchema.parse(raw ?? {});
		return costRouter.selectRoute(parsed);
	});
	handleIpc(IPC_CHANNELS.ROUTING_LIST_ATTEMPTS, (_e, filter) => db.v2.listRoutingAttempts(filter));
	handleIpc(IPC_CHANNELS.RUNS_START, (_e, raw) => runManager.startRun(startRunSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.RUNS_COMPARE_OR_REGENERATE, (_e, raw) => runManager.compareOrRegenerate(compareOrRegenerateSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.RUNS_GET, (_e, runId) => runManager.getRun(String(runId)));
	handleIpc(IPC_CHANNELS.RUNS_LIST, (_e, filter) => runManager.listRuns(filter));
	handleIpc(IPC_CHANNELS.RUNS_CANCEL, (_e, runId) => runManager.cancelRun(String(runId)));
	handleIpc(IPC_CHANNELS.RUNS_ADD_BUDGET, (_e, raw) => {
		const { runId, additionalNanoCny } = addBudgetSchema.parse(raw);
		return runManager.addBudget(runId, additionalNanoCny);
	});
	handleIpc(IPC_CHANNELS.RUNS_LIST_STEPS, (_e, runId) => runManager.listSteps(String(runId)));
	handleIpc(IPC_CHANNELS.RUNS_LIST_EVENTS, (_e, runId, limit) => runManager.listEvents(String(runId), limit ? Number(limit) : 200));
	handleIpc(IPC_CHANNELS.APPROVALS_LIST, (event, filter) => {
		// Stage 3: aggregate persistent export approvals with ephemeral
		// tool approvals for the frozen ApprovalCard. Tool approvals are
		// never written to the approvals table (downgrade safety).
		// Reading approvals gets the same trusted-sender check as
		// deciding them (P1-R05).
		const trustedSender = Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
		const frame = event.senderFrame;
		const trustedFrame = Boolean(frame && frame === event.sender.mainFrame && electronGuard.isAllowedMainEntryUrl(frame.url, devRendererUrl || rendererEntryPath));
		if (!trustedSender || !trustedFrame) {
			throw new Error("APPROVAL_SENDER_UNTRUSTED: 审批列表只能由主窗口主框架读取");
		}
		const safeFilter = {
			runId: typeof filter?.runId === "string" ? filter.runId.slice(0, 120) : undefined,
			status: typeof filter?.status === "string" ? filter.status.slice(0, 40) : undefined,
			limit: Math.min(200, Math.max(1, Number(filter?.limit) || 60))
		};
		const limit = safeFilter.limit;
		const persistent = db.v2.listApprovals({ ...safeFilter, limit });
		const ephemeral = approvalService?.listToolApprovals(safeFilter) ?? [];
		return [...persistent, ...ephemeral]
			.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
			.slice(0, limit);
	});
	handleIpc(IPC_CHANNELS.APPROVALS_DECIDE, (event, raw) => {
		// P0-03: approval decisions require a trusted sender regardless
		// of the secureIpc flag: main window webContents, main frame,
		// allowed entry URL, strict decision enum.
		const parsed = approvalDecideSchema.parse(raw);
		const trustedSender = Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
		const frame = event.senderFrame;
		const trustedFrame = Boolean(frame && frame === event.sender.mainFrame && electronGuard.isAllowedMainEntryUrl(frame.url, devRendererUrl || rendererEntryPath));
		if (!trustedSender || !trustedFrame) {
			throw new Error("APPROVAL_SENDER_UNTRUSTED: 审批决定只能来自主窗口主框架");
		}
		return approvalService.decideApproval(parsed);
	});
	handleIpc(IPC_CHANNELS.ARTIFACTS_LIST, (_e, filter) => artifactService.list(artifactListFilterSchema.parse(filter)));
	handleIpc(IPC_CHANNELS.ARTIFACTS_GET, (_e, id) => artifactService.get(String(id)));
	handleIpc(IPC_CHANNELS.ARTIFACTS_REQUEST_EXPORT, (_e, raw) => artifactExportService.requestExport(artifactExportRequestSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.NETWORK_GET_SETTINGS, () => networkProxyService.getSettings());
	handleIpc(IPC_CHANNELS.NETWORK_APPLY_PROFILE, (_e, raw) => networkProxyService.applyProfile(proxyProfileSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.NETWORK_UPDATE_OPTIONS, (_e, raw) => networkProxyService.updateOptions(networkOptionsPatchSchema.parse(raw ?? {})));
	handleIpc(IPC_CHANNELS.NETWORK_TEST_ONE, (_e, raw) => {
		const parsed = networkTestOneSchema.parse(raw);
		return networkProxyService.testOne(parsed.targetId, parsed.overrideProfile);
	});
	handleIpc(IPC_CHANNELS.NETWORK_TEST_ALL, (_e, rawProfile) => networkProxyService.testAll(rawProfile ? proxyProfileSchema.parse(rawProfile) : void 0));
	handleIpc(IPC_CHANNELS.OFFERS_LIST, (_e, query) => routeOfferService.listOffers(typeof query === "string" ? query : void 0));
	handleIpc(IPC_CHANNELS.OFFERS_LIST_SUBSCRIPTIONS, (_e, siteId) => db.v3.listSubscriptions(typeof siteId === "string" && siteId ? siteId : void 0));
	handleIpc(IPC_CHANNELS.OFFERS_ADD_SUBSCRIPTION, (_e, raw) => db.v3.upsertSubscription(addSubscriptionSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.OFFERS_DELETE_SUBSCRIPTION, (_e, id) => db.v3.deleteSubscription(String(id)));
	handleIpc(IPC_CHANNELS.EXPERTS_LIST, () => expertRegistry.list());
	handleIpc(IPC_CHANNELS.SKILLHUB_LIST_SOURCES, () => skillHubService.listSources());
	handleIpc(IPC_CHANNELS.SKILLHUB_LIST_CATALOG, (_e, filter) => skillHubService.listCatalog(skillHubFilterSchema.parse(filter)));
	handleIpc(IPC_CHANNELS.SKILLHUB_SYNC_SOURCE, (_e, sourceId) => skillHubService.syncSource(String(sourceId)));
	handleIpc(IPC_CHANNELS.SKILLHUB_SEARCH, (_e, raw) => {
		const parsed = skillHubSearchSchema.parse(raw ?? {});
		return skillHubService.search(parsed.query, parsed.category ?? "all");
	});
	handleIpc(IPC_CHANNELS.SKILLHUB_IMPORT_URL, (_e, inputUrl) => skillHubService.importFromUrl(String(inputUrl)));
	handleIpc(IPC_CHANNELS.SKILLHUB_INSTALL, (_e, catalogId) => skillHubService.installSkill(String(catalogId)));
	handleIpc(IPC_CHANNELS.SKILLHUB_UNINSTALL, (_e, skillId) => skillHubService.uninstallSkill(String(skillId)));
	handleIpc(IPC_CHANNELS.CONNECTORS_LIST, () => connectorRegistry.listAll());
	handleIpc(IPC_CHANNELS.CONNECTORS_ADD_REMOTE, async (_e, raw) => {
		db.v3.addRemoteConnector(addRemoteConnectorSchema.parse(raw));
		return connectorRegistry.listAll();
	});
	handleIpc(IPC_CHANNELS.CONNECTORS_DELETE_REMOTE, async (_e, id) => {
		db.v3.deleteRemoteConnector(String(id));
		return connectorRegistry.listAll();
	});
	handleIpc(IPC_CHANNELS.PERMISSION_GET_MODE, () => db.v3.getDefaultPermissionMode());
	handleIpc(IPC_CHANNELS.PERMISSION_SET_MODE, (_e, raw) => db.v3.setDefaultPermissionMode(permissionModeV3Schema.parse(raw)));
	handleIpc(IPC_CHANNELS.UPDATE_GET_STATE, () => autoUpdateService.getState());
	handleIpc(IPC_CHANNELS.UPDATE_SET_CONFIG, (_e, raw) => {
		assertTrustedSender(_e, p621SenderDeps, IPC_CHANNELS.UPDATE_SET_CONFIG);
		const schema = zod.z.object({
			feedUrl: zod.z.string().max(400).optional(),
			channel: zod.z.enum(["latest", "beta"]).optional(),
			autoCheckOnStart: zod.z.boolean().optional()
		});
		return autoUpdateService.setConfig(schema.parse(raw ?? {}));
	});
	handleIpc(IPC_CHANNELS.UPDATE_CHECK, () => autoUpdateService.checkForUpdates());
	handleIpc(IPC_CHANNELS.UPDATE_DOWNLOAD, (event) => {
		assertTrustedSender(event, p621SenderDeps, IPC_CHANNELS.UPDATE_DOWNLOAD);
		return autoUpdateService.downloadUpdate();
	});
	handleIpc(IPC_CHANNELS.UPDATE_QUIT_AND_INSTALL, async (event) => {
		assertTrustedSender(event, p621SenderDeps, IPC_CHANNELS.UPDATE_QUIT_AND_INSTALL);
		if (autoUpdateService.getState().phase !== "downloaded") return { ok: false, message: "暂无可安装的升级包" };
		// Stage 5 update coordination: pause + drain automation before
		// installing; on drain timeout refuse the install (no force-kill).
		if (stage5Services) {
			const prepared = await stage5Services.prepareForUpdate(120000);
			if (!prepared.ok) return { ok: false, message: prepared.message, reason: prepared.reason, activeRunIds: prepared.activeRunIds };
		}
		const stage67Active = stage67Services?.activeRunIds?.() ?? [];
		if (stage67Active.length > 0) {
			return { ok: false, message: "Fleet 仍在运行，拒绝安装更新（不强杀）", reason: "FLEET_ACTIVE", activeRunIds: stage67Active };
		}
		return autoUpdateService.quitAndInstall();
	});
	handleIpc(IPC_CHANNELS.ONBOARDING_COMPLETE, () => {
		const completedAt = (/* @__PURE__ */ new Date()).toISOString();
		db.setSetting("onboarding_completed", "true");
		db.setSetting("onboarding_completed_at", completedAt);
		return {
			completed: true,
			completedAt
		};
	});
	handleIpc(IPC_CHANNELS.MEMORY_LIST, (_e, projectKey) => projectMemoryService.list(typeof projectKey === "string" && projectKey ? projectKey : void 0));
	handleIpc(IPC_CHANNELS.MEMORY_UPSERT, (_e, raw) => projectMemoryService.upsert(memoryUpsertSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.MEMORY_DELETE, (_e, id) => projectMemoryService.delete(String(id)));
	handleIpc(IPC_CHANNELS.MEMORY_SET_ENABLED, (_e, raw) => {
		const { id, enabled } = memorySetEnabledSchema.parse(raw);
		return projectMemoryService.setEnabled(id, enabled);
	});
	handleIpc(IPC_CHANNELS.ATTACHMENT_STAGE, (_e, raw) => attachmentService.stage(stageAttachmentSchema.parse(raw)));
	handleIpc(IPC_CHANNELS.ATTACHMENT_REMOVE, (_e, id) => attachmentService.remove(String(id)));
	handleIpc(IPC_CHANNELS.DESKTOP_GET_PREFS, () => desktopLifecycle.getPreferences());
	handleIpc(IPC_CHANNELS.DESKTOP_SET_PREFS, (_e, raw) => desktopLifecycle.setPreferences(desktopPrefsPatchSchema.parse(raw ?? {})));
	handleIpc(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, async (_e, rawUrl) => {
		return electronGuard.openExternalUrlSafely(String(rawUrl || ""), { blockIdn: featureFlags.isEnabled("externalUrlIdnGuard") });
	});
	handleIpc(IPC_CHANNELS.TASKS_LIST, () => db.v5.listTasks());
	handleIpc(IPC_CHANNELS.TASKS_CREATE, (_e, raw) => {
		const parsed = zod.z.object({
			title: zod.z.string().min(1).max(200),
			description: zod.z.string().max(4e3).optional(),
			priority: zod.z.union([
				zod.z.literal(0),
				zod.z.literal(1),
				zod.z.literal(2)
			]).optional(),
			workspacePath: zod.z.string().max(600).nullable().optional(),
			expertId: zod.z.string().max(120).optional(),
			routeOfferId: zod.z.string().max(260).nullable().optional(),
			externalAgentId: zod.z.string().max(120).nullable().optional(),
			reasoningEffort: zod.z.enum([
				"off",
				"low",
				"medium",
				"high",
				"xhigh"
			]).optional(),
			contextBudgetK: zod.z.union([
				zod.z.literal(32),
				zod.z.literal(128),
				zod.z.literal(200),
				zod.z.literal(1e3)
			]).optional(),
			costLimitCny: zod.z.number().positive().max(1e3).nullable().optional(),
			dispatchImmediately: zod.z.boolean().optional()
		}).parse(raw);
		const offer = parsed.routeOfferId ? routeOfferService.getOfferById(parsed.routeOfferId) : null;
		return db.v5.createTask({
			...parsed,
			modelId: offer?.modelId ?? null,
			siteName: offer?.siteName ?? null
		});
	});
	handleIpc(IPC_CHANNELS.TASKS_UPDATE, (_e, raw) => {
		const parsed = zod.z.object({
			id: zod.z.string().min(1).max(120),
			title: zod.z.string().min(1).max(200).optional(),
			description: zod.z.string().max(4e3).optional(),
			status: zod.z.enum([
				"todo",
				"in_progress",
				"review",
				"done"
			]).optional(),
			priority: zod.z.union([
				zod.z.literal(0),
				zod.z.literal(1),
				zod.z.literal(2)
			]).optional(),
			sortOrder: zod.z.number().int().optional(),
			workspacePath: zod.z.string().max(600).nullable().optional(),
			expertId: zod.z.string().max(120).optional(),
			routeOfferId: zod.z.string().max(260).nullable().optional(),
			externalAgentId: zod.z.string().max(120).nullable().optional(),
			reasoningEffort: zod.z.enum([
				"off",
				"low",
				"medium",
				"high",
				"xhigh"
			]).optional(),
			contextBudgetK: zod.z.union([
				zod.z.literal(32),
				zod.z.literal(128),
				zod.z.literal(200),
				zod.z.literal(1e3)
			]).optional(),
			costLimitCny: zod.z.number().positive().max(1e3).nullable().optional()
		}).parse(raw);
		const offer = parsed.routeOfferId ? routeOfferService.getOfferById(parsed.routeOfferId) : void 0;
		return db.v5.updateTask({
			...parsed,
			modelId: offer ? offer.modelId : void 0,
			siteName: offer ? offer.siteName : void 0
		});
	});
	handleIpc(IPC_CHANNELS.TASKS_DELETE, (_e, id) => db.v5.deleteTask(String(id)));
	handleIpc(IPC_CHANNELS.TASKS_DISPATCH, async (_e, taskId) => {
		const task = db.v5.getTask(String(taskId));
		if (!task) throw new Error("任务不存在");
		if (task.latestRunId) {
			const activeRun = runManager.getRun(task.latestRunId)?.run;
			if (activeRun && [
				"created",
				"planning",
				"running",
				"waiting_approval",
				"waiting_budget",
				"paused",
				"cancelling"
			].includes(activeRun.status)) throw new Error("该任务已有正在执行或等待处理的 Run，请勿重复派发");
		}
		const offer = task.routeOfferId ? routeOfferService.getOfferById(task.routeOfferId) : null;
		let conv = task.conversationId ? db.getConversation(task.conversationId) : null;
		if (!conv) conv = db.createConversation({
			title: task.title.slice(0, 28),
			workspacePath: task.workspacePath,
			expertId: task.expertId,
			routeOfferId: task.routeOfferId,
			model: offer?.modelId ?? "gpt-6.3-astra",
			siteId: offer?.siteId ?? "site-autocode",
			reasoningEffort: task.reasoningEffort,
			contextBudgetK: task.contextBudgetK
		});
		const prompt = task.description ? `${task.title}\n\n${task.description}` : task.title;
		const budgetNanoCny = task.costLimitCny && task.costLimitCny > 0 ? cnyToNanoBigInt(task.costLimitCny)?.toString() ?? null : null;
		const poolStrategy = db.v5.getQuotaPoolSettings().strategy;
		const routingStrategy = poolStrategy === "cost" ? "economy" : poolStrategy === "priority" ? "quality" : "balanced";
		const run = await runManager.startRun({
			conversationId: conv.id,
			prompt,
			draftRevision: 0,
			scene: "development",
			mode: "execute",
			executor: offer?.workerKind === "antigravity" ? "antigravity" : offer?.workerKind === "codex" ? "codex" : "patter",
			workspacePath: task.workspacePath,
			skillIds: [],
			expertId: task.expertId,
			routeOfferId: task.routeOfferId,
			reasoningEffort: task.reasoningEffort,
			contextBudgetK: task.contextBudgetK,
			boardTaskId: task.id,
			budgetNanoCny,
			routingStrategy
		});
		return {
			task: db.v5.getTask(task.id) ?? task,
			conversation: db.getConversation(conv.id) ?? conv,
			run
		};
	});
	handleIpc(IPC_CHANNELS.QUOTA_POOL_ANALYTICS, () => db.v5.getUsageAnalytics({
		sites: db.listSites(),
		lots: db.listPurchaseLots(),
		keys: db.listApiKeys(),
		subscriptions: db.v3.listSubscriptions()
	}));
	handleIpc(IPC_CHANNELS.QUOTA_POOL_UPDATE_SETTINGS, (_e, raw) => {
		const schema = zod.z.object({
			autoKeyFailover: zod.z.boolean().optional(),
			autoRelayFailover: zod.z.boolean().optional(),
			strategy: zod.z.enum([
				"priority",
				"cost",
				"latency",
				"balanced"
			]).optional(),
			maxAttempts: zod.z.number().int().min(1).max(8).optional(),
			cooldownSeconds: zod.z.number().int().min(15).max(3600).optional(),
			maxPriceIncreasePercent: zod.z.number().int().min(0).max(200).optional()
		});
		return db.v5.updateQuotaPoolSettings(schema.parse(raw ?? {}));
	});
	handleIpc(IPC_CHANNELS.PROVIDERS_LIST_TEMPLATES, () => [...PROVIDER_TEMPLATE_PRESETS]);
	handleIpc(IPC_CHANNELS.PROVIDERS_APPLY_TEMPLATE, (_e, raw) => {
		const schema = zod.z.object({
			templateId: zod.z.string().min(1).max(80),
			displayName: zod.z.string().max(80).optional(),
			baseUrl: zod.z.string().max(300).optional(),
			apiKeyPlain: zod.z.string().max(500).optional(),
			paidCny: zod.z.number().nonnegative().optional(),
			receivedUsd: zod.z.number().positive().optional(),
			planName: zod.z.string().max(120).optional(),
			verifyConnection: zod.z.boolean().optional()
		});
		return providerTemplateService.applyTemplate(schema.parse(raw));
	});
	handleIpc(IPC_CHANNELS.EXT_AGENTS_LIST, () => externalAgentManager.list(false));
	handleIpc(IPC_CHANNELS.EXT_AGENTS_RESCAN, () => externalAgentManager.list(true));
	handleIpc(IPC_CHANNELS.EXT_AGENTS_SET_ENABLED, (_e, raw) => {
		const { agentId, enabled } = zod.z.object({
			agentId: zod.z.string().min(1),
			enabled: zod.z.boolean()
		}).parse(raw);
		return externalAgentManager.setEnabled(agentId, enabled);
	});
	handleIpc(IPC_CHANNELS.EXT_AGENTS_SET_CUSTOM_PATH, (_e, raw) => {
		const { agentId, customPath } = zod.z.object({
			agentId: zod.z.string().min(1),
			customPath: zod.z.string().max(600).nullable()
		}).parse(raw);
		return externalAgentManager.setCustomPath(agentId, customPath);
	});
	handleIpc(IPC_CHANNELS.EXT_AGENTS_PICK_BINARY, async (_e, agentId) => {
		const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : void 0;
		const res = await electron.dialog.showOpenDialog(win ?? electron.BrowserWindow.getFocusedWindow(), {
			title: "选择外部智能体可执行文件",
			properties: ["openFile"],
			filters: [{
				name: "可执行程序 / 脚本",
				extensions: [
					"exe",
					"cmd",
					"bat",
					"ps1",
					"sh"
				]
			}, {
				name: "所有文件",
				extensions: ["*"]
			}]
		});
		if (res.canceled || res.filePaths.length === 0) return {
			cancelled: true,
			path: null,
			agents: await externalAgentManager.list(false)
		};
		const picked = res.filePaths[0];
		return {
			cancelled: false,
			path: picked,
			agents: await externalAgentManager.setCustomPath(String(agentId), picked)
		};
	});
	handleIpc(IPC_CHANNELS.EXT_AGENTS_LAUNCH_INSTALL, (_e, agentId) => externalAgentManager.launchInstallInTerminal(String(agentId)));
	handleIpc(IPC_CHANNELS.EXT_AGENTS_APPLY_GATEWAY, async () => {
		// v6.1.1: no longer writes local-gateway endpoints into external CLI configs.
		return { ok: false, message: "本地网关已移除：外部智能体请改用各自的云端直连配置。" };
	});
	handleIpc(IPC_CHANNELS.ACCOUNTS_LIST, (_e, filter) => db.v5.listAccounts(filter));
	handleIpc(IPC_CHANNELS.ACCOUNTS_ADD, (_e, raw) => {
		const parsed = zod.z.object({
			ownerKind: zod.z.enum(["relay", "agent"]),
			ownerId: zod.z.string().min(1).max(120),
			label: zod.z.string().min(1).max(80),
			authKind: zod.z.enum([
				"api-key",
				"oauth-profile",
				"external-profile"
			]),
			secretPlain: zod.z.string().max(500).nullable().optional(),
			priority: zod.z.number().int().min(1).max(99).optional()
		}).parse(raw);
		let ownerName = parsed.ownerId;
		if (parsed.ownerKind === "relay") ownerName = db.getSite(parsed.ownerId)?.name ?? parsed.ownerId;
		return db.v5.addAccount({
			...parsed,
			ownerName
		});
	});
	handleIpc(IPC_CHANNELS.ACCOUNTS_UPDATE, (_e, id, raw) => {
		const schema = zod.z.object({
			label: zod.z.string().min(1).max(80).optional(),
			priority: zod.z.number().int().min(1).max(99).optional(),
			enabled: zod.z.boolean().optional(),
			healthState: zod.z.enum([
				"ready",
				"cooldown",
				"auth_required",
				"exhausted",
				"unknown"
			]).optional()
		});
		return db.v5.updateAccount(String(id), schema.parse(raw ?? {}));
	});
	handleIpc(IPC_CHANNELS.ACCOUNTS_DELETE, (_e, id) => db.v5.deleteAccount(String(id)));
	handleIpc(IPC_CHANNELS.SKILLHUB_IMPORT_FOLDER, async () => {
		const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : electron.BrowserWindow.getFocusedWindow();
		const res = await electron.dialog.showOpenDialog(win, {
			title: "选择包含 SKILL.md 的本机技能文件夹",
			properties: ["openDirectory"]
		});
		if (res.canceled || res.filePaths.length === 0) return {
			ok: false,
			cancelled: true,
			skillId: null,
			skillName: null,
			localPath: null,
			hasScripts: false,
			fileCount: 0,
			message: "已取消选择文件夹"
		};
		return skillHubService.importFromLocalFolder(res.filePaths[0]);
	});
	// Stage 5 (PR-20+22B) workstation Studio/Drawer/security center.
	// Trusted main-window sender is required regardless of the
	// secureIpc flag (same rule as APPROVALS_DECIDE); safety-lowering
	// mutations additionally require unified approval in the facade.
	const assertWorkstationSender = (event) => {
		const trustedSender = Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
		const frame = event.senderFrame;
		const trustedFrame = Boolean(frame && frame === event.sender.mainFrame && electronGuard.isAllowedMainEntryUrl(frame.url, devRendererUrl || rendererEntryPath));
		if (!trustedSender || !trustedFrame) {
			throw new Error("WORKSTATION_SENDER_UNTRUSTED: 工作站操作只能来自主窗口主框架");
		}
		if (!stage5Services) throw new Error("STAGE5_UNAVAILABLE: stage5 facade not started");
	};
	const ws = (channel, fn) => handleIpc(channel, (event, raw) => {
		assertWorkstationSender(event);
		return fn(raw);
	});
	ws(IPC_CHANNELS.WORKSTATION_STATUS, () => stage5Services.status());
	ws(IPC_CHANNELS.WORKSTATION_LIST_WORKFLOWS, () => stage5Services.listWorkflows());
	ws(IPC_CHANNELS.WORKSTATION_UPSERT_WORKFLOW, (raw) => stage5Services.upsertWorkflow(raw));
	ws(IPC_CHANNELS.WORKSTATION_SET_WORKFLOW_ENABLED, (raw) => stage5Services.setWorkflowEnabled(raw?.id, raw?.enabled === true));
	ws(IPC_CHANNELS.WORKSTATION_DELETE_WORKFLOW, (raw) => stage5Services.deleteWorkflow(typeof raw === "string" ? raw : raw?.id));
	ws(IPC_CHANNELS.WORKSTATION_TRIGGER_WORKFLOW, (raw) => stage5Services.triggerWorkflow(typeof raw === "string" ? raw : raw?.id, typeof raw === "object" ? raw?.runtimeInput : undefined));
	ws(IPC_CHANNELS.WORKSTATION_CANCEL_RUN, (raw) => stage5Services.cancelRun(typeof raw === "string" ? raw : raw?.runId));
	ws(IPC_CHANNELS.WORKSTATION_LIST_RUNS, (raw) => stage5Services.listRuns(raw));
	ws(IPC_CHANNELS.WORKSTATION_LIST_STEP_LOGS, (raw) => stage5Services.listStepLogs(typeof raw === "string" ? raw : raw?.runId));
	ws(IPC_CHANNELS.WORKSTATION_GET_GUI_POLICY, () => stage5Services.getGuiPolicy());
	ws(IPC_CHANNELS.WORKSTATION_UPDATE_GUI_POLICY, (raw) => stage5Services.updateGuiPolicy(raw));
	ws(IPC_CHANNELS.WORKSTATION_EMERGENCY_STOP, () => stage5Services.emergencyStop("studio"));
	ws(IPC_CHANNELS.WORKSTATION_RESET_EMERGENCY_STOP, () => stage5Services.resetEmergencyStop());
	// Stage 6+7 ecosystem IPC: same trusted main-window sender rule
	// as workstation; side effects additionally require unified
	// approval inside the stage67 facade.
	const assertEcosystemSender = (event) => {
		const trustedSender = Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
		const frame = event.senderFrame;
		const trustedFrame = Boolean(frame && frame === event.sender.mainFrame && electronGuard.isAllowedMainEntryUrl(frame.url, devRendererUrl || rendererEntryPath));
		if (!trustedSender || !trustedFrame) {
			throw new Error("ECOSYSTEM_SENDER_UNTRUSTED: 生态操作只能来自主窗口主框架");
		}
		if (!stage67Services) throw new Error("STAGE67_UNAVAILABLE: stage67 facade not started");
	};
	const eco = (channel, fn) => handleIpc(channel, (event, raw) => {
		assertEcosystemSender(event);
		return fn(raw);
	});
	eco(IPC_CHANNELS.ECOSYSTEM_STATUS, () => stage67Services.status());
	eco(IPC_CHANNELS.ECOSYSTEM_DESIGN_LIST, () => stage67Services.designListPresets());
	eco(IPC_CHANNELS.ECOSYSTEM_DESIGN_SET_PRESET, (raw) => stage67Services.designSetPreset(raw?.presetId ?? null));
	eco(IPC_CHANNELS.ECOSYSTEM_DESIGN_RESOLVE, (raw) => stage67Services.designResolve(raw?.workspaceRoot));
	eco(IPC_CHANNELS.ECOSYSTEM_HARNESS_GET, () => stage67Services.harnessGet());
	eco(IPC_CHANNELS.ECOSYSTEM_HARNESS_INIT, (raw) => stage67Services.harnessInit(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_HARNESS_TRANSITION, (raw) => stage67Services.harnessTransition(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_HARNESS_EVIDENCE, (raw) => stage67Services.harnessEvidence(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_LIST, () => stage67Services.fleetList());
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_LAUNCH, (raw) => stage67Services.fleetLaunch(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_ABORT, (raw) => stage67Services.fleetAbort(raw?.fleetId));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_ANNOTATE, (raw) => stage67Services.fleetAnnotate(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_REVISION, (raw) => stage67Services.fleetRevision(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_VIEW_MODE, (raw) => stage67Services.fleetViewMode(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FLEET_REVIEW, (raw) => stage67Services.fleetReview(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_OPENUI_ACTION, (raw) => stage67Services.openuiAction(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_GENERATE, (raw) => stage67Services.generateDiagram(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_EXPORT, (raw) => stage67Services.diagramExport(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_FEATURES_GET, () => stage67Services.featuresGet());
	eco(IPC_CHANNELS.ECOSYSTEM_FEATURES_SET, (raw) => stage67Services.featuresSet(raw ?? {}));
	eco(IPC_CHANNELS.ECOSYSTEM_LICENSES_GET, () => stage67Services.licensesGet());
	eco(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_EDITORIAL, (raw) => stage67Services.diagramEditorial(raw ?? {}));
	// Stage 5 (PR-20) HUD: registered directly (not via the main-window
	// secure registrar) and verified against the HUD webContents, so
	// the HUD's minimal preload can never reach workstation channels
	// and the main window can never pose as the HUD.
	const assertHudSender = (event) => {
		if (!stage5Services || !stage5Services.isHudSender(event.sender)) {
			throw new Error("HUD_SENDER_UNTRUSTED: HUD 操作只能来自 HUD 窗口");
		}
	};
	electron.ipcMain.handle(IPC_CHANNELS.HUD_GET_STATE, (event) => {
		assertHudSender(event);
		return stage5Services.hudState();
	});
	electron.ipcMain.handle(IPC_CHANNELS.HUD_TOGGLE_PAUSE, (event) => {
		assertHudSender(event);
		return stage5Services.toggleHudPause();
	});
	electron.ipcMain.handle(IPC_CHANNELS.HUD_EMERGENCY_STOP, (event) => {
		assertHudSender(event);
		return stage5Services.emergencyStop("hud");
	});
}
function createWindow() {
	const initialTheme = db.getTheme();
	const isDark = initialTheme === "dark";
	const windowIcon = resolveBrandIconPath("patter.ico") ?? resolveBrandIconPath("patter-256.png") ?? void 0;
	mainWindow = new electron.BrowserWindow({
		// #region p621-window
		show: !isSmokeTest,
		width: 1400,
		height: 880,
		minWidth: 1024,
		minHeight: 660,
		// #endregion p621-window
		title: isPreview ? "Patter · 淅语（独立预览版）" : "Patter · 淅语",
		icon: windowIcon,
		backgroundColor: isDark ? "#0E191B" : initialTheme === "paper" ? "#F6F1E7" : "#F5F8F7",
		titleBarStyle: "hidden",
		titleBarOverlay: {
			color: isDark ? "#0B1517" : initialTheme === "paper" ? "#EFE8DB" : "#EDF3F1",
			symbolColor: isDark ? "#BDCECB" : initialTheme === "paper" ? "#514C42" : "#405551",
			height: 40
		},
		webPreferences: {
			preload: (0, node_path.join)(__dirname, "../preload/index.js"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true
		}
	});
	mainWindow.on("close", (event) => {
		if (desktopLifecycle?.shouldInterceptCloseToTray()) {
			event.preventDefault();
			mainWindow?.hide();
			p6MainLog("tray", "关窗已最小化到托盘（进程继续运行）");
			if (!p6TrayNoticeShown) {
				p6TrayNoticeShown = true;
				try {
					if (electron.Notification && electron.Notification.isSupported && electron.Notification.isSupported()) {
						new electron.Notification({
							title: "Patter 已最小化到托盘",
							body: "进程仍在后台运行。点击托盘图标或再次启动 Patter 即可恢复窗口；可在设置中关闭「关窗进托盘」。"
						}).show();
					}
				} catch {}
			}
		}
	});
	mainWindow.on("closed", () => {
		mainWindow = null;
	});
	mainWindow.webContents.setWindowOpenHandler(({ url }) => {
		// Same safe-open policy as SHELL_OPEN_EXTERNAL (P1-11).
		void electronGuard.openExternalUrlSafely(url, { blockIdnHomograph: featureFlags.isEnabled("externalUrlIdnGuard") }).catch(() => void 0);
		return { action: "deny" };
	});
	if (featureFlags.isEnabled("hardenMainWindow")) {
		const devUrl = !electron.app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null;
		electronGuard.hardenMainWindow(mainWindow, devUrl || stage5RendererEntryPath(), { denyPermissions: true });
	}
	for (const [eventName, visible] of [["show", true], ["restore", true], ["hide", false], ["minimize", false]]) {
		mainWindow.on(eventName, () => chatService?.setWindowVisible?.(visible));
	}
	if (!p6IpcReady) {
		// 6.1.2 先建窗后装配：服务装配期间先给用户一个明确的加载窗口，
		// 避免「点了没反应」；registerIpc 完成后由启动链载入真实入口。
		const loadingHtml = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"UTF-8\"><title>Patter · 淅语</title></head>"
			+ "<body style=\"margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;"
			+ "background:linear-gradient(168deg,#eef6f2,#d8eae2);color:#182e2c;font-family:'Noto Serif SC','Songti SC',serif\">"
			+ "<div style=\"font-size:34px;letter-spacing:.12em\">淅语 · 天青听雨</div>"
			+ "<div style=\"font-size:14px;color:#4a6461;letter-spacing:.2em\">正在唤醒灵枢…</div></body></html>";
		mainWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(loadingHtml));
	} else if (!electron.app.isPackaged && process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
	else mainWindow.loadFile(stage5RendererEntryPath());
	if (process.argv.includes("--p5-accept")) {
		const captureDir = process.argv.find((a) => a.startsWith("--capture-dir="))?.slice(14) ?? "";
		const reportOut = process.argv.find((a) => a.startsWith("--report-out="))?.slice(13) ?? "";
		const consoleErrors = [];
		if (captureDir) (0, node_fs.mkdirSync)(captureDir, { recursive: true });
		if (reportOut) (0, node_fs.mkdirSync)((0, node_path.dirname)(reportOut), { recursive: true });
		mainWindow.webContents.on("console-message", (event) => {
			if (event.level === "error") consoleErrors.push(event.message);
		});
		const p6OnRealLoad = async () => {
			if (String(mainWindow.webContents.getURL()).startsWith("data:")) {
				mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
				return;
			}
			const wait = (ms) => new Promise((r) => setTimeout(r, ms));
			const snap = async (filename) => {
				if (!captureDir) return;
				await wait(420);
				const img = await mainWindow.webContents.capturePage();
				(0, node_fs.writeFileSync)((0, node_path.join)(captureDir, filename), img.toPNG());
			};
			try {
				if (db.getSite("site-autocode")) db.updateSite("site-autocode", { balanceUsd: 26.8 });
				if (db.getSite("site-digitalcats")) db.updateSite("site-digitalcats", { balanceUsd: 18.4 });
				if (db.v5.listTasks().length === 0) {
					db.v5.createTask({
						title: "重构中转站故障转移与密钥冷却引擎",
						description: "遇到 402/429 自动切换同站备用 Key，连续失败自动降级至下一个健康中转站。",
						priority: 0,
						expertId: "builtin.engineer",
						reasoningEffort: "xhigh",
						contextBudgetK: 200,
						modelId: "gpt-6.3-astra",
						siteName: "Auto-Code"
					});
					const t2 = db.v5.createTask({
						title: "梳理 2026 Q4 编程套餐实付成本对比报告",
						description: "对比火山方舟 Coding Plan、智谱 GLM 与 Auto-Code 福利分组的真实成本曲线。",
						priority: 1,
						expertId: "builtin.cost-advisor",
						reasoningEffort: "high",
						contextBudgetK: 128,
						modelId: "claude-opus-5-5",
						siteName: "DigitalCats"
					});
					db.v5.linkTaskRun(t2.id, "conv-welcome", "run-demo-p5-2");
					const t3 = db.v5.createTask({
						title: "生成外部智能体 ACP 协议接入指南",
						description: "覆盖 Codex、Claude Code、OpenCode、TRAE CLI 与 Antigravity 网关配置。",
						priority: 1,
						expertId: "builtin.researcher",
						reasoningEffort: "medium",
						contextBudgetK: 128,
						modelId: "gemini-4-neon",
						siteName: "Auto-Code"
					});
					db.v5.linkTaskRun(t3.id, "conv-welcome", "run-demo-p5-3");
					db.v5.syncTaskOnRunFinished("run-demo-p5-3", "completed", .0084, 2);
					const t4 = db.v5.createTask({
						title: "完成 Patter 5.0 三主题无障碍对比度校验",
						description: "确保晴雨素白、晨雾暖纸、烟雨青黛全部通过 WCAG AA 4.5:1。",
						priority: 2,
						expertId: "builtin.designer",
						reasoningEffort: "low",
						contextBudgetK: 32,
						modelId: "gpt-6.2-astra",
						siteName: "Auto-Code"
					});
					db.v5.updateTask({
						id: t4.id,
						status: "done"
					});
				}
				if (db.v5.listAccounts().length === 0) {
					db.v5.addAccount({
						ownerKind: "relay",
						ownerId: "site-autocode",
						ownerName: "Auto-Code",
						label: "Auto-Code（待填自己的密钥）",
						authKind: "api-key",
						priority: 1
					});
					db.v5.addAccount({
						ownerKind: "agent",
						ownerId: "ext:antigravity",
						ownerName: "Antigravity（反重力）",
						label: "本机反重力工作账号",
						authKind: "external-profile",
						priority: 2
					});
				}
				const rawDb = db.getRawDb();
				if (Number(rawDb.prepare(`SELECT COUNT(*) AS c FROM usage_logs`).get()?.c ?? 0) === 0) {
					const models = [
						{
							m: "gpt-6.3-astra",
							sId: "site-autocode",
							sName: "Auto-Code",
							paid: .018,
							offUsd: .14
						},
						{
							m: "claude-opus-5-5",
							sId: "site-digitalcats",
							sName: "DigitalCats",
							paid: .024,
							offUsd: .18
						},
						{
							m: "deepseek-v4.1-flash",
							sId: "site-autocode",
							sName: "Auto-Code",
							paid: .004,
							offUsd: .03
						}
					];
					for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
						const d = /* @__PURE__ */ new Date();
						d.setDate(d.getDate() - dayOffset);
						d.setHours(12, 0, 0, 0);
						const iso = d.toISOString();
						const pick = models[dayOffset % models.length];
						const factor = 1 + (6 - dayOffset) * .18;
						rawDb.prepare(`INSERT INTO usage_logs (id, source, site_id, site_name, model, prompt_tokens, completion_tokens, cost_cny, official_usd, latency_ms, ok, created_at)
                 VALUES (?, 'chat', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).run(`u-p5-${dayOffset}`, pick.sId, pick.sName, pick.m, Math.round(3200 * factor), Math.round(1400 * factor), Number((pick.paid * factor).toFixed(4)), Number((pick.offUsd * factor).toFixed(4)), 340 + dayOffset * 35, iso);
					}
				}
				await wait(1200);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.refreshAll?.()`);
				await wait(500);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("light")`);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(550);
				await snap("p5-01-cockpit-light.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openOfferMenu?.()`);
				await wait(450);
				await snap("p5-02-model-control-center.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setWorkbenchMode?.("board")`);
				await wait(550);
				await snap("p5-03-task-board-kanban.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setRelayTab?.("pool")`);
				await wait(550);
				await snap("p5-04-quota-pool-dashboard.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setRelayTab?.("providers")`);
				await wait(500);
				await snap("p5-05-provider-matrix.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDiscoveryTab?.("connectors")`);
				await wait(600);
				await snap("p5-06-external-agents-24.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDiscoveryTab?.("skills")`);
				await wait(500);
				await snap("p5-07-skills-6tabs.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("dark")`);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setWorkbenchMode?.("chat")`);
				await wait(550);
				await snap("p5-08-cockpit-dark.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("paper")`);
				await wait(500);
				await snap("p5-09-cockpit-paper.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("dark")`);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setRelayTab?.("accounts")`);
				await wait(500);
				await snap("p5-10-account-pool-dark.png");
				const finalState = await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.getStateSummary?.()`);
				const summary = {
					phase: "p5-accept",
					ok: consoleErrors.length === 0,
					schemaVersion: db.getSchemaVersion(),
					gatewayPort: gatewayServer.getStatus().port,
					isolatedUserData: p5AcceptanceUserData !== null,
					finalState,
					consoleErrors
				};
				if (reportOut) (0, node_fs.writeFileSync)(reportOut, JSON.stringify(summary, null, 2), "utf8");
				console.log(JSON.stringify(summary, null, 2));
				await gatewayServer.stop();
				db.close();
				electron.app.exit(consoleErrors.length === 0 ? 0 : 1);
			} catch (err) {
				console.error("P5_ACCEPT_ERROR:", err);
				await gatewayServer.stop();
				db.close();
				electron.app.exit(1);
			}
		};
		mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
		return mainWindow;
	}
	if (process.argv.includes("--p3-accept")) {
		const captureDir = process.argv.find((a) => a.startsWith("--capture-dir="))?.slice(14) ?? "";
		const reportOut = process.argv.find((a) => a.startsWith("--report-out="))?.slice(13) ?? "";
		const consoleErrors = [];
		mainWindow.webContents.on("console-message", (event) => {
			if (event.level === "error") consoleErrors.push(event.message);
		});
		const p6OnRealLoad = async () => {
			if (String(mainWindow.webContents.getURL()).startsWith("data:")) {
				mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
				return;
			}
			const wait = (ms) => new Promise((r) => setTimeout(r, ms));
			const snap = async (filename) => {
				if (!captureDir) return;
				await wait(380);
				const img = await mainWindow.webContents.capturePage();
				(0, node_fs.writeFileSync)((0, node_path.join)(captureDir, filename), img.toPNG());
			};
			try {
				if (db.v3.listSubscriptions().length === 0 && db.getSite("site-autocode")) db.v3.upsertSubscription({
					id: "sub-demo-autocode",
					siteId: "site-autocode",
					planName: "Auto-Code 福利订阅",
					status: "active",
					quotaUsd: 30,
					remainingUsd: 28.4
				});
				await wait(1400);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(600);
				await snap("01-p3-workbench-home.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openOfferMenu?.()`);
				await wait(450);
				await snap("02-p3-offer-popover.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openPermissionMenu?.()`);
				await wait(450);
				await snap("03-p3-permission-popover.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDraft?.("帮我查一下今年开源 Agent Skills 生态并对比 Auto-Code 最省钱模型")`);
				await wait(300);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.runEnhance?.("structured")`);
				await wait(650);
				await snap("04-p3-magic-wand-preview.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDiscoveryTab?.("experts")`);
				await wait(550);
				await snap("05-p3-discovery-experts.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDiscoveryTab?.("skills")`);
				await wait(550);
				await snap("06-p3-discovery-skillhub.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDiscoveryTab?.("connectors")`);
				await wait(550);
				await snap("07-p3-discovery-connectors.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("network")`);
				await wait(550);
				await snap("08-p3-network-proxy.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("relay")`);
				await wait(550);
				await snap("09-p3-relay-hub.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("workbench")`);
				await wait(350);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.selectExpert?.("builtin.cost-advisor")`);
				await wait(400);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDraft?.("帮我算下现在哪个中转站跑 GPT 最省钱")`);
				await wait(250);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.startRun?.()`);
				await wait(1100);
				await snap("10-p3-cost-advisor-run.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(350);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("dark")`);
				await wait(450);
				await snap("11-p3-dark-workbench.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("light")`);
				mainWindow.setSize(1280, 760);
				await wait(450);
				await snap("12-p3-compact-1280.png");
				mainWindow.setSize(1400, 880);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(450);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDraft?.("@")`);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openMentionMenu?.()`);
				await wait(420);
				await snap("13-p35-mention-popover.png");
				if (projectMemoryService.list().length === 0) {
					projectMemoryService.upsert({
						projectKey: "global",
						title: "代码与回复风格偏好",
						content: "回答结论先行；TypeScript 保持严格类型检查，禁止引入原生 C++ 编译依赖。"
					});
					await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
					await wait(350);
				}
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openMemoryPopover?.()`);
				await wait(450);
				await snap("14-p35-memory-popover.png");
				const richConv = db.createConversation({
					title: "Patter 3.5 流式与代码块验收",
					expertId: "builtin.engineer"
				});
				db.addMessage({
					conversationId: richConv.id,
					sender: "user",
					authorName: "我",
					content: "@编程 帮我写一个带超时与取消保护的 TypeScript SSE 读取示例，并给出中转站代理要点"
				});
				db.addMessage({
					conversationId: richConv.id,
					sender: "assistant",
					authorName: "全栈编程架构师",
					model: "gpt-6.3-astra",
					siteName: "Auto-Code",
					ttftMs: 380,
					costCny: .0024,
					content: [
						"### SSE 流式解码与代理透传要点",
						"",
						"> 所有上游请求统一经 `NetworkProxyService.fetch` 发出，避免直连超时。",
						"",
						"1. 使用 `TextDecoder(\"utf-8\")` 并开启 `{ stream: true }` 防止中文跨包乱码。",
						"2. 监听客户端断开事件，立即调用 `AbortController.abort()` 释放上游额度。",
						"- 参考文档：[Cloudflare Workers R2](https://developers.cloudflare.com/r2/)",
						"",
						"```ts",
						"export async function readSse(res: Response, onDelta: (s: string) => void) {",
						"  const reader = res.body!.getReader()",
						"  const decoder = new TextDecoder(\"utf-8\")",
						"  while (true) {",
						"    const { done, value } = await reader.read()",
						"    if (done) break",
						"    onDelta(decoder.decode(value, { stream: true }))",
						"  }",
						"}",
						"```"
					].join("\n")
				});
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.selectConversation?.(${JSON.stringify(richConv.id)})`);
				await wait(650);
				await snap("15-p35-rich-code-actions.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("settings")`);
				await wait(550);
				await snap("16-p35-settings-tray-update.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(300);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("paper")`);
				await wait(450);
				await snap("17-p40-paper-workbench.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("dark")`);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("relay")`);
				await wait(500);
				await snap("18-p40-dark-relay.png");
				const finalState = await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.getStateSummary?.()`);
				const summary = {
					phase: "p3-accept",
					ok: consoleErrors.length === 0,
					schemaVersion: db.getSchemaVersion(),
					gatewayPort: gatewayServer.getStatus().port,
					finalState,
					consoleErrors
				};
				if (reportOut) (0, node_fs.writeFileSync)(reportOut, JSON.stringify(summary, null, 2), "utf8");
				console.log(JSON.stringify(summary, null, 2));
				await gatewayServer.stop();
				db.close();
				electron.app.exit(consoleErrors.length === 0 ? 0 : 1);
			} catch (err) {
				console.error("P3_ACCEPT_ERROR:", err);
				await gatewayServer.stop();
				db.close();
				electron.app.exit(1);
			}
		};
		mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
		return mainWindow;
	}
	if (process.argv.includes("--p1-accept")) {
		const workspaceArg = process.argv.find((a) => a.startsWith("--workspace="))?.slice(12) ?? "";
		const captureDir = process.argv.find((a) => a.startsWith("--capture-dir="))?.slice(14) ?? "";
		const reportOut = process.argv.find((a) => a.startsWith("--report-out="))?.slice(13) ?? "";
		const phase = process.argv.find((a) => a.startsWith("--phase="))?.slice(8) ?? "main";
		const consoleErrors = [];
		mainWindow.webContents.on("console-message", (event) => {
			if (event.level === "error") consoleErrors.push(event.message);
		});
		const p6OnRealLoad = async () => {
			if (String(mainWindow.webContents.getURL()).startsWith("data:")) {
				mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
				return;
			}
			const wait = (ms) => new Promise((r) => setTimeout(r, ms));
			const snap = async (filename) => {
				if (!captureDir) return;
				await wait(380);
				const img = await mainWindow.webContents.capturePage();
				(0, node_fs.writeFileSync)((0, node_path.join)(captureDir, filename), img.toPNG());
			};
			try {
				await wait(1400);
				if (phase === "restart") {
					await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openLatestRestoredRun?.()`);
					await wait(700);
					await snap("19-history-restored.png");
					const restoredState = await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.getStateSummary?.()`);
					const summary = {
						phase: "restart",
						ok: consoleErrors.length === 0,
						restoredState,
						consoleErrors
					};
					if (reportOut) (0, node_fs.writeFileSync)(reportOut, JSON.stringify(summary, null, 2), "utf8");
					console.log(JSON.stringify(summary, null, 2));
					await gatewayServer.stop();
					db.close();
					electron.app.exit(consoleErrors.length === 0 ? 0 : 1);
					return;
				}
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.newTask?.()`);
				await wait(500);
				await snap("01-workbench-home.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.mountWorkspace?.(${JSON.stringify(workspaceArg)})`);
				await wait(600);
				await snap("02-workspace-mounted.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setDraft?.("帮我理一下这个文件夹")`);
				await wait(450);
				await snap("03-super-composer.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openEnhanceMenu?.()`);
				await wait(400);
				await snap("04-enhance-style-menu.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.runEnhance?.("structured")`);
				await wait(700);
				await snap("05-enhance-preview.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setEnhanceTab?.("diff")`);
				await wait(400);
				await snap("06-enhance-diff.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.applyEnhance?.()`);
				await wait(350);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.undoEnhance?.()`);
				await wait(300);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.reapplyEnhance?.()`);
				await wait(350);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openSlashMenu?.()`);
				await wait(400);
				await snap("07-skill-slash-menu.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.selectSkill?.("builtin:patter-folder-review")`);
				await wait(350);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("skills")`);
				await wait(600);
				await snap("08-skill-center.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.selectFirstGlobalSkill?.()`);
				await wait(500);
				await snap("09-skill-detail.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.navigate?.("workbench")`);
				await wait(450);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.startRun?.()`);
				await wait(1200);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openInspector?.("steps")`);
				await wait(500);
				await snap("10-agent-running.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openInspector?.("context")`);
				await wait(400);
				await snap("11-artifact-card.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.previewArtifactByKind?.("table")`);
				await wait(500);
				await snap("12-artifact-table.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.previewArtifactByKind?.("markdown")`);
				await wait(500);
				await snap("13-artifact-markdown.png");
				const activeRunInfo = await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.getStateSummary?.()`);
				const htmlArt = artifactService.create({
					runId: activeRunInfo?.activeRunId ?? null,
					conversationId: activeRunInfo?.activeConvId ?? null,
					workspaceId: workspaceArg || null,
					kind: "html",
					title: "目录分类可视化卡片（HTML 沙箱）",
					description: "在严格 sandbox iframe + CSP 下渲染的统计概览卡片，脚本与外联默认禁用",
					contentText: `<!doctype html><html><body style="font-family:Segoe UI,sans-serif;padding:16px;color:#141b24;background:#f8fafc"><h3 style="margin:0 0 8px;color:#0f8b8d">Patter-P1-Acceptance 目录结构概览</h3><p style="margin:0 0 12px;font-size:13px;color:#4e5d6e">本页面运行于无脚本、无同源权限的隔离沙箱 iframe 内。</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div style="background:#fff;border:1px solid #e6ebf0;border-radius:8px;padding:10px"><div style="font-size:11px;color:#64748b">文档</div><strong style="font-size:18px">3</strong></div><div style="background:#fff;border:1px solid #e6ebf0;border-radius:8px;padding:10px"><div style="font-size:11px;color:#64748b">报表</div><strong style="font-size:18px">1</strong></div><div style="background:#fff;border:1px solid #e6ebf0;border-radius:8px;padding:10px"><div style="font-size:11px;color:#64748b">图片</div><strong style="font-size:18px">1</strong></div></div></body></html>`
				});
				const svgArt = artifactService.create({
					runId: activeRunInfo?.activeRunId ?? null,
					conversationId: activeRunInfo?.activeConvId ?? null,
					workspaceId: workspaceArg || null,
					kind: "svg",
					title: "目录分布简图（SVG 清洗预览）",
					description: "经 DOMPurify 严格清洗后的矢量统计图",
					contentText: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 140"><rect width="360" height="140" rx="10" fill="#f8fafc" stroke="#e2e8f0"/><text x="16" y="26" font-family="Segoe UI,sans-serif" font-size="13" font-weight="600" fill="#141b24">工作区文件类型分布</text><rect x="16" y="46" width="180" height="20" rx="5" fill="#0f8b8d"/><text x="204" y="60" font-family="Segoe UI,sans-serif" font-size="12" fill="#334155">文档 (.md/.txt) · 3</text><rect x="16" y="76" width="70" height="20" rx="5" fill="#129361"/><text x="94" y="90" font-family="Segoe UI,sans-serif" font-size="12" fill="#334155">报表 (.csv) · 1</text><rect x="16" y="106" width="70" height="20" rx="5" fill="#c27803"/><text x="94" y="120" font-family="Segoe UI,sans-serif" font-size="12" fill="#334155">图片 (.png) · 1</text></svg>`
				});
				const diffArt = artifactService.create({
					runId: activeRunInfo?.activeRunId ?? null,
					conversationId: activeRunInfo?.activeConvId ?? null,
					workspaceId: workspaceArg || null,
					kind: "diff",
					title: "建议目录结构对比（Diff 预览）",
					description: "仅用于审阅对比，展开预览不会自动改动工作区文件",
					contentJson: {
						beforeLabel: "当前目录清单",
						afterLabel: "建议归档索引",
						beforeText: "README.md\nDocuments/meeting-notes.txt\nDocuments/plan.md\nImages/sample.png\nReports/data.csv\n",
						afterText: "README.md\nDocuments/meeting-notes.txt\nDocuments/plan.md\nImages/sample.png\nReports/data.csv\nfolder-review-plan.csv  # 经审批新建\n",
						unifiedDiff: "--- 当前目录清单\n+++ 建议归档索引\n@@ -1,5 +1,6 @@\n README.md\n Documents/meeting-notes.txt\n Documents/plan.md\n Images/sample.png\n Reports/data.csv\n+folder-review-plan.csv  # 经审批新建\n"
					}
				});
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.refreshAndPreviewArtifact?.(${JSON.stringify(htmlArt.id)})`);
				await wait(550);
				await snap("14-artifact-html-sandbox.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.refreshAndPreviewArtifact?.(${JSON.stringify(svgArt.id)})`);
				await wait(500);
				await snap("22-artifact-svg-diff.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.refreshAndPreviewArtifact?.(${JSON.stringify(diffArt.id)})`);
				await wait(500);
				await snap("22b-artifact-diff.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.previewArtifactByKind?.("table")`);
				await wait(400);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.requestExport?.("folder-review-plan.csv")`);
				await wait(500);
				await snap("15-approval-pending.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.decideLatestApproval?.("reject")`);
				await wait(500);
				await snap("16-approval-rejected.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.requestExport?.("folder-review-plan.csv")`);
				await wait(450);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.decideLatestApproval?.("approve")`);
				await wait(550);
				await snap("17-artifact-exported.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.openInspector?.("cost")`);
				await wait(500);
				await snap("18-cost-inspector.png");
				mainWindow.setSize(1280, 720);
				await wait(500);
				await snap("20-compact-window.png");
				mainWindow.setSize(1400, 880);
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("dark")`);
				await wait(500);
				await snap("21-theme-alternative.png");
				await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.setTheme?.("light")`);
				const finalState = await mainWindow.webContents.executeJavaScript(`window.__patterAccept?.getStateSummary?.()`);
				const summary = {
					phase: "main",
					ok: consoleErrors.length === 0,
					gatewayPort: gatewayServer.getStatus().port,
					skillsReport: skillRegistry.getLastScanReport(),
					finalState,
					consoleErrors
				};
				if (reportOut) (0, node_fs.writeFileSync)(reportOut, JSON.stringify(summary, null, 2), "utf8");
				console.log(JSON.stringify(summary, null, 2));
				await gatewayServer.stop();
				db.close();
				electron.app.exit(consoleErrors.length === 0 ? 0 : 1);
			} catch (err) {
				console.error("P1_ACCEPT_ERROR:", err);
				await gatewayServer.stop();
				db.close();
				electron.app.exit(1);
			}
		};
		mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
		return mainWindow;
	}
	if (isSmokeTest) {
		const captureDir = process.argv.find((a) => a.startsWith("--capture-dir="))?.slice(14);
		const consoleErrors = [];
		mainWindow.webContents.on("console-message", (event) => {
			if (event.level === "error") consoleErrors.push(event.message);
		});
		const p6OnRealLoad = async () => {
			if (String(mainWindow.webContents.getURL()).startsWith("data:")) {
				mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
				return;
			}
			try {
				await new Promise((r) => setTimeout(r, 1200));
				if (captureDir) (0, node_fs.writeFileSync)((0, node_path.join)(captureDir, "patter-smoke-home.png"), (await mainWindow.webContents.capturePage()).toPNG());
				const gwStatus = gatewayServer.getStatus();
				const rendered = await mainWindow.webContents.executeJavaScript("Boolean(document.querySelector('#root')?.innerText.trim())");
				const vaultCheck = vault.selfTest("sk-patter-2.0-check");
				const smokeOk = rendered && vaultCheck.ok && !gwStatus.running && consoleErrors.length === 0;
				console.log(JSON.stringify({
					smokeOk, rendered, vaultOk: vaultCheck.ok, gatewayRunning: gwStatus.running,
					gatewayPort: gwStatus.port,
					schemaVersion: db.getSchemaVersion(),
					skillsDiscovered: skillRegistry.listIndex().length,
					consoleErrors
				}, null, 2));
				await gatewayServer.stop();
				db.close();
				electron.app.exit(smokeOk ? 0 : 1);
			} catch (err) {
				console.error("SMOKE_ERROR:", err);
				await gatewayServer.stop();
				db.close();
				electron.app.exit(1);
			}
		};
		mainWindow.webContents.once("did-finish-load", p6OnRealLoad);
	}
	return mainWindow;
}
electron.app.setName("Patter");
// #region p621-early-boot (branch5: data-dir redirect + acceptance + offline migration)
// Runs before any business log/DB/Session/window touches userData.
// Priority: isolated(acceptance/smoke/preview) > PATTER_USER_DATA_DIR >
// exe-side patter-data.json > bootstrap pointer > default (junction resolved).
var p621DataInfo = null;
var p621Acceptance = null;
var p621BootstrapDir = null;
var p621PendingIpc = [];
try {
	const p621AcceptanceMod = require("./p621/acceptance621.js");
	p621Acceptance = p621AcceptanceMod.parseAcceptanceArg(process.argv);
	if (p621Acceptance && p621Acceptance.error) {
		console.error("PATTER_ACCEPTANCE_ERROR:", p621Acceptance.error);
		electron.app.exit(p621Acceptance.exitCode || 2);
	}
	const p621Store = require("./bootstrap/dataBootstrapStore621.js");
	p621BootstrapDir = p621Store.bootstrapDirFor(process.env, process.platform, require("node:os").homedir());
	const p621Isolated = isSmokeTest || isPreview || ["--p1-accept", "--p3-accept", "--p5-accept"].some((a) => process.argv.includes(a));
	if (!p621Isolated && process.argv.includes("--p621-offline-migrate") && !(p621Acceptance && p621Acceptance.scenario)) {
		// Offline migration stage: no DB/window/Session on source or target.
		const mig = require("./bootstrap/dataMigration621.js");
		const finish = (code, relaunch = true) => {
			if (relaunch) {
				try { electron.app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--p621-offline-migrate") }); } catch {}
			}
			electron.app.exit(code);
		};
		mig.executeMigration({ bootstrapDir: p621BootstrapDir, programDir: node_path.dirname(electron.app.getPath("exe")) })
			.then((r) => { console.log("PATTER_MIGRATE_RESULT:", JSON.stringify({ state: r.state, copiedFiles: r.copiedFiles, verifiedFiles: r.verifiedFiles })); finish(r.state === "committed" || r.state === "already_migrated" ? 0 : 4); })
			.catch((err) => {
				console.error("PATTER_MIGRATE_ERROR:", err && err.message ? err.message : String(err));
				finish(err?.code === "MIGRATION_JOURNAL_MISSING" ? 3 : 4, err?.code !== "MIGRATION_LOCKED");
			});
		return;
	} else if (p621Acceptance && p621Acceptance.scenario) {
		const runId = new Date().toISOString().replace(/[:.]/g, "-") + "-" + process.pid;
		p621Acceptance.runId = runId;
		const profile = node_fs.mkdtempSync(node_path.join(electron.app.getPath("temp"), "Patter-acceptance-"));
		electron.app.setPath("userData", profile);
		electron.app.setPath("sessionData", profile);
		p621DataInfo = { programDir: node_path.dirname(electron.app.getPath("exe")), configuredDir: null, effectiveUserDataDir: profile, realUserDataDir: profile, databaseDir: node_path.join(profile, "data"), sessionDataDir: profile, source: "isolated", isRedirected: true, samePhysicalDirectory: false, migrationState: "idle", backupDir: null, configurationWritable: false, available: true, requiresMigration: false, pendingTargetDir: null, warnings: [] };
	} else if (!p621Isolated && !electron.app.isPackaged && !process.env.PATTER_USER_DATA_DIR) {
		// Dev/verify runs: never apply exe-config/bootstrap pointer (exe is
		// the Electron binary; verify mocks must not touch real dirs).
		const def = electron.app.getPath("userData");
		let real = def; try { real = node_fs.realpathSync.native(def); } catch {}
		p621DataInfo = { programDir: node_path.dirname(electron.app.getPath("exe")), configuredDir: null, effectiveUserDataDir: def, realUserDataDir: real, databaseDir: node_path.join(def, "data"), sessionDataDir: def, source: real !== def ? "junction" : "default", isRedirected: false, samePhysicalDirectory: real !== def, migrationState: "idle", backupDir: null, configurationWritable: false, available: true, requiresMigration: false, pendingTargetDir: null, warnings: ["dev-mode-redirect-skipped"] };
	} else if (!p621Isolated) {
		const p621Loc = require("./bootstrap/dataLocation621.js");
		const p621Mig = require("./bootstrap/dataMigration621.js");
		const { acquireMigrationLock } = require("./bootstrap/migrationLock621.js");
		let startupLock;
		const locked = () => Object.assign(new Error("数据迁移锁不可用"), { code: "MIGRATION_LOCKED" });
		try {
			startupLock = acquireMigrationLock({ bootstrapDir: p621BootstrapDir, purpose: "normal-startup" });
			if (!startupLock.ok) throw locked();
			const p621Recovered = p621Mig.recoverMigration({ bootstrapDir: p621BootstrapDir });
			if (p621Recovered && p621Recovered.action) console.error("PATTER_MIGRATE_RECOVER:", JSON.stringify(p621Recovered));
			p621DataInfo = p621Loc.resolveDataLocation({ env: process.env, exeDir: node_path.dirname(electron.app.getPath("exe")), defaultUserDataDir: electron.app.getPath("userData"), bootstrapDir: p621BootstrapDir });
			if (p621DataInfo.available === false) {
				console.error("PATTER_DATA_DIR_UNAVAILABLE:", p621DataInfo.effectiveUserDataDir, (p621DataInfo.warnings || []).join(";"));
				try { electron.dialog.showErrorBox("Patter 数据目录不可用", `数据目录 ${p621DataInfo.effectiveUserDataDir} 不可访问，或数据库缺失、损坏、业务表不完整。为保护原有数据，Patter 不会创建空白数据库。请确认磁盘已连接，并保留所有数据目录。`); } catch {}
				return electron.app.exit(3);
			}
			if (!startupLock.heartbeat(true)) throw locked();
			electron.app.setPath("userData", p621DataInfo.effectiveUserDataDir);
			electron.app.setPath("sessionData", p621DataInfo.effectiveUserDataDir);
		} catch (err) {
			console.error("PATTER_MIGRATE_RECOVER:", err && err.message ? err.message : String(err));
			if (err?.code === "MIGRATION_LOCKED") {
				try { electron.dialog.showErrorBox("Patter 数据迁移正在进行中", "数据迁移正在进行中，请等待迁移完成后再启动 Patter（为保护数据，本次启动已停止）"); } catch {}
			} else {
				try { electron.dialog.showErrorBox("Patter 数据迁移恢复失败", "检测到未完成的数据迁移且自动恢复失败。为保护原有额度/密钥/玉简，Patter 已停止启动，请勿删除任何数据目录，联系支持处理。"); } catch {}
			}
			return electron.app.exit(3);
		} finally {
			if (startupLock?.ok) startupLock.release();
		}
	}
} catch (err) {
	// Review P0-01: packaged builds fail closed on early-boot errors instead
	// of silently starting on a possibly-blank default profile (data fork).
	console.error("PATTER_EARLY_BOOT_ERROR:", err && err.stack ? err.stack : String(err));
	if ((electron.app.isPackaged || process.env.PATTER_USER_DATA_DIR) && !(p621Acceptance && p621Acceptance.scenario)) {
		try { electron.dialog.showErrorBox("Patter 数据目录解析失败", "数据目录配置解析失败。为保护原有额度/密钥/玉简，Patter 已停止启动，不会创建空白数据。请确认磁盘与配置后重试。"); } catch {}
		return electron.app.exit(3);
	}
	if (!p621DataInfo) p621DataInfo = null;
}
// #endregion p621-early-boot
// 6.1.2 启动健壮性：文件日志（userData/logs/main-YYYYMMDD.log）+ 进程级异常兜底。
// 打包版无控制台，启动链任何一步抛错都必须留下可查日志，而不是静默无窗口。
var p6LogFilePath = null;
function p6MainLog(stage, message, err) {
	try {
		if (!p6LogFilePath) {
			const logDir = (0, node_path.join)(electron.app.getPath("userData"), "logs");
			(0, node_fs.mkdirSync)(logDir, { recursive: true });
			const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
			p6LogFilePath = (0, node_path.join)(logDir, `main-${day}.log`);
		}
		const detail = err ? ` | ${err && err.stack ? err.stack : String(err)}` : "";
		(0, node_fs.appendFileSync)(p6LogFilePath, `[${new Date().toISOString()}] [${stage}] ${message}${detail}\n`, "utf8");
	} catch {}
	try { console.log(`[patter:${stage}] ${message}`); } catch {}
}
process.on("uncaughtException", (err) => {
	p6MainLog("uncaughtException", "主进程未捕获异常", err);
	if (isSmokeTest) { console.error(err); electron.app.exit(1); return; }
	try {
		if (electron.app.isReady && electron.app.isReady() && electron.dialog && typeof electron.dialog.showErrorBox === "function") {
			electron.dialog.showErrorBox("Patter 遇到未预期错误", `${err && err.message ? err.message : String(err)}\n\n日志：${p6LogFilePath || "userData/logs"}`);
		}
	} catch {}
});
process.on("unhandledRejection", (reason) => {
	p6MainLog("unhandledRejection", "主进程未处理 Promise 拒绝", reason instanceof Error ? reason : new Error(String(reason)));
});
var p6IpcReady = false;
var p6TrayNoticeShown = false;
// Test runs must never migrate or seed the desktop profile, even when
// another instance is running. Preview packages keep their own profile.
const acceptance = isSmokeTest || Boolean(p621Acceptance && p621Acceptance.scenario) || process.argv.includes("--p621-offline-migrate") || ["--p1-accept", "--p3-accept", "--p5-accept"].some(arg => process.argv.includes(arg));
const p5AcceptanceUserData = acceptance ? node_fs.mkdtempSync(node_path.join(electron.app.getPath("temp"), "Patter-test-")) : null;
if ((acceptance || isPreview) && !p621DataInfo) {
	const profile = p5AcceptanceUserData || node_path.join(node_path.dirname(electron.app.getPath("exe")), "Preview-Data");
	node_fs.mkdirSync(profile, { recursive: true });
	electron.app.setPath("userData", profile);
	electron.app.setPath("sessionData", profile);
}
if (isSmokeTest) setTimeout(() => {
	console.error("SMOKE_ERROR: startup timeout");
	electron.app.exit(1);
}, 30000).unref();
var gotSingleInstanceLock = acceptance || process.argv.includes("--ask-astra") || electron.app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) electron.app.quit();
else electron.app.on("second-instance", () => {
	p6MainLog("single-instance", "二次启动：唤起已有窗口（旧进程驻留托盘时走此路）");
	if (desktopLifecycle) desktopLifecycle.showAndFocus({ type: "focus-composer" });
	else if (mainWindow && !mainWindow.isDestroyed()) {
		if (mainWindow.isMinimized && mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.show();
		mainWindow.focus();
	}
});
electron.app.whenReady().then(async () => {
	if (!gotSingleInstanceLock) { p6MainLog("startup", "未取得单实例锁，本进程退出，已有实例负责唤起窗口"); return; }
	p6MainLog("startup", `whenReady，版本 ${electron.app.getVersion ? electron.app.getVersion() : "?"}，userData=${electron.app.getPath("userData")}`);
	vault = new SecretVault();
	db = new PatterDatabase((0, node_path.join)(electron.app.getPath("userData"), "data"), vault, { isPackaged: electron.app.isPackaged, fleetPreview: isPreview });
	try {
		try { require("./p621/datadirIpc.js").registerDatadirModule(); } catch (err) { p6MainLog("p621", "datadir 模块加载失败（隔离）", err instanceof Error ? err : new Error(String(err))); }
		const p621Send = (channel, payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload); };
		const p621Assembly = () => require("./services/relay/autoAssemblyService.js").getAutoAssemblyService(db);
		require("./p621/registry.js").installAll({
			db,
			handleIpc: (channel, handler) => { p621PendingIpc.push([channel, handler]); },
			ipcMain: {
				handle: (channel, handler) => { p621PendingIpc.push([channel, handler]); },
				removeHandler: (channel) => {
					const i = p621PendingIpc.findIndex(([c]) => c === channel);
					if (i >= 0) p621PendingIpc.splice(i, 1);
					else try { electron.ipcMain.removeHandler(channel); } catch {}
				}
			},
			emit: p621Send,
			send: p621Send,
			sendToRenderer: p621Send,
			getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
			userDataPath: electron.app.getPath("userData"),
			app: electron.app,
			planAssembly: (sel) => p621Assembly().planAssembly(sel),
			applyAssembly: (plan) => p621Assembly().applyAssembly(plan),
			listExternalAgents: () => externalAgentManager ? externalAgentManager.list(false) : [],
			restartAgentInstance: async (entry) => {
				const pid = entry && (entry.pid || entry.processId);
				if (pid) {
					const { killProcessTree } = require("./services/agents/externalAgentManager.js");
					const killed = await killProcessTree(pid);
					if (!killed) throw new Error("冻结实例进程未能结束，已隔离等待人工处理");
					// Review P1-35: killing is not restarting. No replacement
					// instance is created here, so report failure honestly and
					// let the watchdog quarantine instead of claiming recovery.
					throw new Error("冻结进程已结束但替代实例未创建，已隔离等待人工处理（不假恢复）");
				}
				throw new Error("无可重启的受管进程实例，已隔离等待人工处理（不假恢复）");
			},
			isFeatureEnabled: (name) => { try { return featureFlags.isEnabled(name); } catch { return false; } },
			fleetLaunch: (input) => {
				if (!stage67Services) throw new Error("舰队入口尚未启动");
				return stage67Services.fleetLaunch(input);
			},
			getDb: () => db,
			getAutoUpdateService: () => autoUpdateService,
			getDataLocationInfo: () => p621DataInfo || { programDir: node_path.dirname(electron.app.getPath("exe")), effectiveUserDataDir: electron.app.getPath("userData"), realUserDataDir: (() => { try { return node_fs.realpathSync.native(electron.app.getPath("userData")); } catch { return electron.app.getPath("userData"); } })(), databaseDir: db.dataDir, sessionDataDir: electron.app.getPath("userData"), source: isPreview ? "isolated" : "default", migrationState: "idle", samePhysicalDirectory: false, sourceRetained: true },
			bootstrapDir: p621BootstrapDir,
			shellOpenPath: (target) => electron.shell.openPath(target),
			showOpenDialog: (opts) => electron.dialog.showOpenDialog(mainWindow && !mainWindow.isDestroyed() ? mainWindow : null, opts),
			requestMigrationRestart: () => {
				p6MainLog("datadir", "迁移已规划，受控重启进入离线迁移阶段（原目录保留为备份）");
				try { db.close(); } catch {}
				electron.app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== "--p621-offline-migrate"), "--p621-offline-migrate"] });
				electron.app.quit();
			},
			log: p6MainLog
		});
		if (p621DataInfo) p6MainLog("datadir", `userData=${p621DataInfo.effectiveUserDataDir} real=${p621DataInfo.realUserDataDir} source=${p621DataInfo.source} samePhysicalDirectory=${Boolean(p621DataInfo.samePhysicalDirectory)} migrationState=${p621DataInfo.migrationState} requiresMigration=${Boolean(p621DataInfo.requiresMigration)}`);
	} catch (err) { p6MainLog("p621", "registry installAll 失败（不阻塞启动）", err instanceof Error ? err : new Error(String(err))); }
	// 6.2.0 one-time migration (trilogy default-on): flips stored
	// "false" for exactly engineeringHarness/openUiCards/
	// editorialDiagrams/unifiedApproval, with backup + applied
	// marker. Failure is logged and retried next launch; startup
	// is never blocked and no other flag is touched.
	try {
		const { runMigration620 } = require("../stage12/main/ecosystem/migration620.js");
		const migration = runMigration620({
			get: (key) => { const v = db.getSetting(key, ""); return v === "" ? null : v; },
			set: (key, value) => db.setSetting(key, value)
		}, new Date().toISOString());
		if (migration.applied) p6MainLog("migration-620", `trilogy default-on applied, flipped: ${migration.flipped.join(",") || "none"}`);
	} catch (err) {
		p6MainLog("migration-620", "migration failed, will retry next launch", err instanceof Error ? err : new Error(String(err)));
	}
	featureFlags = loadFeatureFlags({ getSetting: (k, f) => db.getSetting(k, f), isPackaged: electron.app.isPackaged });
	vault.setFeatureFlags(featureFlags);
	vault.setDataDir(db.dataDir);
	if (process.argv.includes("--ask-astra")) {
		const { briefPath, outPath } = defaultBriefAndOutPaths(process.cwd());
		const reportPath = process.argv.find((a) => a.startsWith("--report="))?.slice(9);
		const result = await runAstraArchitectTask({
			db,
			briefPath,
			outPath,
			envApiKey: process.env.AUTOCODE_API_KEY
		});
		const jsonOut = JSON.stringify(result, null, 2);
		if (reportPath) (0, node_fs.writeFileSync)(reportPath, jsonOut, "utf8");
		console.log(jsonOut);
		db.close();
		electron.app.exit(result.ok ? 0 : 1);
		return;
	}
	p6MainLog("startup", "db + featureFlags 就绪，立即建窗（加载页）");
	try { createWindow(); } catch (err) { p6MainLog("startup", "早期建窗失败，继续装配后重试", err); }
	gatewayServer = new LocalGatewayServer(db, (item) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.GATEWAY_TRAFFIC_EVENT, item);
	});
	networkProxyService = new NetworkProxyService(db, { gatewayPortProvider: () => gatewayServer.getStatus().port || 8787 });
	await networkProxyService.initialize();
	gatewayServer.setFetchImpl((url, init) => networkProxyService.fetch(url, init));
	networkProxyService.onChange((settings) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.NETWORK_CHANGED_EVENT, settings);
	});
	projectMemoryService = new ProjectMemoryService(db);
	attachmentService = new AttachmentService(db);
	desktopLifecycle = new DesktopLifecycleService(db, networkProxyService, {
		getMainWindow: () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : null,
		ensureMainWindow: () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : createWindow(),
		dispatchAction: (action) => {
			if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.DESKTOP_ACTION_EVENT, action);
		},
		requestQuit: (reason) => {
			desktopLifecycle.setQuitReason(reason);
			electron.app.quit();
		}
	});
	siteService = new SiteService(db, networkProxyService);
	toolService = new ToolAdapterService(db);
	workspaceService = new WorkspaceService();
	chatService = new ChatService(db, toolService, (evt) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.STREAM_EVENT, evt);
	}, networkProxyService);
	costRouter = new PatterCostPolicyRouter(db);
	routeOfferService = new RouteOfferService(db);
	expertRegistry = new ExpertRegistry();
	budgetService = new BudgetService(db);
	settlementService = new UsageSettlementService(db, budgetService);
	skillRegistry = new SkillRegistryService(db);
	skillHubService = new GitHubSkillHubService(db, networkProxyService, skillRegistry, (skills) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.SKILLS_CHANGED_EVENT, skills);
	});
	connectorRegistry = new AgentConnectorRegistry(db, toolService);
	externalAgentManager = new ExternalAgentManager(db, toolService, networkProxyService);
	providerTemplateService = new ProviderTemplateService(db, networkProxyService);
	autoUpdateService = new AutoUpdateService(db, networkProxyService, {
		currentVersion: electron.app.getVersion(),
		isPreview,
		isPackaged: electron.app.isPackaged && !isPreview,
		onBeforeQuitAndInstall: () => {
			desktopLifecycle.setQuitReason("update-install");
			desktopLifecycle.dispose();
		}
	});
	autoUpdateService.onStateChange((state) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.UPDATE_STATE_EVENT, state);
	});
	if (!acceptance && !isPreview) autoUpdateService.initialize();
	promptEnhancer = new PatterPromptEnhancerService(db, costRouter, settlementService, skillRegistry, (url, init) => networkProxyService.fetch(String(url), init));
	artifactService = new PatterArtifactService(db);
	runEventService = new RunEventService(db, (evt) => {
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.RUN_EVENT, evt);
	});
	approvalService = new ApprovalService(db, artifactService, (evt) => {
		if (evt.runId && evt.conversationId) {
			const isEphemeral = typeof evt.approval?.id === "string" && evt.approval.id.startsWith("tapr-");
			try {
				runEventService.emit({
					runId: evt.runId,
					conversationId: evt.conversationId,
					eventType: evt.eventType,
					persist: !isEphemeral,
					payload: {
						approvalId: evt.approval.id,
						status: evt.approval.status,
						artifactId: evt.artifactId
					},
					approval: evt.approval
				});
			} catch {}
		}
	});
	artifactExportService = new ArtifactExportService(artifactService, approvalService);
	toolRegistry = new ToolRegistry(artifactService, artifactExportService, {
		db,
		network: networkProxyService,
		offers: routeOfferService
	});
	agentToolLoop = new PatterAgentToolLoop(db, toolRegistry, skillRegistry, costRouter, budgetService, settlementService, artifactService, runEventService, (url, init) => networkProxyService.fetch(String(url), init), {
		expertRegistry,
		routeOffers: routeOfferService,
		memories: projectMemoryService,
		attachments: attachmentService,
		emitStream: (evt) => {
			if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.STREAM_EVENT, evt);
		}
	});
	// Stage 3 wiring: approval service first, then facade, then flags
	// distribution (registration interlocks see the approval service).
	const stage3UndoManager = new UndoCheckpointManager((0, node_path.join)(db.dataDir, "checkpoints"));
	const stage3ConfigTimeline = new ConfigSnapshotTimeline((0, node_path.join)(db.dataDir, "config-sync"));
	stage3Services = new Stage3Services({
		db,
		flags: featureFlags,
		approvalService,
		toolRegistry,
		network: networkProxyService,
		dataDir: db.dataDir,
		undoManager: stage3UndoManager,
		configTimeline: stage3ConfigTimeline,
		notifier: {
			notifyReviewReady: (title, body) => {
				try {
					if (electron.Notification?.isSupported?.()) new electron.Notification({ title, body }).show();
				} catch {}
			}
		}
	});
	toolRegistry.setApprovalService(approvalService);
	toolRegistry.setUndoCheckpointManager(stage3UndoManager);
	toolRegistry.setAuditSink((record) => {
		try { db.setSetting("stage3.lastLocalStateAudit", JSON.stringify(record)); } catch {}
	});
	toolService.setStage3Deps({
		approvalService,
		configTimeline: stage3ConfigTimeline
	});
	agentToolLoop.setStage3(stage3Services.capabilityInterface(), { cancelToolApprovalsForRun: (runId) => approvalService.cancelToolApprovalsForRun(runId) });
	const productionFetch = (url, init) => networkProxyService.fetch(String(url), init);
	const productionModelAdapter = createProductionModelAdapter({
		db,
		costRouter,
		fetchImpl: productionFetch,
		flags: featureFlags
	});
	const productionVisionProvider = createProductionVisionProvider({
		db,
		costRouter,
		fetchImpl: productionFetch,
		flags: featureFlags
	});
	const productionAcpReviewer = createProductionAcpReviewer({
		db,
		costRouter,
		fetchImpl: productionFetch,
		flags: featureFlags,
		stage3: stage3Services
	});
	// Stage 4 wiring: production model adapter flows through Patter's
	// single costRouter + networkProxyService pipeline (no second billing system).
	stage4Services = new Stage4Services({
		db,
		flags: featureFlags,
		approvalService,
		toolRegistry,
		dataDir: db.dataDir,
		callModel: productionModelAdapter
	});
	const productionImTransport = createProductionImTransport({
		db,
		vault,
		fetchImpl: productionFetch,
		dataDir: db.dataDir,
		workflowSchedulerEnabled: () => Boolean(stage5Services?.status?.()?.schedulerReady),
		workflowExists: (workflowId) => {
			try {
				const wf = stage4Services.getWorkflow(workflowId);
				return Boolean(wf && wf.enabled);
			} catch {
				return false;
			}
		},
		enqueueWorkflow: (req) => stage5Services.enqueueWorkflowFromIm(req)
	});
	// Stage 5 wiring: GUI/script/scheduler/HUD/IM with production vision,
	// ACP heterogeneous reviewer and official-protocol IM transport.
	// With flags off, zero tools/shortcuts/timers/HUD are started.
	stage5Services = new Stage5Services({
		db,
		flags: featureFlags,
		approvalService,
		toolRegistry,
		stage4: stage4Services,
		skillRegistry,
		visionProvider: productionVisionProvider,
		acpReview: productionAcpReviewer,
		imTransport: productionImTransport,
		electron: {
			BrowserWindow: electron.BrowserWindow,
			screen: electron.screen,
			globalShortcut: electron.globalShortcut
		},
		paths: {
			hudHtml: (0, node_path.join)(__dirname, "../hud/index.html"),
			hudPreload: (0, node_path.join)(__dirname, "../preload/hud.js")
		},
		onStateChanged: () => {
			if (mainWindow && !mainWindow.isDestroyed()) {
				try { mainWindow.webContents.send(IPC_CHANNELS.WORKSTATION_STATE_EVENT, stage5Services.status()); } catch {}
			}
		}
	});
	stage5Services.start();
	gatewayServer.setImWebhookHandler((info) => stage5Services.handleImWebhook(info));
	desktopLifecycle.setEmergencyStopHandler(() => stage5Services.emergencyStop("tray"));
	// Stage 6+7 wiring: ecosystem facade. With all stage67 flags
	// off, start() registers no tools and the harness gate allows
	// everything (no session), so v5.0.0 behaviour is unchanged.
	stage67Services = new Stage67Services({
		db,
		flags: featureFlags,
		stage3: stage3Services,
		stage4: stage4Services,
		stage5: stage5Services,
		toolRegistry,
		acpReview: productionAcpReviewer,
		fleetCliAdapters: createProductionFleetCliAdapters({ externalAgentManager }),
		getUsageAnalytics: () => db.v5.getUsageAnalytics({
			sites: db.listSites(),
			lots: db.listPurchaseLots(),
			keys: db.listApiKeys(),
			subscriptions: db.v3.listSubscriptions()
		}),
		dialog: electron.dialog,
		// 6.2.0 PNG export: offscreen capturePage of the checked
		// standalone diagram HTML (no scripts, no remote resources —
		// enforced by diagram620 check before this is ever called).
		capturePng: async (html, width, height) => {
			const win = new electron.BrowserWindow({
				show: false, width, height, useContentSize: true,
				webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
			});
			try {
				await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
				await new Promise((resolve) => setTimeout(resolve, 350));
				const image = await win.webContents.capturePage();
				return image.toPNG();
			} finally { if (!win.isDestroyed()) win.destroy(); }
		},
		resourcesPath: process.resourcesPath || null,
		onStateChanged: () => {
			if (mainWindow && !mainWindow.isDestroyed()) {
				try { mainWindow.webContents.send(IPC_CHANNELS.ECOSYSTEM_STATE_EVENT, stage67Services.status()); } catch {}
			}
		}
	});
	stage67Services.start();
	agentToolLoop.setStage67PromptProvider((input) => stage67Services.buildPromptBlock(input));
	runManager = new RunManager(db, agentToolLoop);
	for (const svc of [gatewayServer, networkProxyService, siteService, chatService, agentToolLoop, projectMemoryService, attachmentService, workspaceService, promptEnhancer, toolRegistry, toolService, skillRegistry, skillHubService]) {
		svc?.setFeatureFlags?.(featureFlags);
	}
	await skillRegistry.scanAll().catch(() => void 0);
	// v6.1.1: local gateway removed from the product surface (Dao directive:
	// cloud-direct only). It no longer auto-starts from a persisted setting;
	// the server only starts for the explicit IM webhook bridge or test modes.
	db.setSetting("localGatewayEnabled", "false");
	const shouldStartLocalGateway =
		featureFlags.isEnabled("imRemoteBridge") ||
		process.argv.includes("--p5-accept") ||
		process.argv.includes("--p1-accept");
	if (shouldStartLocalGateway) {
		await gatewayServer.start();
	}
	registerIpc();
	p6IpcReady = true;
	p6MainLog("startup", "IPC 已注册，载入渲染入口");
	if (mainWindow && !mainWindow.isDestroyed()) {
		if (!electron.app.isPackaged && process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
		else mainWindow.loadFile(stage5RendererEntryPath());
		if (mainWindow.isMinimized && mainWindow.isMinimized()) mainWindow.restore();
		if (!isSmokeTest) {
			mainWindow.show();
			mainWindow.focus();
		}
	} else createWindow();
	desktopLifecycle.initialize();
	p6MainLog("startup", "启动完成");
	if (p621Acceptance && p621Acceptance.scenario) {
		try {
			const accMod = require("./p621/acceptance621.js");
			const diag = await require("./p621/registry.js").collectDiagState();
			const counts = {};
			try { counts.apiKeyCount = db.listApiKeys().length; } catch {}
			try { counts.conversationCount = db.listConversations().length; } catch {}
			const upd = autoUpdateService ? autoUpdateService.getState() : {};
			const state = accMod.buildStateSnapshot({
				runId: p621Acceptance.runId, scenario: p621Acceptance.scenario,
				app: { version: electron.app.getVersion(), appId: "com.patter.desktop", programDir: node_path.dirname(electron.app.getPath("exe")), ready: true, gatewayEnabled: false },
				update: { channel: upd.channel || "latest", currentVersion: upd.currentVersion || electron.app.getVersion(), offeredVersion: upd.availableVersion || null, eligible: Boolean(upd.availableVersion), reason: upd.message || null },
				data: { ...(p621DataInfo || {}), userDataDir: electron.app.getPath("userData"), businessCounts: counts },
				diag
			});
			const result = accMod.runAcceptanceAssertions(p621Acceptance.scenario, state);
			const outBase = process.env.PATTER_ACCEPTANCE_OUTPUT || node_path.join(electron.app.getPath("temp"), "Patter-acceptance-output");
			const outDir = node_path.join(outBase, p621Acceptance.runId, p621Acceptance.scenario);
			node_fs.mkdirSync(outDir, { recursive: true });
			node_fs.writeFileSync(node_path.join(outDir, "state.json"), JSON.stringify(state, null, 2));
			node_fs.writeFileSync(node_path.join(outDir, "result.json"), JSON.stringify({ runId: p621Acceptance.runId, scenario: p621Acceptance.scenario, status: result.status, assertions: result.assertions, screenshots: [], consoleErrorCount: 0, manualRequired: result.status !== "passed", exitCode: result.exitCode, failureReason: result.status === "passed" ? null : "see assertions" }, null, 2));
			node_fs.writeFileSync(node_path.join(outDir, "events.jsonl"), JSON.stringify({ at: new Date().toISOString(), event: "acceptance-complete", scenario: p621Acceptance.scenario, status: result.status }) + "\n");
			console.log("PATTER_ACCEPTANCE_RESULT:", JSON.stringify({ scenario: p621Acceptance.scenario, status: result.status, exitCode: result.exitCode, outDir }));
			try { db.close(); } catch {}
			electron.app.exit(result.exitCode);
		} catch (err) {
			console.error("PATTER_ACCEPTANCE_ERROR:", err && err.stack ? err.stack : String(err));
			electron.app.exit(3);
		}
	}
	// PR-13: probe allowlisted MCP HTTP connectors asynchronously;
	// failure never blocks IPC or the main window. stdio MCP servers
	// are never spawned by the real startup flow.
	if (featureFlags.isEnabled("mcpClientTools") && featureFlags.isEnabled("unifiedApproval")) {
		stage12Timers.push(setTimeout(() => {
			stage3Services.probeMcpConnectors().catch(() => void 0);
		}, 1500));
	}
	// PR-8 T3 (stage 1+2 scope): only the new deferred tasks are scheduled;
	// existing startup order above is untouched. Timers are created only
	// when the corresponding flag is on and cancelled on quit.
	if (featureFlags.isEnabled("dbMaintenance")) {
		stage12Timers.push(setTimeout(() => {
			try { db.runDbMaintenanceIfDue(featureFlags); } catch {}
		}, 8e3));
	}
	if (featureFlags.isEnabled("attachmentOrphanSweep")) {
		stage12Timers.push(setTimeout(() => {
			attachmentService.sweepOrphansIfEnabled(featureFlags).catch(() => void 0);
		}, 3e4));
	}
	electron.app.on("activate", () => {
		if (electron.BrowserWindow.getAllWindows().length === 0) createWindow();
		else desktopLifecycle.showAndFocus();
	});
}).catch((err) => {
	p6MainLog("startup-failed", "启动链失败", err);
	if (isSmokeTest) { console.error(err); electron.app.exit(1); return; }
	try {
		if (electron.dialog && typeof electron.dialog.showErrorBox === "function") {
			electron.dialog.showErrorBox(
				"Patter 启动失败",
				`${err && err.message ? err.message : String(err)}\n\n详细日志：${p6LogFilePath || "userData/logs/main-*.log"}\n请把日志发给开发者定位。`
			);
		}
	} catch {}
	// A partial bootstrap cannot serve the renderer. Close the loading
	// window after the error dialog so a retry gets a fresh instance.
	desktopLifecycle?.setQuitReason("system-shutdown");
	electron.app.quit();
});
electron.app.on("before-quit", async (event) => {
	// Stage 4 (P0-16/P0-11): Electron does not wait for async
	// before-quit handlers. An independent quit state machine guards
	// the whole drain + resource-close sequence: the final re-quit
	// only releases the exit and never repeats cleanup; unproven
	// drain never releases DB/stage3 resources. With no active
	// native run (the default) quit behaviour is unchanged.
	if (stage4QuitState === "drained") return;
	if (stage4QuitState === "draining") {
		event?.preventDefault?.();
		if (stage4QuitInProgress) return;
		// fall through to retry the drain below
	} else {
		// Close facade admission synchronously even when idle
		// (P1-05), before any await in cleanup.
		try { stage4Services?.beginShutdown?.(); } catch {}
		const stage4Active = stage4Services?.activeRunIds?.() ?? [];
		const stage5Active = stage5Services?.activeRunIds?.() ?? [];
		const stage67Active = stage67Services?.activeRunIds?.() ?? [];
		if (stage4Active.length === 0 && stage5Active.length === 0 && stage67Active.length === 0) {
			if (quitCleanupStarted) return;
			quitCleanupStarted = true;
			for (const timer of stage12Timers) clearTimeout(timer);
			stage12Timers = [];
			try { approvalService?.cancelAllToolApprovals("应用退出，未执行"); } catch {}
			await stage67Services?.dispose().catch(() => void 0);
			await stage5Services?.dispose(5000).catch(() => void 0);
			await stage3Services?.dispose().catch(() => void 0);
			if (desktopLifecycle?.getQuitReason() === "none") desktopLifecycle.setQuitReason("system-shutdown");
			desktopLifecycle?.dispose();
			await gatewayServer?.stop().catch(() => void 0);
			try {
				db?.close();
			} catch {}
			stage4QuitState = "drained";
			return;
		}
		event?.preventDefault?.();
		stage4QuitState = "draining";
	}
	stage4QuitInProgress = true;
	for (const timer of stage12Timers) clearTimeout(timer);
	stage12Timers = [];
	// Abort native runs first, then cancel every pending approval
	// so approval waits settle, then wait for real drain (no
	// timeout-based fake stop) before releasing resources a late
	// tool could still touch.
	// Stage 5 first: pause/dispose the scheduler (aborts workflow
	// runs cooperatively, unregisters the kill switch, closes HUD),
	// then drain native runs. Approval waits are cancelled so both
	// drains can settle for real.
	const stage5DisposePromise = stage5Services
		? stage5Services.dispose(Number.MAX_SAFE_INTEGER).catch(() => ({ settled: false, activeRunIds: stage5Services?.activeRunIds?.() ?? [] }))
		: Promise.resolve({ settled: true, activeRunIds: [] });
	const disposePromise = stage4Services.dispose(Number.MAX_SAFE_INTEGER)
		.catch(() => ({ settled: false, unsettledRunIds: stage4Services?.activeRunIds?.() ?? [] }));
	try { approvalService?.cancelAllToolApprovals("应用退出，未执行"); } catch {}
	const stage5Drain = await stage5DisposePromise;
	const drain = await disposePromise;
	if (!stage5Drain.settled) {
		stage4QuitInProgress = false;
		console.error(`[stage5] quit drain incomplete, unsettled runs: ${(stage5Drain.activeRunIds ?? []).join(",")}; resources kept open`);
		return;
	}
	if (!drain.settled) {
		stage4QuitInProgress = false;
		// Stay in draining: resources remain open, a later quit
		// retries the drain. Never close DB under a live run.
		console.error(`[stage4] quit drain incomplete, unsettled runs: ${drain.unsettledRunIds.join(",")}; resources kept open`);
		return;
	}
	if (!quitCleanupStarted) {
		quitCleanupStarted = true;
		await stage3Services?.dispose().catch(() => void 0);
		if (desktopLifecycle?.getQuitReason() === "none") desktopLifecycle.setQuitReason("system-shutdown");
		desktopLifecycle?.dispose();
		await gatewayServer?.stop().catch(() => void 0);
		try {
			db?.close();
		} catch {}
	}
	stage4QuitState = "drained";
	electron.app.quit();
});
electron.app.on("window-all-closed", async () => {
	if (desktopLifecycle?.shouldInterceptCloseToTray()) return;
	if (process.platform !== "darwin") {
		// Let before-quit drain active work before closing SQLite.
		electron.app.quit();
	}
});
