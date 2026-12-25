import { NextResponse } from "next/server";
import { analyzeWavBuffer, stitchWavBuffers } from "@/lib/audio/wav";

export const maxDuration = 60;

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawClips = Array.isArray(body.clips) ? body.clips : [];
  if (rawClips.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one WAV clip to stitch." },
      { status: 400 }
    );
  }

  try {
    const clips = rawClips.map((c) => {
      const obj = c as Record<string, unknown>;
      const audioBase64 =
        typeof obj.audioBase64 === "string" ? obj.audioBase64 : "";
      const pauseAfterMs =
        typeof obj.pauseAfterMs === "number" ? obj.pauseAfterMs : 350;
      return {
        buffer: Buffer.from(audioBase64, "base64"),
        pauseAfterMs,
      };
    });

    const stitched = stitchWavBuffers(clips, 350);
    const acousticMetrics = analyzeWavBuffer(stitched.buffer);

    return NextResponse.json({
      audioBase64: stitched.buffer.toString("base64"),
      mimeType: "audio/wav",
      durationSec: stitched.durationSec,
      sampleRate: stitched.sampleRate,
      acousticMetrics,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to stitch WAV clips.",
      },
      { status: 400 }
    );
  }
}
