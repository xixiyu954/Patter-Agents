// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/runSchemas.ts
let zod = require("zod");
const { executionModeSchema, workSceneSchema } = require("./enhancerSchemas.js");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/runSchemas.ts
var executorKindSchema = zod.z.enum([
	"patter",
	"antigravity",
	"codex"
]);
var routingStrategySchema = zod.z.enum([
	"economy",
	"balanced",
	"quality",
	"manual"
]);
var routingPurposeSchema = zod.z.enum([
	"chat",
	"enhance",
	"agent",
	"ensemble",
	"arena",
	"summary"
]);
var startRunSchema = zod.z.object({
	conversationId: zod.z.string().min(1).max(120),
	prompt: zod.z.string().min(1).max(24e3),
	draftRevision: zod.z.number().int().nonnegative().default(0),
	scene: workSceneSchema.default("office"),
	mode: executionModeSchema.default("execute"),
	executor: executorKindSchema.default("patter"),
	workspacePath: zod.z.string().max(600).nullable().default(null),
	skillIds: zod.z.array(zod.z.string().max(240)).max(8).default([]),
	roleId: zod.z.string().max(120).nullable().optional(),
	teamId: zod.z.string().max(120).nullable().optional(),
	expertId: zod.z.string().max(120).nullable().optional(),
	routeOfferId: zod.z.string().max(260).nullable().optional(),
	permissionModeV3: zod.z.enum([
		"ask",
		"workspace_auto",
		"full_access"
	]).optional(),
	attachedFiles: zod.z.array(zod.z.object({
		relPath: zod.z.string().min(1).max(400),
		content: zod.z.string().max(1e5)
	})).max(12).optional(),
	attachmentIds: zod.z.array(zod.z.string().min(1).max(80)).max(6).optional(),
	projectKey: zod.z.string().max(400).nullable().optional(),
	compareMode: zod.z.enum([
		"regenerate",
		"review",
		"compare"
	]).nullable().optional(),
	compareSourceMessageId: zod.z.string().max(120).nullable().optional(),
	routingStrategy: routingStrategySchema.default("economy"),
	preferredSiteId: zod.z.string().max(120).nullable().optional(),
	preferredModel: zod.z.string().max(120).nullable().optional(),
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
	boardTaskId: zod.z.string().max(120).nullable().optional(),
	budgetNanoCny: zod.z.string().regex(/^\d+$/).nullable().optional(),
	maxModelTurns: zod.z.number().int().min(1).max(16).optional(),
	maxToolCalls: zod.z.number().int().min(1).max(48).optional()
});
var addBudgetSchema = zod.z.object({
	runId: zod.z.string().min(1).max(120),
	additionalNanoCny: zod.z.string().regex(/^\d+$/)
});
var approvalDecideSchema = zod.z.object({
	approvalId: zod.z.string().min(1).max(120),
	decision: zod.z.enum(["approve", "reject"]),
	reason: zod.z.string().max(500).optional()
});
var routingPreviewSchema = zod.z.object({
	purpose: routingPurposeSchema.default("agent"),
	strategy: routingStrategySchema.default("economy"),
	estimatedInputTokens: zod.z.number().int().nonnegative().max(2e6).default(1200),
	estimatedOutputTokens: zod.z.number().int().nonnegative().max(2e5).default(800),
	requireTools: zod.z.boolean().optional(),
	maxGroupMultiplier: zod.z.number().positive().max(100).optional(),
	manualSiteId: zod.z.string().max(120).nullable().optional(),
	manualModelId: zod.z.string().max(120).nullable().optional()
});
module.exports = { executorKindSchema, routingStrategySchema, routingPurposeSchema, startRunSchema, addBudgetSchema, approvalDecideSchema, routingPreviewSchema };
