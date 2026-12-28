// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/enhancerSchemas.ts
let zod = require("zod");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/enhancerSchemas.ts
var enhancementStyleSchema = zod.z.enum([
	"clarify",
	"structured",
	"creative",
	"professional"
]);
var executionModeSchema = zod.z.enum([
	"answer",
	"execute",
	"ensemble",
	"arena"
]);
var workSceneSchema = zod.z.enum(["office", "development"]);
var enhanceRequestSchema = zod.z.object({
	requestId: zod.z.string().min(1).max(120),
	conversationId: zod.z.string().min(1).max(120),
	revision: zod.z.number().int().nonnegative(),
	style: enhancementStyleSchema,
	text: zod.z.string().min(1).max(12e3),
	selection: zod.z.object({
		start: zod.z.number().int().nonnegative(),
		end: zod.z.number().int().nonnegative(),
		selectedText: zod.z.string().max(8e3)
	}).nullable().optional(),
	scene: workSceneSchema.default("office"),
	currentMode: executionModeSchema.default("execute"),
	availableSkillSummaries: zod.z.array(zod.z.object({
		skillId: zod.z.string().min(1).max(240),
		name: zod.z.string().min(1).max(120),
		displayName: zod.z.string().min(1).max(120),
		description: zod.z.string().max(400)
	})).max(20).optional(),
	allowPaidOverride: zod.z.boolean().optional(),
	overrideSiteId: zod.z.string().max(120).nullable().optional(),
	overrideModel: zod.z.string().max(120).nullable().optional()
});
/**
* 严格校验模型返回的提示词增强 JSON，禁止任意额外结构污染前端。
*/
var enhancerModelOutputSchema = zod.z.object({
	enhancedText: zod.z.string().min(1).max(16e3),
	summary: zod.z.string().min(1).max(600),
	suggestedSkillIds: zod.z.array(zod.z.string().max(240)).max(5).default([]),
	suggestedMode: executionModeSchema.default("execute"),
	assumptions: zod.z.array(zod.z.string().max(300)).max(8).default([]),
	warnings: zod.z.array(zod.z.string().max(300)).max(8).default([])
});
var enhancerMarkActionSchema = zod.z.object({
	enhancementId: zod.z.string().min(1).max(120),
	action: zod.z.enum([
		"applied",
		"discarded",
		"undone"
	])
});
zod.z.enum([
	"builtin",
	"global",
	"github",
	"workspace"
]);
zod.z.enum([
	"builtin",
	"unreviewed",
	"trusted",
	"changed",
	"blocked"
]);
var skillBindingModeSchema = zod.z.enum([
	"preferred",
	"automatic",
	"required"
]);
var skillFrontMatterSchema = zod.z.object({
	name: zod.z.string().min(1).max(120).optional(),
	displayName: zod.z.string().min(1).max(120).optional(),
	display_name: zod.z.string().min(1).max(120).optional(),
	description: zod.z.string().max(2e3).optional(),
	version: zod.z.union([zod.z.string(), zod.z.number()]).optional(),
	tags: zod.z.array(zod.z.string().max(60)).optional(),
	allowedTools: zod.z.array(zod.z.string().max(80)).optional(),
	allowed_tools: zod.z.array(zod.z.string().max(80)).optional()
});
var skillSetEnabledSchema = zod.z.object({
	skillId: zod.z.string().min(1).max(240),
	enabled: zod.z.boolean()
});
var skillSetTrustSchema = zod.z.object({
	skillId: zod.z.string().min(1).max(240),
	trust: zod.z.enum([
		"trusted",
		"blocked",
		"unreviewed"
	])
});
var skillMatchSchema = zod.z.object({
	query: zod.z.string().max(1e3).default(""),
	scene: zod.z.enum(["office", "development"]).optional(),
	roleId: zod.z.string().max(120).nullable().optional(),
	limit: zod.z.number().int().min(1).max(10).default(5)
});
var skillLoadResourceSchema = zod.z.object({
	skillId: zod.z.string().min(1).max(240),
	relativePath: zod.z.string().min(1).max(400)
});
var skillSetBindingSchema = zod.z.object({
	skillId: zod.z.string().min(1).max(240),
	roleId: zod.z.string().min(1).max(120),
	bindingMode: skillBindingModeSchema
});
var skillDeleteBindingSchema = zod.z.object({
	skillId: zod.z.string().min(1).max(240),
	roleId: zod.z.string().min(1).max(120)
});
module.exports = { enhancementStyleSchema, executionModeSchema, workSceneSchema, enhanceRequestSchema, enhancerModelOutputSchema, enhancerMarkActionSchema, skillBindingModeSchema, skillFrontMatterSchema, skillSetEnabledSchema, skillSetTrustSchema, skillMatchSchema, skillLoadResourceSchema, skillSetBindingSchema, skillDeleteBindingSchema };
