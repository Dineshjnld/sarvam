import { NextResponse } from "next/server";
import { computeWordErrorRate, detectTagLeaks } from "@/lib/qa/metrics";
import {
  judgeTakeWithPrism,
  synthesizeTtsRest,
  transcribeWithSaaras,
} from "@/lib/sarvam/client";
import { guardServerApiAccess } from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";
import { VOICE_CATALOG } from "@/lib/sarvam/voices";
import { chunkExpressiveScript } from "@/lib/tts/chunker";
import { lintExpressiveScript } from "@/lib/tts/tag-linter";

export const maxDuration = 60;

const MCP_TOOLS = [
  {
    name: "swarmanch_lint_script",
    description:
      "Validate a script for Sarvam's latest TTS model (500-char ceiling, 12 supported emotion/sound tags, SSML/HTML leaks, whisper fade risk, and date hygiene).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Script text with optional tags" },
        languageCode: {
          type: "string",
          description: "BCP-47 code e.g. en-IN, hi-IN, ta-IN, od-IN",
          default: "en-IN",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "swarmanch_chunk_script",
    description:
      "Split a long expressive script into sentence-aligned chunks under maxChars while carrying open emotion tags across boundaries.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string" },
        maxChars: { type: "number", default: 480 },
      },
      required: ["text"],
    },
  },
  {
    name: "swarmanch_list_voices",
    description:
      "Filter the curated 20-genre expressive voice catalog by category or language hint.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string" },
        locale: { type: "string" },
      },
    },
  },
  {
    name: "swarmanch_synthesize_and_qa",
    description:
      "Generate a take on Sarvam's latest TTS model, run closed-loop Saaras v4 verbatim STT verification, and score production readiness via Sarvam Prism. Never leaks unreleased model IDs.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string" },
        languageCode: { type: "string", default: "en-IN" },
        speaker: { type: "string", default: "aparna_en_companion" },
      },
      required: ["text"],
    },
  },
];

export async function GET() {
  return NextResponse.json({
    name: "swarmanch-mcp",
    version: "1.0.0",
    protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
    description:
      "Remote MCP Connector for Sarvam Cowork — exposes expressive TTS linting, chunking, voice lookup, and closed-loop QA.",
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

export async function POST(req: Request) {
  let rpc: Record<string, unknown>;
  try {
    rpc = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 }
    );
  }

  const id = rpc.id ?? null;
  const method = String(rpc.method ?? "");
  const params = (rpc.params ?? {}) as Record<string, unknown>;

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "swarmanch-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const toolName = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;

    if (toolName === "swarmanch_lint_script") {
      const text = String(args.text ?? "");
      const lang = String(args.languageCode ?? "en-IN");
      const result = lintExpressiveScript(text, lang);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        },
      });
    }

    if (toolName === "swarmanch_chunk_script") {
      const text = String(args.text ?? "");
      const maxChars = Math.max(80, Math.min(500, Number(args.maxChars ?? 480) || 480));
      const chunks = chunkExpressiveScript(text, maxChars);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            { type: "text", text: JSON.stringify({ count: chunks.length, chunks }, null, 2) },
          ],
        },
      });
    }

    if (toolName === "swarmanch_list_voices") {
      const category = String(args.category ?? "").toLowerCase();
      const locale = String(args.locale ?? "").toLowerCase();
      const matches = VOICE_CATALOG.filter(
        (v) =>
          (!category || v.category.toLowerCase().includes(category)) &&
          (!locale || v.localeHint.toLowerCase().includes(locale))
      );
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(matches, null, 2) }],
        },
      });
    }

    if (toolName === "swarmanch_synthesize_and_qa") {
      const config = resolveSarvamConfig(req.headers);
      if (!config.apiKey || !config.betaModelId) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: "Server missing SARVAM_API_KEY or SARVAM_BETA_TTS_MODEL.",
              },
            ],
          },
        });
      }
      const guard = guardServerApiAccess(req, config, "cowork-mcp-synth");
      if (!guard.allowed) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: guard.error }],
          },
        });
      }

      const text = String(args.text ?? "");
      const rawLang = String(args.languageCode ?? "en-IN");
      const languageCode = isValidLanguageCode(rawLang) ? rawLang : "en-IN";
      const speaker = String(args.speaker ?? "aparna_en_companion");

      const tts = await synthesizeTtsRest({
        apiKey: config.apiKey,
        model: config.betaModelId,
        targetModel: "beta",
        text,
        languageCode,
        speaker,
        outputAudioCodec: "wav",
        takeIndex: 1,
      });

      let qaSummary: Record<string, unknown> | null = null;
      if (tts.ok && tts.audioBase64) {
        const stt = await transcribeWithSaaras({
          apiKey: config.apiKey,
          audioBuffer: Buffer.from(tts.audioBase64, "base64"),
          filename: "mcp-take.wav",
          mimeType: "audio/wav",
          languageCode,
          mode: "verbatim",
          withWordTimestamps: false,
        });
        const wer = computeWordErrorRate(text, stt.transcript);
        const tagLeaks = detectTagLeaks(text, stt.transcript);
        const prism = await judgeTakeWithPrism({
          apiKey: config.apiKey,
          state: {
            expected_script_with_tags: text,
            saaras_verbatim_transcript: stt.transcript,
            word_error_rate: wer.wer,
            detected_tag_leaks: tagLeaks,
            api_warnings: tts.warnings,
            acoustic_metrics: tts.acousticMetrics,
          },
        });
        qaSummary = {
          transcript: stt.transcript,
          wer: wer.wer,
          tagLeaks,
          prism,
        };
      }

      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  model: "Sarvam's latest TTS model",
                  ok: tts.ok,
                  httpStatus: tts.httpStatus,
                  requestId: tts.requestId,
                  warnings: tts.warnings,
                  latencyMs: tts.latencyMs,
                  acousticMetrics: tts.acousticMetrics,
                  qa: qaSummary,
                  error: tts.error,
                },
                null,
                2
              ),
            },
          ],
        },
      });
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method: ${method}` } },
    { status: 404 }
  );
}
