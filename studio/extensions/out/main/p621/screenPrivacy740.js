"use strict";

/**
 * Patter v7.4.0 — Screen Context Privacy Masker & Local STT/TTS Privacy Fallback Router
 * Combines Gemini Live 1 FPS cap, local sherpa-onnx/whisper.cpp + Piper fallback,
 * and memoryService640 secret redaction.
 */

const { redactSecrets } = require("./memoryService640");

const SENSITIVE_WINDOW_PATTERNS = [
  /1password|bitwarden|keepass|lastpass|keychain/i,
  /\.env\b|secrets?\.(json|ya?ml)/i,
  /bank|支付宝|微信支付|网银|paypal|stripe\s+dashboard/i,
  /inprivate|incognito|无痕浏览/i
];

const MAX_VISION_FPS = 1;

/**
 * Automatically switches between cloud realtime (Gemini Live / OpenAI Realtime)
 * and fully local on-device speech stack (Silero VAD + sherpa-onnx + Piper TTS).
 */
function selectVoicePipeline({ offline = false, privacyMode = false, sensitiveScreen = false } = {}) {
  if (offline || privacyMode || sensitiveScreen) {
    return {
      pipeline: "local_sherpa_piper",
      vad: "silero_vad_onnx",
      stt: "sherpa_onnx_streaming",
      tts: "piper_local_tts",
      cloudUploadAllowed: false,
      reason: offline ? "offline_mode" : (privacyMode ? "user_privacy_mode" : "sensitive_window_detected")
    };
  }
  return {
    pipeline: "cloud_realtime",
    vad: "server_semantic_vad",
    stt: "bidirectional_realtime",
    tts: "bidirectional_realtime",
    cloudUploadAllowed: true,
    reason: "standard_low_latency_realtime"
  };
}

/**
 * Inspects active desktop window & OCR context before attaching to voice/vision stream.
 * Blocks raw frame upload for sensitive windows and redacts credentials from OCR text.
 */
function sanitizeScreenContext({ windowTitle = "", ocrText = "", requestedFps = 1 } = {}) {
  const title = String(windowTitle || "");
  const matchedPattern = SENSITIVE_WINDOW_PATTERNS.find((pat) => pat.test(title));
  const clampedFps = Math.max(0, Math.min(MAX_VISION_FPS, Number(requestedFps || 1)));

  if (matchedPattern) {
    return {
      sensitive: true,
      allowFrameUpload: false,
      effectiveFps: 0,
      windowTitle: "[MASKED_SENSITIVE_WINDOW]",
      redactedOcrText: "",
      reason: `Blocked screen capture for sensitive window matching ${matchedPattern}`
    };
  }

  return {
    sensitive: false,
    allowFrameUpload: clampedFps > 0,
    effectiveFps: clampedFps,
    windowTitle: title,
    redactedOcrText: redactSecrets(String(ocrText || "")),
    reason: "safe_screen_context"
  };
}

module.exports = {
  MAX_VISION_FPS,
  selectVoicePipeline,
  sanitizeScreenContext
};
