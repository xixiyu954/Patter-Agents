// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/agent/sseStreamDecoder.ts
// src/main/services/agent/sseStreamDecoder.ts
async function consumeChatCompletionResponse(res, options) {
	const contentType = (res.headers.get("content-type") || "").toLowerCase();
	if (!contentType.includes("text/event-stream") && !res.body) return parseNonStreamJson(await res.json(), options);
	if (contentType.includes("application/json")) return parseNonStreamJson(await res.json(), options);
	if (!res.body) {
		const text = await res.text();
		try {
			return parseNonStreamJson(JSON.parse(text), options);
		} catch {
			return {
				content: text.trim(),
				reasoningContent: "",
				toolCalls: [],
				usage: {
					promptTokens: null,
					completionTokens: null
				},
				ttftMs: Date.now() - options.startMs,
				wasStreamed: false
			};
		}
	}
	const reader = res.body.getReader();
	const decoder = new TextDecoder("utf-8", { fatal: false });
	let buffer = "";
	let content = "";
	let reasoningContent = "";
	let ttftMs = null;
	let promptTokens = null;
	let completionTokens = null;
	const toolMap = /* @__PURE__ */ new Map();
	let sawSseFrame = false;
	let rawFallbackText = "";
	const processDataLine = (rawData) => {
		const trimmed = rawData.trim();
		if (!trimmed || trimmed === "[DONE]") return;
		sawSseFrame = true;
		let chunk;
		try {
			chunk = JSON.parse(trimmed);
		} catch {
			return;
		}
		if (typeof chunk.usage?.prompt_tokens === "number") promptTokens = chunk.usage.prompt_tokens;
		if (typeof chunk.usage?.completion_tokens === "number") completionTokens = chunk.usage.completion_tokens;
		const choice = chunk.choices?.[0];
		if (!choice) return;
		const delta = choice.delta;
		if (delta) {
			if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) reasoningContent += delta.reasoning_content;
			if (typeof delta.content === "string" && delta.content.length > 0) {
				if (ttftMs === null) ttftMs = Date.now() - options.startMs;
				content += delta.content;
				options.onTextDelta?.(delta.content, ttftMs);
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
			if (typeof choice.message.content === "string" && choice.message.content.length > 0) {
				if (ttftMs === null) ttftMs = Date.now() - options.startMs;
				content += choice.message.content;
				options.onTextDelta?.(choice.message.content, ttftMs);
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
	};
	const flushEventsFromBuffer = () => {
		buffer = buffer.replace(/\r\n/g, "\n");
		let sepIdx;
		while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
			const frame = buffer.slice(0, sepIdx);
			buffer = buffer.slice(sepIdx + 2);
			const dataLines = [];
			for (const line of frame.split("\n")) if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
			if (dataLines.length > 0) processDataLine(dataLines.join("\n"));
		}
	};
	try {
		while (true) {
			if (options.signal?.aborted) {
				await reader.cancel().catch(() => void 0);
				throw new Error("RUN_CANCELLED");
			}
			const { done, value } = await reader.read();
			if (done) break;
			const decoded = decoder.decode(value, { stream: true });
			buffer += decoded;
			if (!sawSseFrame && rawFallbackText.length < 12e4) rawFallbackText += decoded;
			flushEventsFromBuffer();
		}
		const tail = decoder.decode();
		if (tail) {
			buffer += tail;
			if (!sawSseFrame && rawFallbackText.length < 12e4) rawFallbackText += tail;
		}
		if (buffer.trim()) {
			const remainingLines = buffer.replace(/\r\n/g, "\n").split("\n");
			const dataLines = [];
			for (const line of remainingLines) if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
			if (dataLines.length > 0) processDataLine(dataLines.join("\n"));
		}
	} finally {
		try {
			reader.releaseLock();
		} catch {}
	}
	if (!sawSseFrame && rawFallbackText.trim().startsWith("{")) try {
		return parseNonStreamJson(JSON.parse(rawFallbackText), options);
	} catch {}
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
		wasStreamed: sawSseFrame
	};
}
function parseNonStreamJson(json, options) {
	const msg = json.choices?.[0]?.message;
	const content = (msg?.content ?? "").toString();
	const reasoningContent = (msg?.reasoning_content ?? "").toString();
	const ttftMs = Date.now() - options.startMs;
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
		wasStreamed: false
	};
}
module.exports = { consumeChatCompletionResponse, parseNonStreamJson };
