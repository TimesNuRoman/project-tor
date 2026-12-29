# S1 — Ядро редактора (веб)

Дата: 2026-12-22 · Проект: Panel (рабочее имя) — аналог pen.dev

## Цель S1
Рабочий векторный редактор в браузере: холст, фигуры, текст, трансформации, слои,
undo/redo, формат файла `.pen`, экспорт в HTML/CSS/SVG/JSON.
Никаких серверов, ИИ, MCP и десктопа — это S2–S5.

## Контекст продукта
Финальный продукт: агентный дизайн-редактор (холст + ИИ-агент + MCP + десктоп Tauri
+ мобильный/планшетный веб), файл дизайна — JSON `.pen` рядом с кодом, синхронизация
через аккаунт на своём бэкенде, LLM — MiniMax, ключ только на сервере.

Решения, зафиксированные пользователем:
- LLM: MiniMax (текст + изображения), один провайдер.
- Ключ LLM живёт на своём хостинге в Node-прокси, в браузер не попадает.
- Хранилище проектов: аккаунт на сервере + синхронизация (S2).
- MCP: локальный HTTP/SSE-мост в приложении (S4).
- Пользователь: один человек, для себя и как портфолио.

## Стек S1
- pnpm workspaces (npm workspaces как запасной вариант — pnpm в песочнице может отсутствовать).
- TypeScript strict, React 19, Vite, Zustand.
- Рендер холста: SVG scene graph в DOM (экспорт и hit-testing бесплатно).
- `packages/core` — чистый TS без DOM/React: модель документа, геометрия, история, экспорт.
- Тесты: Vitest (core) + Playwright-smoke (веб).

## Архитектура

### packages/core
- `doc.ts` — модель документа `.pen`:
  `{ version, size:{w,h}, background, nodes: Node[] }`
- Типы узлов: `frame | rect | ellipse | line | path | text | image | group`.
  Общее: `{ id, type, name, x, y, w, h, rotation, opacity, visible, locked,
  fill, stroke, strokeWidth, radius, text?, style?, src?, children? }`
- `geometry.ts` — геометрия: bbox, hit-test, трансформации, resize/rotate по хендлам, расчёты для line/path.
- `history.ts` — undo/redo через снимки документа (для v1 достаточно: документ
  небольшой, снимки дешёвые) + командный слой поверх для операций агента.
- `export/html.ts` — экспорт в HTML+CSS (и опционально Tailwind-классы), `export/svg.ts`,
  `export/json.ts`.
- `ops.ts` — операции над документом (`addNode`, `updateNode`, `removeNode`,
  `moveNode`, `setStyle`, `reorder`). Это же контракт для ИИ-агента в S3 и MCP в S4.
- `store.ts` — интерфейс `ProjectStore { load(id), save(doc), list(), create() }`.
  Реализация S1: `LocalProjectStore` (IndexedDB + экспорт/импорт `.pen` файл через
  File System Access API / download).
  В S2 добавляется `RemoteProjectStore` без изменения редактора.

### apps/web
- Холст: SVG-вьюпорт с пан/зумом (мышь + тач), сетка-точки.
- Инструменты: select, frame, rect, ellipse, line, text, image.
- Выделение: клик, shift-клик (мультивыбор), рамка-marquee, Esc.
- Трансформации: хендлы resize (8 штук) + поворот, с сохранением пропорций по Shift.
- Панели: Layers (дерево, reorder drag&drop, visible/lock, rename), Inspector
  (fill, stroke, толщина, радиус, opacity, шрифт/размер/вес/выравнивание текста).
- Toolbar сверху/снизу (на узких экранах — нижний док, S6 доведёт тач-жесты).
- History: undo/redo (Ctrl+Z / Ctrl+Shift+Z).
- Shortcuts: V/R/O/L/T/F, Delete, Ctrl+D дубль, Ctrl+A, стрелки, Ctrl+S.
- Экспорт: HTML+CSS, SVG, JSON, `.pen`.

## Ограничения S1
- Без ИИ, без сервера, без MCP, без десктопа, без совместной работы.
- CRDT/merge не делаем: конфликты решаются на уровне `rev` в S2 (LWW + 409).
- Производительность: SVG-подход комфортен до ~1000 узлов; дальше — отдельная задача
  на переход на canvas-рендерер (doc-модель от рендерера не зависит).

## Критерии готовности S1
1. Открывается пустой холст; рисуются frame/rect/ellipse/line/text/image.
2. Выделение, перемещение, resize, поворот работают мышью.
3. Слои: дерево, reorder, visible/lock, rename.
4. Undo/redo корректно откатывает и повторяет операции.
5. Документ сохраняется в IndexedDB и выгружается в `.pen`; `.pen` открывается обратно.
6. Экспорт HTML+CSS открывается в браузере и выглядит как на холсте.
7. Есть тесты core (геометрия, ops, history, экспорт) и зелёная сборка.
8. Скриншоты редактора в `docs/screenshots/`.

## Дальше
- S2 бэкенд (аккаунты, проекты, синхронизация, LLM-прокси MiniMax).
- S3 ИИ-агент (ops-протокол из `core/ops.ts` + стриминг).
- S4 MCP-мост и CLI.
- S5 Tauri v2.
- S6 тач/мобильная адаптация.
