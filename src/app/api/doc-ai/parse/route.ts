import { NextResponse } from "next/server";
import { parseDocumentWithDocAi, pollDocAiJob } from "@/lib/sarvam/client";
import {
  createAccessDeniedResponse,
  guardServerApiAccess,
} from "@/lib/sarvam/access-guard";
import { resolveSarvamConfig } from "@/lib/sarvam/config";
import { isValidLanguageCode } from "@/lib/sarvam/languages";

export const maxDuration = 60;

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "doc-ai");
  if (!guard.allowed) return createAccessDeniedResponse(guard);
  const url = new URL(req.url);
  const jobId = url.searchParams.get("jobId")?.trim() || "";
  if (!jobId) {
    return NextResponse.json({ error: "jobId query parameter is required." }, { status: 400 });
  }

  try {
    const res = await pollDocAiJob(config.apiKey, jobId);
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to poll Document AI job status.",
      },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  if (!config.apiKey) {
    return NextResponse.json(
      { error: "Missing SARVAM_API_KEY. Configure it in .env.local or Settings." },
      { status: 401 }
    );
  }
  const guard = guardServerApiAccess(req, config, "doc-ai");
  if (!guard.allowed) return createAccessDeniedResponse(guard);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400 }
    );
  }

  const file = form.get("file");
  if (!file || typeof (file as Blob).arrayBuffer !== "function") {
    return NextResponse.json(
      { error: "Document file field 'file' is required (PDF, PNG, JPG)." },
      { status: 400 }
    );
  }

  const blob = file as File;
  const rawLang = String(form.get("languageCode") ?? "hi-IN");
  const languageCode = isValidLanguageCode(rawLang) ? rawLang : "hi-IN";

  try {
    const buffer = Buffer.from(await blob.arrayBuffer());
    const result = await parseDocumentWithDocAi({
      apiKey: config.apiKey,
      fileBuffer: buffer,
      filename: blob.name || "document.pdf",
      mimeType: blob.type || "application/pdf",
      languageCode,
      maxWaitMs: 42_000,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Document AI Parse failed.",
      },
      { status: 502 }
    );
  }
}
