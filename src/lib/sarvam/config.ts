export interface ResolvedSarvamConfig {
  apiKey: string;
  usingServerKey: boolean;
  betaModelId: string;
  flashModelId: string;
}

export function resolveSarvamConfig(headers?: Headers): ResolvedSarvamConfig {
  const headerKey = headers?.get("x-sarvam-api-key")?.trim() ?? "";
  const headerBeta = headers?.get("x-sarvam-beta-model")?.trim() ?? "";

  const apiKey = headerKey || process.env.SARVAM_API_KEY?.trim() || "";
  const usingServerKey = headerKey.length === 0 && apiKey.length > 0;
  const rawEnvBeta = process.env.SARVAM_BETA_TTS_MODEL?.trim() || "";
  const envBeta =
    rawEnvBeta === "your-early-access-tts-model-id" ? "" : rawEnvBeta;

  const betaModelId = headerBeta || envBeta;
  const flashModelId =
    process.env.SARVAM_FLASH_TTS_MODEL?.trim() || "bulbul:v4-flash";

  return { apiKey, usingServerKey, betaModelId, flashModelId };
}

export function isConfigConfigured(config: ResolvedSarvamConfig): {
  hasApiKey: boolean;
  hasBetaModel: boolean;
} {
  return {
    hasApiKey: config.apiKey.length > 0,
    hasBetaModel: config.betaModelId.length > 0,
  };
}
