export type CodexWireApi = "responses" | "chat";

export interface CodexPatchInput {
  providerId?: string;
  providerName: string;
  baseUrl: string;
  model: string;
  wireApi: CodexWireApi;
  enableWebsocketV2?: boolean;
  envKeyName?: string;
}

export interface SchemaLintWarning {
  code: "DEPRECATED_APPROVAL_UNTRUSTED" | "DEPRECATED_INLINE_PROFILES";
  severity: "error" | "warn";
  message: string;
  suggestion: string;
}

function escapeTomlString(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
}

function upsertTopLevelKey(preambleLines: string[], key: string, rawTomlValue: string): string[] {
  const keyRe = new RegExp(`^(\\s*)${key}\\s*=.*$`);
  let replaced = false;
  const next = preambleLines.map((line) => {
    if (!replaced && !line.trimStart().startsWith("#") && keyRe.test(line)) {
      replaced = true;
      const indent = line.match(/^(\s*)/)?.[1] ?? "";
      return `${indent}${key} = ${rawTomlValue}`;
    }
    return line;
  });
  if (!replaced) {
    let insertAt = next.length;
    while (insertAt > 0 && next[insertAt - 1].trim() === "") insertAt -= 1;
    next.splice(insertAt, 0, `${key} = ${rawTomlValue}`);
  }
  return next;
}

/** 支持 [table] 与 [[array_of_tables]] 两种 TOML 节区边界 */
const SECTION_HEADER_RE = /^\s*\[{1,2}([^\]]+)\]{1,2}\s*(#.*)?$/;

export function patchCodexConfigToml(existingToml: string, patch: CodexPatchInput): string {
  const providerId = (patch.providerId || "patter").replace(/[^a-zA-Z0-9_-]/g, "_");
  const normalizedBaseUrl = patch.baseUrl.replace(/\/+$/, "");
  const modelName = patch.model.trim();
  if (!modelName) {
    throw new Error("必须指定真实可用的模型名称，禁止写入空模型或占位默认值");
  }

  const lines = existingToml ? existingToml.replace(/\r\n/g, "\n").split("\n") : [];
  const firstSectionIdx = lines.findIndex((l) => SECTION_HEADER_RE.test(l));
  const preamble = firstSectionIdx === -1 ? [...lines] : lines.slice(0, firstSectionIdx);
  const tailLines = firstSectionIdx === -1 ? [] : lines.slice(firstSectionIdx);

  let updatedPreamble = upsertTopLevelKey(preamble, "model_provider", `"${escapeTomlString(providerId)}"`);
  updatedPreamble = upsertTopLevelKey(updatedPreamble, "model", `"${escapeTomlString(modelName)}"`);
  updatedPreamble = upsertTopLevelKey(
    updatedPreamble,
    "model_catalog_url",
    `"${escapeTomlString(`${normalizedBaseUrl}/models`)}"`
  );

  const targetHeader = `[model_providers.${providerId}]`;
  const providerBlock = [
    targetHeader,
    `name = "${escapeTomlString(patch.providerName)}"`,
    `base_url = "${escapeTomlString(normalizedBaseUrl)}"`,
    `wire_api = "${patch.wireApi}"`,
    ...(patch.envKeyName
      ? [`env_key = "${escapeTomlString(patch.envKeyName)}"`]
      : [`requires_openai_auth = true`]),
    ...(patch.enableWebsocketV2 ? [`responses_websockets_v2 = true`] : []),
  ];

  const outTail: string[] = [];
  let i = 0;
  let replacedSection = false;

  while (i < tailLines.length) {
    const m = tailLines[i].match(SECTION_HEADER_RE);
    if (m && m[1].trim() === `model_providers.${providerId}`) {
      replacedSection = true;
      outTail.push(...providerBlock);
      i += 1;
      while (i < tailLines.length && !SECTION_HEADER_RE.test(tailLines[i])) {
        i += 1;
      }
      if (i < tailLines.length) outTail.push("");
      continue;
    }
    outTail.push(tailLines[i]);
    i += 1;
  }

  if (!replacedSection) {
    if (outTail.length > 0 && outTail[outTail.length - 1].trim() !== "") outTail.push("");
    outTail.push(...providerBlock);
  }

  const merged = [...updatedPreamble];
  if (merged.length > 0 && merged[merged.length - 1].trim() !== "" && outTail.length > 0) {
    merged.push("");
  }
  merged.push(...outTail);

  return `${merged.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export function mergeCodexAuthJsonSafely(
  existingRaw: string | null,
  apiKey: string
): { mergedJson: string; hadOAuthTokens: boolean } {
  let parsed: Record<string, unknown> = {};
  if (existingRaw && existingRaw.trim()) {
    try {
      const obj = JSON.parse(existingRaw);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      throw new Error("现有 ~/.codex/auth.json 格式损坏，已中止写入以防覆盖丢失数据");
    }
  }
  const hadOAuthTokens = Boolean(parsed.tokens || parsed.auth_mode === "chatgpt");
  return {
    mergedJson: `${JSON.stringify({ ...parsed, OPENAI_API_KEY: apiKey.trim() }, null, 2)}\n`,
    hadOAuthTokens,
  };
}

export function lintCodexConfigCompatibility(
  tomlContent: string,
  codexVersion: string | null
): SchemaLintWarning[] {
  const warnings: SchemaLintWarning[] = [];
  if (/^\s*approval_policy\s*=\s*"untrusted"/m.test(tomlContent)) {
    warnings.push({
      code: "DEPRECATED_APPROVAL_UNTRUSTED",
      severity: "error",
      message: '检测到已废弃的 approval_policy = "untrusted"，新版 Codex CLI 可能直接拒绝启动',
      suggestion: '建议改为 sandbox_mode = "read-only" 与 approval_policy = "on-request"',
    });
  }
  const verMatch = codexVersion?.match(/(\d+)\.(\d+)\.(\d+)/);
  const isV0134OrNewer = verMatch ? Number(verMatch[1]) > 0 || Number(verMatch[2]) >= 134 : false;
  if (isV0134OrNewer && /^\s*\[profiles\.[^\]]+\]/m.test(tomlContent)) {
    warnings.push({
      code: "DEPRECATED_INLINE_PROFILES",
      severity: "warn",
      message: "Codex v0.134.0+ 已不再读取内联 [profiles.*] 表",
      suggestion: "请迁移至独立的 ~/.codex/<profile>.config.toml 文件",
    });
  }
  return warnings;
}

export async function probeEndpointWireApi(
  baseUrl: string,
  apiKey: string,
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>
): Promise<CodexWireApi> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(cleanBase)) {
    return "responses";
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(`${cleanBase}/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: "", input: "" }),
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 405 || res.status === 501) return "chat";
    return "responses";
  } catch {
    return "chat";
  } finally {
    clearTimeout(timer);
  }
}

export function buildLineDiffPreview(beforeText: string, afterText: string): string {
  const before = beforeText ? beforeText.replace(/\r\n/g, "\n").split("\n") : [];
  const after = afterText.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  const maxLen = Math.max(before.length, after.length);
  for (let idx = 0; idx < maxLen; idx++) {
    const a = before[idx];
    const b = after[idx];
    if (a === b) {
      if (a !== undefined) out.push(`  ${a}`);
    } else {
      if (a !== undefined) out.push(`- ${a}`);
      if (b !== undefined) out.push(`+ ${b}`);
    }
  }
  return out.join("\n");
}
