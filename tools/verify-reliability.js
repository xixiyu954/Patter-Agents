"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { ChatService } = require("../out/main/services/chatService.js");
const { consumeResponsesStream, normalizeChatUrl } = require("../out/main/services/responsesProtocol.js");
const { consumeChatCompletionResponse } = require("../out/main/services/agent/sseStreamDecoder.js");
const { PatterAgentToolLoop } = require("../out/main/services/agent/agentToolLoop.js");
const { createProductionModelAdapter } = require("../out/main/services/productionAdapters.js");

const sseHeaders = { "Content-Type": "text/event-stream; charset=utf-8" };
const sse = data => new Response(data, { headers: sseHeaders });
const event = obj => "data: " + JSON.stringify(obj) + "\r\n\r\n";
const delta = content => event({ choices: [{ delta: { content } }] });
const done = "data: [DONE]\n\n";
const output = text => event({ type: "response.output_text.delta", delta: text });
const completed = text => event({ type: "response.completed", response: { output_text: text } });
const call = args => ({ id: "a", type: "function", function: { name: "usage.summary", arguments: args } });
const tools = (...args) => Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: args.map(call) } }] });

function openStream(text) {
	let cancelled = false;
	const body = new ReadableStream({
		start(c) { if (text) c.enqueue(Buffer.from(text)); },
		cancel() { cancelled = true; }
	});
	return { res: sse(body), cancelled: () => cancelled };
}

test("Chat preserves split UTF-8, CRLF, multiline data, usage and unterminated final line", async () => {
	const wire = delta("文🌿") + 'data: {"choices":\ndata: [{"delta":{"content":"字"}}]}\n\n' +
		event({ usage: { prompt_tokens: 3, completion_tokens: 2 } }) + "data: [DONE]";
	const bytes = Buffer.from(wire);
	const stream = new ReadableStream({ start(c) {
		for (const b of bytes) c.enqueue(Uint8Array.of(b));
		c.close();
	} });
	const result = await consumeChatCompletionResponse(sse(stream), { startMs: Date.now() });
	assert.equal(result.content, "文🌿字");
	assert.equal(result.status, "completed");
	assert.deepEqual(result.usage, { promptTokens: 3, completionTokens: 2 });
});

for (const [name, parse, wire] of [
	["Chat", consumeChatCompletionResponse, delta("abc") + done],
	["Responses", consumeResponsesStream, output("a") + completed("abc")]
]) {
	test(name + " finishes without waiting for socket EOF and ignores trailing data", async () => {
		const stream = openStream(wire + delta("late") + output("late"));
		const result = await parse(stream.res, { startMs: Date.now(), idleMs: 500 });
		assert.equal(result.status, "completed");
		assert.equal(result.content, "abc");
		assert.equal(stream.cancelled(), true);
		assert.equal(stream.res.body.locked, false);
	});
	test(name + " stop cancels a pending read and releases the reader", async () => {
		const ctrl = new AbortController();
		const stream = openStream();
		const result = parse(stream.res, { signal: ctrl.signal, idleMs: 500 });
		ctrl.abort();
		await assert.rejects(result, /RUN_CANCELLED/);
		assert.equal(stream.cancelled(), true);
		assert.equal(stream.res.body.locked, false);
	});
	test(name + " idle timeout cancels abandoned stream", async () => {
		const stream = openStream();
		await assert.rejects(parse(stream.res, { idleMs: 10 }), /没有数据/);
		assert.ok(stream.cancelled());
	});
	test(name + " rejects upstream errors and corrupt frames", async () => {
		await assert.rejects(parse(sse(event({ error: { message: "failed" } })), {}), /failed/);
		await assert.rejects(parse(sse('data: {"broken":\n\n' + done), {}), /JSON/);
	});
}

test("Responses handles output index zero and authoritative final arguments", async () => {
	const result = await consumeResponsesStream(sse(
		event({ type: "response.output_item.added", output_index: 0, item: { type: "function_call", name: "test", call_id: "id" } }) +
		event({ type: "response.function_call_arguments.delta", output_index: 0, delta: '{"x":1}' }) +
		completed("")));
	assert.equal(result.toolCalls.length, 1);
	assert.equal(result.toolCalls[0].function.arguments, '{"x":1}');
});
test("Chat normalizes trailing slash or full endpoint", () => {
	for (const suffix of ["", "/", "/responses", "/chat/completions/"]) {
		assert.equal(normalizeChatUrl("https://example.test/v1" + suffix), "https://example.test/v1/chat/completions");
	}
});

function fixture(reply) {
	const requests = [], events = [], statuses = [], usage = [], messages = [];
	const sites = ["a", "b"].map(id => ({ id, name: id, openaiBase: "https://" + id + ".test/v1/", balanceUsd: null }));
	const db = {
		listApiKeys: () => sites.map(s => ({ id: s.id, siteId: s.id, enabled: true })),
		getApiKeyPlain: id => ({ plainKey: "fixture-" + id }),
		listSites: () => sites, listGroups: () => [], listOfficialPrices: () => [], listPurchaseLots: () => [],
		getSite: id => sites.find(s => s.id === id),
		v5: { listAccounts: () => [], getQuotaPoolSettings: () => ({ maxAttempts: 2, autoRelayFailover: true, maxPriceIncreasePercent: 5 }) },
		getConversation: id => ({ id, title: "新会话" }),
		listMessages: () => [...messages],
		listRoles: () => ["one", "two"].map(id => ({ id, name: id, workerKind: "api", preferredModel: "chat" })),
		listTeams: () => [{ id: "team", memberRoleIds: ["one", "two"] }],
		updateConversation: (_, patch) => statuses.push(patch.status),
		addMessage: row => { const msg = { ...row, id: String(messages.length) }; messages.push(msg); return msg; },
		updateMessage: (id, patch) => Object.assign(messages[id], patch),
		getMessage: id => messages[id],
		recordUsage: row => usage.push(row)
	};
	const network = { fetch: async (url, init) => {
		requests.push(url);
		return reply(init, requests.length);
	} };
	const service = new ChatService(db, {}, e => events.push(e), network);
	const input = { conversationId: "conv", workerKind: "api", model: "chat", mode: "single", content: "test", siteId: "a" };
	const send = opts => service.sendMessage({ ...input, ...opts });
	return { db, service, send, requests, events, usage, statuses, messages };
}

test("Missing selected key or site never silently sends to a different credential", async () => {
	const f = fixture(() => sse(delta("wrong") + done));
	await f.send({ siteId: "unknown" });
	await f.send({ siteId: "a", keyId: "b" });
	assert.deepEqual(f.requests, []);
});
test("Failover is still available before any output", async () => {
	const f = fixture((_, n) => n === 1 ? new Response("", { status: 429 }) : sse(delta("ok") + done));
	const { assistantMessage } = await f.send();
	assert.equal(assistantMessage.content, "ok");
	assert.deepEqual(f.requests, ["https://a.test/v1/chat/completions", "https://b.test/v1/chat/completions"]);
});
for (const [model, wire] of [
	["chat", delta("半截")],
	["gpt-6.3-astra", output("半截")],
	["chat", delta("半截") + event({ error: { message: "stopped" } })],
	["gpt-6.3-astra", event({ type: "response.incomplete", response: { output_text: "半截" } })]
]) {
	test(model + " partial output survives interrupted response without replay: " + wire.length, async () => {
		const f = fixture(() => sse(wire));
		const { assistantMessage } = await f.send({ model });
		assert.match(assistantMessage.content, /^半截[\s\S]+失败/);
		assert.equal(f.requests.length, 1);
		assert.equal(f.usage[0].ok, false);
		assert.equal(f.statuses.at(-1), "idle");
	});
}
test("Manual stop preserves text and emits one aborted final message", async () => {
	const stream = openStream(delta("保留"));
	const f = fixture(() => stream.res);
	const result = f.send();
	await new Promise(resolve => setImmediate(resolve));
	f.service.abort("conv");
	const { assistantMessage } = await result;
	assert.match(assistantMessage.content, /^保留[\s\S]+已手动停止/);
	assert.deepEqual(f.events.map(e => e.kind), ["delta", "aborted"]);
	assert.equal(f.requests.length, 1);
});
test("Late cleanup of previous send cannot clear the new controller", async () => {
	const f = fixture();
	const jobs = [];
	f.service.runSingleWorker = params => new Promise(resolve => jobs.push({ signal: params.signal, resolve }));
	const old = f.send(), current = f.send();
	assert.ok(jobs[0].signal.aborted);
	jobs[0].resolve({ mode: "live", text: "stopped" });
	await old;
	assert.equal(f.statuses.at(-1), "running");
	f.service.abort("conv");
	assert.ok(jobs[1].signal.aborted);
	jobs[1].resolve({ mode: "live", text: "stopped" });
	await current;
	assert.equal(f.service.controllers.size, 0);
});
test("Storage errors release conversation ownership", async () => {
	const f = fixture();
	f.db.addMessage = () => { throw new Error("write failed"); };
	await assert.rejects(f.send(), /write failed/);
	assert.equal(f.statuses.at(-1), "idle");
	assert.equal(f.service.controllers.size, 0);
});
test("Approval remains bound to the original conversation and is single-use", async () => {
	const f = fixture(() => sse(delta("ok") + done));
	const { assistantMessage: msg } = await f.send({ mode: "ensemble", requirePlanApproval: true });
	assert.equal(msg.ensemble.status, "awaiting_approval");
	await assert.rejects(f.service.approveEnsemble("other", msg.id));
	const saved = await f.service.approveEnsemble("conv", msg.id);
	assert.equal(saved.ensemble.status, "done");
	await assert.rejects(f.service.approveEnsemble("conv", msg.id));
	assert.equal(f.requests.length, 2);
});
test("Failed plan stops dependent roles without requesting approval", async () => {
	const f = fixture(() => sse(delta("failed")));
	const { assistantMessage: msg } = await f.send({ mode: "ensemble", requirePlanApproval: true });
	assert.equal(msg.ensemble.status, "aborted");
	assert.equal(f.requests.length, 1);
	assert.equal(f.service.pendingEnsembles.size, 0);
});
test("Arena stop does not announce a win", async () => {
	const f = fixture(() => openStream().res);
	const job = f.send({ mode: "arena", arenaLeft: { siteId: "a", workerKind: "api", model: "chat" }, arenaRight: { siteId: "b", workerKind: "api", model: "chat" } });
	await new Promise(resolve => setImmediate(resolve));
	f.service.abort("conv");
	assert.match((await job).assistantMessage.content, /已停止/);
	assert.equal(f.events.at(-1).kind, "aborted");
});

function agentFixture(reply) {
	const reservations = [], attempts = [], settlements = [], events = [], calls = [];
	const db = { v2: { insertRoutingAttempt: row => { attempts.push(row); return { ...row, id: "try-" + attempts.length }; } } };
	const budget = { reserve: (_, amount) => { reservations.push(amount); return { ok: true }; } };
	const settle = { settleAttempt: params => { settlements.push(params); return { id: params.attemptId }; } };
	const loop = new PatterAgentToolLoop(db, {}, null, null, budget, settle, null, { emit() {} }, reply, { emitStream: e => events.push(e) });
	const run = (extra = {}) => loop.runOnlineToolCallingTurns({
		runId: "run", conversationId: "conv", streamingMsgId: "m",
		cand: { siteId: "a", openaiBase: "https://example.test/v1", modelId: "chat", estimatedNanoCny: "25" },
		userContent: "test", activatedBodies: [], historyMessages: [], maxModelTurns: 2,
		signal: new AbortController().signal, executeTool: async name => {
			calls.push(name);
			return { result: { ok: true, summary: "ok" } };
		}, ...extra
	});
	return { run, budget, attempts, reservations, settlements, events, calls };
}
test("Agent checks and records a new budget reservation for each model turn", async () => {
	let n = 0;
	const f = agentFixture(async () => ++n === 1 ? tools("{}") : sse(delta("done") + done));
	assert.equal((await f.run()).finalText, "done");
	assert.deepEqual(f.reservations, [25n, 25n]);
	assert.deepEqual(f.attempts.map(a => a.reservedNanoCny), ["25", "25"]);
	assert.deepEqual(f.settlements.map(a => a.status), ["succeeded", "succeeded"]);
});
test("Agent pauses before sending the next request if budget is exhausted", async () => {
	const f = agentFixture(async () => tools("{}"));
	f.budget.reserve = () => ({ ok: !f.attempts.length });
	assert.equal((await f.run()).waitingBudget, true);
	assert.equal(f.attempts.length, 1);
});
test("Agent refuses incomplete tools and invalid argument batches", async () => {
	for (const response of [tools("{}", "{"), tools("[]"), sse(event({ choices: [{ delta: { tool_calls: [call("{}")] } }] }))]) {
		const f = agentFixture(async () => response);
		await assert.rejects(f.run(), /未完成|参数/);
		assert.deepEqual(f.calls, []);
		assert.deepEqual(f.settlements.map(a => a.status), ["failed"]);
		assert.equal(f.events.at(-1).kind, "aborted");
	}
});
test("Agent does not settle the same attempt twice after a tool error", async () => {
	const f = agentFixture(async () => tools("{}"));
	await assert.rejects(f.run({ executeTool: async () => { throw new Error("tool error"); } }), /tool error/);
	assert.deepEqual(f.settlements.map(a => a.status), ["succeeded"]);
});
test("Native adapter handles JSON content parts and refuses incomplete Responses tools", async () => {
	const { db } = fixture();
	const costRouter = { listCandidates: () => [{ siteId: "a", keyId: "a", openaiBase: "https://a.test/v1", modelId: "gpt-6.3-astra" }] };
	const replies = [Response.json({ choices: [{ message: { content: [{ text: "ok" }] } }] }),
		new Response("", { status: 404 }), Response.json({ status: "incomplete", output: [{ type: "function_call", name: "test" }] })];
	const invoke = createProductionModelAdapter({ db, costRouter, fetchImpl: async () => replies.shift() });
	assert.equal((await invoke({ messages: [] })).text, "ok");
	await assert.rejects(invoke({ messages: [] }), /INCOMPLETE/);
});


test("Native adapter cannot silently switch explicit models", async () => {
	const { db } = fixture();
	const costRouter = { listCandidates: () => [{ siteId: "a", keyId: "a", openaiBase: "https://a.test/v1", modelId: "different" }] };
	let calls = 0;
	const invoke = createProductionModelAdapter({ db, costRouter, fetchImpl: async () => { calls++; throw Error("unexpected"); } });
	await assert.rejects(invoke({ messages: [], manualModelId: "required" }), /NO_MATCHING_MODEL/);
	assert.equal(calls, 0);
});

test("Fleet CLI uses configured paths, Unicode stdin and isolated stdout for both engines", async t => {
	const { createProductionFleetCliAdapters } = require("../out/main/services/productionAdapters");
	const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
	const worktreePath = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "patter cli ")));
	t.after(() => fs.rmSync(worktreePath, { recursive: true, force: true }));
	const win = process.platform === "win32";
	const bin = path.join(worktreePath, win ? "test cli.cmd" : "test cli");
	const script = 'const input=require("fs").readFileSync(0,"utf8"); console.error("not for downstream"); console.log(JSON.stringify([process.argv.slice(2),input]));';
	if (win) {
		fs.writeFileSync(path.join(worktreePath, "stub.js"), script);
		fs.writeFileSync(bin, '@echo off\r\nnode "%~dp0stub.js" %*\r\n');
	} else fs.writeFileSync(bin, "#!/usr/bin/env node\n" + script, { mode: 0o700 });
	const agents = ["ext:codex", "ext:claude-code"].map(id => ({ manifest: { id }, detectedPath: bin, installed: true, enabled: true }));
	const adapters = createProductionFleetCliAdapters({ externalAgentManager: { list: async () => agents } });
	const prompt = "中文交接\nLine two & extra text " + "中".repeat(100);
	for (const [engine, args] of [["codex_cli",["exec","-"]],["claude_cli",["-p"]]]) {
		const result = await adapters[engine]({ worktreePath, prompt });
		assert.equal(result.ok, true, result.summary);
		assert.deepEqual(JSON.parse(result.summary), [args, prompt]);
	}
	agents[0].enabled = false;
	assert.match((await adapters.codex_cli({ worktreePath, prompt })).summary, /停用/);
});

test("Responses can consume JSON translated to Chat by the relay", async () => {
	const { consumeResponsesStream } = require("../out/main/services/responsesProtocol.js");
	const res = await consumeResponsesStream(Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
	assert.equal(res.content, "ok");
	assert.equal(res.status, "completed");
	assert.ok(Number.isFinite(res.ttftMs));
});
