"use client";

import { useMemo, useState } from "react";
import { WaveformPlayer } from "@/components/WaveformPlayer";
import { buildSarvamHeaders } from "@/lib/client-headers";
import { buildFeedbackDossierMarkdown } from "@/lib/qa/metrics";
import type {
  AcousticMetrics,
  SessionSettings,
  TelemetryRun,
} from "@/lib/types";

interface PronunciationAndDossierProps {
  runs: TelemetryRun[];
  settings: SessionSettings;
  onUpdateDictId: (dictId: string) => void;
  onAnnounce: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_DICT_JSON = JSON.stringify(
  {
    "hi-IN": {
      B2B: "B to B",
      NAIC: "N A I C",
      CIBIL: "सिबिल",
      EMI: "ई एम आई",
    },
    "en-IN": {
      Sarvam: "Saar-vum",
      UPI: "U P I",
    },
    "ta-IN": {
      EMI: "இ எம் ஐ",
    },
  },
  null,
  2
);

export function PronunciationAndDossier({
  runs,
  settings,
  onUpdateDictId,
  onAnnounce,
  onError,
}: PronunciationAndDossierProps) {
  // Pronunciation Dictionary
  const [dictJson, setDictJson] = useState(DEFAULT_DICT_JSON);
  const [savedDicts, setSavedDicts] = useState<string[]>([]);
  const [dictBusy, setDictBusy] = useState<string | null>(null);
  const [abText, setAbText] = useState(
    "NAIC policy check karein aur B2B portal pe EMI status देखें।"
  );
  const [abResult, setAbResult] = useState<{
    without?: { audioBase64: string; metrics?: AcousticMetrics | null; latencyMs: number };
    withDict?: { audioBase64: string; metrics?: AcousticMetrics | null; latencyMs: number };
  }>({});

  // Executive Summary & Dossier
  const [summaryText, setSummaryText] = useState("");
  const [summarizing, setSummarizing] = useState(false);

  const dossierMarkdown = useMemo(
    () =>
      buildFeedbackDossierMarkdown(
        runs,
        summaryText,
        runs[0]?.timestamp ?? "no runs yet"
      ),
    [runs, summaryText]
  );

  const handleUploadDict = async () => {
    let parsed: Record<string, Record<string, string>>;
    try {
      parsed = JSON.parse(dictJson);
    } catch {
      onError("Pronunciation dictionary JSON is invalid.");
      return;
    }
    setDictBusy("upload");
    try {
      const res = await fetch("/api/pronunciation", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({ pronunciations: parsed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed.");
      onUpdateDictId(data.dictionaryId);
      setSavedDicts((prev) => Array.from(new Set([data.dictionaryId, ...prev])));
      onAnnounce(`Created pronunciation dictionary ${data.dictionaryId} and set it active.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Dictionary upload failed.");
    } finally {
      setDictBusy(null);
    }
  };

  const handleListDicts = async () => {
    setDictBusy("list");
    try {
      const res = await fetch("/api/pronunciation", {
        headers: buildSarvamHeaders(settings, false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "List failed.");
      setSavedDicts(data.dictionaries ?? []);
      onAnnounce(`Found ${data.count ?? 0} saved pronunciation dictionary(ies).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not list dictionaries.");
    } finally {
      setDictBusy(null);
    }
  };

  const handleRunAbTest = async () => {
    if (!settings.activeDictId) {
      onError("Upload or set an active dict_id first.");
      return;
    }
    setDictBusy("ab");
    try {
      const [resOff, resOn] = await Promise.all([
        fetch("/api/tts", {
          method: "POST",
          headers: buildSarvamHeaders(settings),
          body: JSON.stringify({
            text: abText,
            languageCode: "hi-IN",
            speaker: "ritu_hi_conversation",
            targetModel: "beta",
            transport: "rest",
            takes: 1,
            outputAudioCodec: "wav",
          }),
        }),
        fetch("/api/tts", {
          method: "POST",
          headers: buildSarvamHeaders(settings),
          body: JSON.stringify({
            text: abText,
            languageCode: "hi-IN",
            speaker: "ritu_hi_conversation",
            targetModel: "beta",
            transport: "rest",
            takes: 1,
            outputAudioCodec: "wav",
            dictId: settings.activeDictId,
          }),
        }),
      ]);
      const dataOff = await resOff.json();
      const dataOn = await resOn.json();
      const tOff = dataOff.takes?.[0];
      const tOn = dataOn.takes?.[0];
      if (!tOff?.ok || !tOn?.ok) {
        throw new Error(tOff?.error || tOn?.error || "A/B dictionary test failed.");
      }
      setAbResult({
        without: {
          audioBase64: tOff.audioBase64,
          metrics: tOff.acousticMetrics,
          latencyMs: tOff.latencyMs,
        },
        withDict: {
          audioBase64: tOn.audioBase64,
          metrics: tOn.acousticMetrics,
          latencyMs: tOn.latencyMs,
        },
      });
      onAnnounce("Completed Pronunciation Dictionary A/B comparison.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "A/B comparison failed.");
    } finally {
      setDictBusy(null);
    }
  };

  const handleSynthesizeSummary = async () => {
    if (runs.length === 0) {
      onError("Run at least one synthesis or torture test before summarizing.");
      return;
    }
    setSummarizing(true);
    try {
      const compactSummary = {
        totalRuns: runs.length,
        passedRuns: runs.filter((r) => r.ok).length,
        warnings: runs.flatMap((r) => r.warnings).slice(0, 20),
        tagLeaks: runs
          .filter((r) => (r.qa?.tagLeaks.length ?? 0) > 0)
          .map((r) => ({ caseLabel: r.caseLabel, leaks: r.qa?.tagLeaks })),
        avgLatencyMs: Math.round(
          runs.reduce((a, r) => a + r.latencyMs, 0) / runs.length
        ),
        languagesTested: Array.from(new Set(runs.map((r) => r.languageCode))),
        sampleErrors: runs
          .filter((r) => r.error)
          .slice(0, 10)
          .map((r) => ({ caseLabel: r.caseLabel, status: r.httpStatus, error: r.error })),
      };
      const res = await fetch("/api/feedback/summarize", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({ telemetrySummary: compactSummary }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Summary generation failed.");
      setSummaryText(data.summary);
      onAnnounce("Sarvam 105B synthesized an executive beta feedback summary.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Summary failed.");
    } finally {
      setSummarizing(false);
    }
  };

  const copyMarkdown = async () => {
    await navigator.clipboard.writeText(dossierMarkdown);
    onAnnounce("Copied NDA-safe Markdown feedback dossier to clipboard.");
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tab-panel-inner">
      {/* Pronunciation Dictionary Workshop */}
      <section className="panel" aria-labelledby="dict-heading">
        <div className="panel-header">
          <div>
            <h2 id="dict-heading" className="section-title">
              Pronunciation Dictionary Workshop (<code>dict_id</code>)
            </h2>
            <p className="section-desc">
              Upload JSON word-to-spoken-form replacements (sent with explicit{" "}
              <code>application/json</code> MIME type) and A/B test brand names
              and acronyms directly on Sarvam&apos;s latest TTS model.
            </p>
          </div>
          <div className="row-wrap">
            {settings.activeDictId ? (
              <span className="badge badge-ok">Active: {settings.activeDictId}</span>
            ) : (
              <span className="badge">No active dict_id</span>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={Boolean(dictBusy)}
              onClick={() => void handleListDicts()}
            >
              List Saved
            </button>
          </div>
        </div>

        <div className="split-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
            <div className="field">
              <label htmlFor="dict-json-editor">Dictionary JSON (keyed by BCP-47 locale)</label>
              <textarea
                id="dict-json-editor"
                className="textarea mono"
                style={{ minHeight: "190px", fontSize: "0.82rem" }}
                value={dictJson}
                onChange={(e) => setDictJson(e.target.value)}
              />
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(dictBusy)}
                onClick={() => void handleUploadDict()}
              >
                {dictBusy === "upload" ? "Uploading..." : "Upload & Activate dict_id"}
              </button>
              {savedDicts.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-sm ${
                    settings.activeDictId === id ? "btn-primary" : "btn-secondary"
                  }`}
                  onClick={() => onUpdateDictId(id)}
                >
                  {id}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-sunken" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <h3 className="sub-heading" style={{ margin: 0 }}>
              A/B Pronunciation Test
            </h3>
            <div className="field">
              <label htmlFor="ab-dict-text">Test Line (hi-IN)</label>
              <textarea
                id="ab-dict-text"
                className="textarea"
                style={{ minHeight: "72px" }}
                value={abText}
                onChange={(e) => setAbText(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={Boolean(dictBusy)}
              onClick={() => void handleRunAbTest()}
            >
              {dictBusy === "ab" ? "Running A/B..." : "Compare Without vs With dict_id"}
            </button>
            {abResult.without ? (
              <div>
                <div className="mono" style={{ fontSize: "0.76rem", marginBottom: "0.25rem" }}>
                  Without dict_id ({abResult.without.latencyMs}ms)
                </div>
                <WaveformPlayer
                  audioBase64={abResult.without.audioBase64}
                  metrics={abResult.without.metrics}
                  label="Without pronunciation dictionary"
                />
              </div>
            ) : null}
            {abResult.withDict ? (
              <div>
                <div className="mono" style={{ fontSize: "0.76rem", marginBottom: "0.25rem" }}>
                  With {settings.activeDictId} ({abResult.withDict.latencyMs}ms)
                </div>
                <WaveformPlayer
                  audioBase64={abResult.withDict.audioBase64}
                  metrics={abResult.withDict.metrics}
                  label="With pronunciation dictionary"
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* NDA-Safe Feedback Dossier */}
      <section className="panel" aria-labelledby="dossier-heading">
        <div className="panel-header">
          <div>
            <h2 id="dossier-heading" className="section-title">
              NDA-Safe Beta Feedback Dossier
            </h2>
            <p className="section-desc">
              Exports metrics, per-tag reliability, 11-language WER breakdown,
              and reproducible cURL cards with API keys and unreleased model IDs
              automatically redacted.
            </p>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={summarizing}
              onClick={() => void handleSynthesizeSummary()}
            >
              {summarizing ? "Synthesizing..." : "Summarize with Sarvam 105B"}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void copyMarkdown()}
            >
              Copy Markdown Report
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                downloadFile(
                  dossierMarkdown,
                  "sarvam-beta-feedback-dossier.md",
                  "text/markdown"
                )
              }
            >
              Download .md
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                downloadFile(
                  JSON.stringify(
                    runs.map(({ audioBase64: _drop, ...rest }) => {
                      void _drop;
                      return rest;
                    }),
                    null,
                    2
                  ),
                  "sarvam-beta-telemetry.json",
                  "application/json"
                )
              }
            >
              Download .json
            </button>
          </div>
        </div>

        <pre className="code-box" aria-label="Generated NDA-safe Markdown feedback report">
          {dossierMarkdown}
        </pre>
      </section>
    </div>
  );
}
