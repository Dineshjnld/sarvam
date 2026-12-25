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
import { lintExpressiveScript } from "../src/lib/tts/tag-linter";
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
