import type { SarvamLanguageCode } from "@/lib/sarvam/languages";

export interface AcousticMetrics {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  durationSec: number;
  rmsDbfs: number;
  peakDbfs: number;
  clippingSamples: number;
  leadingSilenceMs: number;
  trailingSilenceMs: number;
  maxMidSilenceMs: number;
  firstHalfRmsDbfs: number;
  secondHalfRmsDbfs: number;
  energyFadeDb: number;
  waveformPeaks: number[];
}

export interface WordTimestamp {
  text: string;
  start: number;
  end: number;
}

export interface PrismVerdict {
  publishReadyProb: number;
  tagLeakProb: number;
  failureCategory:
    | "none"
    | "dropped_words"
    | "tag_read_aloud"
    | "emotion_fade"
    | "audio_artifact"
    | "pronunciation_issue"
    | "api_warning";
  failureCategoryConfidence: number;
  failureCategoryProbs: Record<string, number>;
  performanceScore: number; // 0..4 expected level
  performanceConfidence: number;
  performanceLegend: Record<string, string>;
  performanceProbs: Record<string, number>;
  inputTokens: number;
}

export interface QaReport {
  transcript: string;
  detectedLanguage?: string;
  sttRequestId?: string;
  words: WordTimestamp[];
  wer: number;
  matchedWordRatio: number;
  missingWords: string[];
  tagLeaks: string[];
  semanticSimilarity?: number | null;
  embeddingError?: string;
  prism: PrismVerdict | null;
  prismError?: string;
}

export interface TakeResult {
  takeIndex: number;
  ok: boolean;
  httpStatus: number;
  targetModel: "beta" | "flash";
  transport: "rest" | "stream";
  codec: string;
  mimeType: string;
  audioBase64?: string;
  requestId?: string;
  warnings: string[];
  latencyMs: number;
  ttfbMs?: number;
  retryAfter?: string;
  acousticMetrics?: AcousticMetrics | null;
  error?: string;
  errorCode?: string;
}

export interface SceneBeat {
  id: string;
  character: string;
  speaker: string;
  languageCode: SarvamLanguageCode;
  text: string;
  pauseAfterMs: number;
  directionNote: string;
  takes?: TakeResult[];
  selectedTakeIndex?: number;
  qaByTake?: Record<number, QaReport>;
}

export interface TelemetryRun {
  id: string;
  timestamp: string;
  source: "studio" | "torture" | "voice" | "pronunciation";
  suiteId?: string;
  caseId: string;
  caseLabel: string;
  languageCode: SarvamLanguageCode;
  speaker: string;
  targetModel: "beta" | "flash";
  transport: "rest" | "stream";
  tagsTested: string[];
  expectedText: string;
  takeIndex: number;
  httpStatus: number;
  ok: boolean;
  expectError?: boolean;
  expectedStatus?: number;
  requestId?: string;
  warnings: string[];
  latencyMs: number;
  ttfbMs?: number;
  acousticMetrics?: AcousticMetrics | null;
  qa?: QaReport | null;
  error?: string;
  errorCode?: string;
  audioBase64?: string;
  mimeType?: string;
  dictId?: string;
  note?: string;
}

export interface SessionSettings {
  apiKey: string;
  betaModelId: string;
  activeDictId: string;
}

export interface DictateResult {
  transcript: string;
  text: string;
  degraded?: string | null;
  model?: string;
  requestId?: string;
}

export interface DocAiParseResult {
  jobId: string;
  status: string;
  markdown?: string;
  pageCount?: number;
  error?: string;
}

export interface ClonedVoiceSummary {
  id: string;
  name: string;
  language?: string;
  gender?: string;
  accent?: string;
  referenceText?: string;
}

export interface WatermarkResult {
  verdict: string;
  analysedSeconds: number;
}

export interface VoiceAgentTurnResult {
  userTranscript: string;
  replyText: string;
  audioBase64?: string;
  mimeType: string;
  speaker: string;
  languageCode: SarvamLanguageCode;
  latencies: {
    sttMs: number;
    llmMs: number;
    ttsMs: number;
  };
  error?: string;
}

export interface CoworkAgentSummary {
  id: string;
  name: string;
  description?: string;
  status?: string;
  raw?: Record<string, unknown>;
}
