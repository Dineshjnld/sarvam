import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = `${url.protocol}//${url.host}`;

  return NextResponse.json({
    openapi: "3.1.0",
    info: {
      title: "SwarManch — Sarvam Cowork Custom API",
      version: "1.0.0",
      description:
        "Attach SwarManch to Sarvam Cowork as a Custom API or Remote MCP Connector to lint expressive scripts, synthesize takes on Sarvam's latest TTS model, and run closed-loop QA.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/health": {
        get: {
          summary: "Check SwarManch API & model configuration status",
          responses: { "200": { description: "Configuration flags" } },
        },
      },
      "/api/tts": {
        post: {
          summary:
            "Synthesize 1–3 takes on Sarvam's latest TTS model or Bulbul v4 Flash with acoustic WAV telemetry",
          responses: { "200": { description: "Synthesized takes" } },
        },
      },
      "/api/qa/verify": {
        post: {
          summary:
            "Run closed-loop Saaras v4 verbatim STT, EmbeddingGemma 2 similarity, and Sarvam Prism verdict scoring",
          responses: { "200": { description: "QA report" } },
        },
      },
      "/api/cowork/mcp": {
        post: {
          summary: "Streamable HTTP MCP JSON-RPC 2.0 endpoint for Cowork agents",
          responses: { "200": { description: "JSON-RPC response" } },
        },
      },
    },
  });
}
