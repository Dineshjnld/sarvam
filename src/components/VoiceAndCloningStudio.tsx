"use client";

import { useState } from "react";
import { WaveformPlayer } from "@/components/WaveformPlayer";
import { buildSarvamHeaders } from "@/lib/client-headers";
import {
  SARVAM_LANGUAGES,
  type SarvamLanguageCode,
} from "@/lib/sarvam/languages";
import {
  VOICE_CATALOG,
  VOICE_CATEGORIES,
  type VoiceSpec,
} from "@/lib/sarvam/voices";
import type {
  AcousticMetrics,
  ClonedVoiceSummary,
  SessionSettings,
  TelemetryRun,
  WatermarkResult,
} from "@/lib/types";

let voiceSeq = 0;
function nextVoiceRunId(voiceId: string): string {
  voiceSeq += 1;
  return `voice-${voiceSeq}-${voiceId}`;
}

interface VoiceAndCloningStudioProps {
  settings: SessionSettings;
  onRecordRun: (run: TelemetryRun) => void;
  onAnnounce: (msg: string) => void;
  onError: (msg: string) => void;
}

export function VoiceAndCloningStudio({
  settings,
  onRecordRun,
  onAnnounce,
  onError,
}: VoiceAndCloningStudioProps) {
  // Content Studio: Instant Voice Cloning
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceSummary[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [cloneName, setCloneName] = useState("My Studio Voice");
  const [cloneLang, setCloneLang] = useState<SarvamLanguageCode>("hi-IN");
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneText, setCloneText] = useState(
    "नमस्ते! यह मेरी क्लोन की गई आवाज़ का क्रॉस-लिंग्वल परीक्षण है।"
  );
  const [cloneAudio, setCloneAudio] = useState<{
    audioBase64: string;
    mimeType: string;
    acousticMetrics?: AcousticMetrics | null;
    latencyMs: number;
  } | null>(null);
  const [watermark, setWatermark] = useState<WatermarkResult | null>(null);
  const [cloneBusy, setCloneBusy] = useState<string | null>(null);
  const [cloneNotice, setCloneNotice] = useState<string>("");

  // Expressive Voice Explorer
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [auditionTag, setAuditionTag] = useState<string>("<whisper>");
  const [auditionResult, setAuditionResult] = useState<{
    voiceId: string;
    audioBase64: string;
    mimeType: string;
    metrics?: AcousticMetrics | null;
    latencyMs: number;
  } | null>(null);
  const [auditionBusyId, setAuditionBusyId] = useState<string | null>(null);

  const loadWorkspaceVoices = async () => {
    setCloneBusy("list");
    try {
      const res = await fetch("/api/content-studio/voices", {
        headers: buildSarvamHeaders(settings, false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to list cloned voices.");
      setClonedVoices(data.voices ?? []);
      if (data.voices?.[0]?.id && !selectedVoiceId) {
        setSelectedVoiceId(data.voices[0].id);
      }
      onAnnounce(`Loaded ${(data.voices ?? []).length} cloned voice(s) from Content Studio.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not load voices.");
    } finally {
      setCloneBusy(null);
    }
  };

  const handleCreateClonedVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloneFile) {
      onError("Choose a clean 5–15s reference audio clip (WAV/MP3) first.");
      return;
    }
    setCloneBusy("create");
    setCloneNotice("");
    try {
      const form = new FormData();
      form.append("file", cloneFile);
      form.append("name", cloneName);
      form.append("languageCode", cloneLang);
      const res = await fetch("/api/content-studio/voices", {
        method: "POST",
        headers: buildSarvamHeaders(settings, false),
        body: form,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const reasons = Array.isArray(data.failureReasons)
          ? ` (${data.failureReasons.join("; ")})`
          : "";
        throw new Error(`${data.error || "Voice clone creation rejected"}${reasons}`);
      }
      setSelectedVoiceId(data.voiceId);
      setCloneNotice(
        `Created cloned voice ${data.voiceId}. Auto-transcript: "${data.referenceText ?? ""}"`
      );
      await loadWorkspaceVoices();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Voice clone creation failed.");
    } finally {
      setCloneBusy(null);
    }
  };

  const handleSynthesizeClone = async () => {
    if (!selectedVoiceId) {
      onError("Select or create a cloned voice ID first.");
      return;
    }
    setCloneBusy("synth");
    setWatermark(null);
    try {
      const res = await fetch("/api/content-studio/clone", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          voiceId: selectedVoiceId,
          text: cloneText,
          languageCode: cloneLang,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Synthesis failed.");
      setCloneAudio({
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || "audio/wav",
        acousticMetrics: data.acousticMetrics,
        latencyMs: data.latencyMs,
      });
      onAnnounce(`Synthesized cross-lingual cloned speech in ${data.latencyMs}ms.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Cloned synthesis failed.");
    } finally {
      setCloneBusy(null);
    }
  };

  const handleDetectWatermark = async () => {
    if (!cloneAudio?.audioBase64) return;
    setCloneBusy("watermark");
    try {
      const res = await fetch("/api/content-studio/watermark", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          audioBase64: cloneAudio.audioBase64,
          mimeType: cloneAudio.mimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Watermark detection failed.");
      setWatermark(data);
      onAnnounce(`Watermark verdict: ${data.verdict} (${data.analysedSeconds}s analyzed).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Watermark check failed.");
    } finally {
      setCloneBusy(null);
    }
  };

  const auditionVoice = async (voice: VoiceSpec) => {
    setAuditionBusyId(voice.id);
    const isHindi = voice.localeHint.includes("hi-IN");
    const sample = isHindi
      ? `${auditionTag} सुनो... आज शाम कहानी मंच पर कुछ ख़ास होने वाला है!`
      : `${auditionTag} Wait... did you hear that knock just outside the studio door?`;
    const langCode: SarvamLanguageCode = isHindi ? "hi-IN" : "en-IN";

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          text: sample,
          languageCode: langCode,
          speaker: voice.id,
          targetModel: "beta",
          transport: "rest",
          takes: 1,
          outputAudioCodec: "wav",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Audition failed.");
      const t = data.takes?.[0];
      if (!t?.ok) throw new Error(t?.error || "Voice audition failed.");
      setAuditionResult({
        voiceId: voice.id,
        audioBase64: t.audioBase64,
        mimeType: t.mimeType,
        metrics: t.acousticMetrics,
        latencyMs: t.latencyMs,
      });
      onRecordRun({
        id: nextVoiceRunId(voice.id),
        timestamp: new Date().toISOString(),
        source: "voice",
        caseId: voice.id,
        caseLabel: `Voice audition: ${voice.id}`,
        languageCode: langCode,
        speaker: voice.id,
        targetModel: "beta",
        transport: "rest",
        tagsTested: [auditionTag.replace(/[<>\[\]]/g, "")],
        expectedText: sample,
        takeIndex: 1,
        httpStatus: t.httpStatus,
        ok: t.ok,
        requestId: t.requestId,
        warnings: t.warnings,
        latencyMs: t.latencyMs,
        acousticMetrics: t.acousticMetrics,
        audioBase64: t.audioBase64,
        mimeType: t.mimeType,
      });
      onAnnounce(`Auditioned ${voice.id} with ${auditionTag}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Voice audition failed.");
    } finally {
      setAuditionBusyId(null);
    }
  };

  const filteredVoices = VOICE_CATALOG.filter((v) => {
    if (category !== "all" && v.category !== category) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        v.id.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.localeHint.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="tab-panel-inner">
      {/* Content Studio: Instant Voice Cloning & Watermark Detect */}
      <section className="panel" aria-labelledby="cloning-heading">
        <div className="panel-header">
          <div>
            <h2 id="cloning-heading" className="section-title">
              Content Studio — Instant Voice Cloning &amp; Watermark Audit
            </h2>
            <p className="section-desc">
              Capture a character voice once (5–15s clean audio), synthesize
              cross-lingual speech across 12 Indian languages, and verify AI
              provenance via Sarvam&apos;s watermark detector.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={Boolean(cloneBusy)}
            onClick={() => void loadWorkspaceVoices()}
          >
            {cloneBusy === "list" ? "Loading..." : "Refresh Workspace Voices"}
          </button>
        </div>

        <div className="split-grid">
          <form onSubmit={handleCreateClonedVoice} className="panel-sunken" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <h3 className="sub-heading" style={{ margin: 0 }}>
              1. Create Saved Cloned Voice
            </h3>
            <div className="field">
              <label htmlFor="clone-name">Character Voice Name</label>
              <input
                id="clone-name"
                className="input"
                value={cloneName}
                onChange={(e) => setCloneName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="clone-lang">Reference / Target Language</label>
              <select
                id="clone-lang"
                className="select"
                value={cloneLang}
                onChange={(e) => setCloneLang(e.target.value as SarvamLanguageCode)}
              >
                {SARVAM_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="clone-file">Reference Audio (WAV/MP3, 5–60s)</label>
              <input
                id="clone-file"
                type="file"
                accept="audio/*"
                className="input"
                onChange={(e) => setCloneFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={Boolean(cloneBusy)}
            >
              {cloneBusy === "create" ? "Creating voice..." : "Clone Voice (POST /voices/create)"}
            </button>
            {cloneNotice ? (
              <p className="field-hint" style={{ margin: 0 }} role="status">
                {cloneNotice}
              </p>
            ) : null}
          </form>

          <div className="panel-sunken" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <h3 className="sub-heading" style={{ margin: 0 }}>
              2. Speak &amp; Verify Watermark
            </h3>
            <div className="field">
              <label htmlFor="selected-voice-id">Saved Cloned Voice ID</label>
              <input
                id="selected-voice-id"
                list="workspace-cloned-voices"
                className="input mono"
                value={selectedVoiceId}
                onChange={(e) => setSelectedVoiceId(e.target.value)}
                placeholder="svc-..."
              />
              <datalist id="workspace-cloned-voices">
                {clonedVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.language ?? "multi"})
                  </option>
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="clone-script">Cross-Lingual Script</label>
              <textarea
                id="clone-script"
                className="textarea"
                style={{ minHeight: "72px" }}
                value={cloneText}
                onChange={(e) => setCloneText(e.target.value)}
              />
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(cloneBusy)}
                onClick={() => void handleSynthesizeClone()}
              >
                {cloneBusy === "synth" ? "Synthesizing..." : "Speak in Cloned Voice"}
              </button>
              {cloneAudio ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(cloneBusy)}
                  onClick={() => void handleDetectWatermark()}
                >
                  {cloneBusy === "watermark" ? "Checking..." : "Detect AI Watermark"}
                </button>
              ) : null}
            </div>
            {cloneAudio ? (
              <WaveformPlayer
                audioBase64={cloneAudio.audioBase64}
                mimeType={cloneAudio.mimeType}
                metrics={cloneAudio.acousticMetrics}
                label="Cloned voice playback"
              />
            ) : null}
            {watermark ? (
              <div className="badge badge-accent">
                Watermark verdict: {watermark.verdict} ({watermark.analysedSeconds.toFixed(2)}s analyzed)
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* 11-Language Readiness Grid */}
      <section className="panel" aria-labelledby="lang-grid-heading">
        <div className="panel-header">
          <div>
            <h2 id="lang-grid-heading" className="section-title">
              11-Language Coverage Matrix
            </h2>
            <p className="section-desc">
              Odia uses <code>od-IN</code> on TTS, Saaras v4 REST, Mayura,
              Document AI, Voice Cloning, and Dictionaries (mapped to{" "}
              <code>or-IN</code> automatically on Dictate).
            </p>
          </div>
        </div>
        <div className="lang-grid">
          {SARVAM_LANGUAGES.map((l) => (
            <div key={l.code} className="lang-card">
              <div className="row-between">
                <strong lang={l.htmlLang}>{l.nativeName}</strong>
                <span className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                  {l.code}
                </span>
              </div>
              <div style={{ fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                {l.name} · {l.script}
              </div>
              <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                {l.defaultSpeaker}
              </div>
              {l.crossLingualFallback ? (
                <span className="badge badge-warn" style={{ alignSelf: "flex-start" }}>
                  Cross-lingual
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* 20-Genre Voice Explorer */}
      <section className="panel" aria-labelledby="voice-explorer-heading">
        <div className="panel-header">
          <div>
            <h2 id="voice-explorer-heading" className="section-title">
              20-Genre Expressive Voice Explorer
            </h2>
            <p className="section-desc">
              Audition curated voices verified for Sarvam&apos;s latest TTS model.
            </p>
          </div>
          <div className="row-wrap">
            <label htmlFor="voice-search" className="visually-hidden">
              Search voices
            </label>
            <input
              id="voice-search"
              type="search"
              className="input"
              style={{ width: "200px", minHeight: "38px" }}
              placeholder="Search voice ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <label htmlFor="voice-cat" className="visually-hidden">
              Filter by category
            </label>
            <select
              id="voice-cat"
              className="select"
              style={{ width: "auto", minHeight: "38px" }}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">All 20 categories</option>
              {VOICE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <label htmlFor="audition-tag" className="visually-hidden">
              Audition emotion tag
            </label>
            <select
              id="audition-tag"
              className="select"
              style={{ width: "auto", minHeight: "38px" }}
              value={auditionTag}
              onChange={(e) => setAuditionTag(e.target.value)}
            >
              <option value="<whisper>">&lt;whisper&gt;</option>
              <option value="<happy>">&lt;happy&gt;</option>
              <option value="<fear>">&lt;fear&gt;</option>
              <option value="<angry>">&lt;angry&gt;</option>
              <option value="<sad>">&lt;sad&gt;</option>
              <option value="<shout>">&lt;shout&gt;</option>
              <option value="<confused>">&lt;confused&gt;</option>
              <option value="<lust>">&lt;lust&gt;</option>
            </select>
          </div>
        </div>

        {auditionResult ? (
          <div style={{ marginBlockEnd: "1rem" }}>
            <p className="field-hint" style={{ marginBlockEnd: "0.35rem" }}>
              Last audition: <code>{auditionResult.voiceId}</code> ({auditionResult.latencyMs}ms)
            </p>
            <WaveformPlayer
              audioBase64={auditionResult.audioBase64}
              mimeType={auditionResult.mimeType}
              metrics={auditionResult.metrics}
              label={`Audition for ${auditionResult.voiceId}`}
            />
          </div>
        ) : null}

        <div className="voice-grid">
          {filteredVoices.map((v) => (
            <div key={v.id} className="voice-card">
              <div>
                <div className="mono" style={{ fontWeight: 600, fontSize: "0.82rem", wordBreak: "break-word" }}>
                  {v.id}
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--ink-secondary)", marginTop: "0.2rem" }}>
                  {v.category} · {v.localeHint}
                </div>
                {v.whisperFriendly ? (
                  <span className="badge badge-ok" style={{ marginTop: "0.35rem" }}>
                    Whisper-friendly
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(auditionBusyId)}
                onClick={() => void auditionVoice(v)}
              >
                {auditionBusyId === v.id ? "Auditioning..." : `Audition ${auditionTag}`}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
