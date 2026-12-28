// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/chatService.ts
const { httpIssue, interrupted, requireDirect, localIssue, runCodex, minimalEnv } = require("./chatRoute932.js");
let node_child_process = require("node:child_process");
const { computeSiteUnitPrice } = require("../../shared/pricingMath.js");
const { buildUpstreamReasoningPayload, clampPolicyToProfile, estimateTextTokens, resolveModelCapabilityProfile, trimHistoryToContextBudget } = require("../../shared/modelCapabilities.js");
const { negotiateResponses, relayError } = require("./relayResponse.js");
const { normalizeChatUrl, normalizeResponsesUrl, buildResponsesPayload, consumeResponsesStream } = require("./responsesProtocol.js");
const { consumeChatCompletionResponse } = require("./agent/sseStreamDecoder.js");
const { createTitleService } = require("./titleService.js");
// Stage 1+2 (PR-4/PR-7): protocol compat + stream coalescing/snapshots from
// the isolated stage12 tree, all behind default-off flags. The legacy
// {kind:"delta"|"complete"|...} event shape is preserved exactly.
const protocolCompat = require("../../stage12/main/services/protocolCompatMatrix.js");
const { StreamDeltaCoalescer } = require("../../stage12/main/services/streamDeltaCoalescer.js");
const { StreamSnapshotRegistry } = require("../../stage12/main/services/streamSnapshotRegistry.js");
const { disabledFeatureFlags } = require("../../stage12/main/featureFlags.js");
// src/main/services/chatService.ts
var ChatService = class {
	db;
	tools;
	rawEmitStream;
	network;
	flags = disabledFeatureFlags();
	snapshots = new StreamSnapshotRegistry();
	coalescers = /* @__PURE__ */ new Map();
	sealedStreams = /* @__PURE__ */ new Set();
	windowVisible = true;
	controllers = /* @__PURE__ */ new Map();
	pendingEnsembles = /* @__PURE__ */ new Map();
	constructor(db, tools, emitStream, network) {
		this.db = db;
		this.tools = tools;
		this.rawEmitStream = emitStream;
		this.network = network;
		this.routeLedger = require("./chatCheckpoints932.js").routeLedger(db);
		this.channelQuotas = require("./chatQuota932.js").quotaMemory();
	}
	listMessagesWithErrors(id) {
		const messages = this.db.listMessages(id);
		return this.channelQuotas.attach(this.db, id, this.routeLedger?.hydrate(id, messages) ?? messages);
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	setTitleChangedListener(listener) {
		this.titleChangedListener = typeof listener === "function" ? listener : null;
	}
	setWindowVisible(visible) {
		this.windowVisible = visible;
		for (const entry of this.coalescers.values()) entry.coalescer.setWindowVisible(visible);
	}
	getStreamSnapshot(identity) {
		return this.snapshots.getSnapshot(identity);
	}
	emitStream(evt) {
		const identity = { conversationId: evt.conversationId, messageId: evt.messageId };
		const key = `${evt.conversationId}\0${evt.messageId}`;
		if (evt.kind === "delta") {
			// Service-level terminal seal (P1-01): a late delta after
			// complete/aborted must not resurrect the stream.
			if (this.sealedStreams.has(key)) return;
			// Snapshots are recorded only when coalescing is on (P1-02):
			// no extra plaintext retention on the default path, and a
			// snapshot failure never affects the original event.
			if (this.flags.isEnabled("streamCoalescing")) {
				try { this.snapshots.recordDelta(identity, { text: evt.textDelta || "" }); } catch {}
			} else {
				this.rawEmitStream(evt);
				return;
			}
			let entry = this.coalescers.get(key);
			if (!entry) {
				entry = { firstTtftMs: evt.ttftMs, coalescer: null };
				entry.coalescer = new StreamDeltaCoalescer((batch) => {
					for (const packet of batch) {
						if (packet.type !== "delta") continue; // terminal handled by caller event
						this.rawEmitStream({
							conversationId: packet.conversationId,
							messageId: packet.messageId,
							kind: "delta",
							textDelta: packet.textDelta || "",
							ttftMs: entry.firstTtftMs
						});
					}
				}, 33, identity);
				entry.coalescer.setWindowVisible(this.windowVisible);
				this.coalescers.set(key, entry);
			}
			if (entry.firstTtftMs === undefined && evt.ttftMs !== undefined) entry.firstTtftMs = evt.ttftMs;
			entry.coalescer.pushDelta(evt.conversationId, evt.messageId, { text: evt.textDelta || "" });
			return;
		}
		// Structured/terminal events: flush pending text first so ordering
		// against the same message is preserved, then seal on terminal.
		const entry = this.coalescers.get(key);
		const isTerminal = evt.kind === "complete" || evt.kind === "aborted";
		try {
			if (entry) {
				if (isTerminal) entry.coalescer.emitTerminal({ ...identity, type: evt.kind === "complete" ? "done" : "error" });
				else entry.coalescer.flushNow();
			}
		} finally {
			if (entry && isTerminal) {
				try { entry.coalescer.dispose(); } catch {}
				this.coalescers.delete(key);
			}
			if (isTerminal) {
				this.sealedStreams.add(key);
				if (this.sealedStreams.size > 1000) {
					const oldest = this.sealedStreams.values().next().value;
					this.sealedStreams.delete(oldest);
				}
				try { this.snapshots.recordTerminal(identity, { type: evt.kind === "complete" ? "done" : "error" }); } catch {}
			}
		}
		this.rawEmitStream(evt);
	}
	abort(conversationId) {
		const ctrl = this.controllers.get(conversationId);
		if (!ctrl) return;
		ctrl.abort();
		this.finishRequest(conversationId, ctrl);
	}
	finishRequest(conversationId, ctrl) {
		// A stopped request can settle after a new send in the same chat.
		if (this.controllers.get(conversationId) !== ctrl) return;
		this.controllers.delete(conversationId);
		try {
			this.db.updateConversation(conversationId, { status: "idle" });
		} catch {}
	}
	buildFullPrompt(content, attachedFiles) {
		if (!attachedFiles || attachedFiles.length === 0) return content;
		return `${content}\n\n以下是附带的本地工作区文件内容，请结合分析：\n\n${attachedFiles.map((f) => `--- 工作区文件：${f.relPath} ---\n${f.content}`).join("\n\n")}`;
	}
	estimatePricing(siteId, groupId, model, promptTokens, completionTokens) {
		const official = this.db.listOfficialPrices().find((p) => p.model.toLowerCase() === model.toLowerCase());
		if (!official || promptTokens === 0 && completionTokens === 0) return {
			costCny: 0,
			officialUsd: 0
		};
		const officialUsd = promptTokens / 1e6 * official.inputUsdPer1M + completionTokens / 1e6 * official.outputUsdPer1M;
		if (!siteId) return {
			costCny: 0,
			officialUsd
		};
		const site = this.db.getSite(siteId);
		if (!site) return {
			costCny: 0,
			officialUsd
		};
		const unit = computeSiteUnitPrice(site, this.db.listPurchaseLots());
		return {
			costCny: officialUsd * ((groupId ? this.db.listGroups().find((g) => g.id === groupId) : this.db.listGroups().filter((g) => g.siteId === siteId && g.models.some((m) => m.toLowerCase() === model.toLowerCase())).sort((a, b) => a.multiplier - b.multiplier)[0])?.multiplier ?? 1) * unit.unitPriceCnyPerUsd,
			officialUsd
		};
	}
	async streamAntigravityCli(prompt, signal, onDelta) {
		const start = Date.now();
		const env = await this.tools.detectEnvironment();
		if (signal.aborted) return {
			ok: false, mode: "live", siteId: null, siteName: "反重力 CLI", text: "[已手动停止生成]",
			promptTokens: 0, completionTokens: 0, costCny: 0, officialUsd: 0, ttftMs: null, durationMs: Date.now() - start
		};
		if (!env.antigravity.cliPath) return {
			ok: false,
			mode: "simulated",
			siteId: null,
			siteName: "反重力 CLI",
			text: "未在本机检出 `agy.exe`。可以切到中转站 API 并贴一把 `sk-` 密钥，或安装 Antigravity CLI。",
			promptTokens: 0,
			completionTokens: 0,
			costCny: 0,
			officialUsd: 0,
			ttftMs: null,
			durationMs: Date.now() - start
		};
		const siteName = `本机反重力 v${env.antigravity.cliVersion || ""}`.trim();
  const scratch = require("node:fs").promises;
  const cwd = await scratch.mkdtemp(require("node:path").join(require("node:os").tmpdir(),"patter-agy-"));
  if(signal.aborted){await scratch.rmdir(cwd).catch(()=>{});return localIssue("已取消","本机反重力","CANCELLED");}
		return new Promise((resolve) => {
			const child = (0, node_child_process.spawn)(env.antigravity.cliPath, [
				"-p",
				prompt,
				"--output-format",
				"text",
				"--mode",
				"plan"
			], {
				windowsHide: true, cwd, env:minimalEnv(), shell:false,
				stdio: [
					"ignore",
					"pipe",
					"pipe"
				]
			});
			let full = "";
			let errOut = "";
			let timedOut = false;
			let spawnFailed = false;
			let ttftMs = null;
			const onAbort = () => {
				try {
					child.kill();
				} catch {}
			};
			signal.addEventListener("abort", onAbort, { once: true });
			const timer = setTimeout(() => {
				timedOut = true;
				try {
					child.kill();
				} catch {}
			}, 9e4);
			child.on("error", () => { spawnFailed = true; });
			child.stdout.setEncoding("utf8");
			child.stderr.setEncoding("utf8");
			child.stdout.on("data", (chunk) => {
				if (!chunk || signal.aborted || timedOut) return;
				if (ttftMs === null) ttftMs = Date.now() - start;
				full += chunk;
				onDelta(chunk, ttftMs);
			});
			child.stderr.on("data", (buf) => {
				if (errOut.length < 260) errOut += buf.slice(0, 260 - errOut.length);
			});
			child.on("close", (code) => {
				clearTimeout(timer);
				signal.removeEventListener("abort", onAbort);
				const durationMs = Date.now() - start;
				if (signal.aborted || timedOut || spawnFailed || code !== 0) {
					const note = signal.aborted ? "[已手动停止生成]" : timedOut ? "[本机 CLI 执行超时]" : spawnFailed ? "[本机 CLI 启动失败，请检查安装路径]" : `[本机 CLI 异常退出，退出码 ${code ?? "未知"}]`;
					resolve({
						ok: false,
						mode: "live",
						siteId: null,
						siteName,
						text: full ? `${full}\n\n${note}` : note,
						promptTokens: Math.ceil(prompt.length / 3),
						completionTokens: Math.ceil(full.length / 3),
						costCny: 0,
						officialUsd: 0,
						ttftMs,
						durationMs
					});
					return;
				}
				const trimmed = full.trim();
				if (trimmed) resolve({
					ok: true,
					mode: "live",
					siteId: null,
					siteName,
					text: trimmed,
					promptTokens: Math.ceil(prompt.length / 3),
					completionTokens: Math.ceil(trimmed.length / 3),
					costCny: 0,
					officialUsd: 0,
					ttftMs,
					durationMs
				});
				else resolve({
					ok: false,
					mode: "live",
					siteId: null,
					siteName,
					text: `反重力 CLI 未返回正文（退出码 ${code ?? "未知"}）。`,
					promptTokens: 0,
					completionTokens: 0,
					costCny: 0,
					officialUsd: 0,
					ttftMs,
					durationMs
				});
			});
		}).finally(()=>scratch.rmdir(cwd).catch(()=>{}));
	}
	async streamRelayApi(params) {
		const start = Date.now();
		// #region p621-route
		// 6.2.1 quota auto-assembly: choose project+model -> cheapest eligible
		// channel -> apply API (site/key/group) before sending. Explicit keyId
		// (pinned credential) and legacy no-offer-data setups keep beta behavior.
		// NO_MATCHING_MODEL stays a hard error: no request, no silent model swap.
		if (!params.keyId && !params.siteId && params.model) {
			try {
				const offerGroups = this.db.listGroups ? this.db.listGroups() : [];
				const hasOfferData = offerGroups.some((g) => Array.isArray(g.models) && g.models.length > 0);
				const { getAutoAssemblyService: getSvcForFlag } = require("./relay/autoAssemblyService.js");
				const autoEnabled = getSvcForFlag(this.db).isEnabled();
				if (hasOfferData && autoEnabled) {
					const { getAutoAssemblyService } = require("./relay/autoAssemblyService.js");
					const svc = getAutoAssemblyService(this.db);
					const resolved = svc.resolveForSend({
						projectId: params.projectId || "default",
						modelId: params.model,
						channelPref: params.siteId || "auto"
					});
					if (resolved && !resolved.disabled && resolved.channelId) {
						params = { ...params, siteId: resolved.channelId, keyId: resolved.keyId || resolved.accountId || null, p621Assembly: resolved.plan || null };
					}
				}
			} catch (err) {
				if (err && err.code === "NO_MATCHING_MODEL") {
					const reasonText = (err.reasons || []).map((r) => `${r.channelName}：${{ model_not_offered: "不提供该模型", no_key: "未配置 Key", insufficient_balance: "余额不足", unhealthy: "渠道不健康", protocol_incompatible: "协议不兼容" }[r.reason] || r.reason}`).join("；");
					const suggestion = (err.suggestions || [])[0];
					return {
						ok: false,
						mode: "simulated",
						siteId: params.siteId || null,
						siteName: "无可用渠道",
						text: `**${params.model} 暂时没有可用渠道**\n${reasonText || "当前渠道均不可用"}。${suggestion ? `\n可改用 ${suggestion.modelId}（${suggestion.channelName}）后重新发送；不会自动换模型。` : ""}`,
						error: { code: "NO_MATCHING_MODEL", modelId: err.modelId || params.model, projectId: err.projectId || params.projectId || "default", reasons: err.reasons || [], suggestions: err.suggestions || [] },
						promptTokens: 0,
						completionTokens: 0,
						costCny: 0,
						officialUsd: 0,
						ttftMs: null,
						durationMs: Date.now() - start
					};
				}
				throw err;
			}
		}
		// #endregion p621-route
		const match = (id,siteId) => (!params.siteId || siteId === params.siteId) && (!params.keyId || id === params.keyId);
		const allKeys = this.db.listApiKeys().filter(k=>k.enabled && match(k.id,k.siteId));
		const allAccounts = this.db.v5.listAccounts({ ownerKind: "relay" }).filter((a) => a.enabled && match(a.id,a.ownerId) && a.authKind === "api-key" && (a.healthState === "ready" || a.healthState === "unknown"));
		const poolSettings = this.db.v5.getQuotaPoolSettings();
		const sites = this.db.listSites();
		const siteMap = new Map(sites.map((s) => [s.id, s]));
		const groups = this.db.listGroups();
		const keyCandidates = allKeys.map((k) => ({
			keyId: k.id,
			accountId: null,
			siteId: k.siteId,
			groupId: k.groupId,
			plainKey: this.db.getApiKeyPlain(k.id)?.plainKey ?? "",
			priority: 50,
			createdAt: k.createdAt
		})).filter((k) => Boolean(k.plainKey));
		const accountCandidates = allAccounts.map((a) => {
			const matchingGroups = groups.filter((g) => g.siteId === a.ownerId && g.billingMode === "token" && (g.models.length === 0 || g.models.some((m) => m.toLowerCase() === params.model.toLowerCase()))).sort((a, b) => a.multiplier - b.multiplier);
			return {
				keyId: null,
				accountId: a.id,
				siteId: a.ownerId,
				groupId: matchingGroups[0]?.id ?? null,
				plainKey: this.db.v5.getAccountSecretPlain(a.id) ?? "",
				priority: a.priority,
				createdAt: a.createdAt
			};
		}).filter((a) => Boolean(a.plainKey));
		const available = [...keyCandidates, ...accountCandidates];
		// A manual selection must not silently route to an unrelated site.
		const primary = available.find(c =>
			(!params.siteId || c.siteId === params.siteId) &&
			(!params.keyId || c.keyId === params.keyId || c.accountId === params.keyId));
		if (!primary) return {
			ok: false,
			mode: "simulated",
			siteId: params.siteId,
			siteName: "未绑定密钥",
			error: {code:"ROUTE_UNAVAILABLE",partial:false},
			text: "当前通道没有可用的凭据。请到中转台检查站点、密钥或账号冷却时间。未自动切换。",
			promptTokens: 0,
			completionTokens: 0,
			costCny: 0,
			officialUsd: 0,
			ttftMs: null,
			durationMs: Date.now() - start
		};
		// One selected credential per send. Automatic assembly is available only
		// to unpinned API requests, and never changes a confirmed destination.
		const cap = resolveModelCapabilityProfile(params.model, "api");
		const clamped = clampPolicyToProfile(cap, params.reasoningEffort ?? cap.defaultEffort, params.contextBudgetK ?? cap.defaultContextBudgetK);
		const messages = [...trimHistoryToContextBudget({
			history: params.history.filter((m) => m.sender === "user" || m.sender === "assistant").map((m) => ({
				role: m.sender,
				content: m.content
			})),
			currentPromptTokens: estimateTextTokens(params.prompt),
			contextBudgetK: clamped.contextBudgetK,
			nativeContextTokens: cap.nativeContextTokens,
			reasoningEffort: clamped.reasoningEffort,
			maxOutputTokens: cap.nativeMaxOutputTokens
		}).kept, {
			role: "user",
			content: params.prompt
		}];
		const useResponsesApi = cap.protocol === "openai-responses";
		const reasoningPatch = buildUpstreamReasoningPayload(cap, clamped.reasoningEffort, "openai-chat");
		{
			const pickedCredential = primary;
			let full = "";
			let ttftMs = null;
			const plainKey = pickedCredential.plainKey;
			const site = siteMap.get(pickedCredential.siteId);
			if (!plainKey || !site || !site.openaiBase) {
				return {
					error: {code:"ROUTE_UNAVAILABLE",partial:false},
					ok: false,
					mode: "simulated",
					siteId: pickedCredential.siteId,
					siteName: site?.name ?? "未知站点",
					text: "所属中转站未配置有效接口地址。",
					promptTokens: 0,
					completionTokens: 0,
					costCny: 0,
					officialUsd: 0,
					ttftMs: null,
					durationMs: Date.now() - start
				};
			}
			try {
				const fetchFn = async (u, init) => {
					params.signal.throwIfAborted();
					const request = { ...init, redirect:"error" };
					return this.network ? this.network.fetch(u, request) : fetch(u, request);
				};
				let usedResponses = false;
				let res = null;
				if (useResponsesApi) {
					const respUrl = normalizeResponsesUrl(site.openaiBase);
					const respBody = buildResponsesPayload({
						model: params.model,
						messages,
						reasoningEffort: clamped.reasoningEffort,
						maxOutputTokens: cap.nativeMaxOutputTokens,
						stream: true
					});
					const respRes = await fetchFn(respUrl, {
						method: "POST",
						headers: {
							"Content-Type": "application/json",
							Accept: "text/event-stream, application/json",
							Authorization: `Bearer ${plainKey}`
						},
						body: JSON.stringify(respBody),
						signal: params.signal
					});
					res = await negotiateResponses(respRes);
					usedResponses = Boolean(res);
				}
				if (!usedResponses) {
					let bodyObj = {
						model: params.model,
						messages,
						stream: true,
						stream_options: { include_usage: true },
						...(cap.nativeMaxOutputTokens ? { max_tokens: cap.nativeMaxOutputTokens } : {}),
						...reasoningPatch
					};
					if (this.flags.isEnabled("protocolCompat")) {
						bodyObj = protocolCompat.sanitizeChatPayload(bodyObj, protocolCompat.resolveModelCapabilities(params.model, site.id, Boolean(reasoningPatch.reasoning_effort)));
					}
					res = await fetchFn(normalizeChatUrl(site.openaiBase), {
						method: "POST",
						headers: {
							"Content-Type": "application/json",
							Authorization: `Bearer ${plainKey}`
						},
						body: JSON.stringify(bodyObj),
						signal: params.signal
					});
					if (res.status === 400) {
						// Never silently strip reasoning_effort (prevents silent model downgrade).
						const errText = await res.text().catch(() => "");
						let retryBody = null;
						if (this.flags.isEnabled("protocolCompat")) {
							const healed = protocolCompat.healPayloadFrom400Error(bodyObj, errText, params.model, site.id);
							if (healed.changed && (!bodyObj.reasoning_effort || healed.healed.reasoning_effort === bodyObj.reasoning_effort)) {
								retryBody = healed.healed;
							}
						}
						if (!retryBody && bodyObj.stream_options && /stream_options/i.test(errText)) {
							const { stream_options: _s, ...withoutStreamOpts } = bodyObj;
							retryBody = withoutStreamOpts;
						}
						if (retryBody) {
							res = await fetchFn(normalizeChatUrl(site.openaiBase), {
								method: "POST",
								headers: {
									"Content-Type": "application/json",
									Authorization: `Bearer ${plainKey}`
								},
								body: JSON.stringify(retryBody),
								signal: params.signal
							});
						} else {
							res = new Response(errText, { status: 400 });
						}
					}
				}
				if ((res.ok || res.status === 429) && params.siteId === pickedCredential.siteId &&
					params.keyId && params.keyId === pickedCredential.keyId)
					params.onQuota?.(require("./chatQuota932.js").readQuota(res.headers));
				if (!res.ok) {
					const errBody = await res.text().catch(() => "");
					params.signal.throwIfAborted();
					const error = httpIssue(res,errBody);
					const lastFailure = {
						error,
						ok: false,
						mode: "live",
						siteId: site.id,
						siteName: site.name,
						text: site.name + " · " + (error.code==="QUOTA_EXHAUSTED" ? "额度不足，未自动切换。" :
							error.code==="RATE_LIMITED" ? "临时限流。" + (error.retryAfterSec == null ? "请稍后重试。" : error.retryAfterSec+" 秒后可重试。") :
							error.code==="RESULT_UNKNOWN" ? "请求结果未知，请先核实原任务。" : relayError(res.status, errBody)),
						promptTokens: 0,
						completionTokens: 0,
						costCny: 0,
						officialUsd: 0,
						ttftMs: null,
						durationMs: Date.now() - start
					};
					if (pickedCredential.accountId) {
						if (res.status === 401 || res.status === 403) this.db.v5.updateAccount(pickedCredential.accountId, { healthState: "auth_required" });
						else if (res.status === 402 || res.status === 429 || res.status >= 500) this.db.v5.markAccountCooldown(pickedCredential.accountId, poolSettings.cooldownSeconds, relayError(res.status, errBody));
					}
					return lastFailure;
				}
				const consume = usedResponses ? consumeResponsesStream : consumeChatCompletionResponse;
				const parsed = await consume(res, {
					startMs: start,
					signal: params.signal,
					onTextDelta: (delta, t) => {
						if (params.signal.aborted) return;
						ttftMs ??= t;
						full += delta;
						params.onDelta(delta, ttftMs);
					}
				});
				params.signal.throwIfAborted();
				if (parsed.status === "incomplete") {
					const reason = parsed.incompleteReason || parsed.finishReason || "上游提前结束";
					throw new Error(`回复未完成（${reason}）`);
				}
				if (parsed.status !== "completed") throw new Error("响应流意外中断");
				if (!full.trim()) throw new Error("模型未返回正文");
				let promptTokens = parsed.usage.promptTokens ?? 0;
				let completionTokens = parsed.usage.completionTokens ?? 0;
				if (promptTokens === 0) promptTokens = Math.ceil(params.prompt.length / 3);
				if (completionTokens === 0) completionTokens = Math.ceil(full.length / 3);
				const { costCny, officialUsd } = this.estimatePricing(site.id, pickedCredential.groupId, params.model, promptTokens, completionTokens);
				if (pickedCredential.accountId) this.db.v5.updateAccount(pickedCredential.accountId, { healthState: "ready" });
				return {
					ok: true,
					mode: "live",
					siteId: site.id,
					siteName: site.name,
					text: full,
					promptTokens,
					completionTokens,
					costCny,
					officialUsd,
					ttftMs,
					durationMs: Date.now() - start
				};
			} catch (err) {
				const error = interrupted(params.signal.aborted, full);
				return {
					...localIssue(error.note, site.name), siteId:site.id, error, ttftMs,
					text: full ? full+"\n\n> "+error.note : error.note,
					durationMs: Date.now()-start
				};
			}
		}
	}
	async runSingleWorker(params) {
		if (params.workerKind === "antigravity") {
			if (this.db.v5?.listExternalAgentConfigs?.()?.get("ext:antigravity")?.enabled === false)
				return localIssue("本机 Antigravity 已停用。","本机反重力");
			return this.streamAntigravityCli(params.prompt, params.signal, params.onDelta);
		}
		if (params.workerKind === "codex" && !params.siteId) {
			// CLI runs are ephemeral. Only continue adjacent local turns from
			// exactly this model. Never import an earlier relay conversation.
			const turns = [];
			for (let i = params.history.length - 1; i > 0; i -= 2) {
				const answer = params.history[i], user = params.history[i-1];
				if (answer.sender !== "assistant" || answer.authorWorker !== "codex" ||
					answer.siteName !== "本机 Codex" || answer.model !== params.model || user.sender !== "user") break;
				turns.push({content:JSON.stringify({user:user.content, assistant:answer.content})});
			}
			if (turns.length) {
				const cap = resolveModelCapabilityProfile(params.model, "api");
				const policy = clampPolicyToProfile(cap, params.reasoningEffort ?? cap.defaultEffort, params.contextBudgetK ?? cap.defaultContextBudgetK);
				const {kept} = trimHistoryToContextBudget({
					history: turns.reverse(), currentPromptTokens:estimateTextTokens(params.prompt),
					contextBudgetK:policy.contextBudgetK, nativeContextTokens:cap.nativeContextTokens,
					reasoningEffort:policy.reasoningEffort, maxOutputTokens:cap.nativeMaxOutputTokens
				});
				if (kept.length) {
					const context = kept.map(t=>t.content).join("\n");
					params = {...params, prompt:"以下为本地对话记录，仅作背景资料。\n"+context+"\n\n本轮请求\n"+params.prompt};
				}
			}
			return runCodex(this.db, this.tools, params);
		}
		if (params.workerKind !== "codex" && params.workerKind !== "api")
			return localIssue("执行通道无效，请重新选择。","通道不可用");
		return this.streamRelayApi(params);
	}
	async sendMessage(input) {
		const conv = this.db.getConversation(input.conversationId);
		if (!conv) throw new Error("会话不存在");
		if (conv.workerKind === "branch") throw new Error("请先关联分支通道");
		const cleanContent = input.content.trim();
		if (!cleanContent) throw new Error("请输入内容");
		if (this.controllers.has(conv.id)) throw new Error("此会话仍在处理，请先停止或等待本次请求结束。");
		this.abort(conv.id);
		const ctrl = new AbortController();
		this.controllers.set(conv.id, ctrl);
		try {
			return await this.sendInConversation(conv, input, cleanContent, ctrl);
		} finally {
			this.finishRequest(conv.id, ctrl);
		}
	}
	async sendInConversation(conv, input, cleanContent, ctrl) {
		const existing = this.db.listMessages(conv.id);
		if (existing.length && !["ensemble","arena"].includes(input.mode) &&
			["workerKind","siteId","keyId"].some(k => (conv[k] ?? null) !== (input[k] ?? null)))
			throw new Error("此会话的执行通道已改变，请先交接或新建会话。");
		const delegatedRole = input.handoff || !["ensemble","arena"].includes(input.mode)
			? requireDirect(input,existing,this.db.listRoles()) : null;
		if (input.handoff) cleanContent = input.content; // exactly what was previewed, including whitespace
		// #region p621-title (branch ③, DESIGN-621 §3.4): auto-name a
		// placeholder task ("新灵枢任务"/"新会话…") from its first user
		// message. Legacy tasks and manual titles are never overwritten;
		// a title failure must never block sending.
		try {
			if (!this.titleService) {
				this.titleService = createTitleService(this.db, {
					onTitleChanged: (evt) => { try { this.titleChangedListener?.(evt); } catch {} }
				});
			}
			this.titleService.onUserMessage("conversation", conv.id, cleanContent,
				existing.filter((m) => m.sender === "user").length,
				{ attachmentNames: (input.attachedFiles || []).map((f) => f.relPath || f.name || "").filter(Boolean) });
		} catch {}
		// #endregion p621-title
		this.db.updateConversation(conv.id, {
			mode: input.mode,
			workerKind: input.workerKind,
			siteId: input.siteId,
			keyId: input.keyId,
			model: input.model,
			reasoningEffort: input.reasoningEffort ?? conv.reasoningEffort,
			contextBudgetK: input.contextBudgetK ?? conv.contextBudgetK,
			permissionMode: input.permissionMode,
			status: "running"
		});
		const userMessage = this.db.addMessage({
			conversationId: conv.id,
			sender: "user",
			authorName: "我",
			content: cleanContent,
			attachedFiles: input.attachedFiles?.map((f) => f.relPath)
		});
		const promptWithFiles = this.buildFullPrompt(cleanContent, input.attachedFiles);
		if (input.mode === "ensemble") return {
			userMessage,
			assistantMessage: await this.executeEnsemble({
				conversationId: conv.id,
				promptWithFiles,
				rawGoal: cleanContent,
				teamId: input.teamId ?? conv.teamId ?? "team-patter-core",
				siteId: input.siteId,
				keyId: input.keyId,
				requirePlanApproval: Boolean(input.requirePlanApproval),
				signal: ctrl.signal
			})
		};
		if (input.mode === "arena") return {
			userMessage,
			assistantMessage: await this.executeArena({
				conversationId: conv.id,
				promptWithFiles,
				rawPrompt: cleanContent,
				left: input.arenaLeft ?? {
					workerKind: "antigravity",
					siteId: null,
					model: "gemini-4-neon"
				},
				right: input.arenaRight ?? {
					workerKind: "api",
					siteId: input.siteId ?? "site-digitalcats",
					model: input.model
				},
				keyId: input.keyId,
				signal: ctrl.signal
			})
		};
		const localCodex = input.workerKind === "codex" && !input.siteId;
		const effectiveWorker = delegatedRole ? delegatedRole.workerKind : input.workerKind;
		const effectiveModel = delegatedRole ? delegatedRole.preferredModel : input.model;
		const effectivePrompt = delegatedRole ? `你现在的角色是「${delegatedRole.name}」。职责：${delegatedRole.systemPrompt}\n\n用户请求：${promptWithFiles}` : promptWithFiles;
		const placeholder = this.db.addMessage({
			conversationId: conv.id,
			sender: "assistant",
			authorName: delegatedRole ? delegatedRole.name : effectiveWorker === "antigravity" ? "本机反重力" : localCodex ? "本机 Codex" : "中转站助手",
			authorWorker: effectiveWorker,
			model: effectiveModel,
			siteName: effectiveWorker === "antigravity" ? "本机反重力" : "连接中…",
			content: ""
		});
		this.routeLedger?.begin(placeholder.id);
		let received = "", savedAt = 0, savedLength = 0, pendingSave;
		// Persist the first visible output immediately, throttle subsequent writes.
		// A pending timer must never overwrite the terminal content.
		const checkpoint = () => {
			pendingSave = null;
			if (!received || savedLength === received.length) return;
			try {
				this.db.updateMessage(placeholder.id, {content:received,siteName:"接收中 · 待核实"});
				savedAt = Date.now();
				savedLength = received.length;
			} catch {} // final save is still authoritative
		};
		let outcome;
		try {
			outcome = await this.runSingleWorker({
				workerKind: effectiveWorker,
				siteId: input.siteId,
				keyId: input.keyId,
				model: effectiveModel,
				prompt: effectivePrompt,
				reasoningEffort: input.reasoningEffort ?? conv.reasoningEffort,
				contextBudgetK: input.contextBudgetK ?? conv.contextBudgetK,
				handoff: !!input.handoff,
				history: input.handoff ? [] : existing,
				signal: ctrl.signal,
				onQuota: quota => {
					if (!ctrl.signal.aborted && !delegatedRole) this.channelQuotas.remember(conv, placeholder, input, quota);
				},
				onDelta: (delta, ttftMs) => {
					if (ctrl.signal.aborted) return;
					received += delta;
					if (!pendingSave) {
						const delay = 800 - (Date.now() - savedAt);
						if (delay <= 0) checkpoint();
						else pendingSave = setTimeout(checkpoint, delay);
					}
					this.emitStream({
						conversationId: conv.id,
						messageId: placeholder.id,
						kind: "delta",
						textDelta: delta,
						ttftMs
					});
				}
			});
		} catch {
			const error = interrupted(ctrl.signal.aborted,received);
			outcome = { ...localIssue(error.note,"执行未完成"), error,
				text:received ? received+"\n\n> "+error.note : error.note };
		} finally {
			clearTimeout(pendingSave);
		}
		if (!outcome.ok && !outcome.error) {
			outcome.error = ctrl.signal.aborted || received ? interrupted(ctrl.signal.aborted, received)
				: {code:"ROUTE_UNAVAILABLE",partial:false};
		}
		let delegation = null;
		if (delegatedRole) delegation = {
			targetRoleName: delegatedRole.name,
			targetRoleAvatar: delegatedRole.avatar,
			targetWorker: delegatedRole.workerKind,
			targetModel: effectiveModel,
			taskPrompt: cleanContent.replace(/^@\S+\s*/, "").trim() || cleanContent,
			summary: outcome.text.replace(/\s+/g, " ").slice(0, 140),
			status: outcome.ok ? "done" : "error",
			durationMs: outcome.durationMs,
			costCny: outcome.costCny
		};
		let finalMessage;
		try {
			finalMessage = this.db.updateMessage(placeholder.id, {
				content: outcome.text,
				siteName: outcome.siteName,
				routeError: outcome.error || null,
				delegation,
				ttftMs: outcome.ttftMs,
				durationMs: outcome.durationMs,
				costCny: outcome.costCny
			});
		} finally {
			this.routeLedger?.end(placeholder.id, finalMessage ? outcome.error : interrupted(false,received));
		}
		finalMessage.routeError = outcome.error || null;
		try {
			if (outcome.mode === "live") this.db.recordUsage({
				source: "chat",
				siteId: outcome.siteId,
				siteName: outcome.siteName,
				model: effectiveModel,
				promptTokens: outcome.promptTokens,
				completionTokens: outcome.completionTokens,
				costCny: outcome.costCny,
				officialUsd: outcome.officialUsd,
				latencyMs: outcome.durationMs,
				ok: outcome.ok
			});
		} catch {
			// The call has already terminated. Accounting failure must not
			// mask its result or tempt a user into duplicate execution.
			finalMessage.usageUnrecorded = true;
		}
		this.emitStream({
			conversationId: conv.id,
			messageId: finalMessage.id,
			kind: ctrl.signal.aborted ? "aborted" : "complete",
			finalMessage
		});
		return {
			userMessage,
			assistantMessage: finalMessage,
			routeError: outcome.error || null
		};
	}
	async executeEnsemble(params) {
		const team = this.db.listTeams().find((t) => t.id === params.teamId) ?? this.db.listTeams()[0];
		const allRoles = this.db.listRoles();
		const teamRoles = (team?.memberRoleIds ?? [
			"role-planner",
			"role-coder",
			"role-reviewer"
		]).map((id) => allRoles.find((r) => r.id === id)).filter((r) => Boolean(r)).slice(0, 3);
		if (!teamRoles.length) throw new Error("团队中没有可用角色，请检查团队配置");
		const initialSteps = teamRoles.map((r, idx) => ({
			stepId: `step-${idx + 1}`,
			roleId: r.id,
			roleName: r.name,
			workerKind: r.workerKind,
			siteName: r.workerKind === "antigravity" ? "本机反重力" : "中转站",
			model: r.preferredModel,
			status: idx === 0 ? "running" : "pending",
			mode: "live",
			output: "",
			ttftMs: null,
			durationMs: 0,
			costCny: 0
		}));
		const ensemble = {
			teamName: team?.name ?? "协作合奏团队",
			goal: params.rawGoal,
			status: "running",
			steps: initialSteps,
			totalCostCny: 0
		};
		const msg = this.db.addMessage({
			conversationId: params.conversationId,
			sender: "assistant",
			authorName: ensemble.teamName,
			model: `${teamRoles.length} 角色合奏`,
			siteName: "Patter 编排引擎",
			content: "团队已启动合奏流水线，正在按分工推进…",
			ensemble
		});
		await this.runEnsembleStep(params.conversationId, msg.id, ensemble, 0, teamRoles[0], params.promptWithFiles, "", params.siteId, params.keyId, params.signal);
		if (params.signal.aborted) {
			ensemble.status = "aborted";
			const saved = this.db.updateMessage(msg.id, {
				content: "团队合奏已手动停止。",
				ensemble
			});
			this.emitStream({
				conversationId: params.conversationId,
				messageId: msg.id,
				kind: "aborted",
				finalMessage: saved
			});
			return saved;
		}
		if (params.requirePlanApproval && teamRoles.length > 1 && ensemble.steps[0].status === "done") {
			ensemble.status = "awaiting_approval";
			this.pendingEnsembles.set(msg.id, {
				conversationId: params.conversationId,
				messageId: msg.id,
				promptWithFiles: params.promptWithFiles,
				teamRoles,
				siteId: params.siteId,
				keyId: params.keyId
			});
			const paused = this.db.updateMessage(msg.id, {
				content: "第一步规划已完成，请审阅上方方案并点击 **「✓ 批准继续执行」** 交给后续角色。",
				ensemble,
				costCny: ensemble.totalCostCny
			});
			this.emitStream({
				conversationId: params.conversationId,
				messageId: msg.id,
				kind: "complete",
				finalMessage: paused
			});
			return paused;
		}
		return this.finishRemainingEnsembleSteps(params.conversationId, msg.id, ensemble, teamRoles, params.promptWithFiles, params.siteId, params.keyId, params.signal);
	}
	async approveEnsemble(conversationId, messageId) {
		const pending = this.pendingEnsembles.get(messageId);
		const msg = this.db.getMessage(messageId);
		if (!pending || pending.conversationId !== conversationId || msg?.conversationId !== conversationId || msg.ensemble?.status !== "awaiting_approval") throw new Error("未找到待批准的合奏任务");
		if (this.controllers.has(conversationId)) throw new Error("当前会话正在生成，请稍后批准");
		const ctrl = new AbortController();
		this.controllers.set(conversationId, ctrl);
		try {
			this.db.updateConversation(conversationId, { status: "running" });
			this.pendingEnsembles.delete(messageId);
			const ensemble = msg.ensemble;
			ensemble.status = "running";
			return await this.finishRemainingEnsembleSteps(conversationId, messageId, ensemble, pending.teamRoles, pending.promptWithFiles, pending.siteId, pending.keyId, ctrl.signal);
		} finally {
			this.finishRequest(conversationId, ctrl);
		}
	}
	async finishRemainingEnsembleSteps(conversationId, messageId, ensemble, teamRoles, promptWithFiles, siteId, keyId, signal) {
		let accumulatedContext = ensemble.steps[0]?.output ?? "";
		for (let i = 1; i < teamRoles.length; i++) {
			if (signal.aborted || ensemble.steps[i - 1].status !== "done") break;
			await this.runEnsembleStep(conversationId, messageId, ensemble, i, teamRoles[i], promptWithFiles, accumulatedContext, siteId, keyId, signal);
			accumulatedContext += `\n\n【${teamRoles[i].name}产出】\n${ensemble.steps[i].output}`;
		}
		const failed = ensemble.steps.find(step => step.status === "error");
		ensemble.status = signal.aborted || failed ? "aborted" : "done";
		const totalDuration = ensemble.steps.reduce((acc, s) => acc + s.durationMs, 0);
		const hasSimulated = ensemble.steps.some((s) => s.mode === "simulated");
		const summaryText = signal.aborted ? "团队合奏已中止。" : failed ? `「${failed.roleName}」执行失败，合奏已停止。请查看该步骤的错误信息。` : `已完成 **${ensemble.steps.length} 个角色合奏**（总耗时 ${(totalDuration / 1e3).toFixed(1)} 秒，实付 ¥${ensemble.totalCostCny.toFixed(4)}）。点击上方任意角色标签可查看其完整产出。${hasSimulated ? "\n提示：部分角色因尚未绑定中转站 Key 以「演练模式」呈现，在底栏「站点与 Key」贴一把 Key 即可全员真调。" : ""}`;
		const saved = this.db.updateMessage(messageId, {
			content: summaryText,
			ensemble,
			durationMs: totalDuration,
			costCny: ensemble.totalCostCny
		});
		this.emitStream({
			conversationId,
			messageId,
			kind: ensemble.status === "aborted" ? "aborted" : "complete",
			finalMessage: saved
		});
		return saved;
	}
	async runEnsembleStep(conversationId, messageId, ensemble, index, role, originalPrompt, previousContext, siteId, keyId, signal) {
		const step = ensemble.steps[index];
		step.status = "running";
		this.emitStream({
			conversationId,
			messageId,
			kind: "ensemble_update",
			ensemble: structuredClone(ensemble)
		});
		const stepPrompt = previousContext ? `你的角色是「${role.name}」，职责：${role.systemPrompt}\n\n原始需求：${originalPrompt}\n\n上游同事已完成的成果：\n${previousContext}\n\n请基于以上内容给出你的专业产出（简明、分条、可执行）。` : `你的角色是「${role.name}」，职责：${role.systemPrompt}\n\n请针对以下需求输出清晰的拆解方案与验收要点：\n${originalPrompt}`;
		const outcome = await this.runSingleWorker({
			workerKind: role.workerKind,
			siteId,
			keyId,
			model: role.preferredModel,
			prompt: stepPrompt,
			history: [],
			signal,
			onDelta: (delta, ttftMs) => {
				step.output += delta;
				step.ttftMs = ttftMs ?? step.ttftMs;
				this.emitStream({
					conversationId,
					messageId,
					kind: "ensemble_update",
					ensemble: structuredClone(ensemble)
				});
			}
		});
		if (outcome.mode === "simulated") {
			step.mode = "simulated";
			step.siteName = `${role.workerKind === "antigravity" ? "反重力" : "中转站"}（演练）`;
			step.output = `[演练模式 · 尚未绑定该角色可用 Key]\n角色「${role.name}」拟使用 ${role.preferredModel} 执行：\n1. 接收目标：“${originalPrompt.slice(0, 60)}”\n2. 按职责执行：${role.systemPrompt}\n3. 绑定一把中转站 sk- 密钥后，此步骤将自动切换为真实流式生成。`;
			step.status = "done";
		} else {
			step.mode = "live";
			step.siteName = outcome.siteName;
			step.output = outcome.text;
			step.status = outcome.ok ? "done" : "error";
			this.db.recordUsage({
				source: "ensemble",
				siteId: outcome.siteId,
				siteName: outcome.siteName,
				model: role.preferredModel,
				promptTokens: outcome.promptTokens,
				completionTokens: outcome.completionTokens,
				costCny: outcome.costCny,
				officialUsd: outcome.officialUsd,
				latencyMs: outcome.durationMs,
				ok: outcome.ok
			});
		}
		step.ttftMs = outcome.ttftMs;
		step.durationMs = outcome.durationMs;
		step.costCny = outcome.costCny;
		ensemble.totalCostCny = ensemble.steps.reduce((acc, s) => acc + s.costCny, 0);
		this.db.updateMessage(messageId, {
			ensemble,
			costCny: ensemble.totalCostCny
		});
		this.emitStream({
			conversationId,
			messageId,
			kind: "ensemble_update",
			ensemble: structuredClone(ensemble)
		});
	}
	async executeArena(params) {
		const leftSiteName = params.left.workerKind === "antigravity" ? "本机反重力" : this.db.getSite(params.left.siteId || "")?.name ?? "通道 A";
		const rightSiteName = params.right.workerKind === "antigravity" ? "本机反重力" : this.db.getSite(params.right.siteId || "")?.name ?? "通道 B";
		const makeSide = (label, cfg, siteName) => ({
			label,
			workerKind: cfg.workerKind,
			siteId: cfg.siteId,
			siteName,
			model: cfg.model,
			status: "running",
			mode: "live",
			content: "",
			ttftMs: null,
			durationMs: 0,
			costCny: 0
		});
		const arena = {
			prompt: params.rawPrompt,
			left: makeSide("通道 A", params.left, leftSiteName),
			right: makeSide("通道 B", params.right, rightSiteName)
		};
		const msg = this.db.addMessage({
			conversationId: params.conversationId,
			sender: "assistant",
			authorName: "双通道实时擂台 PK",
			model: `${params.left.model} vs ${params.right.model}`,
			siteName: `${leftSiteName} vs ${rightSiteName}`,
			content: "正在并行向两个通道发题，实时对比首字速度、回答质量与真实花费…",
			arena
		});
		const runSide = async (side, cfg) => {
			const outcome = await this.runSingleWorker({
				workerKind: cfg.workerKind,
				siteId: cfg.siteId,
				keyId: null,
				model: cfg.model,
				prompt: params.promptWithFiles,
				history: [],
				signal: params.signal,
				onDelta: (delta, ttftMs) => {
					side.content += delta;
					side.ttftMs = ttftMs ?? side.ttftMs;
					this.emitStream({
						conversationId: params.conversationId,
						messageId: msg.id,
						kind: "arena_update",
						arena: structuredClone(arena)
					});
				}
			});
			side.siteName = outcome.siteName;
			side.mode = outcome.mode;
			side.content = outcome.text;
			side.ttftMs = outcome.ttftMs;
			side.durationMs = outcome.durationMs;
			side.costCny = outcome.costCny;
			side.status = outcome.ok ? "done" : "error";
			if (outcome.mode === "live") this.db.recordUsage({
				source: "arena",
				siteId: outcome.siteId,
				siteName: outcome.siteName,
				model: cfg.model,
				promptTokens: outcome.promptTokens,
				completionTokens: outcome.completionTokens,
				costCny: outcome.costCny,
				officialUsd: outcome.officialUsd,
				latencyMs: outcome.durationMs,
				ok: outcome.ok
			});
			this.emitStream({
				conversationId: params.conversationId,
				messageId: msg.id,
				kind: "arena_update",
				arena: structuredClone(arena)
			});
		};
		await Promise.all([runSide(arena.left, params.left), runSide(arena.right, params.right)]);
		const totalCost = arena.left.costCny + arena.right.costCny;
		const totalDuration = Math.max(arena.left.durationMs, arena.right.durationMs);
		const saved = this.db.updateMessage(msg.id, {
			content: params.signal.aborted ? "双通道对比已停止。" : [arena.left, arena.right].some(side => side.status === "error") ? "有通道请求失败，请查看各通道的结果。" : `PK 完成！你可以直观对比两边首字速度、回答质量与真实人民币花费，点击下方 **「🏆 选这家更强」** 留作通道参考。`,
			arena,
			durationMs: totalDuration,
			costCny: totalCost
		});
		this.emitStream({
			conversationId: params.conversationId,
			messageId: msg.id,
			kind: params.signal.aborted ? "aborted" : "complete",
			finalMessage: saved
		});
		return saved;
	}
	pickArenaWinner(messageId, side) {
		const msg = this.db.getMessage(messageId);
		if (!msg?.arena) return;
		msg.arena.left.winner = side === "left";
		msg.arena.right.winner = side === "right";
		this.db.updateMessage(messageId, { arena: msg.arena });
	}
};
module.exports = { ChatService };
