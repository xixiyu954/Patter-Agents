"use strict";

/**
 * Patter v7.4.0 — Realtime Voice Session Controller
 * Implements Gemini Live / OpenAI Realtime production barge-in patterns:
 * - Instant playback cut + server truncate event with exact playedMs
 * - Muted-item ID guard dropping late in-flight audio deltas (eliminates orphaned audio)
 * - 20ms PCM frame alignment slicer (16kHz 16-bit mono = 640 bytes/frame)
 * - No-goodbye guard & grace window + Patter BP2 cockpit breathing state mapping
 */

const COCKPIT_BREATHING_MAP = Object.freeze({
  idle: "calm",
  listening: "attentive",
  thinking: "pulsing",
  speaking: "flowing",
  interrupted: "alert"
});

const PCM_16K_20MS_BYTES = 640;

function sliceAudioFrames(buffer, frameBytes = PCM_16K_20MS_BYTES) {
  if (!Number.isSafeInteger(frameBytes) || frameBytes<1 || frameBytes>4096) throw new RangeError("无效音频帧长");
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  if (buf.length === 0) return [];
  if(buf.length>8388608||Math.ceil(buf.length/frameBytes)>16384)throw new RangeError("单批音频过长");
  const frames = [];
  for (let offset = 0; offset < buf.length; offset += frameBytes) {
    const slice = buf.subarray(offset, Math.min(offset + frameBytes, buf.length));
    if (slice.length === frameBytes) {
      frames.push(slice);
    } else {
      const padded = Buffer.alloc(frameBytes, 0);
      slice.copy(padded);
      frames.push(padded);
    }
  }
  return frames;
}

function createVoiceSessionController(options = {}) {
  const graceWindowMs = options.graceWindowMs || 8000;
  let state = "idle";
  let activeItemId = null;
  let bargeInCount = 0;
  let pendingEndAt = null;
  const mutedItemIds = new Set();

  function getSnapshot() {
    return {
      state,
      cockpitBreathing: COCKPIT_BREATHING_MAP[state] || "calm",
      activeItemId,
      bargeInCount,
      pendingEnd: pendingEndAt !== null
    };
  }

  function startListening() {
    pendingEndAt = null;
    state = "listening";
    return getSnapshot();
  }

  function startThinking() {
    state = "thinking";
    return getSnapshot();
  }

  function startAssistantItem(itemId) {
    if (typeof itemId!=="string"||!itemId.trim()||mutedItemIds.has(itemId)) throw new TypeError("需要新音频段编号");
    pendingEndAt=null;
    activeItemId = itemId;
    state = "speaking";
    return getSnapshot();
  }

  /**
   * True barge-in: mutes active itemId to drop late deltas, emits server truncate event.
   */
  function onUserBargeIn({ playedMs = 0 } = {}) {
    pendingEndAt = null;
    if (state !== "speaking" || !activeItemId) {
      state = "listening";
      return { interrupted: false, truncateEvent: null, snapshot: getSnapshot() };
    }
    const canceledId = activeItemId;
    mutedItemIds.add(canceledId);
    if(mutedItemIds.size>128)mutedItemIds.delete(mutedItemIds.values().next().value);
    activeItemId = null;
    bargeInCount += 1;
    state = "listening";
    return {
      interrupted: true,
      truncateEvent: {
        type: "conversation.item.truncate",
        itemId: canceledId,
        audioEndMs: Math.max(0, Math.round(Number(playedMs || 0)))
      },
      snapshot: getSnapshot()
    };
  }

  /**
   * Drops orphaned in-flight audio deltas belonging to an interrupted itemId.
   */
  function acceptAudioDelta({ itemId, chunk }) {
    const id = String(itemId || "");
    if (mutedItemIds.has(id)) {
      return { accepted: false, reason: "dropped_muted_stale_delta", frames: [] };
    }
    if(state!=="speaking"||!id||id!==activeItemId)return {accepted:false,reason:"inactive_item",frames:[]};
    return {
      accepted: true,
      frames: sliceAudioFrames(chunk)
    };
  }

  /**
   * No-goodbye guard + 8s grace window before hanging up voice session.
   */
  function requestEndSession({ hasSpokenFarewell = false, now = Date.now() } = {}) {
    if (!hasSpokenFarewell) {
      return {
        allowed: false,
        reason: "no_goodbye_guard_requires_farewell_first",
        snapshot: getSnapshot()
      };
    }
    pendingEndAt = now + graceWindowMs;
    return {
      allowed: true,
      graceUntil: pendingEndAt,
      snapshot: getSnapshot()
    };
  }

  function finalizeEndIfExpired(now = Date.now()) {
    if (pendingEndAt !== null && now >= pendingEndAt) {
      pendingEndAt = null;
      activeItemId = null;
      state = "idle";
      return { ended: true, snapshot: getSnapshot() };
    }
    return { ended: false, snapshot: getSnapshot() };
  }

  return {
    getSnapshot,
    startListening,
    startThinking,
    startAssistantItem,
    onUserBargeIn,
    acceptAudioDelta,
    requestEndSession,
    finalizeEndIfExpired
  };
}

module.exports = {
  COCKPIT_BREATHING_MAP,
  PCM_16K_20MS_BYTES,
  sliceAudioFrames,
  createVoiceSessionController
};
