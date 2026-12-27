"use client";

import { useRef, useState } from "react";
import { WaveformPlayer } from "@/components/WaveformPlayer";
import { buildSarvamHeaders } from "@/lib/client-headers";
import { SHOWCASE_SCENES } from "@/lib/presets/scenes";
import {
  LANGUAGE_BY_CODE,
  SARVAM_LANGUAGES,
  type SarvamLanguageCode,
} from "@/lib/sarvam/languages";
import { EMOTION_TAGS, SOUND_TAGS } from "@/lib/sarvam/tags";
import { VOICE_CATALOG } from "@/lib/sarvam/voices";
import { chunkExpressiveScript } from "@/lib/tts/chunker";
import {
  AUTO_FIXABLE_ISSUE_CODES,
  autoFixExpressiveScript,
  lintExpressiveScript,
} from "@/lib/tts/tag-linter";
import type {
  AcousticMetrics,
  DictateResult,
  QaReport,
  SceneBeat,
  SessionSettings,
  TakeResult,
  TelemetryRun,
} from "@/lib/types";

const DIRECTOR_MODELS = [
  { id: "sarvam-105b", label: "Sarvam 105B (Indic flagship)" },
  { id: "glm5.3-flash", label: "GLM-5.3 Flash (Token Factory)" },
  { id: "gemma4", label: "Gemma 4 31B (Token Factory)" },
  { id: "deepseekv4.1-flash-1214", label: "DeepSeek V4.1 Flash (Token Factory)" },
  { id: "qwen38-27b", label: "Qwen 3.8 27B (Token Factory)" },
] as const;

const GENRES = [
  "Horror & Suspense",
  "Ads & Promos",
  "Romantic Story",
  "Mythology & Devotional",
  "Kids & Cartoons",
  "Sports Commentary",
  "Documentary",
  "Podcast & Casual Talk",
] as const;

let localSeq = 0;
function makeBeatSuffix(): string {
  localSeq += 1;
  return `${localSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

interface DirectorStudioProps {
  beats: SceneBeat[];
  setBeats: React.Dispatch<React.SetStateAction<SceneBeat[]>>;
  settings: SessionSettings;
  onRecordRun: (run: TelemetryRun) => void;
  onAnnounce: (msg: string) => void;
  onError: (msg: string) => void;
}

export function DirectorStudio({
  beats,
  setBeats,
  settings,
  onRecordRun,
  onAnnounce,
  onError,
}: DirectorStudioProps) {
  const [activePresetId, setActivePresetId] = useState<string>(
    SHOWCASE_SCENES[0].id
  );
  const [prompt, setPrompt] = useState(
    "A late-night radio host and caller realize the studio lights keep flickering whenever someone laughs."
  );
  const [directorModel, setDirectorModel] = useState<string>("sarvam-105b");
  const [directorLang, setDirectorLang] = useState<SarvamLanguageCode>("hi-IN");
  const [directorGenre, setDirectorGenre] = useState<string>("Horror & Suspense");
  const [generatingScene, setGeneratingScene] = useState(false);

  // Voice Input (Saaras v4 vs Dictate)
  const [recordingMode, setRecordingMode] = useState<"saaras" | "dictate" | null>(
    null
  );
  const [dictateVocab, setDictateVocab] = useState("SwarManch, Sarvam, Indus");
  const [lastDictateResult, setLastDictateResult] = useState<DictateResult | null>(
    null
  );
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Document AI Parse
  const [docParsing, setDocParsing] = useState(false);
  const [docStatusNote, setDocStatusNote] = useState<string>("");
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Localizer (Mayura / Sarvam Translate)
  const [targetLang, setTargetLang] = useState<SarvamLanguageCode>("ta-IN");
  const [translateModel, setTranslateModel] = useState<
    "mayura:v1" | "sarvam-translate:v1"
  >("mayura:v1");
  const [translateMode, setTranslateMode] = useState<
    "modern-colloquial" | "classic-colloquial" | "formal" | "code-mixed"
  >("modern-colloquial");
  const [localizing, setLocalizing] = useState(false);

  // Per-beat generation settings
  const [takesCount, setTakesCount] = useState<number>(1);
  const [transport, setTransport] = useState<"rest" | "stream">("rest");
  const [pace, setPace] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(0);
  const [loudness, setLoudness] = useState<number>(1.0);
  const [busyBeatId, setBusyBeatId] = useState<string | null>(null);
  const [qaBusyKey, setQaBusyKey] = useState<string | null>(null);

  // Master Stitch
  const [stitching, setStitching] = useState(false);
  const [masterAudio, setMasterAudio] = useState<{
    audioBase64: string;
    durationSec: number;
    acousticMetrics?: AcousticMetrics | null;
  } | null>(null);

  const loadPreset = (sceneId: string) => {
    const found = SHOWCASE_SCENES.find((s) => s.id === sceneId);
    if (!found) return;
    setActivePresetId(sceneId);
    setDirectorLang(found.languageCode);
    setMasterAudio(null);
    setBeats(found.beats.map((b) => ({ ...b, takes: undefined, qaByTake: undefined })));
    onAnnounce(`Loaded showcase scene: ${found.title}`);
  };

  const loadLanguageQuickLine = (langCode: SarvamLanguageCode) => {
    const spec = LANGUAGE_BY_CODE[langCode];
    const newBeat: SceneBeat = {
      id: `lang-${langCode}-${makeBeatSuffix()}`,
      character: spec.name,
      speaker: spec.defaultSpeaker,
      languageCode: langCode,
      text: spec.sampleLine,
      pauseAfterMs: 350,
      directionNote: spec.betaNotes ?? `Native ${spec.script} script sample`,
    };
    setBeats([newBeat]);
    setDirectorLang(langCode);
    setActivePresetId("");
    onAnnounce(`Loaded ${spec.name} quick audition beat.`);
  };

  const updateBeat = (id: string, patch: Partial<SceneBeat>) => {
    setBeats((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const insertTagIntoBeat = (beatId: string, token: string) => {
    setBeats((prev) =>
      prev.map((b) => {
        if (b.id !== beatId) return b;
        const needsSpace = b.text.length > 0 && !b.text.endsWith(" ");
        return { ...b, text: `${b.text}${needsSpace && token.startsWith("[") ? " " : ""}${token}` };
      })
    );
  };

  const handleAutoChunkBeat = (beat: SceneBeat) => {
    const chunks = chunkExpressiveScript(beat.text, 480);
    if (chunks.length <= 1) {
      onAnnounce("Beat is already within the 480-character safe limit.");
      return;
    }
    const expanded: SceneBeat[] = chunks.map((chunkText, i) => ({
      ...beat,
      id: `${beat.id}-chunk-${i + 1}-${Date.now()}`,
      character: `${beat.character} (Part ${i + 1})`,
      text: chunkText,
      pauseAfterMs: i === chunks.length - 1 ? beat.pauseAfterMs : 180,
      takes: undefined,
      qaByTake: undefined,
    }));
    setBeats((prev) => {
      const idx = prev.findIndex((b) => b.id === beat.id);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx), ...expanded, ...prev.slice(idx + 1)];
    });
    onAnnounce(`Split beat into ${chunks.length} emotion-preserving chunks.`);
  };

  const addBlankBeat = () => {
    const spec = LANGUAGE_BY_CODE[directorLang];
    setBeats((prev) => [
      ...prev,
      {
        id: `beat-${Date.now()}`,
        character: `Character ${prev.length + 1}`,
        speaker: spec.defaultSpeaker,
        languageCode: directorLang,
        text: "<happy>",
        pauseAfterMs: 350,
        directionNote: "",
      },
    ]);
  };

  const toggleRecording = async (mode: "saaras" | "dictate") => {
    if (recordingMode) {
      mediaRecorderRef.current?.stop();
      setRecordingMode(null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const form = new FormData();
        form.append("file", blob, "prompt.webm");
        form.append("languageCode", directorLang);

        try {
          if (mode === "saaras") {
            form.append("mode", "codemix");
            const res = await fetch("/api/stt", {
              method: "POST",
              headers: buildSarvamHeaders(settings, false),
              body: form,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "STT failed.");
            setPrompt((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
            onAnnounce("Transcribed voice brief via Saaras v4.");
          } else {
            form.append("mode", "codemix");
            form.append("stylePreset", "clean");
            form.append(
              "styleRules",
              "Keep short punchy sentences suitable for an audio drama director brief."
            );
            form.append("vocabulary", dictateVocab);
            const res = await fetch("/api/dictate", {
              method: "POST",
              headers: buildSarvamHeaders(settings, false),
              body: form,
            });
            const data = (await res.json()) as DictateResult & { error?: string };
            if (!res.ok) throw new Error(data.error || "Dictate failed.");
            setLastDictateResult(data);
            setPrompt((prev) => (prev ? `${prev} ${data.text}` : data.text));
            onAnnounce("Cleaned dictation inserted via Sarvam Dictate.");
          }
        } catch (err) {
          onError(err instanceof Error ? err.message : "Voice input failed.");
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingMode(mode);
      onAnnounce(`Recording for ${mode === "saaras" ? "Saaras v4" : "Sarvam Dictate"}... click again to stop.`);
    } catch {
      onError("Microphone permission was denied or unavailable.");
    }
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocParsing(true);
    setDocStatusNote(`Uploading ${file.name} to Sarvam Vision (Document AI Parse)...`);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("languageCode", directorLang);
      const res = await fetch("/api/doc-ai/parse", {
        method: "POST",
        headers: buildSarvamHeaders(settings, false),
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document AI Parse failed.");

      if (data.status === "pending" && data.jobId) {
        setDocStatusNote(`Job ${data.jobId} still running — polling...`);
        const pollRes = await fetch(
          `/api/doc-ai/parse?jobId=${encodeURIComponent(data.jobId)}`,
          { headers: buildSarvamHeaders(settings, false) }
        );
        const pollData = await pollRes.json();
        if (pollData.markdown) {
          setPrompt(`Adapt this extracted document excerpt into an expressive audio drama:\n\n${pollData.markdown.slice(0, 1200)}`);
          setDocStatusNote(`Extracted Markdown (${pollData.pageCount ?? "?"} page(s)) into director brief.`);
        } else {
          setDocStatusNote(`Job ${data.jobId} is still ${pollData.status}. Retry polling shortly.`);
        }
      } else if (data.markdown) {
        setPrompt(`Adapt this extracted document excerpt into an expressive audio drama:\n\n${data.markdown.slice(0, 1200)}`);
        setDocStatusNote(`Parsed ${file.name} (${data.pageCount ?? 1} page(s)) via Document AI.`);
        onAnnounce("Document AI Parse loaded Markdown into director brief.");
      } else {
        setDocStatusNote(data.error || `Finished with status: ${data.status}`);
      }
    } catch (err) {
      setDocStatusNote("");
      onError(err instanceof Error ? err.message : "Document AI Parse failed.");
    } finally {
      setDocParsing(false);
      if (docInputRef.current) docInputRef.current.value = "";
    }
  };

  const handleGenerateScene = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setGeneratingScene(true);
    try {
      const res = await fetch("/api/script/generate", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          prompt,
          languageCode: directorLang,
          genre: directorGenre,
          beatCount: 3,
          model: directorModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Scene generation failed.");
      setBeats(data.beats);
      setActivePresetId("");
      setMasterAudio(null);
      onAnnounce(`Generated ${data.beats.length} tagged beats using ${data.modelUsed}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Scene generation failed.");
    } finally {
      setGeneratingScene(false);
    }
  };

  const handleLocalizeAll = async () => {
    if (beats.length === 0) return;
    setLocalizing(true);
    try {
      const res = await fetch("/api/script/localize", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          beats: beats.map((b) => ({
            id: b.id,
            text: b.text,
            languageCode: b.languageCode,
            speaker: b.speaker,
          })),
          targetLanguageCode: targetLang,
          model: translateModel,
          mode: translateMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Localization failed.");

      const map = new Map<string, { text: string; speaker: string; languageCode: SarvamLanguageCode }>();
      for (const item of data.beats) {
        map.set(item.id, item);
      }
      setBeats((prev) =>
        prev.map((b) => {
          const hit = map.get(b.id);
          return hit
            ? {
                ...b,
                text: hit.text,
                languageCode: hit.languageCode,
                speaker: hit.speaker,
                takes: undefined,
                qaByTake: undefined,
              }
            : b;
        })
      );
      setDirectorLang(targetLang);
      onAnnounce(
        `Localized scene to ${LANGUAGE_BY_CODE[targetLang].name} via ${translateModel} while preserving tags.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Localization failed.");
    } finally {
      setLocalizing(false);
    }
  };

  const synthesizeBeat = async (
    beat: SceneBeat,
    targetModel: "beta" | "flash"
  ) => {
    setBusyBeatId(`${beat.id}:${targetModel}`);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          text: beat.text,
          languageCode: beat.languageCode,
          speaker: beat.speaker,
          targetModel,
          transport: targetModel === "flash" ? "rest" : transport,
          takes: targetModel === "flash" ? 1 : takesCount,
          pace,
          pitch,
          loudness,
          outputAudioCodec: transport === "stream" && targetModel === "beta" ? "mp3" : "wav",
          dictId: settings.activeDictId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "TTS synthesis failed.");

      const newTakes: TakeResult[] = data.takes ?? [];
      setBeats((prev) =>
        prev.map((b) => {
          if (b.id !== beat.id) return b;
          const merged = targetModel === "flash"
            ? [...(b.takes ?? []), ...newTakes.map((t, i) => ({ ...t, takeIndex: (b.takes?.length ?? 0) + i + 1 }))]
            : newTakes;
          return {
            ...b,
            takes: merged,
            selectedTakeIndex: merged.find((t) => t.ok)?.takeIndex ?? merged[0]?.takeIndex,
          };
        })
      );

      const lint = lintExpressiveScript(beat.text, beat.languageCode);
      for (const t of newTakes) {
        onRecordRun({
          id: `studio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          source: "studio",
          caseId: beat.id,
          caseLabel: `${beat.character} (${targetModel === "beta" ? "Latest TTS" : "Flash"})`,
          languageCode: beat.languageCode,
          speaker: beat.speaker,
          targetModel,
          transport: t.transport,
          tagsTested: [...lint.emotionTags, ...lint.soundTags],
          expectedText: beat.text,
          takeIndex: t.takeIndex,
          httpStatus: t.httpStatus,
          ok: t.ok,
          requestId: t.requestId,
          warnings: t.warnings,
          latencyMs: t.latencyMs,
          ttfbMs: t.ttfbMs,
          acousticMetrics: t.acousticMetrics,
          error: t.error,
          errorCode: t.errorCode,
          audioBase64: t.audioBase64,
          mimeType: t.mimeType,
          dictId: settings.activeDictId || undefined,
        });
      }

      onAnnounce(
        `Generated ${newTakes.length} take(s) for ${beat.character} on ${
          targetModel === "beta" ? "Sarvam's latest TTS model" : "Bulbul v4 Flash"
        }.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Synthesis failed.");
    } finally {
      setBusyBeatId(null);
    }
  };

  const runQaOnTake = async (beat: SceneBeat, take: TakeResult) => {
    if (!take.audioBase64) return;
    const key = `${beat.id}:${take.takeIndex}`;
    setQaBusyKey(key);
    try {
      const res = await fetch("/api/qa/verify", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({
          expectedText: beat.text,
          languageCode: beat.languageCode,
          audioBase64: take.audioBase64,
          mimeType: take.mimeType,
          warnings: take.warnings,
          latencyMs: take.latencyMs,
          acousticMetrics: take.acousticMetrics,
        }),
      });
      const report = (await res.json()) as QaReport & { error?: string };
      if (!res.ok) throw new Error(report.error || "QA verification failed.");

      setBeats((prev) =>
        prev.map((b) =>
          b.id === beat.id
            ? {
                ...b,
                qaByTake: { ...(b.qaByTake ?? {}), [take.takeIndex]: report },
              }
            : b
        )
      );

      const lint = lintExpressiveScript(beat.text, beat.languageCode);
      onRecordRun({
        id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        source: "studio",
        caseId: beat.id,
        caseLabel: `${beat.character} (QA Take ${take.takeIndex})`,
        languageCode: beat.languageCode,
        speaker: beat.speaker,
        targetModel: take.targetModel,
        transport: take.transport,
        tagsTested: [...lint.emotionTags, ...lint.soundTags],
        expectedText: beat.text,
        takeIndex: take.takeIndex,
        httpStatus: take.httpStatus,
        ok: take.ok,
        requestId: take.requestId,
        warnings: take.warnings,
        latencyMs: take.latencyMs,
        ttfbMs: take.ttfbMs,
        acousticMetrics: take.acousticMetrics,
        qa: report,
        audioBase64: take.audioBase64,
        mimeType: take.mimeType,
      });

      onAnnounce(
        `QA complete for ${beat.character}: WER ${(report.wer * 100).toFixed(1)}%, ${
          report.tagLeaks.length
        } tag leak(s).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "QA verification failed.");
    } finally {
      setQaBusyKey(null);
    }
  };

  const handleStitchMaster = async () => {
    const wavClips = beats
      .map((b) => {
        const chosen =
          b.takes?.find((t) => t.takeIndex === b.selectedTakeIndex && t.ok && t.codec === "wav") ??
          b.takes?.find((t) => t.ok && t.codec === "wav");
        return chosen?.audioBase64
          ? { audioBase64: chosen.audioBase64, pauseAfterMs: b.pauseAfterMs }
          : null;
      })
      .filter(Boolean);

    if (wavClips.length === 0) {
      onError("Generate at least one REST (WAV) take before stitching a master track.");
      return;
    }

    setStitching(true);
    try {
      const res = await fetch("/api/tts/stitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clips: wavClips }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Stitching failed.");
      setMasterAudio({
        audioBase64: data.audioBase64,
        durationSec: data.durationSec,
        acousticMetrics: data.acousticMetrics,
      });
      onAnnounce(`Stitched ${wavClips.length} beats into a ${data.durationSec}s master WAV.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Stitching failed.");
    } finally {
      setStitching(false);
    }
  };

  return (
    <div className="tab-panel-inner">
      {/* First-Time Stranger Quick-Start */}
      <section className="panel panel-sunken" aria-label="Quick start guide" style={{ padding: "1rem 1.25rem" }}>
        <div className="row-between" style={{ gap: "1rem" }}>
          <div className="row-wrap" style={{ gap: "0.75rem 1.25rem" }}>
            <span className="badge badge-accent">Try in 30 seconds</span>
            <span style={{ fontSize: "0.88rem", color: "var(--ink-primary)" }}>
              <strong>1.</strong> Pick a language or scene &nbsp;→&nbsp;
              <strong>2.</strong> Tap a tag like <code>&lt;whisper&gt;</code> or <code>[LAUGH]</code> &nbsp;→&nbsp;
              <strong>3.</strong> Click <strong>Perform Beat</strong>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              document
                .getElementById("beat-editor-section")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            Jump to Beat Editor ↓
          </button>
        </div>
      </section>

      {/* Showcase Scenes + 11-Language Strip */}
      <section className="panel" aria-labelledby="showcase-heading">
        <div className="panel-header">
          <div>
            <h2 id="showcase-heading" className="section-title">
              Showcase Scripts &amp; 11-Language Quick Load
            </h2>
            <p className="section-desc">
              Pick a multi-character dramatic scene or audition native scripts in
              all 10 Indian languages plus English.
            </p>
          </div>
        </div>
        <div className="preset-strip" style={{ marginBlockEnd: "0.9rem" }}>
          {SHOWCASE_SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              className={`preset-card ${activePresetId === scene.id ? "active" : ""}`}
              onClick={() => loadPreset(scene.id)}
            >
              <span className="preset-title" lang={LANGUAGE_BY_CODE[scene.languageCode].htmlLang}>
                {scene.title}
              </span>
              <span className="preset-meta">
                {scene.genre} · {scene.languageCode}
              </span>
            </button>
          ))}
        </div>
        <div className="row-wrap" aria-label="Load 1-line preset by language">
          <span className="sub-heading" style={{ margin: 0, marginRight: "0.25rem" }}>
            11 Languages:
          </span>
          {SARVAM_LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => loadLanguageQuickLine(lang.code)}
            >
              <span lang={lang.htmlLang}>{lang.nativeName}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Multi-Input Director Brief */}
      <section className="panel" aria-labelledby="director-heading">
        <div className="panel-header">
          <div>
            <h2 id="director-heading" className="section-title">
              AI Scene Director
            </h2>
            <p className="section-desc">
              Draft beats with <strong>Sarvam 105B</strong> or Token Factory
              models, dictate via <strong>Saaras v4</strong> /{" "}
              <strong>Dictate</strong>, or extract stories from PDFs with{" "}
              <strong>Document AI (Sarvam Vision)</strong>.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateScene} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
          <div className="field">
            <label htmlFor="scene-brief">Scene Brief or Extracted Source Text</label>
            <textarea
              id="scene-brief"
              name="prompt"
              className="textarea"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleGenerateScene(e as unknown as React.FormEvent);
                }
              }}
              lang={LANGUAGE_BY_CODE[directorLang].htmlLang}
            />
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className={`btn btn-sm ${recordingMode === "saaras" ? "btn-recording" : "btn-secondary"}`}
              onClick={() => void toggleRecording("saaras")}
            >
              {recordingMode === "saaras" ? "Stop Saaras Recording" : "Voice Brief (Saaras v4)"}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${recordingMode === "dictate" ? "btn-recording" : "btn-secondary"}`}
              onClick={() => void toggleRecording("dictate")}
            >
              {recordingMode === "dictate" ? "Stop Dictate Recording" : "Clean Dictation (Dictate)"}
            </button>
            <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
              {docParsing ? "Parsing PDF/Image..." : "Import PDF / Page (Document AI)"}
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,image/*"
                className="visually-hidden"
                onChange={(e) => void handleDocUpload(e)}
                disabled={docParsing}
              />
            </label>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="dictate-vocab">Dictate Custom Vocabulary (comma-separated)</label>
              <input
                id="dictate-vocab"
                className="input"
                type="text"
                value={dictateVocab}
                onChange={(e) => setDictateVocab(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="director-model">Writer Model (Sarvam 105B / Token Factory)</label>
              <select
                id="director-model"
                className="select"
                value={directorModel}
                onChange={(e) => setDirectorModel(e.target.value)}
              >
                {DIRECTOR_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="director-lang">Language</label>
              <select
                id="director-lang"
                className="select"
                value={directorLang}
                onChange={(e) => setDirectorLang(e.target.value as SarvamLanguageCode)}
              >
                {SARVAM_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="director-genre">Genre</label>
              <select
                id="director-genre"
                className="select"
                value={directorGenre}
                onChange={(e) => setDirectorGenre(e.target.value)}
              >
                {GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {lastDictateResult ? (
            <div className="panel-sunken" style={{ fontSize: "0.84rem" }}>
              <strong>Dictate Raw vs Cleaned:</strong>{" "}
              <span style={{ color: "var(--ink-muted)" }}>
                Raw: &ldquo;{lastDictateResult.transcript}&rdquo;
              </span>{" "}
              → <span>Cleaned: &ldquo;{lastDictateResult.text}&rdquo;</span>
              {lastDictateResult.degraded ? (
                <span className="badge badge-warn" style={{ marginLeft: "0.5rem" }}>
                  Degraded: {lastDictateResult.degraded}
                </span>
              ) : null}
            </div>
          ) : null}

          {docStatusNote ? (
            <p className="field-hint" style={{ margin: 0 }} role="status">
              {docStatusNote}
            </p>
          ) : null}

          <div className="row-between">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={generatingScene}
            >
              {generatingScene ? "Directing scene..." : "Direct 3-Beat Scene"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={addBlankBeat}
            >
              + Add Blank Beat
            </button>
          </div>
        </form>
      </section>

      {/* Localizer & Synthesis Controls */}
      <section className="panel" aria-labelledby="controls-heading">
        <div className="split-grid">
          <fieldset className="fieldset-clean">
            <legend id="controls-heading">11-Language Localizer (Mayura / Sarvam Translate)</legend>
            <div className="form-grid" style={{ marginBlockEnd: "0.75rem" }}>
              <div className="field">
                <label htmlFor="loc-target-lang">Target Language</label>
                <select
                  id="loc-target-lang"
                  className="select"
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value as SarvamLanguageCode)}
                >
                  {SARVAM_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="loc-model">Translation Model</label>
                <select
                  id="loc-model"
                  className="select"
                  value={translateModel}
                  onChange={(e) =>
                    setTranslateModel(
                      e.target.value as "mayura:v1" | "sarvam-translate:v1"
                    )
                  }
                >
                  <option value="mayura:v1">Mayura v1 (colloquial / code-mix)</option>
                  <option value="sarvam-translate:v1">Sarvam Translate v1 (formal)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="loc-mode">Tone Mode</label>
                <select
                  id="loc-mode"
                  className="select"
                  value={translateMode}
                  disabled={translateModel === "sarvam-translate:v1"}
                  onChange={(e) =>
                    setTranslateMode(
                      e.target.value as
                        | "modern-colloquial"
                        | "classic-colloquial"
                        | "formal"
                        | "code-mixed"
                    )
                  }
                >
                  <option value="modern-colloquial">Modern colloquial</option>
                  <option value="classic-colloquial">Classic colloquial</option>
                  <option value="formal">Formal</option>
                  <option value="code-mixed">Code-mixed</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleLocalizeAll()}
              disabled={localizing || beats.length === 0}
            >
              {localizing ? "Localizing beats..." : "Translate All Beats (Preserve Tags)"}
            </button>
          </fieldset>

          <fieldset className="fieldset-clean">
            <legend>Synthesis Controls (Sarvam&apos;s Latest TTS Model)</legend>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="ctrl-takes">Multi-Take</label>
                <select
                  id="ctrl-takes"
                  className="select"
                  value={takesCount}
                  onChange={(e) => setTakesCount(Number(e.target.value))}
                >
                  <option value={1}>1 take</option>
                  <option value={2}>2 takes</option>
                  <option value={3}>3 takes</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ctrl-transport">Transport</label>
                <select
                  id="ctrl-transport"
                  className="select"
                  value={transport}
                  onChange={(e) => setTransport(e.target.value as "rest" | "stream")}
                >
                  <option value="rest">REST (WAV + acoustic metrics)</option>
                  <option value="stream">HTTP Stream (MP3 + TTFB)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ctrl-pace">Pace: {pace.toFixed(1)}×</label>
                <input
                  id="ctrl-pace"
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={pace}
                  onChange={(e) => setPace(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="ctrl-pitch">Pitch: {pitch.toFixed(2)}</label>
                <input
                  id="ctrl-pitch"
                  type="range"
                  min={-0.5}
                  max={0.5}
                  step={0.05}
                  value={pitch}
                  onChange={(e) => setPitch(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="ctrl-loudness">Loudness: {loudness.toFixed(1)}×</label>
                <input
                  id="ctrl-loudness"
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.1}
                  value={loudness}
                  onChange={(e) => setLoudness(Number(e.target.value))}
                />
              </div>
            </div>
          </fieldset>
        </div>
      </section>

      {/* Beat Editors */}
      <div
        id="beat-editor-section"
        className="beat-list"
        aria-label="Beat editor"
        data-beat-count={beats.length}
        style={{ scrollMarginTop: "5.5rem" }}
      >
        {beats.map((beat, idx) => {
          const lint = lintExpressiveScript(beat.text, beat.languageCode);
          const langSpec = LANGUAGE_BY_CODE[beat.languageCode];
          const isBetaBusy = busyBeatId === `${beat.id}:beta`;
          const isFlashBusy = busyBeatId === `${beat.id}:flash`;

          return (
            <article key={beat.id} className="beat-card">
              <div className="row-between">
                <div className="row-wrap">
                  <span className="beat-index">{idx + 1}</span>
                  <div className="field" style={{ minWidth: "150px" }}>
                    <label htmlFor={`char-${beat.id}`} className="visually-hidden">
                      Character name for beat {idx + 1}
                    </label>
                    <input
                      id={`char-${beat.id}`}
                      className="input"
                      style={{ minHeight: "36px", padding: "0.3rem 0.6rem", fontWeight: 700 }}
                      value={beat.character}
                      onChange={(e) => updateBeat(beat.id, { character: e.target.value })}
                    />
                  </div>
                  <span
                    className={`badge ${
                      lint.charCount > 500
                        ? "badge-err"
                        : lint.charCount > 300
                        ? "badge-warn"
                        : "badge-ok"
                    }`}
                  >
                    {lint.charCount}/500 chars
                  </span>
                  {langSpec.crossLingualFallback ? (
                    <span className="badge badge-warn">Cross-lingual voice</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setBeats((prev) => prev.filter((b) => b.id !== beat.id))
                  }
                  aria-label={`Remove beat ${idx + 1}`}
                >
                  Remove
                </button>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor={`spk-${beat.id}`}>Voice Speaker</label>
                  <select
                    id={`spk-${beat.id}`}
                    className="select"
                    value={beat.speaker}
                    onChange={(e) => updateBeat(beat.id, { speaker: e.target.value })}
                  >
                    {VOICE_CATALOG.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id} ({v.category})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`lang-${beat.id}`}>Language</label>
                  <select
                    id={`lang-${beat.id}`}
                    className="select"
                    value={beat.languageCode}
                    onChange={(e) =>
                      updateBeat(beat.id, {
                        languageCode: e.target.value as SarvamLanguageCode,
                      })
                    }
                  >
                    {SARVAM_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`gap-${beat.id}`}>Pause after (ms)</label>
                  <input
                    id={`gap-${beat.id}`}
                    type="number"
                    min={0}
                    max={4000}
                    step={50}
                    className="input mono"
                    value={beat.pauseAfterMs}
                    onChange={(e) =>
                      updateBeat(beat.id, { pauseAfterMs: Number(e.target.value) || 0 })
                    }
                  />
                </div>
              </div>

              <div className="tag-toolbar" aria-label={`Insert expressive tags into beat ${idx + 1}`}>
                {EMOTION_TAGS.map((tag) => (
                  <button
                    key={tag.name}
                    type="button"
                    className="tag-chip"
                    title={`${tag.useCase} — ${tag.tip}`}
                    onClick={() => insertTagIntoBeat(beat.id, tag.openToken)}
                  >
                    {tag.openToken}
                  </button>
                ))}
                {SOUND_TAGS.map((tag) => (
                  <button
                    key={tag.name}
                    type="button"
                    className="tag-chip sound"
                    title={`${tag.useCase} — ${tag.tip}`}
                    onClick={() => insertTagIntoBeat(beat.id, tag.openToken)}
                  >
                    {tag.openToken}
                  </button>
                ))}
              </div>

              <div className="field">
                <label htmlFor={`text-${beat.id}`}>
                  Script Line (tags included in 500-char limit)
                </label>
                <textarea
                  id={`text-${beat.id}`}
                  className="textarea"
                  lang={langSpec.htmlLang}
                  value={beat.text}
                  onChange={(e) => updateBeat(beat.id, { text: e.target.value })}
                />
              </div>

              {lint.issues.length > 0 ? (
                <ul className="lint-list">
                  {lint.issues.map((issue, i) => (
                    <li key={`${issue.code}-${i}`} className={`lint-item ${issue.severity}`}>
                      <strong>{issue.severity.toUpperCase()}:</strong> {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyBeatId)}
                  onClick={() => void synthesizeBeat(beat, "beta")}
                >
                  {isBetaBusy
                    ? "Synthesizing..."
                    : `Perform Beat (${takesCount} take${takesCount > 1 ? "s" : ""})`}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyBeatId)}
                  onClick={() => void synthesizeBeat(beat, "flash")}
                >
                  {isFlashBusy ? "Running Flash..." : "A/B Compare vs Bulbul v4 Flash"}
                </button>
                {lint.issues.some((issue) =>
                  AUTO_FIXABLE_ISSUE_CODES.has(issue.code)
                ) ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const { fixed, changes } = autoFixExpressiveScript(beat.text);
                      if (changes > 0) {
                        updateBeat(beat.id, { text: fixed });
                        onAnnounce(
                          `Auto-fixed ${changes} tag issue${changes > 1 ? "s" : ""} in beat ${idx + 1}.`
                        );
                      }
                    }}
                  >
                    Auto-Fix Tags
                  </button>
                ) : null}
                {lint.charCount > 300 ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleAutoChunkBeat(beat)}
                  >
                    Auto-Chunk (≤480 chars)
                  </button>
                ) : null}
              </div>

              {/* Takes & QA */}
              {beat.takes && beat.takes.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  {beat.takes.map((take) => {
                    const qa = beat.qaByTake?.[take.takeIndex];
                    const isSelected = beat.selectedTakeIndex === take.takeIndex;
                    const qaBusy = qaBusyKey === `${beat.id}:${take.takeIndex}`;

                    return (
                      <div key={take.takeIndex} className="panel-sunken">
                        <div className="row-between" style={{ marginBlockEnd: "0.5rem" }}>
                          <div className="row-wrap">
                            <input
                              type="radio"
                              id={`pick-${beat.id}-${take.takeIndex}`}
                              name={`pick-${beat.id}`}
                              checked={isSelected}
                              onChange={() =>
                                updateBeat(beat.id, { selectedTakeIndex: take.takeIndex })
                              }
                            />
                            <label htmlFor={`pick-${beat.id}-${take.takeIndex}`} style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                              Take {take.takeIndex} ·{" "}
                              {take.targetModel === "beta"
                                ? "Latest TTS"
                                : "Bulbul v4 Flash"}{" "}
                              ({take.transport.toUpperCase()})
                            </label>
                            <span className={`badge ${take.ok ? "badge-ok" : "badge-err"}`}>
                              HTTP {take.httpStatus}
                            </span>
                            <span className="badge mono">{take.latencyMs}ms</span>
                            {take.ttfbMs !== undefined ? (
                              <span className="badge mono">TTFB {take.ttfbMs}ms</span>
                            ) : null}
                            {take.requestId ? (
                              <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                                req: {take.requestId.slice(0, 18)}
                              </span>
                            ) : null}
                          </div>
                          {take.ok && take.audioBase64 ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={qaBusy}
                              onClick={() => void runQaOnTake(beat, take)}
                            >
                              {qaBusy
                                ? "Auditing..."
                                : qa
                                ? "Re-run Closed-Loop QA"
                                : "Run QA (Saaras + Embedding + Prism)"}
                            </button>
                          ) : null}
                        </div>

                        {take.warnings.length > 0 ? (
                          <div className="lint-item warning" style={{ marginBlockEnd: "0.5rem" }}>
                            <strong>API Warnings:</strong> {take.warnings.join(" | ")}
                          </div>
                        ) : null}

                        {take.error ? (
                          <div className="lint-item error">
                            <strong>Error:</strong> {take.error}
                          </div>
                        ) : null}

                        {take.ok && take.audioBase64 ? (
                          <WaveformPlayer
                            audioBase64={take.audioBase64}
                            mimeType={take.mimeType}
                            metrics={take.acousticMetrics}
                            words={qa?.words ?? []}
                            languageHtmlLang={langSpec.htmlLang}
                            label={`${beat.character} take ${take.takeIndex}`}
                          />
                        ) : null}

                        {qa ? (
                          <div style={{ marginTop: "0.65rem" }}>
                            <div className="row-wrap" style={{ marginBlockEnd: "0.5rem" }}>
                              <span className={`badge ${qa.wer <= 0.15 ? "badge-ok" : qa.wer <= 0.35 ? "badge-warn" : "badge-err"}`}>
                                Saaras WER: {(qa.wer * 100).toFixed(1)}%
                              </span>
                              <span className={`badge ${qa.tagLeaks.length === 0 ? "badge-ok" : "badge-err"}`}>
                                Tag leaks: {qa.tagLeaks.length === 0 ? "None" : qa.tagLeaks.join(", ")}
                              </span>
                              {qa.semanticSimilarity !== null && qa.semanticSimilarity !== undefined ? (
                                <span className={`badge ${qa.semanticSimilarity >= 0.85 ? "badge-ok" : "badge-warn"}`}>
                                  EmbeddingGemma-2 Cosine: {(qa.semanticSimilarity * 100).toFixed(1)}%
                                </span>
                              ) : null}
                            </div>

                            {qa.prism ? (
                              <div className="prism-grid">
                                <div className="prism-stat">
                                  <div className="metric-label">Publish Ready</div>
                                  <div className="mono" style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                                    {(qa.prism.publishReadyProb * 100).toFixed(1)}%
                                  </div>
                                </div>
                                <div className="prism-stat">
                                  <div className="metric-label">Prism Category</div>
                                  <div className="mono" style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                                    {qa.prism.failureCategory}
                                  </div>
                                </div>
                                <div className="prism-stat">
                                  <div className="metric-label">Quality Score</div>
                                  <div className="mono" style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                                    {qa.prism.performanceScore.toFixed(2)} / 4
                                  </div>
                                </div>
                                <div className="prism-stat">
                                  <div className="metric-label">Tag Leak Prob</div>
                                  <div className="mono" style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                                    {(qa.prism.tagLeakProb * 100).toFixed(1)}%
                                  </div>
                                </div>
                              </div>
                            ) : qa.prismError ? (
                              <p className="field-hint">Prism notice: {qa.prismError}</p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Master Scene Stitcher */}
      <section className="panel" aria-labelledby="stitch-heading">
        <div className="row-between">
          <div>
            <h2 id="stitch-heading" className="section-title">
              Master Audio Scene Stitcher
            </h2>
            <p className="section-desc">
              Combines each beat&apos;s selected WAV take with exact pause timing
              into a single broadcast master file.
            </p>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary"
              disabled={stitching}
              onClick={() => void handleStitchMaster()}
            >
              {stitching ? "Stitching WAV..." : "Stitch Master Scene"}
            </button>
            {masterAudio ? (
              <a
                className="btn btn-secondary"
                href={`data:audio/wav;base64,${masterAudio.audioBase64}`}
                download="swarmanch-master-scene.wav"
              >
                Download Master WAV ({masterAudio.durationSec}s)
              </a>
            ) : null}
          </div>
        </div>
        {masterAudio ? (
          <div style={{ marginTop: "0.9rem" }}>
            <WaveformPlayer
              audioBase64={masterAudio.audioBase64}
              mimeType="audio/wav"
              metrics={masterAudio.acousticMetrics}
              label="Stitched master audio scene"
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
