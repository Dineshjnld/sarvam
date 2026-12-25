<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Sarvam AI

Before writing or changing code that calls Sarvam AI, read
https://docs.sarvam.ai/api/developer-tools/build-with-ai.md and follow its
"Instructions for AI agents".
Look up every endpoint, parameter and model ID in the docs (append `.md` to a
page URL) instead of relying on memory.
Use the official `sarvamai` SDK (`1.1.27-alpha.1` for early-access TTS types) and read
keys from `SARVAM_API_KEY`.

### Confidentiality Notice (Track 9 Beta Testers)
Refer to the unreleased early-access TTS model solely as **"Sarvam's latest TTS model"**
in UI copy, comments, commits, README, and exported feedback dossiers. Never hardcode or
commit the unreleased model ID string or preview documentation URLs. Read it exclusively
from `process.env.SARVAM_BETA_TTS_MODEL` (or an explicit session request header).
