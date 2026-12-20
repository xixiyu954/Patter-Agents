import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  writeFileSync,
} from "node:fs";

import {
  isAbsolute,
  join,
} from "node:path";

export type ImChannelProvider =
  | "wecom"
  | "feishu"
  | "telegram";

export interface IncomingImMessage {
  provider: ImChannelProvider;
  senderId: string;
  chatId: string;
  text: string;
  timestampSec: number;
  messageId?: string;
  signature?: string;
}

export interface ImBridgeConfig {
  enabled: boolean;
  provider: ImChannelProvider;
  allowedSenderIds: string[];
  allowedChatIds?: string[];
  signingSecret?: string;
  maxClockSkewSec?: number;

  /**
   * 明确映射命令到受信任的工作流 ID。
   * 不接受远端直接指定 workflowId。
   */
  commandMap?: Readonly<Record<string, string>>;

  /**
   * 默认不回复。
   * 即便启用也仅发送固定接收状态。
   */
  allowStatusReply?: boolean;
}

export interface ImBridgeResult {
  accepted: boolean;
  reason?: string;
}

export interface ImBridgeStatus {
  enabled: boolean;
  wired: boolean;
  reason:
    | "IM_DISABLED"
    | "IM_SCHEDULER_DISABLED"
    | "IM_CHANNEL_NOT_WIRED"
    | "IM_CHANNEL_NOT_CONFIGURED"
    | "IM_READY";
}

export interface ImBridgeTransport {
  isConfigured: () => boolean;
  handleIncoming: (
    message: IncomingImMessage,
    rawPayload?: string,
    meta?: Record<string, unknown>
  ) => Promise<ImBridgeResult>;
}

export interface ImBridgeDeps {
  getConfig?: () => ImBridgeConfig;
  transport?: ImBridgeTransport;

  /**
   * 保留既有装配接口的兼容位置。
   * 生产骨架绝不调用这些函数。
   */
  triggerWorkflowByCommand?: (
    commandKey: string,
    argsText: string,
    senderTag: string
  ) => Promise<unknown>;

  replyToChat?: (
    chatId: string,
    text: string
  ) => Promise<void>;
}

export function getImBridgeStatus(flags: {
  imRemoteBridge: boolean;
  workflowScheduler: boolean;
  transportWired?: boolean;
  configured?: boolean;
}): ImBridgeStatus {
  if (!flags.imRemoteBridge) {
    return {
      enabled: false,
      wired: Boolean(flags.transportWired),
      reason: "IM_DISABLED",
    };
  }

  if (!flags.workflowScheduler) {
    return {
      enabled: false,
      wired: Boolean(flags.transportWired),
      reason: "IM_SCHEDULER_DISABLED",
    };
  }

  if (!flags.transportWired) {
    return {
      enabled: false,
      wired: false,
      reason: "IM_CHANNEL_NOT_WIRED",
    };
  }

  if (!flags.configured) {
    return {
      enabled: false,
      wired: true,
      reason: "IM_CHANNEL_NOT_CONFIGURED",
    };
  }

  return {
    enabled: true,
    wired: true,
    reason: "IM_READY",
  };
}

function verifyHmac(
  rawPayload: string,
  signature: string | undefined,
  secret: string | undefined
): boolean {
  if (
    typeof rawPayload !== "string" ||
    !rawPayload ||
    Buffer.byteLength(rawPayload, "utf8") > 64 * 1024 ||
    typeof secret !== "string" ||
    Buffer.byteLength(secret, "utf8") < 32 ||
    typeof signature !== "string" ||
    !/^[a-fA-F0-9]{64}$/u.test(signature)
  ) {
    return false;
  }

  const expected = createHmac("sha256", secret)
    .update(rawPayload, "utf8")
    .digest();

  const actual = Buffer.from(signature, "hex");

  return (
    actual.length === expected.length &&
    timingSafeEqual(expected, actual)
  );
}

/**
 * 生产骨架。
 *
 * 无渠道连接、无自动接收、无远程触发、无回复。
 * 不通过布尔配置、传入假 secret 或注入回调改变此规则。
 */
export class ImRemoteBridge {
  private readonly transport: ImBridgeTransport | null;

  constructor(deps?: ImBridgeDeps) {
    this.transport = deps?.transport ?? null;
  }

  get isTransportWired(): boolean {
    return this.transport !== null;
  }

  isConfigured(): boolean {
    return this.transport ? this.transport.isConfigured() === true : false;
  }

  verifySignature(
    rawPayload: string,
    signature: string | undefined,
    secret: string | undefined
  ): boolean {
    return verifyHmac(
      rawPayload,
      signature,
      secret
    );
  }

  async handleIncoming(
    message: IncomingImMessage,
    rawPayload = "",
    meta?: Record<string, unknown>
  ): Promise<ImBridgeResult> {
    if (!this.transport) {
      return {
        accepted: false,
        reason: "IM_CHANNEL_NOT_WIRED",
      };
    }
    return this.transport.handleIncoming(message, rawPayload, meta);
  }
}

export interface ImMessageClaimStore {
  /**
   * 必须是跨实例的原子 insert-if-absent。
   * 返回 true 仅表示本次调用首次成功认领。
   */
  claim: (key: string) => boolean | Promise<boolean>;
}

/**
 * 用于测试模拟协议的持久化收件箱。
 * 只存储摘要，不保存 rawPayload、senderId 或消息文本。
 *
 * 生产正式接线应迁移到仓储的唯一约束事务实现，
 * 并配套保留期限、异常恢复及容量治理。
 */
export class FileImMessageClaimStore
implements ImMessageClaimStore {
  private readonly directory: string;

  constructor(directory: string) {
    if (!isAbsolute(directory)) {
      throw new Error("IM_CLAIM_DIRECTORY_REQUIRED");
    }

    mkdirSync(directory, {
      recursive: true,
      mode: 0o700,
    });

    const stat = lstatSync(directory);

    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error("IM_INVALID_CLAIM_DIRECTORY");
    }

    this.directory = realpathSync(directory);
  }

  claim(key: string): boolean {
    if (!/^[a-f0-9]{64}$/u.test(key)) {
      throw new Error("IM_INVALID_CLAIM_KEY");
    }

    const target = join(
      this.directory,
      `${key}.claim`
    );

    let fd: number;

    try {
      fd = openSync(target, "wx", 0o600);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code === "EEXIST"
      ) {
        return false;
      }

      throw error;
    }

    try {
      writeFileSync(fd, "1\n", "utf8");
      fsyncSync(fd);
      return true;
    } finally {
      closeSync(fd);
    }
  }
}

export interface SimulatedImMessage
  extends IncomingImMessage {
  messageId: string;
}

export interface SimulatedImTransportDependencies {
  getConfig: () => ImBridgeConfig;

  nowSec?: () => number;

  workflowSchedulerEnabled: () => boolean;

  claimStore: ImMessageClaimStore;

  workflowExists: (
    workflowId: string
  ) => boolean | Promise<boolean>;

  /**
   * 测试替身必须返回实际排队结果。
   * 正式渠道未接通，不导出生产触发器。
   */
  enqueueWorkflow: (request: {
    workflowId: string;
    argsText: string;
    senderTag: string;
    messageKey: string;
  }) => Promise<{
    workflowId: string;
    runId: string;
    status: "queued";
  }>;

  replyToChat: (
    chatId: string,
    fixedStatus: string
  ) => Promise<void>;
}

/**
 * 仅定义模拟协议，不代表企微、飞书或 Telegram 的官方协议。
 * 所有影响授权的字段都包含在签名输入中。
 */
export function canonicalSimulatedImPayload(
  message: SimulatedImMessage
): string {
  return JSON.stringify([
    "patter-im-simulation-v1",
    message.provider,
    message.messageId,
    message.senderId,
    message.chatId,
    message.timestampSec,
    message.text,
  ]);
}

function validIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function denied(reason: string): ImBridgeResult {
  return { accepted: false, reason };
}

/**
 * 仅用于 verify-stage5 的模拟传输测试。
 * 主进程生产装配不得 import 或调用此工厂。
 */
export function createSimulatedImTransportForTests(
  deps: SimulatedImTransportDependencies
): {
  handleIncoming: (
    message: SimulatedImMessage,
    rawPayload: string
  ) => Promise<ImBridgeResult>;
} {
  return {
    async handleIncoming(
      message: SimulatedImMessage,
      rawPayload: string
    ): Promise<ImBridgeResult> {
      let config: ImBridgeConfig;

      try {
        config = deps.getConfig();

        if (
          !config.enabled ||
          !deps.workflowSchedulerEnabled()
        ) {
          return denied("IM_DISABLED");
        }
      } catch {
        return denied("IM_CONFIG_UNAVAILABLE");
      }

      if (
        !message ||
        !["wecom", "feishu", "telegram"]
          .includes(message.provider) ||
        message.provider !== config.provider ||
        !validIdentifier(message.messageId) ||
        !validIdentifier(message.senderId) ||
        !validIdentifier(message.chatId) ||
        typeof message.text !== "string" ||
        Buffer.byteLength(message.text, "utf8") > 8192 ||
        !Number.isSafeInteger(message.timestampSec) ||
        message.timestampSec <= 0
      ) {
        return denied("IM_INVALID_MESSAGE");
      }

      const expectedPayload =
        canonicalSimulatedImPayload(message);

      if (
        rawPayload !== expectedPayload ||
        !verifyHmac(
          rawPayload,
          message.signature,
          config.signingSecret
        )
      ) {
        return denied("IM_INVALID_SIGNATURE");
      }

      const now = deps.nowSec
        ? deps.nowSec()
        : Math.floor(Date.now() / 1000);

      const skew = config.maxClockSkewSec ?? 300;

      if (
        !Number.isSafeInteger(now) ||
        !Number.isSafeInteger(skew) ||
        skew < 1 ||
        skew > 600 ||
        Math.abs(now - message.timestampSec) > skew
      ) {
        return denied("IM_TIMESTAMP_REJECTED");
      }

      if (
        !Array.isArray(config.allowedSenderIds) ||
        !config.allowedSenderIds.includes(
          message.senderId
        )
      ) {
        return denied("IM_SENDER_NOT_ALLOWED");
      }

      if (
        !Array.isArray(config.allowedChatIds) ||
        !config.allowedChatIds.includes(
          message.chatId
        )
      ) {
        return denied("IM_CHAT_NOT_ALLOWED");
      }

      const match = message.text.trim().match(
        /^\/run[ \t]+([a-zA-Z0-9_-]{1,64})(?:[ \t]+([^\r\n]{1,2048}))?$/u
      );

      if (!match) {
        return denied("IM_INVALID_COMMAND");
      }

      const commandKey = match[1];
      const argsText = (match[2] ?? "").trim();

      const map = config.commandMap;

      if (
        !map ||
        !Object.prototype.hasOwnProperty.call(
          map,
          commandKey
        )
      ) {
        return denied("IM_COMMAND_NOT_MAPPED");
      }

      const workflowId = map[commandKey];

      if (!validIdentifier(workflowId)) {
        return denied("IM_COMMAND_NOT_MAPPED");
      }

      try {
        if (!(await deps.workflowExists(workflowId))) {
          return denied("IM_WORKFLOW_NOT_FOUND");
        }
      } catch {
        return denied("IM_WORKFLOW_LOOKUP_FAILED");
      }

      const secret = config.signingSecret;

      if (!secret) {
        return denied("IM_INVALID_SIGNATURE");
      }

      const senderDigest = createHmac("sha256", secret)
        .update(JSON.stringify([
          "sender",
          message.provider,
          message.senderId,
        ]))
        .digest("hex");

      const senderTag =
        `im:${message.provider}:${senderDigest.slice(0, 24)}`;

      const messageKey = createHash("sha256")
        .update(JSON.stringify([
          "message",
          message.provider,
          message.chatId,
          message.messageId,
        ]))
        .digest("hex");

      try {
        if (!(await deps.claimStore.claim(messageKey))) {
          return denied("IM_DUPLICATE");
        }
      } catch {
        return denied("IM_DEDUP_UNAVAILABLE");
      }

      /*
       * 先持久化认领再排队。
       * 排队失败后不自动释放认领，避免不确定结果下重复触发。
       */
      try {
        const run = await deps.enqueueWorkflow({
          workflowId,
          argsText,
          senderTag,
          messageKey,
        });

        if (
          !run ||
          run.workflowId !== workflowId ||
          run.status !== "queued" ||
          !validIdentifier(run.runId)
        ) {
          return denied("IM_ENQUEUE_NOT_CONFIRMED");
        }
      } catch {
        return denied("IM_ENQUEUE_FAILED");
      }

      if (config.allowStatusReply === true) {
        try {
          await deps.replyToChat(
            message.chatId,
            "工作流已排队，后续敏感操作仍需本地审批。"
          );
        } catch {
          return {
            accepted: true,
            reason: "IM_REPLY_FAILED",
          };
        }
      }

      return { accepted: true };
    },
  };
}
