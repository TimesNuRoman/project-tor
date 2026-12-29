import type { Document } from './types';
import { addSheet, ensureSheets, listSheets } from './sheets';
import {
  CODE_LIMITS,
  activeSheetOf,
  codeDocument,
  emptyCode,
  normalizeCode,
  setSheetCode,
  sheetCode,
  type SheetCode
} from './code';
import { KIT_CSS, KIT_CSS_MARK } from './kitCss';
import { KIT_JS, KIT_JS_MARK } from './kitRuntime';
import { KIT_CRM_CSS, KIT_CRM_CSS_MARK } from './kitCrmCss';
import { KIT_CRM_JS, KIT_CRM_JS_MARK } from './kitCrmRuntime';
import { KIT_DB_CSS, KIT_DB_CSS_MARK } from './kitDbCss';
import { KIT_DB_JS, KIT_DB_JS_MARK } from './kitDbRuntime';
import { KIT_MEDIA_CSS, KIT_MEDIA_CSS_MARK } from './kitMediaCss';
import { KIT_MEDIA_JS, KIT_MEDIA_JS_MARK } from './kitMediaRuntime';
import { KIT_INPUTS_CSS, KIT_INPUTS_CSS_MARK } from './kitInputsCss';
import { KIT_INPUTS_JS, KIT_INPUTS_JS_MARK } from './kitInputsRuntime';
import { KIT_POPUPS_CSS, KIT_POPUPS_CSS_MARK } from './kitPopupsCss';
import { KIT_POPUPS_JS, KIT_POPUPS_JS_MARK } from './kitPopupsRuntime';
import { KIT_NAV_CSS, KIT_NAV_CSS_MARK } from './kitNavCss';
import { KIT_NAV_JS, KIT_NAV_JS_MARK } from './kitNavRuntime';
import { KIT_TEXT_CSS, KIT_TEXT_CSS_MARK } from './kitTextCss';
import { KIT_TEXT_JS, KIT_TEXT_JS_MARK } from './kitTextRuntime';
import { KIT_SHADERS_CSS, KIT_SHADERS_CSS_MARK } from './kitShadersCss';
import { KIT_SHADERS_JS, KIT_SHADERS_JS_MARK } from './kitShadersRuntime';
import { KIT_SHEETS_CSS, KIT_SHEETS_CSS_MARK } from './kitSheetsCss';
import { KIT_SHEETS_JS, KIT_SHEETS_JS_MARK } from './kitSheetsRuntime';
import { KIT_VIDEO_CSS, KIT_VIDEO_CSS_MARK } from './kitVideoCss';
import { KIT_VIDEO_JS, KIT_VIDEO_JS_MARK } from './kitVideoRuntime';
import { KIT_FOOTER_CSS, KIT_FOOTER_CSS_MARK } from './kitFooterCss';
import { KIT_FOOTER_JS, KIT_FOOTER_JS_MARK } from './kitFooterRuntime';
import { KIT_XR_CSS, KIT_XR_CSS_MARK } from './kitXrCss';
import { KIT_XR_JS, KIT_XR_JS_MARK } from './kitXrRuntime';
import { KIT_SCROLL_CSS, KIT_SCROLL_CSS_MARK } from './kitScrollCss';
import { KIT_SCROLL_JS, KIT_SCROLL_JS_MARK } from './kitScrollRuntime';
import {
  kitAddRootStyle,
  kitApplyBg,
  kitBgLabel,
  kitBgOf,
  kitBgOn,
  kitDesignCss,
  kitDesignLabel,
  kitDesignOf
} from './kitStyle';

export { KIT_CSS, KIT_CSS_MARK } from './kitCss';
export { KIT_JS, KIT_JS_MARK } from './kitRuntime';
export { KIT_CRM_CSS, KIT_CRM_CSS_MARK } from './kitCrmCss';
export { KIT_CRM_JS, KIT_CRM_JS_MARK } from './kitCrmRuntime';
export { KIT_DB_CSS, KIT_DB_CSS_MARK } from './kitDbCss';
export { KIT_DB_JS, KIT_DB_JS_MARK } from './kitDbRuntime';
export { KIT_MEDIA_CSS, KIT_MEDIA_CSS_MARK } from './kitMediaCss';
export { KIT_MEDIA_JS, KIT_MEDIA_JS_MARK } from './kitMediaRuntime';
export { KIT_INPUTS_CSS, KIT_INPUTS_CSS_MARK } from './kitInputsCss';
export { KIT_INPUTS_JS, KIT_INPUTS_JS_MARK } from './kitInputsRuntime';
export { KIT_POPUPS_CSS, KIT_POPUPS_CSS_MARK } from './kitPopupsCss';
export { KIT_POPUPS_JS, KIT_POPUPS_JS_MARK } from './kitPopupsRuntime';
export { KIT_NAV_CSS, KIT_NAV_CSS_MARK } from './kitNavCss';
export { KIT_NAV_JS, KIT_NAV_JS_MARK } from './kitNavRuntime';
export { KIT_TEXT_CSS, KIT_TEXT_CSS_MARK } from './kitTextCss';
export { KIT_TEXT_JS, KIT_TEXT_JS_MARK } from './kitTextRuntime';
export { KIT_SHADERS_CSS, KIT_SHADERS_CSS_MARK } from './kitShadersCss';
export { KIT_SHADERS_JS, KIT_SHADERS_JS_MARK } from './kitShadersRuntime';
export { KIT_SHEETS_CSS, KIT_SHEETS_CSS_MARK } from './kitSheetsCss';
export { KIT_SHEETS_JS, KIT_SHEETS_JS_MARK } from './kitSheetsRuntime';
export { KIT_VIDEO_CSS, KIT_VIDEO_CSS_MARK } from './kitVideoCss';
export { KIT_VIDEO_JS, KIT_VIDEO_JS_MARK } from './kitVideoRuntime';
export { KIT_FOOTER_CSS, KIT_FOOTER_CSS_MARK } from './kitFooterCss';
export { KIT_FOOTER_JS, KIT_FOOTER_JS_MARK } from './kitFooterRuntime';
export { KIT_XR_CSS, KIT_XR_CSS_MARK } from './kitXrCss';
export { KIT_XR_JS, KIT_XR_JS_MARK } from './kitXrRuntime';
export { KIT_SCROLL_CSS, KIT_SCROLL_CSS_MARK } from './kitScrollCss';
export { KIT_SCROLL_JS, KIT_SCROLL_JS_MARK } from './kitScrollRuntime';
export * from './kitStyle';

/**
 * Библиотека компонентов макета (mk-kit): смысловые блоки со связями,
 * графики, таблицы, интерактивные элементы, CRM, базы данных и медиа с фото. Компонент — это фрагмент HTML
 * кодового листа; общие стили (KIT_CSS) и рантайм (KIT_JS) подключаются
 * один раз при первом добавлении.
 */

export type KitCat = 'blocks' | 'charts' | 'tables' | 'interactive' | 'crm' | 'db' | 'media' | 'video' | 'xr' | 'scroll' | 'footer' | 'inputs' | 'popups' | 'nav' | 'text' | 'shaders' | 'sheets';

export interface KitCatDef {
  id: KitCat;
  name: string;
}

export const KIT_CATS: KitCatDef[] = [
  { id: 'blocks', name: 'Блоки и связи' },
  { id: 'charts', name: 'Графики' },
  { id: 'tables', name: 'Таблицы' },
  { id: 'interactive', name: 'Интерактив' },
  { id: 'crm', name: 'CRM' },
  { id: 'db', name: 'Базы данных' },
  { id: 'media', name: 'Медиа и фото' },
  { id: 'video', name: 'Видео' },
  { id: 'xr', name: '3D и AR' },
  { id: 'scroll', name: 'Эффекты прокрутки' },
  { id: 'footer', name: 'Подвалы' },
  { id: 'inputs', name: 'Поля и ввод' },
  { id: 'popups', name: 'Попапы и шторки' },
  { id: 'nav', name: 'Навигация' },
  { id: 'text', name: 'Текстовые блоки' },
  { id: 'shaders', name: 'Шейдеры' },
  { id: 'sheets', name: 'Боттом-щиты' }
];

export interface KitParam {
  key: string;
  label: string;
  def: string;
  /** Длинное поле: можно переносить строки. */
  multiline?: boolean;
  /** Особое поле окна кита: фото, список фото или видео (замена файлом/ссылкой). */
  kind?: 'image' | 'images' | 'video';
  /** Номер сегмента-картинки в списке kind='images' (по умолчанию 0). */
  imageIndex?: number;
}

export interface KitCtx {
  /** Уникальная основа для id внутри компонента. */
  uid: string;
  /** Текущий HTML листа (до вставки). */
  html: string;
}

export interface KitComponent {
  id: string;
  name: string;
  cat: KitCat;
  desc: string;
  aliases?: string[];
  params: KitParam[];
  build: (o: Record<string, string>, ctx: KitCtx) => string;
  /** Свой компонент или форк из doc.kit: агент создаёт и правит. */
  own?: boolean;
  /** id встроенного компонента, от которого сделан форк. */
  base?: string;
  /** Свои стили и скрипт компонента (подключаются в лист при вставке). */
  css?: string;
  js?: string;
}

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function attr(s: string): string {
  return esc(s).replace(/"/g, '&quot;');
}

function lines(raw: string): string[] {
  return String(raw ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitCsv(raw: string): string[] {
  return String(raw ?? '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Пара «заголовок | текст» (разделитель : или |). */
function pairOf(item: string): [string, string] {
  const s = String(item ?? '');
  const i = s.search(/[:|]/);
  if (i < 0) return [s.trim(), ''];
  return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
}

function splitItems(raw: string): [string, string][] {
  return lines(raw).map(pairOf);
}

function parseNums(raw: string): number[] {
  return splitCsv(raw)
    .map((s) => Number(s.replace(/[\s\u00A0]/g, '').replace(/−/g, '-')))
    .filter((n) => Number.isFinite(n));
}

function fmtNum(n: number, digits = 0): string {
  if (!Number.isFinite(n)) return '0';
  const r = digits > 0 ? Number(n.toFixed(digits)) : Math.round(n);
  const s = String(Math.abs(r));
  const parts = s.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (r < 0 ? '−' : '') + parts.join(',');
}

function niceScale(maxV: number): { max: number; step: number } {
  const m = Math.abs(maxV) > 0 ? Math.abs(maxV) : 1;
  const exp = Math.floor(Math.log10(m));
  const mults = [1, 2, 2.5, 5, 10];
  let step = Math.pow(10, exp);
  outer: for (let e = exp - 1; e <= exp + 2; e++) {
    for (const mu of mults) {
      const st = mu * Math.pow(10, e);
      if (st > 0 && m / st <= 4 + 1e-9) {
        step = st;
        break outer;
      }
    }
  }
  const max = Math.max(step, Math.ceil(m / step - 1e-9) * step);
  return { max, step };
}

function stepDigits(step: number): number {
  if (step >= 1) return 0;
  return Math.max(0, Math.min(3, Math.ceil(-Math.log10(step) - 1e-9)));
}

function chartCard(titleRaw: string, inner: string): string {
  const title = esc(titleRaw);
  return (
    '<figure class="mk mk-chart">' +
    '<div class="mk-chart-head"><figcaption class="mk-chart-title">' + title + '</figcaption></div>' +
    '<div class="mk-chart-box">' + inner + '</div>' +
    '</figure>'
  );
}

function chartSvg(titleRaw: string, inner: string): string {
  return (
    '<svg viewBox="0 0 640 300" role="img" aria-label="' + attr(titleRaw || 'График') + '">' + inner + '</svg>'
  );
}

interface Plot {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
  baseY: number;
  max: number;
  step: number;
  n: number;
  labels: string[];
  values: number[];
}

function plotOf(o: Record<string, string>): Plot {
  const labels = splitCsv(o.labels);
  const valsRaw = parseNums(o.values);
  const n = Math.max(1, Math.min(12, Math.max(labels.length, valsRaw.length)));
  const lab = Array.from({ length: n }, (_, i) => labels[i] ?? String(i + 1));
  const values = Array.from({ length: n }, (_, i) => (valsRaw[i] ?? 0));
  const W = 640;
  const H = 300;
  const padL = 40;
  const padR = 12;
  const padT = 26;
  const padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;
  const sc = niceScale(Math.max(...values, 0));
  return { W, H, padL, padR, padT, padB, plotW, plotH, baseY, max: sc.max, step: sc.step, n, labels: lab, values };
}

function gridOf(p: Plot): string {
  const out: string[] = [];
  const ticks = Math.max(1, Math.round(p.max / p.step));
  const dg = stepDigits(p.step);
  for (let i = 0; i <= ticks; i++) {
    const v = p.step * i;
    const y = p.baseY - (v / p.max) * p.plotH;
    out.push(
      '<line class="mk-grid-line" x1="' + p.padL + '" y1="' + y.toFixed(1) + '" x2="' + (p.W - p.padR) + '" y2="' + y.toFixed(1) + '"/>'
    );
    out.push(
      '<text class="mk-axis-text" x="' + (p.padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end">' + fmtNum(v, dg) + '</text>'
    );
  }
  return out.join('');
}

// ---------- смысловые блоки ----------

function blockBlock(o: Record<string, string>, ctx: KitCtx): string {
  let maxN = 0;
  const re = /id="blk-(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ctx.html))) maxN = Math.max(maxN, Number(m[1]));
  const n = maxN + 1;
  const label = o.label || 'Раздел';
  const title = o.title || 'Заголовок блока';
  const text = o.text || '';
  return (
    '<section class="mk mk-block" id="blk-' + n + '" data-snav="' + attr(label) + '">' +
    '<div class="mk-block-head"><span class="mk-block-num">' + n + '</span><span class="mk-block-label">' + esc(label) + '</span></div>' +
    '<h2 class="mk-block-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-block-text">' + esc(text) + '</p>' : '') +
    '<div class="mk-block-links"></div>' +
    '</section>'
  );
}

function mapBlock(o: Record<string, string>): string {
  const title = o.title || 'Карта связей';
  const hint = o.hint || 'Нажми на узел — подсветятся его связи.';
  const names = splitCsv(o.nodes).slice(0, 14);
  const list = names.length ? names : ['Проблема', 'Задача', 'Решение', 'Результат'];
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const idx: Record<string, number> = {};
  list.forEach((n, i) => {
    const k = norm(n);
    if (idx[k] === undefined) idx[k] = i;
  });
  const seen: Record<string, boolean> = {};
  const edges: { a: number; b: number }[] = [];
  for (const part of splitCsv(o.edges)) {
    const m = /^(.+?)\s*(?:->|=>|→|>)\s*(.+)$/.exec(part);
    if (!m) continue;
    const a = idx[norm(m[1])];
    const b = idx[norm(m[2])];
    if (a === undefined || b === undefined || a === b) continue;
    const key = a + '-' + b;
    if (seen[key]) continue;
    seen[key] = true;
    edges.push({ a, b });
  }
  const nodesHtml = list
    .map(
      (n, i) =>
        '<button type="button" class="mk-map-node mk-s' + ((i % 5) + 1) + '" data-node="n' + i + '">' + esc(n) + '</button>'
    )
    .join('');
  const edgeHtml = edges
    .map(
      (e) =>
        '<path class="mk-map-edge" data-a="n' + e.a + '" data-b="n' + e.b + '"></path>' +
        '<path class="mk-map-arrow" data-a="n' + e.a + '" data-b="n' + e.b + '"></path>'
    )
    .join('');
  return (
    '<section class="mk mk-map" data-mk-map>' +
    '<div class="mk-map-head"><h2 class="mk-map-title">' + esc(title) + '</h2>' +
    '<p class="mk-map-hint">' + esc(hint) + '</p></div>' +
    '<div class="mk-map-stage">' +
    '<svg class="mk-map-svg" aria-hidden="true">' + edgeHtml + '</svg>' +
    '<div class="mk-map-nodes">' + nodesHtml + '</div>' +
    '</div>' +
    '<p class="mk-map-out" aria-live="polite">' + esc(hint) + '</p>' +
    '</section>'
  );
}

// ---------- графики ----------

function barBlock(o: Record<string, string>): string {
  const p = plotOf(o);
  const dg = stepDigits(p.step);
  const suffixRaw = String(o.suffix ?? '').trim();
  const parts: string[] = [gridOf(p)];
  const slot = p.plotW / p.n;
  const barW = Math.max(8, Math.min(56, slot * 0.56));
  for (let i = 0; i < p.n; i++) {
    const v = p.values[i];
    const h = Math.max(0, (v / p.max) * p.plotH);
    const x = p.padL + slot * (i + 0.5) - barW / 2;
    const y = p.baseY - h;
    parts.push(
      '<rect class="mk-bar mk-s1" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) +
        '" height="' + h.toFixed(1) + '" rx="6"><title>' + esc(p.labels[i]) + ': ' + fmtNum(v, dg) +
        (suffixRaw ? ' ' + esc(suffixRaw) : '') + '</title></rect>'
    );
    parts.push(
      '<text class="mk-val" x="' + (x + barW / 2).toFixed(1) + '" y="' + Math.max(12, y - 7).toFixed(1) +
        '" text-anchor="middle">' + fmtNum(v) + '</text>'
    );
    parts.push(
      '<text class="mk-axis-text" x="' + (p.padL + slot * (i + 0.5)).toFixed(1) + '" y="' + (p.baseY + 19) +
        '" text-anchor="middle">' + esc(p.labels[i]) + '</text>'
    );
  }
  return chartCard(o.title, chartSvg(o.title, parts.join('')));
}

function lineBlock(o: Record<string, string>): string {
  const p = plotOf(o);
  const dg = stepDigits(p.step);
  const showArea = !/^(0|нет|no|false|off)$/i.test(String(o.area ?? '1').trim());
  const pts = p.values.map((v, i) => ({
    x: p.n === 1 ? p.padL + p.plotW / 2 : p.padL + (p.plotW * i) / (p.n - 1),
    y: p.baseY - (Math.max(0, v) / p.max) * p.plotH
  }));
  let d = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const cx = ((a.x + b.x) / 2).toFixed(1);
    d += ' C ' + cx + ' ' + a.y.toFixed(1) + ', ' + cx + ' ' + b.y.toFixed(1) + ', ' + b.x.toFixed(1) + ' ' + b.y.toFixed(1);
  }
  const parts: string[] = [gridOf(p)];
  if (showArea && pts.length > 1) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    parts.push(
      '<path class="mk-area mk-s1" d="' + d + ' L ' + last.x.toFixed(1) + ' ' + p.baseY + ' L ' + first.x.toFixed(1) + ' ' + p.baseY + ' Z"/>'
    );
  }
  parts.push('<path class="mk-line mk-s1" d="' + d + '"/>');
  for (let i = 0; i < pts.length; i++) {
    parts.push(
      '<circle class="mk-dot mk-s1" cx="' + pts[i].x.toFixed(1) + '" cy="' + pts[i].y.toFixed(1) + '" r="4.5"><title>' +
        esc(p.labels[i]) + ': ' + fmtNum(p.values[i], dg) + '</title></circle>'
    );
    parts.push(
      '<text class="mk-val" x="' + pts[i].x.toFixed(1) + '" y="' + Math.max(12, pts[i].y - 11).toFixed(1) +
        '" text-anchor="middle">' + fmtNum(p.values[i]) + '</text>'
    );
    parts.push(
      '<text class="mk-axis-text" x="' + pts[i].x.toFixed(1) + '" y="' + (p.baseY + 19) +
        '" text-anchor="middle">' + esc(p.labels[i]) + '</text>'
    );
  }
  return chartCard(o.title, chartSvg(o.title, parts.join('')));
}

function donutBlock(o: Record<string, string>): string {
  const title = o.title || '';
  const labels = splitCsv(o.labels);
  const vals = parseNums(o.values);
  const n = Math.max(1, Math.min(8, Math.max(labels.length, vals.length)));
  const unit = String(o.unit ?? '');
  const cap = String(o.cap ?? 'Всего');
  const items = Array.from({ length: n }, (_, i) => ({
    label: labels[i] ?? 'Сегмент ' + (i + 1),
    v: Math.max(0, vals[i] ?? 0)
  }));
  const sum = items.reduce((a, b) => a + b.v, 0);
  const denom = sum > 0 ? sum : 1;
  const C = 2 * Math.PI * 54;
  let cum = 0;
  const segs: string[] = [];
  const legs: string[] = [];
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const len = (it.v / denom) * C;
    const gap = n > 1 ? 2 : 0;
    const dash = Math.max(0.4, len - gap);
    const off = -cum;
    cum += len;
    const cls = 'mk-s' + ((i % 5) + 1);
    segs.push(
      '<circle class="mk-seg ' + cls + '" cx="80" cy="80" r="54" stroke-dasharray="' + dash.toFixed(2) + ' ' + C.toFixed(2) +
        '" stroke-dashoffset="' + off.toFixed(2) + '" data-i="' + i + '" data-val="' + attr(fmtNum(it.v)) +
        '" data-unit="' + attr(unit) + '"><title>' + esc(it.label) + ': ' + fmtNum(it.v) + esc(unit) + '</title></circle>'
    );
    legs.push(
      '<li class="' + cls + '" data-i="' + i + '"><i></i><span>' + esc(it.label) + '</span><b>' + fmtNum(it.v) + esc(unit) + '</b></li>'
    );
  }
  const inner =
    '<div class="mk-donut">' +
    '<div class="mk-donut-fig"><svg viewBox="0 0 160 160" role="img" aria-label="' + attr(title || 'Круговая диаграмма') + '">' +
    '<g transform="rotate(-90 80 80)">' + segs.join('') + '</g>' +
    '<text class="mk-donut-total" x="80" y="86">' + fmtNum(sum) + esc(unit) + '</text>' +
    '<text class="mk-donut-cap" x="80" y="105">' + esc(cap) + '</text>' +
    '</svg></div>' +
    '<ul class="mk-legend">' + legs.join('') + '</ul>' +
    '</div>';
  return chartCard(title, inner);
}

function hbarBlock(o: Record<string, string>): string {
  const labels = splitCsv(o.labels);
  const vals = parseNums(o.values).map((v) => Math.max(0, v));
  const n = Math.max(1, Math.min(10, Math.max(labels.length, vals.length)));
  const max = Math.max(...vals, 0.0001);
  const unit = String(o.unit ?? '');
  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    const v = vals[i] ?? 0;
    const pct = (v / max) * 100;
    rows.push(
      '<div class="mk-hrow"><span class="mk-hl">' + esc(labels[i] ?? 'Пункт ' + (i + 1)) + '</span>' +
      '<div class="mk-htrack"><div class="mk-hfill mk-s' + ((i % 5) + 1) + '" style="--w:' + pct.toFixed(1) + '%"></div></div>' +
      '<span class="mk-hv">' + fmtNum(v) + esc(unit) + '</span></div>'
    );
  }
  return chartCard(o.title, '<div class="mk-hbar">' + rows.join('') + '</div>');
}

function sparkBlock(o: Record<string, string>): string {
  const vals = parseNums(o.values);
  const n = vals.length;
  const down = /^(1|да|true|yes|down|вниз)$/i.test(String(o.down ?? '').trim());
  let d = '';
  let area = '';
  if (n >= 2) {
    const mn = Math.min(...vals);
    const mx = Math.max(...vals);
    const span = mx - mn || 1;
    const pts = vals.map((v, i) => ({
      x: 3 + (i * 134) / (n - 1),
      y: 46 - ((v - mn) / span) * 40
    }));
    d = 'M ' + pts.map((p) => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' L ');
    area = d + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' 50 L ' + pts[0].x.toFixed(1) + ' 50 Z';
  }
  return (
    '<div class="mk mk-spark">' +
    '<div class="mk-spark-info">' +
    '<span class="mk-spark-label">' + esc(o.label) + '</span>' +
    '<strong class="mk-spark-val">' + esc(o.value) + '</strong>' +
    (o.delta ? '<span class="mk-spark-delta' + (down ? ' is-down' : '') + '">' + esc(o.delta) + '</span>' : '') +
    '</div>' +
    (d
      ? '<svg viewBox="0 0 140 52" aria-hidden="true"><path class="mk-spark-area" d="' + area +
        '"/><path class="mk-spark-line" d="' + d + '"/></svg>'
      : '') +
    '</div>'
  );
}

// ---------- таблицы ----------

function tableBlock(o: Record<string, string>): string {
  const cols = String(o.columns ?? '')
    .split(/[,;|\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const colList = cols.length ? cols : ['Колонка 1', 'Колонка 2'];
  const rowsRaw = String(o.rows ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rows = rowsRaw.map((r) => {
    const cells = r.indexOf('|') >= 0 ? r.split('|') : r.split(',');
    const out: string[] = [];
    for (let i = 0; i < colList.length; i++) out.push((cells[i] ?? '').trim());
    return out;
  });
  const hlNum = Math.floor(Number(o.col) || 0);
  const hl = hlNum >= 1 && hlNum <= colList.length ? hlNum - 1 : -1;
  const yesRe = /^(?:\+|да|yes|есть|true|1|✓|✔)$/i;
  const noRe = /^(?:[-—–]|нет|no|0|false|×|✕)$/i;
  const head =
    '<tr>' +
    colList
      .map(
        (c, i) =>
          '<th scope="col"' + (i === hl ? ' class="is-col"' : '') + '><button type="button" data-sort="' + i +
          '"><span>' + esc(c) + '</span><i class="mk-sort" aria-hidden="true"></i></button></th>'
      )
      .join('') +
    '</tr>';
  const body = rows
    .map((cells) => {
      const tds = cells
        .map((c, i) => {
          const colCls = i === hl ? ' is-col' : '';
          if (i > 0 && yesRe.test(c)) return '<td class="mk-yes' + colCls + '" data-v="1"><span>✓</span></td>';
          if (i > 0 && noRe.test(c)) return '<td class="mk-no' + colCls + '" data-v="0"><span>—</span></td>';
          const num = /^([-+]?\d[\d\s\u00A0.,]*)/.exec(c);
          const dv = num ? ' data-v="' + attr(num[1].replace(/[\s\u00A0]/g, '').replace(',', '.')) + '"' : '';
          return i === 0
            ? '<th scope="row"' + (colCls ? ' class="is-col"' : '') + dv + '>' + esc(c) + '</th>'
            : '<td' + (colCls ? ' class="' + colCls.trim() + '"' : '') + dv + '>' + esc(c) + '</td>';
        })
        .join('');
      return '<tr>' + tds + '</tr>';
    })
    .join('');
  const title = o.title ? '<div class="mk-table-title">' + esc(o.title) + '</div>' : '';
  return (
    '<section class="mk mk-table" data-mk-table>' +
    title +
    '<div class="mk-table-wrap"><table>' +
    '<thead>' + head + '</thead>' +
    '<tbody>' + body + '</tbody>' +
    '</table></div>' +
    '</section>'
  );
}

// ---------- интерактив ----------

function tabsBlock(o: Record<string, string>, ctx: KitCtx): string {
  const items = splitItems(o.items);
  const list: [string, string][] = items.length ? items : [['Вкладка', '']];
  const uid = ctx.uid;
  const btns = list
    .map(
      ([h], i) =>
        '<button type="button" class="mk-tab' + (i === 0 ? ' is-on' : '') + '" role="tab" id="tk-' + uid + '-' + i +
        '" aria-controls="tp-' + uid + '-' + i + '" aria-selected="' + (i === 0 ? 'true' : 'false') +
        '" tabindex="' + (i === 0 ? '0' : '-1') + '">' + esc(h) + '</button>'
    )
    .join('');
  const panels = list
    .map(
      ([, body], i) =>
        '<div class="mk-tabpanel" role="tabpanel" id="tp-' + uid + '-' + i + '" aria-labelledby="tk-' + uid + '-' + i + '"' +
        (i === 0 ? '' : ' hidden') + '>' + esc(body) + '</div>'
    )
    .join('');
  return (
    '<div class="mk mk-tabs" data-mk-tabs>' +
    '<div class="mk-tablist" role="tablist" aria-label="Вкладки">' + btns + '</div>' +
    panels +
    '</div>'
  );
}

function faqBlock(o: Record<string, string>): string {
  const items = splitItems(o.items);
  const list: [string, string][] = items.length ? items : [['Вопрос', 'Ответ']];
  const openFirst = /^(1|да|true|yes|on)$/i.test(String(o.open ?? '').trim());
  return (
    '<div class="mk mk-faq" data-mk-faq>' +
    list
      .map(
        ([q, a], i) =>
          '<details class="mk-faq-item"' + (openFirst && i === 0 ? ' open' : '') + '><summary>' + esc(q) +
          '<span class="mk-faq-ico" aria-hidden="true"></span></summary><div class="mk-faq-body">' + esc(a) + '</div></details>'
      )
      .join('') +
    '</div>'
  );
}

function modalBlock(o: Record<string, string>, ctx: KitCtx): string {
  const dlgId = 'dlg-' + ctx.uid;
  return (
    '<div class="mk mk-modal-demo">' +
    '<button type="button" class="mk-btn" data-mk-open="' + dlgId + '">' + esc(o.button || 'Открыть окно') + '</button>' +
    '<dialog class="mk-dialog" id="' + dlgId + '" aria-labelledby="' + dlgId + '-t">' +
    '<div class="mk-dialog-box">' +
    '<div class="mk-dialog-title" id="' + dlgId + '-t">' + esc(o.title) + '</div>' +
    '<p class="mk-dialog-text">' + esc(o.text) + '</p>' +
    '<div class="mk-dialog-actions"><button type="button" class="mk-btn" data-mk-close="1">' + esc(o.ok || 'Понятно') + '</button></div>' +
    '</div></dialog>' +
    '</div>'
  );
}

function carouselBlock(o: Record<string, string>): string {
  const items = splitItems(o.items);
  const list: [string, string][] = items.length ? items : [['Слайд', '']];
  const slides = list
    .map(
      ([h, t], i) =>
        '<article class="mk-slide"><span class="mk-slide-n">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span><h3>' + esc(h) +
        '</h3><p>' + esc(t) + '</p></article>'
    )
    .join('');
  const dots = list
    .map(
      (_, i) =>
        '<button type="button" class="mk-car-dot' + (i === 0 ? ' is-on' : '') + '" aria-label="Слайд ' + (i + 1) + '"></button>'
    )
    .join('');
  return (
    '<section class="mk mk-carousel" data-mk-carousel>' +
    '<div class="mk-car-track">' + slides + '</div>' +
    '<div class="mk-car-nav">' +
    '<button type="button" class="mk-car-btn" data-dir="-1" aria-label="Назад">‹</button>' +
    '<div class="mk-car-dots">' + dots + '</div>' +
    '<button type="button" class="mk-car-btn" data-dir="1" aria-label="Вперёд">›</button>' +
    '</div></section>'
  );
}

function countersBlock(o: Record<string, string>): string {
  const items = splitItems(o.items);
  const list: [string, string][] = items.length ? items : [['100 | Пунктов', '']];
  const cells = list
    .map(([head, label]) => {
      const m = /^([^\d-]*)(-?\d[\d\s\u00A0.,]*)(.*)$/.exec(head);
      if (!m) {
        return '<div class="mk-counter"><b class="mk-count">' + esc(head) + '</b><span>' + esc(label) + '</span></div>';
      }
      const prefix = m[1];
      const numRaw = m[2].trim();
      // хвост числа с пробелом-разделителем: «12 лет» → число 12, суффикс « лет»
      const suffix = m[2].slice(m[2].trimEnd().length) + m[3];
      const num = Number(numRaw.replace(/[\s\u00A0]/g, '').replace(',', '.'));
      const dec = numRaw.split(/[.,]/)[1] ? numRaw.split(/[.,]/)[1].trim().length : 0;
      const shown = prefix + fmtNum(num, dec) + suffix;
      return (
        '<div class="mk-counter"><b class="mk-count" data-to="' + attr(String(num)) + '" data-dec="' + dec +
        '" data-prefix="' + attr(prefix) + '" data-suffix="' + attr(suffix) + '">' + esc(shown) + '</b><span>' + esc(label) + '</span></div>'
      );
    })
    .join('');
  return '<div class="mk mk-counters" data-mk-counters>' + cells + '</div>';
}

function formBlock(o: Record<string, string>, ctx: KitCtx): string {
  const items = splitItems(o.fields);
  const list: [string, string][] = items.length ? items : [['Имя', 'text'], ['Email', 'email']];
  const uid = ctx.uid;
  const fields = list
    .map(([label, typeRaw], i) => {
      const type = /^(email|tel|textarea)$/i.test(typeRaw.trim()) ? typeRaw.trim().toLowerCase() : 'text';
      const ph =
        type === 'email'
          ? 'you@mail.ru'
          : type === 'tel'
            ? '+375 29 000-00-00'
            : type === 'textarea'
              ? 'Коротко о задаче'
              : 'Как к вам обращаться';
      const id = 'mf-' + uid + '-' + i;
      const ac = type === 'email' ? 'email' : type === 'tel' ? 'tel' : 'off';
      const input =
        type === 'textarea'
          ? '<textarea id="' + id + '" name="f' + (i + 1) + '" rows="3" placeholder="' + ph + '"></textarea>'
          : '<input id="' + id + '" name="f' + (i + 1) + '" type="' + type + '" placeholder="' + ph + '" autocomplete="' + ac + '" />';
      return (
        '<label class="mk-field" for="' + id + '"><span>' + esc(label) + '</span>' + input + '<em class="mk-err" hidden></em></label>'
      );
    })
    .join('');
  return (
    '<form class="mk mk-form" data-mk-form novalidate>' +
    '<div class="mk-form-title">' + esc(o.title || 'Оставить заявку') + '</div>' +
    fields +
    '<button type="submit" class="mk-btn mk-btn--wide">' + esc(o.button || 'Отправить') + '</button>' +
    '<p class="mk-form-done" hidden>' + esc(o.done || 'Спасибо! Заявка отправлена — свяжемся с вами в течение рабочего дня.') + '</p>' +
    '</form>'
  );
}

// ---------- CRM ----------

function crmRows(raw: string): string[][] {
  return String(raw ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((r) => r.split('|').map((c) => c.trim()));
}

/** Цвет статуса/этапа сделки по смыслу текста: new | work | win | lost | other. */
function crmStatusKind(s: string): string {
  const t = String(s ?? '').toLowerCase();
  if (/оплач|успеш|выигр|закрыт|куп|готов|заказ/.test(t)) return 'win';
  if (/отказ|потер|провал|отмен|спам|холод|нецел/.test(t)) return 'lost';
  if (/работ|переговор|звон|встреч|квал|договор|соглас|сч[её]т|оффер|кп|презентац/.test(t)) return 'work';
  if (/нов|лид|заявк|ожид|вход/.test(t)) return 'new';
  return 'other';
}

function crmDashboardBlock(o: Record<string, string>): string {
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['128', 'Лидов за месяц', '+18%'],
        ['24%', 'Конверсия в сделку', '+3%'],
        ['2 480 ₽', 'Средний чек', '+7%'],
        ['11 дн', 'Цикл сделки', '−2 дн']
      ];
  const cells = list
    .map(([val, lab, delta]) => {
      const d = delta || '';
      const down = /^[-−–]/.test(d);
      return (
        '<div class="mk-crm-metric"><b class="mk-crm-mval">' + esc(val || '—') + '</b>' +
        '<span class="mk-crm-mlab">' + esc(lab || '') + '</span>' +
        (d ? '<span class="mk-crm-mdelta' + (down ? ' is-down' : '') + '">' + esc(d) + '</span>' : '') +
        '</div>'
      );
    })
    .join('');
  return (
    '<figure class="mk mk-crm mk-crm-dash">' +
    '<div class="mk-crm-head"><figcaption class="mk-crm-title">' + esc(o.title || 'Дашборд CRM') + '</figcaption></div>' +
    '<div class="mk-crm-metrics">' + cells + '</div>' +
    '</figure>'
  );
}

function crmFunnelBlock(o: Record<string, string>): string {
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['Новые заявки', '120'],
        ['Квалифицированы', '74'],
        ['Презентация', '41'],
        ['Договор', '22'],
        ['Оплата', '16']
      ];
  const nums = list.map(([, v]) => {
    const m = /-?\d[\d\s\u00A0.,]*/.exec(String(v ?? '').replace(/[−–]/g, '-'));
    const n = m ? Number(m[0].replace(/[\s\u00A0]/g, '').replace(',', '.')) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const maxN = Math.max(...nums, 1);
  const first = nums[0] || maxN;
  const html = list
    .map(([lab, val], i) => {
      const n = nums[i];
      const w = Math.max(6, Math.round((n / maxN) * 100));
      const conv = first > 0 ? Math.round((n / first) * 100) : 0;
      const cls = 'mk-s' + ((i % 5) + 1);
      return (
        '<div class="mk-crm-frow" title="' + attr((lab || 'Этап') + ': ' + (val || '') + ' — ' + conv + '% от первого этапа') + '">' +
        '<span class="mk-crm-flab">' + esc(lab || 'Этап') + '</span>' +
        '<span class="mk-crm-ftrack"><span class="mk-crm-fbar ' + cls + '" style="--w:' + w + '%"><b>' + esc(val || String(n)) + '</b></span></span>' +
        '<span class="mk-crm-fconv">' + conv + '%</span>' +
        '</div>'
      );
    })
    .join('');
  return (
    '<figure class="mk mk-crm mk-crm-funnel" data-mk-crm-funnel>' +
    '<div class="mk-crm-head"><figcaption class="mk-crm-title">' + esc(o.title || 'Воронка продаж') + '</figcaption></div>' +
    '<div class="mk-crm-fsteps">' + html + '</div>' +
    '</figure>'
  );
}

function crmKanbanBlock(o: Record<string, string>, ctx: KitCtx): string {
  const cols = splitCsv(o.columns).slice(0, 6);
  const colList = cols.length ? cols : ['Новые', 'В работе', 'Договор', 'Оплата'];
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['Новые', 'ООО «Ромашка»', '45 000 ₽', 'Анна'],
        ['Новые', 'ИП Смирнов', '18 000 ₽', 'Анна'],
        ['В работе', 'ООО «Вектор»', '120 000 ₽', 'Илья'],
        ['Договор', 'Студия «Тон»', '64 000 ₽', 'Мария'],
        ['Оплата', 'ООО «Каскад»', '210 000 ₽', 'Мария']
      ];
  const buckets: string[][][] = colList.map(() => []);
  for (const row of list) {
    const name = (row[0] ?? '').trim();
    const low = name.toLowerCase();
    let idx = colList.findIndex((c) => c.trim().toLowerCase() === low);
    if (idx < 0 && /^\d+$/.test(name)) {
      const k = Number(name) - 1;
      if (k >= 0 && k < colList.length) idx = k;
    }
    if (idx < 0) idx = 0;
    buckets[idx].push([row[1] || 'Сделка', row[2] || '', row[3] || '']);
  }
  let seq = 0;
  const colsHtml = colList
    .map((name, ci) => {
      const cards = buckets[ci]
        .map(([client, sum, mgr]) => {
          seq += 1;
          const did = 'd-' + ctx.uid + '-' + seq;
          return (
            '<article class="mk-crm-deal" draggable="true" data-crm-deal="' + did + '">' +
            (sum ? '<b class="mk-crm-deal-sum">' + esc(sum) + '</b>' : '') +
            '<span class="mk-crm-deal-name">' + esc(client) + '</span>' +
            (mgr ? '<span class="mk-crm-deal-mgr">' + esc(mgr) + '</span>' : '') +
            '</article>'
          );
        })
        .join('');
      return (
        '<div class="mk-crm-col mk-s' + ((ci % 5) + 1) + '" data-crm-col="' + ci + '">' +
        '<div class="mk-crm-col-h"><i></i><span>' + esc(name) + '</span><em class="mk-crm-col-n">' + buckets[ci].length + '</em></div>' +
        '<div class="mk-crm-col-body">' + cards + '</div>' +
        '</div>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-crm mk-crm-kanban" data-mk-crm-kanban>' +
    '<div class="mk-crm-head"><h3 class="mk-crm-title">' + esc(o.title || 'Доска сделок') + '</h3>' +
    (o.hint ? '<span class="mk-crm-sub">' + esc(o.hint) + '</span>' : '') + '</div>' +
    '<div class="mk-crm-board">' + colsHtml + '</div>' +
    '</section>'
  );
}

function crmLeadsBlock(o: Record<string, string>): string {
  const cols = String(o.columns ?? '')
    .split(/[,;|\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const colList = cols.length ? cols : ['Клиент', 'Источник', 'Сумма', 'Статус'];
  const rows = String(o.rows ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((r) => {
      const cells = r.indexOf('|') >= 0 ? r.split('|') : r.split(',');
      return colList.map((_, i) => (cells[i] ?? '').trim());
    });
  const stIdx = colList.findIndex((c) => /статус|стади|этап/i.test(c));
  const numCols = colList.map((c) => /сумм|бюджет|чек|стоим|цена|₽|руб/i.test(c));
  const statuses: string[] = [];
  for (const r of rows) {
    const st = stIdx >= 0 ? r[stIdx] || '' : '';
    if (st && !statuses.includes(st)) statuses.push(st);
  }
  const fbar =
    statuses.length > 1
      ? '<div class="mk-crm-lfilter" role="tablist" aria-label="Фильтр по статусу">' +
        '<button type="button" class="mk-crm-lf is-on" data-crm-f="*">Все</button>' +
        statuses.map((s) => '<button type="button" class="mk-crm-lf" data-crm-f="' + attr(s) + '">' + esc(s) + '</button>').join('') +
        '</div>'
      : '';
  const head = '<tr>' + colList.map((c) => '<th scope="col">' + esc(c) + '</th>').join('') + '</tr>';
  const body = rows
    .map((cells) => {
      const st = stIdx >= 0 ? cells[stIdx] || '' : '';
      const tds = cells
        .map((c, i) => {
          if (i === stIdx && c) return '<td><span class="mk-crm-st is-' + crmStatusKind(c) + '">' + esc(c) + '</span></td>';
          return '<td' + (numCols[i] ? ' class="mk-crm-num"' : '') + '>' + esc(c) + '</td>';
        })
        .join('');
      return '<tr' + (stIdx >= 0 ? ' data-crm-status="' + attr(st) + '"' : '') + '>' + tds + '</tr>';
    })
    .join('');
  return (
    '<section class="mk mk-crm mk-crm-leads" data-mk-crm-leads>' +
    '<div class="mk-crm-head"><h3 class="mk-crm-title">' + esc(o.title || 'Заявки и лиды') + '</h3></div>' +
    fbar +
    '<div class="mk-crm-ltable-wrap"><table><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
    '<p class="mk-crm-lempty" hidden>Ничего не нашлось — выберите другой статус.</p>' +
    '</section>'
  );
}

function crmClientBlock(o: Record<string, string>): string {
  const name = o.name || 'ООО «Ромашка»';
  const sub = o.sub || '';
  const stage = o.stage || '';
  let initials = String(o.initials ?? '').trim();
  if (!initials) {
    initials = name
      .replace(/[«»"()]/g, ' ')
      .split(/\s+/)
      .filter((w) => /[A-Za-zА-Яа-яЁё0-9]/.test(w) && !/^(ооо|оао|зао|ип|ао|пао|нко|фгуп|гуп)$/i.test(w))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'К';
  }
  initials = initials.slice(0, 3);
  const mRows = crmRows(o.metrics);
  const metrics = mRows.length ? mRows : [['450 000 ₽', 'Сумма сделок'], ['3', 'Сделки'], ['2', 'Задачи']];
  const iRows = crmRows(o.items);
  const contacts = iRows.length ? iRows : [['Телефон', '+7 900 000-00-00'], ['Email', 'client@example.ru'], ['Менеджер', 'Анна Смирнова']];
  const tags = splitCsv(o.tags).slice(0, 8);
  return (
    '<article class="mk mk-crm mk-crm-client" data-mk-crm-client>' +
    '<div class="mk-crm-cl-head"><span class="mk-crm-avatar" aria-hidden="true">' + esc(initials) + '</span>' +
    '<div class="mk-crm-cl-id"><b class="mk-crm-cl-name">' + esc(name) + '</b>' +
    (sub ? '<span class="mk-crm-cl-sub">' + esc(sub) + '</span>' : '') + '</div>' +
    (stage ? '<span class="mk-crm-cl-stage is-' + crmStatusKind(stage) + '">' + esc(stage) + '</span>' : '') +
    '</div>' +
    '<div class="mk-crm-cl-stats">' + metrics.map(([val, lab]) => '<div class="mk-crm-cl-stat"><b>' + esc(val || '—') + '</b><span>' + esc(lab || '') + '</span></div>').join('') + '</div>' +
    (contacts.length ? '<ul class="mk-crm-cl-rows">' + contacts.map(([lab, val]) => '<li><span>' + esc(lab || '') + '</span><b>' + esc(val || '') + '</b></li>').join('') + '</ul>' : '') +
    (tags.length ? '<div class="mk-crm-tags">' + tags.map((t) => '<span class="mk-crm-tag">' + esc(t) + '</span>').join('') + '</div>' : '') +
    '</article>'
  );
}


// ---------- БАЗЫ ДАННЫХ ----------

const DB_ICO_SEARCH =
  '<svg class="mk-db-sico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const DB_ICO_PLUS =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const DB_ICO_TABLE =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/></svg>';

function ruPlural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

function dbNum(raw: string): number {
  const m = /-?\d[\d\s\u00A0.,]*/.exec(String(raw ?? '').replace(/[−–]/g, '-'));
  if (!m) return NaN;
  const n = Number(m[0].replace(/[\s\u00A0]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function dbInitials(name: string): string {
  const s = String(name ?? '').replace(/[«»"()]/g, ' ').trim();
  const words = s
    .split(/\s+/)
    .filter((w) => /[A-Za-zА-Яа-яЁё0-9]/.test(w) && !/^(ооо|оао|зао|ип|ао|пао|нко|фгуп|гуп)$/i.test(w));
  return words
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || 'К';
}

function dbSegKind(seg: string): string {
  const t = String(seg ?? '').toLowerCase();
  if (/vip|приоритет|ключ|важн/.test(t)) return 'vip';
  if (/опт|партн|дилер|b2b|постоян/.test(t)) return 'opt';
  if (/нов|лид|старт|холод/.test(t)) return 'new';
  return 'other';
}

function dbLevelKind(lev: string): string {
  const t = String(lev ?? '').toLowerCase();
  if (/ошибк|сбой|отказ|провал|превыш|крит|fail|error/.test(t)) return 'lost';
  if (/успех|успеш|готов|оплат|выполн|заверш/.test(t)) return 'win';
  if (/предупр|вниман|ожид|пауз|warn/.test(t)) return 'work';
  if (/инфо|нов|заявк|обновл|вход|создан|info/.test(t)) return 'new';
  return 'other';
}

function dbChips(attrName: string, items: string[], aria: string): string {
  if (items.length < 2) return '';
  return (
    '<div class="mk-db-chips" role="tablist" aria-label="' + attr(aria) + '">' +
    '<button type="button" class="mk-db-chip is-on" data-db-f="*">Все</button>' +
    items.map((s) => '<button type="button" class="mk-db-chip" data-db-f="' + attr(s) + '">' + esc(s) + '</button>').join('') +
    '</div>'
  );
}

function dbTableBlock(o: Record<string, string>, ctx: KitCtx): string {
  const cols = splitCsv(o.columns).slice(0, 6);
  const colList = cols.length ? cols : ['Название', 'Категория', 'Статус', 'Сумма'];
  const rows = crmRows(o.rows).map((r) => colList.map((_, i) => (r[i] ?? '').trim()));
  const dbKey = String(o.key ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const keyAttr = dbKey || 'auto-' + ctx.uid;
  const heads = colList
    .map(
      (c, i) =>
        '<th scope="col" class="mk-db-th" data-db-col="' + attr(c) + '">' +
        '<button type="button" data-db-sort="' + i + '">' + esc(c) + '<i class="mk-db-car" aria-hidden="true"></i></button></th>'
    )
    .join('');
  const body = rows
    .map((r) => '<tr data-db-seed>' + r.map((c) => '<td class="mk-db-td">' + esc(c) + '</td>').join('') + '<td class="mk-db-act"></td></tr>')
    .join('');
  const fields = colList
    .map(
      (c, i) =>
        '<label><span>' + esc(c) + '</span><input type="text" data-db-field="' + i + '" name="f' + i + '" autocomplete="off" /></label>'
    )
    .join('');
  return (
    '<section class="mk mk-db mk-db-table" data-mk-db="table" data-db-key="' + attr(keyAttr) + '">' +
    '<div class="mk-db-head">' +
    '<div class="mk-db-ht"><h3 class="mk-db-title">' + esc(o.title || 'База данных') + '</h3>' +
    '<span class="mk-db-count" data-db-count>' + rows.length + ' ' + ruPlural(rows.length, 'запись', 'записи', 'записей') + '</span></div>' +
    '<div class="mk-db-tools">' +
    '<label class="mk-db-search">' + DB_ICO_SEARCH + '<input type="search" placeholder="Поиск по записям" aria-label="Поиск по записям" /></label>' +
    '<button type="button" class="mk-db-btn mk-db-btn--add mk-db-add" data-db-add>' + DB_ICO_PLUS + 'Добавить запись</button>' +
    '</div></div>' +
    '<div class="mk-db-tablewrap"><table><thead><tr>' + heads + '<th class="mk-db-acth" aria-label="Действия"></th></tr></thead><tbody>' + body + '</tbody></table></div>' +
    '<p class="mk-db-empty" hidden>Ничего не найдено — измените запрос.</p>' +
    '<form class="mk-db-form" data-db-form hidden novalidate><div class="mk-db-form-grid">' + fields + '</div>' +
    '<div class="mk-db-form-act"><button type="submit" class="mk-db-btn mk-db-btn--pri" data-db-save>Сохранить запись</button>' +
    '<button type="button" class="mk-db-btn" data-db-cancel>Отмена</button></div></form>' +
    '<div class="mk-db-foot"><span class="mk-db-store" data-db-store hidden></span>' +
    '<button type="button" class="mk-db-reset" data-db-reset>Сбросить базу</button></div>' +
    '</section>'
  );
}

function dbContactsBlock(o: Record<string, string>): string {
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['Анна Смирнова', 'Директор · ООО «Ромашка»', '+7 900 000-00-01', 'VIP'],
        ['Илья Петров', 'Закупки · ООО «Вектор»', '+7 900 000-00-02', 'Опт'],
        ['Мария Ким', 'Маркетинг · Студия «Тон»', '+7 900 000-00-03', 'Новые'],
        ['Олег Зайцев', 'Директор · ООО «Каскад»', 'oleg@kaskad.example', 'VIP'],
        ['Дарья Волкова', 'Снабжение · ИП Смирнов', '+7 900 000-00-05', 'Опт'],
        ['Павел Орлов', 'Основатель · «Заря»', 'pavel@zarya.example', 'Новые']
      ];
  const segs: string[] = [];
  for (const r of list) {
    const s = (r[3] ?? '').trim();
    if (s && !segs.includes(s)) segs.push(s);
  }
  const cards = list
    .map((r) => {
      const name = r[0] ?? '';
      const sub = r[1] ?? '';
      const meta = r[2] ?? '';
      const seg = (r[3] ?? '').trim();
      return (
        '<article class="mk-db-contact"' + (seg ? ' data-db-f="' + attr(seg) + '"' : '') + '>' +
        '<span class="mk-db-ava" aria-hidden="true">' + esc(dbInitials(name)) + '</span>' +
        '<div class="mk-db-cbody"><b class="mk-db-cname">' + esc(name || 'Без имени') + '</b>' +
        (sub ? '<span class="mk-db-csub">' + esc(sub) + '</span>' : '') +
        (meta ? '<span class="mk-db-cmeta">' + esc(meta) + '</span>' : '') +
        '</div>' +
        (seg ? '<span class="mk-db-seg is-' + dbSegKind(seg) + '">' + esc(seg) + '</span>' : '') +
        '</article>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-db mk-db-contacts" data-mk-db="contacts">' +
    '<div class="mk-db-head">' +
    '<div class="mk-db-ht"><h3 class="mk-db-title">' + esc(o.title || 'База клиентов') + '</h3>' +
    '<span class="mk-db-count" data-db-count>' + list.length + ' ' + ruPlural(list.length, 'контакт', 'контакта', 'контактов') + '</span></div>' +
    '<div class="mk-db-tools"><label class="mk-db-search">' + DB_ICO_SEARCH +
    '<input type="search" placeholder="Имя, компания, телефон" aria-label="Поиск по базе клиентов" /></label></div>' +
    '</div>' +
    dbChips('', segs, 'Фильтр по сегменту') +
    '<div class="mk-db-grid">' + cards + '</div>' +
    '<p class="mk-db-empty" hidden>Ничего не нашлось — измените запрос или сегмент.</p>' +
    '</section>'
  );
}

function dbStockInfo(raw: string): { cls: string; text: string } | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/под заказ|ожида|скоро|предзаказ/i.test(s)) return { cls: 'is-wait', text: s };
  if (/нет|отсутств/i.test(s)) return { cls: 'is-out', text: s };
  const n = dbNum(s);
  if (!Number.isFinite(n) || n <= 0) return { cls: 'is-out', text: 'Нет в наличии' };
  return { cls: 'is-ok', text: 'В наличии · ' + s };
}

function dbCatalogBlock(o: Record<string, string>): string {
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['Кресло «Норд»', 'Мебель', '14 900 ₽', '12 шт'],
        ['Стол «Лофт»', 'Мебель', '23 500 ₽', '5 шт'],
        ['Лампа «Сфера»', 'Свет', '4 900 ₽', '28 шт'],
        ['Пуф «Тон»', 'Мебель', '6 200 ₽', '0 шт'],
        ['Светильник «Луч»', 'Свет', '8 400 ₽', '9 шт'],
        ['Ваза «Минимал»', 'Декор', '2 300 ₽', '41 шт']
      ];
  const cats: string[] = [];
  for (const r of list) {
    const c = (r[1] ?? '').trim();
    if (c && !cats.includes(c)) cats.push(c);
  }
  const cards = list
    .map((r) => {
      const name = r[0] ?? '';
      const cat = (r[1] ?? '').trim();
      const price = (r[2] ?? '').trim();
      const st = dbStockInfo(r[3] ?? '');
      const pn = dbNum(price);
      return (
        '<article class="mk-db-good"' + (cat ? ' data-db-f="' + attr(cat) + '"' : '') + ' data-db-price="' + (Number.isFinite(pn) ? pn : 0) + '">' +
        '<div class="mk-db-gtop"><b class="mk-db-pname">' + esc(name || 'Товар') + '</b>' +
        (price ? '<span class="mk-db-gprice">' + esc(price) + '</span>' : '') + '</div>' +
        (cat ? '<span class="mk-db-gcat">' + esc(cat) + '</span>' : '') +
        (st ? '<span class="mk-db-gstock ' + st.cls + '">' + esc(st.text) + '</span>' : '') +
        '</article>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-db mk-db-catalog" data-mk-db="catalog">' +
    '<div class="mk-db-head">' +
    '<div class="mk-db-ht"><h3 class="mk-db-title">' + esc(o.title || 'База товаров') + '</h3>' +
    '<span class="mk-db-count" data-db-count>' + list.length + ' ' + ruPlural(list.length, 'товар', 'товара', 'товаров') + '</span></div>' +
    '<div class="mk-db-tools">' +
    '<label class="mk-db-search">' + DB_ICO_SEARCH + '<input type="search" placeholder="Название или категория" aria-label="Поиск по базе товаров" /></label>' +
    '<button type="button" class="mk-db-sortbtn" data-db-sortprice>Сортировать по цене</button>' +
    '</div></div>' +
    dbChips('', cats, 'Фильтр по категории') +
    '<div class="mk-db-grid">' + cards + '</div>' +
    '<p class="mk-db-empty" hidden>Ничего не нашлось — измените запрос или категорию.</p>' +
    '</section>'
  );
}

function dbLogBlock(o: Record<string, string>): string {
  const rows = crmRows(o.items);
  const list = rows.length
    ? rows
    : [
        ['10:42', 'Оплата заказа №1042', 'Успех'],
        ['10:40', 'Ошибка вебхука оплаты', 'Ошибка'],
        ['10:38', 'Новая заявка с сайта', 'Инфо'],
        ['10:31', 'Обновлён товар «Кресло Норд»', 'Инфо'],
        ['10:25', 'Пользователь вошёл в систему', 'Успех'],
        ['10:12', 'Превышен лимит попыток входа', 'Ошибка']
      ];
  const levs: string[] = [];
  for (const r of list) {
    const l = (r[2] ?? '').trim();
    if (l && !levs.includes(l)) levs.push(l);
  }
  const items = list
    .map((r) => {
      const time = r[0] ?? '';
      const msg = r[1] ?? '';
      const lev = (r[2] ?? '').trim();
      return (
        '<li' + (lev ? ' data-db-f="' + attr(lev) + '"' : '') + '>' +
        '<time class="mk-db-time">' + esc(time) + '</time>' +
        (lev ? '<span class="mk-db-lev is-' + dbLevelKind(lev) + '">' + esc(lev) + '</span>' : '<span></span>') +
        '<span class="mk-db-msg">' + esc(msg) + '</span></li>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-db mk-db-log" data-mk-db="log">' +
    '<div class="mk-db-head">' +
    '<div class="mk-db-ht"><h3 class="mk-db-title">' + esc(o.title || 'Журнал событий') + '</h3>' +
    '<span class="mk-db-count" data-db-count>' + list.length + ' ' + ruPlural(list.length, 'запись', 'записи', 'записей') + '</span></div>' +
    '<div class="mk-db-tools"><label class="mk-db-search">' + DB_ICO_SEARCH +
    '<input type="search" placeholder="Поиск по событиям" aria-label="Поиск по журналу" /></label></div>' +
    '</div>' +
    dbChips('', levs, 'Фильтр по уровню') +
    '<ul class="mk-db-loglist">' + items + '</ul>' +
    '<p class="mk-db-empty" hidden>Ничего не нашлось — измените запрос или уровень.</p>' +
    '</section>'
  );
}

function dbSchemaBlock(o: Record<string, string>): string {
  const raw = String(o.tables ?? '').trim();
  const src =
    raw ||
    'users: id PK int, name text, email text, created date\norders: id PK int, user_id FK>users.id, total money, status text\norder_items: id PK int, order_id FK>orders.id, product_id FK>products.id, qty int';
  const lines = src
    .split(/\r?\n|;\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tables: { name: string; fields: { name: string; type: string; key: string; ref: string }[] }[] = [];
  const links: string[] = [];
  for (const line of lines) {
    const ci = line.indexOf(':');
    const tname = (ci >= 0 ? line.slice(0, ci) : line).trim();
    const rest = ci >= 0 ? line.slice(ci + 1) : '';
    if (!tname) continue;
    const fields: { name: string; type: string; key: string; ref: string }[] = [];
    for (const fRaw of rest.split(',')) {
      const f = fRaw.trim();
      if (!f) continue;
      const toks = f.split(/\s+/);
      const fname = toks.shift() || '';
      if (!fname) continue;
      let key = '';
      let type = '';
      let ref = '';
      for (const tk of toks) {
        const up = tk.toUpperCase();
        if (up === 'PK') key = 'PK';
        else if (up === 'FK') key = key === 'PK' ? 'PK' : 'FK';
        else if (up === 'UQ') key = key || 'UQ';
        else if (up.startsWith('FK>')) {
          if (key !== 'PK') key = 'FK';
          ref = tk.slice(3);
        } else type = type ? type + ' ' + tk : tk;
      }
      let target = '';
      if (key === 'FK') {
        target = ref;
        if (!target) {
          const base = fname.replace(/_id$/i, '');
          if (base && base !== fname) target = (/[^aeiou]y$/i.test(base) ? base.slice(0, -1) + 'ies' : base + 's') + '.id';
        }
        if (target) links.push(tname + '.' + fname + ' → ' + target);
      }
      fields.push({ name: fname, type, key, ref: target });
    }
    tables.push({ name: tname, fields });
  }
  const nFields = tables.reduce((n, t) => n + t.fields.length, 0);
  const cards = tables
    .map(
      (t) =>
        '<article class="mk-db-tbl">' +
        '<div class="mk-db-tbl-h">' + DB_ICO_TABLE + '<b>' + esc(t.name) + '</b><span>' +
        t.fields.length + ' ' + ruPlural(t.fields.length, 'поле', 'поля', 'полей') + '</span></div>' +
        '<ul class="mk-db-fields">' +
        t.fields
          .map(
            (f) =>
              '<li><span class="mk-db-fname">' + esc(f.name) + '</span>' +
              (f.key ? '<em class="mk-db-fkey is-' + f.key.toLowerCase() + '">' + esc(f.key) + '</em>' : '<span></span>') +
              '<span class="mk-db-ftype">' + esc(f.type || (f.ref ? '→ ' + f.ref : '—')) + '</span></li>'
          )
          .join('') +
        '</ul></article>'
    )
    .join('');
  const linkBar = links.length
    ? '<div class="mk-db-links"><span>Связи:</span>' + links.map((l) => '<span class="mk-db-link">' + esc(l) + '</span>').join('') + '</div>'
    : '';
  return (
    '<section class="mk mk-db mk-db-schema" data-mk-db="schema">' +
    '<div class="mk-db-head"><div class="mk-db-ht"><h3 class="mk-db-title">' + esc(o.title || 'Схема базы данных') + '</h3>' +
    '<span class="mk-db-count">' + tables.length + ' ' + ruPlural(tables.length, 'таблица', 'таблицы', 'таблиц') +
    ' · ' + nFields + ' ' + ruPlural(nFields, 'поле', 'поля', 'полей') + '</span></div></div>' +
    '<div class="mk-db-tables">' + cards + '</div>' + linkBar +
    '</section>'
  );
}

// ---------- медиа и фото ----------

/** Имена стоковых фото из /photos — по умолчанию в медиа-компонентах. */
const MEDIA_STOCK = [
  'arch', 'camera', 'city', 'code', 'coffee', 'food', 'headphones', 'interior',
  'interior2', 'landscape', 'mountains', 'nature', 'portrait', 'portrait2', 'product', 'tech'
];

/**
 * Источник картинки: имя стока (code → /photos/code.jpg), готовый путь или ссылка
 * (https://…, data:image/…, /uploads/…). Пустое значение — запасное фото.
 */
function mediaSrc(raw: string, fallback: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '/photos/' + fallback + '.jpg';
  if (/^(https?:\/\/|data:image\/|blob:|\/|\.\/)/i.test(s)) return s;
  const low = s.toLowerCase().replace(/\.(jpe?g|png|webp|avif|gif|svg)$/i, '');
  if (MEDIA_STOCK.indexOf(low) >= 0) return '/photos/' + low + '.jpg';
  if (/\.(jpe?g|png|webp|avif|gif|svg)$/i.test(s)) return '/photos/' + s;
  return s;
}

/** Строки списка фото: разделитель ; или перевод строки, но не ;base64 у data:image. */
function mediaLines(raw: string): string[] {
  return String(raw ?? '')
    .replace(/;\s*base64,/gi, '\u0001base64,')
    .split(/[;\n]+/)
    .map((s) => s.replace(/\u0001/g, ';').trim())
    .filter(Boolean);
}

/** Список «источник | подпись» через ; или с новой строки. */
function mediaPairs(raw: string): [string, string][] {
  return mediaLines(raw)
    .map((l) => {
      const p = l.split('|').map((x) => x.trim());
      return [p[0] ?? '', p.slice(1).join(' | ').trim()] as [string, string];
    })
    .filter((p) => p[0] || p[1]);
}

/** Колонок в сетке: 2–4 (по умолчанию 3). */
function mediaCols(raw: string): number {
  const n = Math.round(Number(String(raw ?? '').replace(',', '.')) || 3);
  return Math.max(2, Math.min(4, n));
}

const MEDIA_ICO_SLIDE =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5"/><path d="M3 12h18"/><path d="M16 7l5 5-5 5"/></svg>';

const MEDIA_GALLERY_DEF: [string, string][] = [
  ['interior', 'Гостиная'], ['product', 'Детали'], ['coffee', 'Кофейня'],
  ['arch', 'Архитектура'], ['city', 'Город'], ['food', 'Ужин в кафе']
];

const MEDIA_SHOTS_DEF: [string, string][] = [
  ['code', 'Интерфейс редактора'], ['tech', 'Панель аналитики'], ['headphones', 'Карточка товара']
];

const MEDIA_CARDS_DEF: string[][] = [
  ['code', 'Лендинг', 'Страница под одну цель: оффер, преимущества и форма заявки.'],
  ['interior', 'Корпоративный сайт', 'Разделы компании, услуги и контакты в одном стиле.'],
  ['product', 'Интернет-магазин', 'Каталог с карточками товаров, фильтрами и корзиной.']
];

function mediaHeroBlock(o: Record<string, string>): string {
  const style = /^(bg|фон)/i.test(String(o.style ?? '').trim()) ? 'bg' : 'split';
  const img = mediaSrc(o.image, 'code');
  const badge = String(o.badge ?? '').trim();
  const title = String(o.title ?? '').trim() || 'Заголовок первого экрана';
  const text = String(o.text ?? '').trim();
  const btn = String(o.button ?? '').trim();
  const href = String(o.href ?? '').trim() || '#';
  return (
    '<section class="mk mk-media mk-hero mk-hero--' + style + '" data-mk-media="hero">' +
    '<div class="mk-hero-copy">' +
    (badge ? '<span class="mk-hero-badge">' + esc(badge) + '</span>' : '') +
    '<h1 class="mk-hero-title">' + esc(title) + '</h1>' +
    (text ? '<p class="mk-hero-text">' + esc(text) + '</p>' : '') +
    (btn ? '<div class="mk-hero-act"><a class="mk-hero-btn" href="' + attr(href) + '">' + esc(btn) + '</a></div>' : '') +
    '</div>' +
    '<figure class="mk-hero-art"><img class="mk-hero-img" src="' + attr(img) + '" width="1200" height="900" alt="" loading="eager" decoding="async"></figure>' +
    '</section>'
  );
}

function mediaGalleryBlock(o: Record<string, string>): string {
  const parsed = mediaPairs(o.items).slice(0, 12);
  const items: [string, string][] = parsed.length ? parsed : MEDIA_GALLERY_DEF;
  const n = items.length;
  const cells = items
    .map(([rawSrc, cap], i) => {
      const src = mediaSrc(rawSrc, MEDIA_STOCK[i % MEDIA_STOCK.length]);
      const alt = cap || 'Фото ' + (i + 1);
      return (
        '<button type="button" class="mk-gallery-cell" data-mk-gshot="' + i + '" aria-label="' + attr('Открыть фото: ' + alt) + '">' +
        '<img src="' + attr(src) + '" width="1200" height="900" alt="' + attr(alt) + '" loading="lazy" decoding="async">' +
        (cap ? '<span class="mk-gallery-tag">' + esc(cap) + '</span>' : '') +
        '</button>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-media mk-gallery" data-mk-gallery data-mk-media="gallery">' +
    '<div class="mk-media-head"><h2 class="mk-media-title">' + esc(o.title || 'Галерея') + '</h2>' +
    '<span class="mk-media-sub">' + n + ' фото</span></div>' +
    '<div class="mk-gallery-grid" style="--mk-cols:' + mediaCols(o.cols) + '">' + cells + '</div>' +
    '<div class="mk-light" hidden>' +
    '<div class="mk-light-box" role="dialog" aria-modal="true" aria-label="Просмотр фото">' +
    '<img class="mk-light-img" alt="">' +
    '<div class="mk-light-bar"><span class="mk-light-cap"></span><span class="mk-light-count"></span></div>' +
    '<button type="button" class="mk-light-btn mk-light-prev" data-mk-ldir="-1" aria-label="Предыдущее фото">‹</button>' +
    '<button type="button" class="mk-light-btn mk-light-next" data-mk-ldir="1" aria-label="Следующее фото">›</button>' +
    '<button type="button" class="mk-light-btn mk-light-close" aria-label="Закрыть просмотр">×</button>' +
    '</div></div>' +
    '</section>'
  );
}

function mediaShotsBlock(o: Record<string, string>): string {
  const parsed = mediaPairs(o.items).slice(0, 10);
  const items: [string, string][] = parsed.length ? parsed : MEDIA_SHOTS_DEF;
  const n = items.length;
  const fraw = String(o.frame ?? '').trim().toLowerCase();
  const frame = /phone|телефон|моб/.test(fraw) ? 'phone' : /none|нет|без/.test(fraw) ? 'none' : 'browser';
  const url = String(o.url ?? '').trim() || 'mysite.by';
  const firstSrc = mediaSrc(items[0][0], 'code');
  const firstAlt = items[0][1] || 'Скриншот';
  const bar =
    frame === 'browser'
      ? '<div class="mk-shots-bar" aria-hidden="true"><span class="mk-shots-dots"><i></i><i></i><i></i></span>' +
        '<span class="mk-shots-url">' + esc(url) + '</span></div>'
      : '';
  const thumbs = items
    .map(([rawSrc, cap], i) => {
      const src = mediaSrc(rawSrc, MEDIA_STOCK[i % MEDIA_STOCK.length]);
      const label = cap || 'Скриншот ' + (i + 1);
      return (
        '<button type="button" class="mk-shots-thumb' + (i === 0 ? ' is-on' : '') + '" data-mk-sthumb="' + i +
        '" role="tab" aria-selected="' + (i === 0 ? 'true' : 'false') + '" tabindex="' + (i === 0 ? '0' : '-1') +
        '" aria-label="' + attr(label) + '"><img src="' + attr(src) + '" width="320" height="200" alt="" loading="lazy" decoding="async"></button>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-media mk-shots" data-mk-shots data-mk-media="shots">' +
    '<div class="mk-media-head"><h2 class="mk-media-title">' + esc(o.title || 'Скриншоты') + '</h2>' +
    '<span class="mk-media-sub">' + n + ' ' + ruPlural(n, 'скриншот', 'скриншота', 'скриншотов') + '</span></div>' +
    '<div class="mk-shots-stage"><div class="mk-shots-frame mk-shots-frame--' + frame + '">' + bar +
    '<div class="mk-shots-view"><img class="mk-shots-img" src="' + attr(firstSrc) + '" width="1600" height="1000" alt="' + attr(firstAlt) + '" loading="lazy" decoding="async"></div>' +
    '</div></div>' +
    '<div class="mk-shots-nav"' + (n <= 1 ? ' hidden' : '') + '>' +
    '<button type="button" class="mk-shots-arrow" data-mk-sdir="-1" aria-label="Предыдущий скриншот">‹</button>' +
    '<div class="mk-shots-thumbs" role="tablist" aria-label="Скриншоты">' + thumbs + '</div>' +
    '<button type="button" class="mk-shots-arrow" data-mk-sdir="1" aria-label="Следующий скриншот">›</button>' +
    '</div>' +
    '<div class="mk-shots-foot"><span class="mk-shots-cap">' + esc(firstAlt) + '</span>' +
    '<span class="mk-shots-count">1 / ' + n + '</span></div>' +
    '</section>'
  );
}

function mediaCardsBlock(o: Record<string, string>): string {
  const parsed = mediaLines(o.items)
    .map((l) => l.split('|').map((x) => x.trim()))
    .filter((p) => p.length && (p[0] || p[1]));
  const items = (parsed.length ? parsed : MEDIA_CARDS_DEF).slice(0, 9);
  const n = items.length;
  const cards = items
    .map((p, i) => {
      const rawSrc = p[0] ?? '';
      const name = (p[1] ?? '').trim() || 'Карточка';
      const text = p.slice(2).join(' | ').trim();
      const src = mediaSrc(rawSrc, MEDIA_STOCK[i % MEDIA_STOCK.length]);
      return (
        '<article class="mk-cards-item">' +
        '<figure class="mk-cards-pic"><img src="' + attr(src) + '" width="1600" height="1000" alt="' + attr(name) + '" loading="lazy" decoding="async"></figure>' +
        '<div class="mk-cards-body"><h3 class="mk-cards-name">' + esc(name) + '</h3>' +
        (text ? '<p class="mk-cards-text">' + esc(text) + '</p>' : '') +
        '</div></article>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-media mk-cards" data-mk-media="cards">' +
    '<div class="mk-media-head"><h2 class="mk-media-title">' + esc(o.title || 'Карточки с фото') + '</h2>' +
    '<span class="mk-media-sub">' + n + ' ' + ruPlural(n, 'карточка', 'карточки', 'карточек') + '</span></div>' +
    '<div class="mk-cards-grid" style="--mk-cols:' + mediaCols(o.cols) + '">' + cards + '</div>' +
    '</section>'
  );
}

function mediaCompareBlock(o: Record<string, string>): string {
  const before = mediaSrc(o.before, 'arch');
  const after = mediaSrc(o.after, 'interior');
  const bl = String(o.beforeLabel ?? '').trim() || 'До';
  const al = String(o.afterLabel ?? '').trim() || 'После';
  const posRaw = Math.round(Number(String(o.pos ?? '50').replace(',', '.')));
  const pos = Number.isFinite(posRaw) ? Math.max(0, Math.min(100, posRaw)) : 50;
  return (
    '<section class="mk mk-media mk-compare" data-mk-compare data-mk-media="compare">' +
    '<div class="mk-media-head"><h2 class="mk-media-title">' + esc(o.title || 'До и после') + '</h2>' +
    '<span class="mk-media-sub">Потяни ползунок</span></div>' +
    '<div class="mk-compare-stage" style="--mk-pos:' + pos + '%">' +
    '<img class="mk-compare-img mk-compare-after" src="' + attr(after) + '" width="1600" height="1000" alt="' + attr(al) + '" loading="lazy" decoding="async">' +
    '<img class="mk-compare-img mk-compare-beforeimg" src="' + attr(before) + '" width="1600" height="1000" alt="' + attr(bl) + '" loading="lazy" decoding="async">' +
    '<span class="mk-compare-tag mk-compare-tag--l">' + esc(bl) + '</span>' +
    '<span class="mk-compare-tag mk-compare-tag--r">' + esc(al) + '</span>' +
    '<div class="mk-compare-line" aria-hidden="true"><span class="mk-compare-grip">' + MEDIA_ICO_SLIDE + '</span></div>' +
    '<input type="range" class="mk-compare-range" min="0" max="100" step="1" value="' + pos + '" aria-label="' + attr('Сравнение: ' + bl + ' и ' + al) + '">' +
    '</div></section>'
  );
}

// ---------- видео ----------

const VIDEO_DEF_SRC = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
const VIDEO_STOCK: { src: string; poster: string; title: string; dur: string }[] = [
  { src: VIDEO_DEF_SRC, poster: 'code', title: 'Обзор проекта', dur: '0:15' },
  { src: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4', poster: 'interior', title: 'Как это устроено', dur: '0:15' },
  { src: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4', poster: 'city', title: 'Отзыв клиента', dur: '0:15' }
];

function videoSrc(raw: string): string {
  const s = String(raw ?? '').trim();
  return s || VIDEO_DEF_SRC;
}

const VIDEO_ICO_PLAY =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';

function videoHeroBlock(o: Record<string, string>): string {
  const src = videoSrc(o.video);
  const poster = mediaSrc(o.poster, 'code');
  const shade = Math.max(0, Math.min(90, Math.round(Number(String(o.shade ?? '45').replace(',', '.')) || 45)));
  const h = Math.max(320, Math.min(960, Math.round(Number(o.height) || 520)));
  const badge = String(o.badge ?? '').trim();
  const title = String(o.title ?? '').trim() || 'Заголовок первого экрана';
  const text = String(o.text ?? '').trim();
  const btn = String(o.button ?? '').trim();
  const href = String(o.href ?? '').trim() || '#';
  return (
    '<section class="mk mk-video mk-vhero" data-mk-video="hero" style="--mk-vh:' + h + 'px;--mk-shade:' + shade / 100 + '">' +
    '<video class="mk-vhero-vid" src="' + attr(src) + '" poster="' + attr(poster) + '" autoplay muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
    '<span class="mk-vhero-shade" aria-hidden="true"></span>' +
    '<div class="mk-vhero-copy">' +
    (badge ? '<span class="mk-vhero-badge">' + esc(badge) + '</span>' : '') +
    '<h1 class="mk-vhero-title">' + esc(title) + '</h1>' +
    (text ? '<p class="mk-vhero-text">' + esc(text) + '</p>' : '') +
    (btn ? '<div class="mk-vhero-act"><a class="mk-vhero-btn" href="' + attr(href) + '">' + esc(btn) + '</a></div>' : '') +
    '</div></section>'
  );
}

function videoPlayerBlock(o: Record<string, string>): string {
  const src = videoSrc(o.video);
  const poster = mediaSrc(o.poster, 'code');
  const title = String(o.title ?? '').trim() || 'Видео';
  const sub = String(o.sub ?? '').trim();
  const note = String(o.note ?? '').trim();
  return (
    '<section class="mk mk-video mk-vplayer" data-mk-video="player">' +
    '<div class="mk-video-head"><h2 class="mk-video-title">' + esc(title) + '</h2>' +
    (sub ? '<span class="mk-video-sub">' + esc(sub) + '</span>' : '') + '</div>' +
    '<div class="mk-vplayer-box"><video class="mk-vplayer-vid" controls playsinline preload="metadata" poster="' + attr(poster) + '" src="' + attr(src) + '"></video></div>' +
    (note ? '<p class="mk-vplayer-note">' + esc(note) + '</p>' : '') +
    '</section>'
  );
}

function videoCardsBlock(o: Record<string, string>): string {
  const raw = String(o.items ?? '').trim();
  const parsed = mediaLines(raw)
    .map((l) => l.split('|').map((x) => x.trim()))
    .filter((p) => p.some(Boolean));
  const items = parsed.slice(0, 9).map((p, i) => {
    const def = VIDEO_STOCK[i % VIDEO_STOCK.length];
    return {
      src: p[0] ? videoSrc(p[0]) : def.src,
      poster: mediaSrc(p[1] ?? '', def.poster),
      title: p[2] || def.title,
      dur: p[3] || def.dur
    };
  });
  const list = items.length ? items : VIDEO_STOCK.slice(0, 3);
  const n = list.length;
  const cols = mediaCols(o.cols);
  const cards = list
    .map(
      (v) =>
        '<button type="button" class="mk-vcard" data-mk-vsrc="' + attr(v.src) + '" data-mk-vposter="' + attr(v.poster) +
        '" data-mk-vname="' + attr(v.title) + '" aria-label="' + attr('Смотреть: ' + v.title) + '">' +
        '<span class="mk-vcard-pic"><img src="' + attr(v.poster) + '" width="640" height="360" alt="" loading="lazy" decoding="async">' +
        '<i class="mk-vcard-play" aria-hidden="true">' + VIDEO_ICO_PLAY + '</i>' +
        (v.dur ? '<em class="mk-vcard-dur">' + esc(v.dur) + '</em>' : '') + '</span>' +
        '<span class="mk-vcard-body"><b class="mk-vcard-name">' + esc(v.title) + '</b>' +
        '<span class="mk-vcard-meta">' + esc('Видео' + (v.dur ? ' · ' + v.dur : '')) + '</span></span>' +
        '</button>'
    )
    .join('');
  return (
    '<section class="mk mk-video mk-vcards" data-mk-vcards data-mk-video="cards">' +
    '<div class="mk-video-head"><h2 class="mk-video-title">' + esc(o.title || 'Видео') + '</h2>' +
    '<span class="mk-video-sub">' + n + ' ' + ruPlural(n, 'ролик', 'ролика', 'роликов') + '</span></div>' +
    '<div class="mk-vcards-grid" style="--mk-cols:' + cols + '">' + cards + '</div>' +
    '<div class="mk-vlight" hidden>' +
    '<div class="mk-vlight-box" role="dialog" aria-modal="true" aria-label="' + attr('Просмотр видео') + '">' +
    '<button type="button" class="mk-vlight-close" aria-label="Закрыть видео">×</button>' +
    '<video controls playsinline preload="metadata"></video>' +
    '<p class="mk-vlight-name"></p>' +
    '</div></div>' +
    '</section>'
  );
}

function videoSplitBlock(o: Record<string, string>): string {
  const src = videoSrc(o.video);
  const poster = mediaSrc(o.poster, 'code');
  const rev = /^(1|true|да|on)$/i.test(String(o.reverse ?? '').trim());
  const badge = String(o.badge ?? '').trim();
  const title = String(o.title ?? '').trim() || 'Видео о проекте';
  const text = String(o.text ?? '').trim();
  const pts = lines(o.points);
  const btn = String(o.button ?? '').trim();
  const href = String(o.href ?? '').trim() || '#';
  return (
    '<section class="mk mk-video mk-vsplit' + (rev ? ' mk-vsplit--rev' : '') + '" data-mk-video="split">' +
    '<div class="mk-vsplit-media"><video controls playsinline preload="metadata" poster="' + attr(poster) + '" src="' + attr(src) + '"></video></div>' +
    '<div class="mk-vsplit-copy">' +
    (badge ? '<span class="mk-vsplit-badge">' + esc(badge) + '</span>' : '') +
    '<h2 class="mk-vsplit-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-vsplit-text">' + esc(text) + '</p>' : '') +
    (pts.length ? '<ul class="mk-vsplit-list">' + pts.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
    (btn ? '<div class="mk-vsplit-act"><a class="mk-vsplit-btn" href="' + attr(href) + '">' + esc(btn) + '</a></div>' : '') +
    '</div></section>'
  );
}

// ---------- подвалы сайта ----------

function ftLinks(raw: string): [string, string][] {
  return splitItems(raw).map(([t, u]) => [t || 'Ссылка', u || '#']);
}

function ftBrandHtml(brand: string, href = '#'): string {
  const b = String(brand ?? '').trim() || 'Студия';
  const letter = b.replace(/[«»"']/g, '').trim().charAt(0).toUpperCase() || 'S';
  return (
    '<a class="mk-footer-brand" href="' + attr(href) + '"><span class="mk-footer-logo" aria-hidden="true">' +
    esc(letter) + '</span><span>' + esc(b) + '</span></a>'
  );
}

function ftLinksHtml(pairs: [string, string][]): string {
  return (
    '<ul class="mk-footer-links">' +
    pairs.map(([t, u]) => '<li><a href="' + attr(u) + '">' + esc(t) + '</a></li>').join('') +
    '</ul>'
  );
}

function ftTelHref(phone: string): string {
  return 'tel:' + String(phone ?? '').replace(/[^\d+]/g, '');
}

function ftColumns(raw: string): { title: string; items: string[] }[] {
  const parts = String(raw ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: { title: string; items: string[] }[] = [];
  for (const seg of parts) {
    const i = seg.indexOf(':');
    const title = (i < 0 ? seg : seg.slice(0, i)).trim() || 'Раздел';
    const rest = i < 0 ? '' : seg.slice(i + 1).trim();
    const items = rest
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (items.length) out.push({ title, items });
  }
  return out;
}

function footerMiniBlock(o: Record<string, string>): string {
  const copy = String(o.copy ?? '').trim() || '© 2026 «Студия». Все права защищены.';
  return (
    '<footer class="mk mk-footer mk-ft-mini" data-mk-footer="mini">' +
    '<div class="mk-footer-bottom"><span class="mk-footer-copy">' + esc(copy) + '</span>' +
    ftLinksHtml(ftLinks(o.links || 'Политика | #; Условия | #; Карта сайта | #')) +
    '</div></footer>'
  );
}

function footerSimpleBlock(o: Record<string, string>): string {
  const brand = String(o.brand ?? '').trim() || 'Студия';
  const tagline = String(o.tagline ?? '').trim();
  const phone = String(o.phone ?? '').trim();
  const email = String(o.email ?? '').trim();
  const copy = String(o.copy ?? '').trim() || '© 2026 ' + brand + '. Все права защищены.';
  return (
    '<footer class="mk mk-footer mk-ft-simple" data-mk-footer="simple">' +
    '<div class="mk-ft-simple-top">' +
    '<div class="mk-ft-brandcol">' + ftBrandHtml(brand) +
    (tagline ? '<p class="mk-footer-about">' + esc(tagline) + '</p>' : '') + '</div>' +
    '<div class="mk-ft-contact">' +
    (phone ? '<a class="mk-footer-tel" href="' + attr(ftTelHref(phone)) + '">' + esc(phone) + '</a>' : '') +
    (email ? '<a href="' + attr('mailto:' + email) + '">' + esc(email) + '</a>' : '') +
    '</div></div>' +
    '<div class="mk-footer-bottom"><span class="mk-footer-copy">' + esc(copy) + '</span>' +
    ftLinksHtml(ftLinks(o.links || 'Политика | #; Условия | #; Карта сайта | #')) +
    '</div></footer>'
  );
}

function footerColsBlock(o: Record<string, string>): string {
  const brand = String(o.brand ?? '').trim() || 'Студия';
  const about = String(o.about ?? '').trim();
  const copy = String(o.copy ?? '').trim() || '© 2026 ' + brand + '. Все права защищены.';
  const cols = ftColumns(
    o.columns ||
      'Услуги: Сайты, Приложения, Дизайн; Компания: О нас, Портфолио, Блог; Контакты: +375 29 123-45-67, hello@studio.by, Минск'
  );
  const colsHtml = cols.length
    ? cols
        .map(
          (c) =>
            '<div class="mk-ft-col"><h3>' + esc(c.title) + '</h3><ul>' +
            c.items.map((it) => '<li><a href="#">' + esc(it) + '</a></li>').join('') +
            '</ul></div>'
        )
        .join('')
    : '';
  const socials = ftLinks(o.socials || 'TG | #; VK | #; YT | #');
  return (
    '<footer class="mk mk-footer mk-ft-cols" data-mk-footer="cols">' +
    '<div class="mk-ft-cols-grid">' +
    '<div class="mk-ft-brandcol">' + ftBrandHtml(brand) +
    (about ? '<p class="mk-footer-about">' + esc(about) + '</p>' : '') +
    '<div class="mk-ft-social">' +
    socials.map(([t, u]) => '<a href="' + attr(u) + '" aria-label="' + attr(t) + '">' + esc(t) + '</a>').join('') +
    '</div></div>' +
    colsHtml +
    '</div>' +
    '<div class="mk-footer-bottom"><span class="mk-footer-copy">' + esc(copy) + '</span>' +
    ftLinksHtml(ftLinks(o.links || 'Политика | #; Условия | #; Карта сайта | #')) +
    '</div></footer>'
  );
}

function footerCtaBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || 'Начнём ваш проект';
  const text = String(o.text ?? '').trim();
  const btn = String(o.button ?? '').trim() || 'Обсудить задачу';
  const href = String(o.href ?? '').trim() || '#contact';
  const phone = String(o.phone ?? '').trim();
  const email = String(o.email ?? '').trim();
  const address = String(o.address ?? '').trim();
  const copy = String(o.copy ?? '').trim() || '© 2026 «Студия». Все права защищены.';
  return (
    '<footer class="mk mk-footer mk-ft-cta" data-mk-footer="cta">' +
    '<div class="mk-ft-cta-top">' +
    '<div class="mk-ft-cta-copy"><h2 class="mk-ft-cta-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-ft-cta-text">' + esc(text) + '</p>' : '') +
    '<div class="mk-ft-cta-act"><a class="mk-ft-cta-btn" href="' + attr(href) + '">' + esc(btn) + '</a></div></div>' +
    '<div class="mk-ft-cta-list">' +
    (phone ? '<div><small>Телефон</small><a class="mk-footer-tel" href="' + attr(ftTelHref(phone)) + '">' + esc(phone) + '</a></div>' : '') +
    (email ? '<div><small>Почта</small><a href="' + attr('mailto:' + email) + '">' + esc(email) + '</a></div>' : '') +
    (address ? '<div><small>Адрес</small><span>' + esc(address) + '</span></div>' : '') +
    '</div></div>' +
    '<div class="mk-footer-bottom"><span class="mk-footer-copy">' + esc(copy) + '</span>' +
    ftLinksHtml(ftLinks(o.links || 'Политика | #; Условия | #')) +
    '</div></footer>'
  );
}

function footerNewsBlock(o: Record<string, string>): string {
  const brand = String(o.brand ?? '').trim() || 'Студия';
  const title = String(o.title ?? '').trim() || 'Полезное — раз в неделю';
  const text = String(o.text ?? '').trim();
  const btn = String(o.button ?? '').trim() || 'Подписаться';
  const ok = String(o.ok ?? '').trim() || 'Спасибо! Подписка оформлена.';
  const note = String(o.note ?? '').trim();
  const copy = String(o.copy ?? '').trim() || '© 2026 ' + brand + '. Все права защищены.';
  const pts = lines(o.points || 'Короткие разборы без воды; Только полезные находки; Отписка в один клик');
  return (
    '<footer class="mk mk-footer mk-ft-news" data-mk-footer="news">' +
    '<div class="mk-ft-news-top">' +
    '<div class="mk-ft-news-copy">' + ftBrandHtml(brand) +
    '<h2 class="mk-ft-news-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-ft-news-text">' + esc(text) + '</p>' : '') +
    (pts.length ? '<ul class="mk-ft-news-points">' + pts.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
    '</div>' +
    '<div class="mk-ft-news-box">' +
    '<form class="mk-ft-news-form" data-mk-news-form data-mk-news-ok="' + attr(ok) + '" novalidate>' +
    '<input type="email" name="email" placeholder="Ваш e-mail" aria-label="Электронная почта" autocomplete="email">' +
    '<button type="submit">' + esc(btn) + '</button>' +
    '</form>' +
    '<p class="mk-ft-news-ok" role="status" hidden></p>' +
    (note ? '<p class="mk-ft-news-note">' + esc(note) + '</p>' : '') +
    '</div></div>' +
    '<div class="mk-footer-bottom"><span class="mk-footer-copy">' + esc(copy) + '</span>' +
    ftLinksHtml(ftLinks(o.links || 'Политика | #; Условия | #')) +
    '</div></footer>'
  );
}

// ---------- 3D и AR ----------

const XR_DEF_MODEL = 'https://modelviewer.dev/shared-assets/models/Astronaut.glb';

function xrModelSrc(raw: string, fallback = XR_DEF_MODEL): string {
  const s = String(raw ?? '').trim();
  return s || fallback;
}

function xrArButton(label: string): string {
  return (
    '<button slot="ar-button" type="button" class="mk-xr-btn mk-xr-btn--main mk-xr-ar-slot">' +
    esc(label || 'Смотреть в AR') + '</button>'
  );
}

function model3dViewerBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || '3D-просмотр';
  const sub = String(o.sub ?? '').trim();
  const model = xrModelSrc(o.model);
  const poster = mediaSrc(o.poster, 'product');
  const alt = String(o.alt ?? '').trim() || title;
  const auto = !/^(0|false|нет|off)$/i.test(String(o.auto ?? '1').trim());
  const ar = /^(1|true|да|on)$/i.test(String(o.ar ?? '1').trim());
  const hint = String(o.hint ?? '').trim() || 'Вращайте модель мышью или пальцем, масштаб — колесом или двумя пальцами.';
  return (
    '<section class="mk mk-xr mk-xr-viewer" data-mk-xr-viewer data-mk-xr="viewer">' +
    '<div class="mk-xr-head"><h2 class="mk-xr-title">' + esc(title) + '</h2>' +
    (sub ? '<span class="mk-xr-sub">' + esc(sub) + '</span>' : '') + '</div>' +
    '<div class="mk-xr-stagebox mk-xrv-stage">' +
    '<model-viewer src="' + attr(model) + '" poster="' + attr(poster) + '" alt="' + attr(alt) + '" camera-controls touch-action="pan-y" interaction-prompt="none" shadow-intensity="1" exposure="1"' +
    (auto ? ' auto-rotate auto-rotate-delay="1200" rotation-per-second="18deg"' : '') +
    (ar ? ' ar ar-modes="webxr scene-viewer quick-look"' : '') + '>' +
    (ar ? xrArButton('Смотреть в AR') : '') +
    '</model-viewer>' +
    '<div class="mk-xrv-fallback"><img src="' + attr(poster) + '" alt=""><span>3D-модель: вращайте мышью или пальцем.</span></div>' +
    '</div>' +
    '<p class="mk-xr-hint">' + esc(hint) + '</p>' +
    '</section>'
  );
}

function model3dCubeBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || '3D-куб';
  const sub = String(o.sub ?? '').trim() || '3D · потяните';
  const hint = String(o.hint ?? '').trim() || 'Потяните куб мышью или пальцем — он повернётся; двойной клик вернёт исходный вид.';
  const auto = !/^(0|false|нет|off)$/i.test(String(o.auto ?? '1').trim());
  const faceDef: [string, string, string][] = [
    ['front', 'front', 'code'],
    ['right', 'right', 'city'],
    ['back', 'back', 'interior'],
    ['left', 'left', 'product'],
    ['top', 'top', 'landscape'],
    ['bottom', 'bottom', 'coffee']
  ];
  const faces = faceDef
    .map(([key, face, fb]) => {
      const src = mediaSrc(o[key] ?? '', fb);
      const label = key === 'front' ? 'Спереди' : key === 'right' ? 'Справа' : key === 'back' ? 'Сзади' : key === 'left' ? 'Слева' : key === 'top' ? 'Сверху' : 'Снизу';
      return '<div class="mk-xrc-face" data-face="' + face + '"><img src="' + attr(src) + '" alt="' + attr(label) + '" loading="lazy" decoding="async"></div>';
    })
    .join('');
  return (
    '<section class="mk mk-xr mk-xr-cube" data-mk-xr-cube data-mk-xr="cube" data-mk-auto="' + (auto ? '1' : '0') + '">' +
    '<div class="mk-xr-head"><h2 class="mk-xr-title">' + esc(title) + '</h2><span class="mk-xr-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-xr-stagebox mk-xrc-stage">' +
    '<div class="mk-xrc-scene"><span class="mk-xrc-shadow" aria-hidden="true"></span>' +
    '<div class="mk-xrc-cube">' + faces + '</div></div>' +
    '</div>' +
    '<div class="mk-xr-tools">' +
    '<button type="button" class="mk-xr-btn" data-mk-xrc-auto aria-pressed="' + (auto ? 'true' : 'false') + '">' + (auto ? 'Пауза' : 'Вращать') + '</button>' +
    '<button type="button" class="mk-xr-btn" data-mk-xrc-reset>Сброс</button>' +
    '</div>' +
    '<p class="mk-xr-hint">' + esc(hint) + '</p>' +
    '</section>'
  );
}

function model3dCarouselBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || '3D-карусель';
  const sub = String(o.sub ?? '').trim() || 'Потяните или листайте';
  const raw = String(o.items ?? '').trim();
  const parsed = mediaPairs(raw).slice(0, 8);
  const defItems: [string, string][] = [['interior', 'Гостиная'], ['product', 'Детали'], ['coffee', 'Кофейня'], ['arch', 'Архитектура'], ['city', 'Город']];
  const list = parsed.length ? parsed : defItems;
  const auto = !/^(0|false|нет|off)$/i.test(String(o.auto ?? '1').trim());
  const cards = list
    .map(([rawSrc, cap], i) => {
      const src = mediaSrc(rawSrc, MEDIA_STOCK[i % MEDIA_STOCK.length]);
      const label = cap || 'Фото ' + (i + 1);
      return (
        '<figure class="mk-c3d-card"><img src="' + attr(src) + '" width="400" height="300" alt="' + attr(label) + '" loading="lazy" decoding="async">' +
        '<figcaption class="mk-c3d-cap">' + esc(label) + '</figcaption></figure>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-xr mk-xr-carousel" data-mk-xr-carousel data-mk-xr="carousel" data-mk-auto="' + (auto ? '1' : '0') + '">' +
    '<div class="mk-xr-head"><h2 class="mk-xr-title">' + esc(title) + '</h2><span class="mk-xr-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-xr-stagebox mk-c3d-stage"><div class="mk-c3d-ring">' + cards + '</div></div>' +
    '<div class="mk-c3d-nav">' +
    '<button type="button" class="mk-xr-btn" data-mk-c3d-dir="-1" aria-label="Предыдущая карточка">‹</button>' +
    '<button type="button" class="mk-xr-btn" data-mk-c3d-auto aria-pressed="' + (auto ? 'true' : 'false') + '">' + (auto ? 'Пауза' : 'Вращать') + '</button>' +
    '<button type="button" class="mk-xr-btn" data-mk-c3d-dir="1" aria-label="Следующая карточка">›</button>' +
    '</div>' +
    '</section>'
  );
}

function arRoomBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || 'AR-примерка';
  const sub = String(o.sub ?? '').trim() || 'Перетащите предмет по комнате';
  const photo = mediaSrc(o.photo, 'interior');
  const object = mediaSrc(o.object, 'product');
  const size = Math.max(10, Math.min(62, Math.round(Number(String(o.size ?? '28').replace(',', '.')) || 28)));
  const hint = String(o.hint ?? '').trim() || 'Потяните предмет в нужное место, кнопками «Увеличить» и «Уменьшить» подберите размер.';
  return (
    '<section class="mk mk-xr mk-xr-arroom" data-mk-xr-arroom data-mk-xr="arroom">' +
    '<div class="mk-xr-head"><h2 class="mk-xr-title">' + esc(title) + '</h2><span class="mk-xr-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-xr-stagebox mk-arroom-stage">' +
    '<img class="mk-arroom-photo" src="' + attr(photo) + '" alt="' + attr('Фото комнаты') + '" loading="lazy" decoding="async">' +
    '<span class="mk-arroom-hud">AR · примерка</span>' +
    '<div class="mk-arroom-obj is-photo" data-mk-w="' + size + '" style="--mk-arroom-w:' + size + '%"><img src="' + attr(object) + '" alt="' + attr('Предмет') + '" loading="lazy" decoding="async"></div>' +
    '</div>' +
    '<div class="mk-xr-tools">' +
    '<button type="button" class="mk-xr-btn" data-mk-arroom-size="-">Уменьшить</button>' +
    '<button type="button" class="mk-xr-btn" data-mk-arroom-size="+">Увеличить</button>' +
    '<button type="button" class="mk-xr-btn" data-mk-arroom-size="0">Поставить на место</button>' +
    '</div>' +
    '<p class="mk-xr-hint">' + esc(hint) + '</p>' +
    '</section>'
  );
}

function arStageBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || 'Смотреть в AR';
  const sub = String(o.sub ?? '').trim() || 'Дополненная реальность';
  const model = xrModelSrc(o.model);
  const ios = String(o.ios ?? '').trim();
  const poster = mediaSrc(o.poster, 'product');
  const alt = String(o.alt ?? '').trim() || title;
  const hint = String(o.hint ?? '').trim();
  return (
    '<section class="mk mk-xr mk-xr-arstage" data-mk-xr-arstage data-mk-xr="arstage">' +
    '<div class="mk-xr-head"><h2 class="mk-xr-title">' + esc(title) + '</h2><span class="mk-xr-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-xr-stagebox mk-ars-stage">' +
    '<model-viewer src="' + attr(model) + '" poster="' + attr(poster) + '" alt="' + attr(alt) + '"' +
    (ios ? ' ios-src="' + attr(ios) + '"' : '') +
    ' ar ar-modes="webxr scene-viewer quick-look" camera-controls touch-action="pan-y" interaction-prompt="none" shadow-intensity="1" exposure="1">' +
    xrArButton('Открыть в AR') +
    '</model-viewer>' +
    '<div class="mk-xrv-fallback"><img src="' + attr(poster) + '" alt=""><span>AR-модель: нажмите «Открыть в AR» на телефоне.</span></div>' +
    '</div>' +
    '<div class="mk-ars-bar"><p class="mk-ars-status" data-ok="AR поддерживается: нажмите «Открыть в AR» — модель встанет перед вами." data-no="Откройте страницу на телефоне: AR запустится в AR-браузере (Android) или через Quick Look (iPhone).">Откройте на телефоне — AR заработает в один тап.</p></div>' +
    '<div class="mk-ars-steps">' +
    '<div class="mk-ars-step"><b>Шаг 1</b>Наведите камеру на пол или стол.</div>' +
    '<div class="mk-ars-step"><b>Шаг 2</b>Поставьте модель и обходите её кругом.</div>' +
    '<div class="mk-ars-step"><b>Шаг 3</b>Сделайте фото и поделитесь с друзьями.</div>' +
    '</div>' +
    (hint ? '<p class="mk-xr-hint">' + esc(hint) + '</p>' : '') +
    '</section>'
  );
}

// ---------- эффекты прокрутки ----------

function scrollRevealBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || 'Появление при прокрутке';
  const sub = String(o.sub ?? '').trim() || 'Эффект появления';
  const fxRaw = String(o.effect ?? 'up').trim().toLowerCase();
  const fx = /^(up|left|right|zoom|blur|fade)$/.test(fxRaw) ? fxRaw : 'up';
  const step = Math.max(0, Math.min(500, Math.round(Number(o.step ?? '90') || 0)));
  const pairs = splitItems(
    o.items || 'Первый экран | Крупный оффер и кнопка действия; Преимущества | Три причины выбрать вас; Отзывы | Живые истории клиентов; Призыв | Форма заявки внизу страницы'
  ).slice(0, 8);
  const list = pairs.length ? pairs : ([['Раздел', 'Текст']] as [string, string][]);
  const cards = list
    .map(
      ([name, text], i) =>
        '<article class="mk-reveal-card mk-rv" data-mk-rv="' + fx + '" data-mk-rv-delay="' + i * step + '">' +
        '<span class="mk-reveal-n" aria-hidden="true">' + (i + 1) + '</span>' +
        '<h3 class="mk-reveal-name">' + esc(name || 'Раздел ' + (i + 1)) + '</h3>' +
        (text ? '<p class="mk-reveal-text">' + esc(text) + '</p>' : '') +
        '</article>'
    )
    .join('');
  return (
    '<section class="mk mk-scroll mk-scroll-reveal" data-mk-scroll="reveal">' +
    '<div class="mk-scroll-head"><h2 class="mk-scroll-title">' + esc(title) + '</h2>' +
    '<span class="mk-scroll-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-reveal-grid">' + cards + '</div>' +
    '</section>'
  );
}

function scrollProgressBlock(o: Record<string, string>): string {
  const h = Math.max(2, Math.min(12, Math.round(Number(o.thickness ?? '4') || 4)));
  const show = /^(1|true|да|on)$/i.test(String(o.show ?? '1').trim());
  const demo = /^(1|true|да|on)$/i.test(String(o.demo ?? '1').trim());
  const text =
    String(o.text ?? '').trim() ||
    'Полоса сверху показывает, сколько страницы уже пройдено. Прокрутите вниз — индикатор заполнится до 100%.';
  return (
    '<section class="mk mk-scroll mk-scroll-progress" data-mk-scroll="progress" style="--mk-sp-h:' + h + 'px">' +
    '<div class="mk-sp" data-mk-sp role="progressbar" aria-label="Прогресс прокрутки" aria-valuemin="0" aria-valuemax="100">' +
    '<span class="mk-sp-fill"></span>' +
    (show ? '<em class="mk-sp-num">0%</em>' : '') +
    '</div>' +
    (demo ? '<p class="mk-sp-demo">' + esc(text) + '</p>' : '') +
    '</section>'
  );
}

function scrollParallaxBlock(o: Record<string, string>): string {
  const img = mediaSrc(o.image, 'landscape');
  const badge = String(o.badge ?? '').trim();
  const title = String(o.title ?? '').trim() || 'Заголовок параллакс-блока';
  const text = String(o.text ?? '').trim();
  const btn = String(o.button ?? '').trim();
  const href = String(o.href ?? '').trim() || '#';
  const power = Math.max(0, Math.min(0.8, Number(String(o.power ?? '0.35').replace(',', '.')) || 0.35));
  const h = Math.max(280, Math.min(900, Math.round(Number(o.height ?? '420') || 420)));
  return (
    '<section class="mk mk-scroll mk-par" data-mk-scroll="parallax" data-mk-par="' + power + '" style="--mk-par-h:' + h + 'px">' +
    '<span class="mk-par-bg" style="background-image:url(\'' + img.replace(/'/g, '%27') + '\')" aria-hidden="true"></span>' +
    '<span class="mk-par-shade" aria-hidden="true"></span>' +
    '<div class="mk-par-copy">' +
    (badge ? '<span class="mk-par-badge">' + esc(badge) + '</span>' : '') +
    '<h2 class="mk-par-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-par-text">' + esc(text) + '</p>' : '') +
    (btn ? '<div class="mk-par-act"><a class="mk-par-btn" href="' + attr(href) + '">' + esc(btn) + '</a></div>' : '') +
    '</div></section>'
  );
}

function scrollStickyBlock(o: Record<string, string>): string {
  const title = String(o.title ?? '').trim() || 'Как мы работаем';
  const text = String(o.text ?? '').trim();
  const top = Math.max(0, Math.min(160, Math.round(Number(o.top ?? '18') || 0)));
  const pairs = splitItems(
    o.items ||
      'Брифинг | Обсуждаем задачу, цели и сроки.; Прототип | Собираем структуру и первый экран.; Дизайн | Доводим визуал и адаптив под телефон.; Запуск | Публикуем и подключаем аналитику.'
  ).slice(0, 8);
  const list = pairs.length ? pairs : ([['Шаг', 'Описание']] as [string, string][]);
  const steps = list
    .map(
      ([name, desc], i) =>
        '<article class="mk-sticky-step"><span class="mk-sticky-num" aria-hidden="true">' + (i + 1) + '</span>' +
        '<div><h3>' + esc(name || 'Шаг ' + (i + 1)) + '</h3>' +
        (desc ? '<p>' + esc(desc) + '</p>' : '') + '</div></article>'
    )
    .join('');
  return (
    '<section class="mk mk-scroll mk-scroll-sticky" data-mk-scroll="sticky" style="--mk-sticky-top:' + top + 'px">' +
    '<div class="mk-sticky">' +
    '<div class="mk-sticky-head"><h2 class="mk-sticky-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-sticky-text">' + esc(text) + '</p>' : '') + '</div>' +
    '<div class="mk-sticky-steps">' + steps + '</div>' +
    '</div></section>'
  );
}

function scrollMarqueeBlock(o: Record<string, string>): string {
  const items = lines(o.items || 'Дизайн; Разработка; Брендинг; Поддержка; Аналитика');
  const list = items.length ? items.slice(0, 12) : ['Дизайн', 'Разработка', 'Брендинг'];
  const speed = Math.max(6, Math.min(90, Math.round(Number(o.speed ?? '26') || 26)));
  const rev = /^(1|true|да|on)$/i.test(String(o.reverse ?? '0').trim());
  const repeat = Math.max(1, Math.min(4, Math.round(Number(o.repeat ?? '2') || 2)));
  const one: string[] = [];
  for (let r = 0; r < repeat; r++) for (const it of list) one.push(it);
  const group =
    '<div class="mk-marquee-group">' +
    one.map((it) => '<span class="mk-marquee-item">' + esc(it) + '</span>').join('') +
    '</div>';
  const group2 = group.replace('class="mk-marquee-group"', 'class="mk-marquee-group" aria-hidden="true"');
  return (
    '<div class="mk mk-marquee" data-mk-marquee data-mk-scroll="marquee" data-mk-marq-rev="' + (rev ? '1' : '0') + '" data-mk-marq-play="1" style="--mk-marq-dur:' + speed + 's">' +
    '<div class="mk-marquee-track">' + group + group2 + '</div>' +
    '</div>'
  );
}

// ---------- поля и ввод ----------

const INP_ICO_EYE =
  '<svg class="mk-in-eye-open" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>' +
  '<svg class="mk-in-eye-off" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.6A10.8 10.8 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17 17 0 0 1-3.1 4"/><path d="M6.3 7.6A16.6 16.6 0 0 0 2 12s3.6 6.5 10 6.5c1.5 0 2.9-.4 4.1-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

const INP_ICO_CARET =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

function inHead(title: string, sub: string): string {
  return (
    '<div class="mk-in-head"><h2 class="mk-in-title">' + esc(title) + '</h2>' +
    (sub ? '<span class="mk-in-sub">' + esc(sub) + '</span>' : '') + '</div>'
  );
}

const IN_FORM_DEF: { name: string; type: string }[] = [
  { name: 'Имя', type: 'text' },
  { name: 'Электронная почта', type: 'email' },
  { name: 'Телефон', type: 'tel' },
  { name: 'Пароль', type: 'password' },
  { name: 'Комментарий', type: 'textarea' }
];

function inputsFormBlock(o: Record<string, string>, ctx: KitCtx): string {
  const parsed = lines(o.fields).map((l) => {
    const i = l.indexOf(':');
    const name = (i < 0 ? l : l.slice(0, i)).trim();
    const t = (i < 0 ? 'text' : l.slice(i + 1)).trim().toLowerCase();
    const type = /^(email|tel|password|textarea|text)$/.test(t) ? t : 'text';
    return { name, type };
  }).filter((f) => f.name);
  const items = (parsed.length ? parsed : IN_FORM_DEF).slice(0, 8);
  const fieldsHtml = items
    .map((f, i) => {
      const id = ctx.uid + '-f' + i;
      const label = '<label class="mk-in-label" for="' + attr(id) + '">' + esc(f.name) + '</label>';
      if (f.type === 'textarea') {
        return (
          '<div class="mk-in-field mk-in-field--area" data-in-type="textarea">' + label +
          '<span class="mk-in-box"><textarea class="mk-in-area" id="' + attr(id) + '" data-in-input maxlength="160" rows="3" placeholder="' + attr('Коротко о задаче и сроках') + '"></textarea>' +
          '<span class="mk-in-count" data-in-count>0 / 160</span></span>' +
          '<span class="mk-in-hint" data-in-hint></span></div>'
        );
      }
      const isEmail = f.type === 'email';
      const isTel = f.type === 'tel';
      const isPw = f.type === 'password';
      const ph = isEmail
        ? 'name@mail.by'
        : isTel
          ? '+375 (29) 123-45-67'
          : isPw
            ? 'Минимум 6 символов'
            : /имя/i.test(f.name)
              ? 'Ваше имя'
              : 'Введите значение';
      const input =
        '<input class="mk-in-input" id="' + attr(id) + '" data-in-input' +
        (isTel ? ' type="tel" inputmode="tel" autocomplete="tel" data-in-mask="+375 (##) ###-##-##"' : '') +
        (isEmail ? ' type="email" inputmode="email" autocomplete="email"' : '') +
        (isPw ? ' type="password" autocomplete="new-password"' : '') +
        (!isEmail && !isTel && !isPw ? ' type="text" autocomplete="off"' : '') +
        ' placeholder="' + attr(ph) + '">';
      return (
        '<div class="mk-in-field" data-in-type="' + f.type + '">' + label +
        '<span class="mk-in-box' + (isPw ? ' mk-in-box--pw' : '') + '">' + input +
        '<button type="button" class="mk-in-clear" data-in-clear aria-label="Очистить поле" hidden>×</button>' +
        (isPw ? '<button type="button" class="mk-in-eye" data-in-eye aria-pressed="false" aria-label="Показать пароль">' + INP_ICO_EYE + '</button>' : '') +
        '</span><span class="mk-in-hint" data-in-hint></span></div>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-inputs mk-in-form" data-mk-fields>' +
    inHead(String(o.title ?? '').trim() || 'Заявка на консультацию', String(o.sub ?? '').trim() || 'Проверка полей') +
    '<div class="mk-in-grid">' + fieldsHtml + '</div></section>'
  );
}

const IN_SELECT_DEF = ['landing | Лендинг', 'shop | Интернет-магазин', 'corp | Корпоративный сайт', 'seo | Продвижение'];

function inputsSelectBlock(o: Record<string, string>, ctx: KitCtx): string {
  const raw = lines(o.options);
  const opts = (raw.length ? raw : IN_SELECT_DEF)
    .slice(0, 12)
    .map((l, i) => {
      const p = l.split('|');
      const value = p.length > 1 ? p[0].trim() : String(i + 1);
      const label = (p.length > 1 ? p.slice(1).join('|') : p[0]).trim();
      return { value, label };
    })
    .filter((x) => x.value && x.label);
  const list = opts.length ? opts : [{ value: '1', label: 'Первый пункт' }];
  const tpl = String(o.tpl ?? '').trim() || 'Выбрано: {value} · код {key}';
  const id = ctx.uid + '-sel';
  return (
    '<section class="mk mk-inputs mk-in-select" data-mk-select data-in-tpl="' + attr(tpl) + '">' +
    inHead(String(o.title ?? '').trim() || 'Выбор услуги', String(o.sub ?? '').trim() || 'Подстановка значения') +
    '<div class="mk-in-grid"><div class="mk-in-field">' +
    '<label class="mk-in-label" for="' + attr(id) + '">' + esc(String(o.label ?? '').trim() || 'Что нужно сделать') + '</label>' +
    '<span class="mk-in-box mk-in-box--sel"><select class="mk-in-sel" id="' + attr(id) + '" data-in-select>' +
    list.map((x, i) => '<option value="' + attr(x.value) + '"' + (i === 0 ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') +
    '</select><span class="mk-in-caret" aria-hidden="true">' + INP_ICO_CARET + '</span></span>' +
    '</div></div>' +
    '<p class="mk-in-out"><span class="mk-in-out-tag">Результат</span><span class="mk-in-out-text" data-in-result role="status"></span></p>' +
    '</section>'
  );
}

const IN_CHOICE_DEF = ['Хостинг и домен | 1', 'SEO-настройка | 0', 'Тексты и фото | 1', 'Поддержка после запуска | 0'];

function inputsChoiceBlock(o: Record<string, string>, ctx: KitCtx): string {
  const kindRaw = String(o.kind ?? '').trim().toLowerCase();
  const kind = /radio|радио/.test(kindRaw) ? 'radio' : /check|чекбокс/.test(kindRaw) ? 'check' : 'switch';
  const raw = lines(o.items);
  const list = (raw.length ? raw : IN_CHOICE_DEF).slice(0, 10).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    const label = p[0] || 'Пункт ' + (i + 1);
    const on = p.length > 1 ? /^(1|on|да|true|\+)$/i.test(p[1]) : i === 0;
    return { label, on };
  });
  if (kind === 'radio') {
    const firstOn = list.findIndex((x) => x.on);
    list.forEach((x, i) => {
      x.on = i === (firstOn < 0 ? 0 : firstOn);
    });
  }
  const name = ctx.uid + '-ch';
  const rows = list
    .map((x, i) =>
      '<label class="mk-in-choice' + (kind === 'switch' ? ' mk-in-choice--switch' : '') + '">' +
      '<input type="' + (kind === 'radio' ? 'radio' : 'checkbox') + '"' +
      (kind === 'radio' ? ' name="' + attr(name) + '"' : '') +
      ' data-in-choice value="' + attr('v' + (i + 1)) + '"' + (x.on ? ' checked' : '') + '>' +
      '<span class="mk-in-choice-text">' + esc(x.label) + '</span></label>'
    )
    .join('');
  const tpl = String(o.tpl ?? '').trim() || 'Отмечено ({count}): {values}';
  return (
    '<section class="mk mk-inputs mk-in-choicebox" data-mk-choice data-in-tpl="' + attr(tpl) + '">' +
    inHead(String(o.title ?? '').trim() || 'Что нужно в проект', String(o.sub ?? '').trim() || 'Подстановка отмеченного') +
    '<div class="mk-in-choice-list">' + rows + '</div>' +
    '<p class="mk-in-out"><span class="mk-in-out-tag">Результат</span><span class="mk-in-out-text" data-in-result role="status"></span></p>' +
    '</section>'
  );
}

function inputsStepperBlock(o: Record<string, string>, ctx: KitCtx): string {
  const num = (raw: unknown, def: number): number => {
    const n = Number(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : def;
  };
  const min = Math.max(0, Math.round(num(o.min, 1)));
  const max = Math.max(min + 1, Math.round(num(o.max, 10)));
  const step = Math.max(1, Math.round(num(o.step, 1)));
  const qty = Math.max(min, Math.min(max, Math.round(num(o.qty, 2))));
  const price = String(Math.round(Math.max(0, num(o.price, 49)) * 100) / 100);
  const cur = String(o.cur ?? '').trim() || 'BYN';
  const tpl = String(o.tpl ?? '').trim() || 'Итого: {total} {cur} — {qty} шт. по {price} {cur}';
  const label = String(o.label ?? '').trim() || 'Комплектов в заказе';
  const id = ctx.uid + '-qty';
  return (
    '<section class="mk mk-inputs mk-in-stepper-box" data-mk-stepper data-in-price="' + attr(price) + '" data-in-cur="' + attr(cur) + '" data-in-tpl="' + attr(tpl) + '">' +
    inHead(String(o.title ?? '').trim() || 'Количество', String(o.sub ?? '').trim() || 'Счётчик и итог') +
    '<div class="mk-in-grid"><div class="mk-in-field">' +
    '<label class="mk-in-label" for="' + attr(id) + '">' + esc(label) + '</label>' +
    '<div class="mk-in-stepper" role="group" aria-label="' + attr(label) + '">' +
    '<button type="button" class="mk-in-step" data-in-minus aria-label="Уменьшить количество">−</button>' +
    '<input class="mk-in-qty" id="' + attr(id) + '" type="number" data-in-qty value="' + qty + '" min="' + min + '" max="' + max + '" step="' + step + '" inputmode="numeric" aria-label="' + attr(label) + '">' +
    '<button type="button" class="mk-in-step" data-in-plus aria-label="Увеличить количество">+</button>' +
    '</div></div></div>' +
    '<p class="mk-in-out"><span class="mk-in-out-tag">Итог</span><span class="mk-in-out-text" data-in-result role="status"></span></p>' +
    '</section>'
  );
}

const IN_MERGE_DEF =
  'name | Имя клиента | Анна; service | Услуга | сайт-визитка; phone | Телефон | +375 (29) 123-45-67; manager | Менеджер | Роман; time | Когда позвонить | завтра до 12:00';

function inputsMergeBlock(o: Record<string, string>, ctx: KitCtx): string {
  const tpl =
    String(o.tpl ?? '').trim() ||
    'Здравствуйте, {name}! Заявка на {service} принята. Менеджер {manager} позвонит на {phone} {time}.';
  const raw = lines(String(o.fields ?? '').trim() || IN_MERGE_DEF);
  const rows = raw
    .slice(0, 8)
    .map((l, i) => {
      const p = l.split('|').map((x) => x.trim());
      const key = (p[0] || '').replace(/[{}]/g, '').replace(/\s+/g, '_') || 'k' + (i + 1);
      const label = p.length > 1 ? p[1] || key : key;
      const value = p.slice(2).join(' | ');
      return { key, label, value };
    });
  const fieldsHtml = rows
    .map((r, i) => {
      const id = ctx.uid + '-m' + i;
      return (
        '<div class="mk-in-field">' +
        '<label class="mk-in-label" for="' + attr(id) + '">' + esc(r.label) + '</label>' +
        '<span class="mk-in-box"><input class="mk-in-input" id="' + attr(id) + '" type="text" data-in-merge="' + attr(r.key) + '" value="' + attr(r.value) + '" autocomplete="off"></span>' +
        '</div>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-inputs mk-in-merge" data-mk-merge data-in-tpl="' + attr(tpl) + '">' +
    inHead(String(o.title ?? '').trim() || 'Подстановка значений', String(o.sub ?? '').trim() || 'Поля → готовый текст') +
    '<div class="mk-in-grid mk-in-grid--merge">' + fieldsHtml + '</div>' +
    '<div class="mk-in-merged-wrap">' +
    '<span class="mk-in-label">Готовый текст</span>' +
    '<div class="mk-in-merged" data-in-merged aria-live="polite"></div>' +
    '<button type="button" class="mk-in-copy" data-in-copy>Скопировать</button>' +
    '<span class="mk-in-copied" data-in-copied role="status"></span>' +
    '</div></section>'
  );
}

// ---------- попапы и шторки ----------

const POP_ICO_CHEV =
  '<svg class="mk-pop-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

function popHead(title: string, sub: string): string {
  return (
    '<div class="mk-pop-head"><h2 class="mk-pop-title">' + esc(title) + '</h2>' +
    (sub ? '<span class="mk-pop-sub">' + esc(sub) + '</span>' : '') + '</div>'
  );
}

function popPlaceTop(raw: string): string {
  return /top|верх|сверху/i.test(String(raw ?? '')) ? 'top' : 'bottom';
}

function popupsOverBlock(o: Record<string, string>, ctx: KitCtx): string {
  const place = popPlaceTop(o.place ?? '');
  const title = String(o.title ?? '').trim() || 'Условия доставки';
  const text = String(o.text ?? '').trim() || 'Привезём в течение двух дней по Минску и в регионы — от 15 BYN. Оплата при получении.';
  const button = String(o.button ?? '').trim() || 'Условия доставки';
  const id = ctx.uid + '-pop';
  return (
    '<section class="mk mk-popups mk-pop" data-mk-pop>' +
    '<div class="mk-pop-wrap">' +
    '<button type="button" class="mk-pop-btn" data-mk-pop-btn aria-expanded="false" aria-controls="' + attr(id) + '">' + esc(button) + POP_ICO_CHEV + '</button>' +
    '<div class="mk-pop-panel mk-pop-panel--' + place + '" id="' + attr(id) + '" data-mk-pop-panel role="dialog" aria-label="' + attr(title) + '" hidden>' +
    '<button type="button" class="mk-pop-x" aria-label="Закрыть">×</button>' +
    '<h3 class="mk-pop-title">' + esc(title) + '</h3>' +
    '<p class="mk-pop-text">' + esc(text) + '</p>' +
    '</div></div></section>'
  );
}

const POP_MENU_DEF = ['Редактировать', 'Копировать', 'Поделиться', '! Удалить'];

function popupsMenuBlock(o: Record<string, string>, ctx: KitCtx): string {
  const place = popPlaceTop(o.place ?? '');
  const button = String(o.button ?? '').trim() || 'Действия';
  const tpl = String(o.tpl ?? '').trim() || 'Выбрано: {item}';
  const raw = lines(o.items);
  const list = (raw.length ? raw : POP_MENU_DEF)
    .slice(0, 8)
    .map((l) => ({ danger: /^[!-]/.test(l.trim()), text: l.replace(/^[!\-\s]+/, '').trim() }))
    .filter((x) => x.text);
  const items = list
    .map((x) =>
      '<button type="button" class="mk-menu-item' + (x.danger ? ' is-danger' : '') + '" role="menuitem" data-mk-msg="' + attr(tpl.replace(/\{item\}/g, x.text)) + '">' + esc(x.text) + '</button>'
    )
    .join('');
  const id = ctx.uid + '-menu';
  return (
    '<section class="mk mk-popups mk-pop mk-menu" data-mk-pop data-mk-menu data-mk-status-tpl="' + attr(tpl) + '">' +
    '<div class="mk-pop-wrap">' +
    '<button type="button" class="mk-pop-btn" data-mk-pop-btn aria-expanded="false" aria-haspopup="menu" aria-controls="' + attr(id) + '">' + esc(button) + POP_ICO_CHEV + '</button>' +
    '<div class="mk-pop-panel mk-menu-panel mk-pop-panel--' + place + '" id="' + attr(id) + '" data-mk-pop-panel role="menu" aria-label="' + attr(button) + '" hidden>' + items + '</div>' +
    '</div>' +
    '<p class="mk-pop-status" data-mk-pop-status role="status"></p>' +
    '</section>'
  );
}

function popupsTipBlock(o: Record<string, string>, ctx: KitCtx): string {
  const place = /top|верх|сверху/i.test(String(o.place ?? '')) ? 'top' : 'bottom';
  const title = String(o.title ?? '').trim() || 'Подсказка';
  const sub = String(o.sub ?? '').trim() || 'Наведите курсор или нажмите';
  const label = String(o.label ?? '').trim() || 'Что входит в поддержку';
  const text = String(o.text ?? '').trim() || 'Два часа правок в месяц, обновления страниц и ответы на вопросы в рабочее время.';
  const id = ctx.uid + '-tip';
  return (
    '<section class="mk mk-popups mk-tip" data-mk-tip-root>' +
    popHead(title, sub) +
    '<p class="mk-pop-text">' +
    '<span class="mk-tip-wrap" data-mk-tip>' +
    '<button type="button" class="mk-tip-btn" aria-expanded="false" aria-describedby="' + attr(id) + '">' +
    '<span class="mk-tip-ico" aria-hidden="true">i</span>' + esc(label) + '</button>' +
    '<span class="mk-tip-bubble mk-tip-bubble--' + place + '" id="' + attr(id) + '" role="tooltip" hidden>' + esc(text) + '</span>' +
    '</span></p></section>'
  );
}

function popupsToastBlock(o: Record<string, string>, ctx: KitCtx): string {
  const place = /bc|center|центр/i.test(String(o.place ?? '')) ? 'bc' : 'br';
  const tRaw = Math.round(Number(String(o.time ?? '4500').replace(',', '.')));
  const time = Number.isFinite(tRaw) ? Math.max(800, Math.min(20000, tRaw)) : 4500;
  const title = String(o.title ?? '').trim() || 'Уведомления о результате';
  const sub = String(o.sub ?? '').trim() || 'Тост в углу экрана';
  const desc = String(o.text ?? '').trim() || 'Короткое сообщение о результате действия: исчезает само или закрывается крестиком.';
  const ok = String(o.ok ?? '').trim() || 'Заявка отправлена — скоро свяжемся';
  const err = String(o.err ?? '').trim() || 'Не удалось отправить: проверьте почту';
  const info = String(o.info ?? '').trim() || 'Черновик сохранён автоматически';
  const btn = (kind: string, label: string, text: string): string =>
    '<button type="button" class="mk-pop-btn" data-mk-toast-show data-mk-kind="' + kind + '" data-mk-text="' + attr(text) + '">' + esc(label) + '</button>';
  return (
    '<section class="mk mk-popups mk-toast-demo" data-mk-toast-demo data-mk-toast-pos="' + place + '" data-mk-toast-time="' + time + '">' +
    popHead(title, sub) +
    '<p class="mk-pop-text">' + esc(desc) + '</p>' +
    '<div class="mk-pop-act">' + btn('ok', 'Успешно', ok) + btn('err', 'Ошибка', err) + btn('info', 'Информация', info) + '</div>' +
    '<div class="mk-toast mk-toast--' + place + ' mk-toast--ok" data-mk-toast-box role="status" aria-live="polite" hidden>' +
    '<span class="mk-toast-ico" data-mk-toast-ico aria-hidden="true">✓</span>' +
    '<span class="mk-toast-text" data-mk-toast-text></span>' +
    '<button type="button" class="mk-toast-x" data-mk-toast-x aria-label="Закрыть уведомление">×</button>' +
    '</div></section>'
  );
}

const POP_SHEET_DEF = ['Консультация бесплатно', 'Срок — до 5 рабочих дней', 'Правки включены'];

function popupsSheetBlock(o: Record<string, string>, ctx: KitCtx): string {
  const sub = String(o.sub ?? '').trim() || 'Шторка выезжает снизу: потяните за ручку, нажмите Esc или кликните по фону';
  const title = String(o.title ?? '').trim() || 'Заказать звонок';
  const text = String(o.text ?? '').trim() || 'Оставьте номер — перезвоним в течение 15 минут и ответим на вопросы по проекту.';
  const raw = lines(o.items);
  const list = (raw.length ? raw : POP_SHEET_DEF).slice(0, 6);
  const button = String(o.button ?? '').trim() || 'Открыть шторку';
  const ok = String(o.ok ?? '').trim() || 'Отправить заявку';
  const done = String(o.done ?? '').trim() || 'Заявка отправлена — перезвоним в течение 15 минут';
  const id = ctx.uid + '-sheet';
  const lid = ctx.uid + '-sht';
  return (
    '<section class="mk mk-popups mk-sheet-demo" data-mk-sheet-demo>' +
    '<p class="mk-pop-text">' + esc(sub) + '</p>' +
    '<div class="mk-pop-act"><button type="button" class="mk-pop-btn" data-mk-sheet-open aria-expanded="false" aria-controls="' + attr(id) + '">' + esc(button) + '</button></div>' +
    '<p class="mk-pop-status" data-mk-sheet-status role="status"></p>' +
    '<div class="mk-sheet-scrim" data-mk-sheet-scrim hidden></div>' +
    '<div class="mk-sheet" id="' + attr(id) + '" data-mk-sheet data-mk-sheet-msg="' + attr(done) + '" role="dialog" aria-modal="true" aria-labelledby="' + attr(lid) + '" tabindex="-1" hidden>' +
    '<div class="mk-sheet-grab" data-mk-sheet-grab aria-hidden="true"><span></span></div>' +
    '<div class="mk-sheet-head"><h3 class="mk-sheet-title" id="' + attr(lid) + '">' + esc(title) + '</h3>' +
    '<button type="button" class="mk-sheet-x" data-mk-sheet-x aria-label="Закрыть шторку">×</button></div>' +
    '<div class="mk-sheet-body"><p class="mk-sheet-text">' + esc(text) + '</p>' +
    (list.length ? '<ul class="mk-sheet-list">' + list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') +
    '</div>' +
    '<div class="mk-sheet-foot"><button type="button" class="mk-sheet-ok" data-mk-sheet-ok>' + esc(ok) + '</button></div>' +
    '</div></section>'
  );
}

// ---------- навигация ----------

function navLinkItems(raw: string, def: string): { label: string; href: string; extra: string[] }[] {
  const out = lines(String(raw ?? '').trim() || def).slice(0, 8);
  return out.map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { label: p[0] || 'Пункт ' + (i + 1), href: p[1] || '#item-' + (i + 1), extra: p.slice(2) };
  });
}

const NAV_SB_ICONS = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5l8-4 8 4v9l-8 4-8-4z"/><path d="M4 7.5l8 4 8-4M12 11.5V20"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16.5 5.2a3 3 0 010 5.6M18.5 15.2c1.7.7 2.8 2.3 3 4.3"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06A1.7 1.7 0 0015 19.4a1.7 1.7 0 00-1 1.56V21a2 2 0 11-4 0v-.09A1.7 1.7 0 009 19.4a1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-1.56-1H3a2 2 0 110-4h.09A1.7 1.7 0 004.6 9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.6a1.7 1.7 0 001-1.56V3a2 2 0 114 0v.09A1.7 1.7 0 0015 4.6a1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9c.22.6.78 1.02 1.42 1H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.51 1z"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 115 1c0 1.7-2.5 2-2.5 3.8M12 17.4h.01"/></svg>'
];

const NAV_SB_DEF = 'Обзор | #overview; Заказы | #orders | 4; Клиенты | #clients; Аналитика | #analytics; Настройки | #settings';

function navBarBlock(o: Record<string, string>, ctx: KitCtx): string {
  const brand = String(o.brand ?? '').trim() || 'Север';
  const styleRaw = String(o.style ?? '').trim().toLowerCase();
  const style = /dark|тёмн|темн/.test(styleRaw) ? 'dark' : /glass|стекл|блюр|blur/.test(styleRaw) ? 'glass' : 'light';
  const items = navLinkItems(o.items, 'Услуги | #services; Кейсы | #cases; Тарифы | #pricing; Отзывы | #reviews; Контакты | #contact');
  const button = String(o.button ?? '').trim() || 'Обсудить проект';
  const href = String(o.href ?? '').trim() || (items[items.length - 1]?.href ?? '#contact');
  const sticky = String(o.sticky ?? '1').trim() !== '0';
  const mobId = ctx.uid + '-navmob';
  const links = items
    .map((it, i) =>
      '<a class="mk-navbar-link' + (i === 0 ? ' is-active' : '') + '" href="' + attr(it.href) + '"' + (i === 0 ? ' aria-current="page"' : '') + '>' + esc(it.label) + '</a>'
    )
    .join('');
  const mlinks = items
    .map(
      (it, i) =>
        '<a class="mk-navbar-mlink' + (i === 0 ? ' is-active' : '') + '" href="' + attr(it.href) + '"' + (i === 0 ? ' aria-current="page"' : '') + '>' + esc(it.label) + '</a>'
    )
    .join('');
  return (
    '<header class="mk mk-nav mk-navbar mk-navbar--' + style + (sticky ? ' is-sticky' : '') + '" data-mk-navbar data-mk-style="' + style + '">' +
    '<div class="mk-navbar-in">' +
    '<a class="mk-navbar-brand" href="#top"><span class="mk-navbar-logo" aria-hidden="true">' + esc(brand.charAt(0).toUpperCase()) + '</span><span class="mk-navbar-name">' + esc(brand) + '</span></a>' +
    '<nav class="mk-navbar-links" aria-label="Основная навигация">' + links + '</nav>' +
    '<div class="mk-navbar-act"><a class="mk-navbar-cta" href="' + attr(href) + '">' + esc(button) + '</a>' +
    '<button type="button" class="mk-navbar-burger" data-mk-navbar-burger aria-expanded="false" aria-controls="' + attr(mobId) + '" aria-label="Открыть меню"><span></span><span></span><span></span></button></div>' +
    '</div>' +
    '<div class="mk-navbar-mob" id="' + attr(mobId) + '" data-mk-navbar-mob hidden>' + mlinks +
    '<a class="mk-navbar-cta mk-navbar-cta--mob" href="' + attr(href) + '">' + esc(button) + '</a></div>' +
    '</header>'
  );
}

function sidebarBlock(o: Record<string, string>, ctx: KitCtx): string {
  const raw = String(o.items ?? '').trim() || NAV_SB_DEF;
  const items = lines(raw).slice(0, 8).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { label: p[0] || 'Раздел ' + (i + 1), href: p[1] || '#sec-' + (i + 1), badge: p[2] || '' };
  });
  const title = String(o.title ?? '').trim() || 'Рабочий стол';
  const sub = String(o.sub ?? '').trim() || 'Кабинет';
  const foot = String(o.foot ?? '').trim() || 'Помощь и поддержка';
  const style = /dark|тёмн|темн/.test(String(o.style ?? '').toLowerCase()) ? 'dark' : 'light';
  const toggle = String(o.toggle ?? '1').trim() !== '0';
  const nav = items
    .map((it, i) => {
      const ico = NAV_SB_ICONS[i % NAV_SB_ICONS.length];
      return (
        '<a class="mk-sidebar-item' + (i === 0 ? ' is-active' : '') + '" href="' + attr(it.href) + '"' + (i === 0 ? ' aria-current="page"' : '') + ' title="' + attr(it.label) + '">' +
        '<span class="mk-sidebar-ico" aria-hidden="true">' + ico + '</span>' +
        '<span class="mk-sidebar-label">' + esc(it.label) + '</span>' +
        (it.badge ? '<span class="mk-sidebar-badge">' + esc(it.badge) + '</span>' : '') +
        '</a>'
      );
    })
    .join('');
  return (
    '<aside class="mk mk-nav mk-sidebar mk-sidebar--' + style + '" data-mk-sidebar data-mk-sid="' + attr(ctx.uid) + '" data-mk-sidebar-remember="1">' +
    '<div class="mk-sidebar-head">' +
    '<span class="mk-sidebar-logo" aria-hidden="true">' + esc(title.charAt(0).toUpperCase()) + '</span>' +
    '<span class="mk-sidebar-id"><strong class="mk-sidebar-name">' + esc(title) + '</strong><span class="mk-sidebar-sub">' + esc(sub) + '</span></span>' +
    (toggle ? '<button type="button" class="mk-sidebar-toggle" data-mk-sidebar-toggle aria-expanded="true" aria-label="Свернуть меню">‹</button>' : '') +
    '</div>' +
    '<nav class="mk-sidebar-nav" aria-label="Разделы">' + nav + '</nav>' +
    (foot ? '<div class="mk-sidebar-foot">' + esc(foot) + '</div>' : '') +
    '</aside>'
  );
}

function menuBarBlock(o: Record<string, string>, ctx: KitCtx): string {
  const items = navLinkItems(o.items, 'Главная | #home; Услуги | #services; Кейсы | #cases; Отзывы | #reviews; Контакты | #contact');
  const style = /dark|тёмн|темн/.test(String(o.style ?? '').toLowerCase()) ? 'dark' : 'light';
  const tpl = String(o.tpl ?? '').trim() || 'Раздел: {item}';
  void ctx;
  const links = items
    .map(
      (it, i) =>
        '<a class="mk-menubar-item' + (i === 0 ? ' is-active' : '') + '" href="' + attr(it.href) + '"' + (i === 0 ? ' aria-current="page"' : '') + '>' + esc(it.label) + '</a>'
    )
    .join('');
  return (
    '<nav class="mk mk-nav mk-menubar mk-menubar--' + style + '" data-mk-menubar data-mk-menubar-tpl="' + attr(tpl) + '" aria-label="Меню разделов">' +
    '<div class="mk-menubar-list"><span class="mk-menubar-ind" aria-hidden="true"></span>' + links + '</div>' +
    '<p class="mk-menubar-status" data-mk-menubar-status role="status"></p>' +
    '</nav>'
  );
}

function menuContextBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Действия с файлом';
  const zt = String(o.label ?? '').trim() || 'Макет главной страницы';
  const zs = String(o.text ?? '').trim() || 'Нажмите правой кнопкой по этой области или откройте меню с клавиатуры.';
  const raw = lines(o.items).slice(0, 8);
  const list = raw.length ? raw : ['Открыть', 'Переименовать', 'Копировать ссылку', '! Удалить'];
  const tpl = String(o.tpl ?? '').trim() || 'Выбрано: {item}';
  const id = ctx.uid + '-ctx';
  const rows = list
    .map((l, i) => {
      const danger = /^!\s*/.test(l);
      const label = l.replace(/^!\s*/, '').trim() || 'Пункт ' + (i + 1);
      if (!danger && /^[-—]+$/.test(label)) return '<li class="mk-ctx-sep" role="separator"></li>';
      return (
        '<li role="none"><button type="button" role="menuitem" class="mk-ctx-item' + (danger ? ' is-danger' : '') + '" data-mk-ctx-item="' + attr(label) + '">' + esc(label) + '</button></li>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-nav mk-ctx" data-mk-ctx data-mk-ctx-tpl="' + attr(tpl) + '">' +
    '<div class="mk-nav-h"><h2 class="mk-nav-title">' + esc(title) + '</h2><span class="mk-nav-sub">Правый клик</span></div>' +
    '<div class="mk-ctx-zone" data-mk-ctx-zone tabindex="0" role="button" aria-label="' + attr('Область контекстного меню: ' + zt) + '" aria-describedby="' + attr(id) + '">' +
    '<span class="mk-ctx-zone-t">' + esc(zt) + '</span><span class="mk-ctx-zone-s" id="' + attr(id) + '">' + esc(zs) + '</span></div>' +
    '<p class="mk-nav-status" data-mk-ctx-status role="status"></p>' +
    '<ul class="mk-ctx-menu" data-mk-ctx-menu role="menu" aria-label="' + attr(title) + '" hidden>' + rows + '</ul>' +
    '</section>'
  );
}

const SEARCH_ICO =
  '<svg class="mk-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16.4 16.4"/></svg>';

function searchBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Поиск по сайту';
  const sub = String(o.sub ?? '').trim() || 'Начните вводить запрос';
  const ph = String(o.placeholder ?? '').trim() || 'Что ищем? Например, «сайт»';
  const empty = String(o.empty ?? '').trim() || 'Ничего не нашлось. Попробуйте другой запрос.';
  const hotkey = String(o.hotkey ?? '1').trim() !== '0';
  const raw = String(o.items ?? '').trim() ||
    'Сайт-визитка | Одностраничный сайт с формой заявки и картой проезда | Услуги; Интернет-магазин | Каталог товаров с корзиной и оплатой | Услуги; Лендинг | Страница под рекламу с квизом и отзывами | Услуги; Поддержка сайтов | Правки, обновления и резервные копии раз в месяц | Сервис; Кейсы | Примеры готовых проектов с ценами и сроками | Портфолио; Контакты | Адрес, телефон и график работы | Связь';
  const items = lines(raw).slice(0, 12).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { name: p[0] || 'Результат ' + (i + 1), desc: p[1] || '', cat: p[2] || '' };
  });
  const resId = ctx.uid + '-sres';
  const list = items
    .map((it) => {
      const hay = [it.name, it.desc, it.cat].join(' ');
      return (
        '<li class="mk-search-item" data-mk-hay="' + attr(hay) + '">' +
        '<div class="mk-search-item-top"><span class="mk-search-name">' + esc(it.name) + '</span>' +
        (it.cat ? '<span class="mk-search-cat">' + esc(it.cat) + '</span>' : '') + '</div>' +
        (it.desc ? '<span class="mk-search-desc">' + esc(it.desc) + '</span>' : '') +
        '</li>'
      );
    })
    .join('');
  return (
    '<section class="mk mk-nav mk-search" data-mk-search data-mk-search-hotkey="' + (hotkey ? '1' : '0') + '">' +
    '<div class="mk-nav-h"><h2 class="mk-nav-title">' + esc(title) + '</h2><span class="mk-nav-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-search-field">' +
    '<div class="mk-search-box">' + SEARCH_ICO +
    '<input class="mk-search-input" type="search" data-mk-search-input placeholder="' + attr(ph) + '" aria-label="' + attr(title) + '" autocomplete="off" aria-controls="' + attr(resId) + '">' +
    (hotkey ? '<kbd class="mk-search-kbd" aria-hidden="true">/</kbd>' : '') +
    '<button type="button" class="mk-search-clear" data-mk-search-clear aria-label="Очистить поиск" hidden>×</button>' +
    '</div>' +
    '<ul class="mk-search-sug" data-mk-search-sug role="listbox" aria-label="Подсказки поиска" hidden></ul>' +
    '</div>' +
    '<p class="mk-search-count" data-mk-search-count role="status"></p>' +
    '<ul class="mk-search-res" id="' + attr(resId) + '" data-mk-search-res>' + list + '</ul>' +
    '<p class="mk-search-empty" data-mk-search-empty role="status" hidden>' + esc(empty) + '</p>' +
    '</section>'
  );
}

function searchCmdBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Команды';
  const sub = String(o.sub ?? '').trim() || 'Палитра по Ctrl+K';
  const ph = String(o.placeholder ?? '').trim() || 'Команда или раздел…';
  const button = String(o.button ?? '').trim() || 'Открыть палитру';
  const empty = String(o.empty ?? '').trim() || 'Команды не найдены';
  const raw = String(o.items ?? '').trim() ||
    'Создать проект | Новый макет с нуля | create; Открыть настройки | Профиль и оформление | settings; Экспорт в PNG | Скачать текущий лист | export; Поделиться | Ссылка для команды | share';
  const items = lines(raw).slice(0, 10).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { label: p[0] || 'Команда ' + (i + 1), desc: p[1] || '', act: p[2] || p[0] || 'cmd' + (i + 1) };
  });
  const list = items
    .map((it) => {
      const hay = [it.label, it.desc, it.act].join(' ');
      return (
        '<li role="none"><button type="button" class="mk-cmd-item" role="option" data-mk-cmd-act="' + attr(it.act) + '" data-mk-hay="' + attr(hay) + '">' +
        '<span class="mk-cmd-ico" aria-hidden="true">' + esc(it.label.charAt(0).toUpperCase()) + '</span>' +
        '<span class="mk-cmd-txt"><strong>' + esc(it.label) + '</strong>' + (it.desc ? '<span>' + esc(it.desc) + '</span>' : '') + '</span>' +
        '<span class="mk-cmd-enter" aria-hidden="true">↵</span></button></li>'
      );
    })
    .join('');
  void ctx;
  return (
    '<section class="mk mk-nav mk-cmd" data-mk-cmd>' +
    '<div class="mk-nav-h"><h2 class="mk-nav-title">' + esc(title) + '</h2><span class="mk-nav-sub">' + esc(sub) + '</span></div>' +
    '<div class="mk-cmd-act"><button type="button" class="mk-nav-btn" data-mk-cmd-open aria-haspopup="dialog">' + esc(button) + '</button><kbd class="mk-cmd-kbd" aria-hidden="true">Ctrl K</kbd></div>' +
    '<p class="mk-nav-status" data-mk-cmd-status role="status"></p>' +
    '<div class="mk-cmd-overlay" data-mk-cmd-overlay hidden>' +
    '<div class="mk-cmd-dialog" role="dialog" aria-modal="true" aria-label="' + attr(title) + '">' +
    '<div class="mk-cmd-top">' + SEARCH_ICO +
    '<input class="mk-cmd-input" data-mk-cmd-input type="text" placeholder="' + attr(ph) + '" autocomplete="off" aria-label="' + attr(ph) + '">' +
    '<kbd class="mk-cmd-kbd" aria-hidden="true">Esc</kbd></div>' +
    '<ul class="mk-cmd-list" data-mk-cmd-list role="listbox" aria-label="Команды">' + list + '</ul>' +
    '<p class="mk-cmd-empty" data-mk-cmd-empty role="status" hidden>' + esc(empty) + '</p>' +
    '<div class="mk-cmd-foot"><span>↑↓ — выбрать</span><span>↵ — выполнить</span><span>Esc — закрыть</span></div>' +
    '</div></div></section>'
  );
}

// ---------- текстовые блоки ----------

function paras(raw: string): string[] {
  return String(raw ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

function textBlockBlock(o: Record<string, string>, ctx: KitCtx): string {
  const align = /center|центр/i.test(String(o.align ?? '')) ? ' mk-text-block--center' : '';
  const label = String(o.label ?? '').trim() || 'О разделе';
  const title = String(o.title ?? '').trim() || 'Текстовый блок';
  const lead = String(o.lead ?? '').trim() || 'Короткий лид: одна-две фразы, которые объясняют главную мысль раздела.';
  const body = paras(String(o.text ?? '').trim() || 'Основной текст раздела. Абзацы разделяйте пустой строкой:\n\nТак текст читается легко и не превращается в стену.');
  const list = lines(o.list).slice(0, 8);
  const button = String(o.button ?? '').trim() || 'Обсудить проект';
  const href = String(o.href ?? '').trim() || '#contact';
  void ctx;
  return (
    '<section class="mk mk-text mk-text-block' + align + '">' +
    '<span class="mk-text-label">' + esc(label) + '</span>' +
    '<h2 class="mk-text-title">' + esc(title) + '</h2>' +
    (lead ? '<p class="mk-text-lead">' + esc(lead) + '</p>' : '') +
    (body.length ? '<div class="mk-text-body">' + body.map((p) => '<p class="mk-text-p">' + esc(p) + '</p>').join('') + '</div>' : '') +
    (list.length ? '<ul class="mk-text-list">' + list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') +
    (button ? '<div class="mk-text-act"><a class="mk-text-btn" href="' + attr(href) + '">' + esc(button) + '</a></div>' : '') +
    '</section>'
  );
}

function textColsBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Текст в колонки';
  const sub = String(o.sub ?? '').trim() || '2–3 колонки';
  const colsRaw = Math.round(Number(String(o.cols ?? '3').replace(',', '.')));
  const cols = Number.isFinite(colsRaw) ? Math.max(1, Math.min(4, colsRaw)) : 3;
  const raw = String(o.items ?? '').trim() ||
    'Задача | Клиенту нужен сайт, который приносит заявки, а не просто существует в интернете.; Решение | Собрали структуру под поиск, написали тексты и сделали быструю вёрстку.; Результат | Заявки пошли с первой недели после запуска, стоимость клика снизилась.';
  const items = lines(raw).slice(0, 8).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { t: p[0] || 'Колонка ' + (i + 1), p: p.slice(1).join(' | ') || '' };
  });
  void ctx;
  return (
    '<section class="mk mk-text">' +
    '<div class="mk-text-cols-head"><h2 class="mk-text-cols-t">' + esc(title) + '</h2><span class="mk-text-cols-s">' + esc(sub) + '</span></div>' +
    '<div class="mk-text-cols" style="--cols:' + cols + '">' +
    items
      .map(
        (it, i) =>
          '<div class="mk-text-col"><span class="mk-text-col-n">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<h3 class="mk-text-col-t">' + esc(it.t) + '</h3>' +
          (it.p ? '<p class="mk-text-col-p">' + esc(it.p) + '</p>' : '') + '</div>'
      )
      .join('') +
    '</div></section>'
  );
}

function quoteInitials(name: string): string {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '—';
}

function textQuoteBlock(o: Record<string, string>, ctx: KitCtx): string {
  const text = String(o.text ?? '').trim() || 'Сайт сделали за четыре дня, и уже на следующей неделе пошли заявки. Всё понятно объяснили и не пропадали после сдачи.';
  const author = String(o.author ?? '').trim() || 'Анна Ковалёва';
  const role = String(o.role ?? '').trim() || 'Владелица кофейни «Пар»';
  const accent = /accent|акцент|тёмн|темн/i.test(String(o.style ?? '')) ? ' mk-text-quote--accent' : '';
  void ctx;
  return (
    '<figure class="mk mk-text mk-text-quote' + accent + '" data-mk-quote>' +
    '<blockquote class="mk-text-q">' + esc(text) + '</blockquote>' +
    '<figcaption class="mk-text-author">' +
    '<span class="mk-text-ava" aria-hidden="true">' + esc(quoteInitials(author)) + '</span>' +
    '<span class="mk-text-ameta"><span class="mk-text-aname">' + esc(author) + '</span><span class="mk-text-arole">' + esc(role) + '</span></span>' +
    '<button type="button" class="mk-text-copy" data-mk-quote-copy>Скопировать</button>' +
    '</figcaption></figure>'
  );
}

const TEXT_CHECK_ICO =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const TEXT_CROSS_ICO =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function textListBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Что входит в работу';
  const sub = String(o.sub ?? '').trim() || 'Чеклист';
  const colsRaw = Math.round(Number(String(o.cols ?? '2').replace(',', '.')));
  const cols = Number.isFinite(colsRaw) && colsRaw === 2 ? 2 : 1;
  const raw = String(o.items ?? '').trim() ||
    'Дизайн под клиента и его референсы | Учтём фирменные цвета и фото; Вёрстка под ПК, телефон и планшет; Чистый код и быстрая загрузка; Базовое SEO | Заголовки, метатеги, скорость; ! Готовые шаблоны конструкторов';
  const items = lines(raw).slice(0, 12).map((l) => {
    const no = /^!\s*/.test(l);
    const body = l.replace(/^!\s*/, '').trim();
    const p = body.split('|').map((x) => x.trim());
    return { t: p[0] || '', s: p.slice(1).join(' | '), no };
  });
  void ctx;
  return (
    '<section class="mk mk-text">' +
    '<div class="mk-text-cols-head"><h2 class="mk-text-cols-t">' + esc(title) + '</h2><span class="mk-text-cols-s">' + esc(sub) + '</span></div>' +
    '<ul class="mk-text-checks" style="--cols:' + cols + '">' +
    items
      .map(
        (it) =>
          '<li' + (it.no ? ' class="is-no"' : '') + '><span class="mk-text-check" aria-hidden="true">' + (it.no ? TEXT_CROSS_ICO : TEXT_CHECK_ICO) + '</span>' +
          '<span><span>' + esc(it.t) + '</span>' + (it.s ? '<span class="mk-text-check-sub">' + esc(it.s) + '</span>' : '') + '</span></li>'
      )
      .join('') +
    '</ul></section>'
  );
}

function textCalloutBlock(o: Record<string, string>, ctx: KitCtx): string {
  const kindRaw = String(o.kind ?? '').trim().toLowerCase();
  const kind = /ok|успех|готово/.test(kindRaw) ? 'ok' : /warn|вниман|предупр/.test(kindRaw) ? 'warn' : /accent|акцент/.test(kindRaw) ? 'accent' : 'info';
  const ico = kind === 'ok' ? '✓' : kind === 'warn' ? '!' : kind === 'accent' ? '★' : 'i';
  const title = String(o.title ?? '').trim() || 'Полезно знать';
  const text = String(o.text ?? '').trim() || 'Выноска для важной мысли, условия или подсказки: держит внимание и не прерывает чтение.';
  const button = String(o.button ?? '').trim();
  const href = String(o.href ?? '').trim() || '#contact';
  void ctx;
  return (
    '<aside class="mk-text-callout mk-text-callout--' + kind + '">' +
    '<span class="mk-text-callout-ico" aria-hidden="true">' + ico + '</span>' +
    '<div class="mk-text-callout-in"><p class="mk-text-callout-t">' + esc(title) + '</p>' +
    (text ? '<p class="mk-text-callout-p">' + esc(text) + '</p>' : '') +
    (button ? '<div class="mk-text-callout-act"><a class="mk-text-btn" href="' + attr(href) + '">' + esc(button) + '</a></div>' : '') +
    '</div></aside>'
  );
}

// ---------- шейдеры ----------

const SH_KINDS: Record<string, { label: string; colors: string }> = {
  aurora: { label: 'Аврора', colors: '#ff4d2e,#7c3aed,#0ea5e9' },
  mesh: { label: 'Меш-градиент', colors: '#ff7a59,#ff4d2e,#6d28d9' },
  waves: { label: 'Волны', colors: '#0b1e4d,#2563eb,#22d3ee' },
  grid: { label: 'Сетка', colors: '#0b1020,#1e3a8a,#38bdf8' },
  plasma: { label: 'Плазма', colors: '#ff4d2e,#f59e0b,#7c3aed' },
  spotlight: { label: 'Прожекторы', colors: '#0b1020,#ff4d2e,#7c3aed' },
  liquid: { label: 'Жидкость', colors: '#0ea5e9,#7c3aed,#ff4d2e' }
};

function shKindName(raw: string): string {
  const k = String(raw ?? '').trim().toLowerCase();
  if (SH_KINDS[k]) return k;
  if (/аврор|aurora/.test(k)) return 'aurora';
  if (/mesh|меш|градиент/.test(k)) return 'mesh';
  if (/волн|wave/.test(k)) return 'waves';
  if (/сетк|grid/.test(k)) return 'grid';
  if (/плазм|plasma/.test(k)) return 'plasma';
  if (/прожект|spot/.test(k)) return 'spotlight';
  if (/жидк|liquid|noise|шум/.test(k)) return 'liquid';
  return 'aurora';
}

function shHex(raw: string, fb: string): string {
  const s = String(raw ?? '').trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s) ? s : fb;
}

function shColors(raw: string, kind: string): string[] {
  const def = SH_KINDS[kind]?.colors ?? SH_KINDS.aurora.colors;
  const defs = def.split(',');
  const got = String(raw ?? '').split(/[\s,;]+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < 3; i++) out.push(shHex(got[i] ?? '', defs[i]));
  return out;
}

interface ShOpts {
  kind: string;
  colors: string[];
  aj: string;
  style: string;
  speed: number;
  grain: number;
  inter: boolean;
  h: number;
}

function shOpts(o: Record<string, string>, defHeight: number): ShOpts {
  const kind = shKindName(o.kind);
  const colors = shColors(o.colors, kind);
  const sp = Number(String(o.speed ?? '0.6').replace(',', '.'));
  const speed = Number.isFinite(sp) ? Math.max(0, Math.min(3, sp)) : 0.6;
  const gr = Number(String(o.grain ?? '0.12').replace(',', '.'));
  const grain = Number.isFinite(gr) ? Math.max(0, Math.min(0.5, gr)) : 0.12;
  const hRaw = Math.round(Number(String(o.height ?? String(defHeight)).replace(',', '.')));
  const h = Number.isFinite(hRaw) ? Math.max(90, Math.min(900, hRaw)) : defHeight;
  const inter = String(o.interactive ?? '1').trim() !== '0';
  return {
    kind,
    colors,
    speed,
    grain,
    inter,
    h,
    aj: ' data-mk-shader data-mk-sh-kind="' + kind + '" data-mk-sh-speed="' + speed + '" data-mk-sh-grain="' + grain + '" data-mk-sh-interactive="' + (inter ? '1' : '0') + '" data-mk-sh-colors="' + colors.join(',') + '"',
    style: '--sh1:' + colors[0] + ';--sh2:' + colors[1] + ';--sh3:' + colors[2] + ';--sh-h:' + h + 'px'
  };
}

function shaderHeroBlock(o: Record<string, string>, ctx: KitCtx): string {
  const s = shOpts(o, 460);
  const theme = /light|светл/i.test(String(o.theme ?? '')) ? ' mk-sh-hero--light' : '';
  const align = /center|центр/i.test(String(o.align ?? '')) ? ' mk-sh-hero--center' : '';
  const badge = String(o.badge ?? '').trim() || 'Новый подход';
  const title = String(o.title ?? '').trim() || 'Сайт, который работает на заявки';
  const text = String(o.text ?? '').trim() || 'Дизайн, вёрстка и базовое SEO под ключ — за несколько дней и по фиксированной цене.';
  const button = String(o.button ?? '').trim() || 'Обсудить проект';
  const href = String(o.href ?? '').trim() || '#contact';
  void ctx;
  return (
    '<section class="mk mk-shader mk-sh-hero' + theme + align + '"' + s.aj + ' style="' + attr(s.style) + '">' +
    '<canvas class="mk-sh-canvas" aria-hidden="true"></canvas>' +
    '<div class="mk-sh-copy">' +
    (badge ? '<span class="mk-sh-badge">' + esc(badge) + '</span>' : '') +
    '<h2 class="mk-sh-title">' + esc(title) + '</h2>' +
    (text ? '<p class="mk-sh-text">' + esc(text) + '</p>' : '') +
    (button ? '<div class="mk-sh-act"><a class="mk-sh-btn" href="' + attr(href) + '">' + esc(button) + '</a></div>' : '') +
    '</div></section>'
  );
}

function shaderCardBlock(o: Record<string, string>, ctx: KitCtx): string {
  const s = shOpts(o, 250);
  const light = /light|светл/i.test(String(o.theme ?? '')) ? ' mk-sh-card--light' : '';
  const badge = String(o.badge ?? '').trim() || 'Кейс';
  const title = String(o.title ?? '').trim() || 'Кофейня «Пар»';
  const text = String(o.text ?? '').trim() || 'Лендинг с меню, картой и записью — запустили за четыре дня.';
  const raw = lines(o.items).slice(0, 4);
  const meta = (raw.length ? raw : ['+38% | заявок за месяц', '4 дня | на запуск']).map((l) => {
    const p = l.split('|').map((x) => x.trim());
    return { v: p[0] || '', l: p.slice(1).join(' | ') || '' };
  });
  void ctx;
  return (
    '<article class="mk mk-shader mk-sh-card' + light + '"' + s.aj + ' style="' + attr(s.style) + '">' +
    '<canvas class="mk-sh-canvas" aria-hidden="true"></canvas>' +
    '<div class="mk-sh-card-in">' +
    (badge ? '<span class="mk-sh-badge">' + esc(badge) + '</span>' : '') +
    '<h3 class="mk-sh-card-t">' + esc(title) + '</h3>' +
    (text ? '<p class="mk-sh-card-p">' + esc(text) + '</p>' : '') +
    (meta.length ? '<div class="mk-sh-card-meta">' + meta.map((m) => '<span><strong>' + esc(m.v) + '</strong> ' + esc(m.l) + '</span>').join('') + '</div>' : '') +
    '</div></article>'
  );
}

function shaderBandBlock(o: Record<string, string>, ctx: KitCtx): string {
  const s = shOpts(o, 140);
  const light = /light|светл/i.test(String(o.theme ?? '')) ? ' mk-sh-band--light' : '';
  const title = String(o.title ?? '').trim() || 'Сделаем сайт, который приводит клиентов';
  const text = String(o.text ?? '').trim() || 'Ответим в течение 15 минут и назовём точную стоимость.';
  void ctx;
  return (
    '<section class="mk mk-shader mk-sh-band' + light + '"' + s.aj + ' style="' + attr(s.style) + '">' +
    '<canvas class="mk-sh-canvas" aria-hidden="true"></canvas>' +
    '<div class="mk-sh-band-in">' + (title ? '<h2 class="mk-sh-band-t">' + esc(title) + '</h2>' : '') +
    (text ? '<p class="mk-sh-band-s">' + esc(text) + '</p>' : '') + '</div></section>'
  );
}

// ---------- боттом-щиты ----------

interface SheetVars {
  accent: string;
  radius: number;
  size: string;
  w: string;
  max: string;
  place: string;
  theme: string;
  blur: string;
  grab: string;
}

function sheetVars(o: Record<string, string>): SheetVars {
  const accent = shHex(o.accent, '#2f5fe0');
  const rRaw = Math.round(Number(String(o.radius ?? '22').replace(',', '.')));
  const radius = Number.isFinite(rRaw) ? Math.max(0, Math.min(36, rRaw)) : 22;
  const sizeRaw = String(o.size ?? '').trim().toLowerCase();
  const size = /small|мал|sm/.test(sizeRaw) ? 'sm' : /large|больш|lg/.test(sizeRaw) ? 'lg' : /full|весь|экран/.test(sizeRaw) ? 'full' : 'md';
  const dims: Record<string, [string, string]> = {
    sm: ['420px', '62vh'],
    md: ['540px', '82vh'],
    lg: ['720px', '90vh'],
    full: ['100vw', '96vh']
  };
  const [w, max] = dims[size];
  const place = /center|центр/i.test(String(o.place ?? '')) ? 'center' : 'bottom';
  const theme = /dark|тёмн|темн/i.test(String(o.theme ?? '')) ? 'dark' : 'light';
  const blurOn = /^(1|true|да|on)$/i.test(String(o.blur ?? '').trim());
  const grab = String(o.grab ?? '1').trim() === '0' ? '0' : '1';
  return { accent, radius, size, w, max, place, theme, blur: blurOn ? '6px' : '0px', grab };
}

function sheetStyle(v: SheetVars): string {
  return '--sh-accent:' + v.accent + ';--sh-radius:' + v.radius + 'px;--sh-w:' + v.w + ';--sh-max:' + v.max + ';--sh-blur:' + v.blur;
}

function sheetDemoHead(title: string, tag: string, hint: string): string {
  return (
    '<div class="mk-sh-h"><h2 class="mk-sh-title-h">' + esc(title) + '</h2><span class="mk-sh-sub-h">' + esc(tag) + '</span></div>' +
    '<p class="mk-sh-hint">' + esc(hint) + '</p>'
  );
}

function sheetTrigger(id: string, label: string): string {
  return (
    '<div class="mk-sh-trig"><button type="button" class="mk-sh-btn" data-mk-sh-call="' + attr(id) + '" aria-haspopup="dialog" aria-controls="' + attr(id) + '" aria-expanded="false">' + esc(label) + '</button></div>' +
    '<p class="mk-sh-status" data-mk-sh-status role="status"></p>'
  );
}

function sheetShell(v: SheetVars, ctx: KitCtx, kind: string, title: string, body: string, foot: string, extraData = ''): string {
  const id = ctx.uid + '-sh-' + kind;
  const headId = id + '-t';
  const style = sheetStyle(v);
  return (
    '<div class="mk-sh-scrim" data-mk-sh-scrim style="--sh-blur:' + v.blur + '" hidden></div>' +
    '<section class="mk-sh-sheet" id="' + attr(id) + '" data-mk-sh-sheet data-mk-sh-id="' + attr(id) + '" data-mk-sh-kind="' + attr(kind) + '" data-mk-sh-theme="' + v.theme + '" data-mk-sh-place="' + v.place + '" data-mk-sh-grab="' + v.grab + '"' + extraData + ' role="dialog" aria-modal="true" aria-labelledby="' + attr(headId) + '" tabindex="-1" hidden style="' + attr(style) + '">' +
    '<div class="mk-sh-grab" data-mk-sh-grab aria-hidden="true"><span></span></div>' +
    '<header class="mk-sh-head"><div class="mk-sh-heading"><h3 class="mk-sh-t" id="' + attr(headId) + '">' + esc(title) + '</h3></div>' +
    '<button type="button" class="mk-sh-x" data-mk-sh-close aria-label="Закрыть щит">×</button></header>' +
    '<div class="mk-sh-body">' + body + '</div>' +
    foot +
    '</section>'
  );
}

function sheetFormBlock(o: Record<string, string>, ctx: KitCtx): string {
  const v = sheetVars(o);
  const title = String(o.title ?? '').trim() || 'Заказать звонок';
  const sub = String(o.sub ?? '').trim() || 'Оставьте номер — перезвоним в течение 15 минут';
  const text = String(o.text ?? '').trim() || 'Заполните форму, и менеджер свяжется с вами в рабочее время.';
  const button = String(o.button ?? '').trim() || 'Открыть форму';
  const ok = String(o.ok ?? '').trim() || 'Отправить заявку';
  const done = String(o.done ?? '').trim() || 'Заявка отправлена — перезвоним в течение 15 минут';
  const raw = String(o.fields ?? '').trim() || 'Имя: text; Телефон: tel; Комментарий: textarea';
  const fields = lines(raw).slice(0, 6).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    const q = (p[0] || '').split(':').map((x) => x.trim());
    const label = q[0] || 'Поле ' + (i + 1);
    const typeRaw = (q[1] || p[1] || 'text').toLowerCase();
    const type = /email|почт/.test(typeRaw) ? 'email' : /tel|телеф|phone/.test(typeRaw) ? 'tel' : /textarea|коммент|сообщ|text-?area/.test(typeRaw) ? 'textarea' : /number|числ/.test(typeRaw) ? 'number' : 'text';
    return { label, type, required: type !== 'textarea' };
  });
  const id = ctx.uid + '-sh-form';
  const formId = id + '-f';
  const fieldsHtml = fields
    .map((f, i) => {
      const fid = id + '-i' + i;
      const ac = f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : i === 0 && f.type === 'text' ? 'name' : 'off';
      const ph = f.type === 'tel' ? '+375 (29) 000-00-00' : f.type === 'email' ? 'name@example.com' : f.label;
      const ctrl =
        f.type === 'textarea'
          ? '<textarea class="mk-sh-input" id="' + attr(fid) + '" name="f' + (i + 1) + '" rows="3" placeholder="' + attr(ph) + '"></textarea>'
          : '<input class="mk-sh-input" id="' + attr(fid) + '" name="f' + (i + 1) + '" type="' + f.type + '" placeholder="' + attr(ph) + '" autocomplete="' + ac + '"' + (f.required ? ' required' : '') + '>';
      return (
        '<div class="mk-sh-field"><label class="mk-sh-label" for="' + attr(fid) + '">' + esc(f.label) + '</label>' + ctrl +
        '<p class="mk-sh-err" role="alert"></p></div>'
      );
    })
    .join('');
  const body =
    (text ? '<p class="mk-sh-p">' + esc(text) + '</p>' : '') +
    '<div data-mk-sh-form-wrap><form class="mk-sh-form" id="' + attr(formId) + '" data-mk-sh-form novalidate>' + fieldsHtml + '</form></div>' +
    '<div class="mk-sh-done" data-mk-sh-done hidden><span class="mk-sh-done-ico" aria-hidden="true">✓</span>' +
    '<p class="mk-sh-done-t">Готово</p><p class="mk-sh-done-p">' + esc(done) + '</p></div>';
  const foot =
    '<footer class="mk-sh-foot" data-mk-sh-form-foot><button type="submit" class="mk-sh-ok" form="' + attr(formId) + '">' + esc(ok) + '</button></footer>';
  const extra = ' data-mk-sh-done="' + attr(done) + '"';
  return (
    '<section class="mk mk-sheets mk-sh-demo" data-mk-sh-demo>' +
    sheetDemoHead(title, 'Боттом-щит · форма', sub) +
    sheetTrigger(id, button) +
    sheetShell(v, ctx, 'form', title, body, foot, extra) +
    '</section>'
  );
}

function sheetMenuBlock(o: Record<string, string>, ctx: KitCtx): string {
  const v = sheetVars(o);
  const title = String(o.title ?? '').trim() || 'Выберите действие';
  const sub = String(o.sub ?? '').trim() || 'Нажмите кнопку — снизу выедет меню';
  const text = String(o.text ?? '').trim() || 'Что сделать с проектом?';
  const button = String(o.button ?? '').trim() || 'Открыть меню';
  const cancel = String(o.cancel ?? '').trim() || 'Отмена';
  const tpl = String(o.tpl ?? '').trim() || 'Выбрано: {item}';
  const raw = String(o.items ?? '').trim() ||
    'Открыть | Перейти в редактор проекта; Поделиться | Скопировать ссылку на макет; Экспорт | Скачать текущий лист в PNG; ! Удалить | Проект переместится в корзину';
  const rows = lines(raw).slice(0, 8).map((l, i) => {
    const danger = /^!\s*/.test(l);
    const body = l.replace(/^!\s*/, '').trim();
    const p = body.split('|').map((x) => x.trim());
    const label = p[0] || 'Пункт ' + (i + 1);
    const desc = p.slice(1).join(' | ');
    return { label, desc, danger };
  });
  const id = ctx.uid + '-sh-menu';
  const listHtml = rows
    .map(
      (r) =>
        '<button type="button" class="mk-sh-bot-a" data-mk-sh-row data-mk-sh-label="' + attr(r.label) + '">' +
        '<span class="mk-sh-bot-i" aria-hidden="true">' + esc(r.label.charAt(0).toUpperCase()) + '</span>' +
        '<span class="mk-sh-bot-t">' + esc(r.label) + (r.desc ? '<span>' + esc(r.desc) + '</span>' : '') + '</span>' +
        '<span class="mk-sh-bot-c" aria-hidden="true">' + (r.danger ? '×' : '›') + '</span></button>'
    )
    .join('');
  const body = (text ? '<p class="mk-sh-p">' + esc(text) + '</p>' : '') + '<div class="mk-sh-bot">' + listHtml + '</div>';
  const foot = '<footer class="mk-sh-foot mk-sh-foot--stack"><button type="button" class="mk-sh-soft" data-mk-sh-close>' + esc(cancel) + '</button></footer>';
  const extra = ' data-mk-sh-tpl="' + attr(tpl) + '"';
  return (
    '<section class="mk mk-sheets mk-sh-demo" data-mk-sh-demo>' +
    sheetDemoHead(title, 'Боттом-щит · меню', sub) +
    sheetTrigger(id, button) +
    sheetShell(v, ctx, 'menu', title, body, foot, extra) +
    '</section>'
  );
}

function sheetConfirmBlock(o: Record<string, string>, ctx: KitCtx): string {
  const v = sheetVars(o);
  const title = String(o.title ?? '').trim() || 'Удалить проект?';
  const sub = String(o.sub ?? '').trim() || 'Нажмите кнопку — спросим подтверждение';
  const text = String(o.text ?? '').trim() || 'Проект и вся история правок будут удалены. Восстановить не получится.';
  const button = String(o.button ?? '').trim() || 'Удалить проект';
  const ok = String(o.ok ?? '').trim() || 'Удалить';
  const no = String(o.no ?? '').trim() || 'Оставить';
  const done = String(o.done ?? '').trim() || 'Проект удалён';
  const danger = String(o.danger ?? '1').trim() !== '0';
  const id = ctx.uid + '-sh-confirm';
  const body =
    '<div class="mk-sh-conf' + (danger ? ' mk-sh-conf--danger' : '') + '">' +
    '<span class="mk-sh-conf-ico" aria-hidden="true">' + (danger ? '!' : '?') + '</span>' +
    '<p class="mk-sh-conf-p">' + esc(text) + '</p></div>';
  const foot =
    '<footer class="mk-sh-foot"><button type="button" class="mk-sh-soft" data-mk-sh-no>' + esc(no) + '</button>' +
    '<button type="button" class="mk-sh-ok' + (danger ? ' mk-sh-danger' : '') + '" data-mk-sh-yes>' + esc(ok) + '</button></footer>';
  const extra = ' data-mk-sh-done="' + attr(done) + '"';
  return (
    '<section class="mk mk-sheets mk-sh-demo" data-mk-sh-demo>' +
    sheetDemoHead(title, 'Боттом-щит · подтверждение', sub) +
    sheetTrigger(id, button) +
    sheetShell(v, ctx, 'confirm', title, body, foot, extra) +
    '</section>'
  );
}

function sheetInfoBlock(o: Record<string, string>, ctx: KitCtx): string {
  const v = sheetVars(o);
  const title = String(o.title ?? '').trim() || 'Подробности заказа';
  const sub = String(o.sub ?? '').trim() || 'Нажмите кнопку — откроется справка снизу';
  const text = String(o.text ?? '').trim() || 'Заказ №1042 собран и передан курьеру. Доставим завтра с 10:00 до 18:00.';
  const button = String(o.button ?? '').trim() || 'Показать детали';
  const ok = String(o.ok ?? '').trim() || 'Понятно';
  const items = lines(o.items ?? '').slice(0, 8);
  const list = (items.length ? items : ['Доставка — завтра до 18:00', 'Оплата — картой при получении', 'Возврат — в течение 14 дней']).slice(0, 8);
  const id = ctx.uid + '-sh-info';
  const body =
    (text ? '<p class="mk-sh-p">' + esc(text) + '</p>' : '') +
    (list.length ? '<ul class="mk-sh-points">' + list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '');
  const foot = '<footer class="mk-sh-foot"><button type="button" class="mk-sh-ok" data-mk-sh-close>' + esc(ok) + '</button></footer>';
  return (
    '<section class="mk mk-sheets mk-sh-demo" data-mk-sh-demo>' +
    sheetDemoHead(title, 'Боттом-щит · справка', sub) +
    sheetTrigger(id, button) +
    sheetShell(v, ctx, 'info', title, body, foot) +
    '</section>'
  );
}

function sheetGalleryBlock(o: Record<string, string>, ctx: KitCtx): string {
  const v = sheetVars(o);
  const title = String(o.title ?? '').trim() || 'Фото проекта';
  const sub = String(o.sub ?? '').trim() || 'Нажмите — галерея откроется снизу';
  const text = String(o.text ?? '').trim() || 'Листайте фото вбок — точки внизу подскажут, где вы.';
  const button = String(o.button ?? '').trim() || 'Смотреть фото';
  const ok = String(o.ok ?? '').trim() || 'Закрыть';
  const raw = String(o.items ?? '').trim() || 'interior | Гостиная с камином; coffee | Витрина и барная стойка; arch | Входная группа; nature | Терраса летом';
  const items = mediaLines(raw).slice(0, 8).map((l, i) => {
    const p = l.split('|').map((x) => x.trim());
    return { src: mediaSrc(p[0] ?? '', MEDIA_STOCK[i % MEDIA_STOCK.length]), cap: p.slice(1).join(' | ') || 'Фото ' + (i + 1) };
  });
  const id = ctx.uid + '-sh-gallery';
  const figs = items
    .map(
      (it) =>
        '<figure class="mk-sh-gal-item"><img src="' + attr(it.src) + '" width="1200" height="900" alt="' + attr(it.cap) + '" loading="lazy" decoding="async"><figcaption class="mk-sh-gal-cap">' + esc(it.cap) + '</figcaption></figure>'
    )
    .join('');
  const dots = items
    .map(
      (it, i) =>
        '<button type="button" class="mk-sh-dot' + (i === 0 ? ' is-on' : '') + '" data-mk-sh-dot aria-label="Фото ' + (i + 1) + '"' + (i === 0 ? ' aria-current="true"' : '') + '></button>'
    )
    .join('');
  const body =
    (text ? '<p class="mk-sh-p">' + esc(text) + '</p>' : '') +
    '<div class="mk-sh-gal" data-mk-sh-gal role="region" aria-label="' + attr(title) + '">' + figs + '</div>' +
    '<div class="mk-sh-dots">' + dots + '</div>';
  const foot = '<footer class="mk-sh-foot"><button type="button" class="mk-sh-ok" data-mk-sh-close>' + esc(ok) + '</button></footer>';
  return (
    '<section class="mk mk-sheets mk-sh-demo" data-mk-sh-demo>' +
    sheetDemoHead(title, 'Боттом-щит · галерея', sub) +
    sheetTrigger(id, button) +
    sheetShell(v, ctx, 'gallery', title, body, foot) +
    '</section>'
  );
}

function sheetCallBlock(o: Record<string, string>, ctx: KitCtx): string {
  const title = String(o.title ?? '').trim() || 'Быстрая запись';
  const sub = String(o.sub ?? '').trim() || 'Вызов щита';
  const text = String(o.text ?? '').trim() || 'Кнопка открывает первый боттом-щит на листе. Из кода: MKSheets.open("id"), close(), toggle(), set(id, {accent, radius, theme}).';
  const button = String(o.button ?? '').trim() || 'Открыть щит';
  const target = String(o.target ?? '').trim() || '*';
  const styleRaw = String(o.style ?? '').trim().toLowerCase();
  const cls = /ghost|контур/.test(styleRaw) ? ' mk-sh-btn--ghost' : /dark|тёмн|темн/.test(styleRaw) ? ' mk-sh-btn--dark' : '';
  void ctx;
  return (
    '<section class="mk mk-sheets mk-sh-call" data-mk-sh-demo data-mk-sh-call-root>' +
    '<div class="mk-sh-h"><h2 class="mk-sh-title-h">' + esc(title) + '</h2><span class="mk-sh-sub-h">' + esc(sub) + '</span></div>' +
    '<p class="mk-sh-hint">' + esc(text) + '</p>' +
    '<div class="mk-sh-trig"><button type="button" class="mk-sh-btn' + cls + '" data-mk-sh-call="' + attr(target) + '" aria-haspopup="dialog" aria-expanded="false">' + esc(button) + '</button></div>' +
    '<p class="mk-sh-status" data-mk-sh-status role="status"></p>' +
    '</section>'
  );
}

// ---------- реестр ----------

export const KIT_COMPONENTS: KitComponent[] = [
  {
    id: 'block',
    name: 'Смысловой блок',
    cat: 'blocks',
    desc: 'Крупный раздел страницы: номер, метка, заголовок, пояснение. Блоки автоматически связываются ссылкой «Далее» и верхней навигацией.',
    aliases: ['блок', 'секция', 'section'],
    params: [
      { key: 'label', label: 'Короткая метка раздела (для навигации)', def: 'Раздел' },
      { key: 'title', label: 'Заголовок блока', def: 'Заголовок смыслового блока' },
      { key: 'text', label: 'Пояснение', def: 'Короткое пояснение: что в этом блоке и почему это важно для читателя.', multiline: true }
    ],
    build: blockBlock
  },
  {
    id: 'map',
    name: 'Карта связей',
    cat: 'blocks',
    desc: 'Смысловая карта: узлы-понятия и стрелки между ними. Клик по узлу подсвечивает его связи и пишет список связей.',
    aliases: ['карта', 'связи', 'mindmap', 'graph'],
    params: [
      { key: 'title', label: 'Заголовок карты', def: 'Карта связей' },
      { key: 'nodes', label: 'Узлы через запятую', def: 'Проблема, Задача, Решение, Результат' },
      { key: 'edges', label: 'Связи: откуда>куда через запятую', def: 'Проблема>Задача, Задача>Решение, Решение>Результат, Проблема>Результат', multiline: true },
      { key: 'hint', label: 'Подсказка под картой', def: 'Нажми на узел — подсветятся его связи.' }
    ],
    build: mapBlock
  },
  {
    id: 'chart-bar',
    name: 'Столбчатый график',
    cat: 'charts',
    desc: 'Вертикальные столбцы по категориям: сетка, подписи значений, появление при прокрутке.',
    aliases: ['bar', 'столбцы', 'гистограмма', 'chart'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Продажи по месяцам' },
      { key: 'labels', label: 'Подписи категорий через запятую', def: 'Янв, Фев, Мар, Апр, Май, Июн' },
      { key: 'values', label: 'Значения через запятую', def: '12, 18, 15, 24, 30, 27' },
      { key: 'suffix', label: 'Единица для подсказки (тыс. ₽)', def: '' }
    ],
    build: barBlock
  },
  {
    id: 'chart-line',
    name: 'Линейный график',
    cat: 'charts',
    desc: 'Плавная кривая с точками, подписями значений и полупрозрачной областью под линией.',
    aliases: ['line', 'линия', 'график', 'area'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Динамика спроса' },
      { key: 'labels', label: 'Подписи точек через запятую', def: 'Янв, Фев, Мар, Апр, Май, Июн' },
      { key: 'values', label: 'Значения через запятую', def: '8, 14, 11, 19, 23, 28' },
      { key: 'area', label: 'Заливка под линией (1/0)', def: '1' }
    ],
    build: lineBlock
  },
  {
    id: 'chart-donut',
    name: 'Круговая диаграмма',
    cat: 'charts',
    desc: 'Доли с легендой: клик по сегменту или строке легенды показывает значение и название в центре.',
    aliases: ['donut', 'pie', 'круговая', 'кольцо'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Источники трафика' },
      { key: 'labels', label: 'Подписи через запятую', def: 'Поиск, Реклама, Соцсети, Прямые' },
      { key: 'values', label: 'Значения через запятую', def: '42, 24, 18, 16' },
      { key: 'unit', label: 'Единица (%, ₽)', def: '%' },
      { key: 'cap', label: 'Подпись в центре', def: 'Всего' }
    ],
    build: donutBlock
  },
  {
    id: 'chart-hbar',
    name: 'Горизонтальные столбцы',
    cat: 'charts',
    desc: 'Рейтинг или сравнение категорий: полосы разной длины с подписями и значениями.',
    aliases: ['hbar', 'полосы', 'рейтинг'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Каналы привлечения' },
      { key: 'labels', label: 'Подписи через запятую', def: 'Поиск, Реклама, Соцсети, Email' },
      { key: 'values', label: 'Значения через запятую', def: '420, 310, 190, 120' },
      { key: 'unit', label: 'Единица', def: '' }
    ],
    build: hbarBlock
  },
  {
    id: 'chart-spark',
    name: 'Спарклайн с метрикой',
    cat: 'charts',
    desc: 'Компактный график-искра рядом с крупным числом и изменением (рост или падение).',
    aliases: ['spark', 'спарклайн', 'метрика'],
    params: [
      { key: 'label', label: 'Название метрики', def: 'Конверсия' },
      { key: 'value', label: 'Крупное значение', def: '4,8%' },
      { key: 'delta', label: 'Изменение', def: '+12% за месяц' },
      { key: 'down', label: 'Падение (1/0)', def: '0' },
      { key: 'values', label: 'Значения линии через запятую', def: '12, 14, 13, 17, 16, 19, 22' }
    ],
    build: sparkBlock
  },
  {
    id: 'table',
    name: 'Таблица с сортировкой',
    cat: 'tables',
    desc: 'Таблица с сортировкой по клику на заголовок и галочками «есть/нет» в ячейках (+, -).',
    aliases: ['таблица', 'grid', 'sortable'],
    params: [
      { key: 'title', label: 'Заголовок таблицы', def: 'Тарифы' },
      { key: 'columns', label: 'Колонки через запятую', def: 'Тариф, Цена, Срок, SEO, Поддержка' },
      { key: 'rows', label: 'Строки через ; , ячейки через |', def: 'Старт | 490 | 3 дня | + | —; Бизнес | 990 | 7 дней | + | +; Про | 1990 | 14 дней | + | +', multiline: true },
      { key: 'col', label: 'Выделить колонку (номер с 1, 0 — нет)', def: '0' }
    ],
    build: tableBlock
  },
  {
    id: 'compare',
    name: 'Таблица сравнения',
    cat: 'tables',
    desc: 'Сравнение тарифов или возможностей: колонки с галочками, один столбец подсвечен.',
    aliases: ['сравнение', 'тарифы', 'pricing'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Сравнение тарифов' },
      { key: 'columns', label: 'Колонки через запятую', def: 'Возможность, Базовый, Про, Максимум' },
      { key: 'rows', label: 'Строки через ; , ячейки через |', def: 'Дизайн под клиента | + | + | +; Адаптивная вёрстка | + | + | +; Базовое SEO | + | + | +; Ведение рекламы | — | + | +; Приоритетная поддержка | — | — | +', multiline: true },
      { key: 'col', label: 'Выделить колонку (номер с 1, 0 — нет)', def: '2' }
    ],
    build: tableBlock
  },
  {
    id: 'tabs',
    name: 'Вкладки',
    cat: 'interactive',
    desc: 'Переключаемые вкладки: работают клик и стрелки клавиатуры, панели скрываются.',
    aliases: ['вкладки'],
    params: [
      { key: 'items', label: 'Вкладки: Название: текст; Название2: текст', def: 'Обзор: Коротко о продукте и его главной ценности.; Возможности: Три главных сценария и что они дают.; Тарифы: Сколько стоит и что входит в каждый план.', multiline: true }
    ],
    build: tabsBlock
  },
  {
    id: 'faq',
    name: 'Аккордеон вопросов',
    cat: 'interactive',
    desc: 'Раскрывающиеся вопросы-ответы: открыт только один пункт, плавный поворот значка.',
    aliases: ['аккордеон', 'accordion', 'вопросы', 'faq'],
    params: [
      { key: 'items', label: 'Вопрос: ответ; Вопрос2: ответ', def: 'Сколько занимает срок: Обычно от 3 до 7 рабочих дней после получения материалов.; Можно ли изменить структуру: Да, правки вносим на любом этапе — до финальной сдачи.; Что нужно от клиента: Фото, текст, логотип, адрес и примеры сайтов, которые нравятся.', multiline: true },
      { key: 'open', label: 'Первый пункт раскрыт (1/0)', def: '1' }
    ],
    build: faqBlock
  },
  {
    id: 'modal',
    name: 'Модальное окно',
    cat: 'interactive',
    desc: 'Кнопка открывает диалоговое окно поверх страницы: закрытие по кнопке, фону и Esc.',
    aliases: ['окно', 'попап', 'popup', 'dialog'],
    params: [
      { key: 'button', label: 'Текст кнопки', def: 'Открыть окно' },
      { key: 'title', label: 'Заголовок окна', def: 'Заявка принята' },
      { key: 'text', label: 'Текст окна', def: 'Спасибо! Мы свяжемся с вами в течение рабочего дня и уточним детали.', multiline: true },
      { key: 'ok', label: 'Кнопка закрытия', def: 'Понятно' }
    ],
    build: modalBlock
  },
  {
    id: 'carousel',
    name: 'Карусель',
    cat: 'interactive',
    desc: 'Прокручиваемая лента карточек со свайпом, стрелками и точками-индикаторами.',
    aliases: ['карусель', 'слайдер', 'slider'],
    params: [
      { key: 'items', label: 'Слайды: Заголовок: текст; Заголовок2: текст', def: 'Первый шаг: Оставляете заявку и рассказываете о задаче.; Второй шаг: Собираем структуру и показываем прототип.; Третий шаг: Оформляем дизайн, вёрстаем и запускаем.', multiline: true }
    ],
    build: carouselBlock
  },
  {
    id: 'counters',
    name: 'Счётчики',
    cat: 'interactive',
    desc: 'Крупные цифры, которые плавно набегают при появлении на экране.',
    aliases: ['счётчики', 'счетчики', 'цифры', 'stats'],
    params: [
      { key: 'items', label: 'Значение | Подпись через ;', def: '1200+ | Клиентов; 24 | Города; 98% | Довольны; 12 лет | На рынке', multiline: true }
    ],
    build: countersBlock
  },
  {
    id: 'form',
    name: 'Форма с проверкой',
    cat: 'interactive',
    desc: 'Поля с подсказками и проверкой: пустые, почта и телефон проверяются при отправке, ошибки — под полем.',
    aliases: ['форма', 'заявка', 'обратная-связь'],
    params: [
      { key: 'title', label: 'Заголовок формы', def: 'Оставить заявку' },
      { key: 'fields', label: 'Поля: Подпись: тип (text, email, tel, textarea) через ;', def: 'Имя: text; Email: email; Телефон: tel; Сообщение: textarea', multiline: true },
      { key: 'button', label: 'Кнопка отправки', def: 'Отправить' },
      { key: 'done', label: 'Сообщение после отправки', def: 'Спасибо! Заявка отправлена — свяжемся с вами в течение рабочего дня.', multiline: true }
    ],
    build: formBlock
  },
  {
    id: 'crm-dashboard',
    name: 'Дашборд CRM',
    cat: 'crm',
    desc: 'Панель показателей продаж: крупные метрики с подписью и изменением (рост зелёный, падение красное).',
    aliases: ['срм', 'crm', 'crm-dash', 'дашборд продаж', 'метрики продаж', 'dashboard'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Дашборд CRM' },
      { key: 'items', label: 'Метрики: Значение | Подпись | Изменение через ;', def: '128 | Лидов за месяц | +18%; 24% | Конверсия в сделку | +3%; 2 480 ₽ | Средний чек | +7%; 11 дн | Цикл сделки | −2 дн', multiline: true }
    ],
    build: crmDashboardBlock
  },
  {
    id: 'crm-funnel',
    name: 'Воронка продаж',
    cat: 'crm',
    desc: 'Этапы сделки от заявки до оплаты: полосы с числом и долей от первого этапа, плавно раскрываются при появлении.',
    aliases: ['воронка', 'funnel', 'pipeline', 'этапы продаж', 'crm-воронка'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Воронка продаж' },
      { key: 'items', label: 'Этапы: Название | Значение через ;', def: 'Новые заявки | 120; Квалифицированы | 74; Презентация | 41; Договор | 22; Оплата | 16', multiline: true }
    ],
    build: crmFunnelBlock
  },
  {
    id: 'crm-kanban',
    name: 'Канбан сделок',
    cat: 'crm',
    desc: 'Доска сделок по этапам: карточки с суммой, клиентом и менеджером; перетаскиваются между колонками, счётчики обновляются.',
    aliases: ['канбан', 'kanban', 'доска сделок', 'сделки', 'crm-доска'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Доска сделок' },
      { key: 'columns', label: 'Колонки-этапы через запятую', def: 'Новые, В работе, Договор, Оплата' },
      { key: 'items', label: 'Сделки: Этап | Клиент | Сумма | Менеджер через ;', def: 'Новые | ООО «Ромашка» | 45 000 ₽ | Анна; Новые | ИП Смирнов | 18 000 ₽ | Анна; В работе | ООО «Вектор» | 120 000 ₽ | Илья; Договор | Студия «Тон» | 64 000 ₽ | Мария; Оплата | ООО «Каскад» | 210 000 ₽ | Мария', multiline: true },
      { key: 'hint', label: 'Подсказка в шапке', def: 'Перетаскивайте карточки между этапами' }
    ],
    build: crmKanbanBlock
  },
  {
    id: 'crm-leads',
    name: 'Заявки и лиды',
    cat: 'crm',
    desc: 'Таблица лидов со статусами-бейджами (Новый — синий, В работе — янтарный, Оплачено — зелёный, Отказ — красный) и фильтром по статусу.',
    aliases: ['лиды', 'заявки', 'leads', 'crm-таблица', 'клиенты'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Заявки и лиды' },
      { key: 'columns', label: 'Колонки через запятую', def: 'Клиент, Источник, Сумма, Статус' },
      { key: 'rows', label: 'Строки: ячейки через |, строки через ; (колонка Статус — фильтр)', def: 'ООО «Ромашка» | Сайт | 45 000 ₽ | Новый; ИП Смирнов | Реклама | 18 000 ₽ | В работе; Студия «Тон» | Рекомендация | 64 000 ₽ | Оплачено; ООО «Вектор» | Сайт | 120 000 ₽ | В работе; ООО «Каскад» | Выставка | 210 000 ₽ | Оплачено; ООО «Заря» | Реклама | 32 000 ₽ | Отказ', multiline: true }
    ],
    build: crmLeadsBlock
  },
  {
    id: 'crm-client',
    name: 'Карточка клиента',
    cat: 'crm',
    desc: 'Профиль клиента: аватар с инициалами, этап сделки, три метрики, контакты и теги.',
    aliases: ['карточка клиента', 'client', 'contact', 'crm-клиент', 'контакт'],
    params: [
      { key: 'name', label: 'Имя или компания', def: 'ООО «Ромашка»' },
      { key: 'sub', label: 'Подпись (отдел, город)', def: 'Отдел закупок · Москва' },
      { key: 'stage', label: 'Этап сделки', def: 'Переговоры' },
      { key: 'initials', label: 'Инициалы в аватаре (пусто — из имени)', def: '' },
      { key: 'metrics', label: 'Метрики: Значение | Подпись через ;', def: '450 000 ₽ | Сумма сделок; 3 | Сделки; 2 | Задачи', multiline: true },
      { key: 'items', label: 'Контакты: Поле | Значение через ;', def: 'Телефон | +7 900 000-00-00; Email | client@example.ru; Менеджер | Анна Смирнова', multiline: true },
      { key: 'tags', label: 'Теги через запятую', def: 'VIP, Опт, Повторный' }
    ],
    build: crmClientBlock
  },
  {
    id: 'db-table',
    name: 'Таблица базы данных',
    cat: 'db',
    desc: 'Живая таблица-база: поиск, сортировка по клику на заголовок, добавление, правка и удаление записей; изменения хранятся в браузере.',
    aliases: ['бд', 'база данных', 'таблица базы', 'db', 'database', 'db-table'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'База данных' },
      { key: 'key', label: 'Ключ базы (латиницей; пусто — свой у каждого блока)', def: '' },
      { key: 'columns', label: 'Колонки через запятую', def: 'Название, Категория, Статус, Сумма' },
      { key: 'rows', label: 'Строки: ячейки через |, строки через ;', def: 'ООО «Ромашка» | Клиент | Активен | 45 000; ИП Смирнов | Партнёр | Активен | 18 000; Студия «Тон» | Клиент | Пауза | 64 000; ООО «Каскад» | Лид | Новый | 12 000', multiline: true }
    ],
    build: dbTableBlock
  },
  {
    id: 'db-contacts',
    name: 'База клиентов',
    cat: 'db',
    desc: 'Карточки контактов: аватар с инициалами, компания, телефон или почта, сегмент; поиск и фильтр по сегментам.',
    aliases: ['контакты', 'клиенты', 'база клиентов', 'contacts', 'db-клиенты'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'База клиентов' },
      { key: 'items', label: 'Контакты: Имя | Подпись | Телефон или почта | Сегмент через ;', def: 'Анна Смирнова | Директор · ООО «Ромашка» | +7 900 000-00-01 | VIP; Илья Петров | Закупки · ООО «Вектор» | +7 900 000-00-02 | Опт; Мария Ким | Маркетинг · Студия «Тон» | +7 900 000-00-03 | Новые; Олег Зайцев | Директор · ООО «Каскад» | oleg@kaskad.example | VIP; Дарья Волкова | Снабжение · ИП Смирнов | +7 900 000-00-05 | Опт; Павел Орлов | Основатель · «Заря» | pavel@zarya.example | Новые', multiline: true }
    ],
    build: dbContactsBlock
  },
  {
    id: 'db-catalog',
    name: 'База товаров',
    cat: 'db',
    desc: 'Каталог товаров: карточки с названием, категорией, ценой и остатком; фильтр по категориям, сортировка по цене и поиск.',
    aliases: ['товары', 'каталог', 'база товаров', 'products', 'catalog'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'База товаров' },
      { key: 'items', label: 'Товары: Название | Категория | Цена | Остаток через ;', def: 'Кресло «Норд» | Мебель | 14 900 ₽ | 12 шт; Стол «Лофт» | Мебель | 23 500 ₽ | 5 шт; Лампа «Сфера» | Свет | 4 900 ₽ | 28 шт; Пуф «Тон» | Мебель | 6 200 ₽ | 0 шт; Светильник «Луч» | Свет | 8 400 ₽ | 9 шт; Ваза «Минимал» | Декор | 2 300 ₽ | 41 шт', multiline: true }
    ],
    build: dbCatalogBlock
  },
  {
    id: 'db-log',
    name: 'Журнал событий',
    cat: 'db',
    desc: 'Лента событий базы: время, событие и уровень (успех, ошибка, предупреждение, инфо); фильтр по уровню и поиск.',
    aliases: ['журнал', 'лог', 'события', 'log', 'events'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Журнал событий' },
      { key: 'items', label: 'События: Время | Событие | Уровень через ;', def: '10:42 | Оплата заказа №1042 | Успех; 10:40 | Ошибка вебхука оплаты | Ошибка; 10:38 | Новая заявка с сайта | Инфо; 10:31 | Обновлён товар «Кресло Норд» | Инфо; 10:25 | Пользователь вошёл в систему | Успех; 10:12 | Превышен лимит попыток входа | Ошибка', multiline: true }
    ],
    build: dbLogBlock
  },
  {
    id: 'db-schema',
    name: 'Схема базы данных',
    cat: 'db',
    desc: 'Структура базы: таблицы, поля с типами, ключи PK/FK и связи вида orders.user_id → users.id.',
    aliases: ['схема', 'схема бд', 'схема базы', 'structure', 'er', 'связи таблиц'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Схема базы данных' },
      { key: 'tables', label: 'Таблицы: имя: поле [тип] [PK|FK>куда] через запятую; таблицы через ; или с новой строки', def: 'users: id PK int, name text, email text, created date\norders: id PK int, user_id FK>users.id, total money, status text\norder_items: id PK int, order_id FK>orders.id, product_id FK>products.id, qty int', multiline: true }
    ],
    build: dbSchemaBlock
  },
  {
    id: 'media-hero',
    name: 'Хиро с фото',
    cat: 'media',
    desc: 'Первый экран лендинга с настоящим фото: метка, заголовок, пояснение и кнопка. Вид split — фото справа, bg — фото на весь фон.',
    aliases: ['hero', 'хиро', 'герой', 'главный экран', 'первый экран', 'обложка', 'баннер', 'шапка сайта', 'cover', 'landing-hero'],
    params: [
      { key: 'badge', label: 'Метка над заголовком', def: 'Студия веб-разработки' },
      { key: 'title', label: 'Заголовок', def: 'Сайт, который приводит клиентов' },
      { key: 'text', label: 'Пояснение', def: 'Проектирую и собираю быстрые сайты под ключ: понятная структура, аккуратный дизайн и заявки с первого экрана.', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Оставить заявку' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' },
      { key: 'image', label: 'Фото: имя из стока (code, interior, city…) или ссылка', def: 'code', kind: 'image' },
      { key: 'style', label: 'Вид: split — фото справа, bg — фото на весь фон', def: 'split' }
    ],
    build: mediaHeroBlock
  },
  {
    id: 'media-gallery',
    name: 'Галерея фото',
    cat: 'media',
    desc: 'Сетка фотографий с подписями: клик открывает просмотр поверх страницы со стрелками, счётчиком и закрытием по Esc.',
    aliases: ['галерея', 'фото', 'фотогалерея', 'gallery', 'photos', 'портфолио', 'сетка фото', 'фотосетка'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Работы и атмосфера' },
      { key: 'items', label: 'Фото и подпись: фото | подпись через ;', def: 'interior | Гостиная; product | Детали; coffee | Кофейня; arch | Архитектура; city | Город; food | Ужин в кафе', multiline: true, kind: 'images' },
      { key: 'cols', label: 'Колонок (2, 3, 4)', def: '3' }
    ],
    build: mediaGalleryBlock
  },
  {
    id: 'media-shots',
    name: 'Скриншоты в рамке',
    cat: 'media',
    desc: 'Витрина скриншотов: крупный кадр в рамке окна браузера или телефона, переключение миниатюрами, стрелками и клавиатурой.',
    aliases: ['скриншоты', 'скрины', 'screenshots', 'shots', 'мокап', 'интерфейс', 'приложение', 'mockup'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Интерфейс сервиса' },
      { key: 'items', label: 'Скриншоты: фото | подпись через ;', def: 'code | Интерфейс редактора; tech | Панель аналитики; headphones | Карточка товара', multiline: true, kind: 'images' },
      { key: 'frame', label: 'Рамка: browser — окно браузера, phone — телефон, none — без рамки', def: 'browser' },
      { key: 'url', label: 'Адрес в строке браузера (frame=browser)', def: 'mysite.by' }
    ],
    build: mediaShotsBlock
  },
  {
    id: 'media-cards',
    name: 'Карточки с фото',
    cat: 'media',
    desc: 'Сетка карточек с фотографией, заголовком и текстом: услуги, кейсы, проекты или статьи. Фото увеличивается при наведении.',
    aliases: ['карточки', 'карточки с фото', 'услуги', 'кейсы', 'проекты', 'блог', 'cards', 'features', 'фотокарточки'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Что делаю' },
      { key: 'items', label: 'Карточки: фото | Заголовок | Текст через ;', def: 'code | Лендинг | Страница под одну цель: оффер, преимущества и форма заявки.; interior | Корпоративный сайт | Разделы компании, услуги и контакты в одном стиле.; product | Интернет-магазин | Каталог с карточками товаров, фильтрами и корзиной.', multiline: true, kind: 'images' },
      { key: 'cols', label: 'Колонок (2, 3, 4)', def: '3' }
    ],
    build: mediaCardsBlock
  },
  {
    id: 'media-compare',
    name: 'До и после',
    cat: 'media',
    desc: 'Сравнение двух фото перетаскиванием: ползунок открывает верхний кадр над нижним, работают мышь, палец и стрелки клавиатуры.',
    aliases: ['до и после', 'до/после', 'before-after', 'beforeafter', 'сравнение фото', 'слайдер сравнения'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'До и после' },
      { key: 'before', label: 'Фото «До»: имя из стока или ссылка', def: 'arch', kind: 'image' },
      { key: 'after', label: 'Фото «После»: имя из стока или ссылка', def: 'interior', kind: 'image' },
      { key: 'beforeLabel', label: 'Подпись «До»', def: 'До' },
      { key: 'afterLabel', label: 'Подпись «После»', def: 'После' },
      { key: 'pos', label: 'Положение ползунка (0–100)', def: '50' }
    ],
    build: mediaCompareBlock
  },
  {
    id: 'in-form',
    name: 'Поля ввода',
    cat: 'inputs',
    desc: 'Набор полей с живой проверкой: текст, email, телефон с маской +375, пароль с глазком, многострочное поле со счётчиком символов и кнопка очистки.',
    aliases: ['поля', 'поля ввода', 'инпуты', 'inputs', 'input', 'поля с проверкой', 'маска', 'телефон', 'пароль', 'поля формы'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Заявка на консультацию' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Проверка полей' },
      { key: 'fields', label: 'Поля через ; : «Подпись: text | email | tel | password | textarea»', def: 'Имя: text; Электронная почта: email; Телефон: tel; Пароль: password; Комментарий: textarea', multiline: true }
    ],
    build: inputsFormBlock
  },
  {
    id: 'in-select',
    name: 'Список с подстановкой',
    cat: 'inputs',
    desc: 'Выпадающий список, выбранный пункт которого сразу подставляется в готовую строку по шаблону с {value} и {key}.',
    aliases: ['список', 'выпадающий список', 'селект', 'select', 'dropdown', 'выбор из списка', 'список с подстановкой'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Выбор услуги' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Подстановка значения' },
      { key: 'label', label: 'Подпись поля', def: 'Что нужно сделать' },
      { key: 'options', label: 'Пункты через ; : «значение | Подпись»', def: 'landing | Лендинг; shop | Интернет-магазин; corp | Корпоративный сайт; seo | Продвижение', multiline: true },
      { key: 'tpl', label: 'Шаблон результата: {value} — выбранный пункт, {key} — его значение', def: 'Выбрано: {value} · код {key}' }
    ],
    build: inputsSelectBlock
  },
  {
    id: 'in-choice',
    name: 'Чекбоксы и переключатели',
    cat: 'inputs',
    desc: 'Чекбоксы, радио или тумблеры-переключатели: отмеченные пункты подставляются в строку по шаблону с {values} и {count}.',
    aliases: ['чекбоксы', 'переключатели', 'тумблеры', 'радио', 'checkbox', 'radio', 'switch', 'выбор опций', 'галочки'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Что нужно в проект' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Подстановка отмеченного' },
      { key: 'kind', label: 'Вид: switch — тумблеры, check — чекбоксы, radio — один из списка', def: 'switch' },
      { key: 'items', label: 'Пункты через ; : «Подпись | 1 или 0»', def: 'Хостинг и домен | 1; SEO-настройка | 0; Тексты и фото | 1; Поддержка после запуска | 0', multiline: true },
      { key: 'tpl', label: 'Шаблон результата: {values} — отмеченные пункты, {count} — сколько отмечено', def: 'Отмечено ({count}): {values}' }
    ],
    build: inputsChoiceBlock
  },
  {
    id: 'in-stepper',
    name: 'Счётчик количества',
    cat: 'inputs',
    desc: 'Счётчик со знаками «−» и «+», вводом с клавиатуры и пересчётом итога по цене: шаблон с {qty}, {price}, {total} и {cur}.',
    aliases: ['счётчик', 'счетчик', 'количество', 'степпер', 'stepper', 'qty', 'итог', 'корзина'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Количество' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Счётчик и итог' },
      { key: 'label', label: 'Подпись поля', def: 'Комплектов в заказе' },
      { key: 'price', label: 'Цена за штуку', def: '49' },
      { key: 'cur', label: 'Валюта', def: 'BYN' },
      { key: 'min', label: 'Минимум', def: '1' },
      { key: 'max', label: 'Максимум', def: '10' },
      { key: 'step', label: 'Шаг', def: '1' },
      { key: 'qty', label: 'Начальное количество', def: '2' },
      { key: 'tpl', label: 'Шаблон итога: {qty}, {price}, {total}, {cur}', def: 'Итого: {total} {cur} — {qty} шт. по {price} {cur}' }
    ],
    build: inputsStepperBlock
  },
  {
    id: 'in-merge',
    name: 'Подстановка значений',
    cat: 'inputs',
    desc: 'Поля → готовый текст по шаблону с {ключ}: значения подсвечиваются в тексте, текст можно скопировать одной кнопкой.',
    aliases: ['подстановка', 'подстановка значений', 'шаблон', 'merge', 'mail-merge', 'переменные', 'текст по шаблону', 'письмо'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Подстановка значений' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Поля → готовый текст' },
      { key: 'tpl', label: 'Шаблон текста с {ключ} — ключом служит первое поле строки', def: 'Здравствуйте, {name}! Заявка на {service} принята. Менеджер {manager} позвонит на {phone} {time}.', multiline: true },
      { key: 'fields', label: 'Поля через ; : «ключ | Подпись | значение»', def: 'name | Имя клиента | Анна; service | Услуга | сайт-визитка; phone | Телефон | +375 (29) 123-45-67; manager | Менеджер | Роман; time | Когда позвонить | завтра до 12:00', multiline: true }
    ],
    build: inputsMergeBlock
  },
  {
    id: 'pop-over',
    name: 'Поповер',
    cat: 'popups',
    desc: 'Всплывающая панель у кнопки: заголовок, текст и крестик. Закрывается кликом мимо и клавишей Esc, стрелка смотрит в сторону кнопки.',
    aliases: ['поповер', 'popover', 'всплывающая панель', 'всплывающее окно', 'панель у кнопки'],
    params: [
      { key: 'button', label: 'Текст кнопки', def: 'Условия доставки' },
      { key: 'title', label: 'Заголовок панели', def: 'Условия доставки' },
      { key: 'text', label: 'Текст панели', def: 'Привезём в течение двух дней по Минску и в регионы — от 15 BYN. Оплата при получении.', multiline: true },
      { key: 'place', label: 'Где открыть: bottom — снизу от кнопки, top — сверху', def: 'bottom' }
    ],
    build: popupsOverBlock
  },
  {
    id: 'pop-menu',
    name: 'Меню действий',
    cat: 'popups',
    desc: 'Выпадающее меню пунктов действий, опасный пункт выделяется красным, под меню показывается строка статуса с выбранным пунктом. Работают стрелки клавиатуры и Esc.',
    aliases: ['меню', 'меню действий', 'выпадающее меню', 'actions', 'menu', 'dropdown-menu'],
    params: [
      { key: 'button', label: 'Текст кнопки', def: 'Действия' },
      { key: 'items', label: 'Пункты через ; , перед опасным пунктом знак !', def: 'Редактировать; Копировать; Поделиться; ! Удалить', multiline: true },
      { key: 'tpl', label: 'Шаблон строки статуса, {item} — выбранный пункт', def: 'Выбрано: {item}' },
      { key: 'place', label: 'Где открыть: bottom — снизу от кнопки, top — сверху', def: 'bottom' }
    ],
    build: popupsMenuBlock
  },
  {
    id: 'pop-tip',
    name: 'Подсказка',
    cat: 'popups',
    desc: 'Всплывающая подсказка у пункта с пунктирным подчёркиванием и значком: открывается при наведении, фокусе или нажатии, закрывается по Esc.',
    aliases: ['подсказка', 'тултип', 'tooltip', 'hint', 'справка'],
    params: [
      { key: 'title', label: 'Заголовок блока', def: 'Подсказка при наведении' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Наведите курсор или нажмите' },
      { key: 'label', label: 'Текст пункта с подсказкой', def: 'Что входит в поддержку' },
      { key: 'text', label: 'Текст подсказки', def: 'Два часа правок в месяц, обновления страниц и ответы на вопросы в рабочее время.', multiline: true },
      { key: 'place', label: 'Где открыть: bottom — под пунктом, top — над пунктом', def: 'bottom' }
    ],
    build: popupsTipBlock
  },
  {
    id: 'pop-toast',
    name: 'Тост-уведомление',
    cat: 'popups',
    desc: 'Короткое уведомление с иконкой, текстом и крестиком: три вида — успех, ошибка и информация. Исчезает само через заданное время.',
    aliases: ['тост', 'уведомление', 'toast', 'всплывающее сообщение', 'снекбар', 'snackbar', 'сообщение о результате'],
    params: [
      { key: 'title', label: 'Заголовок блока', def: 'Уведомления о результате' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Тост в углу экрана' },
      { key: 'text', label: 'Пояснение под заголовком', def: 'Короткое сообщение о результате действия: исчезает само или закрывается крестиком.', multiline: true },
      { key: 'ok', label: 'Текст успешного уведомления', def: 'Заявка отправлена — скоро свяжемся' },
      { key: 'err', label: 'Текст уведомления об ошибке', def: 'Не удалось отправить: проверьте почту' },
      { key: 'info', label: 'Текст информационного уведомления', def: 'Черновик сохранён автоматически' },
      { key: 'place', label: 'Где показать: br — справа снизу, bc — по центру снизу', def: 'br' },
      { key: 'time', label: 'Через сколько скрыть, миллисекунд', def: '4500' }
    ],
    build: popupsToastBlock
  },
  {
    id: 'pop-sheet',
    name: 'Нижняя шторка',
    cat: 'popups',
    desc: 'Нижняя панель поверх страницы с затемнением: заголовок, текст, список пунктов и кнопка подтверждения. Закрывается жестом вниз за ручку, по Esc, по фону или крестиком.',
    aliases: ['шторка', 'нижняя шторка', 'bottom sheet', 'bottomsheet', 'ботом щит', 'ботом щитов', 'боттом шит', 'панель снизу', 'sheet'],
    params: [
      { key: 'title', label: 'Заголовок шторки', def: 'Заказать звонок' },
      { key: 'sub', label: 'Пояснение над кнопкой открытия', def: 'Шторка выезжает снизу: потяните за ручку, нажмите Esc или кликните по фону', multiline: true },
      { key: 'text', label: 'Текст в шторке', def: 'Оставьте номер — перезвоним в течение 15 минут и ответим на вопросы по проекту.', multiline: true },
      { key: 'items', label: 'Пункты списка через ;', def: 'Консультация бесплатно; Срок — до 5 рабочих дней; Правки включены', multiline: true },
      { key: 'button', label: 'Текст кнопки, открывающей шторку', def: 'Открыть шторку' },
      { key: 'ok', label: 'Текст кнопки подтверждения', def: 'Отправить заявку' },
      { key: 'done', label: 'Сообщение после подтверждения', def: 'Заявка отправлена — перезвоним в течение 15 минут' }
    ],
    build: popupsSheetBlock
  },
  {
    id: 'nav-bar',
    name: 'Навбар',
    cat: 'nav',
    desc: 'Верхняя навигационная панель: логотип, пункты меню со ссылками, кнопка-действие и бургер-меню на телефоне. Может быть светлой, тёмной или стеклянной и прилипать к верху при прокрутке.',
    aliases: ['навбар', 'navbar', 'шапка сайта', 'верхнее меню', 'навигационная панель', 'хедер', 'header', 'nav'],
    params: [
      { key: 'brand', label: 'Название бренда (логотип — первая буква)', def: 'Север' },
      { key: 'items', label: 'Пункты меню через ; : «Название | ссылка»', def: 'Услуги | #services; Кейсы | #cases; Тарифы | #pricing; Отзывы | #reviews; Контакты | #contact', multiline: true },
      { key: 'button', label: 'Текст кнопки-действия', def: 'Обсудить проект' },
      { key: 'href', label: 'Ссылка кнопки-действия', def: '#contact' },
      { key: 'style', label: 'Вид: light — светлый, dark — тёмный, glass — стеклянный', def: 'light' },
      { key: 'sticky', label: 'Прилипать к верху при прокрутке (1/0)', def: '1' }
    ],
    build: navBarBlock
  },
  {
    id: 'sidebar',
    name: 'Сайдбар',
    cat: 'nav',
    desc: 'Боковое меню разделов: логотип и название, пункты с иконками и счётчиками, активный пункт, подпись внизу. Сворачивается в узкую колонку с иконками, состояние запоминается.',
    aliases: ['сайдбар', 'sidebar', 'боковое меню', 'боковая панель', 'меню разделов', 'сайд'],
    params: [
      { key: 'title', label: 'Название (логотип — первая буква)', def: 'Рабочий стол' },
      { key: 'sub', label: 'Подпись под названием', def: 'Кабинет' },
      { key: 'items', label: 'Разделы через ; : «Название | ссылка | счётчик»', def: 'Обзор | #overview; Заказы | #orders | 4; Клиенты | #clients; Аналитика | #analytics; Настройки | #settings', multiline: true },
      { key: 'foot', label: 'Подпись внизу', def: 'Помощь и поддержка' },
      { key: 'style', label: 'Вид: light — светлый, dark — тёмный', def: 'light' },
      { key: 'toggle', label: 'Кнопка сворачивания (1/0)', def: '1' }
    ],
    build: sidebarBlock
  },
  {
    id: 'menu-bar',
    name: 'Меню-бар',
    cat: 'nav',
    desc: 'Горизонтальное меню-пилюля: пункты со ссылками, активный пункт подчёркнут скользящей плашкой, работают стрелки клавиатуры и прокрутка на телефоне.',
    aliases: ['меню-бар', 'меню навигации', 'горизонтальное меню', 'menu-bar', 'nav menu', 'панель разделов', 'навигационное меню'],
    params: [
      { key: 'items', label: 'Пункты через ; : «Название | ссылка»', def: 'Главная | #home; Услуги | #services; Кейсы | #cases; Отзывы | #reviews; Контакты | #contact', multiline: true },
      { key: 'tpl', label: 'Шаблон строки статуса, {item} — выбранный пункт', def: 'Раздел: {item}' },
      { key: 'style', label: 'Вид: light — светлый, dark — тёмный', def: 'light' }
    ],
    build: menuBarBlock
  },
  {
    id: 'menu-context',
    name: 'Контекстное меню',
    cat: 'nav',
    desc: 'Меню по правому клику на области: пункты действий, разделители, опасный пункт красным, строка результата. Открывается и с клавиатуры, закрывается по Esc и клику мимо.',
    aliases: ['контекстное меню', 'меню по правому клику', 'правый клик', 'контекст', 'context menu', 'ctx'],
    params: [
      { key: 'title', label: 'Заголовок блока', def: 'Действия с файлом' },
      { key: 'label', label: 'Заголовок области', def: 'Макет главной страницы' },
      { key: 'text', label: 'Подсказка в области', def: 'Нажмите правой кнопкой по этой области или откройте меню с клавиатуры.', multiline: true },
      { key: 'items', label: 'Пункты через ; , перед опасным пунктом знак !, «—» — разделитель', def: 'Открыть; Переименовать; Копировать ссылку; ! Удалить', multiline: true },
      { key: 'tpl', label: 'Шаблон строки статуса, {item} — выбранный пункт', def: 'Выбрано: {item}' }
    ],
    build: menuContextBlock
  },
  {
    id: 'search',
    name: 'Поиск по странице',
    cat: 'nav',
    desc: 'Строка поиска с подсказками и живым фильтром списка результатов: подсветка совпадений, счётчик найденного, пустое состояние, очистка и горячая клавиша «/».',
    aliases: ['поиск', 'поиск по странице', 'поиск по сайту', 'строка поиска', 'search', 'фильтр поиска'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Поиск по сайту' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Начните вводить запрос' },
      { key: 'placeholder', label: 'Подсказка в поле', def: 'Что ищем? Например, «сайт»' },
      { key: 'items', label: 'Записи через ; : «Название | Описание | Категория»', def: 'Сайт-визитка | Одностраничный сайт с формой заявки и картой проезда | Услуги; Интернет-магазин | Каталог товаров с корзиной и оплатой | Услуги; Лендинг | Страница под рекламу с квизом и отзывами | Услуги; Поддержка сайтов | Правки, обновления и резервные копии раз в месяц | Сервис; Кейсы | Примеры готовых проектов с ценами и сроками | Портфолио; Контакты | Адрес, телефон и график работы | Связь', multiline: true },
      { key: 'empty', label: 'Текст, если ничего не нашлось', def: 'Ничего не нашлось. Попробуйте другой запрос.' },
      { key: 'hotkey', label: 'Клавиша «/» фокусирует поиск (1/0)', def: '1' }
    ],
    build: searchBlock
  },
  {
    id: 'search-cmd',
    name: 'Командная палитра',
    cat: 'nav',
    desc: 'Палитра команд поверх страницы по кнопке или Ctrl/⌘+K: поиск по списку, выбор стрелками, выполнение по Enter, закрытие по Esc и клику по фону. Выбранная команда пишется в статус и шлёт событие mk-cmd.',
    aliases: ['командная палитра', 'палитра команд', 'command palette', 'cmd+k', 'ctrl+k', 'палитра', 'команды'],
    params: [
      { key: 'title', label: 'Заголовок блока', def: 'Команды' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Палитра по Ctrl+K' },
      { key: 'placeholder', label: 'Подсказка в поле поиска', def: 'Команда или раздел…' },
      { key: 'button', label: 'Текст кнопки открытия', def: 'Открыть палитру' },
      { key: 'items', label: 'Команды через ; : «Название | Описание | действие»', def: 'Создать проект | Новый макет с нуля | create; Открыть настройки | Профиль и оформление | settings; Экспорт в PNG | Скачать текущий лист | export; Поделиться | Ссылка для команды | share', multiline: true },
      { key: 'empty', label: 'Текст, если команд не нашлось', def: 'Команды не найдены' }
    ],
    build: searchCmdBlock
  },
  {
    id: 'text-block',
    name: 'Текстовый блок',
    cat: 'text',
    desc: 'Крупный текстовый раздел: метка, заголовок, лид, абзацы (разделяются пустой строкой), список пунктов и кнопка. Можно выровнять по центру.',
    aliases: ['текстовый блок', 'текст', 'статья', 'абзац', 'text block', 'текст с кнопкой', 'описание'],
    params: [
      { key: 'label', label: 'Метка над заголовком', def: 'О разделе' },
      { key: 'title', label: 'Заголовок', def: 'Текстовый блок' },
      { key: 'lead', label: 'Лид (крупный вводный текст)', def: 'Короткий лид: одна-две фразы, которые объясняют главную мысль раздела.', multiline: true },
      { key: 'text', label: 'Абзацы: пустая строка — новый абзац', def: 'Основной текст раздела. Абзацы разделяйте пустой строкой:\n\nТак текст читается легко и не превращается в стену.', multiline: true },
      { key: 'list', label: 'Пункты списка через ;', def: 'Пишем понятным языком; Держим один абзац — одна мысль; Заканчиваем выводом', multiline: true },
      { key: 'button', label: 'Текст кнопки (пусто — без кнопки)', def: 'Обсудить проект' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' },
      { key: 'align', label: 'Выравнивание: left — слева, center — по центру', def: 'left' }
    ],
    build: textBlockBlock
  },
  {
    id: 'text-cols',
    name: 'Текст в колонки',
    cat: 'text',
    desc: 'Раздел из 2–4 колонок: у каждой номер, заголовок и абзац. На телефоне колонки складываются в одну.',
    aliases: ['текст в колонки', 'колонки', 'две колонки', 'три колонки', 'text columns', 'колонки текста'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Текст в колонки' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: '2–3 колонки' },
      { key: 'items', label: 'Колонки через ; : «Заголовок | Текст»', def: 'Задача | Клиенту нужен сайт, который приносит заявки, а не просто существует в интернете.; Решение | Собрали структуру под поиск, написали тексты и сделали быструю вёрстку.; Результат | Заявки пошли с первой недели после запуска, стоимость клика снизилась.', multiline: true },
      { key: 'cols', label: 'Колонок: 1–4', def: '3' }
    ],
    build: textColsBlock
  },
  {
    id: 'text-quote',
    name: 'Цитата с автором',
    cat: 'text',
    desc: 'Крупная цитата или отзыв с кавычкой на фоне, аватаром из инициалов, именем и ролью автора. Текст можно скопировать одной кнопкой. Есть тёмный акцентный вид.',
    aliases: ['цитата', 'отзыв', 'блок-цитата', 'quote', 'отзыв клиента', 'цитата с автором'],
    params: [
      { key: 'text', label: 'Текст цитаты', def: 'Сайт сделали за четыре дня, и уже на следующей неделе пошли заявки. Всё понятно объяснили и не пропадали после сдачи.', multiline: true },
      { key: 'author', label: 'Имя автора', def: 'Анна Ковалёва' },
      { key: 'role', label: 'Кто автор: должность, компания', def: 'Владелица кофейни «Пар»' },
      { key: 'style', label: 'Вид: light — светлый, accent — тёмный акцентный', def: 'light' }
    ],
    build: textQuoteBlock
  },
  {
    id: 'text-list',
    name: 'Чеклист',
    cat: 'text',
    desc: 'Список пунктов с круглыми галочками в один или два столбца: у пункта можно добавить подпись через |, а знак ! перед пунктом делает его «минусом» с крестиком.',
    aliases: ['чеклист', 'список', 'список преимуществ', 'список с галочками', 'checklist', 'что входит', 'пункты'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Что входит в работу' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Чеклист' },
      { key: 'items', label: 'Пункты через ; : «Текст | подпись», «!» — пункт с крестиком', def: 'Дизайн под клиента и его референсы | Учтём фирменные цвета и фото; Вёрстка под ПК, телефон и планшет; Чистый код и быстрая загрузка; Базовое SEO | Заголовки, метатеги, скорость; ! Готовые шаблоны конструкторов', multiline: true },
      { key: 'cols', label: 'Колонок: 1 или 2', def: '2' }
    ],
    build: textListBlock
  },
  {
    id: 'text-callout',
    name: 'Врезка-выноска',
    cat: 'text',
    desc: 'Выноска для важной мысли, условия или подсказки: цветной значок и полоса слева, заголовок, текст и кнопка. Четыре вида: info, ok, warn, accent.',
    aliases: ['врезка', 'выноска', 'заметка', 'callout', 'инфоблок', 'предупреждение', 'подсказка блока'],
    params: [
      { key: 'kind', label: 'Вид: info — заметка, ok — готово, warn — важно, accent — акцент', def: 'info' },
      { key: 'title', label: 'Заголовок', def: 'Полезно знать' },
      { key: 'text', label: 'Текст', def: 'Выноска для важной мысли, условия или подсказки: держит внимание и не прерывает чтение.', multiline: true },
      { key: 'button', label: 'Текст кнопки (пусто — без кнопки)', def: '' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' }
    ],
    build: textCalloutBlock
  },
  {
    id: 'shader-hero',
    name: 'Шейдер-герой',
    cat: 'shaders',
    desc: 'Хиро на весь блок с живым WebGL-фоном: 7 шейдеров (аврора, меш-градиент, волны, сетка, плазма, прожекторы, жидкость), свои цвета, скорость, зерно, реакция на курсор. Заголовок, текст, метка и кнопка поверх. Без WebGL — запасной CSS-градиент.',
    aliases: ['шейдер', 'шейдер-герой', 'shader', 'shader hero', 'анимированный фон', 'живой фон', 'градиентный фон', 'aurora'],
    params: [
      { key: 'kind', label: 'Шейдер: aurora, mesh, waves, grid, plasma, spotlight, liquid', def: 'aurora' },
      { key: 'colors', label: 'Три цвета через запятую (hex)', def: '#ff4d2e, #7c3aed, #0ea5e9' },
      { key: 'speed', label: 'Скорость анимации (0–3)', def: '0.6' },
      { key: 'grain', label: 'Зерно (0–0.5)', def: '0.12' },
      { key: 'interactive', label: 'Реакция на курсор (1/0)', def: '1' },
      { key: 'height', label: 'Минимальная высота, px', def: '460' },
      { key: 'badge', label: 'Метка над заголовком', def: 'Новый подход' },
      { key: 'title', label: 'Заголовок', def: 'Сайт, который работает на заявки' },
      { key: 'text', label: 'Текст', def: 'Дизайн, вёрстка и базовое SEO под ключ — за несколько дней и по фиксированной цене.', multiline: true },
      { key: 'button', label: 'Текст кнопки (пусто — без кнопки)', def: 'Обсудить проект' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' },
      { key: 'theme', label: 'Тема текста: dark — светлый текст, light — тёмный', def: 'dark' },
      { key: 'align', label: 'Выравнивание: left — слева, center — по центру', def: 'left' }
    ],
    build: shaderHeroBlock
  },
  {
    id: 'shader-card',
    name: 'Шейдер-карточка',
    cat: 'shaders',
    desc: 'Карточка с живым WebGL-фоном: метка, заголовок, текст и строка метрик внизу. Те же 7 шейдеров, цвета, скорость, зерно и реакция на курсор.',
    aliases: ['шейдер-карточка', 'карточка с шейдером', 'shader-card', 'карточка с градиентом', 'шейдерная карточка'],
    params: [
      { key: 'kind', label: 'Шейдер: aurora, mesh, waves, grid, plasma, spotlight, liquid', def: 'mesh' },
      { key: 'colors', label: 'Три цвета через запятую (hex)', def: '#ff7a59, #ff4d2e, #6d28d9' },
      { key: 'speed', label: 'Скорость анимации (0–3)', def: '0.6' },
      { key: 'grain', label: 'Зерно (0–0.5)', def: '0.12' },
      { key: 'interactive', label: 'Реакция на курсор (1/0)', def: '1' },
      { key: 'height', label: 'Высота карточки, px', def: '250' },
      { key: 'badge', label: 'Метка', def: 'Кейс' },
      { key: 'title', label: 'Заголовок', def: 'Кофейня «Пар»' },
      { key: 'text', label: 'Текст', def: 'Лендинг с меню, картой и записью — запустили за четыре дня.', multiline: true },
      { key: 'items', label: 'Метрики через ; : «Значение | Подпись»', def: '+38% | заявок за месяц; 4 дня | на запуск', multiline: true },
      { key: 'theme', label: 'Тема текста: dark — светлый текст, light — тёмный', def: 'dark' }
    ],
    build: shaderCardBlock
  },
  {
    id: 'shader-band',
    name: 'Шейдер-полоса',
    cat: 'shaders',
    desc: 'Узкая полоса-разделитель с живым WebGL-фоном и строкой текста по центру: призыв к действию между разделами.',
    aliases: ['шейдер-полоса', 'полоса с шейдером', 'shader-band', 'разделитель с шейдером', 'шейдер-баннер'],
    params: [
      { key: 'kind', label: 'Шейдер: aurora, mesh, waves, grid, plasma, spotlight, liquid', def: 'waves' },
      { key: 'colors', label: 'Три цвета через запятую (hex)', def: '#0b1e4d, #2563eb, #22d3ee' },
      { key: 'speed', label: 'Скорость анимации (0–3)', def: '0.6' },
      { key: 'grain', label: 'Зерно (0–0.5)', def: '0.12' },
      { key: 'interactive', label: 'Реакция на курсор (1/0)', def: '1' },
      { key: 'height', label: 'Высота полосы, px', def: '140' },
      { key: 'title', label: 'Заголовок', def: 'Сделаем сайт, который приводит клиентов' },
      { key: 'text', label: 'Подпись под заголовком', def: 'Ответим в течение 15 минут и назовём точную стоимость.', multiline: true },
      { key: 'theme', label: 'Тема текста: dark — светлый текст, light — тёмный', def: 'dark' }
    ],
    build: shaderBandBlock
  },
  {
    id: 'sheet-call',
    name: 'Вызов щита',
    cat: 'sheets',
    desc: 'Кнопка-триггер для боттом-щита: открывает щит по id или первый щит на листе. Из кода и скриптов: MKSheets.open(id), close(), toggle(id), set(id, {accent, radius, theme, place, title, text}).',
    aliases: ['вызов щита', 'кнопка вызова', 'sheet call', 'вызов боттом-щита', 'открыть щит', 'триггер щита'],
    params: [
      { key: 'title', label: 'Заголовок блока', def: 'Быстрая запись' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: 'Вызов щита' },
      { key: 'text', label: 'Пояснение', def: 'Кнопка открывает первый боттом-щит на листе. Из кода: MKSheets.open("id"), close(), toggle(), set(id, {accent, radius, theme}).', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Открыть щит' },
      { key: 'target', label: 'id щита (пусто или * — первый щит на листе)', def: '' },
      { key: 'style', label: 'Вид кнопки: accent, ghost, dark', def: 'accent' }
    ],
    build: sheetCallBlock
  },
  {
    id: 'sheet-form',
    name: 'Щит с формой',
    cat: 'sheets',
    desc: 'Боттом-щит с формой заявки: поля с проверкой (обязательные, email, телефон), отправка, экран «Готово», закрытие по крестику, фону, Esc и жестом вниз. Кастомизация: тема, акцент, скругление, размер, положение, блюр фона, ручка. Шлёт событие mk-sheet:submit.',
    aliases: ['щит с формой', 'форма в щите', 'sheet-form', 'боттом щит форма', 'заявка в щите', 'выдвижная форма'],
    params: [
      { key: 'title', label: 'Заголовок щита', def: 'Заказать звонок' },
      { key: 'sub', label: 'Подсказка над кнопкой открытия', def: 'Оставьте номер — перезвоним в течение 15 минут', multiline: true },
      { key: 'text', label: 'Текст в щите', def: 'Заполните форму, и менеджер свяжется с вами в рабочее время.', multiline: true },
      { key: 'fields', label: 'Поля через ; : «Подпись: тип» (text, email, tel, number, textarea)', def: 'Имя: text; Телефон: tel; Комментарий: textarea', multiline: true },
      { key: 'button', label: 'Текст кнопки, открывающей щит', def: 'Открыть форму' },
      { key: 'ok', label: 'Текст кнопки отправки', def: 'Отправить заявку' },
      { key: 'done', label: 'Сообщение после отправки', def: 'Заявка отправлена — перезвоним в течение 15 минут' },
      { key: 'theme', label: 'Тема щита: light — светлая, dark — тёмная', def: 'light' },
      { key: 'accent', label: 'Акцентный цвет (hex)', def: '#2f5fe0' },
      { key: 'radius', label: 'Скругление щита, px (0–36)', def: '22' },
      { key: 'size', label: 'Размер: sm, md, lg, full', def: 'md' },
      { key: 'place', label: 'Где показать: bottom — снизу, center — по центру', def: 'bottom' },
      { key: 'blur', label: 'Размыть фон под щитом (1/0)', def: '0' },
      { key: 'grab', label: 'Ручка перетаскивания (1/0)', def: '1' }
    ],
    build: sheetFormBlock
  },
  {
    id: 'sheet-menu',
    name: 'Щит-меню',
    cat: 'sheets',
    desc: 'Боттом-щит со списком действий: строки с иконкой, заголовком и описанием, опасный пункт, кнопка отмены. Выбор пишется в статус и шлёт событие mk-sheet:pick. Полная кастомизация темы, акцента, скругления, размера и положения.',
    aliases: ['щит-меню', 'меню в щите', 'sheet-menu', 'боттом щит меню', 'список действий в щите', 'actions sheet'],
    params: [
      { key: 'title', label: 'Заголовок щита', def: 'Выберите действие' },
      { key: 'sub', label: 'Подсказка над кнопкой открытия', def: 'Нажмите кнопку — снизу выедет меню', multiline: true },
      { key: 'text', label: 'Текст в щите', def: 'Что сделать с проектом?' },
      { key: 'items', label: 'Пункты через ; : «Название | Описание», «!» — опасный пункт', def: 'Открыть | Перейти в редактор проекта; Поделиться | Скопировать ссылку на макет; Экспорт | Скачать текущий лист в PNG; ! Удалить | Проект переместится в корзину', multiline: true },
      { key: 'button', label: 'Текст кнопки, открывающей щит', def: 'Открыть меню' },
      { key: 'cancel', label: 'Текст кнопки отмены', def: 'Отмена' },
      { key: 'tpl', label: 'Шаблон строки статуса, {item} — выбранный пункт', def: 'Выбрано: {item}' },
      { key: 'theme', label: 'Тема щита: light — светлая, dark — тёмная', def: 'light' },
      { key: 'accent', label: 'Акцентный цвет (hex)', def: '#2f5fe0' },
      { key: 'radius', label: 'Скругление щита, px (0–36)', def: '22' },
      { key: 'size', label: 'Размер: sm, md, lg, full', def: 'md' },
      { key: 'place', label: 'Где показать: bottom — снизу, center — по центру', def: 'bottom' },
      { key: 'blur', label: 'Размыть фон под щитом (1/0)', def: '0' },
      { key: 'grab', label: 'Ручка перетаскивания (1/0)', def: '1' }
    ],
    build: sheetMenuBlock
  },
  {
    id: 'sheet-confirm',
    name: 'Щит подтверждения',
    cat: 'sheets',
    desc: 'Боттом-щит подтверждения опасного или важного действия: значок, текст, две кнопки «Оставить» и «Удалить». После подтверждения пишет результат в статус и шлёт событие mk-sheet:confirm. Кастомизация как у остальных щитов.',
    aliases: ['щит подтверждения', 'подтверждение', 'sheet-confirm', 'боттом щит подтверждение', 'confirm sheet', 'удалить подтвердить'],
    params: [
      { key: 'title', label: 'Заголовок щита', def: 'Удалить проект?' },
      { key: 'sub', label: 'Подсказка над кнопкой открытия', def: 'Нажмите кнопку — спросим подтверждение', multiline: true },
      { key: 'text', label: 'Текст подтверждения', def: 'Проект и вся история правок будут удалены. Восстановить не получится.', multiline: true },
      { key: 'button', label: 'Текст кнопки, открывающей щит', def: 'Удалить проект' },
      { key: 'ok', label: 'Текст подтверждающей кнопки', def: 'Удалить' },
      { key: 'no', label: 'Текст кнопки отмены', def: 'Оставить' },
      { key: 'done', label: 'Сообщение после подтверждения', def: 'Проект удалён' },
      { key: 'danger', label: 'Опасное действие — красная кнопка (1/0)', def: '1' },
      { key: 'theme', label: 'Тема щита: light — светлая, dark — тёмная', def: 'light' },
      { key: 'accent', label: 'Акцентный цвет (hex)', def: '#2f5fe0' },
      { key: 'radius', label: 'Скругление щита, px (0–36)', def: '22' },
      { key: 'size', label: 'Размер: sm, md, lg, full', def: 'sm' },
      { key: 'place', label: 'Где показать: bottom — снизу, center — по центру', def: 'center' },
      { key: 'blur', label: 'Размыть фон под щитом (1/0)', def: '1' },
      { key: 'grab', label: 'Ручка перетаскивания (1/0)', def: '1' }
    ],
    build: sheetConfirmBlock
  },
  {
    id: 'sheet-info',
    name: 'Щит-справка',
    cat: 'sheets',
    desc: 'Боттом-щит с информацией: заголовок, текст, список пунктов с галочками и кнопка закрытия. Полная кастомизация темы, акцента, скругления, размера, положения и блюра.',
    aliases: ['щит-справка', 'справка в щите', 'sheet-info', 'боттом щит информация', 'детали в щите', 'info sheet'],
    params: [
      { key: 'title', label: 'Заголовок щита', def: 'Подробности заказа' },
      { key: 'sub', label: 'Подсказка над кнопкой открытия', def: 'Нажмите кнопку — откроется справка снизу', multiline: true },
      { key: 'text', label: 'Текст в щите', def: 'Заказ №1042 собран и передан курьеру. Доставим завтра с 10:00 до 18:00.', multiline: true },
      { key: 'items', label: 'Пункты списка через ;', def: 'Доставка — завтра до 18:00; Оплата — картой при получении; Возврат — в течение 14 дней', multiline: true },
      { key: 'button', label: 'Текст кнопки, открывающей щит', def: 'Показать детали' },
      { key: 'ok', label: 'Текст кнопки закрытия', def: 'Понятно' },
      { key: 'theme', label: 'Тема щита: light — светлая, dark — тёмная', def: 'light' },
      { key: 'accent', label: 'Акцентный цвет (hex)', def: '#2f5fe0' },
      { key: 'radius', label: 'Скругление щита, px (0–36)', def: '22' },
      { key: 'size', label: 'Размер: sm, md, lg, full', def: 'md' },
      { key: 'place', label: 'Где показать: bottom — снизу, center — по центру', def: 'bottom' },
      { key: 'blur', label: 'Размыть фон под щитом (1/0)', def: '0' },
      { key: 'grab', label: 'Ручка перетаскивания (1/0)', def: '1' }
    ],
    build: sheetInfoBlock
  },
  {
    id: 'sheet-gallery',
    name: 'Щит с галереей',
    cat: 'sheets',
    desc: 'Боттом-щит с горизонтальной галереей фото и точками-индикаторами: листается свайпом, точки переключают фото. Кастомизация темы, акцента, скругления, размера и положения.',
    aliases: ['щит с галереей', 'галерея в щите', 'sheet-gallery', 'боттом щит фото', 'фото в щите', 'gallery sheet'],
    params: [
      { key: 'title', label: 'Заголовок щита', def: 'Фото проекта' },
      { key: 'sub', label: 'Подсказка над кнопкой открытия', def: 'Нажмите — галерея откроется снизу', multiline: true },
      { key: 'text', label: 'Текст в щите', def: 'Листайте фото вбок — точки внизу подскажут, где вы.', multiline: true },
      { key: 'items', label: 'Фото через ; : «имя стока или ссылка | подпись»', def: 'interior | Гостиная с камином; coffee | Витрина и барная стойка; arch | Входная группа; nature | Терраса летом', multiline: true, kind: 'images' },
      { key: 'button', label: 'Текст кнопки, открывающей щит', def: 'Смотреть фото' },
      { key: 'ok', label: 'Текст кнопки закрытия', def: 'Закрыть' },
      { key: 'theme', label: 'Тема щита: light — светлая, dark — тёмная', def: 'light' },
      { key: 'accent', label: 'Акцентный цвет (hex)', def: '#2f5fe0' },
      { key: 'radius', label: 'Скругление щита, px (0–36)', def: '22' },
      { key: 'size', label: 'Размер: sm, md, lg, full', def: 'md' },
      { key: 'place', label: 'Где показать: bottom — снизу, center — по центру', def: 'bottom' },
      { key: 'blur', label: 'Размыть фон под щитом (1/0)', def: '0' },
      { key: 'grab', label: 'Ручка перетаскивания (1/0)', def: '1' }
    ],
    build: sheetGalleryBlock
  },
  {
    id: 'video-hero',
    name: 'Видео-хиро',
    cat: 'video',
    desc: 'Первый экран с видео на весь фон: метка, заголовок, пояснение и кнопка. Видео играет без звука в цикле, постер — фото.',
    aliases: ['видео хиро', 'видео фон', 'видео первый экран', 'video hero', 'video background', 'фоновое видео'],
    params: [
      { key: 'badge', label: 'Метка над заголовком', def: 'Видео-презентация' },
      { key: 'title', label: 'Заголовок', def: 'Сайт, который двигается вместе с вами' },
      { key: 'text', label: 'Пояснение', def: 'Живое видео на первом экране: покажите продукт, процесс или атмосферу.', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Смотреть' },
      { key: 'href', label: 'Ссылка кнопки', def: '#more' },
      { key: 'video', label: 'Видео: ссылка на mp4/webm (или оставьте пример)', def: VIDEO_DEF_SRC, kind: 'video' },
      { key: 'poster', label: 'Постер (фото до запуска видео)', def: 'code', kind: 'image' },
      { key: 'shade', label: 'Затемнение 0–90', def: '45' },
      { key: 'height', label: 'Минимальная высота, px (320–960)', def: '520' }
    ],
    build: videoHeroBlock
  },
  {
    id: 'video-player',
    name: 'Видеоплеер',
    cat: 'video',
    desc: 'Один ролик в карточке: заголовок, плеер с управлением, постер и подпись под ним.',
    aliases: ['видеоплеер', 'плеер', 'видео', 'video player', 'ролик'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Видео о проекте' },
      { key: 'sub', label: 'Подпись справа от заголовка', def: '1:30' },
      { key: 'video', label: 'Видео: ссылка на mp4/webm', def: VIDEO_DEF_SRC, kind: 'video' },
      { key: 'poster', label: 'Постер (фото до запуска)', def: 'code', kind: 'image' },
      { key: 'note', label: 'Подпись под плеером', def: 'Коротко о том, что внутри ролика и зачем его смотреть.', multiline: true }
    ],
    build: videoPlayerBlock
  },
  {
    id: 'video-cards',
    name: 'Видео-ролики',
    cat: 'video',
    desc: 'Сетка видео-карточек с постерами, длительностью и заголовками: клик открывает плеер поверх блока.',
    aliases: ['видео карточки', 'видео сетка', 'ролики', 'video cards', 'video grid', 'портфолио видео'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Видео и ролики' },
      { key: 'items', label: 'Ролики: видео | постер | заголовок | длительность через ;', def: VIDEO_STOCK.map((v) => v.src + ' | ' + v.poster + ' | ' + v.title + ' | ' + v.dur).join('; '), multiline: true, kind: 'images', imageIndex: 1 },
      { key: 'cols', label: 'Колонок (2, 3, 4)', def: '3' }
    ],
    build: videoCardsBlock
  },
  {
    id: 'video-split',
    name: 'Видео и текст',
    cat: 'video',
    desc: 'Две колонки: видеоплеер и текст с заголовком, списком пунктов и кнопкой. Видео можно переставить вправо.',
    aliases: ['видео и текст', 'видео сбоку', 'video split', 'видео с описанием'],
    params: [
      { key: 'badge', label: 'Метка над заголовком', def: 'О компании' },
      { key: 'title', label: 'Заголовок', def: 'Посмотрите, как мы работаем' },
      { key: 'text', label: 'Текст', def: 'Короткий ролик расскажет о команде и подходе к проектам.', multiline: true },
      { key: 'points', label: 'Пункты списка через ;', def: 'Работаем под ключ; Сроки и смета до старта; Поддержка после запуска', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Обсудить проект' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' },
      { key: 'video', label: 'Видео: ссылка на mp4/webm', def: VIDEO_DEF_SRC, kind: 'video' },
      { key: 'poster', label: 'Постер (фото до запуска)', def: 'interior', kind: 'image' },
      { key: 'reverse', label: 'Видео справа (1/0)', def: '0' }
    ],
    build: videoSplitBlock
  },
  {
    id: 'footer-mini',
    name: 'Подвал · минимальный',
    cat: 'footer',
    desc: 'Одна строка: копирайт слева и ссылки справа. Для лендингов и одностраничников.',
    aliases: ['подвал', 'футер', 'footer', 'минимальный подвал', 'низ сайта'],
    params: [
      { key: 'copy', label: 'Копирайт', def: '© 2026 «Студия». Все права защищены.' },
      { key: 'links', label: 'Ссылки: текст | адрес через ;', def: 'Политика | #politika; Условия | #usloviya; Карта сайта | #karta', multiline: true }
    ],
    build: footerMiniBlock
  },
  {
    id: 'footer-simple',
    name: 'Подвал · простой',
    cat: 'footer',
    desc: 'Бренд с логотипом и слоганом, контакты справа и нижняя строка ссылок.',
    aliases: ['простой подвал', 'подвал с контактами', 'footer simple'],
    params: [
      { key: 'brand', label: 'Название бренда', def: 'Студия' },
      { key: 'tagline', label: 'Слоган или короткое описание', def: 'Делаем сайты, которые приносят клиентов.', multiline: true },
      { key: 'phone', label: 'Телефон', def: '+375 29 123-45-67' },
      { key: 'email', label: 'Почта', def: 'hello@studio.by' },
      { key: 'links', label: 'Ссылки: текст | адрес через ;', def: 'Политика | #; Условия | #; Карта сайта | #', multiline: true },
      { key: 'copy', label: 'Копирайт', def: '© 2026 Студия. Все права защищены.' }
    ],
    build: footerSimpleBlock
  },
  {
    id: 'footer-cols',
    name: 'Подвал · колонки',
    cat: 'footer',
    desc: 'Бренд с описанием и соцсетями, несколько колонок ссылок и нижняя строка с юридическими ссылками.',
    aliases: ['подвал колонки', 'футер с колонками', 'footer columns', 'раскрытый подвал'],
    params: [
      { key: 'brand', label: 'Название бренда', def: 'Студия' },
      { key: 'about', label: 'Описание под брендом', def: 'Диджитал-студия: сайты, сервисы и поддержка проектов.', multiline: true },
      { key: 'socials', label: 'Соцсети: название | ссылка через ;', def: 'TG | https://t.me/; VK | https://vk.com/; YT | https://youtube.com/', multiline: true },
      { key: 'columns', label: 'Колонки: Заголовок: пункт, пункт через ;', def: 'Услуги: Сайты, Приложения, Дизайн; Компания: О нас, Портфолио, Блог; Контакты: +375 29 123-45-67, hello@studio.by, Минск', multiline: true },
      { key: 'links', label: 'Нижние ссылки: текст | адрес через ;', def: 'Политика | #; Условия | #; Карта сайта | #', multiline: true },
      { key: 'copy', label: 'Копирайт', def: '© 2026 Студия. Все права защищены.' }
    ],
    build: footerColsBlock
  },
  {
    id: 'footer-cta',
    name: 'Подвал · с призывом',
    cat: 'footer',
    desc: 'Крупный призыв с кнопкой и контактами: телефон, почта, адрес. Завершает страницу заявкой.',
    aliases: ['подвал с призывом', 'футер cta', 'footer cta', 'низ сайта с кнопкой'],
    params: [
      { key: 'title', label: 'Заголовок призыва', def: 'Начнём ваш проект' },
      { key: 'text', label: 'Пояснение', def: 'Расскажите о задаче — предложим структуру и сроки.', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Обсудить задачу' },
      { key: 'href', label: 'Ссылка кнопки', def: '#contact' },
      { key: 'phone', label: 'Телефон', def: '+375 29 123-45-67' },
      { key: 'email', label: 'Почта', def: 'hello@studio.by' },
      { key: 'address', label: 'Адрес', def: 'Минск, ул. Примерная, 1' },
      { key: 'links', label: 'Нижние ссылки: текст | адрес через ;', def: 'Политика | #; Условия | #', multiline: true },
      { key: 'copy', label: 'Копирайт', def: '© 2026 «Студия». Все права защищены.' }
    ],
    build: footerCtaBlock
  },
  {
    id: 'footer-news',
    name: 'Подвал · с подпиской',
    cat: 'footer',
    desc: 'Подвал с формой подписки на рассылку: бренд, заголовок, плюсы и форма e-mail, которая показывает «Спасибо!» без перезагрузки.',
    aliases: ['подвал с подпиской', 'футер рассылка', 'footer newsletter', 'подписка в подвале'],
    params: [
      { key: 'brand', label: 'Название бренда', def: 'Студия' },
      { key: 'title', label: 'Заголовок подписки', def: 'Полезное — раз в неделю' },
      { key: 'text', label: 'Описание', def: 'Новые проекты, находки и короткие разборы. Без спама.', multiline: true },
      { key: 'points', label: 'Пункты через ;', def: 'Короткие разборы без воды; Только полезные находки; Отписка в один клик', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Подписаться' },
      { key: 'ok', label: 'Сообщение после отправки', def: 'Спасибо! Подписка оформлена.' },
      { key: 'note', label: 'Подпись под формой', def: 'Нажимая «Подписаться», вы соглашаетесь с политикой конфиденциальности.', multiline: true },
      { key: 'links', label: 'Нижние ссылки: текст | адрес через ;', def: 'Политика | #; Условия | #', multiline: true },
      { key: 'copy', label: 'Копирайт', def: '© 2026 Студия. Все права защищены.' }
    ],
    build: footerNewsBlock
  },
  {
    id: 'model3d-viewer',
    name: '3D-просмотр модели',
    cat: 'xr',
    desc: 'Просмотр 3D-модели (glTF/GLB): вращение мышью и пальцем, масштаб, автоповорот и кнопка AR. Библиотека model-viewer подгружается сама.',
    aliases: ['3d', '3д', '3d viewer', '3d просмотр', 'модель', 'glb', 'gltf', 'model-viewer', '3д модель'],
    params: [
      { key: 'title', label: 'Заголовок', def: '3D-просмотр' },
      { key: 'sub', label: 'Подпись справа', def: 'glTF · вращайте' },
      { key: 'model', label: 'Ссылка на модель (.glb / .gltf)', def: XR_DEF_MODEL, kind: 'video' },
      { key: 'poster', label: 'Постер (показывается до загрузки модели)', def: 'product', kind: 'image' },
      { key: 'alt', label: 'Описание для доступности', def: '3D-модель продукта' },
      { key: 'auto', label: 'Автоповорот (1/0)', def: '1' },
      { key: 'ar', label: 'Кнопка «Смотреть в AR» (1/0)', def: '1' },
      { key: 'hint', label: 'Подсказка под сценой', def: 'Вращайте модель мышью или пальцем, масштаб — колесом или двумя пальцами.', multiline: true }
    ],
    build: model3dViewerBlock
  },
  {
    id: 'model3d-cube',
    name: '3D-куб с фото',
    cat: 'xr',
    desc: 'Автономный CSS-3D куб: шесть фото на гранях, вращение перетаскиванием, автоповорот, пауза и сброс. Работает без внешних библиотек.',
    aliases: ['3d куб', 'куб', '3d cube', 'вращающийся куб', '3д куб'],
    params: [
      { key: 'title', label: 'Заголовок', def: '3D-куб' },
      { key: 'sub', label: 'Подпись справа', def: '3D · потяните' },
      { key: 'front', label: 'Грань «Спереди»: фото', def: 'code', kind: 'image' },
      { key: 'right', label: 'Грань «Справа»: фото', def: 'city', kind: 'image' },
      { key: 'back', label: 'Грань «Сзади»: фото', def: 'interior', kind: 'image' },
      { key: 'left', label: 'Грань «Слева»: фото', def: 'product', kind: 'image' },
      { key: 'top', label: 'Грань «Сверху»: фото', def: 'landscape', kind: 'image' },
      { key: 'bottom', label: 'Грань «Снизу»: фото', def: 'coffee', kind: 'image' },
      { key: 'auto', label: 'Автоповорот (1/0)', def: '1' },
      { key: 'hint', label: 'Подсказка', def: 'Потяните куб мышью или пальцем — он повернётся; двойной клик вернёт исходный вид.', multiline: true }
    ],
    build: model3dCubeBlock
  },
  {
    id: 'model3d-carousel',
    name: '3D-карусель фото',
    cat: 'xr',
    desc: 'Кольцо из карточек с перспективой: автоповорот, перетаскивание, стрелки и пауза. Реальные фото или свои.',
    aliases: ['3d карусель', 'карусель 3d', '3d carousel', 'кольцо фото', '3д карусель'],
    params: [
      { key: 'title', label: 'Заголовок', def: '3D-карусель' },
      { key: 'sub', label: 'Подпись справа', def: 'Потяните или листайте' },
      { key: 'items', label: 'Фото и подпись: фото | подпись через ;', def: 'interior | Гостиная; product | Детали; coffee | Кофейня; arch | Архитектура; city | Город', multiline: true, kind: 'images' },
      { key: 'auto', label: 'Автоповорот (1/0)', def: '1' }
    ],
    build: model3dCarouselBlock
  },
  {
    id: 'ar-room',
    name: 'AR-примерка в интерьере',
    cat: 'xr',
    desc: 'Примерка предмета на фото комнаты: предмет перетаскивается мышью и пальцем, размер меняется кнопками. Фото комнаты и предмет заменяются.',
    aliases: ['ar', 'AR', 'дополненная реальность', 'ar примерка', 'примерить в интерьере', 'ar room', 'виртуальная примерка'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'AR-примерка' },
      { key: 'sub', label: 'Подпись справа', def: 'Перетащите предмет по комнате' },
      { key: 'photo', label: 'Фото комнаты', def: 'interior', kind: 'image' },
      { key: 'object', label: 'Предмет (фото)', def: 'product', kind: 'image' },
      { key: 'size', label: 'Начальная ширина предмета, % (10–62)', def: '28' },
      { key: 'hint', label: 'Подсказка', def: 'Потяните предмет в нужное место, кнопками «Увеличить» и «Уменьшить» подберите размер.', multiline: true }
    ],
    build: arRoomBlock
  },
  {
    id: 'ar-stage',
    name: 'AR-витрина',
    cat: 'xr',
    desc: 'Дополненная реальность на сайте: 3D-модель с кнопкой «Открыть в AR» (WebXR / Scene Viewer / Quick Look), проверка поддержки и три шага-подсказки.',
    aliases: ['ar витрина', 'ar stage', 'ar кнопка', 'дополненная реальность', 'webxr', 'quick look', 'ar модель'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Смотреть в AR' },
      { key: 'sub', label: 'Подпись справа', def: 'Дополненная реальность' },
      { key: 'model', label: 'Ссылка на модель (.glb / .gltf)', def: XR_DEF_MODEL, kind: 'video' },
      { key: 'ios', label: 'Ссылка на .usdz для iPhone (необязательно)', def: '' },
      { key: 'poster', label: 'Постер до загрузки модели', def: 'product', kind: 'image' },
      { key: 'alt', label: 'Описание для доступности', def: 'Модель в дополненной реальности' },
      { key: 'hint', label: 'Подпись внизу', def: '', multiline: true }
    ],
    build: arStageBlock
  },
  {
    id: 'scroll-reveal',
    name: 'Появление блоков',
    cat: 'scroll',
    desc: 'Карточки плавно появляются при прокрутке: вверх, слева, справа, масштабом, размытием или просто проявлением. Задержка между карточками настраивается.',
    aliases: ['появление', 'анимация при прокрутке', 'reveal', 'scroll reveal', 'scroll эффект', 'появление блоков'],
    params: [
      { key: 'title', label: 'Заголовок', def: 'Появление при прокрутке' },
      { key: 'sub', label: 'Подпись справа', def: 'Эффект появления' },
      { key: 'effect', label: 'Эффект: up, left, right, zoom, blur, fade', def: 'up' },
      { key: 'items', label: 'Карточки: Заголовок | Текст через ;', def: 'Первый экран | Крупный оффер и кнопка действия; Преимущества | Три причины выбрать вас; Отзывы | Живые истории клиентов; Призыв | Форма заявки внизу страницы', multiline: true },
      { key: 'step', label: 'Задержка между карточками, мс (0–500)', def: '90' }
    ],
    build: scrollRevealBlock
  },
  {
    id: 'scroll-progress',
    name: 'Прогресс прокрутки',
    cat: 'scroll',
    desc: 'Липкая полоса прогресса вверху: заполняется по мере прокрутки страницы, показывает процент и подсказку.',
    aliases: ['прогресс прокрутки', 'scroll progress', 'полоса прокрутки', 'индикатор прокрутки', 'прочитано'],
    params: [
      { key: 'thickness', label: 'Толщина полосы, px (2–12)', def: '4' },
      { key: 'show', label: 'Показывать процент (1/0)', def: '1' },
      { key: 'demo', label: 'Показать подсказку под полосой (1/0)', def: '1' },
      { key: 'text', label: 'Текст подсказки', def: 'Полоса сверху показывает, сколько страницы уже пройдено. Прокрутите вниз — индикатор заполнится до 100%.', multiline: true }
    ],
    build: scrollProgressBlock
  },
  {
    id: 'scroll-parallax',
    name: 'Параллакс-баннер',
    cat: 'scroll',
    desc: 'Широкий баннер с фото: фон сдвигается медленнее прокрутки (параллакс), текст и кнопка поверх с затемнением.',
    aliases: ['параллакс', 'parallax', 'параллакс баннер', 'фон двигается', 'scroll parallax'],
    params: [
      { key: 'badge', label: 'Метка над заголовком', def: 'Параллакс' },
      { key: 'title', label: 'Заголовок', def: 'Фон, который живёт своей жизнью' },
      { key: 'text', label: 'Текст', def: 'Фоновое фото смещается при прокрутке — блок выглядит объёмнее и глубже.', multiline: true },
      { key: 'button', label: 'Текст кнопки', def: 'Смотреть кейсы' },
      { key: 'href', label: 'Ссылка кнопки', def: '#cases' },
      { key: 'image', label: 'Фоновое фото', def: 'landscape', kind: 'image' },
      { key: 'power', label: 'Сила параллакса 0–0.8', def: '0.35' },
      { key: 'height', label: 'Высота, px (280–900)', def: '420' }
    ],
    build: scrollParallaxBlock
  },
  {
    id: 'scroll-sticky',
    name: 'Липкая секция',
    cat: 'scroll',
    desc: 'Заголовок с текстом остаётся приклеенным при прокрутке, пока справа шаги сменяют друг друга. Подходит для «Как мы работаем».',
    aliases: ['липкая секция', 'sticky', 'scroll sticky', 'прилипающий заголовок', 'шаги'],
    params: [
      { key: 'title', label: 'Заголовок (липкий)', def: 'Как мы работаем' },
      { key: 'text', label: 'Текст под заголовком', def: 'Заголовок остаётся на месте, пока вы листаете шаги справа.', multiline: true },
      { key: 'items', label: 'Шаги: Заголовок | Текст через ;', def: 'Брифинг | Обсуждаем задачу, цели и сроки.; Прототип | Собираем структуру и первый экран.; Дизайн | Доводим визуал и адаптив под телефон.; Запуск | Публикуем и подключаем аналитику.', multiline: true },
      { key: 'top', label: 'Отступ от верха при липкости, px (0–160)', def: '18' }
    ],
    build: scrollStickyBlock
  },
  {
    id: 'scroll-marquee',
    name: 'Бегущая строка',
    cat: 'scroll',
    desc: 'Лента с фразами: бесконечно движется, пауза при наведении и вне экрана, направление и скорость настраиваются.',
    aliases: ['бегущая строка', 'marquee', 'тикер', 'scroll marquee', 'лента'],
    params: [
      { key: 'items', label: 'Фразы через ;', def: 'Дизайн; Разработка; Брендинг; Поддержка; Аналитика', multiline: true },
      { key: 'speed', label: 'Скорость: длительность круга, с (6–90)', def: '26' },
      { key: 'reverse', label: 'В обратную сторону (1/0)', def: '0' },
      { key: 'repeat', label: 'Повторов фраз в группе (1–4)', def: '2' }
    ],
    build: scrollMarqueeBlock
  }
];

/** Ищет компонент по id, алиасу или названию. */
export function kitFind(idOrAlias: string): KitComponent | null {
  const raw = String(idOrAlias ?? '').trim();
  const k = raw.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, '-');
  if (!k) return null;
  const byId = KIT_COMPONENTS.find((c) => c.id === k);
  if (byId) return byId;
  const byAlias = KIT_COMPONENTS.find((c) => (c.aliases ?? []).some((a) => a.toLowerCase().replace(/\s+/g, '-') === k));
  if (byAlias) return byAlias;
  const byName = KIT_COMPONENTS.find((c) => c.name.toLowerCase() === raw.toLowerCase());
  if (byName) return byName;
  const prefix = KIT_COMPONENTS.filter((c) => c.id.startsWith(k));
  if (prefix.length === 1) return prefix[0];
  return null;
}

// ---------- свои компоненты и форки (doc.kit) ----------

export interface KitReplace {
  from: string;
  to: string;
}

/** Свой компонент кита или форк встроенного: хранится в документе (doc.kit). */
export interface KitCustom {
  id: string;
  name: string;
  cat: KitCat;
  desc: string;
  aliases?: string[];
  /** id встроенного компонента, от которого сделан форк. */
  base?: string;
  /** Параметры компонента (для форка без своих — параметры базы). */
  params?: KitParam[];
  /** HTML-шаблон: {{key}} — параметр (экранируется), {{{key}}} — без экранирования, {{{html}}} — HTML базы. */
  template?: string;
  /** Замены в готовом HTML (применяются по порядку). */
  replace?: KitReplace[];
  css?: string;
  js?: string;
  createdAt: number;
  updatedAt?: number;
}

export const KIT_OWN_LIMIT = 24;
export const KIT_OWN_SRC_LIMIT = 24000;
const KIT_OWN_LIMIT_MSG = 'Лимит своих компонентов кита: ' + KIT_OWN_LIMIT + '. Удали лишние: kit action=remove id=…';

const KIT_TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

/** Приводит id своего компонента к латинскому слагу: «Моя доска» → moya-doska. */
export function kitSlug(raw: string): string {
  const s = String(raw ?? '').trim().toLowerCase();
  let out = '';
  for (const ch of s) out += KIT_TRANSLIT[ch] ?? ch;
  out = out.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  return out || 'own';
}

function kitText(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map((x) => kitText(x)).join('; ');
  return '';
}

function kitHas(input: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(input ?? {}, key) && input[key] !== undefined && input[key] !== null;
}

/** Список своих компонентов и форков документа. */
export function kitCustoms(doc: Document | null | undefined): KitCustom[] {
  const raw = doc && Array.isArray(doc.kit) ? doc.kit : [];
  return raw.filter((c): c is KitCustom => !!c && typeof c.id === 'string' && typeof c.name === 'string');
}

function kitBaseOf(id?: string): KitComponent | null {
  return id ? KIT_COMPONENTS.find((c) => c.id === id) ?? null : null;
}

function kitApplyTemplate(tpl: string, values: Record<string, string>, baseHtml: string): string {
  let out = String(tpl ?? '');
  out = out.replace(/\{\{\{\s*([\w-]+)\s*\}\}\}/g, (_m, k: string) => (k === 'html' ? baseHtml : String(values[k] ?? '')));
  out = out.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_m, k: string) => esc(String(values[k] ?? '')));
  return out;
}

function kitOwnBuild(c: KitCustom): (o: Record<string, string>, ctx: KitCtx) => string {
  const base = kitBaseOf(c.base);
  return (o, ctx) => {
    let html = base ? base.build(o, ctx) : '';
    if (c.template) html = kitApplyTemplate(c.template, o, html);
    for (const r of c.replace ?? []) {
      if (!r || !r.from) continue;
      html = html.split(r.from).join(r.to ?? '');
    }
    if (!html.trim()) html = '<div class="mk">' + esc(c.name) + '</div>';
    return html;
  };
}

/** Компонент кита из своего/форка для каталога, вставки и превью. */
export function kitOwnComponent(c: KitCustom): KitComponent {
  const base = kitBaseOf(c.base);
  return {
    id: c.id,
    name: c.name,
    cat: c.cat,
    desc: c.desc,
    aliases: c.aliases,
    params: c.params && c.params.length ? c.params : base ? base.params : [],
    own: true,
    base: c.base,
    css: c.css,
    js: c.js,
    build: kitOwnBuild(c)
  };
}

/** Свои компоненты и форки документа как компоненты кита. */
export function kitAllOwn(doc: Document | null | undefined): KitComponent[] {
  return kitCustoms(doc).map(kitOwnComponent);
}

/** Весь кит документа: встроенные компоненты, затем свои и форки. */
export function kitAll(doc: Document | null | undefined): KitComponent[] {
  return [...KIT_COMPONENTS, ...kitAllOwn(doc)];
}

/** Ищет компонент: сначала свои и форки из документа, потом встроенные. */
export function kitFindIn(doc: Document | null | undefined, idOrAlias: string): KitComponent | null {
  const raw = String(idOrAlias ?? '').trim();
  const k = raw.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, '-');
  if (!k) return null;
  const own = kitAllOwn(doc);
  const byId = own.find((c) => c.id === k);
  if (byId) return byId;
  const byAlias = own.find((c) => (c.aliases ?? []).some((a) => a.toLowerCase() === k));
  if (byAlias) return byAlias;
  const byName = own.find((c) => c.name.toLowerCase() === raw.toLowerCase());
  if (byName) return byName;
  const prefix = own.filter((c) => c.id.startsWith(k));
  if (prefix.length === 1) return prefix[0];
  return kitFind(raw);
}

function kitCustomOf(doc: Document, idRaw: string): KitCustom | null {
  const k = String(idRaw ?? '').trim().toLowerCase();
  if (!k) return null;
  return kitCustoms(doc).find((c) => c.id.toLowerCase() === k) ?? null;
}

function kitUniqId(doc: Document, wanted: string): string {
  const base = kitSlug(wanted);
  const taken = new Set<string>();
  for (const c of KIT_COMPONENTS) taken.add(c.id.toLowerCase());
  for (const c of kitCustoms(doc)) {
    taken.add(c.id.toLowerCase());
    for (const a of c.aliases ?? []) taken.add(a.toLowerCase());
  }
  if (!taken.has(base)) return base;
  for (let n = 2; n < 200; n++) {
    const id = base + '-' + n;
    if (!taken.has(id)) return id;
  }
  return base + '-' + Date.now().toString(36);
}

function kitParseAliases(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw.map((x) => kitText(x)) : String(raw).split(/[,;|\n]+/);
  const out: string[] = [];
  for (const x of list) {
    const s = x.trim().toLowerCase().slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 12) break;
  }
  return out.length ? out : undefined;
}

function kitParseCat(raw: unknown): KitCat | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  return KIT_CATS.find((c) => c.id === s || c.name.toLowerCase() === s)?.id ?? null;
}

/** Параметры своего компонента: JSON-массив или строки «ключ | Подпись | значение [| multiline]». */
function kitParseParams(raw: unknown): KitParam[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const out: KitParam[] = [];
  const push = (key: unknown, label: string, def: string, multiline: boolean) => {
    const k = kitText(key).trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    if (!k || out.some((p) => p.key === k)) return;
    const p: KitParam = { key: k, label: String(label || k).trim().slice(0, 80), def: String(def ?? '').slice(0, 400) };
    if (multiline) p.multiline = true;
    out.push(p);
  };
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (it && typeof it === 'object') {
            const o = it as Record<string, unknown>;
            push(o.key, kitText(o.label), kitText(o.def), !!o.multiline);
          }
          if (out.length >= 12) break;
        }
        return out.length ? out : undefined;
      }
    } catch {
      // не JSON — разбираем построчно
    }
  }
  const lines = Array.isArray(raw) ? raw.map((x) => kitText(x)) : String(raw).split(/\r?\n/);
  for (const line of lines) {
    const t = String(line ?? '').trim();
    if (!t || t.indexOf('|') < 0) continue;
    const parts = t.split('|').map((x) => x.trim());
    // значение — всё после второго «|» (внутри могут быть свои «|», напр. ячейки таблиц)
    const def = parts.slice(2).join(' | ');
    const ml = def.includes('\n') || def.includes(';') || def.length > 60;
    push(parts[0], parts[1] || parts[0], def, ml);
    if (out.length >= 12) break;
  }
  return out.length ? out : undefined;
}

/** Замены в HTML: строки «старое => новое» (или JSON-массив [{from,to}]). */
function kitParseReplace(raw: unknown): KitReplace[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const out: KitReplace[] = [];
  const add = (fromRaw: unknown, toRaw: unknown) => {
    const from = kitText(fromRaw);
    if (!from) return;
    out.push({ from, to: kitText(toRaw).replace(/\\n/g, '\n') });
  };
  if (Array.isArray(raw)) {
    for (const it of raw) {
      if (it && typeof it === 'object') {
        const o = it as Record<string, unknown>;
        add(o.from, o.to);
      } else {
        const s = kitText(it);
        const i = s.indexOf('=>');
        if (i > 0) add(s.slice(0, i).trim(), s.slice(i + 2).trim());
      }
    }
    return out;
  }
  const src = String(raw);
  const trimmed = src.trim();
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (it && typeof it === 'object') {
            const o = it as Record<string, unknown>;
            add(o.from, o.to);
          }
        }
        if (out.length) return out;
      }
    } catch {
      // не JSON — построчный разбор
    }
  }
  for (const line of src.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const i = t.indexOf('=>');
    if (i > 0) add(t.slice(0, i).trim(), t.slice(i + 2).trim());
  }
  return out;
}

function kitClip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + ' …(' + s.length + ' симв.)' : s;
}

/** Создаёт форк компонента (встроенного или своего) в doc.kit. */
export function forkKitCustom(doc: Document, input: Record<string, unknown> = {}): { doc: Document; summary: string; id?: string } {
  const srcId = kitText(input.id ?? input.base ?? input.from).trim();
  const src = kitFindIn(doc, srcId);
  if (!src) {
    return { doc, summary: 'Компонент для форка «' + srcId + '» не найден. Каталог: kit action=list.' };
  }
  const customs = kitCustoms(doc);
  if (customs.length >= KIT_OWN_LIMIT) return { doc, summary: KIT_OWN_LIMIT_MSG };
  const srcRaw = kitCustomOf(doc, src.id);
  const wanted = kitText(input.new_id ?? input.newId).trim() || src.id + (srcRaw ? '-copy' : '-fork');
  const nid = kitUniqId(doc, wanted);
  const name = kitText(input.name).trim() || src.name + (srcRaw ? ' (копия)' : ' (форк)');
  const desc = kitText(input.desc).trim() || src.desc;
  const cat = kitParseCat(input.cat) ?? src.cat;
  const now = Date.now();
  const patch: Partial<KitCustom> = { name, desc, cat };
  const aliases = kitParseAliases(input.aliases);
  if (aliases) patch.aliases = aliases;
  const repl = kitParseReplace(input.replace);
  if (repl && repl.length) patch.replace = repl;
  const tpl = kitText(input.template);
  if (tpl.trim()) patch.template = tpl;
  const css = kitText(input.css);
  if (css.trim()) patch.css = css;
  const js = kitText(input.js);
  if (js.trim()) patch.js = js;
  const params = kitParseParams(input.params);
  if (params && params.length) patch.params = params;
  for (const k of ['template', 'css', 'js'] as const) {
    const v = patch[k];
    if (typeof v === 'string' && v.length > KIT_OWN_SRC_LIMIT) {
      return { doc, summary: 'Слишком длинный исходник: template, css и js — до ' + KIT_OWN_SRC_LIMIT + ' симв. каждый.' };
    }
  }
  let c: KitCustom;
  if (srcRaw) {
    c = { ...srcRaw, ...patch, id: nid, createdAt: now, updatedAt: now };
  } else {
    c = { id: nid, name, cat, desc, base: src.id, createdAt: now, updatedAt: now, ...patch };
  }
  const nextDoc: Document = { ...doc, kit: customs.concat(c) };
  const parts = ['Форк «' + c.name + '» (id ' + c.id + ') создан из «' + src.name + '».'];
  if (c.base && !srcRaw) parts.push('Это форк встроенного: в template можно вставить {{{html}}} — готовый HTML базы.');
  if (c.template) parts.push('Свой шаблон задан.');
  if (c.replace && c.replace.length) parts.push('Замен: ' + c.replace.length + '.');
  if (c.css) parts.push('Свои стили подключены.');
  if (c.js) parts.push('Свой скрипт подключён.');
  parts.push(
    'Правка: kit action=update id=' + c.id + ' (name, desc, template, replace, css, js, params); сброс: kit action=reset id=' + c.id + '; вставка: kit action=add id=' + c.id + '.'
  );
  return { doc: nextDoc, summary: parts.join(' '), id: c.id };
}

/** Создаёт свой компонент с нуля (HTML-шаблон + свои css/js) в doc.kit. */
export function createKitCustom(doc: Document, input: Record<string, unknown> = {}): { doc: Document; summary: string; id?: string } {
  const customs = kitCustoms(doc);
  if (customs.length >= KIT_OWN_LIMIT) return { doc, summary: KIT_OWN_LIMIT_MSG };
  const rawId = kitText(input.new_id ?? input.newId ?? input.id).trim();
  const name = kitText(input.name).trim();
  const template = kitText(input.template);
  if (!name) return { doc, summary: 'create: нужно name — название своего компонента.' };
  if (!template.trim()) {
    return {
      doc,
      summary: 'create: нужен template — HTML-шаблон компонента с классами mk (например, <div class="mk mk-own">…</div>) и {{ключ}} для параметров.'
    };
  }
  if (template.length > KIT_OWN_SRC_LIMIT) return { doc, summary: 'create: template длиннее ' + KIT_OWN_SRC_LIMIT + ' симв.' };
  const cat = kitParseCat(input.cat) ?? 'blocks';
  const desc = kitText(input.desc).trim() || name;
  const nid = kitUniqId(doc, rawId || name);
  const css = kitText(input.css);
  const js = kitText(input.js);
  if (css.length > KIT_OWN_SRC_LIMIT || js.length > KIT_OWN_SRC_LIMIT) {
    return { doc, summary: 'create: css и js — до ' + KIT_OWN_SRC_LIMIT + ' симв. каждый.' };
  }
  const c: KitCustom = { id: nid, name, cat, desc, template, createdAt: Date.now(), updatedAt: Date.now() };
  const aliases = kitParseAliases(input.aliases);
  if (aliases) c.aliases = aliases;
  const params = kitParseParams(input.params);
  if (params && params.length) c.params = params;
  const repl = kitParseReplace(input.replace);
  if (repl && repl.length) c.replace = repl;
  if (css.trim()) c.css = css;
  if (js.trim()) c.js = js;
  const nextDoc: Document = { ...doc, kit: customs.concat(c) };
  const parts = ['Свой компонент «' + c.name + '» (id ' + c.id + ', категория ' + c.cat + ') создан и добавлен в кит.'];
  parts.push('Параметры: ' + (c.params && c.params.length ? c.params.map((p) => p.key).join(', ') : 'нет') + '.');
  parts.push(
    'Вставка: kit action=add id=' + c.id + ' key="…"; правка: kit action=update id=' + c.id + ' (template, css, js, replace, params); удалить: kit action=remove id=' + c.id + '.'
  );
  return { doc: nextDoc, summary: parts.join(' '), id: c.id };
}

/** Сбрасывает форк к базовому компоненту (очищает шаблон, замены, стили и скрипт). */
export function resetKitCustom(doc: Document, input: Record<string, unknown> = {}): { doc: Document; summary: string } {
  const raw = kitCustomOf(doc, kitText(input.id));
  if (!raw) return { doc, summary: 'Свой компонент «' + kitText(input.id) + '» не найден — сбрасывать нечего.' };
  const base = kitBaseOf(raw.base);
  if (!base) {
    return {
      doc,
      summary: '«' + raw.name + '» — самостоятельный свой компонент, а не форк: сбрасывать нечего. Правь через kit action=update id=' + raw.id + '.'
    };
  }
  const c: KitCustom = {
    id: raw.id,
    name: base.name + ' (форк)',
    cat: base.cat,
    desc: base.desc,
    base: base.id,
    createdAt: raw.createdAt,
    updatedAt: Date.now()
  };
  if (raw.aliases) c.aliases = raw.aliases;
  const next = kitCustoms(doc).map((x) => (x.id === raw.id ? c : x));
  return {
    doc: { ...doc, kit: next },
    summary: 'Форк «' + c.name + '» (id ' + c.id + ') сброшен к базовому «' + base.name + '»: шаблон, замены, стили и скрипт очищены.'
  };
}

/** Правит свой компонент или форк: name, desc, cat, aliases, params, template, replace, css, js; reset=1 — сброс форка. */
export function updateKitCustom(doc: Document, input: Record<string, unknown> = {}): { doc: Document; summary: string } {
  const idRaw = kitText(input.id);
  const raw = kitCustomOf(doc, idRaw);
  if (!raw) {
    const builtin = kitFind(idRaw);
    if (builtin) {
      return {
        doc,
        summary: '«' + builtin.name + '» — встроенный компонент, его менять нельзя. Сделай форк: kit action=fork id=' + builtin.id + ' (и правь форк через update).'
      };
    }
    return { doc, summary: 'Свой компонент «' + idRaw + '» не найден. Свои и форки: kit action=list.' };
  }
  const resetRaw = kitText(input.reset).trim();
  if (resetRaw && !/^(0|нет|false|no|off)$/i.test(resetRaw)) return resetKitCustom(doc, { id: raw.id });
  const c: KitCustom = { ...raw };
  const changed: string[] = [];
  if (kitHas(input, 'name') && kitText(input.name).trim()) {
    c.name = kitText(input.name).trim().slice(0, 80);
    changed.push('name');
  }
  if (kitHas(input, 'desc')) {
    c.desc = kitText(input.desc).trim().slice(0, 400) || c.name;
    changed.push('desc');
  }
  const cat = kitParseCat(input.cat);
  if (cat && cat !== c.cat) {
    c.cat = cat;
    changed.push('cat');
  }
  const aliases = kitParseAliases(input.aliases);
  if (aliases) {
    c.aliases = aliases;
    changed.push('aliases');
  }
  if (kitHas(input, 'params')) {
    const ps = kitParseParams(input.params);
    if (ps && ps.length) c.params = ps;
    else if (c.params) delete c.params;
    changed.push('params');
  }
  for (const k of ['template', 'css', 'js'] as const) {
    if (!kitHas(input, k)) continue;
    const v = kitText(input[k]);
    if (v.trim()) {
      if (v.length > KIT_OWN_SRC_LIMIT) return { doc, summary: k + ' длиннее ' + KIT_OWN_SRC_LIMIT + ' симв.' };
      c[k] = v;
    } else if (c[k] !== undefined) {
      delete c[k];
    }
    changed.push(k);
  }
  if (kitHas(input, 'replace')) {
    const repl = kitParseReplace(input.replace);
    if (repl && repl.length) c.replace = repl;
    else if (c.replace) delete c.replace;
    changed.push('replace');
  }
  if (!changed.length) {
    return { doc, summary: 'Нечего менять: передай name, desc, cat, aliases, template, replace, css, js, params или reset=1. Правка своего компонента: kit action=update id=' + raw.id + '.' };
  }
  c.updatedAt = Date.now();
  const next = kitCustoms(doc).map((x) => (x.id === raw.id ? c : x));
  return {
    doc: { ...doc, kit: next },
    summary: 'Свой компонент «' + c.name + '» (id ' + c.id + ') обновлён: ' + changed.join(', ') + '. Новые вставки — kit action=add id=' + c.id + '; стили и скрипт уже вставленного обновятся при повторной вставке.'
  };
}

/** Удаляет свой компонент или форк из кита (встроенные не удаляются). */
export function removeKitCustom(doc: Document, idRaw: string): { doc: Document; summary: string; removed: boolean } {
  const raw = kitCustomOf(doc, idRaw);
  if (!raw) {
    const builtin = kitFind(idRaw);
    return {
      doc,
      summary: builtin
        ? '«' + builtin.name + '» — встроенный компонент, удалить его нельзя (можно сделать форк: kit action=fork id=' + builtin.id + ').'
        : 'Свой компонент «' + idRaw + '» не найден.',
      removed: false
    };
  }
  const next = kitCustoms(doc).filter((c) => c.id !== raw.id);
  const nextDoc: Document = { ...doc };
  if (next.length) nextDoc.kit = next;
  else delete nextDoc.kit;
  return { doc: nextDoc, summary: '«' + raw.name + '» (id ' + raw.id + ') удалён из кита. Уже вставленные в листы фрагменты остались на месте.', removed: true };
}

/** Значения параметров компонента: умолчания + переданные (пустые строки пропускаются). */
export function kitResolve(comp: KitComponent, input: Record<string, unknown> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of comp.params) out[p.key] = p.def;
  for (const k of Object.keys(input ?? {})) {
    const v = input[k];
    if (v === undefined || v === null) continue;
    const s =
      typeof v === 'string'
        ? v
        : typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : Array.isArray(v)
            ? v.join('; ')
            : '';
    if (!s.trim()) continue;
    out[k] = s;
  }
  return out;
}

/**
 * Обновляет сквозную навигацию по смысловым блокам и ссылки «Далее»:
 * блоки идут в том порядке, в каком стоят в HTML. Навигация ставится перед первым блоком.
 */
export function syncKitNav(html: string): string {
  const src0 = String(html ?? '').replace(/<nav\b[^>]*class="[^"]*\bmk-snav\b[^"]*"[^>]*>[\s\S]*?<\/nav>[ \t]*\n?/, '');
  const blocks: { start: number; end: number; id: string; label: string }[] = [];
  const openRe = /<section\b[^>]*class="[^"]*\bmk-block\b[^"]*"[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(src0))) {
    const tag = m[0];
    const id = /\sid="([^"]+)"/.exec(tag)?.[1] ?? '';
    const start = m.index;
    const close = src0.indexOf('</section>', openRe.lastIndex);
    if (!id || close < 0) continue;
    const end = close + '</section>'.length;
    const seg = src0.slice(start, end);
    const label =
      /<span\b[^>]*class="mk-block-label"[^>]*>([\s\S]*?)<\/span>/.exec(seg)?.[1]?.trim() ||
      /data-snav="([^"]*)"/.exec(tag)?.[1] ||
      'Блок';
    blocks.push({ start, end, id, label });
    openRe.lastIndex = end;
  }
  if (!blocks.length) return src0;
  const nav =
    '<nav class="mk mk-snav" aria-label="Разделы">' +
    blocks
      .map(
        (b, i) =>
          '<a class="mk-snav-item" href="#' + b.id + '"><span class="mk-snav-n">' + (i + 1) + '</span>' + b.label + '</a>'
      )
      .join('') +
    '</nav>';
  const out: string[] = [];
  let pos = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const between = src0.slice(pos, b.start);
    if (i === 0) {
      out.push(between);
      out.push(nav + '\n');
    } else {
      out.push(between);
    }
    let seg = src0.slice(b.start, b.end);
    seg = seg.replace(/<a\b[^>]*data-mk-auto="next"[^>]*>[\s\S]*?<\/a>[ \t]*\n?/g, '');
    seg = seg.replace(/(<span class="mk-block-num">)\d+(<\/span>)/, '$1' + (i + 1) + '$2');
    const next = blocks[i + 1];
    if (next) {
      const link = '<a class="mk-block-next" data-mk-auto="next" href="#' + next.id + '">Далее: ' + next.label + ' →</a>';
      if (/<div class="mk-block-links">[\s\S]*?<\/div>/.test(seg)) {
        seg = seg.replace(
          /<div class="mk-block-links">([\s\S]*?)<\/div>/,
          (_all, inner: string) => '<div class="mk-block-links">' + inner + link + '</div>'
        );
      } else {
        seg = seg.replace(/<\/section>\s*$/, '<div class="mk-block-links">' + link + '</div></section>');
      }
    }
    out.push(seg);
    pos = b.end;
  }
  out.push(src0.slice(pos));
  return out.join('');
}

/** Навигация смысловых блоков не должна оказаться внутри обёртки фона .mk-bg. */
function kitLiftNav(html: string): string {
  return html.replace(
    /(<div [^>]*class="mk-bg[^"]*"[^>]*>(?:<div class="mk-bg-layer"[^>]*>(?:[\s\S]*?<\/video>)?<\/div>)?)\s*(<nav class="mk mk-snav"[\s\S]*?<\/nav>)/g,
    '$2\n$1'
  );
}

export interface KitInsert {
  doc: Document;
  changed: boolean;
  sheetId: string;
  sheetName: string;
  created: boolean;
  componentId: string;
  summary: string;
}

function uniqueSheetName(doc: Document, base: string): string {
  const names = new Set(listSheets(doc).map((s) => s.name.trim().toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let n = 2; n < 200; n++) {
    const name = base + ' ' + n;
    if (!names.has(name.toLowerCase())) return name;
  }
  return base + ' ' + Date.now();
}

function nextKitNum(html: string): number {
  let max = 0;
  const re = /data-mk-id="(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) max = Math.max(max, Number(m[1]));
  return max + 1;
}

/**
 * Добавляет компонент в кодовый лист (по умолчанию — в активный).
 * Если активный лист — блоки с узлами, создаётся новый кодовый лист «Компоненты».
 */
function kitEscapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Кладёт или обновляет управляемый блок своего компонента в CSS/JS листа. */
function kitPutOwnBlock(src: string, id: string, kind: 'css' | 'js', bodyRaw: string | undefined): string {
  const body = String(bodyRaw ?? '').trim();
  const mark = (end: boolean) => '/* ' + (end ? '/' : '') + 'mk-kit:own:' + id + ' ' + kind + ' */';
  const re = new RegExp(kitEscapeRe(mark(false)) + '[\\s\\S]*?' + kitEscapeRe(mark(true)));
  const has = re.test(src);
  if (!body) return has ? src.replace(re, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '') : src;
  const block = mark(false) + '\n' + body + '\n' + mark(true);
  if (has) return src.replace(re, block);
  return (src ? src.replace(/\s+$/, '') + '\n' : '') + block;
}

/** Подставляет фото из стока в фон и постер фона. */
function kitMediaInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(input ?? {}) };
  const bi = String(out.bg_image ?? '').trim();
  if (bi) out.bg_image = mediaSrc(bi, 'interior');
  const bp = String(out.bg_poster ?? '').trim();
  if (bp) out.bg_poster = mediaSrc(bp, 'interior');
  return out;
}

/** Собирает HTML компонента с дизайн-кодом (CSS-переменные) и фоном за блоком. */
function kitStyledBuild(
  comp: KitComponent,
  o: Record<string, string>,
  ctx: KitCtx,
  input: Record<string, unknown>
): string {
  let html = comp.build(o, ctx);
  const design = kitDesignCss(kitDesignOf(input ?? {}));
  if (design) html = kitAddRootStyle(html, design);
  const bg = kitBgOf(kitMediaInput(input ?? {}));
  if (kitBgOn(bg)) html = kitApplyBg(html, bg);
  return html;
}

/** Ссылка на фото кита: имя стока, /photos/…, http(s), data:image, blob. */
export function kitMediaSrc(raw: string, fallback = 'interior'): string {
  return mediaSrc(raw, fallback);
}

export function addKitComponent(
  doc: Document,
  idOrAlias: string,
  input: Record<string, unknown> = {},
  sheetId?: string
): KitInsert {
  const comp = kitFindIn(doc, idOrAlias);
  if (!comp) {
    return {
      doc,
      changed: false,
      sheetId: sheetId ?? '',
      sheetName: '',
      created: false,
      componentId: String(idOrAlias ?? ''),
      summary:
        'Компонент «' + String(idOrAlias ?? '') + '» не найден. Каталог: kit action=list (блоки, графики, таблицы, интерактив, CRM, базы данных, медиа и фото; плюс свои и форки).'
    };
  }
  let base = ensureSheets(doc);
  const sheets0 = listSheets(base);
  const wanted = sheetId ? String(sheetId).trim() : '';
  let target =
    (wanted
      ? sheets0.find((s) => s.id.toLowerCase() === wanted.toLowerCase()) ??
        sheets0.find((s) => s.name.trim().toLowerCase() === wanted.toLowerCase())
      : activeSheetOf(base)) ??
    activeSheetOf(base) ??
    sheets0[0];
  let created = false;
  // активный лист — блоки с содержимым: не трогаем его, заводим отдельный кодовый лист
  if (!wanted && target && !sheetCode(base, target.id) && target.nodes.length > 0) {
    base = addSheet(base, uniqueSheetName(base, 'Компоненты'));
    created = true;
    target = activeSheetOf(base) ?? listSheets(base)[listSheets(base).length - 1];
  }
  const sid = target?.id ?? base.activeSheetId ?? 'sheet_1';
  const cur = sheetCode(base, sid) ?? emptyCode();
  const o = kitResolve(comp, input);
  const num = nextKitNum(cur.html);
  const uid = 'k' + num;
  const boxW = kitWidthValue(input.width ?? input.container);
  const snippet = kitApplyWidth(
    kitStyledBuild(comp, o, { uid, html: cur.html }, input).replace(/^(<[a-z][a-z0-9-]*\b)/, '$1 data-mk-id="' + num + '"'),
    boxW
  );
  let html = cur.html ? cur.html.replace(/\s+$/, '') + '\n' + snippet : snippet;
  html = kitLiftNav(syncKitNav(html));
  let css = cur.css;
  if (!css.includes(KIT_CSS_MARK)) css = KIT_CSS + (css ? '\n' + css : '');
  let js = cur.js;
  if (!js.includes(KIT_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_JS;
  if (comp.cat === 'crm') {
    if (!css.includes(KIT_CRM_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_CRM_CSS;
    if (!js.includes(KIT_CRM_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_CRM_JS;
  }
  if (comp.cat === 'db') {
    if (!css.includes(KIT_DB_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_DB_CSS;
    if (!js.includes(KIT_DB_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_DB_JS;
  }
  if (comp.cat === 'media') {
    if (!css.includes(KIT_MEDIA_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_MEDIA_CSS;
    if (!js.includes(KIT_MEDIA_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_MEDIA_JS;
  }
  if (comp.cat === 'inputs') {
    if (!css.includes(KIT_INPUTS_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_INPUTS_CSS;
    if (!js.includes(KIT_INPUTS_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_INPUTS_JS;
  }
  if (comp.cat === 'popups') {
    if (!css.includes(KIT_POPUPS_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_POPUPS_CSS;
    if (!js.includes(KIT_POPUPS_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_POPUPS_JS;
  }
  if (comp.cat === 'nav') {
    if (!css.includes(KIT_NAV_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_NAV_CSS;
    if (!js.includes(KIT_NAV_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_NAV_JS;
  }
  if (comp.cat === 'text') {
    if (!css.includes(KIT_TEXT_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_TEXT_CSS;
    if (!js.includes(KIT_TEXT_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_TEXT_JS;
  }
  if (comp.cat === 'shaders') {
    if (!css.includes(KIT_SHADERS_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_SHADERS_CSS;
    if (!js.includes(KIT_SHADERS_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_SHADERS_JS;
  }
  if (comp.cat === 'sheets') {
    if (!css.includes(KIT_SHEETS_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_SHEETS_CSS;
    if (!js.includes(KIT_SHEETS_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_SHEETS_JS;
  }
  if (comp.cat === 'video') {
    if (!css.includes(KIT_VIDEO_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_VIDEO_CSS;
    if (!js.includes(KIT_VIDEO_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_VIDEO_JS;
  }
  if (comp.cat === 'footer') {
    if (!css.includes(KIT_FOOTER_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_FOOTER_CSS;
    if (!js.includes(KIT_FOOTER_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_FOOTER_JS;
  }
  if (comp.cat === 'xr') {
    if (!css.includes(KIT_XR_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_XR_CSS;
    if (!js.includes(KIT_XR_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_XR_JS;
  }
  if (comp.cat === 'scroll') {
    if (!css.includes(KIT_SCROLL_CSS_MARK)) css = (css ? css.replace(/\s+$/, '') + '\n' : '') + KIT_SCROLL_CSS;
    if (!js.includes(KIT_SCROLL_JS_MARK)) js = (js ? js.replace(/\s+$/, '') + '\n' : '') + KIT_SCROLL_JS;
  }
  if (comp.own) {
    css = kitPutOwnBlock(css, comp.id, 'css', comp.css);
    js = kitPutOwnBlock(js, comp.id, 'js', comp.js);
  }
  if (html.length > CODE_LIMITS.html || css.length > CODE_LIMITS.css || js.length > CODE_LIMITS.js) {
    return {
      doc,
      changed: false,
      sheetId: sid,
      sheetName: target?.name ?? '',
      created: false,
      componentId: comp.id,
      summary:
        'Не поместилось: лимит исходника листа (' +
        CODE_LIMITS.html +
        ' симв. HTML, ' +
        CODE_LIMITS.css +
        ' CSS, ' +
        CODE_LIMITS.js +
        ' JS). Сократи существующий код или добавь компонент на новый лист.'
    };
  }
  const nextCode: SheetCode = normalizeCode({ html, css, js });
  const nextDoc = setSheetCode(base, nextCode, sid);
  const sheetName = listSheets(nextDoc).find((s) => s.id === sid)?.name ?? '';
  const parts: string[] = [];
  const ownTag = comp.own ? ' (свой' + (comp.base ? ', форк ' + comp.base : '') + ')' : '';
  parts.push(
    '«' + comp.name + '»' + ownTag + ' добавлен' + (created ? ' на новый лист «' + sheetName + '»' : ' в лист «' + sheetName + '»') + '.'
  );
  if (comp.cat === 'blocks') {
    const count = (html.match(/class="mk mk-block"/g) ?? []).length;
    if (count) parts.push('Смысловых блоков на листе: ' + count + '; навигация по разделам и ссылка «Далее» обновлены.');
  }
  if (boxW) parts.push('Ширина контейнера: ' + boxW + ' px (блок по центру, содержимое адаптируется под неё).');
  const libName = (({ crm: 'mk-crm', db: 'mk-db', media: 'mk-media', video: 'mk-video', footer: 'mk-footer', xr: 'mk-xr', scroll: 'mk-scroll', inputs: 'mk-inputs', popups: 'mk-popups', nav: 'mk-nav', text: 'mk-text', shaders: 'mk-shaders', sheets: 'mk-sheets' } as Record<string, string>)[comp.cat] ?? '');
  parts.push('Стили и скрипты библиотеки подключены (mk-kit' + (libName ? ', ' + libName : '') + '). Тексты правь через code patch или добавляй ещё: kit action=add.');
  const dLabel = kitDesignLabel(kitDesignOf(input ?? {}));
  if (dLabel) parts.push('Дизайн-код: ' + dLabel + '.');
  const bgUsed = kitBgOf(kitMediaInput(input ?? {}));
  if (kitBgOn(bgUsed)) parts.push('Фон за блоком: ' + kitBgLabel(bgUsed) + (bgUsed.clear ? ', блок прозрачный' : '') + '.');
  if (comp.own) {
    if (comp.css || comp.js) parts.push('Свои стили и скрипт компонента подключены.');
    parts.push('Это свой компонент' + (comp.base ? ' (форк ' + comp.base + ')' : '') + ': правки — kit action=update id=' + comp.id + '.');
  }
  return { doc: nextDoc, changed: true, sheetId: sid, sheetName, created, componentId: comp.id, summary: parts.join(' ') };
}

function kitCatalog(doc: Document, query: string, cat: KitCat | null): string {
  const all = kitAll(doc);
  const ownN = all.filter((c) => c.own).length;
  const list = all.filter((c) => {
    if (cat && c.cat !== cat) return false;
    if (!query) return true;
    const hay = (c.id + ' ' + c.name + ' ' + c.desc + ' ' + (c.aliases ?? []).join(' ') + ' ' + c.cat).toLowerCase();
    return query.split(/\s+/).every((w) => hay.includes(w));
  });
  if (!list.length) return 'Компонентов по запросу не нашлось. kit action=list — весь каталог.';
  const head =
    'Компоненты макета (' + list.length + '). Категории: ' + KIT_CATS.map((c) => c.id + ' — ' + c.name).join(', ') + '.' +
    (ownN ? ' Своих и форков в документе: ' + ownN + '.' : '');
  const body = KIT_CATS.map((c) => {
    const items = list.filter((x) => x.cat === c.id);
    if (!items.length) return '';
    return (
      '[' + c.id + '] ' + c.name + ':\n' +
      items
        .map(
          (x) =>
            '- ' + x.id + ' — ' + x.name + ': ' + x.desc +
            ' Параметры: ' + (x.params.length ? x.params.map((p) => p.key).join(', ') : 'нет') + '.' +
            (x.own ? ' Свой' + (x.base ? ', форк ' + x.base : '') + '.' : '')
        )
        .join('\n')
    );
  })
    .filter(Boolean)
    .join('\n');
  return (
    head + '\n' + body +
    '\nДобавить в активный кодовый лист: kit action=add id=… (свои данные передавай параметрами). Параметры и пример: kit action=info id=….' +
    '\nСвой компонент: kit action=create (name, cat, desc, params, template, css, js); форк встроенного: kit action=fork id=… (replace, template, css, js); правка: kit action=update id=…; сброс форка: kit action=reset id=…; удалить свой: kit action=remove id=….'
  );
}

function kitInfo(comp: KitComponent, raw?: KitCustom | null): string {
  const catName = KIT_CATS.find((c) => c.id === comp.cat)?.name ?? '';
  const lines: string[] = [
    'Компонент «' + comp.name + '» (id ' + comp.id + '), категория [' + comp.cat + '] ' + catName +
      (comp.own ? ' — свой' + (comp.base ? ' (форк «' + (kitBaseOf(comp.base)?.name ?? comp.base) + '»)' : '') : '') + '.',
    comp.desc,
    'Параметры:',
    ...(comp.params.length
      ? comp.params.map(
          (p) =>
            '- ' + p.key + ' — ' + p.label + (p.multiline ? ' (можно несколько строк)' : '') +
            (p.def ? '; по умолчанию: «' + p.def.replace(/\s+/g, ' ').slice(0, 140) + '»' : '') + '.'
        )
      : ['- нет (шаблон без параметров).']),
    '- width — ширина контейнера, px от 200 до 1600 (необязательно; без неё блок занимает всю ширину вёрстки и адаптируется под неё).',
    'Пример: kit action=add id=' + comp.id + ' ' + comp.params.map((p) => p.key + '="…"').join(' ') + ' width=«необязательно»'
  ];
  if (comp.own && raw) {
    lines.push(
      'Свой компонент' + (raw.base ? ' — форк встроенного «' + raw.base + '» (его HTML подставляется в {{{html}}})' : '') + '. ' +
        'Правка: kit action=update id=' + raw.id + ' (name, desc, cat, params, template, replace, css, js); сброс: kit action=reset id=' + raw.id + '; удалить: kit action=remove id=' + raw.id + '.'
    );
    if (raw.replace && raw.replace.length) {
      lines.push('Замены (replace, строки «старое => новое»):');
      for (const r of raw.replace) lines.push('  ' + r.from + ' => ' + r.to.replace(/\n/g, '\\n'));
    } else {
      lines.push('Замены (replace): нет.');
    }
    if (raw.template) lines.push('template:\n' + kitClip(raw.template, 2400));
    if (raw.css) lines.push('css:\n' + kitClip(raw.css, 2400));
    if (raw.js) lines.push('js:\n' + kitClip(raw.js, 2400));
  }
  return lines.join('\n');
}

/** Инструмент kit: каталог, параметры, вставка в лист, свои компоненты и форки. */
export function kitAction(doc: Document, action: string, input: Record<string, unknown> = {}): { doc: Document; summary: string } {
  const act = String(action ?? '').trim().toLowerCase() || 'list';
  const query = String(input.query ?? input.q ?? '').trim().toLowerCase();
  const catRaw = String(input.cat ?? input.category ?? '').trim().toLowerCase();
  const cat = KIT_CATS.find((c) => c.id === catRaw || c.name.toLowerCase() === catRaw)?.id ?? null;
  if (act === 'list' || act === 'search') {
    return { doc, summary: kitCatalog(doc, query, cat) };
  }
  if (act === 'info' || act === 'get') {
    const comp = kitFindIn(doc, kitText(input.id));
    if (!comp) return { doc, summary: 'Компонент «' + kitText(input.id) + '» не найден. Каталог: kit action=list.' };
    return { doc, summary: kitInfo(comp, comp.own ? kitCustomOf(doc, comp.id) : null) };
  }
  if (act === 'add' || act === 'insert') {
    const r = addKitComponent(doc, kitText(input.id), input, input.sheet ? kitText(input.sheet) : undefined);
    return { doc: r.doc, summary: r.summary };
  }
  if (act === 'fork') {
    const r = forkKitCustom(doc, input);
    return { doc: r.doc, summary: r.summary };
  }
  if (act === 'create') {
    const r = createKitCustom(doc, input);
    return { doc: r.doc, summary: r.summary };
  }
  if (act === 'update') {
    return updateKitCustom(doc, input);
  }
  if (act === 'reset') {
    return resetKitCustom(doc, input);
  }
  if (act === 'remove' || act === 'delete' || act === 'del') {
    const r = removeKitCustom(doc, kitText(input.id));
    return { doc: r.doc, summary: r.summary };
  }
  return {
    doc,
    summary:
      'kit: действия list (каталог), info (параметры и пример), add (добавить в кодовый лист), create (свой компонент: name, cat, desc, params, template, css, js), fork (форк встроенного или своего: id, new_id, name, replace, template, css, js), update (правка своего: id + поля), reset (сброс форка: id), remove (удалить свой: id).'
  };
}

/** Короткая подсказка агенту: что умеет kit и как вызывать. */
export function kitDigest(): string {
  const ids = KIT_COMPONENTS.map((c) => c.id + ' (' + c.name + ')').join(', ');
  return (
    '\n\nКомпоненты макета — инструмент kit: смысловые блоки со связями, графики, таблицы, интерактив, CRM, базы данных, медиа с настоящими фото, поля ввода с подстановкой значений и попапы со шторками для кодового листа. ' +
    'Стили и скрипты библиотек (mk-kit, mk-media, mk-video, mk-xr, mk-scroll, mk-footer, mk-inputs, mk-popups, mk-crm, mk-db и др.) подключаются сами при первом добавлении. ' +
    'Оформление: design_* (→ --mk-*) и фон bg_* (color|gradient|image|pattern|video); фото — ссылкой, стоком или data:image. ' +
    'Видео video-*, подвалы footer-*, 3D/AR model3d-*/ar-*, прокрутка scroll-* — параметры в kit action=info. ' +
    'Порядок: kit action=list (cat: blocks|charts|tables|interactive|crm|db|media|video|xr|scroll|footer|inputs|popups|nav|text|shaders|sheets, query) → kit action=info id=… (параметры и пример) → kit action=add id=… (свои тексты и данные: title, label, text, items, labels, values, columns, rows, nodes, edges, button, fields…). ' +
    'Блоки (block) сами получают общую навигацию по разделам и ссылку «Далее»; карта связей (map) — узлы и стрелки: nodes="А, Б, В", edges="А>Б, Б>В". ' +
    'CRM: crm-dashboard (метрики: items="Значение | Подпись | Изменение; …"), crm-funnel (воронка: items="Этап | Число; …"), crm-kanban (доска сделок: columns="Новые, В работе, …", items="Этап | Клиент | Сумма | Менеджер; …", карточки перетаскиваются), crm-leads (таблица лидов: колонка «Статус» даёт бейджи и фильтр), crm-client (карточка клиента: name, sub, stage, metrics, items, tags). ' +
    'Базы данных: db-table (таблица-база: columns, rows, key — поиск, сортировка, добавление/правка/удаление записей, хранение в localStorage), db-contacts (база клиентов: items=\"Имя | Подпись | Контакт | Сегмент; …\", поиск и фильтр), db-catalog (база товаров: items=\"Название | Категория | Цена | Остаток; …\", фильтр и сортировка по цене), db-log (журнал: items=\"Время | Событие | Уровень; …\"), db-schema (схема БД: tables=\"users: id PK int, …\"). ' +
    'Медиа и фото (настоящие картинки: в параметрах — имя стока (arch, camera, city, code, coffee, food, headphones, interior, interior2, landscape, mountains, nature, portrait, portrait2, product, tech), путь /photos/…, ссылка https://… или data:image/…): media-hero (хиро: badge, title, text, button, href, image, style split|bg), media-gallery (галерея: items="фото | подпись; …", cols; клик открывает просмотр со стрелками и Esc), media-shots (скриншоты: items="фото | подпись; …", frame browser|phone|none, url), media-cards (карточки с фото: items="фото | Заголовок | Текст; …", cols), media-compare (до и после: before, after, beforeLabel, afterLabel, pos). ' +
    'Поля и ввод: in-form (поля с проверкой: fields=\"Имя: text; Почта: email; Телефон: tel; Пароль: password; Комментарий: textarea\" — маска +375, проверка, очистка, глазок, счётчик), in-select (список: options=\"значение | Подпись; …\", label, tpl с {value},{key}), in-choice (switch|check|radio: items=\"Подпись | 1; …\", tpl {values},{count}), in-stepper (счётчик: label, price, cur, min, max, step, qty, tpl {qty},{price},{total},{cur}), in-merge (подстановка: fields=\"ключ | Подпись | значение; …\", tpl с {ключ}, копирование). ' +
    'Попапы и шторки: pop-over (button, title, text, place), pop-menu (items через ;, «!» — опасный, tpl с {item}, place), pop-tip (label, text, place), pop-toast (ok, err, info, place br|bc, time), pop-sheet (title, sub, text, items, button, ok, done). ' +
    'Навигация: nav-bar (навбар: brand, items=\"Название | ссылка; …\", button, href, style light|dark|glass, sticky), sidebar (сайдбар: title, sub, items=\"Название | ссылка | счётчик; …\", foot, style, toggle), menu-bar (меню-бар: items, tpl, style), menu-context (контекстное меню по правому клику: title, label, text, items с «!», tpl), search (поиск по странице: title, sub, placeholder, items=\"Название | Описание | Категория; …\", empty, hotkey), search-cmd (командная палитра Ctrl+K: title, sub, placeholder, button, items=\"Название | Описание | действие; …\", empty). ' +
    'Текстовые блоки: text-block (label, title, lead, text — абзацы через пустую строку, list, button, href, align left|center), text-cols (title, sub, items=\"Заголовок | Текст; …\", cols 1–4), text-quote (text, author, role, style light|accent), text-list (чеклист: title, sub, items=\"Текст | подпись; …\", «!» — крестик, cols 1|2), text-callout (kind info|ok|warn|accent, title, text, button, href). ' +
    'Шейдеры (живой WebGL-фон с запасным CSS-градиентом): shader-hero (kind aurora|mesh|waves|grid|plasma|spotlight|liquid, colors — три hex через запятую, speed, grain, interactive, height, badge, title, text, button, href, theme dark|light, align), shader-card (то же + items=\"Значение | Подпись; …\"), shader-band (kind, colors, speed, grain, height, title, text, theme). ' +
    'Боттом-щиты (управляемые, кастомизация: theme light|dark, accent — hex, radius 0–36, size sm|md|lg|full, place bottom|center, blur 1/0, grab 1/0): sheet-call (кнопка вызова: title, sub, text, button, target — id или пусто/первый щит, style accent|ghost|dark), sheet-form (title, sub, text, fields=\"Имя: text; Телефон: tel; Комментарий: textarea\", button, ok, done), sheet-menu (title, sub, text, items=\"Название | Описание; …\", «!» — опасный, button, cancel, tpl), sheet-confirm (title, sub, text, button, ok, no, done, danger 1/0), sheet-info (title, sub, text, items, button, ok), sheet-gallery (title, sub, text, items=\"фото | подпись; …\", button, ok). ' +
    'Вызов щитов из кода: window.MKSheets.open(id), close(id), closeAll(), toggle(id), isOpen(id), list(), set(id, {accent, radius, theme, place, w, max, blur, grab, title, text}), refresh(); кнопки и ссылки с data-mk-sh-call=\"id\" (или \"*\" — первый щит), закрытие — data-mk-sh-close, события mk-sheet:open|close|submit|pick|confirm. ' +
    'Кит можно менять: kit action=fork id=<встроенный или свой> (new_id, name, desc, replace="старое => новое" построчно, template, css, js) — форк; kit action=create (id, name, cat, desc, params="ключ | Подпись | значение", template, css, js) — свой компонент с нуля; kit action=update id=… (name, desc, cat, params, template, replace, css, js) — правка своего или форка; kit action=reset id=… — сброс форка к базе; kit action=remove id=… — удалить свой. ' +
    'В template: {{ключ}} — значение параметра (экранируется), {{{html}}} — готовый HTML базового компонента форка. Свои компоненты и форки хранятся в документе (doc.kit) и видны в окне «Компоненты макета». ' +
    'Любому компоненту можно задать ширину контейнера: kit action=add id=… width=480 (px, 200–1600) — блок ограничится этой шириной и отцентрируется, а содержимое (сетки, шрифты, отступы) адаптируется под неё; без width блок занимает всю ширину вёрстки. ' +
    'После add правь тексты через code patch или добавляй ещё компоненты; результат смотри в браузере. ' +
    'Компоненты: ' + ids + '.'
  );
}

/** Ширина контейнера компонента: пусто/auto — вся ширина вёрстки; число 200–1600 (px) — ограничить и отцентрировать. */
export function kitWidthValue(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === 'auto' || s === 'авто' || s === '100%' || s === '0') return null;
  const m = /^(\d{2,4})(?:px)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 200 && n <= 1600 ? n : null;
}

/** Ограничивает корневой тег компонента шириной контейнера (max-width + авто-поля). */
export function kitApplyWidth(html: string, raw: unknown): string {
  const w = kitWidthValue(raw);
  if (!w) return html;
  const style = 'max-width:' + w + 'px;margin-left:auto;margin-right:auto';
  return html.replace(/^<([a-z][a-z0-9-]*)([^>]*?)(\/?)>/, (m, tag, attrs, self) => {
    if (/\bstyle="/.test(attrs)) {
      return '<' + tag + attrs.replace(/\bstyle="([^"]*)"/, (x: string, prev: string) => 'style="' + prev.replace(/;\s*$/, '') + ';' + style + '"') + self + '>';
    }
    return '<' + tag + attrs + ' style="' + style + '"' + self + '>';
  });
}

/** Небольшая страница-превью компонента (для окна «Компоненты макета»). */
export function kitPreviewDoc(idOrAlias: string, input: Record<string, unknown> = {}, width = 320, doc?: Document | null): string {
  const comp = kitFindIn(doc, idOrAlias);
  if (!comp) return codeDocument(emptyCode(), { title: 'Компонент не найден' });
  const o = kitResolve(comp, input);
  const snippet = kitApplyWidth(
    kitStyledBuild(comp, o, { uid: 'k1', html: '' }, input),
    input.width ?? input.container
  );
  const html = syncKitNav(snippet);
  let css = KIT_CSS;
  let js = KIT_JS;
  if (comp.cat === 'crm') {
    css += '\n' + KIT_CRM_CSS;
    js += '\n' + KIT_CRM_JS;
  }
  if (comp.cat === 'db') {
    css += '\n' + KIT_DB_CSS;
    js += '\n' + KIT_DB_JS;
  }
  if (comp.cat === 'media') {
    css += '\n' + KIT_MEDIA_CSS;
    js += '\n' + KIT_MEDIA_JS;
  }
  if (comp.cat === 'inputs') {
    css += '\n' + KIT_INPUTS_CSS;
    js += '\n' + KIT_INPUTS_JS;
  }
  if (comp.cat === 'popups') {
    css += '\n' + KIT_POPUPS_CSS;
    js += '\n' + KIT_POPUPS_JS;
  }
  if (comp.cat === 'nav') {
    css += '\n' + KIT_NAV_CSS;
    js += '\n' + KIT_NAV_JS;
  }
  if (comp.cat === 'text') {
    css += '\n' + KIT_TEXT_CSS;
    js += '\n' + KIT_TEXT_JS;
  }
  if (comp.cat === 'shaders') {
    css += '\n' + KIT_SHADERS_CSS;
    js += '\n' + KIT_SHADERS_JS;
  }
  if (comp.cat === 'sheets') {
    css += '\n' + KIT_SHEETS_CSS;
    js += '\n' + KIT_SHEETS_JS;
  }
  if (comp.cat === 'video') {
    css += '\n' + KIT_VIDEO_CSS;
    js += '\n' + KIT_VIDEO_JS;
  }
  if (comp.cat === 'footer') {
    css += '\n' + KIT_FOOTER_CSS;
    js += '\n' + KIT_FOOTER_JS;
  }
  if (comp.cat === 'xr') {
    css += '\n' + KIT_XR_CSS;
    js += '\n' + KIT_XR_JS;
  }
  if (comp.cat === 'scroll') {
    css += '\n' + KIT_SCROLL_CSS;
    js += '\n' + KIT_SCROLL_JS;
  }
  if (comp.own) {
    if (comp.css && comp.css.trim()) css += '\n' + comp.css.trim();
    if (comp.js && comp.js.trim()) js += '\n' + comp.js.trim();
  }
  const cw = kitWidthValue(input.width ?? input.container);
  return codeDocument({ html, css, js }, { title: comp.name, w: cw ?? width, h: 480, background: '#ffffff' });
}
