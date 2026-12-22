// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/artifactSchemas.ts
let zod = require("zod");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/artifactSchemas.ts
var artifactKindSchema = zod.z.enum([
	"markdown",
	"html",
	"svg",
	"table",
	"diff",
	"text"
]);
var tableColumnSchema = zod.z.object({
	key: zod.z.string().min(1).max(80),
	label: zod.z.string().min(1).max(120),
	align: zod.z.enum([
		"left",
		"right",
		"center"
	]).optional(),
	sortable: zod.z.boolean().optional()
});
zod.z.object({
	columns: zod.z.array(tableColumnSchema).min(1).max(40),
	rows: zod.z.array(zod.z.record(zod.z.string(), zod.z.union([
		zod.z.string(),
		zod.z.number(),
		zod.z.boolean(),
		zod.z.null()
	]))).max(5e3),
	summary: zod.z.string().max(1e3).optional(),
	totalFiles: zod.z.number().int().nonnegative().optional(),
	totalBytes: zod.z.number().nonnegative().optional(),
	inaccessiblePaths: zod.z.array(zod.z.string().max(400)).optional()
});
var artifactListFilterSchema = zod.z.object({
	conversationId: zod.z.string().max(120).optional(),
	runId: zod.z.string().max(120).optional(),
	kind: artifactKindSchema.optional(),
	limit: zod.z.number().int().min(1).max(200).optional()
}).optional();
var artifactExportRequestSchema = zod.z.object({
	artifactId: zod.z.string().min(1).max(120),
	workspacePath: zod.z.string().min(1).max(600),
	targetRelativePath: zod.z.string().min(1).max(240),
	format: zod.z.enum([
		"default",
		"csv",
		"markdown",
		"json",
		"html",
		"svg",
		"text"
	]).default("default"),
	runId: zod.z.string().max(120).nullable().optional(),
	stepId: zod.z.string().max(120).nullable().optional()
});
module.exports = { artifactKindSchema, tableColumnSchema, artifactListFilterSchema, artifactExportRequestSchema };
