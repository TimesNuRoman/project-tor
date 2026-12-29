import { useEffect, useState } from 'react';

/**
 * Оформление интерфейса: тема (светлая/тёмная), шрифт и размер текста.
 * Выбор хранится в браузере, применяется через CSS-переменные:
 * --ui-font (стек font-family) и --ui-fs (множитель размера текста).
 */

export interface UiFont {
  id: string;
  label: string;
  /** Полный стек font-family. */
  stack: string;
  hint: string;
}

/** Подобранные интерфейсные шрифты: кириллица, полная линейка начертаний. */
export const UI_FONTS: UiFont[] = [
  {
    id: 'system',
    label: 'Системный',
    hint: 'Как в системе — Helvetica / Arial',
    stack: "'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif"
  },
  {
    id: 'golos',
    label: 'Golos Text',
    hint: 'Российский гротеск для интерфейсов и текста',
    stack: "'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  },
  {
    id: 'manrope',
    label: 'Manrope',
    hint: 'Мягкий геометричный гротеск, хорош в мелком кегле',
    stack: "'Manrope', 'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  },
  {
    id: 'inter',
    label: 'Inter',
    hint: 'Нейтральный и очень читаемый стандарт интерфейсов',
    stack: "'Inter', 'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  },
  {
    id: 'onest',
    label: 'Onest',
    hint: 'Современный округлый гротеск с кириллицей',
    stack: "'Onest', 'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  },
  {
    id: 'montserrat',
    label: 'Montserrat',
    hint: 'Широкий геометричный — заметнее в заголовках',
    stack: "'Montserrat', 'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  },
  {
    id: 'rubik',
    label: 'Rubik',
    hint: 'Мягкие скруглённые углы, дружелюбный характер',
    stack: "'Rubik', 'Golos Text', 'Helvetica Neue', Arial, sans-serif"
  }
];

/** Базовый размер текста интерфейса в px (при нём масштаб 1). */
export const UI_BASE_PX = 13;
export const UI_SIZE_MIN = 11;
export const UI_SIZE_MAX = 17;

const FONT_KEY = 'panel.uiFont';
const SIZE_KEY = 'panel.uiSize';
const THEME_KEY = 'panel.uiTheme';

export type UiTheme = 'light' | 'dark';

export interface UiPrefs {
  theme: UiTheme;
  font: string;
  size: number;
}

function isUiTheme(v: unknown): v is UiTheme {
  return v === 'light' || v === 'dark';
}

export function fontById(id: string): UiFont {
  return UI_FONTS.find((f) => f.id === id) ?? UI_FONTS[0];
}

export function clampUiSize(n: number): number {
  if (!Number.isFinite(n)) return UI_BASE_PX;
  return Math.min(UI_SIZE_MAX, Math.max(UI_SIZE_MIN, Math.round(n)));
}

export function getUiPrefs(): UiPrefs {
  let theme: UiTheme = 'light';
  let font = UI_FONTS[0].id;
  let size = UI_BASE_PX;
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (isUiTheme(t)) theme = t;
    const f = localStorage.getItem(FONT_KEY);
    if (f && UI_FONTS.some((x) => x.id === f)) font = f;
    const s = Number(localStorage.getItem(SIZE_KEY));
    if (Number.isFinite(s) && s > 0) size = clampUiSize(s);
  } catch {
    /* localStorage может быть недоступен */
  }
  return { theme, font, size };
}

/** Применяет настройки к документу: CSS-переменные и data-атрибуты для отладки. */
export function applyUiPrefs(prefs: UiPrefs = getUiPrefs()): UiPrefs {
  const root = document.documentElement;
  const f = fontById(prefs.font);
  const theme: UiTheme = isUiTheme(prefs.theme) ? prefs.theme : 'light';
  root.style.setProperty('--ui-font', f.stack);
  root.style.setProperty('--ui-fs', String(prefs.size / UI_BASE_PX));
  root.dataset.uiFont = f.id;
  root.dataset.uiSize = String(prefs.size);
  if (theme === 'dark') root.dataset.theme = 'dark';
  else root.removeAttribute('data-theme');
  root.style.colorScheme = theme;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = theme === 'dark' ? '#0e1116' : '#ffffff';
  return { theme, font: f.id, size: prefs.size };
}

/** Тёмная или светлая тема интерфейса. */
export function setUiTheme(theme: UiTheme): UiPrefs {
  const next = { ...getUiPrefs(), theme: isUiTheme(theme) ? theme : 'light' };
  try {
    localStorage.setItem(THEME_KEY, next.theme);
  } catch {
    /* хранилище недоступно */
  }
  return applyUiPrefs(next);
}

export function setUiFont(id: string): UiPrefs {
  const next = { ...getUiPrefs(), font: fontById(id).id };
  try {
    localStorage.setItem(FONT_KEY, next.font);
  } catch {
    /* хранилище недоступно */
  }
  return applyUiPrefs(next);
}

export function setUiSize(px: number): UiPrefs {
  const next = { ...getUiPrefs(), size: clampUiSize(px) };
  try {
    localStorage.setItem(SIZE_KEY, String(next.size));
  } catch {
    /* хранилище недоступно */
  }
  return applyUiPrefs(next);
}

export function resetUiPrefs(): UiPrefs {
  try {
    localStorage.removeItem(FONT_KEY);
    localStorage.removeItem(SIZE_KEY);
    localStorage.removeItem(THEME_KEY);
  } catch {
    /* хранилище недоступно */
  }
  return applyUiPrefs({ theme: 'light', font: UI_FONTS[0].id, size: UI_BASE_PX });
}

/** Тема, которая сейчас стоит на <html>. */
export function readUiTheme(): UiTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Тема интерфейса с подпиской на переключение в настройках и в других вкладках. */
export function useUiTheme(): UiTheme {
  const [theme, setTheme] = useState<UiTheme>(readUiTheme);
  useEffect(() => {
    const sync = () => setTheme(readUiTheme());
    sync();
    let mo: MutationObserver | null = null;
    try {
      mo = new MutationObserver(sync);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      window.addEventListener('storage', sync);
    } catch {
      /* без наблюдателя тема просто не перекрасится на лету */
    }
    return () => {
      mo?.disconnect();
      window.removeEventListener('storage', sync);
    };
  }, []);
  return theme;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const s = m[1].length === 3 ? m[1].replace(/(.)/g, '$1$1') : m[1];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return '#' + f(0) + f(8) + f(4);
}

/**
 * Фон доски для холста: в тёмной теме светлый фон документа приглушается до
 * графита с тем же оттенком. Сам документ (doc.background) не меняется — он
 * остаётся основой для превью и экспорта.
 */
export function boardFill(bg: string | undefined, theme: UiTheme): string {
  const raw = (bg || '').trim() || '#ffffff';
  if (theme !== 'dark') return raw;
  const rgb = hexToRgb(raw);
  if (!rgb) return raw;
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  if (lum < 0.5) return raw;
  const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.08) return '#12171f';
  return hslToHex(h, Math.min(s, 0.4), 0.11);
}

/** Вызывается один раз при старте приложения. Следит за сменой настроек в других вкладках. */
export function installUiPrefs(): void {
  applyUiPrefs();
  try {
    window.addEventListener('storage', (e) => {
      if (e.key === FONT_KEY || e.key === SIZE_KEY || e.key === THEME_KEY || e.key === null) applyUiPrefs();
    });
  } catch {
    /* окно без storage-событий */
  }
}
