// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/p3Schemas.ts
let zod = require("zod");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/p3Schemas.ts
var proxyProfileSchema = zod.z.discriminatedUnion("kind", [
	zod.z.object({ kind: zod.z.literal("direct") }),
	zod.z.object({ kind: zod.z.literal("system") }),
	zod.z.object({
		kind: zod.z.enum([
			"http",
			"https",
			"socks5"
		]),
		host: zod.z.string().min(1).max(255),
		port: zod.z.number().int().min(1).max(65535),
		bypassLocal: zod.z.boolean().optional()
	})
]);
var networkOptionsPatchSchema = zod.z.object({
	connectTimeoutMs: zod.z.number().int().min(2e3).max(6e4).optional(),
	requestTimeoutMs: zod.z.number().int().min(5e3).max(3e5).optional(),
	allowNetworkTools: zod.z.boolean().optional(),
	searchProvider: zod.z.enum([
		"builtin_duckduckgo",
		"brave",
		"tavily",
		"custom"
	]).optional(),
	githubTokenPlain: zod.z.string().max(400).nullable().optional(),
	searchApiKeyPlain: zod.z.string().max(400).nullable().optional()
});
var networkTestOneSchema = zod.z.object({
	targetId: zod.z.string().min(1).max(120),
	overrideProfile: proxyProfileSchema.optional()
});
var addSubscriptionSchema = zod.z.object({
	siteId: zod.z.string().min(1).max(120),
	planName: zod.z.string().min(1).max(120),
	status: zod.z.enum([
		"active",
		"expired",
		"exhausted",
		"unknown"
	]).optional(),
	quotaUsd: zod.z.number().nonnegative().nullable().optional(),
	remainingUsd: zod.z.number().nonnegative().nullable().optional(),
	expiresAt: zod.z.string().max(64).nullable().optional()
});
var skillCategorySchema = zod.z.enum([
	"all",
	"office",
	"development",
	"design",
	"writing",
	"research"
]);
var skillHubFilterSchema = zod.z.object({
	category: skillCategorySchema.optional(),
	query: zod.z.string().max(200).optional(),
	sourceId: zod.z.string().max(120).optional()
}).optional();
var skillHubSearchSchema = zod.z.object({
	query: zod.z.string().max(200).default(""),
	category: skillCategorySchema.optional()
});
var addRemoteConnectorSchema = zod.z.object({
	displayName: zod.z.string().min(1).max(80),
	endpointUrl: zod.z.string().url().max(400),
	protocol: zod.z.enum([
		"openai",
		"anthropic",
		"mcp"
	]),
	secretPlain: zod.z.string().max(400).nullable().optional(),
	notes: zod.z.string().max(400).optional()
});
var permissionModeV3Schema = zod.z.enum([
	"ask",
	"workspace_auto",
	"full_access"
]);
var memoryUpsertSchema = zod.z.object({
	id: zod.z.string().max(80).optional(),
	projectKey: zod.z.string().min(1).max(400).default("global"),
	title: zod.z.string().min(1).max(80),
	content: zod.z.string().min(1).max(600),
	priority: zod.z.number().int().min(1).max(100).optional(),
	sourceMessageId: zod.z.string().max(120).nullable().optional()
});
var memorySetEnabledSchema = zod.z.object({
	id: zod.z.string().min(1).max(80),
	enabled: zod.z.boolean()
});
var stageAttachmentSchema = zod.z.object({
	fileName: zod.z.string().min(1).max(200),
	mimeType: zod.z.string().min(1).max(100),
	base64Data: zod.z.string().min(4).max(15e6),
	width: zod.z.number().int().positive().max(16384).nullable().optional(),
	height: zod.z.number().int().positive().max(16384).nullable().optional()
});
var desktopPrefsPatchSchema = zod.z.object({
	globalShortcut: zod.z.string().max(64).optional(),
	closeToTray: zod.z.boolean().optional()
});
var compareOrRegenerateSchema = zod.z.object({
	conversationId: zod.z.string().min(1).max(120),
	sourceMessageId: zod.z.string().min(1).max(120),
	routeOfferId: zod.z.string().max(260).nullable().optional(),
	mode: zod.z.enum([
		"regenerate",
		"review",
		"compare"
	]),
	workspacePath: zod.z.string().max(600).nullable().optional()
});
module.exports = { proxyProfileSchema, networkOptionsPatchSchema, networkTestOneSchema, addSubscriptionSchema, skillCategorySchema, skillHubFilterSchema, skillHubSearchSchema, addRemoteConnectorSchema, permissionModeV3Schema, memoryUpsertSchema, memorySetEnabledSchema, stageAttachmentSchema, desktopPrefsPatchSchema, compareOrRegenerateSchema };
