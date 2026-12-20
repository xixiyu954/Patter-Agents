// Production adapters wiring Patter's single relay/proxy/billing pipeline into
// Stage 3 (ACP heterogeneous reviewer), Stage 4 (Native Agent Runtime + Fleet
// model caller), and Stage 5 (Windows Vision provider + official IM transports).
//
// Invariants:
//  - Single routing & settlement system: reuses PatterCostPolicyRouter,
//    db.getApiKeyPlain / db.v5.getAccountSecretPlain, protocolCompatMatrix and
//    NetworkProxyService.fetch (no second credential store or billing loop).
//  - Fail closed when user credentials / channel configs are missing
//    (NO_ACTIVE_API_KEY / IM_CHANNEL_NOT_CONFIGURED) — never fake connected.
//  - Window capture is strictly scoped to a verified ForegroundWindowInfo target
//    (never unconditionally captures the whole desktop) and uses a static
//    PowerShell script fed only via stdin Base64 JSON (zero code injection).
"use strict";

const node_child_process = require("node:child_process");
const node_crypto = require("node:crypto");
const node_path = require("node:path");
const { consumeChatCompletionResponse } = require("./agent/sseStreamDecoder.js");
const {
	normalizeResponsesUrl,
	buildResponsesPayload,
	consumeResponsesStream
} = require("./responsesProtocol.js");
const { resolveModelCapabilityProfile } = require("../../shared/modelCapabilities.js");
const protocolCompat = require("../../stage12/main/services/protocolCompatMatrix.js");
const { FileImMessageClaimStore } = require("../../stage12/main/workstation/imRemoteBridge.js");

const VISION_MODEL_RE = /(gpt-6|gpt-5|gpt-4o|gpt-4\.1|claude-|gemini-|qwen.*vl|kimi-|glm-4v|glm-5)/i;
const VALID_GUI_ACTION_TYPES = new Set([
	"click",
	"double_click",
	"right_click",
	"type_text",
	"hotkey",
	"scroll",
	"wait"
]);

function timingSafeEqualUtf8(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	const bufA = Buffer.from(a, "utf8");
	const bufB = Buffer.from(b, "utf8");
	if (bufA.length === 0 || bufA.length !== bufB.length) return false;
	return node_crypto.timingSafeEqual(bufA, bufB);
}

function timingSafeEqualHex(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	if (!/^[a-fA-F0-9]+$/.test(a) || !/^[a-fA-F0-9]+$/.test(b) || a.length !== b.length || a.length % 2 !== 0) {
		return false;
	}
	return node_crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function resolveKeyPlain(db, candidate) {
	if (!db || !candidate) return "";
	if (candidate.accountId && db.v5?.getAccountSecretPlain) {
		const sec = db.v5.getAccountSecretPlain(candidate.accountId);
		if (sec) return String(sec);
	}
	if (candidate.keyId && db.getApiKeyPlain) {
		const rec = db.getApiKeyPlain(candidate.keyId);
		if (rec && rec.plainKey) return String(rec.plainKey);
	}
	return "";
}

function selectRelayCandidate({ db, costRouter, tier, requireTools, manualModelId, excludeModelId }) {
	const listParams = {
		purpose: "agent",
		estimatedInputTokens: 2000,
		estimatedOutputTokens: 1200,
		requireTools: Boolean(requireTools),
		...(manualModelId ? { manualModelId } : {})
	};
	let candidates = typeof costRouter?.listCandidates === "function" ? costRouter.listCandidates(listParams) : [];
	if (excludeModelId) {
		const excluded = excludeModelId.toLowerCase();
		candidates = candidates.filter((c) => String(c.modelId || "").toLowerCase() !== excluded);
	}
	// If manualModelId had no exact hit in site_groups, retry with manualModelId
	// unset (when heterogeneous fallback is allowed) or attach manualModelId to
	// any enabled site credential.
	if (candidates.length === 0 && manualModelId) {
		const all = typeof costRouter?.listCandidates === "function"
			? costRouter.listCandidates({ purpose: "agent", estimatedInputTokens: 2000, estimatedOutputTokens: 1200, requireTools: Boolean(requireTools) })
			: [];
		const filtered = excludeModelId
			? all.filter((c) => String(c.modelId || "").toLowerCase() !== excludeModelId.toLowerCase())
			: all;
		const aliasMatch = filtered.find((c) => String(c.modelId || "").toLowerCase().includes(manualModelId.toLowerCase()));
		if (aliasMatch) candidates = [aliasMatch];
		else if (filtered.length > 0) candidates = filtered;
	}
	// Resolve credentials and drop candidates without a readable key.
	const usable = [];
	for (const c of candidates) {
		const plainKey = resolveKeyPlain(db, c);
		if (plainKey && c.openaiBase) usable.push({ candidate: c, plainKey });
	}
	if (usable.length === 0) {
		throw new Error("NO_ACTIVE_API_KEY: 未检测到可用中转站 API 密钥，请先在中转站页面填入有效密钥");
	}
	if (tier === "vision") {
		const visionUsable = usable.filter((u) => VISION_MODEL_RE.test(String(u.candidate.modelId || "")));
		if (visionUsable.length > 0) return visionUsable[0];
	}
	if (tier === "fast") {
		usable.sort((a, b) => (a.candidate.effectiveCnyPerOfficialUsd ?? 999) - (b.candidate.effectiveCnyPerOfficialUsd ?? 999));
		return usable[0];
	}
	// reasoning / quality default: prefer higher-capability models, then lower cost
	const score = (modelId) => {
		const m = String(modelId || "").toLowerCase();
		if (m.includes("6.3") || m.includes("opus") || m.includes("pro")) return 30;
		if (m.includes("6.2") || m.includes("sonnet") || m.includes("reasoning")) return 20;
		if (m.includes("flash") || m.includes("mini")) return 5;
		return 10;
	};
	usable.sort((a, b) => {
		const diff = score(b.candidate.modelId) - score(a.candidate.modelId);
		if (diff !== 0) return diff;
		return (a.candidate.effectiveCnyPerOfficialUsd ?? 999) - (b.candidate.effectiveCnyPerOfficialUsd ?? 999);
	});
	return usable[0];
}

function recordUsageBestEffort(db, candidate, usage, latencyMs, ok, sourceTag) {
	try {
		const rawDb = db?.getRawDb?.();
		if (!rawDb) return;
		const promptTokens = Number(usage?.promptTokens ?? 0) || 0;
		const completionTokens = Number(usage?.completionTokens ?? 0) || 0;
		const snap = candidate?.pricingSnapshot || {};
		const inRate = Number(snap.officialInputUsdPer1M ?? 2.5);
		const outRate = Number(snap.officialOutputUsdPer1M ?? 10);
		const officialUsd = Math.max(0, Number(((promptTokens * inRate + completionTokens * outRate) / 1e6).toFixed(6)));
		const effRate = Number(candidate?.effectiveCnyPerOfficialUsd ?? 0);
		const costCny = effRate > 0 && officialUsd > 0 ? Number((officialUsd * effRate).toFixed(6)) : 0;
		rawDb.prepare(
			`INSERT INTO usage_logs (id, source, site_id, site_name, model, prompt_tokens, completion_tokens, cost_cny, official_usd, latency_ms, ok, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(
			`u-${sourceTag}-${node_crypto.randomUUID().slice(0, 8)}`,
			sourceTag,
			candidate.siteId,
			candidate.siteName,
			candidate.modelId,
			promptTokens,
			completionTokens,
			costCny,
			officialUsd,
			Math.max(0, Math.round(latencyMs)),
			ok ? 1 : 0,
			new Date().toISOString()
		);
	} catch {
		// Usage metering is best-effort and must never fail execution.
	}
}

async function invokeRelayChat({ db, costRouter, fetchImpl, flags, tier, messages, tools, manualModelId, excludeModelId, signal, sourceTag = "native", temperature = 0.2 }) {
	const { candidate, plainKey } = selectRelayCandidate({
		db,
		costRouter,
		tier,
		requireTools: Array.isArray(tools) && tools.length > 0,
		manualModelId,
		excludeModelId
	});
	const useCompat = Boolean(flags?.isEnabled?.("protocolCompat"));
	const toolCodec = useCompat ? new protocolCompat.ToolNameCodec() : null;
	const wireTools = Array.isArray(tools) && tools.length > 0
		? tools.map((t) => ({
			type: "function",
			function: {
				name: toolCodec ? toolCodec.encode(t.name) : t.name,
				description: String(t.description || ""),
				parameters: t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} }
			}
		}))
		: undefined;

	const modelCap = resolveModelCapabilityProfile(candidate.modelId);
	const canUseResponses = modelCap.protocol === "openai-responses" && sourceTag !== "vision";
	let body = {
		model: candidate.modelId,
		messages,
		temperature,
		stream: false,
		...(wireTools ? { tools: wireTools, tool_choice: "auto" } : {})
	};
	if (useCompat) {
		body = protocolCompat.sanitizeChatPayload(
			body,
			protocolCompat.resolveModelCapabilities(candidate.modelId, candidate.siteId, false)
		);
	}
	const endpoint = `${String(candidate.openaiBase).replace(/\/+$/, "")}/chat/completions`;
	const headers = {
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		Authorization: `Bearer ${plainKey}`
	};
	const startMs = Date.now();
	let viaResponses = false;
	let res = await fetchImpl(endpoint, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		signal
	});
	if (res.status === 400 && useCompat) {
		const errText = await res.text().catch(() => "");
		const healed = protocolCompat.healPayloadFrom400Error(body, errText, candidate.modelId, candidate.siteId);
		if (healed.changed) {
			res = await fetchImpl(endpoint, {
				method: "POST",
				headers,
				body: JSON.stringify(healed.healed),
				signal
			});
		}
	}
	if (!res.ok && canUseResponses && [400, 404, 405, 422, 501].includes(res.status)) {
		const responsesEndpoint = normalizeResponsesUrl(candidate.openaiBase);
		const responsesBody = buildResponsesPayload({
			model: candidate.modelId,
			messages,
			tools: wireTools,
			reasoningEffort: tier === "fast" ? "medium" : (modelCap.defaultEffort || "high"),
			maxOutputTokens: Math.min(modelCap.nativeMaxOutputTokens || 32768, 65536),
			stream: true
		});
		res = await fetchImpl(responsesEndpoint, {
			method: "POST",
			headers,
			body: JSON.stringify(responsesBody),
			signal
		});
		viaResponses = true;
	}

	if (!res.ok) {
		const errSnippet = (await res.text().catch(() => "")).slice(0, 240);
		recordUsageBestEffort(db, candidate, null, Date.now() - startMs, false, sourceTag);
		throw new Error(`UPSTREAM_HTTP_${res.status}: ${errSnippet || "上游模型返回错误"}`);
	}

	const ct = (res.headers.get("content-type") || "").toLowerCase();
	let text = "";
	let finishReason = "stop";
	let rawToolCalls = [];
	let usage = { promptTokens: null, completionTokens: null };

	if (viaResponses && !ct.includes("application/json")) {
		const parsed = await consumeResponsesStream(res, { startMs, signal });
		if (parsed.status === "failed" || parsed.status === "interrupted") {
			recordUsageBestEffort(db, candidate, parsed.usage, Date.now() - startMs, false, sourceTag);
			throw new Error(`UPSTREAM_STREAM_${parsed.status.toUpperCase()}: ${parsed.incompleteReason || "响应流中断"}`);
		}
		text = parsed.content || "";
		rawToolCalls = Array.isArray(parsed.toolCalls) ? parsed.toolCalls : [];
		finishReason = rawToolCalls.length > 0 ? "tool_calls" : (parsed.status === "incomplete" ? "length" : "stop");
		usage = parsed.usage || usage;
	} else if (ct.includes("application/json")) {
		const json = await res.json();
		if (viaResponses && !json?.choices && (typeof json?.output_text === "string" || Array.isArray(json?.output))) {
			text = typeof json.output_text === "string" ? json.output_text : "";
			for (const item of Array.isArray(json.output) ? json.output : []) {
				if (item?.type === "message" && Array.isArray(item.content) && !text) {
					text += item.content.map((p) => (typeof p?.text === "string" ? p.text : "")).join("");
				} else if (item?.type === "function_call") {
					rawToolCalls.push({
						id: String(item.call_id || item.id || `call_${rawToolCalls.length}`),
						type: "function",
						function: {
							name: String(item.name || ""),
							arguments: typeof item.arguments === "string" ? item.arguments : JSON.stringify(item.arguments ?? {})
						}
					});
				}
			}
			finishReason = rawToolCalls.length > 0 ? "tool_calls" : "stop";
			usage = {
				promptTokens: typeof json?.usage?.input_tokens === "number" ? json.usage.input_tokens : null,
				completionTokens: typeof json?.usage?.output_tokens === "number" ? json.usage.output_tokens : null
			};
		} else {
			const choice = json?.choices?.[0];
			const msg = choice?.message ?? {};
			text = typeof msg.content === "string"
				? msg.content
				: Array.isArray(msg.content)
					? msg.content.map((p) => (typeof p?.text === "string" ? p.text : "")).join("")
					: "";
			finishReason = typeof choice?.finish_reason === "string" && choice.finish_reason
				? choice.finish_reason
				: "stop";
			rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
			usage = {
				promptTokens: typeof json?.usage?.prompt_tokens === "number" ? json.usage.prompt_tokens : null,
				completionTokens: typeof json?.usage?.completion_tokens === "number" ? json.usage.completion_tokens : null
			};
		}
	} else {
		const parsed = await consumeChatCompletionResponse(res, { startMs, signal });
		text = parsed.content || "";
		rawToolCalls = Array.isArray(parsed.toolCalls) ? parsed.toolCalls : [];
		finishReason = rawToolCalls.length > 0 ? "tool_calls" : "stop";
		usage = parsed.usage || usage;
	}

	recordUsageBestEffort(db, candidate, usage, Date.now() - startMs, true, sourceTag);

	const toolCalls = rawToolCalls.map((tc, idx) => {
		const rawName = String(tc?.function?.name || "");
		const decodedName = toolCodec ? toolCodec.decode(rawName) : rawName;
		let parsedArgs = {};
		const rawArgStr = tc?.function?.arguments;
		if (typeof rawArgStr === "string" && rawArgStr.trim()) {
			try {
				parsedArgs = JSON.parse(rawArgStr);
			} catch {
				throw new Error(`MODEL_PROTOCOL: 工具 ${decodedName} 参数不是合法 JSON`);
			}
		} else if (rawArgStr && typeof rawArgStr === "object" && !Array.isArray(rawArgStr)) {
			parsedArgs = rawArgStr;
		}
		if (!parsedArgs || typeof parsedArgs !== "object" || Array.isArray(parsedArgs)) {
			throw new Error(`MODEL_PROTOCOL: 工具 ${decodedName} 参数必须为对象`);
		}
		return {
			id: typeof tc?.id === "string" && tc.id ? tc.id : `call_${idx}_${Date.now()}`,
			toolName: decodedName,
			args: parsedArgs
		};
	});

	if (toolCalls.length > 0 && finishReason === "stop") {
		finishReason = "tool_calls";
	}
	return {
		text,
		toolCalls,
		finishReason,
		modelId: candidate.modelId,
		siteName: candidate.siteName
	};
}

// ============================================================================
// 1. Production Model Adapter (Native Agent Runtime + Fleet Worker)
// ============================================================================
function createProductionModelAdapter({ db, costRouter, fetchImpl, flags }) {
	const doFetch = fetchImpl ?? ((u, init) => fetch(u, init));
	return async function callNativeModel(req) {
		const wireMessages = [];
		if (req.systemPrompt) {
			wireMessages.push({ role: "system", content: String(req.systemPrompt) });
		}
		const useCompat = Boolean(flags?.isEnabled?.("protocolCompat"));
		const toolCodec = useCompat ? new protocolCompat.ToolNameCodec() : null;
		for (const m of req.messages || []) {
			if (m.role === "assistant" && Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
				wireMessages.push({
					role: "assistant",
					content: m.content || null,
					tool_calls: m.toolCalls.map((tc) => ({
						id: tc.id,
						type: "function",
						function: {
							name: toolCodec ? toolCodec.encode(tc.toolName) : tc.toolName,
							arguments: JSON.stringify(tc.args ?? {})
						}
					}))
				});
			} else if (m.role === "tool") {
				wireMessages.push({
					role: "tool",
					tool_call_id: m.toolCallId || "call_unknown",
					content: String(m.content ?? "")
				});
			} else {
				wireMessages.push({
					role: m.role === "assistant" ? "assistant" : "user",
					content: String(m.content ?? "")
				});
			}
		}
		const result = await invokeRelayChat({
			db,
			costRouter,
			fetchImpl: doFetch,
			flags,
			tier: req.tier || "reasoning",
			...(req.manualModelId ? { manualModelId: req.manualModelId } : {}),
			messages: wireMessages,
			tools: req.tools || [],
			signal: req.signal,
			sourceTag: "native"
		});
		return {
			text: result.text,
			toolCalls: result.toolCalls,
			finishReason: result.finishReason,
			modelId: result.modelId
		};
	};
}

// ============================================================================
// 2. Production Windows Vision Provider (Scoped Window Capture + Multimodal Plan)
// ============================================================================
const WINDOWS_WINDOW_CAPTURE_PS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$encoded = [Console]::In.ReadToEnd()
$data = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)) | ConvertFrom-Json

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PatterCapWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
}
'@

$fg = [PatterCapWin]::GetForegroundWindow()
if ($fg.ToInt64().ToString() -cne [string]$data.windowHandle) {
  throw 'GUI_WINDOW_CHANGED'
}

$x = [int]$data.bounds.x
$y = [int]$data.bounds.y
$w = [int]$data.bounds.width
$h = [int]$data.bounds.height
if ($w -le 0 -or $h -le 0 -or $w -gt 8192 -or $h -gt 8192) {
  throw 'GUI_CAPTURE_INVALID'
}

$dpi = 96
try { $dpi = [int][PatterCapWin]::GetDpiForWindow($fg) } catch { $dpi = 96 }
if ($dpi -le 0) { $dpi = 96 }
$scaleFactor = [Math]::Round($dpi / 96.0, 4)

$bmp = New-Object System.Drawing.Bitmap($w, $h)
try {
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $gfx.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
  } finally {
    $gfx.Dispose()
  }
  $outW = $w
  $outH = $h
  $finalBmp = $bmp
  if ($w -gt 1440) {
    $ratio = 1440.0 / $w
    $outW = 1440
    $outH = [Math]::Max(1, [int][Math]::Round($h * $ratio))
    $scaled = New-Object System.Drawing.Bitmap($outW, $outH)
    $sg = [System.Drawing.Graphics]::FromImage($scaled)
    try {
      $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $sg.DrawImage($bmp, 0, 0, $outW, $outH)
    } finally {
      $sg.Dispose()
    }
    $finalBmp = $scaled
  }
  try {
    $ms = New-Object System.IO.MemoryStream
    try {
      $finalBmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $b64 = [Convert]::ToBase64String($ms.ToArray())
    } finally {
      $ms.Dispose()
    }
  } finally {
    if ($finalBmp -ne $bmp) { $finalBmp.Dispose() }
  }
} finally {
  $bmp.Dispose()
}

[PSCustomObject]@{
  base64Png = $b64
  width = $outW
  height = $outH
  scaleFactor = $scaleFactor
} | ConvertTo-Json -Compress
`;

function captureWindowsTargetWindow(target, signal) {
	if (process.platform !== "win32") {
		return Promise.reject(new Error("GUI_WINDOWS_ONLY"));
	}
	if (!target || !target.windowHandle || !target.bounds ||
		!Number.isFinite(target.bounds.width) || target.bounds.width <= 0 ||
		!Number.isFinite(target.bounds.height) || target.bounds.height <= 0) {
		return Promise.reject(new Error("GUI_CAPTURE_TARGET_REQUIRED"));
	}
	if (signal?.aborted) return Promise.reject(new Error("GUI_CANCELLED"));
	const psExe = node_path.join(
		process.env.SystemRoot || "C:\\Windows",
		"System32",
		"WindowsPowerShell",
		"v1.0",
		"powershell.exe"
	);
	const payloadB64 = Buffer.from(JSON.stringify({
		windowHandle: String(target.windowHandle),
		bounds: {
			x: Math.trunc(target.bounds.x),
			y: Math.trunc(target.bounds.y),
			width: Math.trunc(target.bounds.width),
			height: Math.trunc(target.bounds.height)
		}
	}), "utf8").toString("base64");

	return new Promise((resolve, reject) => {
		const child = node_child_process.spawn(
			psExe,
			["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_WINDOW_CAPTURE_PS],
			{ shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }
		);
		let stdout = "";
		let stderr = "";
		let settled = false;
		const finish = (err, val) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			if (err) reject(err);
			else resolve(val);
		};
		const onAbort = () => {
			try { child.kill(); } catch {}
			finish(new Error("GUI_CANCELLED"));
		};
		const timer = setTimeout(() => {
			try { child.kill(); } catch {}
			finish(new Error("GUI_CAPTURE_TIMEOUT"));
		}, 12_000);
		signal?.addEventListener("abort", onAbort, { once: true });
		child.stdout.on("data", (d) => { if (stdout.length < 16 * 1024 * 1024) stdout += d.toString("utf8"); });
		child.stderr.on("data", (d) => { if (stderr.length < 4096) stderr += d.toString("utf8"); });
		child.on("error", () => finish(new Error("GUI_CAPTURE_FAILED")));
		child.on("close", (code) => {
			if (code !== 0) {
				const known = stderr.match(/GUI_[A-Z0-9_]+/);
				finish(new Error(known ? known[0] : "GUI_CAPTURE_FAILED"));
				return;
			}
			try {
				const parsed = JSON.parse(stdout.trim());
				if (!parsed || typeof parsed.base64Png !== "string" || !parsed.base64Png) {
					finish(new Error("GUI_CAPTURE_INVALID"));
					return;
				}
				finish(null, parsed);
			} catch {
				finish(new Error("GUI_CAPTURE_INVALID"));
			}
		});
		child.stdin.end(payloadB64, "utf8");
	});
}

function validateGuiPlanJson(rawText) {
	const cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
	let parsed;
	try {
		parsed = JSON.parse(cleaned);
	} catch {
		throw new Error("GUI_INVALID_PLAN");
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("GUI_INVALID_PLAN");
	}
	if (typeof parsed.done !== "boolean" || (parsed.mode !== "uia" && parsed.mode !== "vision")) {
		throw new Error("GUI_INVALID_PLAN");
	}
	const reasoning = typeof parsed.reasoning === "string" ? parsed.reasoning.slice(0, 600) : "";
	if (parsed.done) {
		return { done: true, mode: parsed.mode, reasoning };
	}
	const action = parsed.action;
	if (!action || typeof action !== "object" || !VALID_GUI_ACTION_TYPES.has(action.type)) {
		throw new Error("GUI_INVALID_PLAN");
	}
	return { done: false, mode: parsed.mode, reasoning, action };
}

function createProductionVisionProvider({ db, costRouter, fetchImpl, flags, captureImpl }) {
	const doFetch = fetchImpl ?? ((u, init) => fetch(u, init));
	const doCapture = captureImpl ?? captureWindowsTargetWindow;
	return {
		captureScreenPngBase64: (target, signal) => doCapture(target, signal),
		planNextGuiAction: async ({ goal, foreground, uiaControls, screenshotBase64, history, signal }) => {
			const controlsSummary = (uiaControls || []).slice(0, 40).map((c) => ({
				name: String(c.name || "").slice(0, 80),
				controlType: String(c.controlType || "").slice(0, 40),
				automationId: String(c.automationId || "").slice(0, 80),
				bounds: c.bounds
			}));
			const sysPrompt = [
				"你是 Windows GUI 安全自动化规划器。UIA 优先，仅在控件缺失时使用视觉坐标。",
				"严格只输出单个合法 JSON 对象，不含 Markdown 解释：",
				'{"done": boolean, "mode": "uia"|"vision", "reasoning": string, "action"?: {"type":"click"|"double_click"|"right_click"|"type_text"|"hotkey"|"scroll"|"wait", "x"?:number, "y"?:number, "text"?:string, "keys"?:string[], "delta"?:number, "durationMs"?:number, "uiaControlName"?:string}}',
				"坐标必须在目标窗口 bounds 内；目标已完成时输出 done:true。"
			].join("\n");
			const textPart = JSON.stringify({
				goal: String(goal || "").slice(0, 1000),
				foreground: {
					processName: foreground?.processName,
					title: String(foreground?.title || "").slice(0, 200),
					bounds: foreground?.bounds
				},
				uiaControls: controlsSummary,
				history: (history || []).slice(-12)
			});
			const userContent = screenshotBase64
				? [
					{ type: "text", text: textPart },
					{ type: "image_url", image_url: { url: `data:image/png;base64,${screenshotBase64}` } }
				]
				: textPart;
			const result = await invokeRelayChat({
				db,
				costRouter,
				fetchImpl: doFetch,
				flags,
				tier: screenshotBase64 ? "vision" : "reasoning",
				messages: [
					{ role: "system", content: sysPrompt },
					{ role: "user", content: userContent }
				],
				signal,
				sourceTag: "vision",
				temperature: 0.1
			});
			return validateGuiPlanJson(result.text);
		}
	};
}

// ============================================================================
// 3. Production ACP Heterogeneous Code Reviewer
// ============================================================================
function createProductionAcpReviewer({ db, costRouter, fetchImpl, flags, stage3 }) {
	const doFetch = fetchImpl ?? ((u, init) => fetch(u, init));
	return async function runProductionAcpReview(input, ctx) {
		const generatorModel = String(input?.generatorModel || "").trim();
		return stage3.acpReview(
			{
				...input,
				invokeReviewer: async (reviewerModel, reviewPrompt) => {
					const res = await invokeRelayChat({
						db,
						costRouter,
						fetchImpl: doFetch,
						flags,
						tier: "reasoning",
						manualModelId: reviewerModel,
						excludeModelId: generatorModel,
						messages: [
							{
								role: "system",
								content: '你是独立异构代码评审专家。只输出合法 JSON：{"passed": boolean, "blockingIssues": string[], "summary": string}，不要附加任何多余文字。'
							},
							{ role: "user", content: reviewPrompt }
						],
						signal: ctx?.signal,
						sourceTag: "acp-review",
						temperature: 0.1
					});
					return res.text;
				}
			},
			ctx
		);
	};
}

// ============================================================================
// 4. Production Official-Protocol IM Bridge (Feishu / WeCom / Telegram)
// ============================================================================
function verifyFeishuSignature(timestamp, nonce, encryptKey, rawBody, headerSignature) {
	if (!timestamp || !nonce || !encryptKey || !rawBody || !headerSignature) return false;
	const expected = node_crypto
		.createHash("sha256")
		.update(`${timestamp}${nonce}${encryptKey}${rawBody}`, "utf8")
		.digest("hex");
	return timingSafeEqualHex(expected, String(headerSignature).trim());
}

function verifyWecomSignature(token, timestamp, nonce, encryptPayload, msgSignature) {
	if (!token || !timestamp || !nonce || !msgSignature) return false;
	const parts = [String(token), String(timestamp), String(nonce)];
	if (encryptPayload) parts.push(String(encryptPayload));
	parts.sort();
	const expected = node_crypto.createHash("sha1").update(parts.join(""), "utf8").digest("hex");
	return timingSafeEqualHex(expected, String(msgSignature).trim());
}

function verifyTelegramSecretToken(configuredSecret, headerToken) {
	if (!configuredSecret || configuredSecret.length < 16 || !headerToken) return false;
	return timingSafeEqualUtf8(String(configuredSecret), String(headerToken));
}

function verifyEnvelopeHmac(rawPayload, signature, secret) {
	if (!rawPayload || !signature || !secret || Buffer.byteLength(secret, "utf8") < 32) return false;
	const expected = node_crypto.createHmac("sha256", secret).update(rawPayload, "utf8").digest("hex");
	return timingSafeEqualHex(expected, String(signature).trim());
}

function createProductionImTransport({ db, vault, fetchImpl, dataDir, workflowSchedulerEnabled, workflowExists, enqueueWorkflow }) {
	const doFetch = fetchImpl ?? ((u, init) => fetch(u, init));
	let claimStore = null;
	const getClaimStore = () => {
		if (!claimStore) {
			claimStore = new FileImMessageClaimStore(node_path.join(dataDir, "im-claims"));
		}
		return claimStore;
	};

	const decryptSecret = (raw) => {
		if (typeof raw !== "string" || !raw) return "";
		if (raw.startsWith("dpapi-") || raw.startsWith("plain-") || raw.startsWith("v2:")) {
			try {
				return vault?.decrypt?.(raw) || "";
			} catch {
				return "";
			}
		}
		return raw;
	};

	const readConfig = () => {
		try {
			const raw = db?.getSetting?.("stage5.imConfig", "") || "";
			if (!raw) return null;
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
			return {
				enabled: parsed.enabled === true,
				provider: ["feishu", "wecom", "telegram"].includes(parsed.provider) ? parsed.provider : null,
				allowedSenderIds: Array.isArray(parsed.allowedSenderIds) ? parsed.allowedSenderIds.map(String) : [],
				allowedChatIds: Array.isArray(parsed.allowedChatIds) ? parsed.allowedChatIds.map(String) : [],
				commandMap: parsed.commandMap && typeof parsed.commandMap === "object" ? parsed.commandMap : {},
				allowStatusReply: parsed.allowStatusReply === true,
				maxClockSkewSec: Number.isInteger(parsed.maxClockSkewSec) ? parsed.maxClockSkewSec : 300,
				signingSecret: decryptSecret(parsed.signingSecretEnc || parsed.signingSecret || ""),
				encryptKey: decryptSecret(parsed.encryptKeyEnc || parsed.encryptKey || ""),
				verifyToken: decryptSecret(parsed.verifyTokenEnc || parsed.verifyToken || ""),
				botToken: decryptSecret(parsed.botTokenEnc || parsed.botToken || ""),
				webhookUrl: typeof parsed.webhookUrl === "string" ? parsed.webhookUrl.trim() : "",
				appId: typeof parsed.appId === "string" ? parsed.appId.trim() : "",
				appSecret: decryptSecret(parsed.appSecretEnc || parsed.appSecret || "")
			};
		} catch {
			return null;
		}
	};

	const isConfigured = () => {
		const cfg = readConfig();
		if (!cfg || !cfg.enabled || !cfg.provider) return false;
		if (cfg.allowedSenderIds.length === 0 || cfg.allowedChatIds.length === 0) return false;
		if (Object.keys(cfg.commandMap).length === 0) return false;
		if (cfg.provider === "telegram") return Boolean(cfg.signingSecret && cfg.signingSecret.length >= 16);
		if (cfg.provider === "feishu") return Boolean(cfg.encryptKey || (cfg.signingSecret && cfg.signingSecret.length >= 32));
		if (cfg.provider === "wecom") return Boolean(cfg.verifyToken || (cfg.signingSecret && cfg.signingSecret.length >= 32));
		return false;
	};

	const sendStatusReply = async (cfg, chatId, fixedText) => {
		if (!cfg.allowStatusReply) return;
		if (cfg.provider === "telegram" && cfg.botToken) {
			const res = await doFetch(`https://api.telegram.org/bot${encodeURIComponent(cfg.botToken)}/sendMessage`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ chat_id: chatId, text: fixedText })
			});
			if (!res.ok) throw new Error(`TELEGRAM_HTTP_${res.status}`);
			return;
		}
		if (cfg.provider === "feishu") {
			if (cfg.webhookUrl && /^https:\/\//i.test(cfg.webhookUrl)) {
				const ts = String(Math.floor(Date.now() / 1000));
				const sign = cfg.signingSecret
					? node_crypto.createHmac("sha256", `${ts}\n${cfg.signingSecret}`).update("").digest("base64")
					: undefined;
				const res = await doFetch(cfg.webhookUrl, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						...(sign ? { timestamp: ts, sign } : {}),
						msg_type: "text",
						content: { text: fixedText }
					})
				});
				if (!res.ok) throw new Error(`FEISHU_WEBHOOK_HTTP_${res.status}`);
				return;
			}
			if (cfg.appId && cfg.appSecret) {
				const tokenRes = await doFetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret })
				});
				const tokenJson = await tokenRes.json();
				if (!tokenJson?.tenant_access_token) throw new Error("FEISHU_TOKEN_FAILED");
				const msgRes = await doFetch("https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${tokenJson.tenant_access_token}`
					},
					body: JSON.stringify({
						receive_id: chatId,
						msg_type: "text",
						content: JSON.stringify({ text: fixedText })
					})
				});
				if (!msgRes.ok) throw new Error(`FEISHU_SEND_HTTP_${msgRes.status}`);
			}
			return;
		}
		if (cfg.provider === "wecom") {
			if (cfg.webhookUrl && /^https:\/\//i.test(cfg.webhookUrl)) {
				const res = await doFetch(cfg.webhookUrl, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ msgtype: "text", text: { content: fixedText } })
				});
				if (!res.ok) throw new Error(`WECOM_WEBHOOK_HTTP_${res.status}`);
				return;
			}
			if (cfg.appId && cfg.appSecret) {
				const tokenRes = await doFetch(
					`https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(cfg.appId)}&corpsecret=${encodeURIComponent(cfg.appSecret)}`
				);
				const tokenJson = await tokenRes.json();
				if (!tokenJson?.access_token) throw new Error("WECOM_TOKEN_FAILED");
				const msgRes = await doFetch(
					`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${encodeURIComponent(tokenJson.access_token)}`,
					{
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							touser: chatId,
							msgtype: "text",
							text: { content: fixedText }
						})
					}
				);
				if (!msgRes.ok) throw new Error(`WECOM_SEND_HTTP_${msgRes.status}`);
			}
		}
	};

	const handleIncoming = async (message, rawPayload = "", meta = {}) => {
		const cfg = readConfig();
		if (!cfg || !cfg.enabled || !cfg.provider) {
			return { accepted: false, reason: "IM_CHANNEL_NOT_CONFIGURED" };
		}
		if (!workflowSchedulerEnabled?.()) {
			return { accepted: false, reason: "IM_SCHEDULER_DISABLED" };
		}
		if (!message || message.provider !== cfg.provider) {
			return { accepted: false, reason: "IM_PROVIDER_MISMATCH" };
		}
		// Verify authentic channel signature (official header protocol OR HMAC envelope)
		let sigOk = false;
		if (cfg.provider === "feishu" && meta.headers) {
			sigOk = verifyFeishuSignature(
				meta.headers["x-lark-request-timestamp"],
				meta.headers["x-lark-request-nonce"],
				cfg.encryptKey,
				rawPayload,
				meta.headers["x-lark-signature"]
			);
		} else if (cfg.provider === "wecom" && meta.query) {
			sigOk = verifyWecomSignature(
				cfg.verifyToken,
				meta.query.timestamp,
				meta.query.nonce,
				meta.encryptPayload || "",
				meta.query.msg_signature
			);
		} else if (cfg.provider === "telegram" && meta.headers) {
			sigOk = verifyTelegramSecretToken(
				cfg.signingSecret,
				meta.headers["x-telegram-bot-api-secret-token"]
			);
		}
		if (!sigOk && cfg.signingSecret && message.signature && rawPayload) {
			sigOk = verifyEnvelopeHmac(rawPayload, message.signature, cfg.signingSecret);
		}
		if (!sigOk) {
			return { accepted: false, reason: "IM_INVALID_SIGNATURE" };
		}
		const nowSec = Math.floor(Date.now() / 1000);
		const skew = Math.min(Math.max(cfg.maxClockSkewSec || 300, 1), 600);
		if (!Number.isSafeInteger(message.timestampSec) || Math.abs(nowSec - message.timestampSec) > skew) {
			return { accepted: false, reason: "IM_TIMESTAMP_REJECTED" };
		}
		if (!cfg.allowedSenderIds.includes(String(message.senderId || ""))) {
			return { accepted: false, reason: "IM_SENDER_NOT_ALLOWED" };
		}
		if (!cfg.allowedChatIds.includes(String(message.chatId || ""))) {
			return { accepted: false, reason: "IM_CHAT_NOT_ALLOWED" };
		}
		const text = typeof message.text === "string" ? message.text.trim() : "";
		const match = text.match(/^\/run[ \t]+([a-zA-Z0-9_-]{1,64})(?:[ \t]+([^\r\n]{1,2048}))?$/u);
		if (!match) return { accepted: false, reason: "IM_INVALID_COMMAND" };
		const commandKey = match[1];
		const argsText = (match[2] ?? "").trim();
		if (!Object.prototype.hasOwnProperty.call(cfg.commandMap, commandKey)) {
			return { accepted: false, reason: "IM_COMMAND_NOT_MAPPED" };
		}
		const workflowId = String(cfg.commandMap[commandKey] || "");
		if (!workflowId || !(await workflowExists(workflowId))) {
			return { accepted: false, reason: "IM_WORKFLOW_NOT_FOUND" };
		}
		const msgId = String(message.messageId || "");
		if (!msgId || msgId.length > 256) {
			return { accepted: false, reason: "IM_INVALID_MESSAGE" };
		}
		const dedupKey = node_crypto
			.createHash("sha256")
			.update(JSON.stringify(["im-prod", cfg.provider, String(message.chatId), msgId]))
			.digest("hex");
		if (!getClaimStore().claim(dedupKey)) {
			return { accepted: false, reason: "IM_DUPLICATE" };
		}
		const senderDigest = node_crypto
			.createHmac("sha256", cfg.signingSecret || cfg.encryptKey || cfg.verifyToken || "patter-im")
			.update(`${cfg.provider}:${message.senderId}`)
			.digest("hex")
			.slice(0, 24);
		await enqueueWorkflow({
			workflowId,
			argsText,
			senderTag: `im:${cfg.provider}:${senderDigest}`,
			messageKey: dedupKey
		});
		if (cfg.allowStatusReply) {
			try {
				await sendStatusReply(cfg, String(message.chatId), "工作流已排队，后续敏感操作仍需本地审批。");
			} catch {
				return { accepted: true, reason: "IM_REPLY_FAILED" };
			}
		}
		return { accepted: true };
	};

	const handleHttpWebhook = async ({ provider, headers, query, rawBody }) => {
		const cfg = readConfig();
		if (!cfg || !cfg.enabled || cfg.provider !== provider) {
			return { status: 503, body: { ok: false, reason: "IM_CHANNEL_NOT_CONFIGURED" } };
		}
		let parsed;
		try {
			parsed = JSON.parse(rawBody || "{}");
		} catch {
			return { status: 400, body: { ok: false, reason: "IM_INVALID_JSON" } };
		}
		// Feishu URL verification handshake (requires valid verifyToken or signature)
		if (provider === "feishu" && parsed.type === "url_verification" && typeof parsed.challenge === "string") {
			if (cfg.verifyToken && timingSafeEqualUtf8(cfg.verifyToken, String(parsed.token || ""))) {
				return { status: 200, body: { challenge: parsed.challenge } };
			}
			return { status: 401, body: { ok: false, reason: "IM_INVALID_SIGNATURE" } };
		}
		// Normalize official webhook payloads into IncomingImMessage
		let normalized = null;
		if (provider === "telegram" && parsed.message) {
			normalized = {
				provider: "telegram",
				messageId: String(parsed.update_id ?? parsed.message.message_id ?? ""),
				senderId: String(parsed.message.from?.id ?? ""),
				chatId: String(parsed.message.chat?.id ?? ""),
				text: String(parsed.message.text ?? ""),
				timestampSec: Number(parsed.message.date) || Math.floor(Date.now() / 1000)
			};
		} else if (provider === "feishu" && parsed.event?.message) {
			let text = "";
			try {
				text = String(JSON.parse(parsed.event.message.content || "{}").text || "");
			} catch {
				text = String(parsed.event.message.content || "");
			}
			normalized = {
				provider: "feishu",
				messageId: String(parsed.header?.event_id ?? parsed.event.message.message_id ?? ""),
				senderId: String(parsed.event.sender?.sender_id?.open_id ?? parsed.event.sender?.sender_id?.user_id ?? ""),
				chatId: String(parsed.event.message.chat_id ?? ""),
				text,
				timestampSec: Math.floor(Number(parsed.header?.create_time || Date.now()) / 1000)
			};
		} else if (provider === "wecom") {
			normalized = {
				provider: "wecom",
				messageId: String(parsed.MsgId ?? parsed.messageId ?? ""),
				senderId: String(parsed.FromUserName ?? parsed.senderId ?? ""),
				chatId: String(parsed.ChatId ?? parsed.FromUserName ?? parsed.chatId ?? ""),
				text: String(parsed.Content ?? parsed.text ?? ""),
				timestampSec: Number(parsed.CreateTime ?? parsed.timestampSec) || Math.floor(Date.now() / 1000),
				signature: parsed.signature
			};
		}
		if (!normalized) {
			return { status: 400, body: { ok: false, reason: "IM_INVALID_MESSAGE" } };
		}
		const res = await handleIncoming(normalized, rawBody, {
			headers,
			query,
			encryptPayload: parsed.Encrypt || parsed.encrypt || ""
		});
		return { status: res.accepted ? 200 : 403, body: res };
	};

	return {
		isConfigured,
		handleIncoming,
		handleHttpWebhook,
		verifyFeishuSignature,
		verifyWecomSignature,
		verifyTelegramSecretToken
	};
}

// ============================================================================
// 5. Safe Non-Shell CLI Adapters for Fleet Workers (codex_cli / claude_cli)
// ============================================================================
function createProductionFleetCliAdapters({ externalAgentManager } = {}) {
	const findCliCommand = async (agentId, fallbackNames) => {
		try {
			const list = await externalAgentManager?.list?.(false);
			if (Array.isArray(list)) {
				const found = list.find((a) => (a?.manifest?.id || a?.id) === agentId && a.installed);
				const resolvedPath = found?.resolvedBinaryPath || found?.customBinaryPath || found?.binaryPath;
				if (resolvedPath && typeof resolvedPath === "string") return resolvedPath;
			}
		} catch {}
		for (const bin of fallbackNames) {
			try {
				const cmd = process.platform === "win32" ? "where" : "which";
				const out = node_child_process.execFileSync(cmd, [bin], { encoding: "utf8", timeout: 3000, windowsHide: true }).trim();
				const first = out.split(/\r?\n/)[0]?.trim();
				if (first) return first;
			} catch {}
		}
		return null;
	};

	const runCli = (bin, args, { worktreePath, signal, onLog, onProgress, label }) =>
		new Promise((resolve) => {
			if (signal?.aborted) {
				resolve({ ok: false, summary: `${label} 在启动前已中止` });
				return;
			}
			onProgress?.(`正在启动 ${label}（隔离 Worktree）…`);
			onLog?.("step", `执行 ${label}：${node_path.basename(bin)}（cwd=${worktreePath}）`);
			const isWinCmd = process.platform === "win32" && /\.(cmd|bat)$/i.test(bin);
			const spawnBin = isWinCmd ? (process.env.ComSpec || "cmd.exe") : bin;
			const spawnArgs = isWinCmd ? ["/d", "/s", "/c", bin, ...args] : args;
			const child = node_child_process.spawn(spawnBin, spawnArgs, {
				cwd: worktreePath,
				shell: false,
				windowsHide: true,
				stdio: ["ignore", "pipe", "pipe"]
			});
			let outputTail = "";
			const pushChunk = (level, chunk) => {
				const text = String(chunk || "");
				outputTail = (outputTail + text).slice(-8000);
				for (const line of text.split(/\r?\n/)) {
					const trimmed = line.trim();
					if (trimmed) onLog?.(level, trimmed.slice(0, 320));
				}
			};
			child.stdout?.on("data", (d) => pushChunk("info", d));
			child.stderr?.on("data", (d) => pushChunk("warn", d));
			const onAbort = () => {
				try { child.kill("SIGTERM"); } catch {}
			};
			signal?.addEventListener?.("abort", onAbort, { once: true });
			child.on("error", (err) => {
				signal?.removeEventListener?.("abort", onAbort);
				resolve({ ok: false, summary: `${label} 启动失败：${err.message}` });
			});
			child.on("close", (code) => {
				signal?.removeEventListener?.("abort", onAbort);
				if (signal?.aborted) {
					resolve({ ok: false, summary: `${label} 已被用户中止` });
				} else if (code === 0) {
					resolve({ ok: true, summary: outputTail.trim().slice(-1000) || `${label} 执行完成` });
				} else {
					resolve({ ok: false, summary: `${label} 退出码 ${code}：${outputTail.trim().slice(-600)}` });
				}
			});
		});

	return {
		codex_cli: async ({ worktreePath, prompt, modelId, signal, onLog, onProgress }) => {
			const bin = await findCliCommand("codex", ["codex", "codex.cmd"]);
			if (!bin) {
				return { ok: false, summary: "FLEET_CLI_NOT_INSTALLED: 本机未检测到 Codex CLI，请在「百工技能」安装或改用内置 Native 引擎" };
			}
			const args = ["exec", ...(modelId ? ["-m", modelId] : []), prompt];
			return runCli(bin, args, { worktreePath, signal, onLog, onProgress, label: "Codex CLI" });
		},
		claude_cli: async ({ worktreePath, prompt, modelId, signal, onLog, onProgress }) => {
			const bin = await findCliCommand("claude-code", ["claude", "claude.cmd"]);
			if (!bin) {
				return { ok: false, summary: "FLEET_CLI_NOT_INSTALLED: 本机未检测到 Claude Code CLI，请在「百工技能」安装或改用内置 Native 引擎" };
			}
			const args = ["-p", ...(modelId ? ["--model", modelId] : []), prompt];
			return runCli(bin, args, { worktreePath, signal, onLog, onProgress, label: "Claude CLI" });
		}
	};
}

module.exports = {
	createProductionModelAdapter,
	createProductionVisionProvider,
	createProductionAcpReviewer,
	createProductionImTransport,
	createProductionFleetCliAdapters,
	verifyFeishuSignature,
	verifyWecomSignature,
	verifyTelegramSecretToken,
	validateGuiPlanJson
};
