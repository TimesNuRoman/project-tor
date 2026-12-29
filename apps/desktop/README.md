# Project Tor — десктоп (Tauri 2)

Окно с тем же редактором, что и на сайте, плюс локальный сервер внутри приложения
(sidecar на Node). Данные лежат в папке приложения: `panel.db` и `session.secret`.

## Как устроено

- `src-tauri/` — оболочка Tauri 2 (Rust): окно, запуск и остановка sidecar, команда `server_info`.
  Плюс жизнь в трее: значок с меню (открыть редактор, мини-чат, автозапуск, выход), автозапуск при входе
  в систему (плагин `tauri-plugin-autostart`, старт с `--tray` — сразу в трей), глобальная горячая клавиша
  мини-чата (плагин `tauri-plugin-global-shortcut`, по умолчанию `Ctrl+Shift+Space`, меняется в настройках)
  и отдельное окно мини-чата `mini` (`index.html#/mini`, поверх всех окон, без рамки). Крестик закрытия
  прячет окно в трей; выход — только из меню значка.
- `resources/server/entry.mjs` + `server.mjs` — сервер одним файлом (собирается esbuild из `server/src`),
  `better-sqlite3` заменён на встроенный `node:sqlite` (`server-shim/sqlite.cjs`), поэтому нативных
  модулей у sidecar нет.
- `binaries/panel-server-<triple>` — бинарник Node, который Tauri кладёт рядом с приложением.
- Фронт — готовая сборка `apps/web/dist`; при старте окно спрашивает `server_info` и пишет адрес
  сервера в `panel.serverUrl`.

## Сборка

Нужны Node 22 и Rust (rustup). `npm install` в `apps/desktop` ставит Tauri CLI.

```bash
cd apps/desktop
npm install
npm run icons            # иконки из favicon.svg
npm run server           # сервер → src-tauri/resources/server
npm run sidecar          # node → src-tauri/binaries (своя ОС)
npm run build            # установщик под свою ОС
```

### Windows из Linux

```bash
rustup target add x86_64-pc-windows-msvc
cargo install cargo-xwin --locked      # MSVC SDK без Windows
# нужны clang-cl, llvm-lib, lld-link (apt: clang lld llvm) и makensis (apt: nsis)
npm run server
npm run sidecar -- --target x86_64-pc-windows-msvc
npx tauri build --target x86_64-pc-windows-msvc --bundles nsis --runner cargo-xwin
```

Готовый установщик: `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*.exe`.

### Личный сервер и доступ с телефона

В десктопе sidecar запускается как личный сервер: слушает все интерфейсы (`HOST=0.0.0.0`),
отдаёт сам фронт (`PANEL_STATIC_DIR=resources/web`, копируется командой `npm run server`)
и включает режим хозяина (`PANEL_HOST_MODE=1`). Вход для других устройств закрыт, пока
в «Настройках → Приложение → Доступ с телефона» не включён доступ: тогда телефон открывает
страницу с ПК (домашняя сеть по QR или ссылке) либо через интернет-туннель Cloudflare
(`cloudflared` скачивается в папку данных приложения) и подключается одноразовым кодом
`#/join?c=КОД` (живёт 10 минут). Код меняется на токен владельца `host@panel.local`.

Проекты ПК (`lp_*` в IndexedDB) фоном синхронизируются с копией на сервере: `GET/POST
/api/host/projects/:id`, `GET /api/host/deletes`. Удаления записываются надгробиями
(`project_deletes`), поэтому удалённый на телефоне проект не «воскресает» с ПК; свежая
локальная правка возвращает проект на сервер. Локальные модели (`/api/local/*`) на личном
сервере доступны только владельцу.

Управляющие маршруты `/api/host/*` (кроме `state` и `claim`) работают только с localhost
или по токену владельца; `clientIp` доверяет `cf-connecting-ip` / `x-forwarded-for` только
от loopback — то есть от туннеля на этом же ПК.

Проверка без установщика:

```bash
PORT=8987 HOST=0.0.0.0 PANEL_HOST_MODE=1 PANEL_DB=/tmp/tor.db \
  PANEL_STATIC_DIR=../apps/web/dist npx tsx src/index.ts   # из server/
node /workspace/tools/test_host_server.mjs /workspace/panel   # серверный E2E
```


### Windows/macOS на своей ОС

Те же команды без `--target` и `--runner`: `npm run build` (нужны WebView2 / Xcode CLT).
