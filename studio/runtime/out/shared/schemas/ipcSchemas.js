// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/shared/schemas/ipcSchemas.ts
let zod = require("zod");
const { enhancementStyleSchema, workSceneSchema } = require("./enhancerSchemas.js");
// D:/反重力/antigravity/scratch/patter/src/shared/schemas/ipcSchemas.ts
var layoutPrefsSchema = zod.z.object({
	sidebarOpen: zod.z.boolean().optional(),
	inspectorOpen: zod.z.boolean().optional(),
	inspectorWidth: zod.z.number().int().min(280).max(620).optional(),
	scene: workSceneSchema.optional(),
	lastEnhancementStyle: enhancementStyleSchema.optional()
});
module.exports = { layoutPrefsSchema };
