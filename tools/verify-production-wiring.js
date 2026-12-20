"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
	createProductionModelAdapter,
	createProductionVisionProvider,
	createProductionAcpReviewer,
	createProductionImTransport,
	verifyFeishuSignature,
	verifyWecomSignature,
	verifyTelegramSecretToken
} = require("../out/main/services/productionAdapters.js");
const { ImRemoteBridge, getImBridgeStatus } = require("../out/stage12/main/workstation/imRemoteBridge.js");
const { LocalGatewayServer } = require("../out/main/services/gatewayServer.js");

function makeFlags(enabled = []) {
	const set = new Set(enabled);
	return {
		isEnabled: (n) => set.has(n),
		values: () => Object.fromEntries([...set].map((k) => [k, true])),
		testMode: true,
		testDataDir: null
	};
}

function startMockServer(handler) {
	return new Promise((resolve) => {
		const srv = http.createServer((req, res) => {
			const chunks = [];
			req.on("data", (c) => chunks.push(c));
			req.on("end", () => {
				const raw = Buffer.concat(chunks).toString("utf8");
				handler(req, res, raw);
			});
		});
		srv.listen(0, "127.0.0.1", () => {
			const addr = srv.address();
			resolve({
				url: `http://127.0.0.1:${addr.port}`,
				close: () => new Promise((r) => srv.close(r))
			});
		});
	});
}

function makeFakeRouterAndDb(baseUrl, { hasKey = true } = {}) {
	const candidates = [
		{
			siteId: "site-mock",
			siteName: "MockRelay",
			openaiBase: `${baseUrl}/v1`,
			keyId: "key-1",
			accountId: null,
			modelId: "gpt-6.3-astra",
			effectiveCnyPerOfficialUsd: 0.5
		},
		{
			siteId: "site-mock",
			siteName: "MockRelay",
			openaiBase: `${baseUrl}/v1`,
			keyId: "key-1",
			accountId: null,
			modelId: "claude-opus-5-5",
			effectiveCnyPerOfficialUsd: 0.7
		}
	];
	const costRouter = {
		listCandidates: (params) => {
			if (params?.manualModelId) {
				return candidates.filter((c) => c.modelId.toLowerCase() === params.manualModelId.toLowerCase());
			}
			return candidates;
		}
	};
	const settings = new Map();
	const db = {
		getApiKeyPlain: (id) => (hasKey && id === "key-1" ? { plainKey: "test-relay-fixture-key" } : null),
		getSetting: (k, fb = "") => (settings.has(k) ? settings.get(k) : fb),
		setSetting: (k, v) => settings.set(k, String(v)),
		listSites: () => [],
		listPurchaseLots: () => [],
		listGroups: () => [],
		listOfficialPrices: () => [],
		listApiKeys: () => [],
		v5: { listAccounts: () => [], getAccountSecretPlain: () => null }
	};
	return { db, costRouter, settings };
}

test("PROD-MODEL-01 fails closed with NO_ACTIVE_API_KEY when no key configured", async () => {
	const { db, costRouter } = makeFakeRouterAndDb("http://127.0.0.1:1", { hasKey: false });
	const callModel = createProductionModelAdapter({ db, costRouter, flags: makeFlags(["protocolCompat"]) });
	await assert.rejects(
		() => callModel({
			tier: "reasoning",
			systemPrompt: "sys",
			messages: [{ role: "user", content: "hi" }],
			tools: [],
			signal: new AbortController().signal
		}),
		/NO_ACTIVE_API_KEY/
	);
});

test("PROD-MODEL-02 routes via costRouter, encodes/decodes dotted tool names, and returns ModelTurnResponse", async () => {
	let receivedBody = null;
	let receivedAuth = null;
	const srv = await startMockServer((req, res, raw) => {
		receivedAuth = req.headers.authorization;
		receivedBody = JSON.parse(raw);
		const toolNameOnWire = receivedBody.tools[0].function.name;
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({
			choices: [{
				finish_reason: "tool_calls",
				message: {
					content: "calling grep",
					tool_calls: [{
						id: "call_abc",
						type: "function",
						function: { name: toolNameOnWire, arguments: JSON.stringify({ pattern: "hello" }) }
					}]
				}
			}],
			usage: { prompt_tokens: 100, completion_tokens: 20 }
		}));
	});
	try {
		const { db, costRouter } = makeFakeRouterAndDb(srv.url);
		const callModel = createProductionModelAdapter({ db, costRouter, flags: makeFlags(["protocolCompat"]) });
		const out = await callModel({
			tier: "reasoning",
			systemPrompt: "sys",
			messages: [{ role: "user", content: "search hello" }],
			tools: [{ name: "workspace.grep", description: "grep", inputSchema: { type: "object", properties: { pattern: { type: "string" } } } }],
			signal: new AbortController().signal
		});
		assert.equal(receivedAuth, "Bearer test-relay-fixture-key");
		assert.equal(receivedBody.model, "gpt-6.3-astra");
		assert.ok(!receivedBody.tools[0].function.name.includes("."), "dotted tool name encoded on wire");
		assert.equal(out.finishReason, "tool_calls");
		assert.equal(out.toolCalls.length, 1);
		assert.equal(out.toolCalls[0].toolName, "workspace.grep");
		assert.deepEqual(out.toolCalls[0].args, { pattern: "hello" });
	} finally {
		await srv.close();
	}
});

test("PROD-VISION-01 refuses capture without verified target window & validates multimodal plan", async () => {
	let sawImageUrl = false;
	const srv = await startMockServer((_req, res, raw) => {
		const body = JSON.parse(raw);
		const userContent = body.messages[1].content;
		sawImageUrl = Array.isArray(userContent) && userContent.some((p) => p.type === "image_url");
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({
			choices: [{
				finish_reason: "stop",
				message: {
					content: JSON.stringify({
						done: false,
						mode: "vision",
						reasoning: "click submit",
						action: { type: "click", x: 120, y: 80 }
					})
				}
			}]
		}));
	});
	try {
		const { db, costRouter } = makeFakeRouterAndDb(srv.url);
		const provider = createProductionVisionProvider({ db, costRouter, flags: makeFlags([]) });
		await assert.rejects(() => provider.captureScreenPngBase64(undefined), /GUI_CAPTURE_TARGET_REQUIRED|GUI_WINDOWS_ONLY/);
		const plan = await provider.planNextGuiAction({
			goal: "click submit",
			foreground: { windowHandle: "1", processId: 10, processName: "notepad.exe", title: "Note", bounds: { x: 0, y: 0, width: 400, height: 300 } },
			uiaControls: [],
			screenshotBase64: "iVBORw0KGgo=",
			history: [],
			signal: new AbortController().signal
		});
		assert.equal(sawImageUrl, true);
		assert.equal(plan.done, false);
		assert.equal(plan.mode, "vision");
		assert.equal(plan.action.type, "click");
	} finally {
		await srv.close();
	}
});

test("PROD-ACP-01 routes heterogeneous reviewer model excluding generatorModel", async () => {
	let usedModel = null;
	const srv = await startMockServer((_req, res, raw) => {
		usedModel = JSON.parse(raw).model;
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({
			choices: [{
				finish_reason: "stop",
				message: {
					content: JSON.stringify({ passed: true, blockingIssues: [], summary: "LGTM" })
				}
			}]
		}));
	});
	try {
		const { db, costRouter } = makeFakeRouterAndDb(srv.url);
		let delegatedOpts = null;
		const fakeStage3 = {
			acpReview: async (opts) => {
				delegatedOpts = opts;
				const raw = await opts.invokeReviewer(opts.reviewerModel, "diff prompt");
				return JSON.parse(raw);
			}
		};
		const acpReview = createProductionAcpReviewer({ db, costRouter, flags: makeFlags([]), stage3: fakeStage3 });
		const diff = "+hello\n";
		const res = await acpReview({
			generatorModel: "gpt-6.3-astra",
			reviewerModel: "claude-opus-5-5",
			reviewBundle: {
				taskId: "t1",
				candidateCommit: "abc",
				changedFiles: ["a.ts"],
				diffStat: "1 file",
				unifiedDiff: diff,
				diffHash: crypto.createHash("sha256").update(diff).digest("hex")
			}
		}, { signal: new AbortController().signal });
		assert.equal(usedModel, "claude-opus-5-5");
		assert.notEqual(usedModel, delegatedOpts.generatorModel);
		assert.equal(res.passed, true);
	} finally {
		await srv.close();
	}
});

test("PROD-IM-01 official signatures, dedup, fail-closed unconfigured, and gateway webhook route", async () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "patter-im-prod-"));
	try {
		// Verify signature helpers for all 3 official providers
		const fsSig = crypto.createHash("sha256").update("1700000000" + "nonce1" + "enc-key" + '{"ok":1}').digest("hex");
		assert.equal(verifyFeishuSignature("1700000000", "nonce1", "enc-key", '{"ok":1}', fsSig), true);
		assert.equal(verifyFeishuSignature("1700000000", "nonce1", "enc-key", '{"ok":2}', fsSig), false);

		const wcSig = crypto.createHash("sha1").update(["tok", "1700", "nn", "enc"].sort().join("")).digest("hex");
		assert.equal(verifyWecomSignature("tok", "1700", "nn", "enc", wcSig), true);
		assert.equal(verifyWecomSignature("tok", "1700", "nn", "tampered", wcSig), false);

		assert.equal(verifyTelegramSecretToken("super-secret-token-1234", "super-secret-token-1234"), true);
		assert.equal(verifyTelegramSecretToken("super-secret-token-1234", "wrong-token-12345678901"), false);

		const { db } = makeFakeRouterAndDb("http://127.0.0.1:1");
		const enqueued = [];
		const transport = createProductionImTransport({
			db,
			vault: null,
			dataDir: tmpDir,
			workflowSchedulerEnabled: () => true,
			workflowExists: (id) => id === "wf-daily",
			enqueueWorkflow: async (req) => { enqueued.push(req); return { workflowId: req.workflowId, status: "queued" }; }
		});
		const bridge = new ImRemoteBridge({ transport });

		// Unconfigured -> wired=true, enabled=false, IM_CHANNEL_NOT_CONFIGURED
		const st0 = getImBridgeStatus({
			imRemoteBridge: true,
			workflowScheduler: true,
			transportWired: bridge.isTransportWired,
			configured: bridge.isConfigured()
		});
		assert.equal(st0.wired, true);
		assert.equal(st0.enabled, false);
		assert.equal(st0.reason, "IM_CHANNEL_NOT_CONFIGURED");

		// Configure Telegram channel
		const secret = "telegram-secret-header-token-2026";
		db.setSetting("stage5.imConfig", JSON.stringify({
			enabled: true,
			provider: "telegram",
			signingSecret: secret,
			allowedSenderIds: ["9001"],
			allowedChatIds: ["5001"],
			commandMap: { daily: "wf-daily" },
			allowStatusReply: false
		}));
		assert.equal(bridge.isConfigured(), true);

		const nowSec = Math.floor(Date.now() / 1000);
		const tgPayload = JSON.stringify({
			update_id: 777,
			message: { message_id: 1, date: nowSec, from: { id: 9001 }, chat: { id: 5001 }, text: "/run daily report" }
		});
		// Bad secret -> 403
		const badRes = await transport.handleHttpWebhook({
			provider: "telegram",
			headers: { "x-telegram-bot-api-secret-token": "bad" },
			query: {},
			rawBody: tgPayload
		});
		assert.equal(badRes.status, 403);
		assert.equal(badRes.body.reason, "IM_INVALID_SIGNATURE");

		// Good secret -> 200 & enqueued once
		const okRes = await transport.handleHttpWebhook({
			provider: "telegram",
			headers: { "x-telegram-bot-api-secret-token": secret },
			query: {},
			rawBody: tgPayload
		});
		assert.equal(okRes.status, 200);
		assert.equal(okRes.body.accepted, true);
		assert.equal(enqueued.length, 1);
		assert.equal(enqueued[0].workflowId, "wf-daily");
		assert.equal(enqueued[0].argsText, "report");

		// Replay same update_id -> IM_DUPLICATE
		const dupRes = await transport.handleHttpWebhook({
			provider: "telegram",
			headers: { "x-telegram-bot-api-secret-token": secret },
			query: {},
			rawBody: tgPayload
		});
		assert.equal(dupRes.status, 403);
		assert.equal(dupRes.body.reason, "IM_DUPLICATE");

		// Gateway route check: disabled when flag off, live when flag on
		const gw = new LocalGatewayServer(db);
		gw.setImWebhookHandler((info) => transport.handleHttpWebhook(info));
		await gw.start(0);
		try {
			const offResp = await fetch(`http://127.0.0.1:${gw.port}/im/webhook/telegram`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: tgPayload
			});
			assert.equal(offResp.status, 503);

			gw.setFeatureFlags(makeFlags(["imRemoteBridge"]));
			const tgPayload2 = JSON.stringify({
				update_id: 778,
				message: { message_id: 2, date: nowSec, from: { id: 9001 }, chat: { id: 5001 }, text: "/run daily sync" }
			});
			const onResp = await fetch(`http://127.0.0.1:${gw.port}/im/webhook/telegram`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-telegram-bot-api-secret-token": secret
				},
				body: tgPayload2
			});
			assert.equal(onResp.status, 200);
			assert.equal(enqueued.length, 2);
		} finally {
			await gw.stop();
		}
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("PROD-RESPONSES-01 gpt-6.3-astra preserves xhigh + 1M + 128K output without silent downgrade", () => {
	const { resolveModelCapabilityProfile, buildUpstreamReasoningPayload, trimHistoryToContextBudget } = require("../out/shared/modelCapabilities.js");
	const { normalizeResponsesUrl, buildResponsesPayload } = require("../out/main/services/responsesProtocol.js");
	const cap = resolveModelCapabilityProfile("gpt-6.3-astra", "api");
	assert.equal(cap.protocol, "openai-responses");
	assert.equal(cap.nativeContextTokens, 1000000);
	assert.equal(cap.nativeMaxOutputTokens, 128000);
	assert.equal(cap.defaultEffort, "xhigh");
	assert.equal(cap.defaultContextBudgetK, 1000);
	assert.ok(cap.supportedContextBudgets.includes(256));
	assert.ok(cap.supportedContextBudgets.includes(1000));

	const respPatch = buildUpstreamReasoningPayload(cap, "xhigh", "openai-responses");
	assert.deepEqual(respPatch, { reasoning: { effort: "xhigh" }, max_output_tokens: 128000 });
	const chatPatch = buildUpstreamReasoningPayload(cap, "xhigh", "openai-chat");
	assert.equal(chatPatch.reasoning_effort, "xhigh");

	assert.equal(normalizeResponsesUrl("https://vip.auto-code.net/v1"), "https://vip.auto-code.net/v1/responses");
	assert.equal(normalizeResponsesUrl("https://vip.auto-code.net/v1/chat/completions"), "https://vip.auto-code.net/v1/responses");

	const payload = buildResponsesPayload({
		model: "gpt-6.3-astra",
		messages: [
			{ role: "system", content: "You are Patter." },
			{ role: "user", content: "Design v6." },
			{ role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "workspace__grep", arguments: "{\"q\":\"x\"}" } }] },
			{ role: "tool", tool_call_id: "c1", content: "matched" }
		],
		tools: [{ type: "function", function: { name: "workspace__grep", description: "grep", parameters: { type: "object" } } }],
		reasoningEffort: "xhigh",
		maxOutputTokens: 128000,
		stream: true
	});
	assert.equal(payload.instructions, "You are Patter.");
	assert.deepEqual(payload.reasoning, { effort: "xhigh" });
	assert.equal(payload.max_output_tokens, 128000);
	assert.equal(payload.tools[0].name, "workspace__grep");
	assert.equal(payload.input.some((i) => i.type === "function_call" && i.call_id === "c1"), true);
	assert.equal(payload.input.some((i) => i.type === "function_call_output" && i.call_id === "c1"), true);

	const trimmed = trimHistoryToContextBudget({
		history: [],
		currentPromptTokens: 1000,
		contextBudgetK: 1000,
		nativeContextTokens: 1000000,
		reasoningEffort: "xhigh",
		maxOutputTokens: 128000
	});
	assert.equal(trimmed.meter.reservedOutputTokens, 128000);
	assert.ok(trimmed.meter.remainingInputTokens > 850000);
});

test("PROD-RESPONSES-02 consumes /v1/responses SSE deltas, tool calls, usage, and marks abnormal EOF interrupted", async () => {
	const { consumeResponsesStream } = require("../out/main/services/responsesProtocol.js");
	const encoder = new TextEncoder();
	const makeSseRes = (chunks) => new Response(
		new ReadableStream({
			start(controller) {
				for (const c of chunks) controller.enqueue(encoder.encode(c));
				controller.close();
			}
		}),
		{ status: 200, headers: { "Content-Type": "text/event-stream" } }
	);

	const deltas = [];
	const okRes = makeSseRes([
		'data: {"type":"response.output_text.delta","delta":"天青"}\n\n',
		'data: {"type":"response.output_text.delta","delta":"听雨"}\n\n',
		'data: {"type":"response.output_item.added","item":{"type":"function_call","id":"fc_1","call_id":"call_9","name":"fs_read","arguments":""}}\n\n',
		'data: {"type":"response.function_call_arguments.delta","item_id":"fc_1","delta":"{\\"path\\":\\"a.ts\\"}"}\n\n',
		'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":500,"output_tokens":320,"output_tokens_details":{"reasoning_tokens":210}}}}\n\n'
	]);
	const parsed = await consumeResponsesStream(okRes, { onTextDelta: (d) => deltas.push(d) });
	assert.equal(parsed.content, "天青听雨");
	assert.deepEqual(deltas, ["天青", "听雨"]);
	assert.equal(parsed.status, "completed");
	assert.equal(parsed.terminalReceived, true);
	assert.equal(parsed.usage.promptTokens, 500);
	assert.equal(parsed.usage.completionTokens, 320);
	assert.equal(parsed.usage.reasoningTokens, 210);
	assert.equal(parsed.toolCalls.length, 1);
	assert.equal(parsed.toolCalls[0].id, "call_9");
	assert.equal(parsed.toolCalls[0].function.name, "fs_read");

	const truncatedRes = makeSseRes([
		'data: {"type":"response.output_text.delta","delta":"半截输出"}\n\n'
	]);
	const interrupted = await consumeResponsesStream(truncatedRes);
	assert.equal(interrupted.status, "interrupted");
	assert.equal(interrupted.terminalReceived, false);
});
