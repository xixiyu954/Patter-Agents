/**
 * PR-13 MCP client transports + deferred tool catalog (stage 3).
 *
 * Stage-3 boundary (xhigh pre-review P0-10): the stdio transport is
 * delivered and unit-tested against an isolated fake server only; the
 * real startup flow never spawns a stdio MCP server and never reads a
 * settings-based stdio server list. The HTTP transport is wired only
 * to explicitly allowlisted remote connectors, and every tools/call
 * goes through ToolRegistry.invoke with fixed-L2 approval.
 *
 * Hardening vs the pack original: spawn/stdin error handling, bounded
 * stderr and protocol lines, pending-request cleanup on exit/close,
 * process-tree termination, bounded streaming SSE parsing, JSON-RPC
 * version/id validation, response size caps, caller cancellation.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { killProcessTree } from "./workspaceEngineeringTools";

export interface McpToolSpec {
  serverId: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpTransport {
  request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs?: number,
    signal?: AbortSignal
  ): Promise<T>;
  close(): Promise<void>;
}

const MAX_PROTOCOL_LINE_CHARS = 1024 * 1024;
const MAX_HTTP_RESPONSE_BYTES = 4 * 1024 * 1024;

export class StdioMcpTransport implements McpTransport {
  private proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private closed = false;
  private stderrTail = "";
  private readonly pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  constructor(command: string, args: string[], env: NodeJS.ProcessEnv, cwd?: string) {
    this.proc = spawn(command, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    const rl = createInterface({ input: this.proc.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.length > MAX_PROTOCOL_LINE_CHARS) return;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.jsonrpc !== undefined && msg.jsonrpc !== "2.0") return;
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) entry.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } catch {
        // ignore non-JSON lines
      }
    });
    this.proc.stderr.on("data", (d: Buffer) => {
      this.stderrTail = (this.stderrTail + d.toString("utf8")).slice(-8192);
    });
    const failAll = (err: Error) => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(err);
        this.pending.delete(id);
      }
    };
    this.proc.on("error", (err) => failAll(new Error(`MCP stdio 启动失败：${err.message}`)));
    this.proc.stdin.on("error", () => undefined);
    this.proc.on("exit", (code) => {
      failAll(new Error(`MCP stdio 进程退出（exit=${code ?? "null"}）`));
    });
  }

  request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 20_000,
    signal?: AbortSignal
  ): Promise<T> {
    if (this.closed) return Promise.reject(new Error("MCP stdio transport 已关闭"));
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} });
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP stdio 请求超时：${method} (>${timeoutMs}ms)`));
      }, timeoutMs);
      const onAbort = () => {
        if (this.pending.delete(id)) {
          clearTimeout(timer);
          reject(new Error("ABORTED: MCP 请求已取消"));
        }
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, {
        resolve: (v) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(v);
        },
        reject: (e) => {
          signal?.removeEventListener("abort", onAbort);
          reject(e);
        },
        timer,
      });
      try {
        this.proc.stdin.write(`${payload}\n`);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("MCP stdio transport 已关闭"));
      this.pending.delete(id);
    }
    if (!this.proc.killed) {
      killProcessTree(this.proc);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        this.proc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

export class StreamableHttpMcpTransport implements McpTransport {
  private nextId = 1;
  private sessionId: string | null = null;
  private closed = false;

  constructor(
    private readonly endpointUrl: string,
    private readonly headers: Record<string, string>,
    private readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>
  ) {}

  get currentSessionId(): string | null {
    return this.sessionId;
  }

  async request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 25_000,
    signal?: AbortSignal
  ): Promise<T> {
    if (this.closed) throw new Error("MCP HTTP transport 已关闭");
    const id = this.nextId++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const reqHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...this.headers,
      };
      if (this.sessionId) reqHeaders["Mcp-Session-Id"] = this.sessionId;
      const res = await this.fetchImpl(this.endpointUrl, {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} }),
        signal: controller.signal,
        redirect: "manual",
      });
      const sid = res.headers.get("mcp-session-id");
      if (sid) this.sessionId = sid;
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`MCP HTTP 重定向被拒绝（${res.status}），凭据不跨来源发送`);
      }
      if (res.status === 404 && this.sessionId) {
        this.sessionId = null;
        throw new Error("MCP 会话已失效（404），需重新初始化");
      }
      if (!res.ok) throw new Error(`MCP HTTP 错误：${res.status}`);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/event-stream")) {
        return await this.readSseResult<T>(res, id);
      }
      const text = await this.readBoundedText(res);
      if (!text.trim()) return undefined as T;
      const json = JSON.parse(text) as {
        jsonrpc?: string;
        id?: number;
        result?: T;
        error?: { code: number; message: string };
      };
      if (json.jsonrpc !== undefined && json.jsonrpc !== "2.0") {
        throw new Error("MCP 响应 jsonrpc 版本无效");
      }
      if (json.id !== id) throw new Error(`MCP 响应 id 不匹配（期望 ${id}，收到 ${json.id}）`);
      if (json.error) throw new Error(`MCP error ${json.error.code}: ${json.error.message}`);
      return json.result as T;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  private async readBoundedText(res: Response): Promise<string> {
    const body = res.body as unknown as {
      getReader?: () => { read(): Promise<{ done: boolean; value?: Uint8Array }> };
    } | null;
    if (body && typeof body.getReader === "function") {
      const reader = body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.length;
          if (total > MAX_HTTP_RESPONSE_BYTES) throw new Error("MCP 响应超出大小上限");
          chunks.push(Buffer.from(value));
        }
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    const text = await res.text();
    if (text.length > MAX_HTTP_RESPONSE_BYTES) throw new Error("MCP 响应超出大小上限");
    return text;
  }

  private async readSseResult<T>(res: Response, id: number): Promise<T> {
    const body = res.body as unknown as {
      getReader?: () => { read(): Promise<{ done: boolean; value?: Uint8Array }> };
    } | null;
    const parseEvent = (rawEvent: string): T | undefined => {
      const dataLines = rawEvent
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim());
      if (dataLines.length === 0) return undefined;
      const msg = JSON.parse(dataLines.join("\n")) as {
        jsonrpc?: string;
        id?: number;
        result?: T;
        error?: { code: number; message: string };
      };
      if (msg.id !== id) return undefined;
      if (msg.jsonrpc !== undefined && msg.jsonrpc !== "2.0") {
        throw new Error("MCP SSE 响应 jsonrpc 版本无效");
      }
      if (msg.error) throw new Error(`MCP error ${msg.error.code}: ${msg.error.message}`);
      return msg.result as T;
    };
    if (!body || typeof body.getReader !== "function") {
      const text = await this.readBoundedText(res);
      for (const event of text.split(/\r?\n\r?\n/)) {
        const result = parseEvent(event);
        if (result !== undefined) return result;
      }
      throw new Error(`MCP SSE 响应中未找到 id=${id} 的结果`);
    }
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.length;
        if (total > MAX_HTTP_RESPONSE_BYTES) throw new Error("MCP SSE 响应超出大小上限");
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.search(/\r?\n\r?\n/);
        while (boundary !== -1) {
          const event = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
          const result = parseEvent(event);
          if (result !== undefined) return result;
          boundary = buffer.search(/\r?\n\r?\n/);
        }
        if (buffer.length > MAX_PROTOCOL_LINE_CHARS) throw new Error("MCP SSE 事件超出大小上限");
      }
    }
    if (buffer.trim()) {
      const result = parseEvent(buffer);
      if (result !== undefined) return result;
    }
    throw new Error(`MCP SSE 响应中未找到 id=${id} 的结果`);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.sessionId = null;
  }
}

export class McpDeferredToolCatalog {
  private readonly allTools = new Map<string, McpToolSpec>();
  private readonly activeKeys = new Set<string>();

  registerServerTools(tools: McpToolSpec[]): void {
    for (const t of tools) this.allTools.set(`${t.serverId}::${t.name}`, t);
  }

  unregisterServer(serverId: string): void {
    for (const key of [...this.allTools.keys()]) {
      if (key.startsWith(`${serverId}::`)) {
        this.allTools.delete(key);
        this.activeKeys.delete(key);
      }
    }
  }

  searchAndActivate(query: string, limit = 6): McpToolSpec[] {
    const terms = query.toLowerCase().split(/[\s,._/-]+/).filter((t) => t.length >= 2);
    const scored = [...this.allTools.entries()]
      .map(([key, spec]) => {
        const hay = `${spec.serverId} ${spec.name} ${spec.description}`.toLowerCase();
        let score = 0;
        for (const term of terms) {
          if (spec.name.toLowerCase().includes(term)) score += 3;
          else if (hay.includes(term)) score += 1;
        }
        return { key, spec, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    for (const item of scored) this.activeKeys.add(item.key);
    return scored.map((x) => x.spec);
  }

  getActivatedSchemas(): McpToolSpec[] {
    return [...this.activeKeys]
      .map((k) => this.allTools.get(k))
      .filter((x): x is McpToolSpec => Boolean(x));
  }

  listAll(): McpToolSpec[] {
    return [...this.allTools.values()];
  }
}
