# Project Tor desktop (Tauri 2)

A window with the same editor as the web app, plus a local server inside the application
(a Node sidecar). Data lives in the application data folder: `panel.db` and `session.secret`.

## How it works

- `src-tauri/` — Tauri 2 shell (Rust): window, sidecar start/stop, `server_info` command,
  tray icon and menu (open editor, mini chat, autostart, quit), autostart at login
  (`tauri-plugin-autostart`, starts with `--tray`), global mini-chat hotkey
  (`tauri-plugin-global-shortcut`, default `Ctrl+Shift+Space`, configurable in settings), and a
  separate `mini` window (`index.html#/mini`, always on top, frameless). Closing the window hides
  it to tray; quitting happens only from the tray menu.
- `resources/server/entry.mjs` + `server.mjs` — the server bundled into one file (esbuild from
  `server/src`); `better-sqlite3` is replaced with the built-in `node:sqlite`
  (`server-shim/sqlite.cjs`), so the sidecar has no native modules.
- `binaries/panel-server-<triple>` — the Node binary that Tauri places next to the app.
- Frontend — the built `apps/web/dist`; on startup the window asks `server_info` and stores the
  server address in `panel.serverUrl`.

## Build

Node 22 and Rust (rustup) are required. `npm install` in `apps/desktop` installs the Tauri CLI.

```bash
cd apps/desktop
npm install
npm run icons            # icons from favicon.svg
npm run server           # server → src-tauri/resources/server
npm run sidecar          # node → src-tauri/binaries (current OS)
npm run build            # installer for the current OS
```

### Windows from Linux

```bash
rustup target add x86_64-pc-windows-msvc
cargo install cargo-xwin --locked      # MSVC SDK without Windows
# needs clang-cl, llvm-lib, lld-link (apt: clang lld llvm) and makensis (apt: nsis)
npm run server
npm run sidecar -- --target x86_64-pc-windows-msvc
npx tauri build --target x86_64-pc-windows-msvc --bundles nsis --runner cargo-xwin
```

Installer output: `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*.exe`.

### Android

The release workflow builds a signed APK with Tauri Android
(`npx tauri android init --ci`, `npx tauri android build --apk --target aarch64 --ci`) and
uploads `project-tor-android-<build>.apk` to the GitHub release. The Android client is a thin
client that connects to Project Tor on the computer through the same account device list.

### Windows/macOS on the native OS

The same commands without `--target` and `--runner`: `npm run build` (requires WebView2 or
Xcode CLT).

## Personal server and remote access

In the desktop app the sidecar starts as a personal server: it listens on all interfaces
(`HOST=0.0.0.0`), serves the frontend itself (`PANEL_STATIC_DIR=resources/web`, copied by
`npm run server`), and enables host mode (`PANEL_HOST_MODE=1`). Access for other devices is
closed until **Settings → App → Remote access** is enabled.

When remote access is on:

- The computer publishes its persistent P2P id and direct internet address (SSH tunnel, UPnP
  port mapping, or the quick localhost.run tunnel) to the account device registry
  (`/api/account/devices`) together with the owner token.
- Other devices signed into the same account see the computer in the synchronized **Account
  devices** list and connect in one click: P2P WebRTC (PeerJS with STUN/TURN and retries)
  first, with an automatic fallback to the direct HTTPS address if P2P signaling fails.
  Manual QR codes and one-time codes were removed from the UI.
- Devices refresh their presence with a 4-minute heartbeat (15-minute TTL); the list updates
  every 10 seconds on every device of the account.

Projects on the computer (`lp_*` in IndexedDB) sync in the background with the server copy
(`GET/POST /api/host/projects/:id`, `GET /api/host/deletes`). Deletions are recorded as
tombstones (`project_deletes`) so a project deleted on a phone does not come back from the PC;
a fresh local edit restores the project on the server. Local models (`/api/local/*`) are
available only to the owner.

Control routes `/api/host/*` (except `state` and `claim`) work only from localhost or with the
owner token; `clientIp` trusts `cf-connecting-ip` / `x-forwarded-for` only from loopback — that
is, from a tunnel running on the same PC.

Check without an installer:

```bash
PORT=8987 HOST=0.0.0.0 PANEL_HOST_MODE=1 PANEL_DB=/tmp/tor.db \
  PANEL_STATIC_DIR=../apps/web/dist npx tsx src/index.ts   # from server/
```
