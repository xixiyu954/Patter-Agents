// Native OpenAI Responses API (/v1/responses) protocol adapter for Patter v6.0.
// Supports full reasoning.effort (including "xhigh"), max_output_tokens (up to 128000),
// incremental UTF-8 SSE streaming, bidirectional function_call/function_call_output
// mapping, and strict completion verification (never treating abnormal EOF as success).
"use strict";
const { readEventStream } = require("./eventStream.js");

function normalizeChatUrl(openaiBase) {
	const base = String(openaiBase || "").trim().replace(/\/+$/, "");
	return base.replace(/\/(responses|chat\/completions)$/i, "") + "/chat/completions";
}

function normalizeResponsesUrl(openaiBase) {
	const trimmed = String(openaiBase || "").trim().replace(/\/+$/, "");
	if (!trimmed) return "";
	if (/\/responses$/i.test(trimmed)) return trimmed;
	if (/\/chat\/completions$/i.test(trimmed)) {
		return trimmed.replace(/\/chat\/completions$/i, "/responses");
	}
	return `${trimmed}/responses`;
}

function extractTextFromContent(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((part) => {
			if (typeof part === "string") return part;
			if (part && typeof part.text === "string") return part.text;
			return "";
		})
		.filter(Boolean)
		.join("\n");
}

function mapChatContentToResponsesParts(content, role) {
	const textType = role === "assistant" ? "output_text" : "input_text";
	if (typeof content === "string") {
		return [{ type: textType, text: content }];
	}
	if (!Array.isArray(content)) {
		return [{ type: textType, text: "" }];
	}
	const parts = [];
	for (const part of content) {
		if (!part) continue;
		if (typeof part === "string") {
			parts.push({ type: textType, text: part });
		} else if (part.type === "text" && typeof part.text === "string") {
			parts.push({ type: textType, text: part.text });
		} else if (part.type === "image_url" && part.image_url?.url && role !== "assistant") {
			parts.push({ type: "input_image", image_url: String(part.image_url.url) });
		} else if (part.type === "input_text" || part.type === "output_text" || part.type === "input_image") {
			parts.push(part);
		}
	}
	return parts.length > 0 ? parts : [{ type: textType, text: "" }];
}

function buildResponsesPayload({
	model,
	messages,
	tools,
	reasoningEffort,
	maxOutputTokens,
	stream = true
}) {
	const instructionParts = [];
	const inputItems = [];
	for (const msg of Array.isArray(messages) ? messages : []) {
		if (!msg || !msg.role) continue;
		if (msg.role === "system" || msg.role === "developer") {
			const txt = extractTextFromContent(msg.content).trim();
			if (txt) instructionParts.push(txt);
			continue;
		}
		if (msg.role === "tool") {
			inputItems.push({
				type: "function_call_output",
				call_id: String(msg.tool_call_id || msg.call_id || "call_unknown"),
				output: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? "")
			});
			continue;
		}
		if (msg.role === "assistant") {
			const text = extractTextFromContent(msg.content);
			if (text) {
				inputItems.push({
					role: "assistant",
					content: [{ type: "output_text", text }]
				});
			}
			if (Array.isArray(msg.tool_calls)) {
				for (const tc of msg.tool_calls) {
					inputItems.push({
						type: "function_call",
						call_id: String(tc.id || tc.call_id || `call_${inputItems.length}`),
						name: String(tc.function?.name || tc.name || ""),
						arguments: typeof tc.function?.arguments === "string"
							? tc.function.arguments
							: JSON.stringify(tc.function?.arguments ?? {})
					});
				}
			}
			continue;
		}
		inputItems.push({
			role: "user",
			content: mapChatContentToResponsesParts(msg.content, "user")
		});
	}

	const body = {
		model,
		input: inputItems,
		stream: Boolean(stream)
	};
	if (instructionParts.length > 0) {
		body.instructions = instructionParts.join("\n\n");
	}
	if (reasoningEffort && reasoningEffort !== "off") {
		body.reasoning = { effort: reasoningEffort };
	}
	if (typeof maxOutputTokens === "number" && Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
		body.max_output_tokens = Math.floor(maxOutputTokens);
	}
	if (Array.isArray(tools) && tools.length > 0) {
		body.tools = tools.map((t) => {
			if (t?.type === "function" && t.function) {
				return {
					type: "function",
					name: String(t.function.name || ""),
					description: String(t.function.description || ""),
					parameters: t.function.parameters && typeof t.function.parameters === "object"
						? t.function.parameters
						: { type: "object", properties: {} }
				};
			}
			return t;
		});
		body.tool_choice = "auto";
	}
	return body;
}

function normalizeResponsesUsage(rawUsage) {
	if (!rawUsage || typeof rawUsage !== "object") {
		return { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, cachedTokens: 0 };
	}
	const promptTokens = Number(rawUsage.input_tokens ?? rawUsage.prompt_tokens ?? 0) || 0;
	const completionTokens = Number(rawUsage.output_tokens ?? rawUsage.completion_tokens ?? 0) || 0;
	const reasoningTokens = Number(
		rawUsage.output_tokens_details?.reasoning_tokens ??
		rawUsage.completion_tokens_details?.reasoning_tokens ??
		0
	) || 0;
	const cachedTokens = Number(
		rawUsage.input_tokens_details?.cached_tokens ??
		rawUsage.prompt_tokens_details?.cached_tokens ??
		0
	) || 0;
	return { promptTokens, completionTokens, reasoningTokens, cachedTokens };
}

function extractOutputFromCompletedResponse(resp) {
	let text = typeof resp?.output_text === "string" ? resp.output_text : "";
	const toolCalls = [];
	const items = Array.isArray(resp?.output) ? resp.output : [];
	if (!text) {
		const chunks = [];
		for (const item of items) {
			if (item?.type === "message" && Array.isArray(item.content)) {
				for (const c of item.content) {
					if ((c?.type === "output_text" || c?.type === "text") && typeof c.text === "string") {
						chunks.push(c.text);
					}
				}
			}
		}
		text = chunks.join("");
	}
	for (const item of items) {
		if (item?.type === "function_call") {
			toolCalls.push({
				id: String(item.call_id || item.id || `call_${toolCalls.length}`),
				type: "function",
				function: {
					name: String(item.name || ""),
					arguments: typeof item.arguments === "string" ? item.arguments : JSON.stringify(item.arguments ?? {})
				}
			});
		}
	}
	return { text, toolCalls };
}

async function consumeResponsesStream(res, { startMs = Date.now(), signal, onTextDelta, onReasoningDelta, idleMs } = {}) {
	if (signal?.aborted) throw new Error("RUN_CANCELLED");
	const ct = (res.headers.get("content-type") || "").toLowerCase();
	if (ct.includes("application/json")) {
		const json = await res.json();
		if (signal?.aborted) throw new Error("RUN_CANCELLED");
		if (json?.error || json?.status === "failed") throw new Error(json.error?.message || "上游响应失败");
		if (Array.isArray(json?.choices) && !json.output && !json.output_text && (!json.status || json.status === "completed")) {
			const result = require("./agent/sseStreamDecoder.js").parseNonStreamJson(json, { signal, startMs, onTextDelta });
			return { ...result, usage: normalizeResponsesUsage(json.usage), terminalReceived: true, reasoningSummary: result.reasoningContent };
		}
		const { text, toolCalls } = extractOutputFromCompletedResponse(json);
		const ttftMs = Date.now() - startMs;
		if (text && typeof onTextDelta === "function") onTextDelta(text, ttftMs);
		return {
			content: text,
			reasoningSummary: "",
			toolCalls,
			usage: normalizeResponsesUsage(json?.usage),
			ttftMs,
			status: String(json?.status || "completed"),
			incompleteReason: json?.incomplete_details?.reason || null,
			terminalReceived: true
		};
	}

	if (!res.body) {
		throw new Error("RESPONSES_STREAM_EMPTY_BODY");
	}
	let content = "";
	let reasoningSummary = "";
	let ttftMs = null;
	let usage = { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, cachedTokens: 0 };
	let finalStatus = "interrupted";
	let incompleteReason = null;
	let terminalReceived = false;
	const fnMap = new Map();
	const fnOrder = [];

	const upsertFn = (itemId, patch) => {
		const key = String(itemId ?? `fn_${fnOrder.length}`);
		let rec = fnMap.get(key);
		if (!rec) {
			rec = { id: patch.call_id || key, name: "", arguments: "" };
			fnMap.set(key, rec);
			fnOrder.push(key);
		}
		if (patch.call_id) rec.id = String(patch.call_id);
		if (patch.name) rec.name = String(patch.name);
		if (typeof patch.arguments === "string") rec.arguments = patch.arguments;
		if (typeof patch.delta === "string") rec.arguments += patch.delta;
		return rec;
	};

	await readEventStream(res.body, signal, (evt, eventName) => {
		let type = String(evt.type || eventName);
		if ((!type || type === "response") && (evt.output || evt.output_text)) {
			type = "response.completed";
			evt = { response: evt };
		}
		if (type === "response.output_text.delta" && typeof evt.delta === "string") {
			if (ttftMs === null) ttftMs = Date.now() - startMs;
			content += evt.delta;
			if (typeof onTextDelta === "function") onTextDelta(evt.delta, ttftMs);
		} else if ((type === "response.reasoning_summary_text.delta" || type === "response.reasoning.delta") && typeof evt.delta === "string") {
			reasoningSummary += evt.delta;
			if (typeof onReasoningDelta === "function") onReasoningDelta(evt.delta);
		} else if (type === "response.output_item.added" && evt.item?.type === "function_call") {
			upsertFn(evt.item.id || evt.output_index, {
				call_id: evt.item.call_id || evt.item.id,
				name: evt.item.name || "",
				arguments: typeof evt.item.arguments === "string" ? evt.item.arguments : ""
			});
		} else if (type === "response.function_call_arguments.delta") {
			upsertFn(evt.item_id || evt.output_index, { delta: String(evt.delta || "") });
		} else if (type === "response.function_call_arguments.done") {
			upsertFn(evt.item_id || evt.output_index, {
				name: evt.name,
				arguments: typeof evt.arguments === "string" ? evt.arguments : ""
			});
		} else if (type === "response.output_item.done" && evt.item?.type === "function_call") {
			upsertFn(evt.item.id || evt.output_index, {
				call_id: evt.item.call_id || evt.item.id,
				name: evt.item.name || "",
				arguments: typeof evt.item.arguments === "string" ? evt.item.arguments : ""
			});
		} else if (type === "response.completed" || type === "response.incomplete") {
			terminalReceived = true;
			finalStatus = type === "response.incomplete" ? "incomplete" : String(evt.response?.status || "completed");
			incompleteReason = evt.response?.incomplete_details?.reason || null;
			if (evt.response?.usage) usage = normalizeResponsesUsage(evt.response.usage);
			const extracted = extractOutputFromCompletedResponse(evt.response);
			if (extracted.text.length > content.length && extracted.text.startsWith(content)) {
				const suffix = extracted.text.slice(content.length);
				if (ttftMs === null) ttftMs = Date.now() - startMs;
				content = extracted.text;
				if (typeof onTextDelta === "function") onTextDelta(suffix, ttftMs);
			}
			if (extracted.toolCalls.length > 0) {
				fnMap.clear();
				fnOrder.length = 0;
				for (const tc of extracted.toolCalls) {
					upsertFn(tc.id, { call_id: tc.id, name: tc.function.name, arguments: tc.function.arguments });
				}
			}
		} else if (type === "response.failed" || type === "response.cancelled" || type === "error" || evt.error) {
			terminalReceived = true;
			finalStatus = "failed";
			const errMsg = evt.response?.error?.message || evt.error?.message || evt.message || "Upstream Responses stream failed";
			throw new Error(`RESPONSES_STREAM_ERROR: ${errMsg}`);
		}
		return terminalReceived;
	}, idleMs);

	const toolCalls = fnOrder
		.map((k) => fnMap.get(k))
		.filter((rec) => rec && rec.name)
		.map((rec) => ({
			id: rec.id,
			type: "function",
			function: {
				name: rec.name,
				arguments: rec.arguments || "{}"
			}
		}));

	return {
		content,
		reasoningSummary,
		toolCalls,
		usage,
		ttftMs,
		status: signal?.aborted ? "aborted" : terminalReceived ? finalStatus : "interrupted",
		incompleteReason,
		terminalReceived
	};
}

module.exports = {
	normalizeChatUrl,
	normalizeResponsesUrl,
	buildResponsesPayload,
	normalizeResponsesUsage,
	consumeResponsesStream
};
