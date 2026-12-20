import type {
  StreamIdentity,
  StreamSnapshotPacket,
  StreamTerminalPacket,
} from "../../shared/ipc/streamEvents";

/**
 * Main-process authoritative stream snapshots (PR-7, stage 1+2).
 *
 * Records cumulative text/reasoning/seq/terminal per full stream identity
 * so a future renderer can resynchronise after a reload. This stage exposes
 * no IPC channel (the shipped renderer cannot consume snapshots yet); the
 * registry is internal and unit-tested. Entries are capped and expire so a
 * long session cannot grow memory without bound.
 */

const MAX_ENTRIES = 200;
const MAX_TEXT_CHARS = 2_000_000;
const TERMINAL_TTL_MS = 10 * 60_000;

interface SnapshotEntry {
  identity: StreamIdentity;
  text: string;
  reasoning: string;
  seq: number | null;
  terminal?: Pick<StreamTerminalPacket, "type" | "error" | "usage">;
  updatedAtMs: number;
}

function identityKey(identity: StreamIdentity): string {
  return JSON.stringify([
    identity.conversationId,
    identity.messageId,
    identity.branchId ?? null,
    identity.runId ?? null,
    identity.agentId ?? null,
  ]);
}

export class StreamSnapshotRegistry {
  private readonly entries = new Map<string, SnapshotEntry>();

  recordDelta(
    identity: StreamIdentity,
    delta: { text?: string; reasoning?: string; seq?: number }
  ): void {
    const key = identityKey(identity);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        identity: { ...identity },
        text: "",
        reasoning: "",
        seq: null,
        updatedAtMs: Date.now(),
      };
      this.entries.set(key, entry);
      this.evictOverflow();
    }
    if (entry.terminal) return; // sealed streams never grow again
    if (delta.text && entry.text.length < MAX_TEXT_CHARS) {
      entry.text = (entry.text + delta.text).slice(0, MAX_TEXT_CHARS);
    }
    if (delta.reasoning && entry.reasoning.length < MAX_TEXT_CHARS) {
      entry.reasoning = (entry.reasoning + delta.reasoning).slice(0, MAX_TEXT_CHARS);
    }
    if (typeof delta.seq === "number") entry.seq = delta.seq;
    entry.updatedAtMs = Date.now();
  }

  recordTerminal(
    identity: StreamIdentity,
    terminal: Pick<StreamTerminalPacket, "type" | "error" | "usage">
  ): void {
    const key = identityKey(identity);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        identity: { ...identity },
        text: "",
        reasoning: "",
        seq: null,
        updatedAtMs: Date.now(),
      };
      this.entries.set(key, entry);
      this.evictOverflow();
    }
    if (!entry.terminal) entry.terminal = terminal;
    entry.updatedAtMs = Date.now();
  }

  getSnapshot(identity: StreamIdentity): StreamSnapshotPacket | null {
    this.pruneExpired();
    const entry = this.entries.get(identityKey(identity));
    if (!entry) return null;
    return {
      ...entry.identity,
      type: "snapshot",
      text: entry.text,
      reasoning: entry.reasoning,
      seq: entry.seq,
      ...(entry.terminal ? { terminal: entry.terminal } : {}),
    };
  }

  clear(identity: StreamIdentity): void {
    this.entries.delete(identityKey(identity));
  }

  get size(): number {
    return this.entries.size;
  }

  private evictOverflow(): void {
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  private pruneExpired(nowMs = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (entry.terminal && nowMs - entry.updatedAtMs > TERMINAL_TTL_MS) {
        this.entries.delete(key);
      }
    }
  }
}
