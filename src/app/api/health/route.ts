import { NextResponse } from "next/server";
import { getDemoPolicySummary } from "@/lib/sarvam/access-guard";
import { isConfigConfigured, resolveSarvamConfig } from "@/lib/sarvam/config";

export async function GET(req: Request) {
  const config = resolveSarvamConfig(req.headers);
  const status = isConfigConfigured(config);
  return NextResponse.json({
    hasServerApiKey: Boolean(process.env.SARVAM_API_KEY?.trim()),
    hasBetaModelConfigured: status.hasBetaModel,
    hasActiveApiKey: status.hasApiKey,
    usingOwnApiKey: !config.usingServerKey && status.hasApiKey,
    flashModel: config.flashModelId,
    demoPolicy: getDemoPolicySummary(req.headers),
  });
}
