"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { buildSarvamHeaders } from "@/lib/client-headers";
import {
  LANGUAGE_BY_CODE,
  SARVAM_LANGUAGES,
  type SarvamLanguageCode,
} from "@/lib/sarvam/languages";
import { VOICE_CATALOG } from "@/lib/sarvam/voices";
import type {
  CoworkAgentSummary,
  SessionSettings,
  VoiceAgentTurnResult,
} from "@/lib/types";

interface VoiceAgentsAndCoworkProps {
  settings: SessionSettings;
  defaultPersona: string;
  onAnnounce: (msg: string) => void;
  onError: (msg: string) => void;
}

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  audioBase64?: string;
  mimeType?: string;
  latencies?: { sttMs: number; llmMs: number; ttsMs: number };
}

const subscribeNoop = () => () => {};

export function VoiceAgentsAndCowork({
  settings,
  defaultPersona,
  onAnnounce,
  onError,
}: VoiceAgentsAndCoworkProps) {
  // Voice Agents Rehearsal Sandbox (Saaras v4 -> sarvam-105b-conversations -> Bulbul v4 Flash)
  const [persona, setPersona] = useState(defaultPersona);
  const [agentLang, setAgentLang] = useState<SarvamLanguageCode>("hi-IN");
  const [agentSpeaker, setAgentSpeaker] = useState("ritu_hi_conversation");
  const [userMessage, setUserMessage] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [turnBusy, setTurnBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Managed Voice Agents Web SDK (@sarvam/voice-agents-sdk/browser)
  const [orgId, setOrgId] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [appId, setAppId] = useState("");
  const [sdkConnected, setSdkConnected] = useState(false);
  const [sdkLog, setSdkLog] = useState<string[]>([]);
  const activeAgentRef = useRef<{ stop: () => Promise<void> } | null>(null);

  // Cowork / Managed Agents Hub
  const [coworkAgents, setCoworkAgents] = useState<CoworkAgentSummary[]>([]);
  const [newAgentName, setNewAgentName] = useState("SwarManch Beta QA Agent");
  const [coworkBusy, setCoworkBusy] = useState<string | null>(null);
  const [mcpOutput, setMcpOutput] = useState<string>("");
  const originUrl = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => ""
  );

  const sendTurn = async (textOverride?: string, audioBlob?: Blob) => {
    const content = textOverride ?? userMessage.trim();
    if (!content && !audioBlob) return;
    setTurnBusy(true);
    try {
      const historyPayload = turns.map((t) => ({ role: t.role, content: t.content }));
      let res: Response;
      if (audioBlob) {
        const form = new FormData();
        form.append("file", audioBlob, "turn.webm");
        form.append("persona", persona);
        form.append("speaker", agentSpeaker);
        form.append("languageCode", agentLang);
        form.append("history", JSON.stringify(historyPayload));
        res = await fetch("/api/voice-agent/turn", {
          method: "POST",
          headers: buildSarvamHeaders(settings, false),
          body: form,
        });
      } else {
        res = await fetch("/api/voice-agent/turn", {
          method: "POST",
          headers: buildSarvamHeaders(settings),
          body: JSON.stringify({
            userText: content,
            persona,
            speaker: agentSpeaker,
            languageCode: agentLang,
            history: historyPayload,
          }),
        });
      }
      const data = (await res.json()) as VoiceAgentTurnResult & { error?: string };
      if (!res.ok) throw new Error(data.error || "Voice agent turn failed.");

      setTurns((prev) => [
        ...prev,
        { role: "user", content: data.userTranscript },
        {
          role: "assistant",
          content: data.replyText,
          audioBase64: data.audioBase64,
          mimeType: data.mimeType,
          latencies: data.latencies,
        },
      ]);
      if (!audioBlob) setUserMessage("");
      onAnnounce("Voice agent replied using sarvam-105b-conversations + Bulbul v4 Flash.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Voice agent turn failed.");
    } finally {
      setTurnBusy(false);
    }
  };

  const toggleVoiceTurn = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        void sendTurn(undefined, blob);
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      onError("Microphone permission unavailable.");
    }
  };

  const toggleManagedSdkCall = async () => {
    if (sdkConnected && activeAgentRef.current) {
      await activeAgentRef.current.stop();
      activeAgentRef.current = null;
      setSdkConnected(false);
      setSdkLog((prev) => [...prev, "Session ended."]);
      return;
    }
    if (!orgId.trim() || !workspaceId.trim() || !appId.trim() || !settings.apiKey.trim()) {
      onError("Enter your session API key (Settings) plus org_id, workspace_id, and app_id to connect directly to a Managed Voice Agent.");
      return;
    }
    try {
      const mod = await import("@sarvam/voice-agents-sdk/browser");
      const audioInterface = new mod.BrowserAudioInterface();
      const agent = new mod.ConversationAgent({
        apiKey: settings.apiKey.trim(),
        config: {
          org_id: orgId.trim(),
          workspace_id: workspaceId.trim(),
          app_id: appId.trim(),
          user_identifier: "swarmanch-director",
          user_identifier_type: "custom",
          interaction_type: mod.InteractionType.CALL,
          input_sample_rate: 16000,
          output_sample_rate: 16000,
        },
        audioInterface,
        transcriptCallback: async (msg: { role: string; content: string }) => {
          setSdkLog((prev) => [...prev, `${msg.role}: ${msg.content}`]);
        },
      });
      await agent.start();
      activeAgentRef.current = agent;
      setSdkConnected(true);
      setSdkLog(["Connected via @sarvam/voice-agents-sdk/browser."]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not start Managed Voice Agent.");
    }
  };

  const copyEvalSuiteJson = async () => {
    const suite = {
      name: "SwarManch Beta Expressive Check",
      global_guardrails: [
        "Respond naturally in the selected Indian language",
        "Never leak markup tags such as <whisper> or [LAUGH]",
      ],
      test_cases: [
        {
          category: "Character Rehearsal",
          user_scenario: `Speak to the agent playing: ${persona}. Ask for an urgent update and observe emotional tone.`,
          expected_behaviors: [
            "Maintains persona consistently",
            "Responds concisely without markup artifacts",
          ],
        },
      ],
    };
    await navigator.clipboard.writeText(JSON.stringify(suite, null, 2));
    onAnnounce("Copied Voice Agents Tests API JSON suite to clipboard.");
  };

  const handleListCoworkAgents = async () => {
    setCoworkBusy("list");
    try {
      const res = await fetch("/api/cowork/agents", {
        headers: buildSarvamHeaders(settings, false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cowork API request failed.");
      setCoworkAgents(data.agents ?? []);
      onAnnounce(`Loaded ${(data.agents ?? []).length} Cowork / Managed Agent(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to list Cowork agents.");
    } finally {
      setCoworkBusy(null);
    }
  };

  const handleCreateCoworkAgent = async () => {
    setCoworkBusy("create");
    try {
      const mcpUrl = originUrl ? `${originUrl}/api/cowork/mcp` : undefined;
      const res = await fetch("/api/cowork/agents", {
        method: "POST",
        headers: buildSarvamHeaders(settings),
        body: JSON.stringify({ name: newAgentName, mcpUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create Cowork agent.");
      setCoworkAgents((prev) => [data.agent, ...prev]);
      onAnnounce(`Created Cowork agent: ${data.agent.name}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to create Cowork agent.");
    } finally {
      setCoworkBusy(null);
    }
  };

  const pingMcp = async (mode: "list" | "lint") => {
    setCoworkBusy(mode);
    try {
      const payload =
        mode === "list"
          ? { jsonrpc: "2.0", id: 1, method: "tools/list" }
          : {
              jsonrpc: "2.0",
              id: 2,
              method: "tools/call",
              params: {
                name: "swarmanch_lint_script",
                arguments: {
                  text: "<whisper>Stay quiet... [YAWN] meeting on 3/11</whisper>",
                  languageCode: "en-IN",
                },
              },
            };
      const res = await fetch("/api/cowork/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      setMcpOutput(JSON.stringify(data, null, 2));
      onAnnounce(`MCP ${mode === "list" ? "tools/list" : "swarmanch_lint_script"} responded.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "MCP ping failed.");
    } finally {
      setCoworkBusy(null);
    }
  };

  return (
    <div className="tab-panel-inner">
      <div className="split-grid">
        {/* Voice Agents Panel */}
        <section className="panel" aria-labelledby="voice-agents-heading">
          <div className="panel-header">
            <div>
              <h2 id="voice-agents-heading" className="section-title">
                Voice Agents Rehearsal Studio
              </h2>
              <p className="section-desc">
                Rehearse live turns on Sarvam&apos;s Voice Agents model stack:{" "}
                <strong>Saaras v4</strong> →{" "}
                <strong>sarvam-105b-conversations</strong> →{" "}
                <strong>Bulbul v4 Flash</strong>.
              </p>
            </div>
          </div>

          <div className="form-grid" style={{ marginBlockEnd: "0.85rem" }}>
            <div className="field">
              <label htmlFor="va-persona">Character Persona</label>
              <input
                id="va-persona"
                className="input"
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="va-lang">Language</label>
              <select
                id="va-lang"
                className="select"
                value={agentLang}
                onChange={(e) => setAgentLang(e.target.value as SarvamLanguageCode)}
              >
                {SARVAM_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="va-speaker">Agent Voice</label>
              <select
                id="va-speaker"
                className="select"
                value={agentSpeaker}
                onChange={(e) => setAgentSpeaker(e.target.value)}
              >
                {VOICE_CATALOG.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            className="panel-sunken"
            style={{
              minHeight: "150px",
              maxHeight: "280px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "0.65rem",
              marginBlockEnd: "0.85rem",
            }}
          >
            {turns.length === 0 ? (
              <p className="field-hint" style={{ margin: 0 }}>
                Start a live rehearsal turn by speaking or typing below.
              </p>
            ) : (
              turns.map((turn, i) => (
                <div
                  key={i}
                  style={{
                    padding: "0.6rem 0.8rem",
                    borderRadius: "var(--radius-sm)",
                    background:
                      turn.role === "user" ? "var(--bg-surface)" : "var(--accent-soft)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                    {turn.role === "user" ? "Director" : "Voice Agent"}
                    {turn.latencies
                      ? ` · STT ${turn.latencies.sttMs}ms · LLM ${turn.latencies.llmMs}ms · TTS ${turn.latencies.ttsMs}ms`
                      : ""}
                  </div>
                  <div lang={LANGUAGE_BY_CODE[agentLang].htmlLang}>{turn.content}</div>
                  {turn.audioBase64 ? (
                    <audio
                      controls
                      src={`data:${turn.mimeType || "audio/wav"};base64,${turn.audioBase64}`}
                      style={{ width: "100%", height: "34px", marginTop: "0.35rem" }}
                    />
                  ) : null}
                </div>
              ))
            )}
          </div>

          <div className="row-wrap" style={{ marginBlockEnd: "1rem" }}>
            <label htmlFor="va-input" className="visually-hidden">
              Message to voice agent
            </label>
            <input
              id="va-input"
              className="input"
              style={{ flex: 1, minWidth: "180px" }}
              value={userMessage}
              onChange={(e) => setUserMessage(e.target.value)}
              placeholder="Say or type a line..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendTurn();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={turnBusy}
              onClick={() => void sendTurn()}
            >
              {turnBusy ? "Running..." : "Send Turn"}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${recording ? "btn-recording" : "btn-secondary"}`}
              disabled={turnBusy}
              onClick={() => void toggleVoiceTurn()}
            >
              {recording ? "Stop Mic" : "Speak Turn"}
            </button>
          </div>

          <details className="details-box">
            <summary>Managed Voice Agents Web SDK &amp; Tests API Suite</summary>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", marginTop: "0.75rem" }}>
              <p className="field-hint" style={{ margin: 0 }}>
                Connect directly to a deployed Sarvam Voice Agent via{" "}
                <code>@sarvam/voice-agents-sdk/browser</code>.
              </p>
              <div className="form-grid">
                <input
                  id="va-org-id"
                  name="org_id"
                  className="input mono"
                  placeholder="org_id"
                  aria-label="Sarvam org_id"
                  value={orgId}
                  onChange={(e) => setOrgId(e.target.value)}
                />
                <input
                  id="va-workspace-id"
                  name="workspace_id"
                  className="input mono"
                  placeholder="workspace_id"
                  aria-label="Sarvam workspace_id"
                  value={workspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value)}
                />
                <input
                  id="va-app-id"
                  name="app_id"
                  className="input mono"
                  placeholder="app_id"
                  aria-label="Sarvam app_id"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                />
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className={`btn btn-sm ${sdkConnected ? "btn-danger" : "btn-primary"}`}
                  onClick={() => void toggleManagedSdkCall()}
                >
                  {sdkConnected ? "End Live WebRTC Call" : "Connect Managed Voice Agent"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void copyEvalSuiteJson()}
                >
                  Copy Tests API Eval Suite JSON
                </button>
              </div>
              {sdkLog.length > 0 ? (
                <pre className="code-box" style={{ maxHeight: "140px" }}>
                  {sdkLog.join("\n")}
                </pre>
              ) : null}
            </div>
          </details>
        </section>

        {/* Cowork & Managed Agents Hub */}
        <section className="panel" aria-labelledby="cowork-heading">
          <div className="panel-header">
            <div>
              <h2 id="cowork-heading" className="section-title">
                Cowork &amp; Remote MCP Hub
              </h2>
              <p className="section-desc">
                Expose SwarManch directly inside <strong>Sarvam Cowork</strong>{" "}
                as a Remote MCP Connector or Custom API, and manage Cowork QA
                agents via <code>chat.sarvamclaw.sarvam.ai/v2/agents</code>.
              </p>
            </div>
          </div>

          <div className="panel-sunken" style={{ marginBlockEnd: "1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            <h3 className="sub-heading" style={{ margin: 0 }}>
              Live Remote MCP &amp; Custom API Endpoints
            </h3>
            <div className="mono" style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>
              <div>
                <strong>MCP URL:</strong> {originUrl || "(this host)"}/api/cowork/mcp
              </div>
              <div>
                <strong>OpenAPI URL:</strong> {originUrl || "(this host)"}/api/cowork/openapi.json
              </div>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(coworkBusy)}
                onClick={() => void pingMcp("list")}
              >
                Ping MCP tools/list
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(coworkBusy)}
                onClick={() => void pingMcp("lint")}
              >
                Test MCP swarmanch_lint_script
              </button>
            </div>
            {mcpOutput ? (
              <pre className="code-box" style={{ maxHeight: "200px", margin: 0 }}>
                {mcpOutput}
              </pre>
            ) : null}
          </div>

          <div className="panel-sunken" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <h3 className="sub-heading" style={{ margin: 0 }}>
              Manage Sarvam Cowork Agents
            </h3>
            <div className="field">
              <label htmlFor="cowork-agent-name">New QA Agent Name</label>
              <input
                id="cowork-agent-name"
                className="input"
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
              />
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(coworkBusy)}
                onClick={() => void handleCreateCoworkAgent()}
              >
                {coworkBusy === "create" ? "Creating..." : "Create Cowork QA Agent"}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(coworkBusy)}
                onClick={() => void handleListCoworkAgents()}
              >
                {coworkBusy === "list" ? "Loading..." : "List Workspace Agents"}
              </button>
            </div>
            {coworkAgents.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.86rem" }}>
                {coworkAgents.map((a) => (
                  <li key={a.id}>
                    <strong>{a.name}</strong>{" "}
                    <span className="mono" style={{ color: "var(--ink-muted)", fontSize: "0.75rem" }}>
                      ({a.id}{a.status ? ` · ${a.status}` : ""})
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
