export type SiteProxyMode = "inherit" | "direct" | "proxy";

export function shouldBypassProxy(url: string, siteProxyMode: SiteProxyMode = "inherit"): boolean {
  if (siteProxyMode === "direct") return true;
  if (siteProxyMode === "proxy") return false;
  try {
    const { hostname } = new URL(url);
    const h = hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h === "[::1]" ||
      h.endsWith(".local") ||
      h.endsWith(".lan")
    ) {
      return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    const m172 = h.match(/^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
    return false;
  } catch {
    return false;
  }
}

export function wrapStreamWithIdleWatchdog(
  source: ReadableStream<Uint8Array>,
  idleTimeoutMs = 35_000,
  onIdleAbort?: () => void
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timedOut = false;
      clearTimer();
      timer = setTimeout(() => {
        timedOut = true;
        onIdleAbort?.();
        void reader.cancel("SSE_IDLE_TIMEOUT");
        controller.error(new Error(`上游流式响应空闲超过 ${Math.round(idleTimeoutMs / 1000)} 秒，已自动中断`));
      }, idleTimeoutMs);

      try {
        const { done, value } = await reader.read();
        clearTimer();
        if (timedOut) return;
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        clearTimer();
        if (!timedOut) controller.error(err);
      }
    },
    cancel(reason) {
      clearTimer();
      return reader.cancel(reason);
    },
  });
}

export interface ThreeStageFetchOptions extends RequestInit {
  ttfbTimeoutMs?: number;
  idleChunkTimeoutMs?: number;
  siteProxyMode?: SiteProxyMode;
}

export async function fetchWithThreeStageTimeout(
  baseFetch: (url: string, init: RequestInit) => Promise<Response>,
  url: string,
  options: ThreeStageFetchOptions = {}
): Promise<Response> {
  const ttfbMs = options.ttfbTimeoutMs ?? 60_000;
  const idleMs = options.idleChunkTimeoutMs ?? 35_000;
  const controller = new AbortController();

  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const ttfbTimer = setTimeout(() => controller.abort(new Error("TTFB_TIMEOUT")), ttfbMs);
  const { ttfbTimeoutMs: _t, idleChunkTimeoutMs: _i, siteProxyMode: _m, ...cleanInit } = options;

  try {
    const res = await baseFetch(url, { ...cleanInit, signal: controller.signal });
    clearTimeout(ttfbTimer);

    const isEventStream = (res.headers.get("content-type") || "").toLowerCase().includes("text/event-stream");
    if (isEventStream && res.body && idleMs > 0) {
      const guardedBody = wrapStreamWithIdleWatchdog(res.body, idleMs, () => controller.abort());
      return new Response(guardedBody, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    }
    return res;
  } catch (err) {
    clearTimeout(ttfbTimer);
    throw err;
  } finally {
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}

export type SiteErrorKind =
  | "CF_CHALLENGE"
  | "NEW_API_USER_HEADER_REQUIRED"
  | "SESSION_EXPIRED"
  | "RATE_LIMITED"
  | "OTHER";

export function classifySiteHttpError(
  status: number,
  headers: Headers,
  bodySnippet: string
): SiteErrorKind {
  const cfMitigated = (headers.get("cf-mitigated") || "").toLowerCase();
  const snippetLower = bodySnippet.toLowerCase();
  if (
    status === 403 &&
    (cfMitigated === "challenge" ||
      snippetLower.includes("just a moment") ||
      snippetLower.includes("cf-turnstile") ||
      snippetLower.includes("challenge-platform"))
  ) {
    return "CF_CHALLENGE";
  }
  if (
    (status === 401 || status === 403) &&
    (snippetLower.includes("new-api-user") || snippetLower.includes("rix-api-user"))
  ) {
    return "NEW_API_USER_HEADER_REQUIRED";
  }
  if (status === 401 || status === 403) return "SESSION_EXPIRED";
  if (status === 429) return "RATE_LIMITED";
  return "OTHER";
}

export function buildRelayAdminHeaders(
  token: string,
  userId?: string | number | null
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
  };
  if (userId !== undefined && userId !== null && String(userId).trim()) {
    const uid = String(userId).trim();
    headers["New-Api-User"] = uid;
    headers["Rix-Api-User"] = uid;
    headers["Veloera-User"] = uid;
  }
  return headers;
}
