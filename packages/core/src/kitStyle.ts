/**
 * Дизайн-код компонента кита и настраиваемый фон за блоком (mk-bg).
 * Значения приходят плоскими ключами: design_accent, design_radius, … и
 * bg_kind, bg_color, bg_color2, bg_angle, bg_image, bg_poster, bg_video, bg_dim, bg_clear.
 * Всё, что попадает в CSS, проверяется: цвета — только валидные, числа — в диапазоне,
 * имена шрифтов — без управляющих символов и скобок.
 */

export interface KitDesignSpec {
  accent: string;
  ink: string;
  muted: string;
  card: string;
  line: string;
  soft: string;
  radius: string;
  font: string;
}

const KIT_COLOR_RE =
  /^(#[0-9a-f]{3,8}|rgba?\(\s*[0-9.,%\s/]+\)|hsla?\(\s*[0-9.,%a-z\s/]+\)|transparent|currentColor|var\(--[a-z0-9-]+\))$/i;

/** Цвет для CSS или пустая строка. */
export function kitColorValue(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return s && KIT_COLOR_RE.test(s) ? s : '';
}

const KIT_FONT_RE = /^[a-zA-Z0-9\u0400-\u04FF ,"'-]+$/;

/** Имя шрифта для CSS-переменной (без скобок, точек с запятой и угловых скобок). */
export function kitFontValue(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s || s.length > 80 || !KIT_FONT_RE.test(s)) return '';
  return s;
}

function kitClampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const s = String(raw ?? '').trim().replace(',', '.').replace(/px$/i, '');
  if (!s) return fallback;
  const n = Number(s);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Дизайн-код из входа инструмента/окна кита. */
export function kitDesignOf(input: Record<string, unknown>): KitDesignSpec {
  const i = input ?? {};
  const radiusRaw = String(i.design_radius ?? '').trim();
  const radius = radiusRaw ? Math.round(kitClampNum(radiusRaw, 0, 64, 0)) + 'px' : '';
  return {
    accent: kitColorValue(i.design_accent),
    ink: kitColorValue(i.design_ink),
    muted: kitColorValue(i.design_muted),
    card: kitColorValue(i.design_card),
    line: kitColorValue(i.design_line),
    soft: kitColorValue(i.design_soft),
    radius: radiusRaw && radius === '0px' ? '0px' : radius,
    font: kitFontValue(i.design_font)
  };
}

/** CSS-переменные дизайн-кода (пусто, если ничего не задано). */
export function kitDesignCss(spec: KitDesignSpec): string {
  const out: string[] = [];
  if (spec.accent) out.push('--mk-accent:' + spec.accent);
  if (spec.ink) out.push('--mk-ink:' + spec.ink);
  if (spec.muted) out.push('--mk-muted:' + spec.muted);
  if (spec.card) out.push('--mk-card:' + spec.card);
  if (spec.line) out.push('--mk-line:' + spec.line);
  if (spec.soft) out.push('--mk-soft:' + spec.soft);
  if (spec.radius) out.push('--mk-radius:' + spec.radius);
  if (spec.font) out.push('--mk-font:' + spec.font);
  return out.join(';');
}

/** Короткое описание выбранного дизайна для отчёта инструмента. */
export function kitDesignLabel(spec: KitDesignSpec): string {
  const out: string[] = [];
  if (spec.accent) out.push('акцент ' + spec.accent);
  if (spec.ink) out.push('текст ' + spec.ink);
  if (spec.muted) out.push('второстепенный ' + spec.muted);
  if (spec.card) out.push('карточка ' + spec.card);
  if (spec.line) out.push('линии ' + spec.line);
  if (spec.soft) out.push('подложка ' + spec.soft);
  if (spec.radius) out.push('скругление ' + spec.radius);
  if (spec.font) out.push('шрифт ' + spec.font);
  return out.join(', ');
}

/** Цвет и вид дизайн-кода в виде объекта — для окна кита и тестов. */
export function kitDesignPreset(name: string): Record<string, string> {
  const k = String(name ?? '').trim().toLowerCase();
  const base = {
    design_accent: '#2f5fe0',
    design_ink: '#14161c',
    design_muted: '#5f6675',
    design_card: '#ffffff',
    design_line: '#e3e7ef',
    design_soft: '#f4f6fb',
    design_radius: '20',
    design_font: ''
  };
  if (k === 'dark' || k === 'тёмный' || k === 'темный') {
    return {
      ...base,
      design_accent: '#7c9bff',
      design_ink: '#f2f4f8',
      design_muted: '#a6aebd',
      design_card: '#171a22',
      design_line: '#2a2f3c',
      design_soft: '#1f2430'
    };
  }
  if (k === 'warm' || k === 'тёплый' || k === 'теплый') {
    return {
      ...base,
      design_accent: '#c86b33',
      design_ink: '#1d1712',
      design_muted: '#7a6a5c',
      design_card: '#fffaf4',
      design_line: '#efe3d6',
      design_soft: '#f6ede3'
    };
  }
  if (k === 'accent' || k === 'яркий' || k === 'яркий акцент') {
    return { ...base, design_accent: '#ff4d2e', design_radius: '14' };
  }
  return base;
}

export type KitBgKind = 'none' | 'color' | 'gradient' | 'image' | 'pattern' | 'video';

export interface KitBgSpec {
  kind: KitBgKind;
  color: string;
  color2: string;
  angle: number;
  image: string;
  poster: string;
  video: string;
  dim: number;
  clear: boolean;
}

function kitBgKindOf(raw: unknown): KitBgKind {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'none' || s === 'нет' || s === 'без' || s === '0') return 'none';
  if (/^(color|цвет)$/.test(s)) return 'color';
  if (/^(gradient|градиент)/.test(s)) return 'gradient';
  if (/^(image|photo|photo-bg|фото|картинка|изображение)$/.test(s)) return 'image';
  if (/^(pattern|dots|паттерн|точки|узор)$/.test(s)) return 'pattern';
  if (/^(video|видео|видеофон)$/.test(s)) return 'video';
  return 'none';
}

/** Фоновый слой за блоком из входа инструмента/окна кита. */
export function kitBgOf(input: Record<string, unknown>): KitBgSpec {
  const i = input ?? {};
  const kind = kitBgKindOf(i.bg_kind ?? i.bg);
  const dimPct = kitClampNum(i.bg_dim, 0, 92, 0);
  return {
    kind,
    color: kitColorValue(i.bg_color) || (kind === 'color' || kind === 'gradient' ? '#2f5fe0' : ''),
    color2: kitColorValue(i.bg_color2) || (kind === 'gradient' ? '#8b5cf6' : ''),
    angle: Math.round(kitClampNum(i.bg_angle, 0, 360, 135)),
    image: String(i.bg_image ?? '').trim(),
    poster: String(i.bg_poster ?? '').trim(),
    video: String(i.bg_video ?? '').trim(),
    dim: Math.round(dimPct * 100) / 10000,
    clear: /^(1|true|on|да|yes|прозрачный)$/i.test(String(i.bg_clear ?? '').trim())
  };
}

/** Включён ли фон: для image/video нужно чем-то заполнить слой. */
export function kitBgOn(bg: KitBgSpec): boolean {
  if (bg.kind === 'none') return false;
  if (bg.kind === 'image') return !!bg.image;
  if (bg.kind === 'video') return !!bg.video;
  return true;
}

export function kitBgLabel(bg: KitBgSpec): string {
  if (bg.kind === 'color') return 'цвет ' + bg.color;
  if (bg.kind === 'gradient') return 'градиент ' + bg.color + ' → ' + bg.color2 + ' (' + bg.angle + '°)';
  if (bg.kind === 'image') return 'фото';
  if (bg.kind === 'pattern') return 'паттерн точками';
  if (bg.kind === 'video') return 'видео';
  return '';
}

function kitCssUrl(s: string): string {
  const safe = String(s)
    .trim()
    .replace(/['"<>\\\n\r]/g, (ch) => encodeURIComponent(ch));
  return "url('" + safe + "')";
}

function kitAttr(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** CSS-переменные фона (--mk-bg-fill, --mk-bg-dim, …) по описанию. */
export function kitBgVars(bg: KitBgSpec): string {
  if (bg.kind === 'none') return '';
  const vars: string[] = [];
  let fill = '';
  if (bg.kind === 'color') fill = bg.color || '#2f5fe0';
  else if (bg.kind === 'gradient') fill = 'linear-gradient(' + bg.angle + 'deg, ' + (bg.color || '#2f5fe0') + ', ' + (bg.color2 || '#8b5cf6') + ')';
  else if (bg.kind === 'image') fill = kitCssUrl(bg.image);
  else if (bg.kind === 'pattern') {
    fill = bg.color2 || 'transparent';
    vars.push('--mk-bg-dot:' + (bg.color || '#cfd7e6'));
  } else if (bg.kind === 'video') {
    fill = bg.poster ? kitCssUrl(bg.poster) : '#0b0d12';
  }
  if (fill) vars.unshift('--mk-bg-fill:' + fill);
  if (bg.dim > 0) vars.push('--mk-bg-dim:' + bg.dim);
  return vars.join(';');
}

/** Обёртка фона вокруг готового HTML компонента. */
export function kitApplyBg(html: string, bg: KitBgSpec): string {
  if (!kitBgOn(bg)) return html;
  const cls = 'mk-bg' + (bg.clear ? ' is-clear' : '');
  const vars = kitBgVars(bg);
  const video =
    bg.kind === 'video' && bg.video
      ? '<video src="' +
        kitAttr(bg.video) +
        '"' +
        (bg.poster ? ' poster="' + kitAttr(bg.poster) + '"' : '') +
        ' autoplay muted loop playsinline preload="metadata"></video>'
      : '';
  const layer =
    '<div class="mk-bg-layer"' +
    (video ? ' data-mk-bg-video="1"' : '') +
    ' aria-hidden="true">' +
    video +
    '</div>';
  return (
    '<div class="' +
    cls +
    '" data-mk-bg="' +
    bg.kind +
    '"' +
    (vars ? ' style="' + kitAttr(vars) + '"' : '') +
    '>' +
    layer +
    html +
    '</div>'
  );
}

/** Добавляет/сливает inline-стиль в корневой тег фрагмента (первый открывающий тег). */
export function kitAddRootStyle(html: string, style: string): string {
  const add = String(style ?? '').trim().replace(/^;+|;+$/g, '');
  if (!add) return html;
  return html.replace(/^<([a-z][a-z0-9-]*)([^>]*?)(\/?)>/, (_m, tag: string, attrs: string, self: string) => {
    if (/\bstyle="/.test(attrs)) {
      return (
        '<' +
        tag +
        attrs.replace(/\bstyle="([^"]*)"/, (_x: string, prev: string) => {
          const p = prev.replace(/;\s*$/, '');
          return 'style="' + (p ? p + ';' : '') + add + '"';
        }) +
        self +
        '>'
      );
    }
    return '<' + tag + attrs + ' style="' + add + '"' + self + '>';
  });
}
