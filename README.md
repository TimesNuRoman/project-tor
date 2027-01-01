# Project Tor

**An AI agent that lives on your computer** — a vector design editor plus an autonomous
assistant available as a Windows desktop app, a web app, and an Android client. The agent
does not draw pictures: it edits the document itself by returning node operations, so the
result stays vector, editable, and undoable.

- Web app: <https://panel-editor.space.mcode.io>
- Landing page and web version: <https://projecttor.sparkfly.org> · <https://projecttor.sparkfly.org/app/>
- Downloads (Windows installer and Android APK): [Releases](https://github.com/TimesNuRoman/project-tor/releases)

---

## What it can do

- **Canvas and layers** — vector shapes, text, images, curves, grid, guides, snapping,
  auto-layout, undo/redo history, export to HTML / SVG / JSON and back to `.design` / `.pen`.
- **AI agent** — understands a request, inspects the document, and edits it with node
  operations (`add_node`, `update_node`, `delete_node`, `move_node`, `reorder`, `set_text`,
  `set_style`, `add_image`). Works in the main chat, in the **mini chat** (a separate window
  above all apps), and in **voice calls**: speech-to-text, spoken replies, and Telegram calls.
- **Agent tools** — file system and git in the workspace (`dev`), GitHub (`github`), live pages
  and saved projects (`show` / `live`), question cards (`ask`), batched calls (`batch`),
  browser and web search, screen/computer control, terminal, installed-app search.
- **Models** — bring your own keys for cloud providers (OpenAI, Anthropic, Google, DeepSeek,
  Cloudflare, MiniMax) and run local models via Ollama, LM Studio, or llama.cpp. The local
  model screen includes a curated catalog of 44 GGUF models (chat, reasoning and tool calling
  marked per model, with a filter for models fully compatible with the mini chat) plus a
  Hugging Face browser (search, GGUF file list with sizes and quantization, one-click install).
  Streaming is cached with Cloudflare session affinity.
- **Account and devices** — sign in with GitHub or Google; profile name and photo can be edited
  and are stored with the account. Every signed-in device (computer, phone, browser) appears in
  one synchronized device list; a computer with remote access enabled can be connected in one
  click over P2P WebRTC (with TURN relay and a direct tunnel/UPnP fallback).
- **Projects and cloud sync** — projects, agent approaches, and templates sync across devices
  through the account; local projects keep working offline.
- **Integrations** — GitHub, Telegram (your own account: chats, messages, search, sending,
  calls), hosting over SSH/SFTP, ISPmanager and Hoster.by APIs, Cloudflare DNS/SSL/cache,
  Instagram/Threads/Meta, VK, TikTok, Gmail/Yandex mail and calendar.
- **Memory and scheduling** — notes, vMemory, agent forum, calendar and tasks, scheduled jobs
  (once / daily / interval), replays of typical desktop actions, project map and tags.
- **Storage** — project files and cloud files per account.
- **Background error collection** — failures of tools, models, and the local engine are collected in the
  background, grouped by cause, and turned into a bug report (copy, download as `.md`, or send as a GitHub issue)
  in **Settings → Errors & reports**.
- **Updates from GitHub** — in-app update banner and one-click install.
- **Desktop and mobile shells** — Tauri 2 on Windows, Android client that connects to the
  computer through the same account (no QR codes or one-time codes needed).

---

## Repository layout

| Package | What it is |
|---|---|
| `packages/core` | Pure-TS core: `.design` / `.pen` document model, geometry, operations, history, export, plugins, auto-layout, font generator. Tests with Vitest |
| `packages/mcp-bridge` | `panel-mcp` CLI — stdio MCP server that edits the open document over WebSocket using the same operation contract as the agent |
| `apps/web` | React 19 + Vite + Zustand: canvas, layers, inspector, agent chat, mini chat, voice, settings, account window, integrations, brandbook, forum, storage, dev screen, mobile layout |
| `apps/desktop` | Tauri 2 (Rust): window, tray, global mini-chat hotkey, separate mini-chat window, Node sidecar with the embedded server; also builds the Android APK |
| `server` | Node 22 + Fastify + SQLite: auth, projects, LLM proxy, local models, integrations, personal server (host mode), sandbox, planner, replays, TTS/STT, updates |
| `landing` | Cloudflare Pages landing page and Functions: account API, profile photos, device registry, releases, downloads, Meta/Threads/Instagram OAuth |
| `scripts` | Build and release helpers (installer collection, `update.json`, staging the web app for the landing) |
| `tools` | Playwright checks for the live UI and server |
| `deploy` | `panel.service` systemd unit for a VPS server |
| `docs` | Specs and release notes (`docs/RELEASE.md`, `docs/superpowers/specs`) |

### Server modules (`server/src`)

`ai` · `aiKeys` · `apps` · `auth` · `bridge` · `bridges` · `cloudflare` · `computer` ·
`drive` · `forum` · `github` · `google` · `gpu` · `host` · `hosting` · `ig*` · `insta` ·
`localModel` · `matte` · `planner` · `replays` · `sandbox` · `sshtunnel` · `stt` ·
`telegram` / `telegramGram` / `telegramCalls` / `telegramFake` · `threadsMeta` · `tiktok` ·
`tts` · `update` · `upnp` · `voiceOgg` · `webSearch` · `winHelper` · `workspace` · `yandex`

---

## Quick start

```bash
npm install
npm run build -w @panel/web      # build the web app
npm run dev   -w @panel/web      # dev server on :5183
```

Server standalone:

```bash
cd server
npm install
cp .env.example .env             # set MINIMAX_API_KEY and SESSION_SECRET
npm start                        # API on :8787
curl http://127.0.0.1:8787/api/health
```

Type checks and tests:

```bash
npm run typecheck
npm test
```

### Desktop

```bash
cd apps/desktop
npm install
npm run icons      # icons from favicon.svg
npm run server     # bundle server → src-tauri/resources/server
npm run sidecar    # Node binary next to the app
npm run build      # installer for the current OS (Windows: build:win)
```

More details — [`apps/desktop/README.md`](apps/desktop/README.md).

---

## Server environment variables

| Variable | Purpose |
|---|---|
| `PORT` / `HOST` | listen address (default `8787` / `0.0.0.0`) |
| `SESSION_SECRET` | token signing secret — replace in production |
| `PANEL_DB` | SQLite database path |
| `MINIMAX_API_KEY` | MiniMax API key; stays on the server and never reaches the browser |
| `MINIMAX_BASE_URL` | API base URL (default `https://api.minimax.io/v1`) |
| `MINIMAX_MODELS` | comma-separated chat model list (the server also refreshes it from the API) |
| `MINIMAX_CHAT_MODEL` / `MINIMAX_IMAGE_MODEL` | default chat and image models |
| `POLLINATIONS_MODELS` | free fallback models (used when MiniMax is not configured) |
| `PANEL_ALLOWED_ORIGINS` | comma-separated CORS origins (`*` allows any) |
| `PANEL_FILES_LIMIT` | cloud storage limit per account (default 250 MB) |
| `GH_TOKEN` / `GITHUB_TOKEN` | GitHub token for the GitHub integration and repository tools |
| `PANEL_HOST_MODE` / `PANEL_STATIC_DIR` | personal server mode on the desktop sidecar (set automatically) |

The built-in model provider is MiniMax; if the key is missing or the balance is empty, the
server falls back to free Pollinations models and marks the reply in chat. Details and API
quirks — [`server/README.md`](server/README.md).

---

## Cloud files

- API: `GET /api/files`, `GET /api/files/:id`, `PUT /api/files/:id` (JSON with base64 in `data`,
  up to 40 MB per file), `DELETE /api/files/:id`.
- Storage: `cloud_files` table (SQLite, BLOB), isolated per user.
- Client: `apps/web/src/lib/cloudFiles.ts`.

## Personal server, account devices, and phones

The desktop sidecar listens on all interfaces (`HOST=0.0.0.0`), serves the built frontend, and
enables host mode. Access from other devices is closed until **Settings → App → Remote access**
is turned on: the computer then publishes its P2P id and direct internet address (SSH tunnel,
UPnP, or the quick tunnel) to the account device registry (`/api/account/devices`), and other
devices signed in to the same account see it in the synchronized list and connect in one click.

Connections prefer P2P WebRTC (PeerJS with STUN/TURN and retries) and automatically fall back
to the computer's direct HTTPS address if P2P signaling is unavailable. Projects on the
computer (`lp_*` in IndexedDB) sync with the copy on the server, deletions use tombstones so
a project does not come back from the PC, and local models (`/api/local/*`) are available only
to the owner. Account profile names and uploaded photos live in Cloudflare KV, and manual
pairing codes/QR flows are no longer required.

---

## Versioning and releases

- App version: **0.1.0** (`package.json`).
- The [Release](.github/workflows/release.yml) workflow builds the Windows installer, stages
  the web app into `landing/app` for the web version, deploys the landing and account
  functions to Cloudflare Pages, and builds the signed Android APK.
- Each release is tagged `v0.1.0-<build>` (for example `v0.1.0-myd879s8`) and ships:
  `project-tor-setup-0.1.0-<build>-x64.exe` and `project-tor-android-<build>.apk`.
- `update.json` on `https://panel-editor.space.mcode.io` always points to the latest installer;
  the landing `/api/latest` and `/api/releases` endpoints read GitHub Releases directly.
- Changelog and downloads: [Releases](https://github.com/TimesNuRoman/project-tor/releases).

---

## Documentation

- [`landing/README.md`](landing/README.md) — landing page, Cloudflare Pages Functions, account API
- [`server/README.md`](server/README.md) — server, models, environment, API
- [`apps/desktop/README.md`](apps/desktop/README.md) — desktop build, personal server, remote access
- `docs/RELEASE.md` — release process notes
- `docs/superpowers/specs/` — core editor, plugins (CMS, photo, content, generation), animation, brandbook, composition
