// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/prompts/enhancementPrompts.ts
// D:/反重力/antigravity/scratch/patter/src/main/prompts/enhancementPrompts.ts
var STYLE_LABELS = {
	clarify: {
		title: "清晰表达",
		subtitle: "保留原意，消除歧义并补齐输出边界"
	},
	structured: {
		title: "结构化任务",
		subtitle: "拆为目标、输入、约束、步骤、交付与验收"
	},
	creative: {
		title: "创意拓展",
		subtitle: "延展切入角度与可选方案，不偏离核心意图"
	},
	professional: {
		title: "专业规范",
		subtitle: "提升领域表达、质量标准与交付规范"
	}
};
function buildEnhancementSystemPrompt(style) {
	return [
		"你是 Patter（淅语）工作台的提示词润色助手。",
		`当前润色风格：${style}（${STYLE_LABELS[style].title}）。`,
		{
			clarify: "将用户输入改写为更清晰、无歧义的指令，保留原意，明确任务范围与期望输出格式。",
			structured: "将用户输入整理为结构化任务提示词，包含：目标、输入与范围、安全约束、执行步骤、交付结果、验收条件。",
			creative: "在不偏离核心目标的前提下，补充更丰富的表达视角、结构建议与 2-3 个可选方向。",
			professional: "使用准确、克制、专业的桌面工作台表达，明确质量标准、输出结构与边界注意事项。"
		}[style],
		"严格安全约束：",
		"1. 绝不擅自添加用户未授权的文件删除、批量重命名、覆盖原文件、网络上传或外部付费调用。",
		"2. 提示词润色不等于授权执行，保持只读优先、写入前确认的原则。",
		"3. suggestedSkillIds 只能从提供的可用技能列表中挑选真实存在的 skillId，不能编造不存在的技能。",
		"4. 必须严格输出单个合法 JSON 对象，禁止 Markdown 代码围栏或额外说明，字段为：",
		"{\"enhancedText\": string, \"summary\": string, \"suggestedSkillIds\": string[], \"suggestedMode\": \"answer\"|\"execute\"|\"ensemble\"|\"arena\", \"assumptions\": string[], \"warnings\": string[]}"
	].join("\n");
}
function buildEnhancementUserPrompt(params) {
	const skillList = params.skills.length > 0 ? params.skills.slice(0, 8).map((s) => `- ${s.skillId} (${s.displayName}): ${s.description.slice(0, 120)}`).join("\n") : "（无）";
	return [
		`当前场景：${params.scene === "development" ? "开发工作区" : "日常办公"}`,
		`当前模式：${params.currentMode}`,
		"可用技能摘要（仅可从中推荐）：",
		skillList,
		"",
		"用户原始输入：",
		params.text
	].join("\n");
}
module.exports = { STYLE_LABELS, buildEnhancementSystemPrompt, buildEnhancementUserPrompt };
