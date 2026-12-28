// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/toolSchemas.ts
let zod = require("zod");
const { artifactKindSchema } = require("./artifactSchemas.js");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/toolSchemas.ts
var workspaceListInputSchema = zod.z.object({
	relativeDir: zod.z.string().max(400).default(""),
	maxDepth: zod.z.number().int().min(0).max(5).default(3),
	maxEntries: zod.z.number().int().min(1).max(500).default(250),
	includeHidden: zod.z.boolean().default(false)
});
var workspaceStatInputSchema = zod.z.object({ relativePath: zod.z.string().min(1).max(400) });
var workspaceReadTextInputSchema = zod.z.object({
	relativePath: zod.z.string().min(1).max(400),
	maxBytes: zod.z.number().int().min(256).max(65536).default(16384)
});
var workspaceGitSummaryInputSchema = zod.z.object({});
var artifactCreateToolInputSchema = zod.z.object({
	kind: artifactKindSchema,
	title: zod.z.string().min(1).max(200),
	description: zod.z.string().max(600).default(""),
	contentText: zod.z.string().max(5e5).nullable().optional(),
	contentJson: zod.z.record(zod.z.string(), zod.z.unknown()).nullable().optional()
});
var artifactExportToolInputSchema = zod.z.object({
	artifactId: zod.z.string().min(1).max(120),
	targetRelativePath: zod.z.string().min(1).max(240),
	format: zod.z.enum([
		"default",
		"csv",
		"markdown",
		"json",
		"html",
		"svg",
		"text"
	]).default("default")
});
module.exports = { workspaceListInputSchema, workspaceStatInputSchema, workspaceReadTextInputSchema, workspaceGitSummaryInputSchema, artifactCreateToolInputSchema, artifactExportToolInputSchema };
