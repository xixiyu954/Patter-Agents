"use strict";

const assert = require("assert");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const {
  PCM_16K_20MS_BYTES,
  sliceAudioFrames,
  createVoiceSessionController
} = require("../out/main/p621/voiceSession740");
const {
  MAX_VISION_FPS,
  selectVoicePipeline,
  sanitizeScreenContext
} = require("../out/main/p621/screenPrivacy740");

function run() {
  let pass = 0;

  // 1. All 12 schemas (05 through 99-voice-companion) pass real applyP621Schemas
  const { applied } = auditSchemas();
  assert.ok(applied.length >= 12, `Expected >=12 schemas, got ${applied.length}`);
  assert.ok(applied.includes("p621.99-voice-companion"));
  pass++;

  // 2. True barge-in emits exact truncate event & drops late in-flight audio deltas
  const ctrl = createVoiceSessionController({ graceWindowMs: 8000 });
  ctrl.startListening();
  assert.strictEqual(ctrl.getSnapshot().cockpitBreathing, "attentive");
  ctrl.startAssistantItem("item_42");
  assert.strictEqual(ctrl.getSnapshot().cockpitBreathing, "flowing");

  const barge = ctrl.onUserBargeIn({ playedMs: 1340 });
  assert.strictEqual(barge.interrupted, true);
  assert.strictEqual(barge.truncateEvent.itemId, "item_42");
  assert.strictEqual(barge.truncateEvent.audioEndMs, 1340);

  const stale = ctrl.acceptAudioDelta({ itemId: "item_42", chunk: Buffer.alloc(640, 1) });
  assert.strictEqual(stale.accepted, false);
  assert.strictEqual(stale.reason, "dropped_muted_stale_delta");
  pass++;

  // 3. 20ms PCM audio frame alignment slices and zero-pads tail frame cleanly
  const frames = sliceAudioFrames(Buffer.alloc(1300, 7));
  assert.strictEqual(frames.length, 3);
  assert.strictEqual(frames[0].length, PCM_16K_20MS_BYTES);
  assert.strictEqual(frames[2].length, PCM_16K_20MS_BYTES);
  pass++;

  // 4. No-goodbye guard blocks abrupt end_session; grace window cancels on speech_started
  const deniedEnd = ctrl.requestEndSession({ hasSpokenFarewell: false, now: 1000 });
  assert.strictEqual(deniedEnd.allowed, false);

  const okEnd = ctrl.requestEndSession({ hasSpokenFarewell: true, now: 1000 });
  assert.strictEqual(okEnd.allowed, true);
  assert.strictEqual(ctrl.finalizeEndIfExpired(5000).ended, false);

  // User speaks during grace window -> cancels hangup
  ctrl.onUserBargeIn();
  assert.strictEqual(ctrl.getSnapshot().pendingEnd, false);
  assert.strictEqual(ctrl.finalizeEndIfExpired(20000).ended, false);
  pass++;

  // 5. Privacy fallback switches to local sherpa-onnx + Piper when offline, privacyMode, or sensitiveScreen
  assert.strictEqual(selectVoicePipeline({}).pipeline, "cloud_realtime");
  const localPriv = selectVoicePipeline({ privacyMode: true });
  assert.strictEqual(localPriv.pipeline, "local_sherpa_piper");
  assert.strictEqual(localPriv.cloudUploadAllowed, false);
  assert.strictEqual(selectVoicePipeline({ offline: true }).pipeline, "local_sherpa_piper");
  pass++;

  // 6. Sensitive desktop window blocks frame upload & masks title
  const sens = sanitizeScreenContext({
    windowTitle: "1Password — Personal Vault",
    ocrText: "master password xyz",
    requestedFps: 5
  });
  assert.strictEqual(sens.sensitive, true);
  assert.strictEqual(sens.allowFrameUpload, false);
  assert.strictEqual(sens.effectiveFps, 0);
  assert.strictEqual(sens.windowTitle, "[MASKED_SENSITIVE_WINDOW]");
  pass++;

  // 7. Normal desktop window clamps FPS to 1 and redacts secrets in OCR text
  const safe = sanitizeScreenContext({
    windowTitle: "VS Code — Patter v7.4.0",
    ocrText: "Token: sk-abcdef1234567890abcdef123456",
    requestedFps: 10
  });
  assert.strictEqual(safe.sensitive, false);
  assert.strictEqual(safe.effectiveFps, MAX_VISION_FPS);
  assert.ok(!safe.redactedOcrText.includes("sk-abcdef1234567890abcdef123456"));
  pass++;

  console.log(`verify-740-voice-companion: ${pass} passed, 0 failed`);
}

run();
