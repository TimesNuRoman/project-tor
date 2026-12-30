export type { UsageBreakdown, UsageSummary } from '@panel/core';
import {
  clearUsageStore,
  normalizeUsageStore,
  recordUsage,
  sumUsage,
  type UsageKind,
  type UsageStore,
  type UsageSummary
} from '@panel/core';

/**
 * Статистика использования в браузере: сколько раз вызывались инструменты
 * агента и как часто открывались возможности приложения.
 * Хранится компактно — счётчики по ключам и по дням, не список событий.
 */
const KEY = 'panel.usage.v1';
const EVENT = 'panel:usage';

let cache: UsageStore | null = null;

function read(): UsageStore {
  if (cache) return cache;
  let store: UsageStore;
  try {
    const raw = localStorage.getItem(KEY);
    store = raw ? normalizeUsageStore(JSON.parse(raw)) : normalizeUsageStore(null);
  } catch {
    store = normalizeUsageStore(null);
  }
  cache = store;
  return store;
}

function write(next: UsageStore): void {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* хранилище недоступно или переполнено — статистика живёт до перезагрузки */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch {
    /* вне браузера */
  }
}

function track(kind: UsageKind, key: string): void {
  try {
    const name = String(key ?? '').trim();
    if (!name) return;
    write(recordUsage(read(), kind, name));
  } catch {
    /* учёт не должен ломать работу приложения */
  }
}

/** Вызов инструмента агентом (встроенного или своего). */
export function trackToolUse(name: string): void {
  track('tool', name);
}

/** Использование возможности приложения: раздел, окно, действие. */
export function trackFeatureUse(key: string): void {
  track('feature', key);
}

export function getUsageSummary(now: number = Date.now()): UsageSummary {
  return sumUsage(read(), now, 7);
}

export function clearUsage(): void {
  write(clearUsageStore());
}

export function subscribeUsage(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

const TOOL_LABELS: Record<string, string> = {
  code: 'Код листа',
  part: 'Части листа',
  html: 'HTML-правка',
  css: 'CSS-правка',
  kit: 'Кит-блоки',
  live: 'Живые страницы',
  browser: 'Браузер',
  dev: 'Dev-среда',
  show: 'Показ в чате',
  photo: 'Фото',
  skill: 'Скиллы',
  pipeline: 'Пайплайны',
  plugin: 'Плагины',
  tool_def: 'Свои инструменты',
  knowledge: 'Знания',
  memory: 'Память',
  search: 'Поиск',
  web_search: 'Веб-поиск',
  batch: 'Пакет вызовов',
  computer: 'Компьютер',
  replay: 'Реплеи',
  github: 'GitHub',
  bugreport: 'Баг-репорт',
  vmemory: 'vMemory',
  hosting: 'Хостинг',
  telegram: 'Телеграм',
  sandbox: 'Песочница',
  planner: 'Календарь и дела',
  schedule: 'Отложенные задания',
  weather: 'Погода',
  project: 'Проекты',
  seo: 'SEO',
  forum: 'Форум',
  notes: 'Заметки',
  read_canvas: 'Чтение холста',
  view_canvas: 'Взгляд на холст',
  inspect_layout: 'Проверка раскладки',
  render_preview: 'Рендер превью',
  take_screenshot: 'Скриншот',
  apply_ops: 'Операции с макетом',
  set_layout: 'Раскладка',
  add_node: 'Добавление узла',
  add_nodes: 'Добавление узлов',
  update_node: 'Правка узла',
  update_nodes: 'Правка узлов',
  delete_node: 'Удаление узла',
  delete_nodes: 'Удаление узлов',
  move_node: 'Перемещение узла',
  move_nodes: 'Перемещение узлов',
  duplicate_nodes: 'Дублирование',
  add_frame: 'Фреймы',
  add_text: 'Текст',
  add_rect: 'Прямоугольники',
  add_ellipse: 'Эллипсы',
  add_image: 'Картинки',
  add_line: 'Линии',
  group: 'Группы',
  ungroup: 'Разгруппировка',
  align: 'Выравнивание',
  distribute: 'Распределение',
  use_skill: 'Применение скилла',
  list_skills: 'Список скиллов'
};

/** Человеческое имя инструмента для карточки на главной. */
export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

const FEATURE_LABELS: Record<string, string> = {
  'screen:editor': 'Редактор',
  'screen:projects': 'Проекты',
  'screen:library': 'Библиотека',
  'screen:storage': 'Хранилище',
  'screen:settings': 'Настройки',
  'screen:forum': 'Форум',
  'screen:notes': 'Заметки',
  'screen:brand': 'Брендбук',
  'screen:icons': 'Иконки',
  'screen:dev': 'Dev-среда',
  'screen:preview': 'Предпросмотр',
  'kit:open': 'Компоненты макета',
  'preview:open': 'Просмотр макета',
  'agent:send': 'Запрос агенту'
};

/** Человеческое имя возможности приложения. */
export function featureLabel(key: string): string {
  return FEATURE_LABELS[key] ?? key;
}
