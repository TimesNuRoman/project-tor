# Сервер Panel

Node 22 + Fastify + SQLite. Держит аккаунты, проекты (синхронизация), LLM-прокси к
MiniMax и шину для MCP-моста.

## Локальный запуск

```bash
cd server
npm install
cp .env.example .env    # вписать MINIMAX_API_KEY и SESSION_SECRET
npm start               # http://127.0.0.1:8787
```

Проверка: `curl http://127.0.0.1:8787/api/health` → {"ok":true,"ai":true}

## Провайдеры моделей

- **MiniMax** — основной, нужен `MINIMAX_API_KEY` и баланс.
- **Pollinations** — бесплатные модели без ключа (`gpt-oss`, `gpt-oss-20b`, `openai-fast`),
  OpenAI-совместимый эндпоинт `text.pollinations.ai/openai`. Лимит бесплатного тарифа —
  1 ответ в 45 секунд на сеть, и их бэкенд периодически отдаёт 400 «Invalid model or alias».
  Картинки `image.pollinations.ai` работают стабильно и бесплатно.
- Если MiniMax недоступен (нет ключа / нет баланса), сервер автоматически
  переключается на Pollinations и помечает ответ в чате.

## Замечания по API MiniMax (проверено 22.12.2026)

- Список моделей сервер тянет сам: `GET api.minimax.io/v1/models` → в чате появляются реальные
  доступные модели (MiniMax-M4, MiniMax-M4-Highspeed, MiniMax-M3.1-Flash, MiniMax-M3,
  MiniMax-M2.7, MiniMax-M2.5, MiniMax-M2.1, DeepSeek-Flash).
- `MiniMax-M2` в чате недоступна (код 2069), дефолт — `MiniMax-M3.1-Flash`.
- Ошибки приходят **внутри SSE-потока** (`base_resp.status_code`), а не HTTP-кодом:
  1008 — недостаточно баланса, 1002 — модель недоступна ключу, 2013 — неверный ключ,
  2069 — модель больше не существует. Сервер переводит их в человеческие тексты.
- На аккаунте без баланса чат и картинки не работают (1008) — нужно пополнить счёт.

## Переменные

| Переменная | Назначение |
|---|---|
| `PORT` / `HOST` | адрес прослушивания (по умолчанию 8787 / 0.0.0.0) |
| `SESSION_SECRET` | секрет подписи токенов — обязательно заменить |
| `PANEL_DB` | путь к файлу SQLite |
| `MINIMAX_API_KEY` | ключ MiniMax; хранится только здесь, в браузер не попадает |
| `MINIMAX_BASE_URL` | база API MiniMax (по умолчанию https://api.minimax.io/v1) |
| `MINIMAX_CHAT_MODEL` / `MINIMAX_IMAGE_MODEL` | модели чата и картинок |
| `PANEL_ALLOWED_ORIGINS` | список источников CORS через запятую |

## API

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`
- `GET|POST /api/projects`, `GET|PUT|DELETE /api/projects/:id`
  PUT принимает {doc, baseRev}; при расхождении ревизий отдаёт 409 и серверный документ.
- `POST /api/ai/chat` — SSE-прокси к MiniMax. Тело: {messages, model?, subagents?}.
  События: {agent:"Дизайнер", delta:"..."} — поток ответа конкретного сабагента,
  в конце {done:true, ops:[...]} — объединённые операции над документом.
  При subagents>1 сервер запускает N параллельных запросов с разными ролями
  (Дизайнер, Копирайтер, Инженер, Критик, Арт-директор) и мержит операции.
- `GET /api/ai/models` — список моделей для выбора в чате.
- `GET /api/ai/fetch?url=...` — скачивает страницу и отдаёт текст без тегов (для «Import from browser»). Локальные адреса и не-HTTP схемы запрещены.
- `POST /api/ai/image` — генерация изображения, возвращает {url}.
- `WS /bridge?role=app|agent&token=...` — шина MCP-моста.

## MCP-мост

В приложении: вкладка «Проект» → «Токен для MCP-моста» (кнопка «Копировать»).
На стороне агента:

```bash
PANEL_SERVER=http://127.0.0.1:8787 PANEL_TOKEN=<токен> node packages/mcp-bridge/bin/panel-mcp.mjs
```

Инструменты: read_doc, list_nodes, create_node, update_node, delete_node, export_html, export_svg.

## Деплой (VPS)

```bash
git clone <репозиторий> && cd panel
npm install && npm run build -w @panel/web
cd server && npm install && cp .env.example .env && nano .env
npx pm2 start "npx tsx src/index.ts" --name panel
```

Прокси на HTTPS — Caddy или nginx. Сервер сам отдаёт собранное веб-приложение
из ../apps/web/dist, поэтому на одном VPS живут и сайт, и API.
