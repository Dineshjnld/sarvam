import type { SessionSettings } from "@/lib/types";

export function buildSarvamHeaders(
  settings: SessionSettings,
  includeJson = true
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers["Content-Type"] = "application/json";
  if (settings.apiKey.trim()) {
    headers["x-sarvam-api-key"] = settings.apiKey.trim();
  }
  if (settings.betaModelId.trim()) {
    headers["x-sarvam-beta-model"] = settings.betaModelId.trim();
  }
  return headers;
}
