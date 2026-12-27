"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DirectorStudio } from "@/components/DirectorStudio";
import { PronunciationAndDossier } from "@/components/PronunciationAndDossier";
import { SettingsDialog } from "@/components/SettingsDialog";
import { TortureLab } from "@/components/TortureLab";
import { VoiceAgentsAndCowork } from "@/components/VoiceAgentsAndCowork";
import { VoiceAndCloningStudio } from "@/components/VoiceAndCloningStudio";
import { buildSarvamHeaders } from "@/lib/client-headers";
import { SHOWCASE_SCENES } from "@/lib/presets/scenes";
import type { SceneBeat, SessionSettings, TelemetryRun } from "@/lib/types";

type TabId = "studio" | "torture" | "voices" | "agents" | "dossier";

const TABS: readonly { id: TabId; label: string }[] = [
  { id: "studio", label: "Director Studio" },
  { id: "torture", label: "Torture Lab" },
  { id: "voices", label: "Voices & Cloning" },
  { id: "agents", label: "Voice Agents & Cowork" },
  { id: "dossier", label: "Dictionaries & Dossier" },
];

const SESSION_KEY = "swarmanch.session.settings.v1";

export function SwarManchApp() {
  const [activeTab, setActiveTab] = useState<TabId>("studio");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<SessionSettings>({
    apiKey: "",
    betaModelId: "",
    activeDictId: "",
  });
  const [health, setHealth] = useState<{
    hasServerApiKey: boolean;
    hasBetaModelConfigured: boolean;
    usingOwnApiKey: boolean;
    flashModel: string;
    demoPolicy?: {
      mode: "restricted" | "byok-only" | "full";
      maxServerTtsChars: number;
      maxServerTtsTakes: number;
      maxServerTtsRequestsPerDay: number;
      cooldownSeconds: number;
      remainingDemoRequests: number | null;
    };
  }>({
    hasServerApiKey: false,
    hasBetaModelConfigured: false,
    usingOwnApiKey: false,
    flashModel: "bulbul:v4-flash",
  });

  const [beats, setBeats] = useState<SceneBeat[]>(() =>
    SHOWCASE_SCENES[0].beats.map((b) => ({ ...b }))
  );
  const [runs, setRuns] = useState<TelemetryRun[]>([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [demoBannerDismissed, setDemoBannerDismissed] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRefs = useRef<Partial<Record<TabId, HTMLDivElement | null>>>({});

  // Restore sessionStorage overrides asynchronously on client mount
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const saved = window.sessionStorage.getItem(SESSION_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<SessionSettings>;
          setSettings({
            apiKey: parsed.apiKey ?? "",
            betaModelId: parsed.betaModelId ?? "",
            activeDictId: parsed.activeDictId ?? "",
          });
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/health", {
      headers: buildSarvamHeaders(settings, false),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setHealth({
          hasServerApiKey: Boolean(data.hasServerApiKey),
          hasBetaModelConfigured: Boolean(data.hasBetaModelConfigured),
          usingOwnApiKey: Boolean(data.usingOwnApiKey),
          flashModel: String(data.flashModel ?? "bulbul:v4-flash"),
          demoPolicy: data.demoPolicy,
        });
      })
      .catch(() => {
        // Leave defaults
      });
    return () => {
      active = false;
    };
  }, [settings, runs.length]);

  // Sync hidden="until-found" find-in-page beforematch events
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const tab of TABS) {
      const el = panelRefs.current[tab.id];
      if (!el) continue;
      const onMatch = () => setActiveTab(tab.id);
      el.addEventListener("beforematch", onMatch);
      cleanups.push(() => el.removeEventListener("beforematch", onMatch));
    }
    return () => cleanups.forEach((fn) => fn());
  }, []);

  const handleSaveSettings = (next: SessionSettings) => {
    setSettings(next);
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
    setStatusMessage("Updated session API & model settings.");
  };

  const handleRecordRun = useCallback((run: TelemetryRun) => {
    setRuns((prev) => [run, ...prev].slice(0, 200));
  }, []);

  const handleAnnounce = useCallback((msg: string) => {
    setErrorMessage("");
    setStatusMessage(msg);
  }, []);

  const handleError = useCallback((msg: string) => {
    setErrorMessage(msg);
  }, []);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;

    if (nextIdx >= 0) {
      e.preventDefault();
      const targetTab = TABS[nextIdx];
      setActiveTab(targetTab.id);
      tabRefs.current[nextIdx]?.focus();
      tabRefs.current[nextIdx]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  };

  const hasOwnKey = settings.apiKey.trim().length > 0;
  const demoPolicy = health.demoPolicy;
  const isRestrictedDemo =
    !hasOwnKey &&
    health.hasServerApiKey &&
    demoPolicy?.mode === "restricted";
  const isByokOnly = !hasOwnKey && demoPolicy?.mode === "byok-only";
  const isKeyReady = hasOwnKey || (health.hasServerApiKey && !isByokOnly);
  const isBetaReady =
    health.hasBetaModelConfigured || settings.betaModelId.trim().length > 0;

  // Expose a read-only, secret-free snapshot for browser-runtime agents.
  useEffect(() => {
    const snapshot = {
      app: "SwarManch",
      activeTab,
      beatCount: beats.length,
      runsCount: runs.length,
      hasOwnKey,
      isBetaReady,
      demoPolicy: demoPolicy ?? null,
      endpoints: {
        health: "/api/health",
        tts: "/api/tts",
        mcp: "/api/cowork/mcp",
        openapi: "/api/cowork/openapi.json",
        llms: "/llms.txt",
      },
    };
    (window as unknown as Record<string, unknown>).__SWARMANCH__ = snapshot;
  }, [activeTab, beats.length, runs.length, hasOwnKey, isBetaReady, demoPolicy]);

  return (
    <div
      className="app-shell"
      data-swarmanch-tab={activeTab}
      data-demo-mode={demoPolicy?.mode ?? "unknown"}
      data-demo-remaining={demoPolicy?.remainingDemoRequests ?? ""}
      data-has-own-key={hasOwnKey ? "true" : "false"}
    >
      <a href="#main-heading" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              स्व
            </div>
            <div>
              <h1 id="main-heading" className="brand-title" tabIndex={-1}>
                SwarManch
              </h1>
              <p className="brand-subtitle">
                Expressive Audio Drama Studio &amp; Beta QA Lab · Sarvam&apos;s latest TTS model
              </p>
            </div>
          </div>

          <div className="topbar-actions">
            <span className="status-chip ready" title="All 11 Sarvam products wired end-to-end">
              11 / 11 Sarvam Products
            </span>
            {isRestrictedDemo ? (
              <button
                type="button"
                className="status-chip warn"
                style={{ cursor: "pointer", fontFamily: "inherit" }}
                title="Public demo limits shared API access to 3 short TTS previews/day. Click to add your own Sarvam API key."
                onClick={() => setSettingsOpen(true)}
              >
                Demo Limit ({demoPolicy.remainingDemoRequests ?? 0}/
                {demoPolicy.maxServerTtsRequestsPerDay} TTS) · Add Key
              </button>
            ) : (
              <span
                className={`status-chip ${isKeyReady && isBetaReady ? "ready" : "warn"}`}
              >
                {hasOwnKey
                  ? "Own Key · Full Access"
                  : isByokOnly
                  ? "Own Key Needed"
                  : isKeyReady && isBetaReady
                  ? "API Ready"
                  : !isKeyReady
                  ? "Key Needed"
                  : "Beta Model ID Needed"}
              </span>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setActiveTab("dossier")}
            >
              Dossier ({runs.length})
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setSettingsOpen(true)}
            >
              Settings
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {/* Centralized Live Regions */}
        <div className="visually-hidden" aria-live="polite" aria-atomic="true">
          {statusMessage}
        </div>

        {isRestrictedDemo && !demoBannerDismissed ? (
          <div
            role="note"
            className="panel-sunken"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
              flexWrap: "wrap",
              marginBlockEnd: "0.85rem",
              padding: "0.65rem 0.9rem",
              fontSize: "0.85rem",
            }}
          >
            <span>
              Public demo mode limits shared API usage to{" "}
              <strong>
                {demoPolicy.maxServerTtsRequestsPerDay} short TTS previews/day
              </strong>{" "}
              (&le;{demoPolicy.maxServerTtsChars} chars,{" "}
              {demoPolicy.maxServerTtsTakes} take, REST only). Add your own
              Sarvam API key in{" "}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "0 0.25rem", textDecoration: "underline" }}
                onClick={() => setSettingsOpen(true)}
              >
                Settings
              </button>{" "}
              to unlock all 11 products.
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDemoBannerDismissed(true)}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {errorMessage ? (
          <div role="alert" className="alert-banner">
            <span>{errorMessage}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setErrorMessage("")}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {statusMessage ? (
          <p
            className="field-hint"
            style={{ margin: "0 0 0.85rem", fontWeight: 500, color: "var(--sage)" }}
          >
            {statusMessage}
          </p>
        ) : null}

        {/* Accessible Single-Row Scrollable Tablist */}
        <div
          role="tablist"
          aria-label="SwarManch workspace sections"
          className="tabs-bar"
        >
          {TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="tab-btn"
                onClick={() => {
                  setActiveTab(tab.id);
                  tabRefs.current[idx]?.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  });
                }}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {tab.label}
                {tab.id === "torture" && runs.length > 0 ? (
                  <span className="tab-count">{runs.length}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Tab Panels — using hidden="until-found" with inner layout wrapper */}
        <div
          ref={(el) => {
            panelRefs.current.studio = el;
          }}
          role="tabpanel"
          aria-labelledby="tab-studio"
          hidden={activeTab !== "studio" ? ("until-found" as unknown as boolean) : false}
        >
          <DirectorStudio
            beats={beats}
            setBeats={setBeats}
            settings={settings}
            onRecordRun={handleRecordRun}
            onAnnounce={handleAnnounce}
            onError={handleError}
          />
        </div>

        <div
          ref={(el) => {
            panelRefs.current.torture = el;
          }}
          role="tabpanel"
          aria-labelledby="tab-torture"
          hidden={activeTab !== "torture" ? ("until-found" as unknown as boolean) : false}
        >
          <TortureLab
            runs={runs}
            settings={settings}
            onRecordRun={handleRecordRun}
            onClearRuns={() => {
              setRuns([]);
              handleAnnounce("Cleared captured telemetry log.");
            }}
            onAnnounce={handleAnnounce}
            onError={handleError}
          />
        </div>

        <div
          ref={(el) => {
            panelRefs.current.voices = el;
          }}
          role="tabpanel"
          aria-labelledby="tab-voices"
          hidden={activeTab !== "voices" ? ("until-found" as unknown as boolean) : false}
        >
          <VoiceAndCloningStudio
            settings={settings}
            onRecordRun={handleRecordRun}
            onAnnounce={handleAnnounce}
            onError={handleError}
          />
        </div>

        <div
          ref={(el) => {
            panelRefs.current.agents = el;
          }}
          role="tabpanel"
          aria-labelledby="tab-agents"
          hidden={activeTab !== "agents" ? ("until-found" as unknown as boolean) : false}
        >
          <VoiceAgentsAndCowork
            settings={settings}
            defaultPersona={
              beats[0]
                ? `${beats[0].character} (${beats[0].directionNote || "dramatic audio character"})`
                : "Late-night Indian audio drama host"
            }
            onAnnounce={handleAnnounce}
            onError={handleError}
          />
        </div>

        <div
          ref={(el) => {
            panelRefs.current.dossier = el;
          }}
          role="tabpanel"
          aria-labelledby="tab-dossier"
          hidden={activeTab !== "dossier" ? ("until-found" as unknown as boolean) : false}
        >
          <PronunciationAndDossier
            runs={runs}
            settings={settings}
            onUpdateDictId={(dictId) =>
              handleSaveSettings({ ...settings, activeDictId: dictId })
            }
            onAnnounce={handleAnnounce}
            onError={handleError}
          />
        </div>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>
            Built for Sarvam Year-End Hackathon · Track 9 (Beta Testers) · AI-generated audio disclosed per preview guidelines.
          </span>
          <span className="mono" style={{ fontSize: "0.75rem" }}>
            Sarvam 105B · Token Factory · Prism · Saaras v4 · Bulbul · Dictate · Mayura/Translate · Document AI · Voice Agents · Content Studio · Cowork
          </span>
        </div>
      </footer>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSave={handleSaveSettings}
        health={health}
      />
    </div>
  );
}
