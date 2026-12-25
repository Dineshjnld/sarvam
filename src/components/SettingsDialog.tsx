"use client";

import { useEffect, useRef, useState } from "react";
import type { SessionSettings } from "@/lib/types";

interface DemoPolicy {
  mode: "restricted" | "byok-only" | "full";
  maxServerTtsChars: number;
  maxServerTtsTakes: number;
  maxServerTtsRequestsPerDay: number;
  cooldownSeconds: number;
  remainingDemoRequests: number | null;
}

interface HealthStatus {
  hasServerApiKey: boolean;
  hasBetaModelConfigured: boolean;
  usingOwnApiKey?: boolean;
  flashModel: string;
  demoPolicy?: DemoPolicy;
}

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: SessionSettings;
  onSave: (next: SessionSettings) => void;
  health: HealthStatus;
}

export function SettingsDialog({
  open,
  onClose,
  settings,
  onSave,
  health,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [betaModelId, setBetaModelId] = useState(settings.betaModelId);
  const [activeDictId, setActiveDictId] = useState(settings.activeDictId);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setApiKey(settings.apiKey);
      setBetaModelId(settings.betaModelId);
      setActiveDictId(settings.activeDictId);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, settings]);

  // Fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    dialog.addEventListener("close", handleClose);

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      return () => {
        dialog.removeEventListener("close", handleClose);
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
    };
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      apiKey: apiKey.trim(),
      betaModelId: betaModelId.trim(),
      activeDictId: activeDictId.trim(),
    });
    dialogRef.current?.close();
  };

  return (
    <dialog
      ref={dialogRef}
      className="studio-dialog"
      aria-labelledby="settings-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="dialog-head">
        <div>
          <h1 id="settings-dialog-title">API &amp; Beta Model Settings</h1>
          <p className="section-desc">
            Overrides are kept only in this browser tab&apos;s sessionStorage and
            never written to source code or exported reports.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close settings dialog"
        >
          Close
        </button>
      </div>

      <div className="panel-sunken" style={{ marginBlockEnd: "1rem" }}>
        <div className="row-wrap">
          <span
            className={`badge ${health.hasServerApiKey ? "badge-ok" : "badge-warn"}`}
          >
            Server Key: {health.hasServerApiKey ? "Configured (.env)" : "Not set"}
          </span>
          <span
            className={`badge ${
              health.hasBetaModelConfigured ? "badge-ok" : "badge-warn"
            }`}
          >
            Beta Model:{" "}
            {health.hasBetaModelConfigured ? "Configured" : "Needs ID"}
          </span>
          <span className="badge">Baseline: {health.flashModel}</span>
          {settings.apiKey.trim() || health.usingOwnApiKey ? (
            <span className="badge badge-ok">Full Access (Own Key)</span>
          ) : health.demoPolicy?.mode === "byok-only" ? (
            <span className="badge badge-warn">BYOK Only — Own Key Required</span>
          ) : health.demoPolicy?.mode === "restricted" ? (
            <span className="badge badge-warn">
              Public Demo: {health.demoPolicy.remainingDemoRequests ?? 0}/
              {health.demoPolicy.maxServerTtsRequestsPerDay} TTS previews/day (&le;
              {health.demoPolicy.maxServerTtsChars} chars)
            </span>
          ) : null}
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <div className="field">
          <label htmlFor="sarvam-api-key-input">
            Sarvam API Key (session override)
          </label>
          <span id="sarvam-key-hint" className="field-hint">
            Enter your own Sarvam API key (kept only in{" "}
            <code>sessionStorage</code>) to unlock all 11 Sarvam products without
            public demo limits.
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input
              id="sarvam-api-key-input"
              name="apiKey"
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              aria-describedby="sarvam-key-hint"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="input mono"
              autoFocus
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-pressed={showKey}
              aria-label={showKey ? "Hide API key" : "Show API key"}
              onClick={() => setShowKey((prev) => !prev)}
              style={{ flexShrink: 0 }}
            >
              {showKey ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="beta-model-id-input">
            Early-Access TTS Model ID (session override)
          </label>
          <span id="beta-model-hint" className="field-hint">
            Paste the model ID from your Beta Testers email, or set{" "}
            <code>SARVAM_BETA_TTS_MODEL</code> in <code>.env.local</code>. Never
            commit or post this ID publicly.
          </span>
          <input
            id="beta-model-id-input"
            name="betaModelId"
            type="text"
            value={betaModelId}
            onChange={(e) => setBetaModelId(e.target.value)}
            aria-describedby="beta-model-hint"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="input mono"
          />
        </div>

        <div className="field">
          <label htmlFor="active-dict-id-input">
            Active Pronunciation Dictionary ID (optional)
          </label>
          <span id="dict-id-hint" className="field-hint">
            Matches <code>p_xxxxxxxx</code>. Manage dictionaries in the
            Pronunciation &amp; Dossier tab.
          </span>
          <input
            id="active-dict-id-input"
            name="activeDictId"
            type="text"
            value={activeDictId}
            onChange={(e) => setActiveDictId(e.target.value)}
            aria-describedby="dict-id-hint"
            autoComplete="off"
            spellCheck={false}
            className="input mono"
          />
        </div>

        <div className="row-between" style={{ marginTop: "0.25rem" }}>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => {
              setApiKey("");
              setBetaModelId("");
              setActiveDictId("");
              onSave({ apiKey: "", betaModelId: "", activeDictId: "" });
              dialogRef.current?.close();
            }}
          >
            Clear Session Overrides
          </button>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save Settings
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
