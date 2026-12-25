# SwarManch — Expressive Audio Studio & Beta QA Lab

**Built for the Sarvam Year-End Hackathon · Track 9 (Beta Testers)**

SwarManch combines a creative multi-character Indian audio drama director with an automated closed-loop QA and stress-testing lab built for **Sarvam's latest TTS model** — integrating **all 11 Sarvam AI products** across **11 languages** (English + 10 Indian languages) in a single Next.js (TypeScript, Vanilla CSS) application.

> **Confidentiality note:** Per the Track 9 Beta Testers guidelines, unreleased early-access model IDs and preview documentation links are never hardcoded or committed. The beta model ID is read exclusively from `process.env.SARVAM_BETA_TTS_MODEL` (or an optional session-only override header in **Settings**).

---

## All 11 Sarvam AI Products Integrated

| # | Sarvam Product | Role in SwarManch | API Route / SDK |
| - | -------------- | ----------------- | --------------- |
| 1 | **Sarvam 105B** | Multi-character dramatic scene writer + executive beta feedback synthesis | `POST /api/script/generate`, `POST /api/feedback/summarize` (`sarvam-105b`) |
| 2 | **Token Factory** | Open-weight writer model picker (`glm5.3-flash`, `gemma4`, `deepseekv4.1-flash-1214`, `qwen38-27b`) + `embeddinggemma-2` semantic cosine similarity QA | `POST /api/script/generate`, `POST /api/qa/verify` (`/v2/chat/completions`, `/v2/embeddings`) |
| 3 | **Sarvam Prism** | Calibrated System-1 decision scoring (`publish_ready`, `tag_leak_detected`, `failure_category`, `performance_quality`) | `POST /api/qa/verify` (`client.decisions.create`, `sarvam-prism`) |
| 4 | **Saaras v4** | Voice brief transcription + closed-loop verbatim STT verification with word-level timestamps synced to playback | `POST /api/stt`, `POST /api/qa/verify` (`saaras:v4`) |
| 5 | **Bulbul** | Expressive drama synthesis & stress-testing on **Sarvam's latest TTS model** (REST + HTTP Stream + 1–3 takes + `dict_id`) with A/B baseline vs `bulbul:v4-flash` | `POST /api/tts`, `POST /api/tts/stitch`, `POST /api/pronunciation` |
| 6 | **Dictate** | Clean director dictation with custom vocabulary (`style`, `vocabulary`) & side-by-side raw vs cleaned comparison (`od-IN` → `or-IN` mapped automatically) | `POST /api/dictate` (`POST /v2/dictate`, no trailing slash) |
| 7 | **Mayura / Sarvam Translate** | 1-click 11-language scene localization preserving inline English emotion & sound tags (`mayura:v1` colloquial/code-mix & `sarvam-translate:v1` formal) | `POST /api/script/localize` (`client.text.translate`) |
| 8 | **Document AI (Sarvam Vision)** | Upload a PDF or story page image → async Parse job → unzips Markdown via `fflate` straight into the scene brief | `POST/GET /api/doc-ai/parse` (`/doc-ai/v1/job/parse`) |
| 9 | **Voice Agents** | Live rehearsal sandbox (`saaras:v4` → `sarvam-105b-conversations` → `bulbul:v4-flash`), Managed Voice Agents Web SDK connector (`@sarvam/voice-agents-sdk/browser`), and Tests API JSON suite exporter | `POST /api/voice-agent/turn` |
| 10 | **Content Studio** | Instant Voice Cloning (list/create/cross-lingual synthesis) + AI audio watermark detection (`verdict`, `analysed_seconds`) | `GET/POST /api/content-studio/voices`, `POST /api/content-studio/clone`, `POST /api/content-studio/watermark` |
| 11 | **Cowork (Managed Agents)** | List/create Cowork Beta QA agents (`Authorization: Bearer` + `X-Panja-Origin: managed_agents`), plus live **Remote MCP Server** (JSON-RPC 2.0) & **OpenAPI 3.1 spec** | `GET/POST /api/cowork/agents`, `GET/POST /api/cowork/mcp`, `GET /api/cowork/openapi.json` |

---

## Core Workflows

1. **Director Studio** — Load 6 multilingual showcase scenes or 11-language quick lines, draft scenes via text/Saaras/Dictate/Document AI, localize via Mayura/Sarvam Translate, edit beats with the 12-tag toolbar + real-time linter + auto-chunker (≤480 chars carrying open emotion tags), generate 1–3 takes (REST/Stream), A/B compare vs Bulbul v4 Flash, run closed-loop QA (Saaras v4 + EmbeddingGemma-2 + Sarvam Prism), and stitch a downloadable master WAV.
2. **Torture Lab** — Run 6 automated beta suites:
   - All 12 Tags Reliability (8 emotions + 4 sounds)
   - Emotion-Fade Curve (70 → 470 chars RMS half-split fade in dB)
   - Tag Fuzz & Negative Validation (`<happpy>`, `[YAWN]`, `[/LAUGH]`, `<break/>`, tag-only `400`, >500-char `400`, Flash-only voice `400`, inline emotion switch)
   - Pan-India 11-Language Matrix
   - REST vs HTTP Stream TTFB vs Bulbul v4 Flash
   - Script & Date Formatting Audit
3. **Voices & Cloning** — Content Studio Instant Voice Cloning + Watermark Audit, 11-language readiness grid, and 20-genre voice explorer with 1-click emotion auditioning.
4. **Voice Agents & Cowork** — Live character rehearsal turn sandbox, Managed Voice Agents Web SDK connector, Tests API JSON exporter, and live Cowork Remote MCP endpoint (`tools/list`, `swarmanch_lint_script`, `swarmanch_chunk_script`, `swarmanch_list_voices`, `swarmanch_synthesize_and_qa`).
5. **Dictionaries & Dossier** — Upload & A/B test Pronunciation Dictionaries (`dict_id`) and export an NDA-safe Markdown/JSON Beta Feedback Dossier (redacting API keys, preview URLs, and unreleased model names).

---

## 11-Language Support Matrix

| Language | Code (TTS / STT REST / Mayura / DocAI / Clone) | Dictate Code | Script | Beta Routing Note |
| -------- | ---------------------------------------------- | ------------ | ------ | ----------------- |
| English (India) | `en-IN` | `en-IN` | Latin | Native voices |
| Hindi | `hi-IN` | `hi-IN` | Devanagari | Native voices |
| Bengali | `bn-IN` | `bn-IN` | Bengali | Native voices |
| Tamil | `ta-IN` | `ta-IN` | Tamil | Native voices |
| Telugu | `te-IN` | `te-IN` | Telugu | Native voices |
| Gujarati | `gu-IN` | `gu-IN` | Gujarati | Cross-lingual / native |
| Kannada | `kn-IN` | `kn-IN` | Kannada | Native voices |
| Malayalam | `ml-IN` | `ml-IN` | Malayalam | Cross-lingual routing |
| Marathi | `mr-IN` | `mr-IN` | Devanagari | Native voices |
| Punjabi | `pa-IN` | `pa-IN` | Gurmukhi | Native voices |
| Odia | `od-IN` | `or-IN` | Odia | Cross-lingual routing (`od-IN` vs Dictate `or-IN`) |

---

## Local Setup

```bash
# 1. Install dependencies (uses sarvamai@1.1.27-alpha.1)
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill in:
#   SARVAM_API_KEY=<your Indus key>
#   SARVAM_BETA_TTS_MODEL=<your Track 9 early-access model ID>
#   SARVAM_FLASH_TTS_MODEL=bulbul:v4-flash

# 3. Run unit tests, lint, and production build
npm test
npm run lint
npm run build

# 4. Start dev server
npm run dev
```

You can also enter your API key and early-access model ID session-only inside the app's **Settings** dialog (stored only in `sessionStorage`).

---

## Deploying to Vercel

All API routes are configured with `maxDuration = 60` for Vercel Hobby compatibility. Set these encrypted Environment Variables in your Vercel project:

- `SARVAM_API_KEY` — your Sarvam AI API key from Indus
- `SARVAM_BETA_TTS_MODEL` — your Track 9 early-access TTS model ID
- `SARVAM_FLASH_TTS_MODEL` — `bulbul:v4-flash`

Then deploy via Vercel Git integration or CLI:

```bash
vercel --prod
```

---

## Disclosure

Audio clips generated through SwarManch are AI-generated. Always inform listeners when synthesized voices could be mistaken for a real person.
