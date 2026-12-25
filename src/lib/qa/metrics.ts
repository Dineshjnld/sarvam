import { stripExpressiveTags } from "@/lib/tts/tag-linter";
import type { TelemetryRun } from "@/lib/types";

export { stripExpressiveTags };

export interface WerResult {
  wer: number;
  matchedWordRatio: number;
  referenceWordCount: number;
  hypothesisWordCount: number;
  missingWords: string[];
}

function tokenizeUnicodeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

/**
 * Unicode-aware word error rate (handles Devanagari, Tamil, Telugu, Bengali,
 * Kannada, Malayalam, Gujarati, Gurmukhi, Odia, and Latin scripts).
 */
export function computeWordErrorRate(
  reference: string,
  hypothesis: string
): WerResult {
  const refTokens = tokenizeUnicodeWords(stripExpressiveTags(reference));
  const hypTokens = tokenizeUnicodeWords(hypothesis);

  if (refTokens.length === 0) {
    return {
      wer: hypTokens.length === 0 ? 0 : 1,
      matchedWordRatio: hypTokens.length === 0 ? 1 : 0,
      referenceWordCount: 0,
      hypothesisWordCount: hypTokens.length,
      missingWords: [],
    };
  }

  const m = refTokens.length;
  const n = hypTokens.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = refTokens[i - 1] === hypTokens[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
    }
  }

  const distance = dp[m][n];
  const wer = Math.min(1, Number((distance / m).toFixed(3)));

  const hypCountMap = new Map<string, number>();
  for (const token of hypTokens) {
    hypCountMap.set(token, (hypCountMap.get(token) ?? 0) + 1);
  }

  const missingWords: string[] = [];
  let matched = 0;
  for (const token of refTokens) {
    const remaining = hypCountMap.get(token) ?? 0;
    if (remaining > 0) {
      hypCountMap.set(token, remaining - 1);
      matched++;
    } else if (!missingWords.includes(token)) {
      missingWords.push(token);
    }
  }

  return {
    wer,
    matchedWordRatio: Number((matched / m).toFixed(3)),
    referenceWordCount: m,
    hypothesisWordCount: n,
    missingWords: missingWords.slice(0, 10),
  };
}

/**
 * Checks whether any expressive tag names (e.g. `whisper`, `laugh`, `yawn`)
 * present as markup in `expectedText` leaked into the STT transcript as spoken words,
 * without flagging words that genuinely belonged in the stripped spoken dialogue.
 */
export function detectTagLeaks(
  expectedText: string,
  transcript: string
): string[] {
  const spokenOnly = expectedText
    .replace(/<\/?[a-zA-Z_-]+[^>]*>/g, " ")
    .replace(/\[\/?[a-zA-Z_-]+\]/g, " ");
  const spokenSet = new Set(tokenizeUnicodeWords(spokenOnly));
  const hypTokens = tokenizeUnicodeWords(transcript);
  const hypSet = new Set(hypTokens);

  const markupCandidates = new Set<string>();
  const angleMatches = expectedText.match(/<\/?([a-zA-Z_-]+)[^>]*>/g) ?? [];
  for (const m of angleMatches) {
    const inner = m
      .replace(/^<\/?/, "")
      .replace(/\/?>$/, "")
      .trim()
      .split(/\s+/)[0]
      .toLowerCase();
    if (inner) markupCandidates.add(inner);
  }

  const bracketMatches = expectedText.match(/\[\/?([a-zA-Z_-]+)\]/g) ?? [];
  for (const m of bracketMatches) {
    const inner = m
      .replace(/^\[\/?/, "")
      .replace(/\]$/, "")
      .trim()
      .toLowerCase();
    if (inner) markupCandidates.add(inner);
  }

  const leaks: string[] = [];
  for (const candidate of markupCandidates) {
    if (!spokenSet.has(candidate) && hypSet.has(candidate)) {
      leaks.push(candidate);
    }
  }
  return leaks;
}

function sanitizeTextForNda(text: string): string {
  const previewModelPattern = new RegExp(
    "bulbul[\\s:_-]*v4[\\s:_-]*(?:p" + "ro)",
    "gi"
  );
  const previewHostPattern = new RegExp(
    "https?:\\/\\/[^\\s]*buildwith" + "fern\\.com[^\\s]*",
    "gi"
  );
  return text
    .replace(previewHostPattern, "[redacted-preview-url]")
    .replace(previewModelPattern, "Sarvam's latest TTS model")
    .replace(/api-subscription-key:\s*[^\s"\\']+/gi, "api-subscription-key: $SARVAM_API_KEY")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer $SARVAM_API_KEY");
}

/**
 * Generates an NDA-safe Markdown Beta Feedback Dossier suitable for sharing
 * directly with the Sarvam AI engineering team.
 */
export function buildFeedbackDossierMarkdown(
  runs: TelemetryRun[],
  executiveSummary?: string,
  generatedAt?: string
): string {
  const total = runs.length;
  const passed = runs.filter((r) =>
    r.expectError ? r.httpStatus === (r.expectedStatus ?? 400) || !r.ok : r.ok
  ).length;
  const warningsCount = runs.reduce((acc, r) => acc + r.warnings.length, 0);
  const tagLeakRuns = runs.filter((r) => (r.qa?.tagLeaks.length ?? 0) > 0);
  const betaLatencies = runs
    .filter((r) => r.targetModel === "beta" && r.ok && r.latencyMs > 0)
    .map((r) => r.latencyMs);
  const avgBetaLatency =
    betaLatencies.length > 0
      ? Math.round(betaLatencies.reduce((a, b) => a + b, 0) / betaLatencies.length)
      : null;

  const werValues = runs
    .filter((r) => r.qa && typeof r.qa.wer === "number")
    .map((r) => r.qa!.wer);
  const avgWer =
    werValues.length > 0
      ? Number(
          (werValues.reduce((a, b) => a + b, 0) / werValues.length).toFixed(3)
        )
      : null;

  const timestampLabel = generatedAt ?? runs[0]?.timestamp ?? "active session";

  const lines: string[] = [
    "# Sarvam's Latest TTS Model — Beta QA & Stress-Test Dossier",
    "",
    `_Generated by **SwarManch** (${timestampLabel})_`,
    "",
    "> Confidentiality note: Exact unreleased model IDs and preview URLs are intentionally omitted; model references use `$SARVAM_BETA_TTS_MODEL`.",
    "",
  ];

  if (executiveSummary && executiveSummary.trim()) {
    lines.push("## Executive Summary (Sarvam 105B Synthesis)", "");
    lines.push(sanitizeTextForNda(executiveSummary.trim()), "");
  }

  lines.push(
    "## Snapshot Metrics",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Total Test Runs | ${total} |`,
    `| Expected Outcome Met | ${passed} / ${total} |`,
    `| API Warnings Logged | ${warningsCount} |`,
    `| Tag-Leak Detections (Saaras v4) | ${tagLeakRuns.length} |`,
    `| Avg Beta TTS Latency | ${avgBetaLatency !== null ? `${avgBetaLatency} ms` : "N/A"} |`,
    `| Avg Closed-Loop WER (Saaras v4) | ${avgWer !== null ? `${(avgWer * 100).toFixed(1)}%` : "N/A"} |`,
    ""
  );

  // Per-tag matrix
  const tagMap = new Map<
    string,
    { runs: number; ok: number; warnings: number; leaks: number; werSum: number; werN: number }
  >();
  for (const r of runs) {
    for (const tag of r.tagsTested) {
      const cur = tagMap.get(tag) ?? {
        runs: 0,
        ok: 0,
        warnings: 0,
        leaks: 0,
        werSum: 0,
        werN: 0,
      };
      cur.runs++;
      if (r.ok) cur.ok++;
      cur.warnings += r.warnings.length;
      if ((r.qa?.tagLeaks.length ?? 0) > 0) cur.leaks++;
      if (r.qa) {
        cur.werSum += r.qa.wer;
        cur.werN++;
      }
      tagMap.set(tag, cur);
    }
  }

  if (tagMap.size > 0) {
    lines.push(
      "## Expressive Tag Reliability Matrix",
      "",
      "| Tag | Runs | HTTP OK | Warnings | Tag Leaks | Avg WER |",
      "| --- | ---: | ---: | ---: | ---: | ---: |"
    );
    for (const [tag, stat] of Array.from(tagMap.entries()).sort()) {
      const avg = stat.werN > 0 ? `${((stat.werSum / stat.werN) * 100).toFixed(1)}%` : "—";
      lines.push(
        `| \`${sanitizeTextForNda(tag)}\` | ${stat.runs} | ${stat.ok} | ${stat.warnings} | ${stat.leaks} | ${avg} |`
      );
    }
    lines.push("");
  }

  // Per-language matrix
  const langMap = new Map<
    string,
    { runs: number; ok: number; latencySum: number; werSum: number; werN: number }
  >();
  for (const r of runs) {
    const cur = langMap.get(r.languageCode) ?? {
      runs: 0,
      ok: 0,
      latencySum: 0,
      werSum: 0,
      werN: 0,
    };
    cur.runs++;
    if (r.ok) cur.ok++;
    cur.latencySum += r.latencyMs;
    if (r.qa) {
      cur.werSum += r.qa.wer;
      cur.werN++;
    }
    langMap.set(r.languageCode, cur);
  }

  if (langMap.size > 0) {
    lines.push(
      "## Language Coverage Breakdown",
      "",
      "| Language | Runs | HTTP OK | Avg Latency | Avg WER |",
      "| --- | ---: | ---: | ---: | ---: |"
    );
    for (const [lang, stat] of Array.from(langMap.entries()).sort()) {
      const avgLat = Math.round(stat.latencySum / stat.runs);
      const avg = stat.werN > 0 ? `${((stat.werSum / stat.werN) * 100).toFixed(1)}%` : "—";
      lines.push(`| \`${lang}\` | ${stat.runs} | ${stat.ok} | ${avgLat} ms | ${avg} |`);
    }
    lines.push("");
  }

  // Reproducible Issue Cards
  const issues = runs.filter(
    (r) =>
      (!r.ok && !r.expectError) ||
      r.warnings.length > 0 ||
      (r.qa?.tagLeaks.length ?? 0) > 0 ||
      (r.qa?.prism && r.qa.prism.publishReadyProb < 0.7) ||
      (r.expectError && r.ok)
  );

  lines.push("## Reproducible Findings & Edge Cases", "");
  if (issues.length === 0) {
    lines.push(
      "No unexpected failures, API warnings, or tag leaks were captured in the current session.",
      ""
    );
  } else {
    for (const issue of issues.slice(0, 25)) {
      const payload = JSON.stringify(
        {
          text: issue.expectedText,
          language_code: issue.languageCode,
          model:
            issue.targetModel === "beta"
              ? "$SARVAM_BETA_TTS_MODEL"
              : "bulbul:v4-flash",
          speaker: issue.speaker,
          ...(issue.dictId ? { dict_id: issue.dictId } : {}),
        },
        null,
        2
      );
      const endpoint =
        issue.transport === "stream"
          ? "https://api.sarvam.ai/text-to-speech/stream"
          : "https://api.sarvam.ai/text-to-speech";

      lines.push(`### ${sanitizeTextForNda(issue.caseLabel)} (\`${issue.languageCode}\` · \`${issue.speaker}\`)`);
      lines.push(
        `- **Status:** HTTP \`${issue.httpStatus}\` (${issue.expectError ? "negative test" : issue.ok ? "ok with flags" : "failure"})`
      );
      lines.push(`- **Request ID:** \`${issue.requestId ?? "n/a"}\``);
      lines.push(
        `- **Latency:** ${issue.latencyMs} ms${issue.ttfbMs !== undefined ? ` (TTFB: ${issue.ttfbMs} ms)` : ""}`
      );
      if (issue.warnings.length > 0) {
        lines.push(`- **Warnings:** ${sanitizeTextForNda(issue.warnings.join(" | "))}`);
      }
      if (issue.error) {
        lines.push(`- **Error:** ${sanitizeTextForNda(issue.error)}`);
      }
      if (issue.qa) {
        lines.push(
          `- **Saaras v4 WER:** ${(issue.qa.wer * 100).toFixed(1)}% | **Tag leaks:** ${
            issue.qa.tagLeaks.length > 0 ? issue.qa.tagLeaks.join(", ") : "none"
          }`
        );
        if (issue.qa.prism) {
          lines.push(
            `- **Sarvam Prism:** category=\`${issue.qa.prism.failureCategory}\`, publish_ready=${(
              issue.qa.prism.publishReadyProb * 100
            ).toFixed(1)}%, score=${issue.qa.prism.performanceScore.toFixed(2)}/4`
          );
        }
      }
      lines.push("", "```bash");
      lines.push(`curl -X POST ${endpoint} \\`);
      lines.push(`  -H "api-subscription-key: $SARVAM_API_KEY" \\`);
      lines.push(`  -H "Content-Type: application/json" \\`);
      lines.push(`  -d '${sanitizeTextForNda(payload).replace(/'/g, `'\\''`)}'`);
      lines.push("```", "");
    }
  }

  return sanitizeTextForNda(lines.join("\n"));
}
