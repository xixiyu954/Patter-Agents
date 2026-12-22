// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/promptEnhancerService.ts
let diff = require("diff");
const { enhanceRequestSchema, enhancerModelOutputSchema } = require("../../shared/schemas/enhancerSchemas.js");
const { STYLE_LABELS, buildEnhancementSystemPrompt, buildEnhancementUserPrompt } = require("../prompts/enhancementPrompts.js");
// Stage 1+2 (PR-11): adaptive enhancer parsing/anchor checks (flagged).
const adaptiveEnhancer = require("../../stage12/main/services/adaptivePromptEnhancer.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/promptEnhancerService.ts
function computePromptDiff(originalText, enhancedText) {
	return (0, diff.diffLines)(originalText, enhancedText).map((p) => ({
		type: p.added ? "added" : p.removed ? "removed" : "equal",
		value: p.value
	}));
}
function estimateTokens(text) {
	return Math.max(16, Math.ceil(text.length * .65));
}
function detectFolderIntent(text) {
	return /(整理|理一下|梳理|归类|清点).*(文件夹|目录|folder|dir)|(文件夹|目录).*(整理|理一下|梳理|归类|清单)/i.test(text);
}
function detectDocumentIntent(text) {
	return /(提炼|总结|摘要|归纳).*(文档|文章|纪要|报告|会议|内容)/i.test(text);
}
function detectProjectIntent(text) {
	return /(项目概览|了解.*项目|代码结构|技术栈|目录职责|仓库说明|readme)/i.test(text);
}
function recommendLocalSkills(text, available) {
	const validIds = new Set(available.map((s) => s.skillId));
	const pick = (id) => validIds.has(id) ? [id] : [];
	if (detectFolderIntent(text)) {
		const match = available.find((s) => s.name === "patter-folder-review");
		return {
			skillIds: match ? [match.skillId] : pick("builtin:patter-folder-review"),
			mode: "execute"
		};
	}
	if (detectProjectIntent(text)) {
		const match = available.find((s) => s.name === "patter-project-overview");
		return {
			skillIds: match ? [match.skillId] : pick("builtin:patter-project-overview"),
			mode: "execute"
		};
	}
	if (detectDocumentIntent(text)) {
		const match = available.find((s) => s.name === "patter-document-summary");
		return {
			skillIds: match ? [match.skillId] : pick("builtin:patter-document-summary"),
			mode: "execute"
		};
	}
	return {
		skillIds: [],
		mode: "answer"
	};
}
/**
* 确定性的本地模板润色（明确标记 source = 'local_template'，绝不冒充模型生成）。
* 覆盖四种真实可用的风格，同时严格遵守只读优先、不得添加未授权删除/覆盖的规则。
*/
function buildLocalTemplateEnhancement(params) {
	const clean = params.text.trim();
	const isFolder = detectFolderIntent(clean);
	const isDoc = detectDocumentIntent(clean);
	const isProj = detectProjectIntent(clean);
	const rec = recommendLocalSkills(clean, params.availableSkills);
	const sceneLabel = params.scene === "development" ? "开发工作区" : "日常办公";
	const domainDeliverable = isFolder ? "结构化文件分类清单（表格成果）与简明整理建议报告（Markdown 成果）" : isProj ? "项目技术栈说明、核心目录职责表与启动检查建议" : isDoc ? "核心摘要、关键要点、待办行动项与原文依据标注" : "条理清晰、可直接使用的结构化结果";
	const safetyRule = isFolder ? "仅以只读方式扫描已授权目录元数据，默认绝不移动、重命名、覆写或删除任何原始文件；如需保存清单文件，必须先弹出审批确认。" : "严格限定在已授权工作区与用户提供文本范围内处理，不虚构未读取文件内容，任何写入操作均需先经审批确认。";
	let enhancedText = clean;
	let summary = "";
	if (params.style === "clarify") {
		enhancedText = [
			`请帮我完成以下${sceneLabel}任务：${clean}`,
			"",
			`输出要求：请给出${domainDeliverable}，结论紧扣真实数据与可核验依据。`,
			`边界约束：${safetyRule}`
		].join("\n");
		summary = "本地清晰化模板：保留原始意图，补充了明确的交付格式与只读安全边界。";
	} else if (params.style === "structured") {
		enhancedText = [
			`【目标】${clean}`,
			`【输入与范围】当前已挂载工作区或显式附带的上下文（场景：${sceneLabel}）。`,
			`【安全约束】${safetyRule}`,
			"【执行步骤】",
			isFolder ? "1. 读取已授权目录的层级结构、文件类型、大小与数量统计；\n2. 识别现有分类、重复或待归档项，并标明无法访问的条目；\n3. 生成结构化整理清单（表格）与可读说明报告。" : "1. 梳理输入信息与关键事实；\n2. 按重要程度归纳核心结论与可执行建议；\n3. 输出便于审阅和保存的结构化成果。",
			`【交付结果】${domainDeliverable}。`,
			"【验收条件】所有统计与建议均来自真实读取结果，原始文件保持零改动。"
		].join("\n");
		summary = "本地结构化模板：按「目标 / 输入 / 约束 / 步骤 / 交付 / 验收」六段式重组了自然语言需求。";
	} else if (params.style === "creative") {
		enhancedText = [
			`围绕核心需求「${clean}」，请从以下三个角度给出更丰富、可落地的方案建议：`,
			"1. 极简高效方案：最少改动、立即可用的整理或表达方式；",
			"2. 长期复用方案：兼顾命名规范、分类演进与团队协作的标准结构；",
			"3. 亮点优化建议：指出当前容易忽略的痛点或可视化展示方式。",
			"",
			`交付预期：${domainDeliverable}。`,
			`安全前提：${safetyRule}`
		].join("\n");
		summary = "本地创意拓展模板：在不偏离原意的基础上补充了多视角对比方案与落地建议。";
	} else {
		enhancedText = [
			`任务指令（${sceneLabel} · 专业交付规范）：`,
			`请针对「${clean}」输出专业、客观、可复核的交付成果。`,
			"",
			"质量标准：",
			"- 事实准确：严格依据已读取的真实元数据或文档内容，不编造未核实信息；",
			`- 结构完整：交付${domainDeliverable}，包含清晰的分类依据与优先级说明；`,
			`- 合规边界：${safetyRule}`
		].join("\n");
		summary = "本地专业规范模板：强化了事实准确性、结构化交付标准与合规操作约束。";
	}
	const assumptions = [];
	if (isFolder) assumptions.push("默认针对当前已挂载的工作区目录执行只读盘点");
	if (params.scene === "development") assumptions.push("默认排除 node_modules、.git 与敏感配置文件");
	return {
		enhancedText,
		summary,
		suggestedSkillIds: rec.skillIds,
		suggestedMode: rec.mode === "execute" ? "execute" : params.currentMode,
		assumptions,
		warnings: ["当前未启用 <= 0.2x 低成本在线通道，本次由本地模板引擎离线生成（0 费用）。"]
	};
}
var PatterPromptEnhancerService = class {
	db;
	router;
	settlement;
	skills;
	fetchImpl;
	flags = disabledFeatureFlags();
	constructor(db, router, settlement, skills, fetchImpl) {
		this.db = db;
		this.router = router;
		this.settlement = settlement;
		this.skills = skills;
		this.fetchImpl = fetchImpl ?? fetch;
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	async enhance(rawRequest, signal) {
		const req = enhanceRequestSchema.parse(rawRequest);
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		const matchedSkills = req.availableSkillSummaries && req.availableSkillSummaries.length > 0 ? req.availableSkillSummaries : this.skills.matchSkills({
			query: req.text,
			scene: req.scene,
			limit: 5
		}).map((s) => ({
			skillId: s.skillId,
			name: s.name,
			displayName: s.displayName,
			description: s.description
		}));
		const validSkillIds = new Set(this.skills.listIndex({ enabledOnly: true }).map((s) => s.skillId));
		const inputText = req.selection?.selectedText?.trim() ? req.selection.selectedText : req.text;
		const estInputTokens = estimateTokens(inputText) + 280;
		const estOutputTokens = Math.min(900, Math.max(240, estimateTokens(inputText) * 2));
		const criteria = this.flags.isEnabled("adaptiveEnhancer") ? adaptiveEnhancer.buildEnhancerRouteCriteria({
			allowPaidOverride: req.allowPaidOverride,
			overrideSiteId: req.overrideSiteId,
			overrideModel: req.overrideModel,
			estInputTokens,
			estOutputTokens
		}) : null;
		const decision = this.router.selectRoute({
			purpose: "enhance",
			strategy: criteria?.strategy ?? (req.allowPaidOverride ? "manual" : "economy"),
			estimatedInputTokens: criteria?.estimatedInputTokens ?? estInputTokens,
			estimatedOutputTokens: criteria?.estimatedOutputTokens ?? estOutputTokens,
			maxGroupMultiplier: req.allowPaidOverride ? void 0 : .2,
			manualSiteId: criteria?.manualSiteId ?? (req.allowPaidOverride ? req.overrideSiteId : void 0),
			manualModelId: criteria?.manualModelId ?? (req.allowPaidOverride ? req.overrideModel : void 0)
		});
		if (decision.selected && !decision.fallbackToLocal) {
			const cand = decision.selected;
			const plainKey = cand.accountId ? this.db.v5.getAccountSecretPlain(cand.accountId) : this.db.getApiKeyPlain(cand.keyId)?.plainKey;
			if (plainKey) {
				const attempt = this.db.v2.insertRoutingAttempt({
					purpose: "enhance",
					attemptNo: 1,
					siteId: cand.siteId,
					groupId: cand.groupId,
					modelId: cand.modelId,
					groupMultiplier: cand.groupMultiplier,
					estimatedInputTokens: estInputTokens,
					estimatedOutputTokens: estOutputTokens,
					estimatedNanoCny: cand.estimatedNanoCny,
					reservedNanoCny: cand.estimatedNanoCny,
					pricingSnapshot: cand.pricingSnapshot,
					status: "running"
				});
				const startMs = Date.now();
				try {
					const timeoutCtrl = new AbortController();
					const timer = setTimeout(() => timeoutCtrl.abort(), 2e4);
					const onExternalAbort = () => timeoutCtrl.abort();
					signal?.addEventListener("abort", onExternalAbort, { once: true });
					let response;
					try {
						response = await this.fetchImpl(`${cand.openaiBase}/chat/completions`, {
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								Authorization: `Bearer ${plainKey}`
							},
							body: JSON.stringify({
								model: cand.modelId,
								temperature: req.style === "creative" ? .65 : .2,
								max_tokens: 900,
								response_format: { type: "json_object" },
								messages: [{
									role: "system",
									content: buildEnhancementSystemPrompt(req.style)
								}, {
									role: "user",
									content: buildEnhancementUserPrompt({
										text: inputText,
										scene: req.scene,
										currentMode: req.currentMode,
										skills: matchedSkills
									})
								}]
							}),
							signal: timeoutCtrl.signal
						});
					} finally {
						clearTimeout(timer);
						signal?.removeEventListener("abort", onExternalAbort);
					}
					if (!response.ok) throw new Error(`UPSTREAM_HTTP_${response.status}`);
					const rawJson = await response.json();
					const cleanedJsonText = (rawJson.choices?.[0]?.message?.content?.trim() ?? "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
					let validated;
					try {
						validated = enhancerModelOutputSchema.parse(JSON.parse(cleanedJsonText));
					} catch (parseErr) {
						if (!this.flags.isEnabled("adaptiveEnhancer")) throw parseErr;
						const adaptive = adaptiveEnhancer.parseEnhancedPromptResponse(cleanedJsonText);
						if (!adaptive.enhancedPrompt) throw parseErr;
						validated = enhancerModelOutputSchema.parse({
							enhancedText: adaptive.enhancedPrompt,
							summary: (adaptive.rationale || "自适应解析增强结果").slice(0, 600),
							suggestedSkillIds: [],
							suggestedMode: "answer",
							assumptions: [],
							warnings: ["模型未按 JSON 协议返回，已用自适应解析提取增强文本"]
						});
					}
					if (this.flags.isEnabled("adaptiveEnhancer")) {
						const anchorReport = adaptiveEnhancer.verifyAnchorPreservation(inputText, validated.enhancedText);
						if (!anchorReport.preserved) {
							validated = {
								...validated,
								enhancedText: inputText,
								warnings: [...(validated.warnings || []), `增强结果丢失关键锚点（${anchorReport.missingAnchors.join("、")}），已回退原文`]
							};
						}
					}
					const filteredSkillIds = Array.from(new Set(validated.suggestedSkillIds.filter((id) => validSkillIds.has(id))));
					const inputTokens = typeof rawJson.usage?.prompt_tokens === "number" ? rawJson.usage.prompt_tokens : null;
					const outputTokens = typeof rawJson.usage?.completion_tokens === "number" ? rawJson.usage.completion_tokens : null;
					const settledAttempt = this.settlement.settleAttempt({
						attemptId: attempt.id,
						inputTokens,
						outputTokens,
						pricingSnapshot: cand.pricingSnapshot,
						status: "succeeded",
						latencyMs: Date.now() - startMs,
						recordUsageLog: true
					});
					const saved = this.db.v2.insertEnhancement({
						conversationId: req.conversationId,
						draftRevision: req.revision,
						style: req.style,
						originalText: inputText,
						enhancedText: validated.enhancedText,
						suggestedSkillIds: filteredSkillIds,
						suggestedMode: validated.suggestedMode,
						source: "model",
						siteId: cand.siteId,
						modelId: cand.modelId,
						estimatedNanoCny: cand.estimatedNanoCny,
						settledNanoCny: settledAttempt.settledNanoCny,
						status: "generated"
					});
					this.db.v2.updateRoutingAttempt(attempt.id, { status: "succeeded" });
					return {
						enhancementId: saved.id,
						requestId: req.requestId,
						conversationId: req.conversationId,
						revision: req.revision,
						style: req.style,
						originalText: inputText,
						enhancedText: validated.enhancedText,
						summary: validated.summary,
						suggestedSkillIds: filteredSkillIds,
						suggestedMode: validated.suggestedMode,
						assumptions: validated.assumptions,
						warnings: settledAttempt.settledNanoCny === null ? [...validated.warnings, "上游未返回完整用量，本次费用显示为待确认"] : validated.warnings,
						source: "model",
						routeLabel: `${cand.siteName} · ${cand.groupName} (${cand.groupMultiplier}x) · ${cand.modelId}`,
						siteId: cand.siteId,
						modelId: cand.modelId,
						groupMultiplier: cand.groupMultiplier,
						estimatedNanoCny: cand.estimatedNanoCny,
						settledNanoCny: settledAttempt.settledNanoCny,
						diffLines: computePromptDiff(inputText, validated.enhancedText),
						createdAt: saved.createdAt
					};
				} catch (err) {
					const code = err instanceof Error ? err.name || "ENHANCE_FAILED" : "ENHANCE_FAILED";
					const msg = err instanceof Error ? err.message : String(err);
					this.settlement.settleAttempt({
						attemptId: attempt.id,
						inputTokens: null,
						outputTokens: null,
						pricingSnapshot: cand.pricingSnapshot,
						status: "fallback",
						fallbackReason: `在线增强通道异常，已回退本地模板 (${msg.slice(0, 120)})`,
						errorCode: code
					});
					if (signal?.aborted) throw new Error("ENHANCE_ABORTED");
					const fallback = buildLocalTemplateEnhancement({
						text: inputText,
						style: req.style,
						scene: req.scene,
						currentMode: req.currentMode,
						availableSkills: matchedSkills
					});
					fallback.warnings = [`低成本在线通道调用失败（${msg.slice(0, 100)}），已自动安全降级为本地「${STYLE_LABELS[req.style].title}」模板，原草稿未受影响。`];
					const saved = this.db.v2.insertEnhancement({
						conversationId: req.conversationId,
						draftRevision: req.revision,
						style: req.style,
						originalText: inputText,
						enhancedText: fallback.enhancedText,
						suggestedSkillIds: fallback.suggestedSkillIds.filter((id) => validSkillIds.has(id)),
						suggestedMode: fallback.suggestedMode,
						source: "local_template",
						siteId: null,
						modelId: "local-template",
						estimatedNanoCny: "0",
						settledNanoCny: "0",
						status: "generated"
					});
					return {
						enhancementId: saved.id,
						requestId: req.requestId,
						conversationId: req.conversationId,
						revision: req.revision,
						style: req.style,
						originalText: inputText,
						enhancedText: fallback.enhancedText,
						summary: fallback.summary,
						suggestedSkillIds: saved.suggestedSkillIds,
						suggestedMode: fallback.suggestedMode,
						assumptions: fallback.assumptions,
						warnings: fallback.warnings,
						source: "local_template",
						routeLabel: "本地模板引擎（低成本在线通道异常回退 · ¥0.00）",
						siteId: null,
						modelId: null,
						groupMultiplier: null,
						estimatedNanoCny: "0",
						settledNanoCny: "0",
						diffLines: computePromptDiff(inputText, fallback.enhancedText),
						createdAt: saved.createdAt
					};
				}
			}
		}
		const local = buildLocalTemplateEnhancement({
			text: inputText,
			style: req.style,
			scene: req.scene,
			currentMode: req.currentMode,
			availableSkills: matchedSkills
		});
		const verifiedSkills = local.suggestedSkillIds.filter((id) => validSkillIds.has(id));
		const saved = this.db.v2.insertEnhancement({
			conversationId: req.conversationId,
			draftRevision: req.revision,
			style: req.style,
			originalText: inputText,
			enhancedText: local.enhancedText,
			suggestedSkillIds: verifiedSkills,
			suggestedMode: local.suggestedMode,
			source: "local_template",
			siteId: null,
			modelId: "local-template",
			estimatedNanoCny: "0",
			settledNanoCny: "0",
			status: "generated"
		});
		this.db.v2.insertRoutingAttempt({
			enhancementId: saved.id,
			purpose: "enhance",
			attemptNo: 1,
			siteId: null,
			groupId: null,
			modelId: "local-template",
			groupMultiplier: 0,
			estimatedInputTokens: estInputTokens,
			estimatedOutputTokens: estOutputTokens,
			estimatedNanoCny: "0",
			reservedNanoCny: "0",
			settledNanoCny: "0",
			inputTokens: 0,
			outputTokens: 0,
			pricingSnapshot: {
				siteId: null,
				siteName: "本地模板引擎",
				groupId: null,
				groupName: "离线规则",
				modelId: "local-template",
				groupMultiplier: 0,
				siteUnitPriceCnyPerUsd: 0,
				officialInputUsdPer1M: 0,
				officialOutputUsdPer1M: 0,
				discountFactor: 1,
				capturedAt: nowIso,
				pricingKnown: true,
				note: decision.reason
			},
			status: "fallback",
			fallbackReason: decision.reason,
			finishedAt: nowIso
		});
		return {
			enhancementId: saved.id,
			requestId: req.requestId,
			conversationId: req.conversationId,
			revision: req.revision,
			style: req.style,
			originalText: inputText,
			enhancedText: local.enhancedText,
			summary: local.summary,
			suggestedSkillIds: verifiedSkills,
			suggestedMode: local.suggestedMode,
			assumptions: local.assumptions,
			warnings: local.warnings,
			source: "local_template",
			routeLabel: "本地模板模式（离线免费 · ¥0.00）",
			siteId: null,
			modelId: null,
			groupMultiplier: null,
			estimatedNanoCny: "0",
			settledNanoCny: "0",
			diffLines: computePromptDiff(inputText, local.enhancedText),
			createdAt: saved.createdAt
		};
	}
	markAction(enhancementId, action) {
		return this.db.v2.markEnhancementAction(enhancementId, action);
	}
	listHistory(conversationId, limit = 20) {
		return this.db.v2.listEnhancements(conversationId, limit);
	}
};
module.exports = { computePromptDiff, estimateTokens, detectFolderIntent, detectDocumentIntent, detectProjectIntent, recommendLocalSkills, buildLocalTemplateEnhancement, PatterPromptEnhancerService };
