import { NextResponse } from "next/server";
import { isConfigConfigured, resolveSarvamConfig } from "@/lib/sarvam/config";

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  const status = isConfigConfigured(config);
  return NextResponse.json({
    hasServerApiKey: Boolean(process.env.SARVAM_API_KEY?.trim()),
    hasBetaModelConfigured: status.hasBetaModel,
    hasActiveApiKey: status.hasApiKey,
    flashModel: config.flashModelId,
  });
}
