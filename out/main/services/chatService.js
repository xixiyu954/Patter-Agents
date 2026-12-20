// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/chatService.ts
let node_child_process = require("node:child_process");
const { computeSiteUnitPrice } = require("../../shared/pricingMath.js");
const { buildUpstreamReasoningPayload, clampPolicyToProfile, estimateTextTokens, resolveModelCapabilityProfile, trimHistoryToContextBudget } = require("../../shared/modelCapabilities.js");
const { normalizeResponsesUrl, buildResponsesPayload, consumeResponsesStream } = require("./responsesProtocol.js");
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
	}
	setFeatureFlags(flags) {
		this.flags = flags;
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
		if (ctrl) {
			ctrl.abort();
			this.controllers.delete(conversationId);
		}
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
		return new Promise((resolve) => {
			const child = (0, node_child_process.spawn)(env.antigravity.cliPath, [
				"-p",
				prompt,
				"--output-format",
				"text",
				"--mode",
				"plan"
			], {
				windowsHide: true,
				stdio: [
					"ignore",
					"pipe",
					"pipe"
				]
			});
			let full = "";
			let errOut = "";
			let ttftMs = null;
			const onAbort = () => {
				try {
					child.kill();
				} catch {}
			};
			signal.addEventListener("abort", onAbort, { once: true });
			const timer = setTimeout(() => {
				try {
					child.kill();
				} catch {}
			}, 9e4);
			child.stdout.on("data", (buf) => {
				const chunk = buf.toString("utf8");
				if (!chunk) return;
				if (ttftMs === null) ttftMs = Date.now() - start;
				full += chunk;
				onDelta(chunk, ttftMs);
			});
			child.stderr.on("data", (buf) => {
				errOut += buf.toString("utf8");
			});
			child.on("close", (code) => {
				clearTimeout(timer);
				signal.removeEventListener("abort", onAbort);
				const durationMs = Date.now() - start;
				if (signal.aborted) {
					resolve({
						ok: false,
						mode: "live",
						siteId: null,
						siteName,
						text: full ? `${full}\n\n[已手动停止生成]` : "[已手动停止生成]",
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
					text: `反重力 CLI 未返回正文（退出码 ${code ?? "未知"}）。${errOut ? `\n${errOut.trim().slice(0, 260)}` : ""}`,
					promptTokens: 0,
					completionTokens: 0,
					costCny: 0,
					officialUsd: 0,
					ttftMs,
					durationMs
				});
			});
		});
	}
	async streamRelayApi(params) {
		const start = Date.now();
		const allKeys = this.db.listApiKeys().filter((k) => k.enabled);
		const allAccounts = this.db.v5.listAccounts({ ownerKind: "relay" }).filter((a) => a.enabled && a.authKind === "api-key" && (a.healthState === "ready" || a.healthState === "unknown"));
		const poolSettings = this.db.v5.getQuotaPoolSettings();
		const sites = this.db.listSites();
		const siteMap = new Map(sites.map((s) => [s.id, s]));
		const groups = this.db.listGroups();
		const lots = this.db.listPurchaseLots();
		const unitMap = new Map(sites.map((s) => [s.id, computeSiteUnitPrice(s, lots).unitPriceCnyPerUsd]));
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
		const seenCredentials = /* @__PURE__ */ new Set();
		const allCandidates = [...keyCandidates, ...accountCandidates].filter((c) => {
			const fingerprint = `${c.siteId}\0${c.plainKey}`;
			if (seenCredentials.has(fingerprint)) return false;
			seenCredentials.add(fingerprint);
			return true;
		});
		const primary = (params.keyId ? allCandidates.find((c) => c.keyId === params.keyId || c.accountId === params.keyId) : null) ?? (params.siteId ? allCandidates.find((c) => c.siteId === params.siteId) : null) ?? allCandidates[0];
		if (!primary) return {
			ok: false,
			mode: "simulated",
			siteId: params.siteId,
			siteName: "未绑定密钥",
			text: [
				"当前还没有保存该中转站的 API 密钥（`sk-...`）。",
				"• 点底部状态栏 **「站点与 Key」** 贴一把 Key 即可开启真实流式对话；",
				"• 或者直接把左下角切到 **「反重力（本机）」**，无需 Key 立刻就能聊！"
			].join("\n"),
			promptTokens: 0,
			completionTokens: 0,
			costCny: 0,
			officialUsd: 0,
			ttftMs: null,
			durationMs: Date.now() - start
		};
		const priceOf = (c) => {
			const group = c.groupId ? groups.find((g) => g.id === c.groupId) : null;
			return (unitMap.get(c.siteId) ?? 7.25) * (group?.multiplier ?? 1);
		};
		const latencyOf = (c) => siteMap.get(c.siteId)?.lastProbeLatencyMs ?? Number.MAX_SAFE_INTEGER;
		const compareCandidates = (a, b) => {
			if (poolSettings.strategy === "cost") return priceOf(a) - priceOf(b) || a.priority - b.priority;
			if (poolSettings.strategy === "latency") return latencyOf(a) - latencyOf(b) || priceOf(a) - priceOf(b);
			if (poolSettings.strategy === "priority") return a.priority - b.priority || priceOf(a) - priceOf(b);
			return a.priority - b.priority || latencyOf(a) - latencyOf(b) || priceOf(a) - priceOf(b);
		};
		const sameCredential = (a, b) => Boolean(a.keyId && a.keyId === b.keyId || a.accountId && a.accountId === b.accountId);
		const supportsModel = (c) => {
			const siteGroups = groups.filter((g) => g.siteId === c.siteId && g.billingMode === "token" && g.models.length > 0);
			return siteGroups.length === 0 || siteGroups.some((g) => g.models.some((m) => m.toLowerCase() === params.model.toLowerCase()));
		};
		const candidates = [primary];
		if (poolSettings.autoKeyFailover) candidates.push(...allCandidates.filter((c) => c.siteId === primary.siteId && !sameCredential(c, primary)).sort(compareCandidates));
		if (poolSettings.autoRelayFailover) {
			const maxRelayPrice = priceOf(primary) * (1 + poolSettings.maxPriceIncreasePercent / 100);
			candidates.push(...allCandidates.filter((c) => c.siteId !== primary.siteId && supportsModel(c) && priceOf(c) <= maxRelayPrice + 1e-9 && !candidates.some((existing) => sameCredential(existing, c))).sort(compareCandidates));
		}
		const maxTries = Math.max(1, Math.min(poolSettings.maxAttempts, candidates.length));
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
		let lastFailure = null;
		for (let idx = 0; idx < maxTries; idx++) {
			const pickedCredential = candidates[idx];
			const plainKey = pickedCredential.plainKey;
			const site = siteMap.get(pickedCredential.siteId);
			if (!plainKey || !site || !site.openaiBase) {
				lastFailure = {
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
				continue;
			}
			try {
				const fetchFn = this.network ? (u, init) => this.network.fetch(u, init) : (u, init) => fetch(u, init);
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
					if (respRes.status !== 404 && respRes.status !== 405 && respRes.status !== 501) {
						res = respRes;
						usedResponses = true;
					}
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
					res = await fetchFn(`${site.openaiBase}/chat/completions`, {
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
						if (!retryBody && bodyObj.stream_options) {
							const { stream_options: _s, ...withoutStreamOpts } = bodyObj;
							retryBody = withoutStreamOpts;
						}
						if (retryBody) {
							res = await fetchFn(`${site.openaiBase}/chat/completions`, {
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
				if (!res.ok) {
					const errBody = await res.text().catch(() => "");
					lastFailure = {
						ok: false,
						mode: "live",
						siteId: site.id,
						siteName: site.name,
						text: `${site.name} 返回 HTTP ${res.status}：\n${errBody.slice(0, 350)}`,
						promptTokens: 0,
						completionTokens: 0,
						costCny: 0,
						officialUsd: 0,
						ttftMs: null,
						durationMs: Date.now() - start
					};
					if (pickedCredential.accountId) {
						if (res.status === 401 || res.status === 403) this.db.v5.updateAccount(pickedCredential.accountId, { healthState: "auth_required" });
						else if (res.status === 402 || res.status === 429 || res.status >= 500) this.db.v5.markAccountCooldown(pickedCredential.accountId, poolSettings.cooldownSeconds, `HTTP ${res.status}: ${errBody.slice(0, 180)}`);
					}
					if ((res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429 || res.status >= 500) && idx + 1 < maxTries) continue;
					return lastFailure;
				}
				let full = "";
				let ttftMs = null;
				let promptTokens = 0;
				let completionTokens = 0;
				if (usedResponses) {
					const parsedResp = await consumeResponsesStream(res, {
						startMs: start,
						signal: params.signal,
						onTextDelta: (delta, t) => {
							if (ttftMs === null) ttftMs = t;
							full += delta;
							params.onDelta(delta, ttftMs);
						}
					});
					promptTokens = parsedResp.usage.promptTokens;
					completionTokens = parsedResp.usage.completionTokens;
					if (parsedResp.status === "incomplete" && parsedResp.incompleteReason) {
						const note = `\n\n> [提示：上游返回未完整状态（${parsedResp.incompleteReason}），已保留已生成正文]`;
						full += note;
						params.onDelta(note, ttftMs ?? Date.now() - start);
					}
				} else if ((res.headers.get("content-type") || "").includes("text/event-stream") && res.body) {
					const reader = res.body.getReader();
					const decoder = new TextDecoder();
					let buffer = "";
					while (true) {
						const { done, value } = await reader.read();
						if (done) break;
						buffer += decoder.decode(value, { stream: true });
						const lines = buffer.split(/\r?\n/);
						buffer = lines.pop() ?? "";
						for (const rawLine of lines) {
							const line = rawLine.trim();
							if (!line.startsWith("data:")) continue;
							const payload = line.slice(5).trim();
							if (!payload || payload === "[DONE]") continue;
							try {
								const json = JSON.parse(payload);
								const delta = json.choices?.[0]?.delta?.content;
								if (delta) {
									if (ttftMs === null) ttftMs = Date.now() - start;
									full += delta;
									params.onDelta(delta, ttftMs);
								}
								if (json.usage) {
									promptTokens = json.usage.prompt_tokens ?? promptTokens;
									completionTokens = json.usage.completion_tokens ?? completionTokens;
								}
							} catch {}
						}
					}
				} else {
					const json = await res.json();
					full = json.choices?.[0]?.message?.content?.trim() || "";
					ttftMs = Date.now() - start;
					if (full) params.onDelta(full, ttftMs);
					promptTokens = json.usage?.prompt_tokens ?? 0;
					completionTokens = json.usage?.completion_tokens ?? 0;
				}
				if (promptTokens === 0) promptTokens = Math.ceil(params.prompt.length / 3);
				if (completionTokens === 0) completionTokens = Math.ceil(full.length / 3);
				const { costCny, officialUsd } = this.estimatePricing(site.id, pickedCredential.groupId, params.model, promptTokens, completionTokens);
				if (pickedCredential.accountId) this.db.v5.updateAccount(pickedCredential.accountId, { healthState: "ready" });
				return {
					ok: true,
					mode: "live",
					siteId: site.id,
					siteName: site.name,
					text: full || "（模型未返回内容）",
					promptTokens,
					completionTokens,
					costCny,
					officialUsd,
					ttftMs,
					durationMs: Date.now() - start
				};
			} catch (err) {
				const aborted = params.signal.aborted;
				lastFailure = {
					ok: false,
					mode: "live",
					siteId: site.id,
					siteName: site.name,
					text: aborted ? "[已手动停止生成]" : `请求 ${site.name} 失败：${err instanceof Error ? err.message : String(err)}`,
					promptTokens: 0,
					completionTokens: 0,
					costCny: 0,
					officialUsd: 0,
					ttftMs: null,
					durationMs: Date.now() - start
				};
				if (!aborted && pickedCredential.accountId) this.db.v5.markAccountCooldown(pickedCredential.accountId, poolSettings.cooldownSeconds, err instanceof Error ? err.message : String(err));
				if (aborted || idx + 1 >= maxTries) return lastFailure;
			}
		}
		return lastFailure ?? {
			ok: false,
			mode: "live",
			siteId: params.siteId,
			siteName: "未知站点",
			text: "所有可用中转站通道均请求失败。",
			promptTokens: 0,
			completionTokens: 0,
			costCny: 0,
			officialUsd: 0,
			ttftMs: null,
			durationMs: Date.now() - start
		};
	}
	async runSingleWorker(params) {
		if (params.workerKind === "antigravity") return this.streamAntigravityCli(params.prompt, params.signal, params.onDelta);
		return this.streamRelayApi(params);
	}
	async sendMessage(input) {
		const conv = this.db.getConversation(input.conversationId);
		if (!conv) throw new Error("会话不存在");
		const cleanContent = input.content.trim();
		if (!cleanContent) throw new Error("请输入内容");
		this.abort(conv.id);
		const ctrl = new AbortController();
		this.controllers.set(conv.id, ctrl);
		const existing = this.db.listMessages(conv.id);
		const nextTitle = !existing.some((m) => m.sender === "user") && conv.title.startsWith("新会话") ? cleanContent.replace(/^@\S+\s*/, "").slice(0, 22) || conv.title : conv.title;
		this.db.updateConversation(conv.id, {
			title: nextTitle,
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
		try {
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
			const roles = this.db.listRoles();
			let delegatedRole;
			if (input.delegatedRoleId) delegatedRole = roles.find((r) => r.id === input.delegatedRoleId);
			else {
				const m = cleanContent.match(/@([^\s]+)/);
				if (m) delegatedRole = roles.find((r) => r.name === m[1] || r.name.includes(m[1]));
			}
			const effectiveWorker = delegatedRole ? delegatedRole.workerKind : input.workerKind;
			const effectiveModel = delegatedRole ? delegatedRole.preferredModel : input.model;
			const effectivePrompt = delegatedRole ? `你现在的角色是「${delegatedRole.name}」。职责：${delegatedRole.systemPrompt}\n\n用户请求：${promptWithFiles}` : promptWithFiles;
			const placeholder = this.db.addMessage({
				conversationId: conv.id,
				sender: "assistant",
				authorName: delegatedRole ? delegatedRole.name : effectiveWorker === "antigravity" ? "本机反重力" : "中转站助手",
				authorWorker: effectiveWorker,
				model: effectiveModel,
				siteName: effectiveWorker === "antigravity" ? "本机反重力" : "连接中…",
				content: ""
			});
			const outcome = await this.runSingleWorker({
				workerKind: effectiveWorker,
				siteId: input.siteId,
				keyId: input.keyId,
				model: effectiveModel,
				prompt: effectivePrompt,
				reasoningEffort: input.reasoningEffort ?? conv.reasoningEffort,
				contextBudgetK: input.contextBudgetK ?? conv.contextBudgetK,
				history: existing,
				signal: ctrl.signal,
				onDelta: (delta, ttftMs) => {
					this.emitStream({
						conversationId: conv.id,
						messageId: placeholder.id,
						kind: "delta",
						textDelta: delta,
						ttftMs
					});
				}
			});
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
			const finalMessage = this.db.updateMessage(placeholder.id, {
				content: outcome.text,
				siteName: outcome.siteName,
				delegation,
				ttftMs: outcome.ttftMs,
				durationMs: outcome.durationMs,
				costCny: outcome.costCny
			});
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
			this.emitStream({
				conversationId: conv.id,
				messageId: finalMessage.id,
				kind: ctrl.signal.aborted ? "aborted" : "complete",
				finalMessage
			});
			return {
				userMessage,
				assistantMessage: finalMessage
			};
		} finally {
			this.controllers.delete(conv.id);
			try {
				this.db.updateConversation(conv.id, { status: "idle" });
			} catch {}
		}
	}
	async executeEnsemble(params) {
		const team = this.db.listTeams().find((t) => t.id === params.teamId) ?? this.db.listTeams()[0];
		const allRoles = this.db.listRoles();
		const teamRoles = (team?.memberRoleIds ?? [
			"role-planner",
			"role-coder",
			"role-reviewer"
		]).map((id) => allRoles.find((r) => r.id === id)).filter((r) => Boolean(r)).slice(0, 3);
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
		if (params.requirePlanApproval && teamRoles.length > 1) {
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
		if (!pending || !msg?.ensemble) throw new Error("未找到待批准的合奏任务");
		this.pendingEnsembles.delete(messageId);
		const ctrl = new AbortController();
		this.controllers.set(conversationId, ctrl);
		this.db.updateConversation(conversationId, { status: "running" });
		try {
			const ensemble = msg.ensemble;
			ensemble.status = "running";
			return await this.finishRemainingEnsembleSteps(conversationId, messageId, ensemble, pending.teamRoles, pending.promptWithFiles, pending.siteId, pending.keyId, ctrl.signal);
		} finally {
			this.controllers.delete(conversationId);
			try {
				this.db.updateConversation(conversationId, { status: "idle" });
			} catch {}
		}
	}
	async finishRemainingEnsembleSteps(conversationId, messageId, ensemble, teamRoles, promptWithFiles, siteId, keyId, signal) {
		let accumulatedContext = ensemble.steps[0]?.output ?? "";
		for (let i = 1; i < teamRoles.length; i++) {
			if (signal.aborted) break;
			await this.runEnsembleStep(conversationId, messageId, ensemble, i, teamRoles[i], promptWithFiles, accumulatedContext, siteId, keyId, signal);
			accumulatedContext += `\n\n【${teamRoles[i].name}产出】\n${ensemble.steps[i].output}`;
		}
		ensemble.status = signal.aborted ? "aborted" : "done";
		const totalDuration = ensemble.steps.reduce((acc, s) => acc + s.durationMs, 0);
		const hasSimulated = ensemble.steps.some((s) => s.mode === "simulated");
		const summaryText = signal.aborted ? "团队合奏已中止。" : `已完成 **${ensemble.steps.length} 个角色合奏**（总耗时 ${(totalDuration / 1e3).toFixed(1)} 秒，实付 ¥${ensemble.totalCostCny.toFixed(4)}）。点击上方任意角色标签可查看其完整产出。${hasSimulated ? "\n提示：部分角色因尚未绑定中转站 Key 以「演练模式」呈现，在底栏「站点与 Key」贴一把 Key 即可全员真调。" : ""}`;
		const saved = this.db.updateMessage(messageId, {
			content: summaryText,
			ensemble,
			durationMs: totalDuration,
			costCny: ensemble.totalCostCny
		});
		this.emitStream({
			conversationId,
			messageId,
			kind: signal.aborted ? "aborted" : "complete",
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
			content: `PK 完成！你可以直观对比两边首字速度、回答质量与真实人民币花费，点击下方 **「🏆 选这家更强」** 留作通道参考。`,
			arena,
			durationMs: totalDuration,
			costCny: totalCost
		});
		this.emitStream({
			conversationId: params.conversationId,
			messageId: msg.id,
			kind: "complete",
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
