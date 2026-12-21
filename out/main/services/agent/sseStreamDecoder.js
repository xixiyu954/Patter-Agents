// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/agent/sseStreamDecoder.ts
// src/main/services/agent/sseStreamDecoder.ts
const { readEventStream } = require("../eventStream.js");

function messageText(value) {
	if (Array.isArray(value)) return value.map(part => typeof part === "string" ? part : part?.text ?? "").join("");
	return typeof value === "string" ? value : "";
}

async function consumeChatCompletionResponse(res, options = {}) {
	options = { startMs: Date.now(), ...options };
	if (options.signal?.aborted) throw new Error("RUN_CANCELLED");
	const contentType = (res.headers.get("content-type") || "").toLowerCase();
	if (contentType.includes("application/json")) return parseNonStreamJson(await res.json(), options);
	if (!res.body) throw new Error("上游没有返回响应内容");
	let content = "";
	let reasoningContent = "";
	let ttftMs = null;
	let promptTokens = null;
	let completionTokens = null;
	const toolMap = /* @__PURE__ */ new Map();
	let finishReason = null;
	const terminal = await readEventStream(res.body, options.signal, (chunk, eventName) => {
		if (chunk.error || eventName === "error") throw new Error(chunk.error?.message || chunk.message || "上游返回错误");
		if (typeof chunk.usage?.prompt_tokens === "number") promptTokens = chunk.usage.prompt_tokens;
		if (typeof chunk.usage?.completion_tokens === "number") completionTokens = chunk.usage.completion_tokens;
		const choice = chunk.choices?.[0];
		if (!choice) return;
		finishReason = choice.finish_reason ?? finishReason;
		const delta = choice.delta;
		if (delta) {
			if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) reasoningContent += delta.reasoning_content;
			const text = messageText(delta.content);
			if (text) {
				if (ttftMs === null) ttftMs = Date.now() - (options.startMs ?? Date.now());
				content += text;
				options.onTextDelta?.(text, ttftMs);
			}
			if (Array.isArray(delta.tool_calls)) for (const tc of delta.tool_calls) {
				const idx = typeof tc.index === "number" ? tc.index : toolMap.size;
				const existing = toolMap.get(idx) ?? {
					id: tc.id || `call_${idx}_${Date.now()}`,
					type: "function",
					function: {
						name: "",
						arguments: ""
					}
				};
				if (tc.id) existing.id = tc.id;
				if (tc.function?.name) existing.function.name += tc.function.name;
				if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
				toolMap.set(idx, existing);
			}
		} else if (choice.message) {
			const text = messageText(choice.message.content);
			if (text) {
				if (ttftMs === null) ttftMs = Date.now() - (options.startMs ?? Date.now());
				content += text;
				options.onTextDelta?.(text, ttftMs);
			}
			if (Array.isArray(choice.message.tool_calls)) choice.message.tool_calls.forEach((tc, idx) => {
				toolMap.set(idx, {
					id: tc.id,
					type: "function",
					function: {
						name: tc.function.name,
						arguments: tc.function.arguments
					}
				});
			});
		}
	}, options.idleMs);
	const toolCalls = Array.from(toolMap.entries()).sort((a, b) => a[0] - b[0]).map(([, tc]) => tc).filter((tc) => Boolean(tc.function.name));
	return {
		content,
		reasoningContent,
		toolCalls,
		usage: {
			promptTokens,
			completionTokens
		},
		ttftMs,
		wasStreamed: true,
		finishReason,
		status: finishReason === "length" || finishReason === "content_filter" ? "incomplete" : terminal || finishReason ? "completed" : "interrupted"
	};
}
function parseNonStreamJson(json, options = {}) {
	if (options.signal?.aborted) throw new Error("RUN_CANCELLED");
	if (json?.error) throw new Error(json.error.message || "上游返回错误");
	const finishReason = json.choices?.[0]?.finish_reason;
	const msg = json.choices?.[0]?.message;
	const content = messageText(msg?.content);
	const reasoningContent = (msg?.reasoning_content ?? "").toString();
	const ttftMs = Date.now() - (options.startMs ?? Date.now());
	if (content) options.onTextDelta?.(content, ttftMs);
	return {
		content,
		reasoningContent,
		toolCalls: (msg?.tool_calls ?? []).map((tc) => ({
			id: tc.id,
			type: "function",
			function: {
				name: tc.function.name,
				arguments: tc.function.arguments
			}
		})),
		usage: {
			promptTokens: typeof json.usage?.prompt_tokens === "number" ? json.usage.prompt_tokens : null,
			completionTokens: typeof json.usage?.completion_tokens === "number" ? json.usage.completion_tokens : null
		},
		ttftMs,
		wasStreamed: false,
		finishReason,
		status: finishReason === "length" || finishReason === "content_filter" ? "incomplete" : "completed"
	};
}
module.exports = { consumeChatCompletionResponse, parseNonStreamJson };
