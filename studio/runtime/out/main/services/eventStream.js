"use strict";

// A relay may keep the connection open after its terminal event. Stop
// reading immediately, including when cancellation arrives during read().
async function readEventStream(body, signal, onEvent, idleMs = 120000) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let data = [];
	let eventName = "";
	let rawJson = null;
	let ended = false;
	let eof = false;
	let timer;
	let timedOut = false;
	const cancel = () => { reader.cancel().catch(() => {}); };
	const check = () => {
		if (signal?.aborted) throw new Error("RUN_CANCELLED");
		if (timedOut) throw new Error("上游响应流长时间没有数据，已停止等待");
	};
	const dispatch = () => {
		const payload = data.join("\n").trim();
		data = [];
		const name = eventName;
		eventName = "";
		if (!payload) return;
		if (payload === "[DONE]") {
			ended = true;
			return;
		}
		let event;
		try {
			event = JSON.parse(payload);
		} catch {
			throw new Error("上游响应流包含不完整或无效的 JSON");
		}
		if (!event || typeof event !== "object") throw new Error("上游响应流格式错误");
		ended = onEvent(event, name) === true;
		check();
	};
	const line = raw => {
		if (rawJson !== null || raw.trimStart().startsWith("{")) {
			rawJson = (rawJson ?? "") + raw + "\n";
			return;
		}
		if (!raw.trim()) return dispatch();
		if (raw.startsWith("event:")) eventName = raw.slice(6).trim();
		if (!raw.startsWith("data:")) return;
		// Some relays send one JSON record per line without blank separators.
		// Preserve real multiline data fields until the JSON object is complete.
		if (data.length) {
			const previous = data.join("\n").trim();
			let complete = previous === "[DONE]";
			if (!complete && previous.endsWith("}")) {
				try { JSON.parse(previous); complete = true; } catch {}
			}
			if (complete) dispatch();
		}
		if (!ended) data.push(raw.slice(5).trimStart());
	};
	try {
		signal?.addEventListener("abort", cancel, { once: true });
		while (!ended) {
			check();
			timer = setTimeout(() => { timedOut = true; cancel(); }, idleMs);
			const { done, value } = await reader.read();
			clearTimeout(timer);
			check();
			eof = done;
			buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
			const lines = buffer.split(/\r?\n/);
			buffer = lines.pop() ?? "";
			for (const raw of lines) {
				line(raw);
				if (ended) break;
			}
			if (done) {
				if (!ended && buffer) line(buffer);
				if (!ended && rawJson !== null) data = [rawJson];
				if (!ended) dispatch();
				break;
			}
		}
		return ended;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", cancel);
		if (!eof) cancel();
		reader.releaseLock();
	}
}

module.exports = { readEventStream };
