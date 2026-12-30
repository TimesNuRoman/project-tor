# Релизы Project Tor

Релиз — это сборка веб-приложения, Windows-установщик (Tauri + NSIS), файл `update.json`
и релиз на GitHub. Приложение и лендинг берут свежую сборку из последнего релиза GitHub
(`TimesNuRoman/project-tor`): тег `v<версия>-<сборка>`, заметки в описании, установщик в ассетах.

## Через GitHub Actions

`.github/workflows/release.yml` — ручной запуск: **Actions → Release → Run workflow**.

Поля:

- **notes** — что нового, каждый пункт с новой строки; попадает в описание релиза и `update.json`.
- **mode**:
  - `draft` — собрать и создать **черновик** релиза: проверить и нажать Publish в GitHub;
  - `release` — собрать и сразу опубликовать релиз;
  - `build` — только собрать (артефакты запуска), без релиза.

Что делает воркфлоу на `windows-latest`:

1. `npm ci` в корне и в `server`, проверка типов `core`, `server`, `web`.
2. Сборка веба (`npm run build -w @panel/web`) — в нём появляется метка сборки `window.__PANEL_BUILD`.
3. Сервер одним файлом и Node-sidecar для Windows, затем `tauri build --bundles nsis`.
4. `scripts/collect-installer.mjs` кладёт установщик в корень как `project-tor-setup-<версия>-x64.exe`.
5. `scripts/publish-update.mjs` пишет `apps/web/dist/update.json`, копирует установщик в
   `apps/web/dist/download/<имя>-<сборка>-x64.exe` и создаёт релиз GitHub от `secrets.GITHUB_TOKEN`.
6. Артефакт `panel-release-<N>` содержит `apps/web/dist` (веб + `update.json` + установщик) и сам
   установщик из корня.
7. Если в секретах репозитория заданы `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID`,
   дополнительно деплоит лендинг `landing/` на Cloudflare Pages (в режиме `build` — не деплоит).

Сайт `panel-editor.space.mcode.io` воркфлоу не обновляет (он живёт на хостинге MCode): после
релиза скачай артефакт `panel-release-<N>` или собери веб локально и обнови сайт из
`apps/web/dist` (там уже лежат `update.json` и установщик).

## Вручную (как раньше)

```bash
# 1. заметки: массив строк
# 2. проверка типов и сборка веба
npx tsc --noEmit -p packages/core/tsconfig.json
npx tsc --noEmit -p server/tsconfig.json
npx tsc --noEmit -p apps/web/tsconfig.json
npm run build -w @panel/web

# 3. установщик Windows (Linux: cargo-xwin + NSIS, см. apps/desktop/README.md)
cd apps/desktop && npm run build:win

# 4. установщик в корень и публикация
cd ../.. && node scripts/collect-installer.mjs
GITHUB_TOKEN=... node scripts/publish-update.mjs apps/web/dist project-tor-setup-0.1.0-x64.exe notes.json https://panel-editor.space.mcode.io
```

В `publish-update.mjs` можно также передать заметки текстом (файл без JSON или `-` + переменная
`RELEASE_NOTES`), а режим — через `RELEASE_MODE=draft|release|build`.
