import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { ResolvedSarvamConfig } from "@/lib/sarvam/config";

export type DemoAccessMode = "restricted" | "byok-only" | "full";

export type GuardedEndpoint =
  | "tts"
  | "script-generate"
  | "script-localize"
  | "qa-verify"
  | "stt"
  | "dictate"
  | "doc-ai"
  | "voice-agent"
  | "content-studio-voices"
  | "content-studio-clone"
  | "content-studio-watermark"
  | "cowork-agents"
  | "cowork-mcp-synth"
  | "pronunciation"
  | "feedback-summarize";

export const DEMO_QUOTA_COOKIE = "swarmanch_demo_q";
export const MAX_SERVER_TTS_CHARS = 140;
export const MAX_SERVER_TTS_TAKES = 1;
export const MAX_SERVER_TTS_REQUESTS_PER_DAY = 3;
export const SERVER_TTS_COOLDOWN_SEC = 15;
export const SERVER_TTS_GLOBAL_HOURLY_CAP = 20;

export interface DemoPolicySummary {
  mode: DemoAccessMode;
  allowedServerEndpoints: readonly string[];
  maxServerTtsChars: number;
  maxServerTtsTakes: number;
  maxServerTtsRequestsPerDay: number;
  cooldownSeconds: number;
  remainingDemoRequests: number | null;
}

export interface TtsAccessOptions {
  textLength: number;
  takes: number;
  transport: string;
  hasDictId: boolean;
}

export type AccessGuardResult =
  | {
      allowed: true;
      remaining?: number;
      setCookieHeader?: string;
    }
  | {
      allowed: false;
      status: 403 | 429;
      code:
        | "BYOK_REQUIRED"
        | "PUBLIC_DEMO_RESTRICTED"
        | "CROSS_ORIGIN_BLOCKED"
        | "DEMO_LIMIT_EXCEEDED"
        | "DEMO_QUOTA_EXHAUSTED"
        | "DEMO_COOLDOWN"
        | "DEMO_HOURLY_CAP";
      error: string;
      retryAfterSec?: number;
    };

interface IpUsage {
  day: string;
  count: number;
  lastMs: number;
}

interface GlobalHourlyUsage {
  hourKey: string;
  count: number;
}

interface GuardState {
  ipDaily: Map<string, IpUsage>;
  globalHourly: GlobalHourlyUsage;
}

const GLOBAL_STATE_KEY = "__swarmanchAccessGuardState";

function getGuardState(): GuardState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_STATE_KEY]) {
    g[GLOBAL_STATE_KEY] = {
      ipDaily: new Map<string, IpUsage>(),
      globalHourly: { hourKey: "", count: 0 },
    } satisfies GuardState;
  }
  return g[GLOBAL_STATE_KEY] as GuardState;
}

export function resetAccessGuardStateForTests(): void {
  const state = getGuardState();
  state.ipDaily.clear();
  state.globalHourly.hourKey = "";
  state.globalHourly.count = 0;
}

export function resolveDemoAccessMode(): DemoAccessMode {
  const raw = process.env.SARVAM_DEMO_MODE?.trim().toLowerCase();
  if (raw === "byok-only") return "byok-only";
  if (raw === "full") return "full";
  return "restricted";
}

function getTodayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function getHourKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 13);
}

function getSigningKey(): Buffer {
  const secret = process.env.SARVAM_API_KEY?.trim() || "local-fallback";
  return createHash("sha256")
    .update(`swarmanch-demo-quota:${secret}`)
    .digest();
}

function signCookiePayload(payload: string): string {
  return createHmac("sha256", getSigningKey())
    .update(payload)
    .digest("hex");
}

function parseCookieHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

function readSignedQuotaCount(headers: Headers | undefined, today: string): number {
  const raw = parseCookieHeader(headers?.get("cookie") ?? null, DEMO_QUOTA_COOKIE);
  if (!raw) return 0;

  const parts = raw.split(".");
  if (parts.length !== 3) {
    return MAX_SERVER_TTS_REQUESTS_PER_DAY;
  }

  const [day, countStr, sigHex] = parts;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d+$/.test(countStr)) {
    return MAX_SERVER_TTS_REQUESTS_PER_DAY;
  }
  if (!/^[a-f0-9]{64}$/i.test(sigHex)) {
    return MAX_SERVER_TTS_REQUESTS_PER_DAY;
  }

  const expectedHex = signCookiePayload(`${day}.${countStr}`);
  const actualBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return MAX_SERVER_TTS_REQUESTS_PER_DAY;
  }

  if (day !== today) return 0;
  return Math.max(0, Number.parseInt(countStr, 10) || 0);
}

function buildSetQuotaCookie(
  day: string,
  count: number,
  req: Request
): string {
  const payload = `${day}.${count}`;
  const sig = signCookiePayload(payload);
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isSecure =
    proto === "https" ||
    process.env.VERCEL === "1" ||
    req.url.startsWith("https://");
  return `${DEMO_QUOTA_COOKIE}=${payload}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${
    isSecure ? "; Secure" : ""
  }`;
}

function getClientIp(headers: Headers | undefined): string {
  const fwd = headers?.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers?.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function isSameOriginBrowserRequest(req: Request): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "same-origin") return true;

  const expectedHost = (
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim() ||
    (() => {
      try {
        return new URL(req.url).host;
      } catch {
        return "";
      }
    })()
  ).toLowerCase();

  if (!expectedHost) return false;

  const origin = req.headers.get("origin")?.trim();
  if (origin && origin !== "null") {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer")?.trim();
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  return false;
}

export function getDemoPolicySummary(
  reqHeaders?: Headers,
  nowMs: number = Date.now()
): DemoPolicySummary {
  const mode = resolveDemoAccessMode();
  if (mode === "full") {
    return {
      mode,
      allowedServerEndpoints: ["all"],
      maxServerTtsChars: 500,
      maxServerTtsTakes: 3,
      maxServerTtsRequestsPerDay: 0,
      cooldownSeconds: 0,
      remainingDemoRequests: null,
    };
  }
  if (mode === "byok-only") {
    return {
      mode,
      allowedServerEndpoints: [],
      maxServerTtsChars: 0,
      maxServerTtsTakes: 0,
      maxServerTtsRequestsPerDay: 0,
      cooldownSeconds: 0,
      remainingDemoRequests: 0,
    };
  }

  const today = getTodayKey(nowMs);
  const cookieCount = readSignedQuotaCount(reqHeaders, today);
  const ip = getClientIp(reqHeaders);
  const ipEntry = getGuardState().ipDaily.get(ip);
  const ipCount = ipEntry && ipEntry.day === today ? ipEntry.count : 0;
  const used = Math.max(cookieCount, ipCount);
  return {
    mode,
    allowedServerEndpoints: ["tts"],
    maxServerTtsChars: MAX_SERVER_TTS_CHARS,
    maxServerTtsTakes: MAX_SERVER_TTS_TAKES,
    maxServerTtsRequestsPerDay: MAX_SERVER_TTS_REQUESTS_PER_DAY,
    cooldownSeconds: SERVER_TTS_COOLDOWN_SEC,
    remainingDemoRequests: Math.max(0, MAX_SERVER_TTS_REQUESTS_PER_DAY - used),
  };
}

export function guardServerApiAccess(
  req: Request,
  config: ResolvedSarvamConfig,
  endpoint: GuardedEndpoint,
  ttsOptions?: TtsAccessOptions,
  nowMs: number = Date.now()
): AccessGuardResult {
  const mode = resolveDemoAccessMode();

  // Visitors supplying their own Sarvam API key (BYOK) bypass shared server demo limits.
  if (!config.usingServerKey || mode === "full") {
    return { allowed: true };
  }

  if (mode === "byok-only") {
    return {
      allowed: false,
      status: 403,
      code: "BYOK_REQUIRED",
      error:
        "Server API key is locked in BYOK-only mode. Enter your own Sarvam API key in Settings (kept in sessionStorage only).",
    };
  }

  if (endpoint !== "tts") {
    return {
      allowed: false,
      status: 403,
      code: "PUBLIC_DEMO_RESTRICTED",
      error:
        "Public demo mode limits shared server API access to 3 short TTS previews (<=140 chars, 1 take). Add your own Sarvam API key in Settings to unlock all 11 Sarvam products.",
    };
  }

  if (!isSameOriginBrowserRequest(req)) {
    return {
      allowed: false,
      status: 403,
      code: "CROSS_ORIGIN_BLOCKED",
      error:
        "Direct external API access is disabled in public demo mode. Use the SwarManch web UI or pass your own x-sarvam-api-key header.",
    };
  }

  if (ttsOptions) {
    if (ttsOptions.textLength > MAX_SERVER_TTS_CHARS) {
      return {
        allowed: false,
        status: 403,
        code: "DEMO_LIMIT_EXCEEDED",
        error: `Public demo TTS previews are capped at ${MAX_SERVER_TTS_CHARS} characters (got ${ttsOptions.textLength}). Add your own Sarvam API key in Settings for longer scripts up to 500 chars.`,
      };
    }
    if (ttsOptions.takes > MAX_SERVER_TTS_TAKES) {
      return {
        allowed: false,
        status: 403,
        code: "DEMO_LIMIT_EXCEEDED",
        error: `Public demo TTS previews are capped at ${MAX_SERVER_TTS_TAKES} take per request. Add your own Sarvam API key in Settings for multi-take generation.`,
      };
    }
    if (ttsOptions.transport !== "rest") {
      return {
        allowed: false,
        status: 403,
        code: "DEMO_LIMIT_EXCEEDED",
        error:
          "HTTP streaming is restricted in public demo mode. Use REST mode or add your own Sarvam API key in Settings.",
      };
    }
    if (ttsOptions.hasDictId) {
      return {
        allowed: false,
        status: 403,
        code: "DEMO_LIMIT_EXCEEDED",
        error:
          "Custom pronunciation dictionaries require your own Sarvam API key in Settings.",
      };
    }
  }

  const state = getGuardState();
  const today = getTodayKey(nowMs);
  const hourKey = getHourKey(nowMs);
  const ip = getClientIp(req.headers);

  // Prune stale IP entries opportunistically to keep memory bounded
  if (state.ipDaily.size > 500) {
    for (const [k, v] of state.ipDaily.entries()) {
      if (v.day !== today) state.ipDaily.delete(k);
    }
  }

  const cookieCount = readSignedQuotaCount(req.headers, today);
  const existingIp = state.ipDaily.get(ip);
  const ipCount = existingIp && existingIp.day === today ? existingIp.count : 0;
  const currentCount = Math.max(cookieCount, ipCount);

  if (currentCount >= MAX_SERVER_TTS_REQUESTS_PER_DAY) {
    return {
      allowed: false,
      status: 429,
      code: "DEMO_QUOTA_EXHAUSTED",
      retryAfterSec: 3600,
      error: `Daily public demo quota reached (${MAX_SERVER_TTS_REQUESTS_PER_DAY} short TTS previews/day). Add your own Sarvam API key in Settings to keep creating.`,
    };
  }

  if (existingIp && existingIp.day === today) {
    const elapsedSec = (nowMs - existingIp.lastMs) / 1000;
    if (elapsedSec < SERVER_TTS_COOLDOWN_SEC) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil(SERVER_TTS_COOLDOWN_SEC - elapsedSec)
      );
      return {
        allowed: false,
        status: 429,
        code: "DEMO_COOLDOWN",
        retryAfterSec,
        error: `Please wait ${retryAfterSec}s before generating another public demo preview.`,
      };
    }
  }

  const globalCount =
    state.globalHourly.hourKey === hourKey ? state.globalHourly.count : 0;
  if (globalCount >= SERVER_TTS_GLOBAL_HOURLY_CAP) {
    return {
      allowed: false,
      status: 429,
      code: "DEMO_HOURLY_CAP",
      retryAfterSec: 1800,
      error:
        "Public demo hourly capacity reached to protect the shared key. Add your own Sarvam API key in Settings for instant access.",
    };
  }

  const nextCount = currentCount + 1;
  state.ipDaily.set(ip, { day: today, count: nextCount, lastMs: nowMs });
  state.globalHourly.hourKey = hourKey;
  state.globalHourly.count = globalCount + 1;

  return {
    allowed: true,
    remaining: Math.max(0, MAX_SERVER_TTS_REQUESTS_PER_DAY - nextCount),
    setCookieHeader: buildSetQuotaCookie(today, nextCount, req),
  };
}

export function createAccessDeniedResponse(
  result: Extract<AccessGuardResult, { allowed: false }>
): NextResponse {
  const headers: Record<string, string> = {};
  if (result.retryAfterSec) {
    headers["Retry-After"] = String(result.retryAfterSec);
  }
  return NextResponse.json(
    { error: result.error, code: result.code },
    { status: result.status, headers }
  );
}
