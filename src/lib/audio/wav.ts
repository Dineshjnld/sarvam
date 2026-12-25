import type { AcousticMetrics } from "@/lib/types";

interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  samples: Float32Array; // mono mixed, normalized -1..1
}

const MIN_DB = -96;

function linearToDbfs(value: number): number {
  if (value <= 1e-5) return MIN_DB;
  return Math.max(MIN_DB, 20 * Math.log10(value));
}

function round(num: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

export function parseWavBuffer(buf: Buffer): ParsedWav | null {
  if (buf.length < 44) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF") return null;
  if (buf.toString("ascii", 8, 12) !== "WAVE") return null;

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkId === "fmt " && chunkSize >= 16 && payloadStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(payloadStart);
      channels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      bitDepth = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === "data") {
      dataOffset = payloadStart;
      dataSize = Math.min(chunkSize, buf.length - payloadStart);
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || channels <= 0 || sampleRate <= 0) return null;
  if (audioFormat !== 1 && audioFormat !== 3) return null;

  const bytesPerSample = bitDepth / 8;
  if (bytesPerSample <= 0) return null;
  const frameSize = bytesPerSample * channels;
  const frameCount = Math.floor(dataSize / frameSize);
  const samples = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataOffset + i * frameSize + ch * bytesPerSample;
      let val = 0;
      if (audioFormat === 1 && bitDepth === 16) {
        val = buf.readInt16LE(pos) / 32768;
      } else if (audioFormat === 1 && bitDepth === 8) {
        val = (buf.readUInt8(pos) - 128) / 128;
      } else if (audioFormat === 1 && bitDepth === 24) {
        const b0 = buf.readUInt8(pos);
        const b1 = buf.readUInt8(pos + 1);
        const b2 = buf.readInt8(pos + 2);
        val = ((b2 << 16) | (b1 << 8) | b0) / 8388608;
      } else if (audioFormat === 1 && bitDepth === 32) {
        val = buf.readInt32LE(pos) / 2147483648;
      } else if (audioFormat === 3 && bitDepth === 32) {
        val = buf.readFloatLE(pos);
      }
      sum += val;
    }
    samples[i] = sum / channels;
  }

  return { sampleRate, channels, bitDepth, samples };
}

function computeRms(samples: Float32Array, start: number, end: number): number {
  const len = end - start;
  if (len <= 0) return 0;
  let sumSq = 0;
  for (let i = start; i < end; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / len);
}

export function analyzeWavBuffer(buf: Buffer): AcousticMetrics | null {
  const parsed = parseWavBuffer(buf);
  if (!parsed || parsed.samples.length === 0) return null;

  const { sampleRate, channels, bitDepth, samples } = parsed;
  const totalFrames = samples.length;
  const durationSec = totalFrames / sampleRate;

  let peak = 0;
  let clippingSamples = 0;
  for (let i = 0; i < totalFrames; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
    if (abs >= 0.999) clippingSamples++;
  }

  const rmsAll = computeRms(samples, 0, totalFrames);
  const mid = Math.floor(totalFrames / 2);
  const firstHalfRms = computeRms(samples, 0, mid);
  const secondHalfRms = computeRms(samples, mid, totalFrames);
  const firstHalfRmsDbfs = linearToDbfs(firstHalfRms);
  const secondHalfRmsDbfs = linearToDbfs(secondHalfRms);

  // Silence analysis using 20ms windows at -42 dBFS threshold
  const windowSize = Math.max(1, Math.floor(sampleRate * 0.02));
  const silenceThreshold = 10 ** (-42 / 20);
  const windowCount = Math.floor(totalFrames / windowSize);
  const isSilent: boolean[] = [];

  for (let w = 0; w < windowCount; w++) {
    const wRms = computeRms(samples, w * windowSize, (w + 1) * windowSize);
    isSilent.push(wRms < silenceThreshold);
  }

  let leadingWindows = 0;
  while (leadingWindows < isSilent.length && isSilent[leadingWindows]) {
    leadingWindows++;
  }

  let trailingWindows = 0;
  while (
    trailingWindows < isSilent.length - leadingWindows &&
    isSilent[isSilent.length - 1 - trailingWindows]
  ) {
    trailingWindows++;
  }

  let maxMidSilentWindows = 0;
  let currentRun = 0;
  for (let w = leadingWindows; w < isSilent.length - trailingWindows; w++) {
    if (isSilent[w]) {
      currentRun++;
      if (currentRun > maxMidSilentWindows) maxMidSilentWindows = currentRun;
    } else {
      currentRun = 0;
    }
  }

  // 64 normalized peak bars for waveform rendering
  const bars = 64;
  const barSize = Math.max(1, Math.floor(totalFrames / bars));
  const rawPeaks: number[] = [];
  let maxBarPeak = 1e-4;
  for (let b = 0; b < bars; b++) {
    const start = b * barSize;
    const end = b === bars - 1 ? totalFrames : Math.min(totalFrames, start + barSize);
    let localPeak = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > localPeak) localPeak = a;
    }
    rawPeaks.push(localPeak);
    if (localPeak > maxBarPeak) maxBarPeak = localPeak;
  }

  const waveformPeaks = rawPeaks.map((p) => round(p / maxBarPeak, 3));

  return {
    sampleRate,
    channels,
    bitDepth,
    durationSec: round(durationSec, 2),
    rmsDbfs: round(linearToDbfs(rmsAll), 1),
    peakDbfs: round(linearToDbfs(peak), 1),
    clippingSamples,
    leadingSilenceMs: leadingWindows * 20,
    trailingSilenceMs: trailingWindows * 20,
    maxMidSilenceMs: maxMidSilentWindows * 20,
    firstHalfRmsDbfs: round(firstHalfRmsDbfs, 1),
    secondHalfRmsDbfs: round(secondHalfRmsDbfs, 1),
    energyFadeDb: round(secondHalfRmsDbfs - firstHalfRmsDbfs, 1),
    waveformPeaks,
  };
}

function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = srcPos - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

export function encodeMonoPcm16Wav(
  samples: Float32Array,
  sampleRate: number
): Buffer {
  const dataBytes = samples.length * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);

  const pcm = Buffer.alloc(dataBytes);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  return Buffer.concat([header, pcm]);
}

/**
 * Stitches multiple WAV clips into a single master mono PCM16 WAV with
 * configurable silence gaps between clips. Linearly resamples if sample rates differ.
 */
export function stitchWavBuffers(
  clips: { buffer: Buffer; pauseAfterMs?: number }[],
  defaultGapMs = 350
): { buffer: Buffer; durationSec: number; sampleRate: number } {
  const parsedClips: { samples: Float32Array; pauseAfterMs: number; sampleRate: number }[] =
    [];

  for (const clip of clips) {
    const parsed = parseWavBuffer(clip.buffer);
    if (!parsed || parsed.samples.length === 0) continue;
    parsedClips.push({
      samples: parsed.samples,
      pauseAfterMs: Math.max(0, Math.min(5000, clip.pauseAfterMs ?? defaultGapMs)),
      sampleRate: parsed.sampleRate,
    });
  }

  if (parsedClips.length === 0) {
    throw new Error("No valid PCM WAV buffers supplied to stitch.");
  }

  const targetRate = parsedClips[0].sampleRate;
  const segments: Float32Array[] = [];
  let totalFrames = 0;

  for (let i = 0; i < parsedClips.length; i++) {
    const normalized = resampleLinear(
      parsedClips[i].samples,
      parsedClips[i].sampleRate,
      targetRate
    );
    segments.push(normalized);
    totalFrames += normalized.length;

    if (i < parsedClips.length - 1 && parsedClips[i].pauseAfterMs > 0) {
      const gapFrames = Math.round(
        (targetRate * parsedClips[i].pauseAfterMs) / 1000
      );
      if (gapFrames > 0) {
        segments.push(new Float32Array(gapFrames));
        totalFrames += gapFrames;
      }
    }
  }

  const combined = new Float32Array(totalFrames);
  let cursor = 0;
  for (const seg of segments) {
    combined.set(seg, cursor);
    cursor += seg.length;
  }

  return {
    buffer: encodeMonoPcm16Wav(combined, targetRate),
    durationSec: round(totalFrames / targetRate, 2),
    sampleRate: targetRate,
  };
}
