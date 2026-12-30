# Лендинг Project Tor

Статическая страница + функции Cloudflare Pages. Живёт на <https://projecttor.sparkfly.org>
(и `projecttor.pages.dev`).

## Что внутри

| Путь | Назначение |
|---|---|
| `index.html` | лендинг: хиро, возможности, скриншоты, кнопка скачивания |
| `assets/` | знак и анимации интерфейса (gif) |
| `functions/api/latest.js` | `GET /api/latest` — последний релиз с GitHub (JSON) |
| `functions/download.js` | `GET /download` — 302 на установщик последнего релиза |
| `functions/api/meta/*`, `functions/api/threads/*` | OAuth-эндпоинты Meta и Threads |
| `functions/api/ig/*` | Instagram владельца: статус, профиль, публикация (через токен Meta) |
| `functions/_lib/release.js` | выбор последнего релиза и главного ассета |
| `wrangler.toml` | конфиг проекта Pages и KV для токенов Meta |

Кнопка «Скачать» ведёт на `/download`, поэтому всегда отдаёт свежую сборку: тег и файл берутся
из GitHub Releases, руками ничего обновлять не нужно. Если GitHub недоступен — редирект на
страницу релизов.

## Деплой

```bash
npx wrangler pages deploy . --project-name=projecttor --branch=main
```

Нужен `wrangler` с доступом к аккаунту Cloudflare. Для превью — `--branch=<имя>`.
