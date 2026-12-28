// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/astraArchitect.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
// D:/反重力/antigravity/scratch/patter/src/main/services/astraArchitect.ts
async function callResponsesStream(baseUrl, apiKey, brief, effort) {
	const res = await fetch(`${baseUrl}/v1/responses`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`
		},
		body: JSON.stringify({
			model: "gpt-6.3-astra",
			reasoning: { effort },
			input: brief,
			stream: true,
			store: false
		})
	});
	if (!res.ok) return {
		ok: false,
		status: res.status,
		text: "",
		errBody: (await res.text().catch(() => "")).slice(0, 500)
	};
	let text = "";
	let completedText = "";
	let usage;
	if ((res.headers.get("content-type") || "").includes("text/event-stream") && res.body) {
		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		let buf = "";
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buf += decoder.decode(value, { stream: true });
			const lines = buf.split(/\r?\n/);
			buf = lines.pop() ?? "";
			for (const raw of lines) {
				const line = raw.trim();
				if (!line.startsWith("data:")) continue;
				const dataStr = line.slice(5).trim();
				if (!dataStr || dataStr === "[DONE]") continue;
				try {
					const ev = JSON.parse(dataStr);
					if (ev.type === "response.output_text.delta" && typeof ev.delta === "string") text += ev.delta;
					else if (ev.type === "response.completed" && typeof ev.response === "object" && ev.response) {
						const resp = ev.response;
						usage = resp.usage;
						if (typeof resp.output_text === "string") completedText = resp.output_text;
					}
				} catch {}
			}
		}
	} else {
		const json = await res.json();
		usage = json.usage;
		if (typeof json.output_text === "string") text = json.output_text;
		else if (Array.isArray(json.output)) {
			for (const item of json.output) if (Array.isArray(item.content)) {
				for (const part of item.content) if (typeof part.text === "string") text += part.text;
			}
		}
	}
	return {
		ok: true,
		status: 200,
		text: text || completedText,
		usage
	};
}
async function callChatStream(baseUrl, apiKey, brief, effort) {
	const res = await fetch(`${baseUrl}/v1/chat/completions`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`
		},
		body: JSON.stringify({
			model: "gpt-6.3-astra",
			reasoning_effort: effort,
			messages: [{
				role: "user",
				content: brief
			}],
			stream: true,
			stream_options: { include_usage: true }
		})
	});
	if (!res.ok) return {
		ok: false,
		status: res.status,
		text: "",
		errBody: (await res.text().catch(() => "")).slice(0, 500)
	};
	let text = "";
	let usage;
	if (res.body) {
		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		let buf = "";
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buf += decoder.decode(value, { stream: true });
			const lines = buf.split(/\r?\n/);
			buf = lines.pop() ?? "";
			for (const raw of lines) {
				const line = raw.trim();
				if (!line.startsWith("data:")) continue;
				const dataStr = line.slice(5).trim();
				if (!dataStr || dataStr === "[DONE]") continue;
				try {
					const ev = JSON.parse(dataStr);
					const delta = ev.choices?.[0]?.delta?.content;
					if (delta) text += delta;
					if (ev.usage) usage = ev.usage;
				} catch {}
			}
		}
	}
	return {
		ok: true,
		status: 200,
		text,
		usage
	};
}
async function runAstraArchitectTask(params) {
	const start = Date.now();
	if (!(0, node_fs.existsSync)(params.briefPath)) return {
		ok: false,
		endpoint: "",
		effort: "",
		chars: 0,
		elapsedSec: 0,
		outPath: params.outPath,
		error: "简报文件不存在"
	};
	const brief = (0, node_fs.readFileSync)(params.briefPath, "utf8");
	const baseUrl = params.db.getSite("site-autocode")?.baseUrl || "https://vip.auto-code.net";
	let apiKey = params.envApiKey?.trim() || "";
	if (!apiKey) {
		const acKey = params.db.listApiKeys().find((k) => k.siteId === "site-autocode" && k.enabled);
		if (acKey) apiKey = params.db.getApiKeyPlain(acKey.id)?.plainKey || "";
	}
	if (!apiKey) return {
		ok: false,
		endpoint: `${baseUrl}/v1/responses`,
		effort: "xhigh",
		chars: 0,
		elapsedSec: 0,
		outPath: params.outPath,
		error: "未找到 Auto-Code API Key（请先在 Patter 的「站点与 Key」给 Auto-Code 保存一把 sk- 密钥，或通过环境变量 AUTOCODE_API_KEY 传入）"
	};
	const attempts = [
		{
			kind: "responses",
			effort: "xhigh"
		},
		{
			kind: "responses",
			effort: "high"
		},
		{
			kind: "chat",
			effort: "xhigh"
		},
		{
			kind: "chat",
			effort: "high"
		}
	];
	let lastErr = "";
	for (const attempt of attempts) {
		const res = attempt.kind === "responses" ? await callResponsesStream(baseUrl, apiKey, brief, attempt.effort) : await callChatStream(baseUrl, apiKey, brief, attempt.effort);
		if (res.ok && res.text.trim().length > 200) {
			const elapsedSec = Number(((Date.now() - start) / 1e3).toFixed(1));
			const header = [`<!-- Generated by gpt-6.3-astra via Auto-Code (${attempt.kind}, reasoning=${attempt.effort}, ${elapsedSec}s) -->`, ""].join("\n");
			(0, node_fs.writeFileSync)(params.outPath, `${header}${res.text.trim()}\n`, "utf8");
			return {
				ok: true,
				endpoint: attempt.kind === "responses" ? `${baseUrl}/v1/responses` : `${baseUrl}/v1/chat/completions`,
				effort: attempt.effort,
				chars: res.text.length,
				elapsedSec,
				outPath: params.outPath,
				usage: res.usage
			};
		}
		lastErr = `${attempt.kind}(${attempt.effort}) HTTP ${res.status}: ${res.errBody || "empty"}`;
	}
	return {
		ok: false,
		endpoint: `${baseUrl}/v1/responses`,
		effort: "xhigh",
		chars: 0,
		elapsedSec: Number(((Date.now() - start) / 1e3).toFixed(1)),
		outPath: params.outPath,
		error: lastErr
	};
}
function defaultBriefAndOutPaths(projectRoot) {
	return {
		briefPath: (0, node_path.join)(projectRoot, "docs", "prompts", "astra-2.0-brief.md"),
		outPath: (0, node_path.join)(projectRoot, "docs", "06-Astra-WorkBuddy级升级方案与迭代指令.md")
	};
}
module.exports = { callResponsesStream, callChatStream, runAstraArchitectTask, defaultBriefAndOutPaths };
