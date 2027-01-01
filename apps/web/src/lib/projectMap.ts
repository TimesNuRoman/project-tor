/**
 * Карта проекта: файлы и папки открытого проекта с однострочным описанием каждого
 * плюс файлы вне проекта (на компьютере, в песочнице, на другом диске), которые
 * трогает мини-чат. Описания проекта хранятся в localStorage (panel.projectMap.v1)
 * по каждому проекту отдельно, «вне проекта» — общей секцией __outside__.
 *
 * Карта проекта обновляется сама: после правок dev, команд computer exec и
 * действий песочницы пересобирается дерево проекта (scheduleMapSync), а файлы
 * вне проекта попадают в журнал касаний (mapNoteTouches / mapNoteCommand).
 * Вкладка «Карта» показывает обе части, ищет и правит описания, а инструмент
 * агента projectmap читает их, ищет и дописывает.
 */
import type { ToolSchema } from '@panel/core';
import { create } from 'zustand';
import { useDevStudio } from './devStudio';
import { wsServerTree } from './wsApi';

export interface MapEntry {
  path: string;
  desc: string;
  dir?: boolean;
  auto?: boolean;
  at?: number;
  /** Файл вне папки проекта: компьютер, песочница, другой диск. */
  outside?: boolean;
  /** Что делали с файлом: create | edit | delete | move | cmd. */
  op?: string;
  /** Откуда пришло касание: computer | sandbox | dev | agent | manual. */
  src?: string;
  /** Короткая подсказка: команда, которая трогала файл. */
  note?: string;
  /** Теги для умного поиска: слова пути, русские синонимы, тип файла. */
  tags?: string[];
}

export interface MapFile {
  path: string;
  dir: boolean;
}

export interface MapData {
  key: string;
  label: string;
  entries: MapEntry[];
  /** Файлы и папки вне проекта, которые трогал мини-чат. */
  outside: MapEntry[];
  total: number;
  described: number;
  auto: number;
  outsideTotal: number;
  source: 'server' | 'browser';
}

/** Касания файлов вне проекта (команда, операция инструмента). */
export interface MapTouch {
  path: string;
  op?: string;
  src?: string;
  note?: string;
  desc?: string;
  dir?: boolean;
}

const LS = 'panel.projectMap.v1';
const OUTSIDE_KEY = '__outside__';
const MAX_ENTRIES = 4000;
const MAX_OUTSIDE = 600;
const DESC_MAX = 180;
const NOTE_MAX = 140;
/** Через сколько миллисекунд сохранённая карта считается устаревшей и пересобирается. */
const STALE_MS = 30000;

/** Служебные папки, которые в карту проекта не попадают. */
const SKIP_DIR = /^(node_modules|\.git|dist|build|target|\.next|coverage|\.cache|__pycache__|\.venv|\.idea|\.vscode|\.panel)(\/|$)/i;
const SKIP_SEG = /^(node_modules|\.git|dist|build|target|\.next|coverage|\.cache|__pycache__|\.venv|\.idea|\.vscode|\.panel)$/i;
/** Системные папки: их файлы в карту не тянем, чтобы не засорять её. */
const SYSTEM_PATH = /^(\/usr\/|\/bin\/|\/sbin\/|\/lib\/|\/lib64\/|\/etc\/|\/proc\/|\/sys\/|\/dev\/|\/run\/|\/var\/log\/|\/var\/lib\/|c:\/windows\/|c:\/program files(\/|$)|c:\/programdata\/|c:\/users\/[^/]+\/appdata\/)/i;

/** Версия карты для подписки экрана: растёт после любой записи в карту. */
export const useMapVersion = create<{ v: number; bump: () => void }>((set) => ({
  v: 0,
  bump: () => set((s) => ({ v: s.v + 1 }))
}));

function bump(): void {
  try {
    useMapVersion.getState().bump();
  } catch {
    /* вне React — просто нет подписчиков */
  }
}

function oneLine(s: unknown): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function clip(s: string, n: number): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

export function normPath(p: unknown): string {
  let s = String(p ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/');
  s = s.replace(/^(\.\/)+/, '');
  if (/^[a-zA-Z]:\//.test(s)) s = s[0].toUpperCase() + s.slice(1);
  s = s.replace(/\/+$/, '');
  return s;
}

function baseName(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? p : p.slice(i + 1);
}

function isAbsPath(p: string): boolean {
  return /^[a-zA-Z]:\//.test(p) || p.startsWith('/') || p.startsWith('~/');
}

function isInsideDir(p: string, dir: string): boolean {
  const d = normPath(dir);
  if (!d) return false;
  const x = normPath(p);
  return x === d || x.startsWith(d + '/');
}

function joinPath(base: string, rel: string): string {
  const r = normPath(rel);
  if (!r) return normPath(base);
  if (isAbsPath(r)) return r;
  const b = normPath(base);
  if (!b) return r;
  return normPath(b + '/' + r);
}

export function srcLabel(src?: string): string {
  switch (String(src || '').toLowerCase()) {
    case 'computer':
      return 'компьютер';
    case 'sandbox':
      return 'песочница';
    case 'dev':
      return 'dev';
    case 'manual':
      return 'вручную';
    case 'agent':
      return 'агент';
    default:
      return String(src || '');
  }
}

export function opLabel(op?: string): string {
  switch (String(op || '').toLowerCase()) {
    case 'create':
      return 'создан';
    case 'edit':
      return 'изменён';
    case 'delete':
      return 'удалён';
    case 'move':
      return 'перемещён';
    case 'cmd':
      return 'команда';
    default:
      return String(op || '');
  }
}

interface Stored {
  at: number;
  entries: MapEntry[];
}

function parseEntry(it: unknown): MapEntry | null {
  if (!it || typeof it !== 'object') return null;
  const e = it as Partial<MapEntry>;
  const path = normPath(e.path);
  if (!path) return null;
  const out: MapEntry = {
    path,
    desc: oneLine(e.desc).slice(0, DESC_MAX),
    dir: !!e.dir,
    auto: !!e.auto,
    at: typeof e.at === 'number' ? e.at : 0
  };
  if (e.outside) out.outside = true;
  if (e.op) out.op = String(e.op).slice(0, 16);
  if (e.src) out.src = String(e.src).slice(0, 16);
  if (e.note) out.note = oneLine(e.note).slice(0, NOTE_MAX);
  if (Array.isArray(e.tags)) {
    const tags = (e.tags as unknown[])
      .map((t) => oneLine(t).toLowerCase())
      .filter((t) => t && t.length <= 40);
    if (tags.length) out.tags = [...new Set(tags)].slice(0, 20);
  }
  return out;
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
        const e = parseEntry(it);
        if (e) list.push(e);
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
  bump();
}

function outsideOf(all: Record<string, Stored>): MapEntry[] {
  const list = (all[OUTSIDE_KEY]?.entries ?? []).filter((e) => e.outside);
  return list.slice().sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || a.path.localeCompare(b.path, 'ru'));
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
  dockerfile: 'Сборка образа контейнера',
  '.env.example': 'Пример переменных окружения',
  'tauri.conf.json': 'Настройки настольного приложения Tauri',
  'cargo.toml': 'Зависимости Rust-крейта'
};

/* ---------- умные метки: словарь, теги и описания файлов ---------- */

/** Группы синонимов (рус/англ): умный поиск находит файлы по любому слову группы. */
const SYN_GROUPS: string[][] = [
  ['telegram', 'tg', 'телеграм', 'тг'],
  ['call', 'calls', 'voice', 'sound', 'звонок', 'звонки', 'позвонить', 'голос', 'звук'],
  ['chat', 'chats', 'message', 'messages', 'чат', 'чаты', 'сообщение', 'сообщения', 'переписка'],
  ['instagram', 'insta', 'ig', 'инстаграм', 'инста', 'инст'],
  ['threads', 'тредс', 'треды'],
  ['yandex', 'яндекс', 'метрика', 'metrika', 'webmaster', 'вебмастер', 'sqi'],
  ['google', 'гугл', 'gmail', 'search console', 'analytics', 'аналитика', 'pagespeed'],
  ['vk', 'вк', 'вконтакте'],
  ['tiktok', 'тикток'],
  ['map', 'карта', 'projectmap', 'карта проекта'],
  ['file', 'files', 'файл', 'файлы', 'папка', 'папки'],
  ['style', 'styles', 'css', 'scss', 'стили', 'вёрстка', 'верстка', 'дизайн'],
  ['test', 'tests', 'spec', 'тест', 'тесты', 'проверка', 'проверки'],
  ['config', 'configuration', 'settings', 'конфиг', 'настройки', 'конфигурация'],
  ['server', 'backend', 'сервер', 'серверная', 'бэкенд', 'бекенд'],
  ['client', 'frontend', 'web', 'клиент', 'фронтенд', 'фронт', 'браузер', 'веб'],
  ['agent', 'ai', 'агент', 'ии', 'модель', 'llm'],
  ['auth', 'login', 'oauth', 'вход', 'авторизация', 'логин', 'регистрация'],
  ['account', 'accounts', 'profile', 'user', 'аккаунт', 'профиль', 'пользователь'],
  ['router', 'routing', 'route', 'routes', 'навигация', 'роутинг', 'маршрут', 'маршруты'],
  ['image', 'images', 'photo', 'img', 'картинка', 'изображение', 'фото', 'скриншот'],
  ['video', 'видео', 'ролик'],
  ['memory', 'vmemory', 'память', 'воспоминания'],
  ['project', 'projects', 'проект', 'проекты'],
  ['drive', 'cloud', 'диск', 'облако'],
  ['search', 'find', 'lookup', 'поиск', 'найти', 'искать'],
  ['mail', 'email', 'почта', 'письма', 'письмо'],
  ['voice', 'tts', 'stt', 'голос', 'озвучка', 'речь', 'распознавание'],
  ['calendar', 'planner', 'schedule', 'календарь', 'планер', 'расписание', 'дела'],
  ['task', 'tasks', 'задача', 'задачи', 'задачник'],
  ['db', 'database', 'sqlite', 'база', 'бд', 'данные'],
  ['build', 'vite', 'esbuild', 'сборка', 'сборки'],
  ['ui', 'interface', 'интерфейс', 'интерфейсы', 'экран', 'окно'],
  ['button', 'кнопка', 'кнопки'],
  ['brand', 'logo', 'бренд', 'логотип', 'айдентика'],
  ['icon', 'icons', 'иконка', 'иконки'],
  ['landing', 'site', 'лендинг', 'сайт', 'страница'],
  ['integrations', 'integration', 'интеграции', 'интеграция'],
  ['hosting', 'хостинг', 'ssh', 'dns', 'cloudflare', 'клаудфлейр'],
  ['draw', 'canvas', 'редактор', 'холст', 'доска', 'макет'],
  ['audio', 'music', 'музыка', 'аудио', 'трек'],
  ['plugin', 'plugins', 'skill', 'skills', 'скилл', 'навык', 'плагин', 'плагины'],
  ['forum', 'форум', 'обсуждения'],
  ['storage', 'хранилище'],
  ['sync', 'синхронизация', 'обновление'],
  ['doc', 'docs', 'документ', 'документация', 'инструкция']
];
const SYN_MAP = new Map<string, string[]>();
for (const grp of SYN_GROUPS) {
  for (const w of grp) {
    const k = w.toLowerCase();
    const cur = SYN_MAP.get(k) || [];
    SYN_MAP.set(k, [...new Set([...cur, ...grp])]);
  }
}

/** Слова, которые в тегах не нужны (служебные части пути). */
const GENERIC_WORDS = new Set([
  'src', 'app', 'apps', 'lib', 'index', 'main', 'mod', 'utils', 'util', 'common', 'shared', 'types', 'type',
  'hooks', 'hook', 'store', 'stores', 'state', 'public', 'assets', 'static', 'dist', 'build', 'packages', 'package',
  'js', 'ts', 'tsx', 'jsx', 'mjs', 'cjs', 'json', 'css', 'scss', 'html', 'md', 'txt'
]);

/** Русские подписи для частых слов пути (для описаний). */
const RU_WORDS: Record<string, string> = {
  telegram: 'Telegram', tg: 'Telegram', call: 'звонок', calls: 'звонки', voice: 'голос', tts: 'озвучка', stt: 'распознавание',
  chat: 'чат', chats: 'чаты', message: 'сообщение', messages: 'сообщения', bot: 'бот', bots: 'боты',
  settings: 'настройки', setting: 'настройка', screen: 'экран', component: 'компонент', components: 'компоненты',
  tool: 'инструмент', tools: 'инструменты', server: 'сервер', client: 'клиент', auth: 'авторизация',
  login: 'вход', storage: 'хранилище', cloud: 'облако', sync: 'синхронизация', map: 'карта', project: 'проект',
  projects: 'проекты', agent: 'агент', memory: 'память', vmemory: 'память', drive: 'диск', hosting: 'хостинг',
  mail: 'почта', email: 'почта', search: 'поиск', image: 'изображение', images: 'изображения', photo: 'фото',
  video: 'видео', style: 'стили', styles: 'стили', css: 'стили', test: 'тест', tests: 'тесты',
  config: 'конфигурация', api: 'API', db: 'база', planner: 'календарь', schedule: 'расписание',
  tasks: 'задачи', task: 'задача', forum: 'форум', library: 'библиотека', brand: 'бренд', icons: 'иконки',
  landing: 'лендинг', page: 'страница', pages: 'страницы', router: 'маршруты', bridge: 'мост',
  workspace: 'рабочая область', sandbox: 'песочница', dev: 'разработка', studio: 'студия', ui: 'интерфейс',
  panel: 'панель', modal: 'окно', menu: 'меню', bar: 'панель', card: 'карточка', cards: 'карточки',
  local: 'локальный', remote: 'удалённый', public: 'публичный', private: 'приватный',
  integration: 'интеграция', integrations: 'интеграции', instagram: 'Instagram', ig: 'Instagram',
  yandex: 'Яндекс', google: 'Google', vk: 'VK', tiktok: 'TikTok', threads: 'Threads', github: 'GitHub',
  cloudflare: 'Cloudflare', mini: 'мини', key: 'ключ', keys: 'ключи', ai: 'ИИ',
  account: 'аккаунт', accounts: 'аккаунты', profile: 'профиль', user: 'пользователь', users: 'пользователи',
  route: 'маршрут', routes: 'маршруты', routing: 'маршрутизация', release: 'релиз', update: 'обновление',
  media: 'медиа', upload: 'загрузка'
};

function splitWords(raw: string): string[] {
  return String(raw ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-zа-яё0-9]+/i)
    .filter((w) => w.length > 1);
}

function ruWord(w: string): string {
  return RU_WORDS[w] || w;
}

function stem(w: string): string {
  return w.length >= 5 ? w.slice(0, 5) : w.length >= 4 ? w.slice(0, 4) : w;
}

/** Слова запроса и их синонимы (рус/англ, по корню). */
export function expandQueryWord(t: string): string[] {
  const low = String(t ?? '').toLowerCase();
  const out = new Set<string>([low]);
  const st = stem(low);
  for (const [key, group] of SYN_MAP) {
    if (key === low || key.startsWith(low) || low.startsWith(key) || (st.length >= 3 && key.startsWith(st))) {
      for (const g of group) out.add(g.toLowerCase());
      if (out.size > 24) break;
    }
  }
  return [...out].slice(0, 20);
}

function kindTags(path: string, dir: boolean): string[] {
  const p = normPath(path);
  const base = baseName(p).toLowerCase();
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : '';
  const out: string[] = [];
  if (dir) out.push('папка');
  if (['tsx', 'jsx'].includes(ext)) out.push('компонент', 'react');
  else if (['ts', 'mts', 'cts'].includes(ext)) out.push('модуль', 'typescript');
  else if (['js', 'mjs', 'cjs'].includes(ext)) out.push('скрипт', 'javascript');
  else if (['css', 'scss', 'less'].includes(ext)) out.push('стили', 'css');
  else if (['html', 'htm'].includes(ext)) out.push('страница', 'html');
  else if (ext === 'json') out.push('данные', 'json');
  else if (ext === 'md') out.push('документация');
  else if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico'].includes(ext)) out.push('изображение');
  else if (['woff', 'woff2', 'ttf', 'otf'].includes(ext)) out.push('шрифт');
  else if (['sh', 'bat', 'ps1'].includes(ext)) out.push('скрипт');
  if (/\.(test|spec)\./.test(base)) out.push('тест');
  const segs = p.toLowerCase().split('/');
  if (segs.includes('server')) out.push('сервер');
  if (segs.includes('web') || segs.includes('client') || segs.includes('frontend')) out.push('веб', 'клиент');
  if (segs.includes('components')) out.push('компонент');
  if (segs.includes('styles')) out.push('стили');
  if (segs.includes('lib') || segs.includes('utils')) out.push('модуль');
  if (segs.includes('tests') || segs.includes('test')) out.push('тесты');
  if (segs.includes('landing')) out.push('лендинг');
  if (segs.includes('docs')) out.push('документация');
  if (segs.includes('scripts')) out.push('скрипт');
  if (segs.includes('e2e') || segs.includes('spec')) out.push('тесты');
  return out;
}

/** Теги файла для умного поиска: слова пути, русские переводы, тип и роль папки. */
export function autoTags(path: string, dir = false): string[] {
  const p = normPath(path);
  const segs = p.split('/');
  const out: string[] = [];
  const add = (w: string): void => {
    const t = oneLine(w).toLowerCase();
    if (!t || t.length < 2 || t.length > 40 || out.includes(t)) return;
    out.push(t);
  };
  for (const seg of segs) {
    for (const w of splitWords(seg)) {
      if (GENERIC_WORDS.has(w)) continue;
      add(w);
      const ru = RU_WORDS[w];
      if (ru) add(ru);
      if (out.length >= 14) break;
    }
    if (out.length >= 14) break;
  }
  for (const t of kindTags(p, dir)) add(t);
  return out.slice(0, 16);
}

/** Черновое однострочное описание по пути, имени и расширению (с русскими словами). */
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
  let role = '';
  switch (ext) {
    case 'tsx':
    case 'jsx':
      role = 'Компонент интерфейса';
      break;
    case 'ts':
    case 'mts':
    case 'cts':
      role = 'Модуль TypeScript';
      break;
    case 'js':
    case 'mjs':
    case 'cjs':
      role = 'Скрипт JavaScript';
      break;
    case 'css':
    case 'scss':
    case 'less':
      role = 'Стили';
      break;
    case 'html':
    case 'htm':
      role = 'HTML-страница';
      break;
    case 'json':
      role = 'Данные JSON';
      break;
    case 'md':
      role = 'Документация';
      break;
    case 'yml':
    case 'yaml':
      role = 'Конфигурация YAML';
      break;
    case 'sh':
    case 'bat':
    case 'ps1':
      role = 'Скрипт командной строки';
      break;
    case 'rs':
      role = 'Код на Rust';
      break;
    case 'py':
      role = 'Скрипт Python';
      break;
    case 'svg':
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'gif':
      role = 'Изображение';
      break;
    case 'ico':
      role = 'Иконка';
      break;
    case 'woff':
    case 'woff2':
    case 'ttf':
      role = 'Шрифт';
      break;
    case 'txt':
      role = 'Текстовый файл';
      break;
    default:
      role = 'Файл «' + name + '»';
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico', 'woff', 'woff2', 'ttf', 'otf'].includes(ext)) return role;
  const nameNoExt = lower.replace(/\.[^.]+$/, '');
  const words = splitWords(nameNoExt).filter((w) => !GENERIC_WORDS.has(w) && w.length >= 2);
  const phrase = words.map(ruWord).filter(Boolean).join(' ');
  if (!phrase) return role;
  const desc = role + ' · ' + phrase;
  return clip(desc, DESC_MAX);
}

/** Файлы и папки открытого проекта: с диска сервера, иначе из проекта в браузере. */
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

function summarize(key: string, entries: MapEntry[], source: 'server' | 'browser', outside: MapEntry[]): MapData {
  const described = entries.filter((e) => !!e.desc).length;
  const auto = entries.filter((e) => !!e.auto && !!e.desc).length;
  return {
    key,
    label: mapLabel(),
    entries,
    outside,
    total: entries.length,
    described,
    auto,
    outsideTotal: outside.length,
    source
  };
}

let syncing: Promise<MapData> | null = null;

async function doSync(): Promise<MapData> {
  const key = mapKey();
  const { files, source } = await mapFiles();
  const all = readAll();
  const prevEntries = all[key]?.entries ?? [];
  const prev = new Map(prevEntries.map((e) => [e.path, e]));
  const now = Date.now();
  const seen = new Set<string>();
  const entries: MapEntry[] = files.map((f) => {
    seen.add(f.path);
    const old = prev.get(f.path);
    const manual = !!old && !old.auto && !!old.desc;
    const autoT = autoTags(f.path, f.dir);
    const tags = manual ? [...new Set([...autoT, ...(old!.tags ?? [])])].slice(0, 20) : autoT;
    return {
      path: f.path,
      dir: f.dir,
      desc: manual ? old!.desc : autoDesc(f.path, f.dir),
      auto: !manual,
      tags,
      at: old?.at ?? now
    };
  });
  // Описанные вручную записи, которых сейчас нет среди файлов проекта, не теряем.
  for (const e of prevEntries) {
    if (seen.has(e.path) || e.auto) continue;
    const tags = [...new Set([...(e.tags ?? []), ...autoTags(e.path, !!e.dir)])].slice(0, 20);
    entries.push({ path: e.path, dir: !!e.dir, desc: e.desc, auto: false, tags, at: e.at ?? now });
  }
  const sorted = sortEntries(entries).slice(0, MAX_ENTRIES);
  all[key] = { at: now, entries: sorted };
  writeAll(all);
  return summarize(key, sorted, source, outsideOf(all));
}

/** Собрать карту проекта заново по файлам: описания пользователя сохраняются. */
export function mapSync(): Promise<MapData> {
  if (syncing) return syncing;
  syncing = doSync().finally(() => {
    syncing = null;
  });
  return syncing;
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;

/** Пересобрать карту в фоне после правок (короткая задержка, повторы сливаются). */
export function scheduleMapSync(delayMs = 1200): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void mapSync().catch(() => {
      /* тихо: карта обновится при следующем открытии или вызове */
    });
  }, Math.max(200, Math.round(Number(delayMs) || 1200)));
}

/** Прочитать карту открытого проекта; если её ещё нет или она устарела — пересобрать. */
export async function mapLoad(opts: { fresh?: boolean } = {}): Promise<MapData> {
  const key = mapKey();
  const all = readAll();
  const saved = all[key];
  if (!saved) return mapSync();
  if (opts.fresh !== false && Date.now() - (saved.at || 0) > STALE_MS) {
    try {
      return await mapSync();
    } catch {
      /* покажем сохранённое */
    }
  }
  const { source } = await mapFiles();
  return summarize(key, saved.entries, source, outsideOf(all));
}

/** Записать касание файлов вне проекта (компьютер, песочница, глобальные пути). */
export function mapNoteTouches(items: MapTouch[]): number {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return 0;
  const st = useDevStudio.getState();
  const dir = normPath(st.dir);
  const all = readAll();
  const out = (all[OUTSIDE_KEY]?.entries ?? []).filter((e) => e.outside).slice();
  const now = Date.now();
  let changed = 0;
  for (const raw of list) {
    const p = normPath(raw?.path);
    if (!p || p.length > 260) continue;
    if (dir && isInsideDir(p, dir)) continue; // файл проекта — его подхватит mapSync
    if (SYSTEM_PATH.test(p)) continue;
    if (p.split('/').some((seg) => SKIP_SEG.test(seg))) continue;
    const name = baseName(p);
    const isDir = raw.dir ?? !name.includes('.');
    const op = String(raw.op || 'edit').toLowerCase();
    const src = String(raw.src || 'agent').toLowerCase();
    const note = clip(oneLine(raw.note), NOTE_MAX);
    const desc = raw.desc ? clip(oneLine(raw.desc), DESC_MAX) : '';
    let e = out.find((x) => x.path === p);
    if (e) {
      e.at = now;
      e.outside = true;
      e.dir = isDir;
      if (op) e.op = op;
      if (src) e.src = src;
      if (note) e.note = note;
      if (desc) {
        e.desc = desc;
        e.auto = false;
      } else if (!e.desc) {
        e.desc = autoDesc(p, isDir);
        e.auto = true;
      }
    } else {
      e = {
        path: p,
        dir: isDir,
        desc: desc || autoDesc(p, isDir),
        auto: !desc,
        at: now,
        outside: true,
        op,
        src,
        ...(note ? { note } : {})
      };
      out.push(e);
    }
    changed++;
  }
  if (!changed) return 0;
  out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  all[OUTSIDE_KEY] = { at: now, entries: out.slice(0, MAX_OUTSIDE) };
  writeAll(all);
  return changed;
}

interface CmdToken {
  raw: string;
  redirect: boolean;
}

const PATH_VERBS =
  /^(mkdir|rmdir|rm|del|erase|unlink|touch|cp|copy|mv|move|ren|rename|tee|chmod|unzip|new-item|set-content|add-content|out-file|remove-item)$/i;

function cmdTokens(cmd: string): CmdToken[] {
  const out: CmdToken[] = [];
  const re = /("[^"]*"|'[^']*'|[^\s|;&<>()]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cmd))) {
    const raw = m[1].replace(/^["']|["']$/g, '');
    if (!raw || /^(&&|\|\||[;&|])$/.test(raw)) continue;
    const before = cmd.slice(Math.max(0, m.index - 2), m.index);
    out.push({ raw, redirect: />\s*$/.test(before) });
  }
  return out;
}

function looksLikePathToken(t: string): boolean {
  if (!t || t.length > 240) return false;
  if (t.startsWith('-')) return false;
  if (t.includes('://')) return false;
  if (/[<>|*?"]/.test(t)) return false;
  if (/^[$%].*[$%]$/.test(t)) return false;
  if (/^[a-zA-Z]:[\\/]/.test(t) || t.startsWith('/') || t.startsWith('~/') || t.startsWith('./') || t.startsWith('../')) return true;
  if (t.includes('/') || t.includes('\\')) return true;
  return /^[\w\u0400-\u04FF.-]+\.[A-Za-z0-9]{1,8}$/.test(t);
}

function resolveToken(t: string, base: string): string {
  const p = normPath(t);
  if (!p) return '';
  if (/^[a-zA-Z]:\//.test(p) || p.startsWith('/') || p.startsWith('~/')) return p;
  if (!base) return p;
  return joinPath(base, p.replace(/^\.\//, ''));
}

function looksMutating(cmd: string): boolean {
  const c = cmd.toLowerCase();
  if (/(^|[^<])>>?\s*[^\s&|]/.test(c)) return true;
  return (
    /(^|[\s;&|(])(rm|del|erase|rmdir|remove-item|mkdir|touch|cp|copy|mv|move|ren|rename|tee|chmod|ln|unzip|tar|sed\s+-i|set-content|add-content|out-file|new-item|wget)\b/.test(c) ||
    /(^|[\s;&|(])curl\s+[^|]*-o\b/.test(c) ||
    /(^|[\s;&|(])(npm|pnpm|yarn)\s+(i|install|ci|add|remove|uninstall|update)\b/.test(c) ||
    /(^|[\s;&|(])pip\s+install\b/.test(c) ||
    /(^|[\s;&|(])git\s+(clone|pull|checkout|reset|merge|rebase|commit|add|rm|mv|clean)\b/.test(c)
  );
}

function cmdVerbOp(verb: string): string {
  if (/^(rm|del|erase|rmdir|unlink|remove-item)$/i.test(verb)) return 'delete';
  if (/^(mkdir|touch|new-item)$/i.test(verb)) return 'create';
  return 'edit';
}

function cmdOp(cmd: string): string {
  const c = cmd.toLowerCase();
  if (/(^|[\s;&|(])(rm|del|erase|rmdir|remove-item|unlink)\b/.test(c)) return 'delete';
  if (/(^|[\s;&|(])(mkdir|touch|new-item)\b/.test(c)) return 'create';
  return 'edit';
}

/**
 * Разобрать команду терминала (computer exec, sandbox exec, dev exec) и записать
 * в карту файлы и папки вне проекта, которые она меняет. Без изменяющих команд
 * (ls, cat, git status…) ничего не пишем, чтобы не засорять карту.
 */
export function mapNoteCommand(cmd: unknown, cwd: unknown, src = 'computer'): number {
  const text = String(cmd ?? '').trim();
  if (!text) return 0;
  const clean = text
    .replace(/\d?>\s*\/dev\/null/g, '')
    .replace(/\d?>&\d/g, '')
    .trim();
  if (!looksMutating(clean)) return 0;
  const base = normPath(cwd);
  const note = clip(oneLine(text), NOTE_MAX);
  const touches: MapTouch[] = [];
  let verb = '';
  for (const tok of cmdTokens(clean)) {
    const t = tok.raw;
    if (/^-/.test(t)) continue;
    if (PATH_VERBS.test(t)) {
      verb = t;
      continue;
    }
    const byPath = looksLikePathToken(t);
    const byVerb = !!verb && /^[\w\u0400-\u04FF.-]{1,120}$/.test(t) && !/^[a-z]+=/i.test(t);
    if (!byPath && !byVerb) {
      if (!/^(cd|git|npm|npx|pnpm|yarn|pip|node|python|python3|echo|sh|bash|sudo|cmd|powershell|pwsh)$/i.test(t)) verb = '';
      continue;
    }
    const abs = resolveToken(t, base);
    if (!abs) continue;
    const op = tok.redirect ? 'edit' : verb ? cmdVerbOp(verb) : cmdOp(clean);
    const isDir = /^(mkdir|new-item)$/i.test(verb) && !/\.[A-Za-z0-9]{1,8}$/.test(abs);
    touches.push({ path: abs, op, src, note, ...(isDir ? { dir: true } : {}) });
    verb = '';
  }
  if (!touches.length && base) {
    // Команда без явных путей (npm install и т. п.): отмечаем папку, где она шла.
    touches.push({ path: base, op: 'cmd', src, note, dir: true });
  }
  return mapNoteTouches(touches);
}

/** Записать или поправить однострочное описание файла (auto снимается). */
export function mapSetDesc(path: unknown, desc: unknown, tags?: unknown): MapEntry | null {
  const p = normPath(path);
  if (!p) return null;
  const key = mapKey();
  const all = readAll();
  const d = clip(oneLine(desc), DESC_MAX);
  const extraTags = Array.isArray(tags)
    ? (tags as unknown[]).map((t) => oneLine(t).toLowerCase()).filter((t) => t && t.length <= 40)
    : [];
  const now = Date.now();
  const projectList = (all[key]?.entries ?? []).slice();
  const outside = (all[OUTSIDE_KEY]?.entries ?? []).filter((e) => e.outside).slice();
  const i = projectList.findIndex((e) => e.path === p);
  let out: MapEntry;
  const mergeTags = (base: MapEntry): string[] => {
    const auto = autoTags(p, !!base.dir);
    return [...new Set([...auto, ...extraTags, ...(base.tags ?? [])])].slice(0, 20);
  };
  if (i >= 0) {
    out = { ...projectList[i], desc: d, auto: false, at: now, tags: mergeTags(projectList[i]) };
    projectList[i] = out;
    all[key] = { at: now, entries: sortEntries(projectList).slice(0, MAX_ENTRIES) };
  } else {
    const j = outside.findIndex((e) => e.path === p);
    if (j >= 0) {
      out = { ...outside[j], desc: d, auto: false, at: now, outside: true, tags: mergeTags(outside[j]) };
      outside[j] = out;
      outside.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
      all[OUTSIDE_KEY] = { at: now, entries: outside.slice(0, MAX_OUTSIDE) };
    } else {
      const st = useDevStudio.getState();
      const dir = normPath(st.dir);
      const isOut = !!(dir && !isInsideDir(p, dir));
      const name = baseName(p);
      const isDir = !name.includes('.');
      if (isOut) {
        out = {
          path: p,
          desc: d,
          dir: isDir,
          auto: false,
          tags: [...new Set([...autoTags(p, isDir), ...extraTags])].slice(0, 20),
          at: now,
          outside: true,
          op: 'edit',
          src: 'manual'
        };
        outside.push(out);
        all[OUTSIDE_KEY] = { at: now, entries: outside.slice(0, MAX_OUTSIDE) };
      } else {
        out = { path: p, desc: d, dir: isDir, auto: false, tags: [...new Set([...autoTags(p, isDir), ...extraTags])].slice(0, 20), at: now };
        projectList.push(out);
        all[key] = { at: now, entries: sortEntries(projectList).slice(0, MAX_ENTRIES) };
      }
    }
  }
  writeAll(all);
  return out;
}

/** Пакетная разметка: несколько файлов за один вызов (desc и/или tags). */
export function mapSetMany(items: unknown): { count: number; items: MapEntry[] } {
  const list = Array.isArray(items) ? items : [];
  const out: MapEntry[] = [];
  for (const raw of list.slice(0, 120)) {
    const it = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const p = normPath(it.path ?? it.file ?? '');
    if (!p) continue;
    const desc = oneLine(it.desc ?? it.description ?? '');
    const existing = (readAll()[mapKey()]?.entries ?? []).find((e) => e.path === p) ?? (readAll()[OUTSIDE_KEY]?.entries ?? []).find((e) => e.path === p);
    if (!desc && !Array.isArray(it.tags)) continue;
    const saved = mapSetDesc(p, desc || existing?.desc || autoDesc(p, !!existing?.dir), it.tags);
    if (saved) out.push(saved);
  }
  return { count: out.length, items: out };
}

/** Переразметить все файлы: свежие авто-описания и теги по пути, папке и расширению; ручные описания сохраняются. */
export async function mapRetag(): Promise<MapData> {
  const data = await mapSync();
  const key = mapKey();
  const all = readAll();
  const entries = (all[key]?.entries ?? data.entries).map((e) => {
    const autoT = autoTags(e.path, !!e.dir);
    const manual = !e.auto && !!e.desc;
    return {
      ...e,
      desc: manual ? e.desc : autoDesc(e.path, !!e.dir),
      auto: !manual,
      tags: [...new Set([...autoT, ...(e.tags ?? [])])].slice(0, 20)
    };
  });
  all[key] = { at: Date.now(), entries };
  const out = (all[OUTSIDE_KEY]?.entries ?? []).map((e) => {
    const autoT = autoTags(e.path, !!e.dir);
    const manual = !e.auto && !!e.desc;
    return {
      ...e,
      desc: manual ? e.desc : autoDesc(e.path, !!e.dir),
      auto: !manual,
      tags: [...new Set([...autoT, ...(e.tags ?? [])])].slice(0, 20)
    };
  });
  if (out.length) all[OUTSIDE_KEY] = { at: Date.now(), entries: out.slice(0, MAX_OUTSIDE) };
  writeAll(all);
  bump();
  return { ...data, entries, outside: out, described: entries.filter((e) => !!e.desc).length, auto: entries.filter((e) => !!e.auto && !!e.desc).length, outsideTotal: out.length };
}

/** Убрать файл из карты (из проекта или из «вне проекта»; сам файл не трогается). */
export function mapRemove(path: unknown): boolean {
  const p = normPath(path);
  if (!p) return false;
  const key = mapKey();
  const all = readAll();
  let changed = false;
  const list = all[key]?.entries ?? [];
  const next = list.filter((e) => e.path !== p);
  if (next.length !== list.length) {
    all[key] = { at: Date.now(), entries: next };
    changed = true;
  }
  const out = all[OUTSIDE_KEY]?.entries ?? [];
  const nextOut = out.filter((e) => e.path !== p);
  if (nextOut.length !== out.length) {
    all[OUTSIDE_KEY] = { at: Date.now(), entries: nextOut };
    changed = true;
  }
  if (!changed) return false;
  writeAll(all);
  return true;
}

/**
 * Умный поиск по карте: слова запроса и их рус/англ синонимы ищутся по пути,
 * имени файла, описанию и тегам; допускаются частичные совпадения (ранжируются
 * по числу совпавших слов и весу поля). Возвращает подходящие записи по убыванию релевантности.
 */
export function mapSearch(entries: MapEntry[], query: string): MapEntry[] {
  const qRaw = oneLine(query).toLowerCase();
  if (!qRaw) return entries;
  const qTokens = splitWords(qRaw).filter((w) => w.length >= 2);
  if (!qTokens.length) return entries;
  const expanded = qTokens.map((t) => ({ t, alts: expandQueryWord(t) }));
  const minMatch = qTokens.length >= 3 ? 2 : 1;
  const scored: { e: MapEntry; s: number }[] = [];
  for (const e of entries) {
    const path = normPath(e.path).toLowerCase();
    const base = baseName(path);
    const words = splitWords(e.path);
    const wordSet = new Set(words);
    const desc = oneLine(e.desc).toLowerCase();
    const tagSet = new Set((e.tags ?? []).map((t) => t.toLowerCase()));
    let matched = 0;
    let score = 0;
    for (const { t, alts } of expanded) {
      let best = 0;
      for (const alt of alts) {
        if (!alt) continue;
        if (wordSet.has(alt) || tagSet.has(alt)) best = Math.max(best, 5);
        else if (base.includes(alt)) best = Math.max(best, 4.4);
        else if (path.includes(alt)) best = Math.max(best, 3.2);
        else if (desc.includes(alt)) best = Math.max(best, 2.4);
        else if (
          alt.length >= 4 &&
          words.some(
            (w) =>
              w.startsWith(alt.slice(0, Math.min(4, alt.length))) ||
              alt.startsWith(w.slice(0, Math.min(4, w.length)))
          )
        ) {
          best = Math.max(best, 1.9);
        }
      }
      if (best > 0) {
        matched++;
        score += best * (alts.some((a) => a === t) ? 1.2 : 1);
      }
    }
    if (!matched || matched < minMatch) continue;
    if (path.includes(qRaw) || desc.includes(qRaw)) score += 6;
    if (matched === qTokens.length) score += 4;
    score += Math.max(0, 1 - path.length / 400);
    if (e.dir) score -= 0.4;
    scored.push({ e, s: score });
  }
  scored.sort((a, b) => b.s - a.s || a.e.path.localeCompare(b.e.path, 'ru'));
  return scored.map((x) => x.e);
}

/** Однострочная запись карты для чата и агента. */
export function mapLine(e: MapEntry): string {
  const meta = e.outside
    ? ' [вне проекта' +
      (e.src ? ', ' + srcLabel(e.src) : '') +
      (e.op ? ', ' + opLabel(e.op) : '') +
      ']'
    : '';
  const tagTxt = (e.tags ?? []).slice(0, 6).map((t) => '#' + t).join(' ');
  return e.path + (e.dir ? '/' : '') + ' — ' + (e.desc || 'без описания') + (tagTxt ? ' · ' + tagTxt : '') + meta;
}

/** Текст карты: заголовок, счётчики, строки «путь — описание» проекта и файлов вне проекта. */
export function mapText(
  data: MapData,
  opts: { query?: string; prefix?: string; limit?: number } = {}
): string {
  const query = oneLine(opts.query);
  const prefix = normPath(opts.prefix);
  let list = data.entries;
  if (prefix) list = list.filter((e) => e.path === prefix || e.path.startsWith(prefix + '/'));
  if (query) list = mapSearch(list, query);
  let outList = data.outside ?? [];
  if (query) outList = mapSearch(outList, query);
  if (prefix) {
    outList = outList.filter(
      (e) => e.path === prefix || e.path.startsWith(prefix + '/') || e.path.toLowerCase().includes(prefix.toLowerCase())
    );
  }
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
    (data.outsideTotal ? ', вне проекта ' + data.outsideTotal : '') +
    (query || prefix ? '; показано ' + (list.length + outList.length) : '') +
    (data.source === 'browser' ? '; источник: проект в браузере' : '') +
    '.';
  const parts: string[] = [head];
  if (list.length) parts.push(list.slice(0, limit).map((e) => '  ' + mapLine(e)).join('\n'));
  else parts.push('Ничего не нашлось.');
  if (outList.length) {
    const oLimit = query || prefix ? limit : Math.min(30, limit);
    parts.push(
      'Вне проекта (трогает мини-чат): ' +
        outList.length +
        '\n' +
        outList.slice(0, oLimit).map((e) => '  ' + mapLine(e)).join('\n') +
        (outList.length > oLimit ? '\n… ещё ' + (outList.length - oLimit) : '')
    );
  }
  if (list.length > limit) parts.push('… ещё ' + (list.length - limit) + ' — уточни запрос или увеличь limit');
  return parts.join('\n');
}

export const PROJECTMAP_TOOL_SCHEMA: ToolSchema = {
  name: 'projectmap',
  description:
    'Карта проекта: ВСЕ файлы и папки открытого проекта с описанием и тегами (#telegram #звонки #стили …), плюс файлы вне проекта — на компьютере и в песочнице, которые трогал мини-чат. ' +
    'Авторазметка ставит описание и теги по пути, папке и расширению (рус/англ словарь); ручные описания и теги сохраняются. Карта обновляется сама после правок и команд. ' +
    'action: find/search — УМНЫЙ ПОИСК: query или queries:[…] (до 8 запросов за один вызов) по путям, описаниям и тегам с синонимами и частичными совпадениями; возвращает пачку подходящих файлов по каждому запросу (scope: all|project|outside, prefix, limit); ' +
    'show (query, prefix, limit) — карта или её часть; set (path, desc, tags) — описать файл; setmany (items:[{path,desc,tags}]) — разметить пачку файлов одним вызовом; ' +
    'retag — переразметить все файлы (свежие авто-описания и теги); remove (path); sync — пересобрать; stats — покрытие; outside — только файлы вне проекта. ' +
    'Когда нужно найти файлы по смыслу или пачкой — один раз projectmap find queries:[…], затем читай нужные через dev read.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'find | search | show | setmany | set | retag | remove | sync | stats | outside' },
      query: { type: 'string', description: 'Что найти: слова/фраза по смыслу, пути, описанию или тегам (find, search, show)' },
      queries: { type: 'array', items: { type: 'string' }, description: 'Несколько поисковых запросов сразу (find/search, до 8) — пачка файлов за один вызов' },
      scope: { type: 'string', description: 'Где искать (find/search): all (по умолчанию) | project | outside' },
      prefix: { type: 'string', description: 'Папка-префикс, например apps/web (show, find)' },
      limit: { type: 'number', description: 'Сколько результатов на запрос (find, по умолчанию 10) или строк (show, 80)' },
      path: { type: 'string', description: 'Путь файла в проекте или вне его (set, remove)' },
      desc: { type: 'string', description: 'Однострочное описание файла (set, items)' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Теги файла для поиска (set, например ["telegram","звонки"])' },
      items: {
        type: 'array',
        description: 'Для setmany: список [{path, desc?, tags?}] — разметить пачку файлов одним вызовом (до 120)',
        items: { type: 'object' }
      }
    },
    required: ['action']
  }
};

/** Инструмент агента projectmap: чтение карты, поиск и правка описаний. */
export async function runMapAction(action: string, input: Record<string, unknown>): Promise<string> {
  const act = oneLine(action || 'show').toLowerCase();
  if (act === 'search' || act === 'find' || act === 'findmany' || act === 'smart') {
    const data = await mapLoad();
    const rawQueries = Array.isArray(input?.queries)
      ? (input.queries as unknown[]).map((q) => oneLine(q)).filter(Boolean)
      : [];
    const single = oneLine(input?.query ?? input?.q);
    const queries = (rawQueries.length ? rawQueries : single ? [single] : []).slice(0, 8);
    if (!queries.length) {
      return 'Укажи query или queries:[…] — что найти (слова темы, синонимы, имя файла, тег). Поиск умный: рус/англ синонимы и частичные совпадения по путям, описаниям и тегам.';
    }
    const scope = oneLine(input?.scope).toLowerCase();
    const prefix = normPath(input?.prefix);
    const perQuery = Math.max(1, Math.min(30, Math.round(Number(input?.limit) || 10)));
    const pool =
      scope === 'outside' ? data.outside : scope === 'project' ? data.entries : [...data.entries, ...data.outside];
    const filtered = prefix
      ? pool.filter((e) => e.path === prefix || e.path.startsWith(prefix + '/') || e.path.toLowerCase().includes(prefix.toLowerCase()))
      : pool;
    const seen = new Set<string>();
    const blocks: string[] = [];
    let totalFound = 0;
    let outFound = 0;
    for (const q of queries) {
      const hits = mapSearch(filtered, q).filter((e) => {
        if (seen.has(e.path)) return false;
        seen.add(e.path);
        return true;
      });
      if (!hits.length) {
        blocks.push('Запрос «' + clip(q, 90) + '»: ничего не нашлось — попробуй другие слова, синоним или scope=outside.');
        continue;
      }
      totalFound += hits.length;
      outFound += hits.filter((e) => e.outside).length;
      const show = hits.slice(0, perQuery);
      const rest = hits.length > show.length ? '\n  … ещё ' + (hits.length - show.length) + ' — уточни запрос или увеличь limit' : '';
      blocks.push(
        'Запрос «' + clip(q, 90) + '»: найдено ' + hits.length + '\n' +
          show.map((e) => '  ' + mapLine(e)).join('\n') +
          rest
      );
    }
    return clip(
      'Умный поиск по карте «' + data.label + '»: запросов ' + queries.length + ', показано файлов ' + totalFound +
        (outFound ? ' (из них вне проекта ' + outFound + ')' : '') +
        (scope ? ' · область: ' + scope : '') +
        '.\n\n' + blocks.join('\n\n') +
        '\n\nДальше: читай выбранные файлы через dev read (path); уточнить поиск — снова projectmap find.',
      9000
    );
  }
  if (act === 'outside' || act === 'external') {
    const data = await mapLoad();
    if (!data.outside.length) {
      return 'Файлов вне проекта (на компьютере и в песочнице) карта пока не знает: мини-чат ещё не менял их.';
    }
    const limit = Math.max(1, Math.min(200, Math.round(Number(input?.limit) || 60)));
    const query = oneLine(input?.query ?? input?.q);
    const list = query ? mapSearch(data.outside, query) : data.outside;
    if (!list.length) return 'Вне проекта по запросу «' + clip(query, 80) + '» ничего не нашлось (' + data.outsideTotal + ' записей).';
    const lines = list.slice(0, limit).map((e) => '  ' + mapLine(e));
    const rest = list.length > limit ? '\n… ещё ' + (list.length - limit) : '';
    return clip(
      'Вне проекта (трогает мини-чат): ' + list.length + ' из ' + data.outsideTotal + '.\n' + lines.join('\n') + rest,
      6000
    );
  }
  if (act === 'set') {
    const path = normPath(input?.path);
    if (!path) return 'Для set нужен path — путь файла в проекте или вне его.';
    const desc = oneLine(input?.desc ?? input?.description);
    const tags = input?.tags;
    if (!desc) return 'Для set нужен desc — однострочное описание файла.';
    // карта должна существовать: если её ещё не собирали, сначала собираем
    const data = await mapLoad();
    const before = data.entries.find((e) => e.path === path) ?? data.outside.find((e) => e.path === path);
    const saved = mapSetDesc(path, desc, tags);
    if (!saved) return 'Не удалось записать описание для ' + path + '.';
    const tagTxt = (saved.tags ?? []).slice(0, 8).map((t) => '#' + t).join(' ');
    return (
      (before ? 'Описание обновлено' : 'В карту добавлено') +
      ': ' +
      saved.path +
      (saved.dir ? '/' : '') +
      ' — ' +
      saved.desc +
      (tagTxt ? ' · ' + tagTxt : '') +
      (saved.outside ? ' (вне проекта)' : ' (описано ' + data.described + ' из ' + data.total + ')') +
      '.'
    );
  }
  if (act === 'setmany' || act === 'bulk' || act === 'annotate' || act === 'mark') {
    let items: unknown = input?.items ?? input?.files;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = null;
      }
    }
    if (!Array.isArray(items) || !items.length) {
      return 'Для setmany нужен items: [{"path":"…","desc":"…","tags":["…"]}] (до 120 файлов за вызов).';
    }
    await mapLoad();
    const res = mapSetMany(items);
    const sample = res.items.slice(0, 12).map((e) => '  ' + mapLine(e)).join('\n');
    return clip(
      'Разметил файлов: ' + res.count + ' из ' + items.length + ' (описание и теги сохранены; ручные описания сохраняются при sync).\n' +
        sample +
        (res.items.length > 12 ? '\n  … ещё ' + (res.items.length - 12) : ''),
      5000
    );
  }
  if (act === 'retag' || act === 'autotag' || act === 'markall' || act === 'reauto') {
    const data = await mapRetag();
    const sample = data.entries.slice(0, 12).map((e) => '  ' + mapLine(e)).join('\n');
    return clip(
      'Авторазметка обновлена по всем файлам: описание и теги по пути, папке и расширению (ручные описания сохранены).\n' +
        'Карта: ' + data.total + ' записей, с описанием ' + data.described + ' (черновых ' + data.auto + ')' +
        (data.outsideTotal ? ', вне проекта ' + data.outsideTotal : '') + '.\n' +
        sample,
      5000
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
    return clip(
      'Карта пересобрана по файлам: ' +
        data.total +
        ' записей, с описанием ' +
        data.described +
        (data.outsideTotal ? ', вне проекта ' + data.outsideTotal : '') +
        '.\n' +
        mapText(data, { limit: 40 }),
      4000
    );
  }
  if (act === 'stats') {
    const data = await mapLoad();
    const pct = data.total ? Math.round((data.described / data.total) * 100) : 0;
    return (
      'Карта проекта «' +
      data.label +
      '»: всего ' +
      data.total +
      ', с описанием ' +
      data.described +
      ' (' +
      pct +
      '%), черновых ' +
      data.auto +
      ', вне проекта ' +
      data.outsideTotal +
      ', источник: ' +
      (data.source === 'server' ? 'файлы на диске' : 'проект в браузере') +
      '.'
    );
  }
  // show / list / tree — карта целиком или частью
  const data = await mapLoad();
  return clip(
    mapText(data, { query: String(input?.query ?? ''), prefix: String(input?.prefix ?? ''), limit: Number(input?.limit) || 80 }),
    7000
  );
}
