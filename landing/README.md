# Project Tor landing page

Static landing page plus Cloudflare Pages Functions. It is served at
<https://projecttor.sparkfly.org> (and `projecttor.pages.dev`).

## Contents

| Path | Purpose |
|---|---|
| `index.html` | Landing page in the warm-paper style: hero statement, trust strip, "Agents" section with three large blocks, "Best for every task" pillars, capabilities grid, marble agent David, interface screenshots, scenarios, "What's new" changelog from `/api/releases`, download CTA, four-column footer, and a full-screen mobile menu |
| `app/` | Web version of the app staged by `scripts/stage-landing-app.mjs` during a release (served at `/app/`) |
| `account.html` | Account management page: profile name and photo, sign-in methods, logout, account deletion |
| `login.html`, `privacy.html`, `data-deletion.html` | Sign-in page, privacy policy, data deletion page |
| `assets/`, `brand/`, `fonts/`, `media/` | Styles, brand mark, fonts (Manrope), and interface screenshots/GIFs |
| `functions/api/latest.js` | `GET /api/latest` — latest GitHub release (installer and Android APK) |
| `functions/api/releases.js` | `GET /api/releases` — recent releases for the changelog feed |
| `functions/api/account/*` | Account API: `me`, `profile` (rename), `avatar` (upload / reset photo), `devices` (synchronized device registry), `delete`, `logout`, `unlink`, `flow/start`, `flow/check`, and `oauth/:provider` for GitHub/Google sign-in |
| `functions/api/avatar/[uid].js` | `GET /api/avatar/:uid` — serves a profile photo stored in Cloudflare KV |
| `functions/download.js`, `functions/download/android.js` | `GET /download` and `GET /download/android` — 302 to the latest installer or APK |
| `functions/api/meta/*`, `functions/api/threads/*`, `functions/api/ig/*` | Meta, Threads, and Instagram OAuth/API endpoints |
| `functions/_lib/` | Shared helpers: `account.js` (KV accounts, sessions, profiles), `release.js` (GitHub releases), `meta.js`, `threads*.js`, `ig.js` |
| `wrangler.toml` | Cloudflare Pages project config and KV binding for account data and Meta tokens |

### Account and device storage

Accounts, sessions, profile photos, and the synchronized device list live in the
`META_TOKENS` KV namespace under `acct:*` keys:

- `acct:user:<uid>` — profile (name, email, avatar URL, `avatarCustom`, providers)
- `acct:avatar:<uid>` — uploaded profile photo (JPEG/PNG/WebP, up to 512 KB)
- `acct:session:<token>`, `acct:link:<provider>:<id>`, `acct:email:<email>`
- `acct:devices:<uid>` — devices of one account, refreshed by a 4-minute heartbeat with a
  15-minute TTL; computers with remote access also publish their P2P id and direct URL

The download button always points to `/download`, so it serves the freshest build: the tag and
asset come from GitHub Releases and never need manual updates. If GitHub is unreachable, the
redirect goes to the releases page instead.

## Deploy

Normally deployed by the GitHub Actions release workflow (from the `landing` directory,
because Wrangler resolves `functions/` and `wrangler.toml` there):

```bash
cd landing
npx wrangler pages deploy . --project-name=projecttor --branch=main
```

You need `wrangler` authenticated with the Cloudflare account. Use `--branch=<name>` for a
preview deployment.
