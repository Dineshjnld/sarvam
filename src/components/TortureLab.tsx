"use client";

import { useRef, useState } from "react";
import { buildSarvamHeaders } from "@/lib/client-headers";
import { TORTURE_SUITES, type StressSuite } from "@/lib/presets/scenes";
import type { QaReport, SessionSettings, TakeResult, TelemetryRun } from "@/lib/types";

interface TortureLabProps {
  runs: TelemetryRun[];
  settings: SessionSettings;
  onRecordRun: (run: TelemetryRun) => void;
  onClearRuns: () => void;
  onAnnounce: (msg: string) => void;
  onError: (msg: string) => void;
}

export function TortureLab({
  runs,
  settings,
  onRecordRun,
  onClearRuns,
  onAnnounce,
  onError,
}: TortureLabProps) {
  const [runningSuiteId, setRunningSuiteId] = useState<string | null>(null);
  const [runQaToggle, setRunQaToggle] = useState(true);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [filterSuite, setFilterSuite] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const abortRef = useRef(false);

  const runSuite = async (suite: StressSuite) => {
    if (runningSuiteId) return;
    abortRef.current = false;
    setRunningSuiteId(suite.id);
    const totalCalls = suite.cases.length * suite.defaultTakes;
    setProgressTotal(totalCalls);
    setProgressDone(0);
    onAnnounce(`Starting stress suite: ${suite.title}`);

    let done = 0;
    try {
      for (const tc of suite.cases) {
        if (abortRef.current) break;

        const res = await fetch("/api/tts", {
          method: "POST",
          headers: buildSarvamHeaders(settings),
          body: JSON.stringify({
            text: tc.text,
            languageCode: tc.languageCode,
            speaker: tc.speaker,
            targetModel: tc.targetModel,
            transport: tc.transport,
            takes: suite.defaultTakes,
            outputAudioCodec: tc.transport === "stream" ? "mp3" : "wav",
            dictId:
              suite.id === "script-pronunciation" && settings.activeDictId
                ? settings.activeDictId
                : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          onRecordRun({
            id: `err-${Date.now()}-${tc.id}`,
            timestamp: new Date().toISOString(),
            source: "torture",
            suiteId: suite.id,
            caseId: tc.id,
            caseLabel: tc.label,
            languageCode: tc.languageCode,
            speaker: tc.speaker,
            targetModel: tc.targetModel,
            transport: tc.transport,
            tagsTested: tc.tagsTested,
            expectedText: tc.text,
            takeIndex: 1,
            httpStatus: res.status,
            ok: false,
            expectError: tc.expectError,
            expectedStatus: tc.expectedStatus,
            warnings: [],
            latencyMs: 0,
            error: data.error || `HTTP ${res.status}`,
            note: tc.note,
          });
          done += suite.defaultTakes;
          setProgressDone(done);
          if (res.status === 401 || (res.status === 400 && String(data.error).includes("SARVAM_BETA_TTS_MODEL"))) {
            onError(data.error);
            break;
          }
          continue;
        }

        const takes: TakeResult[] = data.takes ?? [];
        for (const t of takes) {
          let qa: QaReport | null = null;
          if (
            runQaToggle &&
            suite.runQaByDefault &&
            t.ok &&
            t.audioBase64 &&
            !tc.expectError &&
            !abortRef.current
          ) {
            try {
              const qaRes = await fetch("/api/qa/verify", {
                method: "POST",
                headers: buildSarvamHeaders(settings),
                body: JSON.stringify({
                  expectedText: tc.text,
                  languageCode: tc.languageCode,
                  audioBase64: t.audioBase64,
                  mimeType: t.mimeType,
                  warnings: t.warnings,
                  latencyMs: t.latencyMs,
                  acousticMetrics: t.acousticMetrics,
                }),
              });
              if (qaRes.ok) qa = (await qaRes.json()) as QaReport;
            } catch {
              // Record take even if QA call fails
            }
          }

          onRecordRun({
            id: `t-${Date.now()}-${tc.id}-${t.takeIndex}`,
            timestamp: new Date().toISOString(),
            source: "torture",
            suiteId: suite.id,
            caseId: tc.id,
            caseLabel: tc.label,
            languageCode: tc.languageCode,
            speaker: tc.speaker,
            targetModel: t.targetModel,
            transport: t.transport,
            tagsTested: tc.tagsTested,
            expectedText: tc.text,
            takeIndex: t.takeIndex,
            httpStatus: t.httpStatus,
            ok: t.ok,
            expectError: tc.expectError,
            expectedStatus: tc.expectedStatus,
            requestId: t.requestId,
            warnings: t.warnings,
            latencyMs: t.latencyMs,
            ttfbMs: t.ttfbMs,
            acousticMetrics: t.acousticMetrics,
            qa,
            error: t.error,
            errorCode: t.errorCode,
            audioBase64: t.audioBase64,
            mimeType: t.mimeType,
            note: tc.note,
          });
          done++;
          setProgressDone(done);
        }
      }
      onAnnounce(
        abortRef.current
          ? `Stopped ${suite.title} early.`
          : `Completed ${suite.title} (${done}/${totalCalls} calls).`
      );
    } finally {
      setRunningSuiteId(null);
    }
  };

  const filteredRuns = runs.filter((r) => {
    if (filterSuite !== "all" && r.suiteId !== filterSuite) return false;
    if (filterStatus === "issues") {
      return (
        (!r.ok && !r.expectError) ||
        r.warnings.length > 0 ||
        (r.qa?.tagLeaks.length ?? 0) > 0
      );
    }
    if (filterStatus === "ok") {
      return r.ok || (r.expectError && r.httpStatus === (r.expectedStatus ?? 400));
    }
    return true;
  });

  const betaLatencies = runs
    .filter((r) => r.targetModel === "beta" && r.ok && r.latencyMs > 0)
    .map((r) => r.latencyMs);
  const avgLatency =
    betaLatencies.length > 0
      ? Math.round(betaLatencies.reduce((a, b) => a + b, 0) / betaLatencies.length)
      : null;
  const warningTotal = runs.reduce((acc, r) => acc + r.warnings.length, 0);
  const leakTotal = runs.filter((r) => (r.qa?.tagLeaks.length ?? 0) > 0).length;
  const expectedPass = runs.filter((r) =>
    r.expectError ? !r.ok && r.httpStatus === (r.expectedStatus ?? 400) : r.ok
  ).length;

  return (
    <div className="tab-panel-inner">
      <section className="panel" aria-labelledby="suites-heading">
        <div className="panel-header">
          <div>
            <h2 id="suites-heading" className="section-title">
              Automated Beta Stress-Test Suites
            </h2>
            <p className="section-desc">
              Push Sarvam&apos;s latest TTS model across all 12 tags, whisper fade
              curves, malformed tag fuzzing, 11 Indian languages, HTTP streaming
              vs Bulbul v4 Flash, and script/date formatting.
            </p>
          </div>
          <label htmlFor="torture-qa-toggle" className="checkbox-inline">
            <input
              id="torture-qa-toggle"
              name="runQaToggle"
              type="checkbox"
              checked={runQaToggle}
              onChange={(e) => setRunQaToggle(e.target.checked)}
            />
            <span>Closed-loop QA (Saaras v4 + EmbeddingGemma-2 + Prism)</span>
          </label>
        </div>

        <div className="suite-grid">
          {TORTURE_SUITES.map((suite) => (
            <div key={suite.id} className="suite-card">
              <div>
                <h3>{suite.title}</h3>
                <p>{suite.description}</p>
              </div>
              <div className="row-between">
                <span className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                  {suite.cases.length} cases × {suite.defaultTakes} take(s)
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(runningSuiteId)}
                  onClick={() => void runSuite(suite)}
                >
                  {runningSuiteId === suite.id ? "Running..." : "Run Suite"}
                </button>
              </div>
            </div>
          ))}
        </div>

        {runningSuiteId ? (
          <div className="panel-sunken" style={{ marginTop: "1rem" }}>
            <div className="row-between" style={{ marginBlockEnd: "0.45rem" }}>
              <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                Progress: {progressDone} / {progressTotal} calls
              </span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  abortRef.current = true;
                }}
              >
                Abort Run
              </button>
            </div>
            <progress
              className="run-progress"
              value={progressDone}
              max={Math.max(1, progressTotal)}
              aria-label="Stress suite execution progress"
            />
          </div>
        ) : null}
      </section>

      {/* Summary KPIs */}
      <div className="metrics-strip">
        <div className="metric-box">
          <div className="metric-label">Total Runs</div>
          <div className="metric-value">{runs.length}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Expected Pass</div>
          <div className="metric-value">
            {runs.length > 0 ? `${expectedPass}/${runs.length}` : "—"}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Avg Beta Latency</div>
          <div className="metric-value">
            {avgLatency !== null ? `${avgLatency}ms` : "—"}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">API Warnings</div>
          <div className="metric-value">{warningTotal}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Tag Leaks</div>
          <div className="metric-value">{leakTotal}</div>
        </div>
      </div>

      {/* Telemetry Table */}
      <section className="panel" aria-labelledby="telemetry-heading">
        <div className="panel-header">
          <div>
            <h2 id="telemetry-heading" className="section-title">
              Telemetry &amp; Replay Matrix
            </h2>
            <p className="section-desc">
              Every run across Studio and Torture Lab is captured here and
              feeds the NDA-safe Beta Feedback Dossier.
            </p>
          </div>
          <div className="row-wrap">
            <label htmlFor="filter-suite" className="visually-hidden">
              Filter by suite
            </label>
            <select
              id="filter-suite"
              className="select"
              style={{ width: "auto", minHeight: "36px", padding: "0.3rem 0.65rem" }}
              value={filterSuite}
              onChange={(e) => setFilterSuite(e.target.value)}
            >
              <option value="all">All sources</option>
              {TORTURE_SUITES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            <label htmlFor="filter-status" className="visually-hidden">
              Filter by status
            </label>
            <select
              id="filter-status"
              className="select"
              style={{ width: "auto", minHeight: "36px", padding: "0.3rem 0.65rem" }}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="all">All results</option>
              <option value="issues">Issues / Warnings / Leaks</option>
              <option value="ok">Passed</option>
            </select>
            {runs.length > 0 ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={onClearRuns}
              >
                Clear Log
              </button>
            ) : null}
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="telemetry-table-caption"
          className="table-wrapper"
        >
          <table className="data-table">
            <caption id="telemetry-table-caption">
              Captured beta synthesis runs ({filteredRuns.length} shown)
            </caption>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Lang / Voice</th>
                <th scope="col">Status</th>
                <th scope="col">Latency / Fade</th>
                <th scope="col">QA (WER · Leak · Prism)</th>
                <th scope="col">Audio &amp; Repro</th>
              </tr>
            </thead>
            <tbody>
              {filteredRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "2rem", color: "var(--ink-muted)" }}>
                    No telemetry runs recorded yet. Run a stress suite above or
                    generate a beat in Director Studio.
                  </td>
                </tr>
              ) : (
                filteredRuns.map((run) => {
                  const negativeMet =
                    run.expectError && !run.ok && run.httpStatus === (run.expectedStatus ?? 400);
                  return (
                    <tr key={run.id}>
                      <th scope="row">
                        <div>{run.caseLabel}</div>
                        <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)", fontWeight: 400 }}>
                          {run.targetModel === "beta" ? "Latest TTS" : "Flash"} ·{" "}
                          {run.transport.toUpperCase()} · Take {run.takeIndex}
                        </div>
                      </th>
                      <td data-label="Lang / Voice" className="mono">
                        <div>{run.languageCode}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                          {run.speaker}
                        </div>
                      </td>
                      <td data-label="Status">
                        <span
                          className={`badge ${
                            negativeMet || run.ok ? "badge-ok" : "badge-err"
                          }`}
                        >
                          HTTP {run.httpStatus} {negativeMet ? "(exp)" : ""}
                        </span>
                        {run.warnings.length > 0 ? (
                          <div style={{ marginTop: "0.3rem" }}>
                            <span className="badge badge-warn">
                              {run.warnings.length} warning(s)
                            </span>
                          </div>
                        ) : null}
                      </td>
                      <td data-label="Latency / Fade" className="mono">
                        <div>{run.latencyMs}ms</div>
                        {run.ttfbMs !== undefined ? (
                          <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                            TTFB {run.ttfbMs}ms
                          </div>
                        ) : null}
                        {run.acousticMetrics ? (
                          <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                            Fade {run.acousticMetrics.energyFadeDb > 0 ? "+" : ""}
                            {run.acousticMetrics.energyFadeDb}dB
                          </div>
                        ) : null}
                      </td>
                      <td data-label="QA">
                        {run.qa ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                            <span className="mono">WER {(run.qa.wer * 100).toFixed(1)}%</span>
                            <span className={`badge ${run.qa.tagLeaks.length === 0 ? "badge-ok" : "badge-err"}`}>
                              {run.qa.tagLeaks.length === 0
                                ? "No leak"
                                : `Leak: ${run.qa.tagLeaks.join(",")}`}
                            </span>
                            {run.qa.semanticSimilarity !== null &&
                            run.qa.semanticSimilarity !== undefined ? (
                              <span className="mono" style={{ fontSize: "0.72rem" }}>
                                Emb {(run.qa.semanticSimilarity * 100).toFixed(0)}%
                              </span>
                            ) : null}
                            {run.qa.prism ? (
                              <span className="mono" style={{ fontSize: "0.72rem" }}>
                                Prism: {run.qa.prism.failureCategory} (
                                {run.qa.prism.performanceScore.toFixed(1)}/4)
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span style={{ color: "var(--ink-muted)" }}>—</span>
                        )}
                      </td>
                      <td data-label="Audio & Repro" style={{ minWidth: "200px" }}>
                        {run.audioBase64 ? (
                          <audio
                            controls
                            preload="none"
                            src={`data:${run.mimeType || "audio/wav"};base64,${run.audioBase64}`}
                            style={{ width: "100%", height: "34px", marginBottom: "0.35rem" }}
                          />
                        ) : null}
                        <details className="details-box">
                          <summary>Repro &amp; request_id</summary>
                          <div className="mono" style={{ fontSize: "0.72rem", marginTop: "0.4rem", wordBreak: "break-word" }}>
                            <div>req: {run.requestId ?? "n/a"}</div>
                            {run.warnings.length > 0 ? (
                              <div>warnings: {run.warnings.join(" | ")}</div>
                            ) : null}
                            {run.error ? <div>error: {run.error}</div> : null}
                            <div style={{ marginTop: "0.25rem", color: "var(--ink-muted)" }}>
                              model: $SARVAM_BETA_TTS_MODEL
                            </div>
                          </div>
                        </details>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
