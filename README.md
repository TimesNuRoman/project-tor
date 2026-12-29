# Panel — агентный векторный редактор (аналог pen.dev)

Своя реализация pen.dev: векторный холст, ИИ-агент, MCP-мост для внешних агентов,
веб-версия для ПК/планшета/телефона.

## Что внутри

| Пакет | Что это |
|---|---|
| `packages/core` | чистый TS: модель `.pen`, геометрия, операции (ops-протокол), история, экспорт HTML/SVG/JSON, 17 тестов vitest |
| `packages/mcp-bridge` | CLI `panel-mcp` — MCP-сервер над stdio, через WebSocket управляет открытым документом |
| `apps/web` | React 19 + Vite + Zustand: холст, слои, инспектор, агент, синхронизация, мобильная раскладка |
| `server` | Node 22 + Fastify + SQLite: аккаунты, проекты, LLM-прокси к MiniMax, шина MCP |

## Быстрый старт

```bash
npm install
npm run build -w @panel/web
npm run dev -w @panel/web        # веб-приложение на :5183
cd server && npm install && npm start   # API на :8787
```

В веб-приложении: вкладка «Проект» → адрес сервера → регистрация → «Сохранить дизайн на сервер».
Агент — вкладка «Агент». Синхронизация: LWW по ревизии, при конфликте сервер отдаёт свой документ.

## ИИ

Провайдер — MiniMax, ключ живёт только на сервере (`MINIMAX_API_KEY`), в браузер не попадает.
Агент возвращает не картинку, а список операций над документом
(`add_node`, `update_node`, `delete_node`, `move_node`, `reorder`, `set_text`, `set_style`, `add_image`),
поэтому результат остаётся векторным и редактируемым, а undo работает штатно.
Тот же контракт использует MCP-мост.

## Документы

- `docs/superpowers/specs/2026-12-22-s1-core-editor-design.md` — спека ядра редактора
- `docs/superpowers/specs/2026-12-22-s2-s6-plan.md` — план остальных этапов
- `server/README.md` — запуск и деплой сервера


## Облако и файлы

Файлы «Хранилища» (экспорт, загрузки, вложения) можно синхронизировать с аккаунтом:
раздел «Настройки → Облако» — вход, ручная синхронизация, автосинхронизация и список файлов
со статусами. API: `GET /api/files`, `GET /api/files/:id`, `PUT /api/files/:id` (JSON с base64
в поле `data`, до 40 МБ на файл), `DELETE /api/files/:id`; лимит — 250 МБ на аккаунт
(`PANEL_FILES_LIMIT`). Содержимое лежит в таблице `cloud_files` (SQLite, BLOB) и изолировано
по пользователю. Клиент — `apps/web/src/lib/cloudFiles.ts`, проверки —
`/workspace/tools/test_cloud_files_server.mjs` и `/workspace/tools/test_cloud_files_ui.mjs`.


## Мини-чат и голосовой звонок

Мини-чат (`apps/web/src/components/MiniChat.tsx`, `styles/mini.css`) открывается по
глобальной горячей клавише в отдельном окне и оформлен как чат на доске. Кнопка с трубкой
запускает голосовой звонок агенту: распознавание речи (Web Speech API,
`SpeechRecognition`/`webkitSpeechRecognition`), ответы озвучиваются через
`speechSynthesis`, есть микрофон/mute, озвучка и завершение по Esc. Проверки —
`/workspace/tools/test_mini_chat_live.mjs` и `/workspace/tools/test_mini_call_live.mjs`.
