/**
 * PR-15 ACP bridge + heterogeneous review pipeline (stage 3).
 *
 * Boundary (xhigh pre-review P0-12): a real ACP agent process can run
 * arbitrary tools inside its own runtime, which Patter cannot prove
 * constrained in stage 3. The stage-3 facade therefore refuses to
 * start real ACP bridges; this module delivers the bridge transport
 * (tested against an isolated fake process), the strict heterogeneous
 * review pipeline, and an injected-notification hook. No Electron
 * value imports: notification capability is injected by the main
 * process, so requiring this module has no Electron side effects.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { killProcessTree } from "./workspaceEngineeringTools";
import type { WorktreeReviewBundle } from "./worktreeIsolationService";

export interface AcpUpdateEvent {
  sessionId: string;
  kind: "thought" | "tool_call" | "text" | "done";
  text: string;
}

const MAX_PROTOCOL_LINE_CHARS = 1024 * 1024;

export class AcpAgentBridge {
  private proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private closed = false;
  private stderrTail = "";
  private readonly pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  constructor(
    command: string,
    args: string[],
    cwd: string,
    onUpdate: (evt: AcpUpdateEvent) => void,
    env?: NodeJS.ProcessEnv
  ) {
    this.proc = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      ...(env ? { env } : {}),
    });
    const rl = createInterface({ input: this.proc.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.length > MAX_PROTOCOL_LINE_CHARS) return;
      try {
        const msg = JSON.parse(trimmed);
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const h = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          clearTimeout(h.timer);
          if (msg.error) h.reject(new Error(msg.error.message || "ACP error"));
          else h.resolve(msg.result);
        } else if (msg.method === "session/update" && msg.params) {
          onUpdate({
            sessionId: String(msg.params.sessionId ?? ""),
            kind: msg.params.kind ?? "text",
            text: String(msg.params.text ?? ""),
          });
        }
      } catch {
        // ignore non-protocol lines
      }
    });
    this.proc.stderr.on("data", (d: Buffer) => {
      this.stderrTail = (this.stderrTail + d.toString("utf8")).slice(-8192);
    });
    const failAll = (err: Error) => {
      for (const [id, h] of this.pending.entries()) {
        clearTimeout(h.timer);
        h.reject(err);
        this.pending.delete(id);
      }
    };
    this.proc.on("error", (err) => failAll(new Error(`ACP 启动失败：${err.message}`)));
    this.proc.stdin.on("error", () => undefined);
    this.proc.on("exit", (code) => failAll(new Error(`ACP 进程退出（exit=${code ?? "null"}）`)));
  }

  request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 60_000,
    signal?: AbortSignal
  ): Promise<T> {
    if (this.closed) return Promise.reject(new Error("ACP bridge 已关闭"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP 请求超时：${method} (>${timeoutMs}ms)`));
      }, timeoutMs);
      const onAbort = () => {
        if (this.pending.delete(id)) {
          clearTimeout(timer);
          reject(new Error("ABORTED: ACP 请求已取消"));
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
        this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async dispose(): Promise<void> {
    this.closed = true;
    for (const [id, h] of this.pending.entries()) {
      clearTimeout(h.timer);
      h.reject(new Error("ACP bridge 已关闭"));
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

export interface HeterogeneousReviewResult {
  passed: boolean;
  reviewerModel: string;
  blockingIssues: string[];
  summary: string;
}

export const MAX_REVIEW_DIFF_CHARS = 28_000;

export async function runHeterogeneousReviewPipeline(opts: {
  generatorModel: string;
  reviewerModel: string;
  reviewBundle: WorktreeReviewBundle;
  invokeReviewer: (reviewerModel: string, prompt: string) => Promise<string>;
}): Promise<HeterogeneousReviewResult> {
  if (opts.reviewBundle.changedFiles.length === 0) {
    return {
      passed: true,
      reviewerModel: opts.reviewerModel,
      blockingIssues: [],
      summary: "本次任务未产生文件变更。",
    };
  }
  if (opts.reviewBundle.unifiedDiff.length > MAX_REVIEW_DIFF_CHARS) {
    return {
      passed: false,
      reviewerModel: opts.reviewerModel,
      blockingIssues: ["Diff 超出当前自动评审窗口，必须分段评审或人工复核完整变更。"],
      summary: "自动评审覆盖范围不足，禁止直接放行。",
    };
  }
  const reviewPrompt = [
    `你是独立代码评审专家，请审查由 ${opts.generatorModel} 生成的 Git Diff。`,
    `请严格检查：1) 安全漏洞与越权；2) 空指针/并发/边界缺陷；3) 破坏既有接口或删错逻辑。`,
    `输出 JSON：{"passed": boolean, "blockingIssues": string[], "summary": string}`,
    `--- 变更统计 ---\n${opts.reviewBundle.diffStat}`,
    `--- Unified Diff ---\n${opts.reviewBundle.unifiedDiff}`,
  ].join("\n\n");
  const raw = await opts.invokeReviewer(opts.reviewerModel, reviewPrompt);
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("Invalid reviewer result object.");
    }
    const result = parsed as Record<string, unknown>;
    if (
      typeof result.passed !== "boolean" ||
      !Array.isArray(result.blockingIssues) ||
      !result.blockingIssues.every((issue: unknown) => typeof issue === "string") ||
      typeof result.summary !== "string"
    ) {
      throw new Error("Invalid reviewer result schema.");
    }
    const blockingIssues = result.blockingIssues.map(String);
    return {
      passed: result.passed === true && blockingIssues.length === 0,
      reviewerModel: opts.reviewerModel,
      blockingIssues,
      summary: result.summary,
    };
  } catch {
    return {
      passed: false,
      reviewerModel: opts.reviewerModel,
      blockingIssues: ["评审模型未返回有效结构化结论，需人工复核 Diff"],
      summary: raw.slice(0, 300),
    };
  }
}

export interface ReviewNotifier {
  notify(opts: { title: string; body: string; onFocusReview: () => void }): void;
}

export type AcpBridgeFactory = (
  ...args: ConstructorParameters<typeof AcpAgentBridge>
) => AcpAgentBridge;
export type AcpReviewOptions = Parameters<typeof runHeterogeneousReviewPipeline>[0];

export class AcpAndReviewPipeline {
  private readonly bridges = new Set<AcpAgentBridge>();

  constructor(
    private readonly bridgeFactory: AcpBridgeFactory = (command, args, cwd, onUpdate, env) =>
      new AcpAgentBridge(command, args, cwd, onUpdate, env),
    private readonly notifier?: ReviewNotifier
  ) {}

  createBridge(...args: ConstructorParameters<typeof AcpAgentBridge>): AcpAgentBridge {
    const bridge = this.bridgeFactory(...args);
    this.bridges.add(bridge);
    return bridge;
  }

  async review(options: AcpReviewOptions): Promise<HeterogeneousReviewResult> {
    const generatorModel = options.generatorModel.trim();
    const reviewerModel = options.reviewerModel.trim();
    if (
      !generatorModel ||
      !reviewerModel ||
      generatorModel.toLowerCase() === reviewerModel.toLowerCase()
    ) {
      return {
        passed: false,
        reviewerModel: options.reviewerModel,
        blockingIssues: ["异构评审需要明确且不同的生成模型与评审模型。"],
        summary: "未满足独立评审条件，需人工复核。",
      };
    }
    try {
      return await runHeterogeneousReviewPipeline(options);
    } catch {
      return {
        passed: false,
        reviewerModel: options.reviewerModel,
        blockingIssues: ["评审服务调用失败，未取得可验证的评审结果。"],
        summary: "需重试或人工复核。",
      };
    }
  }

  notify(opts: { title: string; body: string; onFocusReview: () => void }): void {
    this.notifier?.notify(opts);
  }

  async disposeBridge(bridge: AcpAgentBridge): Promise<void> {
    if (!this.bridges.has(bridge)) return;
    await bridge.dispose();
    this.bridges.delete(bridge);
  }

  async dispose(): Promise<void> {
    const bridges = [...this.bridges];
    const results = await Promise.allSettled(bridges.map((b) => this.disposeBridge(b)));
    if (results.some((r) => r.status === "rejected")) {
      throw new Error("Failed to dispose ACP bridge(s).");
    }
  }
}
