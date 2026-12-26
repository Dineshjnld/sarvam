import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeWavBuffer,
  encodeMonoPcm16Wav,
  stitchWavBuffers,
} from "../src/lib/audio/wav";
import {
  buildFeedbackDossierMarkdown,
  computeWordErrorRate,
  detectTagLeaks,
} from "../src/lib/qa/metrics";
import { chunkExpressiveScript } from "../src/lib/tts/chunker";
import {
  autoFixExpressiveScript,
  lintExpressiveScript,
} from "../src/lib/tts/tag-linter";
import type { TelemetryRun } from "../src/lib/types";

test("lintExpressiveScript validates valid expressive tags and catches errors", () => {
  const ok = lintExpressiveScript(
    "<fear>Who's there? <happy>Oh, it's you! [LAUGH]</happy> Come in.",
    "en-IN"
  );
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.emotionTags, ["fear", "happy"]);
  assert.deepEqual(ok.soundTags, ["LAUGH"]);

  const tooLong = lintExpressiveScript("a".repeat(505), "en-IN");
  assert.equal(tooLong.valid, false);
  assert.ok(tooLong.issues.some((i) => i.code === "MAX_CHARS_EXCEEDED"));

  const tagOnly = lintExpressiveScript("<happy> [LAUGH]", "en-IN");
  assert.equal(tagOnly.valid, false);
  assert.ok(tagOnly.issues.some((i) => i.code === "EMPTY_SPOKEN_TEXT"));

  const closedSound = lintExpressiveScript("Funny [LAUGH] line [/LAUGH]", "en-IN");
  assert.equal(closedSound.valid, false);
  assert.ok(closedSound.issues.some((i) => i.code === "CLOSED_SOUND_TAG"));

  const ssml = lintExpressiveScript("Wait <break time=\"500ms\"/> now", "en-IN");
  assert.equal(ssml.valid, false);
  assert.ok(ssml.issues.some((i) => i.code === "SSML_UNSUPPORTED"));

  const whisperFade = lintExpressiveScript(
    `<whisper>${"Keep your voice low near the station door. ".repeat(6)}`,
    "en-IN"
  );
  assert.ok(whisperFade.issues.some((i) => i.code === "WHISPER_FADE_RISK"));

  const slashDate = lintExpressiveScript("Festival starts on 3/11 morning.", "en-IN");
  assert.ok(slashDate.issues.some((i) => i.code === "SLASH_DATE_HINT"));
});

test("autoFixExpressiveScript fixes tag casing and removes closed sound, SSML, and HTML tags", () => {
  const dirty =
    '<HAPPY>Welcome! [laugh] <break time="500ms"/><b>Stay</b> tuned! [/LAUGH] </Happy>';
  const { fixed, changes } = autoFixExpressiveScript(dirty);
  assert.ok(changes >= 5, `Expected at least 5 fixes, got ${changes}`);
  assert.equal(fixed, "<happy>Welcome! [LAUGH] Stay tuned! </happy>");

  const reLint = lintExpressiveScript(fixed, "en-IN");
  assert.equal(reLint.valid, true);
  assert.deepEqual(reLint.emotionTags, ["happy"]);
  assert.deepEqual(reLint.soundTags, ["LAUGH"]);

  const clean = "<whisper>Keep it quiet. [SIGH]</whisper>";
  const unchanged = autoFixExpressiveScript(clean);
  assert.equal(unchanged.changes, 0);
  assert.equal(unchanged.fixed, clean);
});

test("chunkExpressiveScript splits long Indic and English lines while carrying open emotion tags", () => {
  const script =
    "<whisper>धीरे बोलो रोहन। आज रात प्लेटफ़ॉर्म पर बहुत अजीब सन्नाटा है। मैंने बाहर किसी के कदमों की आवाज़ सुनी थी। खिड़की के पास जाकर मत देखो। अगर कोई नाम पुकारे तो जवाब मत देना।";
  const chunks = chunkExpressiveScript(script, 90);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 90, `Chunk exceeded 90 chars: ${chunk.length}`);
    assert.ok(chunk.startsWith("<whisper>"), `Missing carried tag: ${chunk}`);
  }
});

test("analyzeWavBuffer computes RMS/fade/duration and stitchWavBuffers inserts silence gaps", () => {
  const rate = 8000;
  const samplesA = new Float32Array(rate); // 1.0s
  for (let i = 0; i < samplesA.length; i++) {
    const amp = i < rate / 2 ? 0.5 : 0.1; // louder first half -> negative fade dB
    samplesA[i] = amp * Math.sin((2 * Math.PI * 440 * i) / rate);
  }
  const wavA = encodeMonoPcm16Wav(samplesA, rate);
  const metrics = analyzeWavBuffer(wavA);
  assert.ok(metrics);
  assert.equal(metrics.durationSec, 1);
  assert.equal(metrics.sampleRate, rate);
  assert.ok(metrics.energyFadeDb < -5, `Expected negative fade dB, got ${metrics.energyFadeDb}`);
  assert.equal(metrics.waveformPeaks.length, 64);

  const wavB = encodeMonoPcm16Wav(new Float32Array(rate / 2).fill(0.2), rate); // 0.5s
  const stitched = stitchWavBuffers(
    [
      { buffer: wavA, pauseAfterMs: 500 },
      { buffer: wavB, pauseAfterMs: 0 },
    ],
    350
  );
  assert.equal(stitched.durationSec, 2); // 1.0 + 0.5 gap + 0.5
});

test("computeWordErrorRate supports Devanagari and English and detectTagLeaks catches spoken tags", () => {
  const perfectHi = computeWordErrorRate(
    "<whisper>दरवाज़ा खुला है!</whisper>",
    "दरवाज़ा खुला है"
  );
  assert.equal(perfectHi.wer, 0);
  assert.equal(perfectHi.matchedWordRatio, 1);

  const droppedEn = computeWordErrorRate(
    "<happy>We reached the station safely",
    "We reached safely"
  );
  assert.ok(droppedEn.wer > 0.3);
  assert.deepEqual(droppedEn.missingWords, ["the", "station"]);

  const leaked = detectTagLeaks(
    "<whisper>Stay quiet [YAWN] please",
    "whisper stay quiet yawn please"
  );
  assert.deepEqual(leaked.sort(), ["whisper", "yawn"]);

  // Genuine spoken word matching a tag name must NOT be flagged
  const genuine = detectTagLeaks(
    "<happy>I am so happy today",
    "I am so happy today"
  );
  assert.deepEqual(genuine, []);
});

test("buildFeedbackDossierMarkdown redacts API keys, preview URLs, and unreleased model names", () => {
  const sampleRun: TelemetryRun = {
    id: "r1",
    timestamp: "2026-12-25T12:00:00Z",
    source: "torture",
    suiteId: "tag-fuzz",
    caseId: "fuzz-1",
    caseLabel: "Fuzz test",
    languageCode: "en-IN",
    speaker: "aparna_en_companion",
    targetModel: "beta",
    transport: "rest",
    tagsTested: ["YAWN"],
    expectedText: "Hello [YAWN] world",
    takeIndex: 1,
    httpStatus: 200,
    ok: true,
    warnings: ["Warning from api-subscription-key: sk_secret_123"],
    latencyMs: 1200,
    requestId: "req_abc",
    error: "See https://example.buildwith" + "fern.com/docs about bulbul:v4-" + "pro",
  };

  const md = buildFeedbackDossierMarkdown([sampleRun]);
  assert.ok(md.includes("Sarvam's latest TTS model"));
  assert.ok(!md.includes("sk_secret_123"));
  assert.ok(!md.includes("buildwith" + "fern.com"));
  assert.ok(!md.toLowerCase().includes("v4-" + "pro"));
  assert.ok(md.includes("$SARVAM_API_KEY"));
  assert.ok(md.includes("$SARVAM_BETA_TTS_MODEL"));
});
import {
  DEMO_QUOTA_COOKIE,
  getDemoPolicySummary,
  guardServerApiAccess,
  MAX_SERVER_TTS_CHARS,
  MAX_SERVER_TTS_REQUESTS_PER_DAY,
  resetAccessGuardStateForTests,
  SERVER_TTS_COOLDOWN_SEC,
  type GuardedEndpoint,
} from "../src/lib/sarvam/access-guard";

test("guardServerApiAccess enforces smallest-level limits in restricted mode and allows BYOK", () => {
  const prevMode = process.env.SARVAM_DEMO_MODE;
  const prevKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_DEMO_MODE = "restricted";
  process.env.SARVAM_API_KEY = "test-server-key-for-hmac";
  resetAccessGuardStateForTests();

  try {
    const serverCfg = {
      apiKey: "test-server-key-for-hmac",
      usingServerKey: true,
      betaModelId: "beta-placeholder",
      flashModelId: "bulbul:v4-flash",
    };
    const byokCfg = {
      apiKey: "visitor-key",
      usingServerKey: false,
      betaModelId: "beta-placeholder",
      flashModelId: "bulbul:v4-flash",
    };

    const makeReq = (headers: Record<string, string> = {}) =>
      new Request("https://swarmanch.vercel.app/api/tts", {
        method: "POST",
        headers: {
          host: "swarmanch.vercel.app",
          "x-forwarded-for": "203.0.113.10",
          ...headers,
        },
      });

    // 1. All 14 non-TTS endpoints are blocked on the shared server key
    const blockedEndpoints: GuardedEndpoint[] = [
      "script-generate",
      "script-localize",
      "qa-verify",
      "stt",
      "dictate",
      "doc-ai",
      "voice-agent",
      "content-studio-voices",
      "content-studio-clone",
      "content-studio-watermark",
      "cowork-agents",
      "cowork-mcp-synth",
      "pronunciation",
      "feedback-summarize",
    ];
    for (const ep of blockedEndpoints) {
      const denied = guardServerApiAccess(makeReq({ origin: "https://swarmanch.vercel.app" }), serverCfg, ep);
      assert.equal(denied.allowed, false, `Expected ${ep} to be blocked`);
      if (!denied.allowed) {
        assert.equal(denied.status, 403);
        assert.equal(denied.code, "PUBLIC_DEMO_RESTRICTED");
      }
      // Visitor BYOK always allowed
      assert.equal(guardServerApiAccess(makeReq(), byokCfg, ep).allowed, true);
    }

    // 2. Cross-origin / missing Origin rejected on server-key TTS
    const noOrigin = guardServerApiAccess(makeReq(), serverCfg, "tts", {
      textLength: 40,
      takes: 1,
      transport: "rest",
      hasDictId: false,
    });
    assert.equal(noOrigin.allowed, false);
    if (!noOrigin.allowed) {
      assert.equal(noOrigin.status, 403);
      assert.equal(noOrigin.code, "CROSS_ORIGIN_BLOCKED");
    }

    const browserHeaders = { origin: "https://swarmanch.vercel.app" };

    // 3. TTS parameter caps (>140 chars, >1 take, stream, dictId)
    assert.equal(
      guardServerApiAccess(makeReq(browserHeaders), serverCfg, "tts", {
        textLength: MAX_SERVER_TTS_CHARS + 1,
        takes: 1,
        transport: "rest",
        hasDictId: false,
      }).allowed,
      false
    );
    assert.equal(
      guardServerApiAccess(makeReq(browserHeaders), serverCfg, "tts", {
        textLength: 40,
        takes: 2,
        transport: "rest",
        hasDictId: false,
      }).allowed,
      false
    );
    assert.equal(
      guardServerApiAccess(makeReq(browserHeaders), serverCfg, "tts", {
        textLength: 40,
        takes: 1,
        transport: "stream",
        hasDictId: false,
      }).allowed,
      false
    );
    assert.equal(
      guardServerApiAccess(makeReq(browserHeaders), serverCfg, "tts", {
        textLength: 40,
        takes: 1,
        transport: "rest",
        hasDictId: true,
      }).allowed,
      false
    );

    // 4. Tampered quota cookie is treated as exhausted (429)
    const tampered = guardServerApiAccess(
      makeReq({
        ...browserHeaders,
        cookie: `${DEMO_QUOTA_COOKIE}=2026-12-25.0.${"a".repeat(64)}`,
      }),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      1_798_210_000_000
    );
    assert.equal(tampered.allowed, false);
    if (!tampered.allowed) {
      assert.equal(tampered.status, 429);
      assert.equal(tampered.code, "DEMO_QUOTA_EXHAUSTED");
    }

    // 5. Allowed TTS requests enforce cooldown and 3/day quota
    const baseMs = 1_798_210_000_000;
    const r1 = guardServerApiAccess(
      makeReq(browserHeaders),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      baseMs
    );
    assert.equal(r1.allowed, true);
    if (r1.allowed) {
      assert.equal(r1.remaining, MAX_SERVER_TTS_REQUESTS_PER_DAY - 1);
      assert.ok(r1.setCookieHeader?.includes(`${DEMO_QUOTA_COOKIE}=`));
    }

    // Immediate retry hits cooldown
    const tooFast = guardServerApiAccess(
      makeReq(browserHeaders),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      baseMs + 2_000
    );
    assert.equal(tooFast.allowed, false);
    if (!tooFast.allowed) {
      assert.equal(tooFast.status, 429);
      assert.equal(tooFast.code, "DEMO_COOLDOWN");
    }

    // Next 2 spaced requests exhaust daily cap
    const stepMs = (SERVER_TTS_COOLDOWN_SEC + 1) * 1000;
    const r2 = guardServerApiAccess(
      makeReq(browserHeaders),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      baseMs + stepMs
    );
    assert.equal(r2.allowed, true);
    const r3 = guardServerApiAccess(
      makeReq(browserHeaders),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      baseMs + stepMs * 2
    );
    assert.equal(r3.allowed, true);

    const r4 = guardServerApiAccess(
      makeReq(browserHeaders),
      serverCfg,
      "tts",
      { textLength: 40, takes: 1, transport: "rest", hasDictId: false },
      baseMs + stepMs * 3
    );
    assert.equal(r4.allowed, false);
    if (!r4.allowed) {
      assert.equal(r4.status, 429);
      assert.equal(r4.code, "DEMO_QUOTA_EXHAUSTED");
    }

    // Summary reflects remaining=0 for that IP
    const summary = getDemoPolicySummary(
      new Headers({ "x-forwarded-for": "203.0.113.10" }),
      baseMs + stepMs * 3
    );
    assert.equal(summary.remainingDemoRequests, 0);

    // 6. byok-only mode blocks even TTS on server key
    process.env.SARVAM_DEMO_MODE = "byok-only";
    const byokOnlyRes = guardServerApiAccess(
      makeReq({ ...browserHeaders, "x-forwarded-for": "203.0.113.99" }),
      serverCfg,
      "tts",
      { textLength: 20, takes: 1, transport: "rest", hasDictId: false },
      baseMs
    );
    assert.equal(byokOnlyRes.allowed, false);
    if (!byokOnlyRes.allowed) {
      assert.equal(byokOnlyRes.code, "BYOK_REQUIRED");
    }
    assert.equal(
      guardServerApiAccess(makeReq(), byokCfg, "tts", {
        textLength: 20,
        takes: 1,
        transport: "rest",
        hasDictId: false,
      }).allowed,
      true
    );
  } finally {
    if (prevMode === undefined) delete process.env.SARVAM_DEMO_MODE;
    else process.env.SARVAM_DEMO_MODE = prevMode;
    if (prevKey === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = prevKey;
    resetAccessGuardStateForTests();
  }
});
