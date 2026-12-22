// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agent/toolPolicy.ts
// D:/反重力/antigravity/scratch/patter/src/main/services/agent/toolPolicy.ts
var DEFAULT_TOOL_LIMITS = {
	maxModelTurns: 8,
	maxToolCalls: 24,
	maxDuplicateCalls: 3,
	defaultToolTimeoutMs: 3e4,
	maxListEntries: 500,
	maxReadBytes: 65536
};
function checkToolAllowed(tool, ctx) {
	if (tool.requiresWorkspace && !ctx.workspacePath) return {
		ok: false,
		reason: `工具 ${tool.name} 需要先挂载一个已授权的本地工作区目录`
	};
	if (ctx.allowedTools && ctx.allowedTools.length > 0 && !ctx.allowedTools.includes(tool.name)) return {
		ok: false,
		reason: `工具 ${tool.name} 不在当前任务白名单内`
	};
	return { ok: true };
}
module.exports = { DEFAULT_TOOL_LIMITS, checkToolAllowed };
