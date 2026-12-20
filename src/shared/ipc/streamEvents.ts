/**
 * Shared stream IPC protocol.
 *
 * This file is the single source of truth for stream event types.
 * It must remain usable by the main process, preload and renderer.
 *
 * Sequence numbers belong to an individual stream/coalescer instance.
 * They must not be compared across independent stream identities.
 */

/**
 * Full stream identity.
 *
 * Existing non-concurrent integrations may omit branchId, runId and agentId.
 * Concurrent runs and Workers must use independently bound identities.
 */
export interface StreamIdentity {
  conversationId: string;
  messageId: string;
  branchId?: string;
  runId?: string;
  agentId?: string;
}

/**
 * A compact incremental content packet.
 *
 * seq identifies the emitted delta packet, not an individual model token.
 */
export interface StreamDeltaPacket extends StreamIdentity {
  type: "delta";
  textDelta?: string;
  reasoningDelta?: string;
  seq: number;
}

/**
 * A terminal packet seals the stream.
 *
 * No further delta may be appended to the same ended stream.
 * Retrying or regenerating requires a new execution identity.
 */
export interface StreamTerminalPacket extends StreamIdentity {
  type: "done" | "error";
  error?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    costCny?: number;
    ttftMs?: number;
    durationMs?: number;
  };
}

/**
 * Existing compact transport union.
 *
 * Snapshot responses are intentionally not part of this union.
 */
export type CompactStreamEvent =
  | StreamDeltaPacket
  | StreamTerminalPacket;

/**
 * Authoritative full-content response for stream resynchronization.
 *
 * text and reasoning contain the complete authoritative content represented
 * by this snapshot. Use an empty string when the corresponding content is
 * absent.
 *
 * seq is the last numbered delta included in this snapshot.
 * null means that no numbered delta has been incorporated yet.
 *
 * An optional terminal restores the terminal state without replaying billing,
 * notifications, tool execution or other external side effects.
 *
 * The terminal shares the enclosing snapshot's identity.
 */
export interface StreamSnapshotPacket extends StreamIdentity {
  type: "snapshot";
  text: string;
  reasoning: string;
  seq: number | null;
  terminal?: Pick<
    StreamTerminalPacket,
    "type" | "error" | "usage"
  >;
}

/**
 * Complete shared event union, including authoritative resynchronization.
 */
export type StreamEvent =
  | CompactStreamEvent
  | StreamSnapshotPacket;
