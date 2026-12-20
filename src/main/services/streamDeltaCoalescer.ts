import type {
  CompactStreamEvent,
  StreamDeltaPacket,
  StreamIdentity,
  StreamTerminalPacket,
} from "../../shared/ipc/streamEvents";

export type {
  CompactStreamEvent,
  StreamDeltaPacket,
  StreamEvent,
  StreamIdentity,
  StreamSnapshotPacket,
  StreamTerminalPacket,
} from "../../shared/ipc/streamEvents";

type StreamBatchEmitter = (events: CompactStreamEvent[]) => void;

type StreamDeltaInput = Pick<
  StreamIdentity,
  "branchId" | "runId" | "agentId"
> & {
  text?: string;
  reasoning?: string;
};

interface PendingDelta {
  identity: StreamIdentity;
  text: string;
  reasoning: string;
}

function copyStreamIdentity(source: StreamIdentity): StreamIdentity {
  const identity: StreamIdentity = {
    conversationId: source.conversationId,
    messageId: source.messageId,
  };

  for (const field of ["branchId", "runId", "agentId"] as const) {
    const value = source[field];

    if (value !== undefined) {
      identity[field] = value;
    }
  }

  return identity;
}

function streamIdentityKey(identity: StreamIdentity): string {
  return JSON.stringify([
    identity.conversationId,
    identity.messageId,
    identity.branchId ?? null,
    identity.runId ?? null,
    identity.agentId ?? null,
  ]);
}

const MAX_PENDING_CHARS = 512_000;
const MAX_ENDED_STREAMS = 1000;

/**
 * Integration note (stage 1+2): the packs-optimized copy of this file was
 * missing the constructor, all fields and the requireEmitter /
 * resolveIdentity / assertStreamOpen / setEmitter members (33 strict-tsc
 * errors; Phase 1 only syntax-checked it). They are reconstructed here from
 * the INTEGRATION_CHECKLIST contract:
 *   new StreamDeltaCoalescer(emitBatch, 33, identity)  // bound identity
 *   new StreamDeltaCoalescer(emitBatch)                // legacy unbound
 *   new StreamDeltaCoalescer() + setEmitter(emitBatch) // deferred wiring
 * Pushing before an emitter is wired throws instead of silently dropping.
 */
export class StreamDeltaCoalescer {
  private emitBatch: StreamBatchEmitter | undefined;
  private readonly flushIntervalMs: number;
  private readonly boundIdentity: StreamIdentity | null;
  private readonly pending = new Map<string, PendingDelta>();
  private readonly endedStreams = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private windowVisible = true;
  private disposed = false;
  private seq = 0;
  private pendingError: Error | null = null;

  constructor(
    emitBatch?: StreamBatchEmitter | null,
    flushIntervalMs = 33,
    identity?: StreamIdentity
  ) {
    this.emitBatch = emitBatch ?? undefined;
    this.flushIntervalMs =
      Number.isFinite(flushIntervalMs) && flushIntervalMs > 0
        ? flushIntervalMs
        : 33;
    this.boundIdentity = identity ? copyStreamIdentity(identity) : null;
  }

  setEmitter(emitBatch: StreamBatchEmitter): void {
    if (this.disposed) throw new Error("StreamDeltaCoalescer is disposed");
    this.emitBatch = emitBatch;
  }

  private requireEmitter(): StreamBatchEmitter {
    if (this.pendingError) {
      const err = this.pendingError;
      this.pendingError = null;
      throw err;
    }
    if (!this.emitBatch) {
      throw new Error(
        "StreamDeltaCoalescer emitter is not wired; call setEmitter() before pushing deltas"
      );
    }
    return this.emitBatch;
  }

  private resolveIdentity(input: StreamIdentity): StreamIdentity {
    if (!input.conversationId || !input.messageId) {
      throw new Error("Stream identity requires conversationId and messageId");
    }
    const bound = this.boundIdentity;
    if (!bound) return copyStreamIdentity(input);
    if (
      input.conversationId !== bound.conversationId ||
      input.messageId !== bound.messageId
    ) {
      throw new Error("Stream identity does not match the bound identity");
    }
    const resolved = copyStreamIdentity(bound);
    for (const field of ["branchId", "runId", "agentId"] as const) {
      const value = input[field];
      if (value !== undefined) {
        if (bound[field] !== undefined && bound[field] !== value) {
          throw new Error(`Stream identity field ${field} conflicts with the bound identity`);
        }
        resolved[field] = value;
      }
    }
    return resolved;
  }

  private assertStreamOpen(key: string): void {
    if (this.disposed) throw new Error("StreamDeltaCoalescer is disposed");
    if (this.endedStreams.has(key)) {
      throw new Error("Stream is already terminated; a retry needs a new identity");
    }
  }

  private pendingChars(): number {
    let total = 0;
    for (const item of this.pending.values()) {
      total += item.text.length + item.reasoning.length;
    }
    return total;
  }

  setWindowVisible(visible: boolean): void {
    if (this.disposed) return;

    this.windowVisible = visible;

    if (visible && this.pending.size > 0) {
      this.flushNow();
    }
  }

  pushDelta(
    conversationId: string,
    messageId: string,
    delta: StreamDeltaInput
  ): void {
    this.requireEmitter();

    const identity = this.resolveIdentity({
      ...delta,
      conversationId,
      messageId,
    });

    const key = streamIdentityKey(identity);

    // Check terminal state even for empty deltas.
    this.assertStreamOpen(key);

    if (!delta.text && !delta.reasoning) return;

    const existing = this.pending.get(key);

    if (existing) {
      if (delta.text) existing.text += delta.text;
      if (delta.reasoning) existing.reasoning += delta.reasoning;
    } else {
      this.pending.set(key, {
        identity,
        text: delta.text ?? "",
        reasoning: delta.reasoning ?? "",
      });
    }

    // Hidden windows buffer, but never without bound: flush early once the
    // pending text grows past the cap so memory cannot grow indefinitely.
    if (!this.windowVisible && this.pendingChars() > MAX_PENDING_CHARS) {
      this.flushNow();
      return;
    }

    if (this.windowVisible && this.flushTimer === null) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        try {
          this.flushNow();
        } catch (err) {
          // Never swallow emitter failures in a timer: surface them on the
          // next push/terminal via requireEmitter().
          this.pendingError =
            err instanceof Error ? err : new Error(String(err));
        }
      }, this.flushIntervalMs);
    }
  }

  emitTerminal(evt: StreamTerminalPacket): void {
    const emitBatch = this.requireEmitter();
    const identity = this.resolveIdentity(evt);
    const key = streamIdentityKey(identity);

    this.assertStreamOpen(key);

    // Seal before invoking any external callback. Otherwise a synchronous
    // emitter could re-enter pushDelta() while the final batch is flushing.
    this.endedStreams.add(key);
    if (this.endedStreams.size > MAX_ENDED_STREAMS) {
      const oldest = this.endedStreams.values().next().value;
      if (oldest !== undefined) this.endedStreams.delete(oldest);
    }

    // Always flush preceding deltas, even when the window is hidden.
    // If this submission throws, do not submit a misleading terminal.
    this.flushNow();

    emitBatch([
      {
        ...evt,
        ...identity,
      },
    ]);
  }

  flushNow(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.disposed || this.pending.size === 0) return;

    const emitBatch = this.requireEmitter();
    const batch: StreamDeltaPacket[] = [];

    for (const item of this.pending.values()) {
      this.seq += 1;

      const packet: StreamDeltaPacket = {
        ...item.identity,
        type: "delta",
        seq: this.seq,
      };

      if (item.text) {
        packet.textDelta = item.text;
      }

      if (item.reasoning) {
        packet.reasoningDelta = item.reasoning;
      }

      batch.push(packet);
    }

    // Clear before handing control to an external callback, so a reentrant
    // pushDelta() starts a new batch rather than mutating this one.
    this.pending.clear();

    emitBatch(batch);
  }

  dispose(): void {
    if (this.disposed) return;

    this.disposed = true;

    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    this.pending.clear();
    this.endedStreams.clear();
    this.emitBatch = undefined;
  }
}
