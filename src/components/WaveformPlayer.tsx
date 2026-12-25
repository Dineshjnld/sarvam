"use client";

import { useEffect, useRef } from "react";
import type { AcousticMetrics, WordTimestamp } from "@/lib/types";

interface WaveformPlayerProps {
  audioBase64?: string;
  mimeType?: string;
  metrics?: AcousticMetrics | null;
  words?: WordTimestamp[];
  languageHtmlLang?: string;
  label?: string;
}

export function WaveformPlayer({
  audioBase64,
  mimeType = "audio/wav",
  metrics,
  words = [],
  languageHtmlLang = "en",
  label = "Synthesized audio clip",
}: WaveformPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeWordRef = useRef<number>(-1);
  const wordRefs = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !metrics?.waveformPeaks?.length) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 54;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const peaks = metrics.waveformPeaks;
    const barGap = 2;
    const barWidth = Math.max(2, (width - barGap * (peaks.length - 1)) / peaks.length);
    const midY = height / 2;

    peaks.forEach((p, idx) => {
      const h = Math.max(3, p * (height - 8));
      const x = idx * (barWidth + barGap);
      ctx.fillStyle = idx < peaks.length / 2 ? "#c84b31" : "#8c5c10";
      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barWidth, h, 2);
      ctx.fill();
    });
  }, [metrics]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || words.length === 0) return;

    const onTimeUpdate = () => {
      const t = audio.currentTime;
      const idx = words.findIndex((w) => t >= w.start && t <= w.end + 0.08);
      if (idx !== activeWordRef.current) {
        if (activeWordRef.current >= 0) {
          wordRefs.current[activeWordRef.current]?.classList.remove("active");
        }
        if (idx >= 0) {
          wordRefs.current[idx]?.classList.add("active");
        }
        activeWordRef.current = idx;
      }
    };

    const onEnded = () => {
      if (activeWordRef.current >= 0) {
        wordRefs.current[activeWordRef.current]?.classList.remove("active");
        activeWordRef.current = -1;
      }
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
    };
  }, [words]);

  if (!audioBase64) return null;

  const src = `data:${mimeType};base64,${audioBase64}`;

  return (
    <div className="waveform-box">
      {metrics?.waveformPeaks?.length ? (
        <canvas
          ref={canvasRef}
          className="waveform-canvas"
          aria-hidden="true"
        />
      ) : null}

      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={src}
        className="audio-native"
        aria-label={label}
      />

      {metrics ? (
        <div className="row-wrap mono" style={{ color: "var(--ink-muted)", fontSize: "0.75rem" }}>
          <span>Duration: {metrics.durationSec}s</span>
          <span>RMS: {metrics.rmsDbfs} dBFS</span>
          <span>Peak: {metrics.peakDbfs} dBFS</span>
          <span>
            Fade (2nd−1st half): {metrics.energyFadeDb > 0 ? "+" : ""}
            {metrics.energyFadeDb} dB
          </span>
          <span>Lead sil: {metrics.leadingSilenceMs}ms</span>
          <span>Max mid sil: {metrics.maxMidSilenceMs}ms</span>
          {metrics.clippingSamples > 0 ? (
            <span className="badge badge-err">
              Clip: {metrics.clippingSamples}
            </span>
          ) : null}
        </div>
      ) : null}

      {words.length > 0 ? (
        <div
          className="caption-track"
          lang={languageHtmlLang}
          aria-label="Synchronized Saaras v4 word transcript"
        >
          {words.map((w, i) => (
            <span
              key={`${w.start}-${i}`}
              ref={(el) => {
                wordRefs.current[i] = el;
              }}
              className="caption-word"
              title={`${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s`}
            >
              {w.text}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
