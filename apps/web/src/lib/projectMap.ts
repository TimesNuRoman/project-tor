/**
 * Карта проекта: файлы и папки открытого проекта с однострочным описанием каждого.
 *
 * Описания хранятся в localStorage (panel.projectMap.v1) по каждому проекту отдельно.
 * Когда карты для проекта ещё нет, она собирается по файлам: новые файлы получают
 * черновое описание по имени и расширению (auto), правка пользователя или агента
 * помечает описание как своё. Вкладка «Карта» показывает карту, ищет и правит
 * описания, а инструмент агента projectmap читает её, ищет и дописывает.
 */
import type { ToolSchema } from '@panel/core';
import { useDevStudio } from './devStudio';
import { wsServerTree } from './wsApi';

export interface MapEntry {
  path: string;
  desc: string;
  dir?: boolean;
  auto?: boolean;
  at?: number;
}

export interface MapFile {
  path: string;
  dir: boolean;
}

export interface MapData {
  key: string;
  label: string;
  entries: MapEntry[];
  total: number;
  described: number;
  auto: number;
  source: 'server' | 'browser';
}

const LS = 'panel.projectMap.v1';
const MAX_ENTRIES = 4000;
const DESC_MAX = 180;

/** Служебные папки, которые в карту не попадают. */
const SKIP_DIR = /^(node_modules|\.git|dist|build|target|\.next|coverage|\.cache|__pycache__|\.venv|\.idea|\.vscode)(\/|$)/i;

function oneLine(s: unknown): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function clip(s: string, n: number): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

export function normPath(p: unknown): string {
  return String(p ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\.?\//, '')
    .replace(/\/+$/, '');
}

function baseName(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? p : p.slice(i + 1);
}

interface Stored {
  at: number;
  entries: MapEntry[];
}

function readAll(): Record<string, Stored> {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, Stored> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const rec = v && typeof v === 'object' && !Array.isArray(v) ? (v as { at?: unknown; entries?: unknown }) : null;
      const arr = Array.isArray(v) ? v : rec && Array.isArray(rec.entries) ? rec.entries : null;
      if (!arr) continue;
      const list: MapEntry[] = [];
      for (const it of arr as unknown[]) {
        if (!it || typeof it !== 'object') continue;
        const e = it as Partial<MapEntry>;
        const path = normPath(e.path);
        if (!path) continue;
        list.push({
          path,
          desc: oneLine(e.desc).slice(0, DESC_MAX),
          dir: !!e.dir,
          auto: !!e.auto,
          at: typeof e.at === 'number' ? e.at : 0
        });
      }
      out[k] = { at: rec && typeof rec.at === 'number' ? rec.at : 0, entries: list };
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Stored>): void {
  try {
    localStorage.setItem(LS, JSON.stringify(all));
  } catch {
    /* переполнение localStorage не должно ронять карту */
  }
}

/** Ключ карты — папка проекта на сервере или имя проекта в браузере. */
export function mapKey(): string {
  const st = useDevStudio.getState();
  return normPath(st.dir || st.project.name || 'project');
}

export function mapLabel(): string {
  const st = useDevStudio.getState();
  return st.dir || st.project.name || 'Проект';
}

const DIR_DESC: Record<string, string> = {
  src: 'Исходный код',
  apps: 'Приложения репозитория',
  packages: 'Общие пакеты репозитория',
  server: 'Серверная часть',
  web: 'Веб-приложение',
  components: 'Компоненты интерфейса',
  pages: 'Страницы приложения',
  screens: 'Экраны приложения',
  styles: 'Стили',
  lib: 'Модули и утилиты',
  utils: 'Вспомогательные функции',
  api: 'Запросы к серверу',
  public: 'Публичные файлы',
  assets: 'Изображения и ресурсы',
  tests: 'Тесты',
  test: 'Тесты',
  scripts: 'Скрипты сборки и запуска',
  docs: 'Документация',
  data: 'Данные',
  desktop: 'Настольное приложение',
  mobile: 'Мобильное приложение',
  config: 'Конфигурация',
  core: 'Ядро'
};

const FILE_DESC: Record<string, string> = {
  'package.json': 'Зависимости и скрипты проекта',
  'package-lock.json': 'Зафиксированные версии зависимостей',
  'tsconfig.json': 'Настройки TypeScript',
  'vite.config.ts': 'Настройки сборки Vite',
  'vite.config.js': 'Настройки сборки Vite',
  'index.html': 'Входная HTML-страница',
  'readme.md': 'Описание проекта',
  '.gitignore': 'Что не попадает в git',
  'dockerfile': 'Сборка образа контейнера',
  '.env.example': 'Пример переменных окружения',
  'tauri.conf.json': 'Настройки настольного приложения Tauri',
  'cargo.toml': 'Зависимости Rust-крейта'
};

/** Черновое однострочное описание по пути, имени и расширению. */
export function autoDesc(path: string, dir = false): string {
  const p = normPath(path);
  const name = baseName(p);
  const lower = name.toLowerCase();
  if (dir) {
    const d = DIR_DESC[lower];
    if (d) return d;
    return 'Папка «' + name + '»';
  }
  if (FILE_DESC[lower]) return FILE_DESC[lower];
  if (lower.startsWith('tsconfig') && lower.endsWith('.json')) return 'Настройки TypeScript';
  if (lower.startsWith('vite.config.')) return 'Настройки сборки Vite';
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  switch (ext) {
    case 'tsx':
      return 'Компонент интерфейса';
    case 'ts':
    case 'mts':
    case 'cts':
      return 'Модуль TypeScript';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'Скрипт JavaScript';
    case 'jsx':
      return 'Компонент интерфейса';
    case 'css':
    case 'scss':
    case 'less':
      return 'Стили';
    case 'html':
    case 'htm':
      return 'HTML-страница';
    case 'json':
      return 'Данные JSON';
    case 'md':
      return 'Документация';
    case 'yml':
    case 'yaml':
      return 'Конфигурация YAML';
    case 'sh':
    case 'bat':
    case 'ps1':
      return 'Скрипт командной строки';
    case 'rs':
      return 'Код на Rust';
    case 'py':
      return 'Скрипт Python';
    case 'svg':
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'gif':
      return 'Изображение';
    case 'ico':
      return 'Иконка';
    case 'woff':
    case 'woff2':
    case 'ttf':
      return 'Шрифт';
    case 'txt':
      return 'Текстовый файл';
    default:
      return 'Файл «' + name + '»';
  }
}

/** Файлы и папки открытого проекта: с диска сервера, иначе из проекта в браузере. */
export async function mapFiles(): Promise<{ files: MapFile[]; source: 'server' | 'browser' }> {
  const st = useDevStudio.getState();
  if (st.server === 'on') {
    try {
      const tree = await wsServerTree(st.pid);
      const list = Array.isArray(tree?.entries) ? tree.entries : [];
      const files = list
        .map((e) => ({ path: normPath(e.path), dir: !!e.dir }))
        .filter((e) => e.path && !SKIP_DIR.test(e.path));
      if (files.length) return { files, source: 'server' };
    } catch {
      /* сервер не ответил — покажем файлы из проекта в браузере */
    }
  }
  const entries = st.project?.entries ?? {};
  const files = Object.keys(entries)
    .map((p) => ({ path: normPath(p), dir: entries[p].kind === 'dir' }))
    .filter((e) => e.path && !SKIP_DIR.test(e.path));
  return { files, source: 'browser' };
}

function sortEntries(list: MapEntry[]): MapEntry[] {
  return list.slice().sort((a, b) => a.path.localeCompare(b.path, 'ru'));
}

function summarize(key: string, entries: MapEntry[], source: 'server' | 'browser'): MapData {
  const described = entries.filter((e) => !!e.desc).length;
  const auto = entries.filter((e) => !!e.auto && !!e.desc).length;
  return { key, label: mapLabel(), entries, total: entries.length, described, auto, source };
}

/** Собрать карту заново по файлам проекта: описания пользователя сохраняются. */
export async function mapSync(): Promise<MapData> {
  const key = mapKey();
  const all = readAll();
  const prev = new Map((all[key]?.entries ?? []).map((e) => [e.path, e]));
  const { files, source } = await mapFiles();
  const now = Date.now();
  const entries: MapEntry[] = files.map((f) => {
    const old = prev.get(f.path);
    const keep = old && old.desc ? old.desc : '';
    return {
      path: f.path,
      dir: f.dir,
      desc: keep || autoDesc(f.path, f.dir),
      auto: keep ? !!old!.auto : true,
      at: old?.at ?? now
    };
  });
  const sorted = sortEntries(entries).slice(0, MAX_ENTRIES);
  all[key] = { at: now, entries: sorted };
  writeAll(all);
  return summarize(key, sorted, source);
}

/** Прочитать карту открытого проекта; если её ещё нет — собрать по файлам. */
export async function mapLoad(): Promise<MapData> {
  const key = mapKey();
  const all = readAll();
  const saved = all[key];
  if (!saved) return mapSync();
  const { source } = await mapFiles();
  return summarize(key, saved.entries, source);
}

/** Записать или поправить однострочное описание файла (auto снимается). */
export function mapSetDesc(path: unknown, desc: unknown): MapEntry | null {
  const p = normPath(path);
  if (!p) return null;
  const key = mapKey();
  const all = readAll();
  const list = (all[key]?.entries ?? []).slice();
  const d = clip(oneLine(desc), DESC_MAX);
  const now = Date.now();
  const i = list.findIndex((e) => e.path === p);
  let out: MapEntry;
  if (i >= 0) {
    out = { ...list[i], desc: d, auto: false, at: now };
    list[i] = out;
  } else {
    const name = baseName(p);
    const dir = !name.includes('.');
    out = { path: p, desc: d, dir, auto: false, at: now };
    list.push(out);
  }
  all[key] = { at: now, entries: sortEntries(list).slice(0, MAX_ENTRIES) };
  writeAll(all);
  return out;
}

/** Убрать файл из карты (сам файл не трогается). */
export function mapRemove(path: unknown): boolean {
  const p = normPath(path);
  if (!p) return false;
  const key = mapKey();
  const all = readAll();
  const list = all[key]?.entries ?? [];
  const next = list.filter((e) => e.path !== p);
  if (next.length === list.length) return false;
  all[key] = { at: Date.now(), entries: next };
  writeAll(all);
  return true;
}

/** Поиск по карте: совпадение всех слов в пути или описании. */
export function mapSearch(entries: MapEntry[], query: string): MapEntry[] {
  const words = oneLine(query).toLowerCase().split(' ').filter(Boolean);
  if (!words.length) return entries;
  const scored: { e: MapEntry; s: number }[] = [];
  for (const e of entries) {
    const path = e.path.toLowerCase();
    const desc = e.desc.toLowerCase();
    let s = 0;
    let ok = true;
    for (const w of words) {
      const inPath = path.includes(w);
      const inDesc = desc.includes(w);
      if (!inPath && !inDesc) {
        ok = false;
        break;
      }
      if (path.startsWith(w) || baseName(path).startsWith(w)) s += 6;
      else if (inPath) s += 3;
      if (inDesc) s += 2;
      s += 1;
    }
    if (ok) scored.push({ e, s });
  }
  scored.sort((a, b) => b.s - a.s || a.e.path.localeCompare(b.e.path, 'ru'));
  return scored.map((x) => x.e);
}

/** Однострочная запись карты для чата и агента. */
export function mapLine(e: MapEntry): string {
  return e.path + (e.dir ? '/' : '') + ' — ' + (e.desc || 'без описания');
}

/** Текст карты: заголовок, счётчики и строки «путь — описание». */
export function mapText(
  data: MapData,
  opts: { query?: string; prefix?: string; limit?: number } = {}
): string {
  const query = oneLine(opts.query);
  const prefix = normPath(opts.prefix);
  let list = data.entries;
  if (prefix) list = list.filter((e) => e.path === prefix || e.path.startsWith(prefix + '/'));
  if (query) list = mapSearch(list, query);
  const limit = Math.max(1, Math.min(500, Math.round(Number(opts.limit) || 80)));
  const head =
    'Карта проекта «' +
    data.label +
    '»: файлов и папок ' +
    data.total +
    ', с описанием ' +
    data.described +
    ' (черновых ' +
    data.auto +
    ')' +
    (query || prefix ? '; показано ' + list.length : '') +
    (data.source === 'browser' ? '; источник: проект в браузере' : '') +
    '.';
  if (!list.length) return head + '\nНичего не нашлось.';
  const lines = list.slice(0, limit).map((e) => '  ' + mapLine(e));
  const rest = list.length > limit ? '\n… ещё ' + (list.length - limit) + ' — уточни запрос или увеличь limit' : '';
  return head + '\n' + lines.join('\n') + rest;
}

export const PROJECTMAP_TOOL_SCHEMA: ToolSchema = {
  name: 'projectmap',
  description:
    'Карта проекта: файлы и папки открытого проекта с однострочным описанием каждого (что это за файл). ' +
    'action: show (query, prefix, limit) — показать карту или её часть; search (query) — быстрый поиск по путям и описаниям; ' +
    'set (path, desc) — записать или поправить однострочное описание; remove (path) — убрать файл из карты; ' +
    'sync — пересобрать по файлам проекта, сохранив описания; stats — покрытие описаниями. ' +
    'Зови, когда нужно понять структуру проекта, найти файл по смыслу, описать файлы или обновить карту.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'show | search | set | remove | sync | stats' },
      query: { type: 'string', description: 'Слова поиска по пути и описанию (show, search)' },
      prefix: { type: 'string', description: 'Папка-префикс, например apps/web (show)' },
      limit: { type: 'number', description: 'Сколько строк вернуть (по умолчанию 80)' },
      path: { type: 'string', description: 'Путь файла в проекте (set, remove)' },
      desc: { type: 'string', description: 'Однострочное описание файла (set)' }
    },
    required: ['action']
  }
};

/** Инструмент агента projectmap: чтение карты, поиск и правка описаний. */
export async function runMapAction(action: string, input: Record<string, unknown>): Promise<string> {
  const act = oneLine(action || 'show').toLowerCase();
  if (act === 'search') {
    const query = oneLine(input?.query ?? input?.q);
    const data = await mapLoad();
    if (!query) return 'Укажи query — слова для поиска по карте проекта.';
    const found = mapSearch(data.entries, query);
    if (!found.length) {
      return 'В карте проекта «' + data.label + '» по запросу «' + clip(query, 80) + '» ничего не нашлось (' + data.total + ' записей).';
    }
    const limit = Math.max(1, Math.min(120, Math.round(Number(input?.limit) || 30)));
    const lines = found.slice(0, limit).map((e) => '  ' + mapLine(e));
    const rest = found.length > limit ? '\n… ещё ' + (found.length - limit) : '';
    return clip(
      'Поиск по карте проекта «' + data.label + '»: найдено ' + found.length + '.\n' + lines.join('\n') + rest,
      6000
    );
  }
  if (act === 'set') {
    const path = normPath(input?.path);
    if (!path) return 'Для set нужен path — путь файла в проекте.';
    const desc = oneLine(input?.desc);
    if (!desc) return 'Для set нужен desc — однострочное описание файла.';
    // карта должна существовать: если её ещё не собирали, сначала собираем
    const data = await mapLoad();
    const before = data.entries.find((e) => e.path === path);
    const saved = mapSetDesc(path, desc);
    if (!saved) return 'Не удалось записать описание для ' + path + '.';
    return (
      (before ? 'Описание обновлено' : 'В карту добавлено') +
      ': ' +
      saved.path +
      (saved.dir ? '/' : '') +
      ' — ' +
      saved.desc +
      ' (описано ' +
      data.described +
      ' из ' +
      data.total +
      ').'
    );
  }
  if (act === 'remove' || act === 'delete') {
    const path = normPath(input?.path);
    if (!path) return 'Для remove нужен path.';
    await mapLoad();
    return mapRemove(path) ? 'Убрано из карты: ' + path + '.' : 'В карте нет записи ' + path + '.';
  }
  if (act === 'sync' || act === 'refresh' || act === 'update') {
    const data = await mapSync();
    return clip('Карта пересобрана по файлам: ' + data.total + ' записей, с описанием ' + data.described + '.\n' + mapText(data, { limit: 40 }), 4000);
  }
  if (act === 'stats') {
    const data = await mapLoad();
    const pct = data.total ? Math.round((data.described / data.total) * 100) : 0;
    return (
      'Карта проекта «' + data.label + '»: всего ' + data.total + ', с описанием ' + data.described + ' (' + pct + '%), ' +
      'черновых ' + data.auto + ', источник: ' + (data.source === 'server' ? 'файлы на диске' : 'проект в браузере') + '.'
    );
  }
  // show / list / tree — карта целиком или частью
  const data = await mapLoad();
  return clip(
    mapText(data, { query: String(input?.query ?? ''), prefix: String(input?.prefix ?? ''), limit: Number(input?.limit) || 80 }),
    7000
  );
}
