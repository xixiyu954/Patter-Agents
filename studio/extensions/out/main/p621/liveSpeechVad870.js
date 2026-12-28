"use strict";

// Web Crypto is available in both the isolated renderer and the supported Node runtime.
const crypto = globalThis.crypto;

// 16 kHz mono, 20 ms windows. Envelopes and voice activity are estimates,
// independent of the operating system recognizer. Never synthesize words here.
function profileRecording(pcm) {
  if (!(pcm instanceof Int16Array) || !pcm.length || pcm.length > 480000) throw Error("录音长度或格式有误");
  let voiced = 0, clipped = 0, peak = 0;
  const bars = Array(80).fill(0), frame = new Float32Array(320);
  for (let start=0;start<pcm.length;start+=frame.length) {
    const size = Math.min(frame.length,pcm.length-start);
    for (let i=0;i<size;i++) {
      const value = frame[i] = pcm[start+i]/32768;
      const amplitude = Math.abs(value);
      if (amplitude > .995) clipped++;
      peak = Math.max(peak,amplitude);
      const pos = Math.floor((start+i)*bars.length/pcm.length);
      bars[pos] = Math.max(bars[pos],amplitude);
    }
    const {rms,zcr} = analyzePcmFrame(frame.subarray(0,size));
    if (rms >= .018 && zcr >= .01 && zcr <= .55) voiced += size;
  }
  return {bars,peak,clipping:clipped/pcm.length>.01,voiceSeconds:voiced/16000};
}

function analyzePcmFrame(samples) {
  if (!samples || !samples.length) {
    return { rms: 0, zcr: 0 };
  }
  let sumSq = 0;
  let crossings = 0;
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    const v = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    sumSq += v * v;
    if (i > 0) {
      const prev = Number.isFinite(samples[i - 1]) ? Math.max(-1, Math.min(1, samples[i - 1])) : 0;
      if ((prev >= 0 && v < 0) || (prev < 0 && v >= 0)) crossings++;
    }
  }
  return {
    rms: Math.sqrt(sumSq / samples.length),
    zcr: crossings / samples.length
  };
}

/**
 * Hardened offline VAD segmenter:
 * - Bounded segment buffer (maxFramesPerSegment) prevents memory growth under continuous noise
 * - Auto-flushes prior active session if startSession is called again
 * - Clamps out-of-range/NaN PCM samples and handles USB hot-unplug cleanly
 */
function createLiveSpeechEngine({
  vadEnergyThreshold = 0.018,
  vadZcrMin = 0.01,
  vadZcrMax = 0.55,
  silenceFramesToCommit = 4,
  maxFramesPerSegment = 600,
  transcribeOffline = (frames) => `[离线听写:${frames.length}帧]`
} = {}) {
  let activeSession = null;
  let speechBuffer = [];
  let trailingSilence = 0;

  function flushBuffer(reason) {
    if (!activeSession || speechBuffer.length === 0) return null;
    const committedFrames = speechBuffer.slice();
    speechBuffer = [];
    trailingSilence = 0;
    const text = String(transcribeOffline(committedFrames) || "").trim();
    const segment = {
      index: activeSession.segments.length + 1,
      frameCount: committedFrames.length,
      reason,
      text,
      committedAt: new Date().toISOString()
    };
    activeSession.segments.push(segment);
    return segment;
  }

  function snapshotSession() {
    if (!activeSession) return null;
    return {
      ...activeSession,
      segmentCount: activeSession.segments.length,
      transcriptText: activeSession.segments.map((s) => s.text).filter(Boolean).join(" ")
    };
  }

  function stopSession() {
    if (!activeSession) return null;
    flushBuffer("manual_stop");
    activeSession.active = false;
    activeSession.endedAt = new Date().toISOString();
    return snapshotSession();
  }

  function startSession({ deviceLabel = "Default Microphone" } = {}) {
    if (activeSession && activeSession.active) {
      stopSession();
    }
    activeSession = {
      sessionId: crypto.randomUUID(),
      deviceLabel,
      vadEnergyThreshold,
      segments: [],
      interruptedByUnplug: false,
      active: true,
      startedAt: new Date().toISOString(),
      endedAt: null
    };
    speechBuffer = [];
    trailingSilence = 0;
    return { ...activeSession };
  }

  function pushPcmFrame(samples) {
    if (!activeSession || !activeSession.active) {
      return { accepted: false, voiced: false, committedSegment: null };
    }
    const { rms, zcr } = analyzePcmFrame(samples);
    const voiced = rms >= vadEnergyThreshold && zcr >= vadZcrMin && zcr <= vadZcrMax;

    let committedSegment = null;
    if (voiced) {
      speechBuffer.push(samples);
      trailingSilence = 0;
      if (speechBuffer.length >= maxFramesPerSegment) {
        committedSegment = flushBuffer("max_duration");
      }
    } else if (speechBuffer.length > 0) {
      trailingSilence += 1;
      if (trailingSilence >= silenceFramesToCommit) {
        committedSegment = flushBuffer("vad_silence");
      }
    }

    return { accepted: true, voiced, rms, zcr, committedSegment };
  }

  function handleDeviceUnplug() {
    if (!activeSession) {
      return { recovered: true, flushedSegment: null, session: null };
    }
    const flushedSegment = flushBuffer("device_unplug");
    activeSession.interruptedByUnplug = true;
    activeSession.active = false;
    activeSession.endedAt = new Date().toISOString();
    return {
      recovered: true,
      flushedSegment,
      session: snapshotSession()
    };
  }

  return {
    startSession,
    pushPcmFrame,
    handleDeviceUnplug,
    stopSession
  };
}

module.exports = {
  profileRecording,
  analyzePcmFrame,
  createLiveSpeechEngine
};
