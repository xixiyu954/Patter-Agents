"use strict";

// Only negotiate a different endpoint on a routing error. A malformed
// request or an invalid model must surface to the caller, without replay.
async function negotiateResponses(res) {
	if ([404, 405, 501].includes(res.status)) {
		res.body?.cancel().catch(() => {});
		return null;
	}
	if (res.status !== 400 && res.status !== 422) return res;
	const detail = await res.text();
	if (/unsupported_endpoint|(?:unknown|unsupported|invalid|unrecognized) (?:url|path|endpoint|route)|(?:\/responses|responses api).{0,50}(?:not supported|not available|不支持)|(?:use|only supports?) (?:the )?(?:\/v1\/)?chat[\s/]completions/i.test(detail)) return null;
	return new Response(detail, { status: res.status, headers: res.headers });
}

// Keep upstream bodies out of saved conversations and error logs. Emit
// only the HTTP status and recognized field names, never provider values.
function relayError(status, detail) {
	const field = /\b(max_output_tokens|max_completion_tokens|max_tokens|reasoning_effort|reasoning\.effort|tool_choice|tools|stream_options|temperature|messages|input|model)\b/i.exec(detail)?.[0];
	const reason = {
		400: "请求参数被拒绝，请检查模型、接口和工具调用支持",
		401: "认证失败，请检查所选通道的密钥",
		402: "可用额度不足，请检查站点余额",
		403: "当前账号无权使用该接口或模型",
		404: "接口或模型不存在，请核对站点地址和模型名",
		422: "请求格式与上游接口不兼容",
		429: "上游限流或额度不足，请稍后重试"
	}[status] || (status >= 500 ? "上游服务暂时不可用" : "上游请求失败");
	return "HTTP " + status + " · " + reason + (field ? "（相关字段 " + field + "）" : "");
}

module.exports = { negotiateResponses, relayError };
