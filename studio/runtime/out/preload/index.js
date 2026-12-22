// Reconstructed baseline: shipped v5.0.0 preload bundle kept verbatim as a single file.
// Sandboxed preload cannot require() local files, so src/shared/ipcChannels.ts stays inlined
// here (identical copy also lives at out/shared/ipcChannels.js for the main process). See BASELINE.md.
let electron = require("electron");
// D:/反重力/antigravity/scratch/patter/src/shared/ipcChannels.ts
var IPC_CHANNELS = {
	BOOTSTRAP: "patter:bootstrap",
	SET_THEME: "patter:settings:setTheme",
	GET_LAYOUT_PREFS: "patter:settings:getLayout",
	SET_LAYOUT_PREFS: "patter:settings:setLayout",
	INSPECT_ALL: "patter:inspectAll",
	STREAM_EVENT: "patter:stream",
	GATEWAY_TRAFFIC_EVENT: "patter:gateway-traffic",
	RUN_EVENT: "patter:run-event",
	GATEWAY_STATUS: "patter:gateway:status",
	GATEWAY_TOGGLE: "patter:gateway:toggle",
	GATEWAY_TEST_MCP: "patter:gateway:testMcp",
	WORKSPACE_PICK: "patter:workspace:pick",
	WORKSPACE_INSPECT: "patter:workspace:inspect",
	WORKSPACE_READ_FILE: "patter:workspace:readFile",
	CHAT_LIST_MESSAGES: "patter:chat:listMessages",
	CHAT_CREATE_CONV: "patter:chat:createConv",
	CHAT_UPDATE_CONV: "patter:chat:updateConv",
	CHAT_DELETE_CONV: "patter:chat:deleteConv",
	CHAT_EXPORT_MD: "patter:chat:exportMd",
	CHAT_SEND: "patter:chat:send",
	CHAT_APPROVE_ENSEMBLE: "patter:chat:approveEnsemble",
	CHAT_ABORT: "patter:chat:abort",
	CHAT_PICK_WINNER: "patter:chat:pickWinner",
	SITES_ADD: "patter:sites:add",
	SITES_UPDATE: "patter:sites:update",
	SITES_DELETE: "patter:sites:delete",
	SITES_PROBE: "patter:sites:probe",
	SITES_OPEN_LOGIN: "patter:sites:openLogin",
	SITES_SYNC_SESSION: "patter:sites:syncSession",
	SITES_CLEAR_SESSION: "patter:sites:clearSession",
	KEYS_ADD: "patter:keys:add",
	KEYS_DELETE: "patter:keys:delete",
	KEYS_TEST_MODELS: "patter:keys:testModels",
	PRICING_ADD_LOT: "patter:pricing:addLot",
	PRICING_DELETE_LOT: "patter:pricing:deleteLot",
	PRICING_UPSERT_GROUP: "patter:pricing:upsertGroup",
	PRICING_DELETE_GROUP: "patter:pricing:deleteGroup",
	PRICING_UPSERT_OFFICIAL: "patter:pricing:upsertOfficialPrice",
	PRICING_APPLY_RECIPE: "patter:pricing:applySmartRecipe",
	PRICING_EXPORT_JSON: "patter:pricing:exportJson",
	PRICING_IMPORT_JSON: "patter:pricing:importJson",
	TOOLS_DETECT: "patter:tools:detect",
	TOOLS_PREVIEW_CODEX: "patter:tools:previewCodex",
	TOOLS_APPLY_CODEX: "patter:tools:applyCodex",
	TOOLS_PREVIEW_AGY_MCP: "patter:tools:previewAgyMcp",
	TOOLS_APPLY_AGY_MCP: "patter:tools:applyAgyMcp",
	TOOLS_TEST_AGY_CLI: "patter:tools:testAgyCli",
	AGENTS_UPSERT_ROLE: "patter:agents:upsertRole",
	AGENTS_DELETE_ROLE: "patter:agents:deleteRole",
	VAULT_SELF_TEST: "patter:vault:selfTest",
	VAULT_BACKUP_DB: "patter:vault:backupDb",
	VAULT_OPEN_DATA_FOLDER: "patter:vault:openDataFolder",
	SKILLS_LIST: "patter:skills:list",
	SKILLS_SCAN: "patter:skills:scan",
	SKILLS_GET_DETAIL: "patter:skills:getDetail",
	SKILLS_SET_ENABLED: "patter:skills:setEnabled",
	SKILLS_SET_TRUST: "patter:skills:setTrust",
	SKILLS_MATCH: "patter:skills:match",
	SKILLS_LOAD_RESOURCE: "patter:skills:loadResource",
	SKILLS_OPEN_DIR: "patter:skills:openDir",
	SKILLS_LIST_BINDINGS: "patter:skills:listBindings",
	SKILLS_SET_BINDING: "patter:skills:setBinding",
	SKILLS_DELETE_BINDING: "patter:skills:deleteBinding",
	ENHANCER_ENHANCE: "patter:enhancer:enhance",
	ENHANCER_MARK_ACTION: "patter:enhancer:markAction",
	ENHANCER_LIST_HISTORY: "patter:enhancer:listHistory",
	ROUTING_PREVIEW: "patter:routing:preview",
	ROUTING_LIST_ATTEMPTS: "patter:routing:listAttempts",
	RUNS_START: "patter:runs:start",
	RUNS_GET: "patter:runs:get",
	RUNS_LIST: "patter:runs:list",
	RUNS_CANCEL: "patter:runs:cancel",
	RUNS_ADD_BUDGET: "patter:runs:addBudget",
	RUNS_LIST_STEPS: "patter:runs:listSteps",
	RUNS_LIST_EVENTS: "patter:runs:listEvents",
	APPROVALS_LIST: "patter:approvals:list",
	APPROVALS_DECIDE: "patter:approvals:decide",
	ARTIFACTS_LIST: "patter:artifacts:list",
	ARTIFACTS_GET: "patter:artifacts:get",
	ARTIFACTS_REQUEST_EXPORT: "patter:artifacts:requestExport",
	NETWORK_GET_SETTINGS: "patter:network:getSettings",
	NETWORK_APPLY_PROFILE: "patter:network:applyProfile",
	NETWORK_UPDATE_OPTIONS: "patter:network:updateOptions",
	NETWORK_TEST_ONE: "patter:network:testOne",
	NETWORK_TEST_ALL: "patter:network:testAll",
	NETWORK_CHANGED_EVENT: "patter:network:changed",
	OFFERS_LIST: "patter:offers:list",
	OFFERS_LIST_SUBSCRIPTIONS: "patter:offers:listSubscriptions",
	OFFERS_ADD_SUBSCRIPTION: "patter:offers:addSubscription",
	OFFERS_DELETE_SUBSCRIPTION: "patter:offers:deleteSubscription",
	EXPERTS_LIST: "patter:experts:list",
	SKILLHUB_LIST_SOURCES: "patter:skillhub:listSources",
	SKILLHUB_LIST_CATALOG: "patter:skillhub:listCatalog",
	SKILLHUB_SYNC_SOURCE: "patter:skillhub:syncSource",
	SKILLHUB_SEARCH: "patter:skillhub:search",
	SKILLHUB_IMPORT_URL: "patter:skillhub:importUrl",
	SKILLHUB_INSTALL: "patter:skillhub:install",
	SKILLHUB_UNINSTALL: "patter:skillhub:uninstall",
	SKILLS_CHANGED_EVENT: "patter:skills:changed",
	CONNECTORS_LIST: "patter:connectors:list",
	CONNECTORS_ADD_REMOTE: "patter:connectors:addRemote",
	CONNECTORS_DELETE_REMOTE: "patter:connectors:deleteRemote",
	PERMISSION_GET_MODE: "patter:permission:getMode",
	PERMISSION_SET_MODE: "patter:permission:setMode",
	UPDATE_GET_STATE: "patter:update:getState",
	UPDATE_SET_CONFIG: "patter:update:setConfig",
	UPDATE_CHECK: "patter:update:check",
	UPDATE_DOWNLOAD: "patter:update:download",
	UPDATE_QUIT_AND_INSTALL: "patter:update:quitAndInstall",
	UPDATE_STATE_EVENT: "patter:update:state",
	DATADIR_GET_INFO: "patter:datadir:get-info",
	DATADIR_PREFLIGHT: "patter:datadir:preflight",
	DATADIR_MIGRATE: "patter:datadir:migrate",
	DATADIR_CHOOSE: "patter:datadir:choose",
	DATADIR_OPEN: "patter:datadir:open",
	DATADIR_STATE_EVENT: "patter:datadir:state-changed",
	ONBOARDING_COMPLETE: "patter:onboarding:complete",
	MEMORY_LIST: "patter:memory:list",
	MEMORY_UPSERT: "patter:memory:upsert",
	MEMORY_DELETE: "patter:memory:delete",
	MEMORY_SET_ENABLED: "patter:memory:setEnabled",
	ATTACHMENT_STAGE: "patter:attachment:stage",
	ATTACHMENT_REMOVE: "patter:attachment:remove",
	DESKTOP_GET_PREFS: "patter:desktop:getPrefs",
	DESKTOP_SET_PREFS: "patter:desktop:setPrefs",
	DESKTOP_ACTION_EVENT: "patter:desktop:action",
	RUNS_COMPARE_OR_REGENERATE: "patter:runs:compareOrRegenerate",
	SHELL_OPEN_EXTERNAL: "patter:shell:openExternal",
	TASKS_LIST: "patter:tasks:list",
	TASKS_CREATE: "patter:tasks:create",
	TASKS_UPDATE: "patter:tasks:update",
	TASKS_DELETE: "patter:tasks:delete",
	TASKS_DISPATCH: "patter:tasks:dispatch",
	QUOTA_POOL_ANALYTICS: "patter:quotaPool:analytics",
	QUOTA_POOL_UPDATE_SETTINGS: "patter:quotaPool:updateSettings",
	QUOTA_ASSEMBLY_GET: "patter:quota:assembly:get",
	QUOTA_ASSEMBLY_APPLY: "patter:quota:assembly:apply",
	QUOTA_PREF_SET: "patter:quota:pref:set",
	QUOTA_SUMMARY_GET: "patter:quota:summary:get",
	QUOTA_ASSEMBLY_CHANGED: "patter:quota:assembly-changed",
	PROVIDERS_LIST_TEMPLATES: "patter:providers:listTemplates",
	PROVIDERS_APPLY_TEMPLATE: "patter:providers:applyTemplate",
	EXT_AGENTS_LIST: "patter:extAgents:list",
	EXT_AGENTS_RESCAN: "patter:extAgents:rescan",
	EXT_AGENTS_SET_ENABLED: "patter:extAgents:setEnabled",
	EXT_AGENTS_SET_CUSTOM_PATH: "patter:extAgents:setCustomPath",
	EXT_AGENTS_PICK_BINARY: "patter:extAgents:pickBinary",
	EXT_AGENTS_LAUNCH_INSTALL: "patter:extAgents:launchInstall",
	EXT_AGENTS_APPLY_GATEWAY: "patter:extAgents:applyGateway",
	ACCOUNTS_LIST: "patter:accounts:list",
	ACCOUNTS_ADD: "patter:accounts:add",
	ACCOUNTS_UPDATE: "patter:accounts:update",
	ACCOUNTS_DELETE: "patter:accounts:delete",
	SKILLHUB_IMPORT_FOLDER: "patter:skillhub:importFolder",
	// Stage 5 (PR-20+22B): workstation Studio/Drawer/security center.
	// Handlers require trusted main-window sender; safety-lowering
	// mutations additionally require unified approval (see index.js).
	WORKSTATION_STATUS: "patter:workstation:status",
	WORKSTATION_LIST_WORKFLOWS: "patter:workstation:listWorkflows",
	WORKSTATION_UPSERT_WORKFLOW: "patter:workstation:upsertWorkflow",
	WORKSTATION_SET_WORKFLOW_ENABLED: "patter:workstation:setWorkflowEnabled",
	WORKSTATION_DELETE_WORKFLOW: "patter:workstation:deleteWorkflow",
	WORKSTATION_TRIGGER_WORKFLOW: "patter:workstation:triggerWorkflow",
	WORKSTATION_CANCEL_RUN: "patter:workstation:cancelRun",
	WORKSTATION_LIST_RUNS: "patter:workstation:listRuns",
	WORKSTATION_LIST_STEP_LOGS: "patter:workstation:listStepLogs",
	WORKSTATION_GET_GUI_POLICY: "patter:workstation:getGuiPolicy",
	WORKSTATION_UPDATE_GUI_POLICY: "patter:workstation:updateGuiPolicy",
	WORKSTATION_EMERGENCY_STOP: "patter:workstation:emergencyStop",
	WORKSTATION_RESET_EMERGENCY_STOP: "patter:workstation:resetEmergencyStop",
	WORKSTATION_STATE_EVENT: "patter:workstation:state",
	// Stage 5 (PR-20) HUD: only the HUD window's minimal preload uses
	// these; handlers verify the sender is the HUD webContents.
	HUD_GET_STATE: "patter:hud:getState",
	HUD_TOGGLE_PAUSE: "patter:hud:togglePause",
	HUD_EMERGENCY_STOP: "patter:hud:emergencyStop",
	HUD_STATE_EVENT: "patter:hud:state",
	// Stage 6+7 (PR-24B/25/23/26/27 + Suzhou): ecosystem panel.
	// Handlers require trusted main-window sender; side effects
	// additionally require unified approval in the stage67 facade.
	ECOSYSTEM_STATUS: "patter:ecosystem:status",
	ECOSYSTEM_DESIGN_LIST: "patter:ecosystem:designListPresets",
	ECOSYSTEM_DESIGN_SET_PRESET: "patter:ecosystem:designSetPreset",
	ECOSYSTEM_DESIGN_RESOLVE: "patter:ecosystem:designResolve",
	ECOSYSTEM_HARNESS_GET: "patter:ecosystem:harnessGet",
	ECOSYSTEM_HARNESS_INIT: "patter:ecosystem:harnessInit",
	ECOSYSTEM_HARNESS_TRANSITION: "patter:ecosystem:harnessTransition",
	ECOSYSTEM_HARNESS_EVIDENCE: "patter:ecosystem:harnessEvidence",
	ECOSYSTEM_FLEET_LIST: "patter:ecosystem:fleetList",
	ECOSYSTEM_FLEET_LAUNCH: "patter:ecosystem:fleetLaunch",
	ECOSYSTEM_FLEET_ABORT: "patter:ecosystem:fleetAbort",
	ECOSYSTEM_FLEET_ANNOTATE: "patter:ecosystem:fleetAnnotate",
	ECOSYSTEM_FLEET_REVISION: "patter:ecosystem:fleetRevision",
	ECOSYSTEM_FLEET_VIEW_MODE: "patter:ecosystem:fleetViewMode",
	ECOSYSTEM_FLEET_REVIEW: "patter:ecosystem:fleetReview",
	ECOSYSTEM_OPENUI_ACTION: "patter:ecosystem:openuiAction",
	ECOSYSTEM_DIAGRAM_GENERATE: "patter:ecosystem:diagramGenerate",
	ECOSYSTEM_DIAGRAM_EXPORT: "patter:ecosystem:diagramExport",
	// 6.2.0 trilogy: feature switches + discipline, licenses, editorial diagram intake.
	ECOSYSTEM_FEATURES_GET: "patter:ecosystem:featuresGet",
	ECOSYSTEM_FEATURES_SET: "patter:ecosystem:featuresSet",
	ECOSYSTEM_LICENSES_GET: "patter:ecosystem:licensesGet",
	ECOSYSTEM_DIAGRAM_EDITORIAL: "patter:ecosystem:diagramEditorial",
	ECOSYSTEM_STATE_EVENT: "patter:ecosystem:state",
	// 6.2.1 branch ④: agent watchdog + readiness.
	AGENT_HEALTH_GET: "patter:agent:health:get",
	AGENT_QUICK_CONFIG: "patter:agent:quick-config",
	AGENT_HEALTH_CHANGED: "patter:agent:health-changed",
	// 6.2.1 integration: title, decompose prototype, archive, ui settings.
	TITLE_RENAME: "patter:title:rename",
	TITLE_GET: "patter:title:get",
	TITLE_CHANGED: "patter:title-changed",
	DECOMPOSE_PREVIEW: "patter:decompose:preview",
	DECOMPOSE_COMMIT: "patter:decompose:commit",
	DECOMPOSE_DISCARD: "patter:decompose:discard",
	ARCHIVE_LIST: "patter:archive:list",
	ARCHIVE_RESTORE: "patter:archive:restore",
	ARCHIVE_RUN_AUTO: "patter:archive:run-auto",
	UI_SETTINGS_GET: "patter:ui-settings:get",
	UI_SETTINGS_SET: "patter:ui-settings:set",
};
// D:/反重力/antigravity/scratch/patter/src/preload/index.ts
function pt621PreloadAgentApi() {
  const { ipcRenderer } = require("electron");

  const channels = {
    get: IPC_CHANNELS.AGENT_HEALTH_GET,
    quick: IPC_CHANNELS.AGENT_QUICK_CONFIG,
    changed: IPC_CHANNELS.AGENT_HEALTH_CHANGED
  };

  return {
    healthGet(request = {}) {
      const selection = {};

      if (typeof request?.modelId === "string") {
        selection.modelId = request.modelId;
      }
      if (typeof request?.projectId === "string") {
        selection.projectId = request.projectId;
      }

      return ipcRenderer.invoke(channels.get, selection);
    },

    quickConfig(input) {
      const agentId = typeof input === "string"
        ? input
        : input?.agentId;

      if (
        typeof agentId !== "string" ||
        !agentId ||
        agentId.length > 192
      ) {
        return Promise.reject(new TypeError("Invalid agentId"));
      }

      const request = { agentId };

      if (typeof input?.modelId === "string") {
        request.modelId = input.modelId;
      }

      if (typeof input?.projectId === "string") {
        request.projectId = input.projectId;
      }

      if (input?.autoApply === true) request.autoApply = true;

      return ipcRenderer.invoke(channels.quick, request);
    },

    onHealthChanged(listener) {
      if (typeof listener !== "function") return () => {};

      const wrapped = (_event, payload) => {
        try {
          listener(payload);
        } catch {
          // Renderer observer isolation.
        }
      };

      ipcRenderer.on(channels.changed, wrapped);

      let subscribed = true;

      return () => {
        if (!subscribed) return;
        subscribed = false;
        ipcRenderer.removeListener(channels.changed, wrapped);
      };
    }
  };
}
electron.contextBridge.exposeInMainWorld("patter", {
	agent: pt621PreloadAgentApi(),
	bootstrap: () => electron.ipcRenderer.invoke(IPC_CHANNELS.BOOTSTRAP),
	onStream: (cb) => {
		const handler = (_e, payload) => cb(payload);
		electron.ipcRenderer.on(IPC_CHANNELS.STREAM_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.STREAM_EVENT, handler);
	},
	onGatewayTraffic: (cb) => {
		const handler = (_e, item) => cb(item);
		electron.ipcRenderer.on(IPC_CHANNELS.GATEWAY_TRAFFIC_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.GATEWAY_TRAFFIC_EVENT, handler);
	},
	onRunEvent: (cb) => {
		const handler = (_e, payload) => cb(payload);
		electron.ipcRenderer.on(IPC_CHANNELS.RUN_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.RUN_EVENT, handler);
	},
	onNetworkChanged: (cb) => {
		const handler = (_e, settings) => cb(settings);
		electron.ipcRenderer.on(IPC_CHANNELS.NETWORK_CHANGED_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.NETWORK_CHANGED_EVENT, handler);
	},
	onSkillsChanged: (cb) => {
		const handler = (_e, skills) => cb(skills);
		electron.ipcRenderer.on(IPC_CHANNELS.SKILLS_CHANGED_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.SKILLS_CHANGED_EVENT, handler);
	},
	onUpdateState: (cb) => {
		const handler = (_e, state) => cb(state);
		electron.ipcRenderer.on(IPC_CHANNELS.UPDATE_STATE_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_STATE_EVENT, handler);
	},
	onDesktopAction: (cb) => {
		const handler = (_e, action) => cb(action);
		electron.ipcRenderer.on(IPC_CHANNELS.DESKTOP_ACTION_EVENT, handler);
		return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.DESKTOP_ACTION_EVENT, handler);
	},
	settings: {
		setTheme: (theme) => electron.ipcRenderer.invoke(IPC_CHANNELS.SET_THEME, theme),
		getLayout: () => electron.ipcRenderer.invoke(IPC_CHANNELS.GET_LAYOUT_PREFS),
		setLayout: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.SET_LAYOUT_PREFS, patch)
	},
	inspectAll: () => electron.ipcRenderer.invoke(IPC_CHANNELS.INSPECT_ALL),
	gateway: {
		status: () => electron.ipcRenderer.invoke(IPC_CHANNELS.GATEWAY_STATUS),
		toggle: (enable, port) => electron.ipcRenderer.invoke(IPC_CHANNELS.GATEWAY_TOGGLE, enable, port),
		testMcp: () => electron.ipcRenderer.invoke(IPC_CHANNELS.GATEWAY_TEST_MCP)
	},
	workspace: {
		pickFolder: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK),
		inspect: (rootPath) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_INSPECT, rootPath),
		readFile: (rootPath, relPath) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_READ_FILE, rootPath, relPath)
	},
	chat: {
		listMessages: (conversationId) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_LIST_MESSAGES, conversationId),
		createConversation: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_CREATE_CONV, input),
		updateConversation: (id, patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_UPDATE_CONV, id, patch),
		deleteConversation: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_DELETE_CONV, id),
		exportMarkdown: (conversationId) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_EXPORT_MD, conversationId),
		sendMessage: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_SEND, input),
		approveEnsemble: (convId, msgId) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_APPROVE_ENSEMBLE, convId, msgId),
		abort: (convId) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_ABORT, convId),
		pickArenaWinner: (msgId, side) => electron.ipcRenderer.invoke(IPC_CHANNELS.CHAT_PICK_WINNER, msgId, side)
	},
	sites: {
		add: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_ADD, input),
		update: (id, patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_UPDATE, id, patch),
		delete: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_DELETE, id),
		probe: (siteId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_PROBE, siteId),
		openLoginWindow: (siteId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_OPEN_LOGIN, siteId),
		syncFromSession: (siteId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_SYNC_SESSION, siteId),
		clearSession: (siteId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SITES_CLEAR_SESSION, siteId)
	},
	keys: {
		add: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.KEYS_ADD, input),
		delete: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.KEYS_DELETE, id),
		testModels: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.KEYS_TEST_MODELS, id)
	},
	pricing: {
		addLot: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_ADD_LOT, input),
		deleteLot: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_DELETE_LOT, id),
		upsertGroup: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_UPSERT_GROUP, input),
		deleteGroup: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_DELETE_GROUP, id),
		upsertOfficialPrice: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_UPSERT_OFFICIAL, input),
		applySmartRecipe: () => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_APPLY_RECIPE),
		exportJson: () => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_EXPORT_JSON),
		importJson: (rawJson) => electron.ipcRenderer.invoke(IPC_CHANNELS.PRICING_IMPORT_JSON, rawJson)
	},
	tools: {
		detect: () => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_DETECT),
		previewCodexConfig: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_PREVIEW_CODEX, input),
		applyCodexConfig: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_APPLY_CODEX, input),
		previewAntigravityMcp: (port) => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_PREVIEW_AGY_MCP, port),
		applyAntigravityMcp: (port) => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_APPLY_AGY_MCP, port),
		testAgyCli: () => electron.ipcRenderer.invoke(IPC_CHANNELS.TOOLS_TEST_AGY_CLI)
	},
	agents: {
		upsertRole: (role) => electron.ipcRenderer.invoke(IPC_CHANNELS.AGENTS_UPSERT_ROLE, role),
		deleteRole: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.AGENTS_DELETE_ROLE, id)
	},
	vault: {
		selfTest: (sampleText) => electron.ipcRenderer.invoke(IPC_CHANNELS.VAULT_SELF_TEST, sampleText),
		backupDatabase: () => electron.ipcRenderer.invoke(IPC_CHANNELS.VAULT_BACKUP_DB),
		openDataFolder: () => electron.ipcRenderer.invoke(IPC_CHANNELS.VAULT_OPEN_DATA_FOLDER)
	},
	skills: {
		list: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LIST, filter),
		scan: () => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_SCAN),
		getDetail: (skillId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_GET_DETAIL, skillId),
		setEnabled: (skillId, enabled) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_SET_ENABLED, {
			skillId,
			enabled
		}),
		setTrust: (skillId, trust) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_SET_TRUST, {
			skillId,
			trust
		}),
		match: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_MATCH, input),
		loadResource: (skillId, relativePath) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LOAD_RESOURCE, {
			skillId,
			relativePath
		}),
		openDirectory: (skillId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_OPEN_DIR, skillId),
		listBindings: (roleId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LIST_BINDINGS, roleId),
		setBinding: (skillId, roleId, bindingMode) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_SET_BINDING, {
			skillId,
			roleId,
			bindingMode
		}),
		deleteBinding: (skillId, roleId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLS_DELETE_BINDING, {
			skillId,
			roleId
		})
	},
	enhancer: {
		enhance: (request) => electron.ipcRenderer.invoke(IPC_CHANNELS.ENHANCER_ENHANCE, request),
		markAction: (enhancementId, action) => electron.ipcRenderer.invoke(IPC_CHANNELS.ENHANCER_MARK_ACTION, {
			enhancementId,
			action
		}),
		listHistory: (conversationId, limit) => electron.ipcRenderer.invoke(IPC_CHANNELS.ENHANCER_LIST_HISTORY, conversationId, limit)
	},
	routing: {
		preview: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ROUTING_PREVIEW, input),
		listAttempts: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.ROUTING_LIST_ATTEMPTS, filter)
	},
	runs: {
		start: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_START, input),
		compareOrRegenerate: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_COMPARE_OR_REGENERATE, input),
		get: (runId) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET, runId),
		list: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_LIST, filter),
		cancel: (runId) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_CANCEL, runId),
		addBudget: (runId, additionalNanoCny) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_ADD_BUDGET, {
			runId,
			additionalNanoCny
		}),
		listSteps: (runId) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_LIST_STEPS, runId),
		listEvents: (runId, limit) => electron.ipcRenderer.invoke(IPC_CHANNELS.RUNS_LIST_EVENTS, runId, limit)
	},
	approvals: {
		list: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.APPROVALS_LIST, filter),
		decide: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.APPROVALS_DECIDE, input)
	},
	artifacts: {
		list: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_LIST, filter),
		get: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_GET, id),
		requestExport: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_REQUEST_EXPORT, input)
	},
	network: {
		getSettings: () => electron.ipcRenderer.invoke(IPC_CHANNELS.NETWORK_GET_SETTINGS),
		applyProfile: (profile) => electron.ipcRenderer.invoke(IPC_CHANNELS.NETWORK_APPLY_PROFILE, profile),
		updateOptions: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.NETWORK_UPDATE_OPTIONS, patch),
		testOne: (targetId, overrideProfile) => electron.ipcRenderer.invoke(IPC_CHANNELS.NETWORK_TEST_ONE, {
			targetId,
			overrideProfile
		}),
		testAll: (overrideProfile) => electron.ipcRenderer.invoke(IPC_CHANNELS.NETWORK_TEST_ALL, overrideProfile)
	},
	offers: {
		list: (query) => electron.ipcRenderer.invoke(IPC_CHANNELS.OFFERS_LIST, query),
		listSubscriptions: (siteId) => electron.ipcRenderer.invoke(IPC_CHANNELS.OFFERS_LIST_SUBSCRIPTIONS, siteId),
		addSubscription: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.OFFERS_ADD_SUBSCRIPTION, input),
		deleteSubscription: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.OFFERS_DELETE_SUBSCRIPTION, id)
	},
	experts: { list: () => electron.ipcRenderer.invoke(IPC_CHANNELS.EXPERTS_LIST) },
	skillhub: {
		listSources: () => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_LIST_SOURCES),
		listCatalog: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_LIST_CATALOG, filter),
		syncSource: (sourceId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_SYNC_SOURCE, sourceId),
		search: (query, category) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_SEARCH, {
			query,
			category
		}),
		importFromUrl: (inputUrl) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_IMPORT_URL, inputUrl),
		importFromFolder: () => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_IMPORT_FOLDER),
		install: (catalogId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_INSTALL, catalogId),
		uninstall: (skillId) => electron.ipcRenderer.invoke(IPC_CHANNELS.SKILLHUB_UNINSTALL, skillId)
	},
	connectors: {
		list: () => electron.ipcRenderer.invoke(IPC_CHANNELS.CONNECTORS_LIST),
		addRemote: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.CONNECTORS_ADD_REMOTE, input),
		deleteRemote: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.CONNECTORS_DELETE_REMOTE, id)
	},
	permission: {
		getMode: () => electron.ipcRenderer.invoke(IPC_CHANNELS.PERMISSION_GET_MODE),
		setMode: (mode) => electron.ipcRenderer.invoke(IPC_CHANNELS.PERMISSION_SET_MODE, mode)
	},
	updater: {
		getState: () => electron.ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET_STATE),
		setConfig: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SET_CONFIG, patch),
		checkForUpdates: () => electron.ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
		downloadUpdate: () => electron.ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD),
		quitAndInstall: () => electron.ipcRenderer.invoke(IPC_CHANNELS.UPDATE_QUIT_AND_INSTALL)
	},
	datadir: {
		getInfo: () => electron.ipcRenderer.invoke(IPC_CHANNELS.DATADIR_GET_INFO),
		preflight: (targetDir) => electron.ipcRenderer.invoke(IPC_CHANNELS.DATADIR_PREFLIGHT, { targetDir }),
		migrate: (targetDir) => electron.ipcRenderer.invoke(IPC_CHANNELS.DATADIR_MIGRATE, { targetDir }),
		choose: () => electron.ipcRenderer.invoke(IPC_CHANNELS.DATADIR_CHOOSE),
		open: (which) => electron.ipcRenderer.invoke(IPC_CHANNELS.DATADIR_OPEN, { which }),
		onState: (cb) => {
			const handler = (_e, payload) => cb(payload);
			electron.ipcRenderer.on(IPC_CHANNELS.DATADIR_STATE_EVENT, handler);
			return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.DATADIR_STATE_EVENT, handler);
		}
	},
	onboarding: { complete: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_COMPLETE) },
	memory: {
		list: (projectKey) => electron.ipcRenderer.invoke(IPC_CHANNELS.MEMORY_LIST, projectKey),
		upsert: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.MEMORY_UPSERT, input),
		delete: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, id),
		setEnabled: (id, enabled) => electron.ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SET_ENABLED, {
			id,
			enabled
		})
	},
	attachments: {
		stage: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ATTACHMENT_STAGE, input),
		remove: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.ATTACHMENT_REMOVE, id)
	},
	desktop: {
		getPrefs: () => electron.ipcRenderer.invoke(IPC_CHANNELS.DESKTOP_GET_PREFS),
		setPrefs: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.DESKTOP_SET_PREFS, patch)
	},
	tasks: {
		list: () => electron.ipcRenderer.invoke(IPC_CHANNELS.TASKS_LIST),
		create: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.TASKS_CREATE, input),
		update: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.TASKS_UPDATE, input),
		delete: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.TASKS_DELETE, id),
		dispatch: (taskId) => electron.ipcRenderer.invoke(IPC_CHANNELS.TASKS_DISPATCH, taskId)
	},
	quotaPool: {
		getAnalytics: () => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_POOL_ANALYTICS),
		updateSettings: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_POOL_UPDATE_SETTINGS, patch)
	},
	quotaAssembly: {
		get: (selection) => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_ASSEMBLY_GET, selection),
		apply: (selection) => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_ASSEMBLY_APPLY, selection),
		setPref: (pref) => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_PREF_SET, { pref }),
		summary: () => electron.ipcRenderer.invoke(IPC_CHANNELS.QUOTA_SUMMARY_GET),
		onChanged: (cb) => { const h = (_e, payload) => cb(payload); electron.ipcRenderer.on(IPC_CHANNELS.QUOTA_ASSEMBLY_CHANGED, h); return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.QUOTA_ASSEMBLY_CHANGED, h); }
	},
	title: {
		rename: (payload) => electron.ipcRenderer.invoke(IPC_CHANNELS.TITLE_RENAME, payload),
		get: (payload) => electron.ipcRenderer.invoke(IPC_CHANNELS.TITLE_GET, payload),
		onChanged: (cb) => { const h = (_e, payload) => cb(payload); electron.ipcRenderer.on(IPC_CHANNELS.TITLE_CHANGED, h); return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.TITLE_CHANGED, h); }
	},
	decompose: {
		preview: (payload) => electron.ipcRenderer.invoke(IPC_CHANNELS.DECOMPOSE_PREVIEW, payload),
		commit: (payload) => electron.ipcRenderer.invoke(IPC_CHANNELS.DECOMPOSE_COMMIT, payload),
		discard: (payload) => electron.ipcRenderer.invoke(IPC_CHANNELS.DECOMPOSE_DISCARD, payload)
	},
	archive: {
		list: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_LIST),
		restore: (conversationId) => electron.ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_RESTORE, { conversationId }),
		runAuto: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_RUN_AUTO)
	},
	uiSettings: {
		get: (key) => electron.ipcRenderer.invoke(IPC_CHANNELS.UI_SETTINGS_GET, key ? { key } : {}),
		set: (key, value) => electron.ipcRenderer.invoke(IPC_CHANNELS.UI_SETTINGS_SET, { key, value })
	},
	providers: {
		listTemplates: () => electron.ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_LIST_TEMPLATES),
		applyTemplate: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_APPLY_TEMPLATE, input)
	},
	externalAgents: {
		list: () => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_LIST),
		rescan: () => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_RESCAN),
		setEnabled: (agentId, enabled) => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_SET_ENABLED, {
			agentId,
			enabled
		}),
		setCustomPath: (agentId, customPath) => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_SET_CUSTOM_PATH, {
			agentId,
			customPath
		}),
		pickBinary: (agentId) => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_PICK_BINARY, agentId),
		launchInstall: (agentId) => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_LAUNCH_INSTALL, agentId),
		applyGateway: (agentId) => electron.ipcRenderer.invoke(IPC_CHANNELS.EXT_AGENTS_APPLY_GATEWAY, agentId)
	},
	accounts: {
		list: (filter) => electron.ipcRenderer.invoke(IPC_CHANNELS.ACCOUNTS_LIST, filter),
		add: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ACCOUNTS_ADD, input),
		update: (id, patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.ACCOUNTS_UPDATE, id, patch),
		delete: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.ACCOUNTS_DELETE, id)
	},
	workstation: {
		status: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_STATUS),
		listWorkflows: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_LIST_WORKFLOWS),
		upsertWorkflow: (workflow) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_UPSERT_WORKFLOW, workflow),
		setWorkflowEnabled: (id, enabled) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_SET_WORKFLOW_ENABLED, { id, enabled }),
		deleteWorkflow: (id) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_DELETE_WORKFLOW, id),
		triggerWorkflow: (id, runtimeInput) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_TRIGGER_WORKFLOW, { id, runtimeInput }),
		cancelRun: (runId) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_CANCEL_RUN, runId),
		listRuns: (limitOrWorkflowId) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_LIST_RUNS, limitOrWorkflowId),
		listStepLogs: (runId) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_LIST_STEP_LOGS, runId),
		getGuiPolicy: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_GET_GUI_POLICY),
		updateGuiPolicy: (patch) => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_UPDATE_GUI_POLICY, patch),
		emergencyStop: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_EMERGENCY_STOP),
		resetEmergencyStop: () => electron.ipcRenderer.invoke(IPC_CHANNELS.WORKSTATION_RESET_EMERGENCY_STOP),
		onState: (cb) => {
			const handler = (_e, payload) => cb(payload);
			electron.ipcRenderer.on(IPC_CHANNELS.WORKSTATION_STATE_EVENT, handler);
			return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.WORKSTATION_STATE_EVENT, handler);
		}
	},
	// Stage 6+7 ecosystem: fixed typed API only; the renderer can
	// never specify an IPC channel or method name (audit E-05).
	ecosystem: {
		status: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_STATUS),
		designListPresets: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DESIGN_LIST),
		designSetPreset: (presetId) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DESIGN_SET_PRESET, { presetId }),
		designResolve: (workspaceRoot) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DESIGN_RESOLVE, { workspaceRoot }),
		harnessGet: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_HARNESS_GET),
		harnessInit: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_HARNESS_INIT, input),
		harnessTransition: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_HARNESS_TRANSITION, input),
		harnessEvidence: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_HARNESS_EVIDENCE, input),
		fleetList: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_LIST),
		fleetLaunch: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_LAUNCH, input),
		fleetAbort: (fleetId) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_ABORT, { fleetId }),
		fleetAnnotate: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_ANNOTATE, input),
		fleetRevision: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_REVISION, input),
		fleetViewMode: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_VIEW_MODE, input),
		fleetReview: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FLEET_REVIEW, input),
		openuiAction: (action) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_OPENUI_ACTION, action),
		diagramGenerate: (request) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_GENERATE, request),
		diagramExport: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_EXPORT, input),
		featuresGet: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FEATURES_GET),
		featuresSet: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_FEATURES_SET, input),
		licensesGet: () => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_LICENSES_GET),
		diagramEditorial: (input) => electron.ipcRenderer.invoke(IPC_CHANNELS.ECOSYSTEM_DIAGRAM_EDITORIAL, input),
		onState: (cb) => {
			const handler = (_e, payload) => cb(payload);
			electron.ipcRenderer.on(IPC_CHANNELS.ECOSYSTEM_STATE_EVENT, handler);
			return () => electron.ipcRenderer.removeListener(IPC_CHANNELS.ECOSYSTEM_STATE_EVENT, handler);
		}
	},
	openExternalUrl: (url) => electron.ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url)
});
