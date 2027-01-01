# Project Tor server

Node 22 + Fastify + SQLite. Provides accounts, project sync, LLM proxy, local model management,
integrations, the personal server (host mode) used by the desktop app, sandbox, planner,
replays, speech, and updates.

## Local run

```bash
cd server
npm install
cp .env.example .env    # set MINIMAX_API_KEY and SESSION_SECRET
npm start               # http://127.0.0.1:8787
```

Health check: `curl http://127.0.0.1:8787/api/health` → `{"ok":true,"ai":true}`

## Features

- **Auth and projects** — email/password accounts, project documents with revision conflict
  detection (`409` + server document), cloud files (`cloud_files`, BLOB, per-user isolation).
- **AI models** — proxy for MiniMax, free Pollinations fallback, provider key storage, and local
  models through Ollama, LM Studio, or llama.cpp (`localModel.ts`, curated catalog, GGUF install).
  Hugging Face browsing is proxied by `/api/local/hf/search`, `/api/local/hf/files`, and
  `/api/local/hf/install`, so any public GGUF repository can be searched and installed.
- **Agent tooling** — workspace tools (`dev`), GitHub, browser/web search, computer control,
  sandbox, planner and scheduler, action replays (`replays.ts`), and the MCP bridge WebSocket.
- **Integrations** — Telegram (real GramJS client `telegramGram.ts`, calls via the shared
  NTgCalls module in `telegramCalls.ts`, fake adapter for tests), GitHub, hosting over SSH/SFTP,
  ISPmanager and Hoster.by, Cloudflare, Meta/Threads, Instagram, VK, TikTok, Google, Yandex.
- **Personal server (host mode)** — the desktop sidecar runs with `PANEL_HOST_MODE=1`, serves
  the built frontend, exposes `/api/host/*` (state, session, SSH tunnel, UPnP port mapping,
  remote access, project sync), and publishes the computer's P2P id and direct address for the
  account device list. Access from other devices stays closed until remote access is enabled.
- **Speech** — TTS and STT (`tts.ts`, `stt.ts`, `voiceOgg.ts`) for mini-chat voice calls.
- **Updates** — `update.ts` serves `update.json` and release metadata for in-app updates.

## Model providers

- **MiniMax** — primary provider; requires `MINIMAX_API_KEY` and account balance.
- **Pollinations** — free models without a key (`gpt-oss`, `gpt-oss-20b`, `openai-fast`),
  OpenAI-compatible endpoint `text.pollinations.ai/openai`. Free tier allows one reply per
  45 seconds per network, and the backend sometimes returns 400 "Invalid model or alias".
  Images from `image.pollinations.ai` work reliably and free of charge.
- If MiniMax is unavailable (missing key or empty balance), the server automatically falls back
  to Pollinations and marks the reply in chat.
- **Local models** — the user's own machine can run models via Ollama, LM Studio, or llama.cpp;
  routing uses the `local/*` prefix and keeps data on the device.

## MiniMax API notes (verified 2026-12-22)

- The model list is fetched automatically: `GET api.minimax.io/v1/models` populates the chat
  picker with the real available models (MiniMax-M4, MiniMax-M4-Highspeed, MiniMax-M3.1-Flash,
  MiniMax-M3, MiniMax-M2.7, MiniMax-M2.5, MiniMax-M2.1, DeepSeek-Flash).
- `MiniMax-M2` is not available in chat (code 2069); the default is `MiniMax-M3.1-Flash`.
- Errors arrive **inside the SSE stream** (`base_resp.status_code`), not as HTTP codes:
  1008 — insufficient balance, 1002 — model unavailable for the key, 2013 — invalid key,
  2069 — model no longer exists. The server translates them into readable messages.
- Accounts without balance cannot use chat or images (1008) — top up the account.

## Environment variables

| Variable | Purpose |
|---|---|
| `PORT` / `HOST` | listen address (default `8787` / `0.0.0.0`) |
| `SESSION_SECRET` | token signing secret — replace in production |
| `PANEL_DB` | SQLite database path |
| `MINIMAX_API_KEY` | MiniMax key; stored only here and never sent to the browser |
| `MINIMAX_BASE_URL` | MiniMax API base (default `https://api.minimax.io/v1`) |
| `MINIMAX_MODELS` | chat model list (comma-separated) |
| `MINIMAX_CHAT_MODEL` / `MINIMAX_IMAGE_MODEL` | default chat and image models |
| `POLLINATIONS_MODELS` | free fallback models |
| `PANEL_ALLOWED_ORIGINS` | comma-separated CORS origins |
| `PANEL_FILES_LIMIT` | cloud storage limit per account (default 250 MB) |
| `GH_TOKEN` / `GITHUB_TOKEN` | GitHub token for the GitHub integration |
| `PANEL_HOST_MODE` / `PANEL_STATIC_DIR` | personal server mode and frontend directory (set by the desktop sidecar) |

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`
- `GET|POST /api/projects`, `GET|PUT|DELETE /api/projects/:id` — `PUT` accepts
  `{doc, baseRev}` and returns `409` with the server document on conflict.
- `POST /api/ai/chat` — SSE proxy to the model provider. Body: `{messages, model?, subagents?}`.
  Events: `{agent:"Designer", delta:"..."}` per sub-agent stream, final
  `{done:true, ops:[...]}` with merged document operations. With `subagents > 1` the server
  runs N parallel requests with different roles (Designer, Copywriter, Engineer, Critic, Art
  Director) and merges the operations.
- `GET /api/ai/models` — available models for the chat picker.
- `GET /api/ai/fetch?url=...` — fetch a page and return plain text (for "Import from browser").
  Local addresses and non-HTTP schemes are rejected.
- `POST /api/ai/image` — image generation, returns `{url}`.
- `GET /api/files`, `GET /api/files/:id`, `PUT /api/files/:id`, `DELETE /api/files/:id` —
  cloud files.
- `/api/local/*` — local model catalog, install, and status (owner only on a personal server).
- `/api/host/*` — personal server state, session, remote access, SSH tunnel, UPnP, and project
  sync (control routes require localhost or the owner token).
- `WS /bridge?role=app|agent&token=...` — MCP bridge bus.

## MCP bridge

In the app: the project tab → "Token for MCP bridge" (Copy button). On the agent side:

```bash
PANEL_SERVER=http://127.0.0.1:8787 PANEL_TOKEN=<token> node packages/mcp-bridge/bin/panel-mcp.mjs
```

Tools: `read_doc`, `list_nodes`, `create_node`, `update_node`, `delete_node`,
`export_html`, `export_svg`.

## Deploy (VPS)

```bash
git clone <repository> && cd panel
npm install && npm run build -w @panel/web
cd server && npm install && cp .env.example .env && nano .env
npx pm2 start "npx tsx src/index.ts" --name panel
```

Put an HTTPS proxy in front (Caddy or nginx). The server also serves the built web app from
`../apps/web/dist`, so one VPS can host both the site and the API.
