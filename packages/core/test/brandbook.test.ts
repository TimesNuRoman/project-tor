import { describe, expect, it } from 'vitest';
import {
  BRAND_FONT_OPTIONS,
  BRAND_FORMATS,
  BRAND_SECTIONS,
  BRAND_SHEET_PREFIX,
  BRAND_STYLES,
  applyBrandBook,
  applyBrandBookStep,
  brandBookDefaults,
  brandBookHtml,
  brandBookPages,
  brandStyle,
  normalizeBrandBook,
  normalizeColorHex
} from '../src/index';
import type { BrandBookSettings, BrandColor, BrandPage } from '../src/brandbook';
import type { Document, SceneNode, Sheet, TextNode } from '../src/types';
import { resolvePluginOps, sanitizeParams, sanitizePresets, pluginDefaults } from '../src/plugins';
import { BRANDBOOK_PLUGINS } from '../src/plugins-data-brandbook';

function doc(over: Partial<Document> = {}): Document {
  return { version: 1, size: { w: 900, h: 1273 }, background: '#ffffff', nodes: [], ...over };
}

function settings(over: Partial<BrandBookSettings> = {}): BrandBookSettings {
  return { ...brandBookDefaults(), brand: 'Acme Studio', tagline: 'Дизайн и разработка', ...over };
}

function rectNode(id: string, x = 100, y = 100, w = 200, h = 80, text = ''): SceneNode {
  const base = {
    id,
    type: 'rect' as const,
    name: 'Логотип',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#123456',
    stroke: null,
    strokeWidth: 1,
    radius: 8
  };
  if (!text) return base as unknown as SceneNode;
  return {
    ...base,
    type: 'text' as const,
    text,
    fontSize: 24,
    fontWeight: 700,
    fontFamily: 'Manrope, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.2
  } as unknown as SceneNode;
}

function logoNodes(): SceneNode[] {
  return [rectNode('lg1', 100, 100, 200, 80), rectNode('lg2', 100, 100, 200, 60, 'ЛОГО')];
}

function flatten(nodes: SceneNode[]): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(nodes);
  return out;
}

function allText(nodes: SceneNode[]): string {
  return flatten(nodes)
    .filter((n) => n.type === 'text')
    .map((n) => (n as TextNode).text)
    .join('\n');
}

type Box = { x: number; y: number; w: number; h: number };

function rotate(b: Box, deg: number): Box {
  if (!deg) return b;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h]
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of pts) {
    const dx = px - cx;
    const dy = py - cy;
    const x = cx + dx * cos - dy * sin;
    const y = cy + dx * sin + dy * cos;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function visualBox(n: SceneNode): Box {
  if (n.type === 'line') {
    const x = Math.min(n.x, n.x + n.w);
    const y = Math.min(n.y, n.y + n.h);
    return rotate({ x, y, w: Math.abs(n.w), h: Math.abs(n.h) }, n.rotation);
  }
  if (n.type === 'text') {
    const t = n as TextNode;
    const lines = String(t.text ?? '').split('\n');
    const maxLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
    const est = 0.55 * t.fontSize * maxLen;
    const left = t.align === 'center' ? t.x + (t.w - est) / 2 : t.align === 'right' ? t.x + t.w - est : t.x;
    const box = { x: left, y: t.y, w: est, h: lines.length * t.fontSize * t.lineHeight };
    return rotate(box, t.rotation);
  }
  return rotate({ x: n.x, y: n.y, w: n.w, h: n.h }, n.rotation);
}

const HEX_RE = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

function expectValidPage(page: BrandPage): void {
  const W = page.w;
  const H = page.h;
  const nodes = flatten(page.nodes);
  const ids = new Set<string>();
  for (const n of nodes) {
    expect(typeof n.id).toBe('string');
    expect(n.id.length).toBeGreaterThan(0);
    expect(ids.has(n.id)).toBe(false);
    ids.add(n.id);
    for (const k of ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'strokeWidth', 'radius'] as const) {
      expect(Number.isFinite(n[k]), page.id + ':' + n.name + '.' + k).toBe(true);
    }
    expect(n.w).toBeGreaterThanOrEqual(0);
    expect(n.h).toBeGreaterThanOrEqual(0);
    expect(n.visible).toBe(true);
    expect(n.locked).toBe(false);
    if (n.fill !== null) {
      expect(typeof n.fill).toBe('string');
      expect(n.fill === 'transparent' || HEX_RE.test(n.fill), page.id + ' fill ' + String(n.fill)).toBe(true);
    }
    if (n.stroke !== null) expect(typeof n.stroke).toBe('string');
    if (n.type === 'text') {
      const t = n as TextNode;
      expect(typeof t.text).toBe('string');
      expect(t.text.length).toBeGreaterThan(0);
      expect(t.fontSize).toBeGreaterThan(0);
      expect(Number.isFinite(t.fontWeight)).toBe(true);
      expect(typeof t.fontFamily).toBe('string');
      expect(t.fontFamily.length).toBeGreaterThan(0);
      expect(['left', 'center', 'right']).toContain(t.align);
      expect(t.lineHeight).toBeGreaterThan(0);
    }
    if (n.name === 'Декоративный круг' && page.id === 'cover') continue;
    const b = visualBox(n);
    expect(b.x, page.id + ' x=' + b.x + ' ' + n.name).toBeGreaterThanOrEqual(-0.6);
    expect(b.y, page.id + ' y=' + b.y + ' ' + n.name).toBeGreaterThanOrEqual(-0.6);
    expect(b.x + b.w, page.id + ' right ' + n.name).toBeLessThanOrEqual(W + 1);
    expect(b.y + b.h, page.id + ' bottom ' + n.name).toBeLessThanOrEqual(H + 1);
  }
  // текст не вылезает из своего бокса и не налезает на другой текст
  const texts = nodes.filter((n) => n.type === 'text') as TextNode[];
  for (const t of texts) {
    const lines = t.text.split('\n');
    const maxLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
    expect(0.55 * t.fontSize * maxLen, page.id + ' ширина текста «' + t.text.slice(0, 24) + '»').toBeLessThanOrEqual(t.w + 1.5);
  }
  for (let i = 0; i < texts.length; i++) {
    const a = visualBox(texts[i]);
    for (let j = i + 1; j < texts.length; j++) {
      const b = visualBox(texts[j]);
      const overlap =
        a.x < b.x + b.w - 0.6 && b.x < a.x + a.w - 0.6 && a.y < b.y + b.h - 0.6 && b.y < a.y + a.h - 0.6;
      expect(overlap, page.id + ' пересечение: «' + texts[i].text.slice(0, 16) + '» и «' + texts[j].text.slice(0, 16) + '»').toBe(false);
    }
  }
}

describe('normalizeColorHex', () => {
  it('трёхзначный и шестизначный hex → нижний регистр', () => {
    expect(normalizeColorHex('#FFF')).toBe('#ffffff');
    expect(normalizeColorHex('#AbC')).toBe('#aabbcc');
    expect(normalizeColorHex(' #E4572E ')).toBe('#e4572e');
    expect(normalizeColorHex('e4572e')).toBe('#e4572e');
  });
  it('мусор → null', () => {
    expect(normalizeColorHex('red')).toBeNull();
    expect(normalizeColorHex('')).toBeNull();
    expect(normalizeColorHex('#12345')).toBeNull();
    expect(normalizeColorHex('#1234567')).toBeNull();
    expect(normalizeColorHex('#GGGGGG')).toBeNull();
    expect(normalizeColorHex(123)).toBeNull();
    expect(normalizeColorHex(null)).toBeNull();
    expect(normalizeColorHex(undefined)).toBeNull();
    expect(normalizeColorHex({})).toBeNull();
  });
});

describe('справочники', () => {
  it('6 стилей с 7 ролями и валидными цветами', () => {
    expect(BRAND_STYLES.length).toBe(6);
    expect(BRAND_STYLES.map((s) => s.id)).toEqual(['minimal', 'dark', 'tech', 'editorial', 'warm', 'bright']);
    for (const st of BRAND_STYLES) {
      expect(st.colors.length).toBe(7);
      expect(st.colors.map((c) => c.role)).toEqual(['primary', 'accent', 'bg', 'surface', 'text', 'muted', 'line']);
      for (const c of st.colors) {
        expect(normalizeColorHex(c.hex)).toBe(c.hex.toLowerCase());
        expect(c.label.length).toBeGreaterThan(0);
        expect(c.usage.length).toBeGreaterThan(0);
      }
      expect(st.fonts.heading.length).toBeGreaterThan(0);
      expect(st.fonts.body.length).toBeGreaterThan(0);
    }
  });
  it('форматы, разделы и шрифтовые опции', () => {
    expect(BRAND_FORMATS.map((f) => f.id)).toEqual(['a4', 'slide', 'square']);
    expect(BRAND_FORMATS[0]).toMatchObject({ w: 900, h: 1273 });
    expect(BRAND_FORMATS[1]).toMatchObject({ w: 1280, h: 720 });
    expect(BRAND_FORMATS[2]).toMatchObject({ w: 1080, h: 1080 });
    expect(BRAND_SECTIONS.map((s) => s.id)).toEqual(['logo', 'colors', 'typography', 'space', 'components', 'rules']);
    expect(BRAND_FONT_OPTIONS.heading.length).toBe(7);
    expect(BRAND_FONT_OPTIONS.body.length).toBe(6);
    expect(BRAND_FONT_OPTIONS.heading.some((f) => f.css === 'Playfair Display, Georgia, serif')).toBe(true);
    expect(BRAND_FONT_OPTIONS.body.some((f) => f.css === 'ui-monospace, monospace')).toBe(true);
    expect(BRAND_SHEET_PREFIX).toBe('Бренд-бук · ');
  });
  it('brandStyle: неизвестный → minimal, возвращает копию', () => {
    expect(brandStyle('nope').id).toBe('minimal');
    expect(brandStyle('tech').id).toBe('tech');
    const a = brandStyle('tech');
    a.colors[0].hex = '#000000';
    a.fonts.heading = 'X';
    expect(brandStyle('tech').colors[0].hex).toBe('#EDE82B');
    expect(brandStyle('tech').fonts.heading).toContain('Unbounded');
  });
});

describe('brandBookDefaults', () => {
  it('пустой документ → minimal', () => {
    const d = brandBookDefaults();
    expect(d.style).toBe('minimal');
    expect(d.format).toBe('a4');
    expect(d.version).toBe('1.0');
    expect(d.brand).toBe('');
    expect(d.tagline).toBe('');
    expect(d.sections).toEqual(['logo', 'colors', 'typography', 'space', 'components', 'rules']);
    expect(d.colors.length).toBe(7);
    expect(d.colors.find((c) => c.role === 'primary')?.hex).toBe('#111111');
    expect(d.fonts.heading).toBe('Manrope, system-ui, sans-serif');
    expect(d.fonts.body).toBe('Golos Text, system-ui, sans-serif');
  });
  it('название из CMS и обрезка до 60', () => {
    const d1 = brandBookDefaults(doc({ cms: { title: 'Моя студия' } }));
    expect(d1.brand).toBe('Моя студия');
    const d2 = brandBookDefaults(doc({ cms: { title: 'x'.repeat(90) } }));
    expect(d2.brand.length).toBe(60);
  });
  it('цвета и шрифты из дизайн-кода', () => {
    const d = doc({
      designCode: {
        name: 'Код',
        colors: [
          { id: 'accent', hex: '#123456' },
          { id: 'accent2', hex: '#ABCDEF' },
          { id: 'bg', hex: '#FAFAFA' },
          { id: 'surface', hex: '#EEEEEE' },
          { id: 'text', hex: '#101010' },
          { id: 'muted', hex: '#777777' },
          { id: 'line', hex: '#DDDDDD' }
        ],
        fonts: { heading: 'Unbounded, sans-serif', body: 'Manrope, sans-serif' }
      } as unknown as Document['designCode']
    });
    const dflt = brandBookDefaults(d);
    const byRole = (r: string): string => dflt.colors.find((c) => c.role === r)?.hex ?? '';
    expect(byRole('primary')).toBe('#123456');
    expect(byRole('accent')).toBe('#abcdef');
    expect(byRole('bg')).toBe('#fafafa');
    expect(byRole('muted')).toBe('#777777');
    expect(dflt.fonts.heading).toBe('Unbounded, sans-serif');
    expect(dflt.fonts.body).toBe('Manrope, sans-serif');
  });
});

describe('normalizeBrandBook', () => {
  it('мусор → дефолты, без исключений', () => {
    for (const bad of [null, undefined, 'строка', 42, [], { brand: 123, tagline: null, style: 'nope', format: 'x' }]) {
      const s = normalizeBrandBook(bad);
      expect(s.style).toBe('minimal');
      expect(s.format).toBe('a4');
      expect(s.version).toBe('1.0');
      expect(s.colors.length).toBe(7);
    }
    const s = normalizeBrandBook({ colors: 'bad', fonts: { heading: '', body: 5 }, version: {}, sections: 'x' });
    expect(s.sections.length).toBe(6);
    expect(s.fonts.heading).toBe('Manrope, system-ui, sans-serif');
    expect(s.fonts.body).toBe('Golos Text, system-ui, sans-serif');
  });
  it('секции: дубли, лишние, порядок и пустые → все', () => {
    const s1 = normalizeBrandBook({ sections: ['rules', 'colors', 'colors', 'nope', 42] });
    expect(s1.sections).toEqual(['colors', 'rules']);
    const s2 = normalizeBrandBook({ sections: [] });
    expect(s2.sections.length).toBe(6);
    const s3 = normalizeBrandBook({ sections: ['nope'] });
    expect(s3.sections.length).toBe(6);
  });
  it('hex 3-значный, битый hex → из стиля, смена стиля меняет цвета', () => {
    const s = normalizeBrandBook({ colors: [{ role: 'primary', hex: '#ABC' }, { role: 'accent', hex: 'zzz' }] });
    expect(s.colors.find((c) => c.role === 'primary')?.hex).toBe('#aabbcc');
    expect(s.colors.find((c) => c.role === 'accent')?.hex).toBe('#e4572e');
    const dark = normalizeBrandBook({ style: 'dark' });
    expect(dark.style).toBe('dark');
    expect(dark.colors.find((c) => c.role === 'bg')?.hex).toBe('#0f1115');
    expect(dark.colors.find((c) => c.role === 'primary')?.hex).toBe('#d6b26f');
    expect(dark.fonts.heading).toBe('Playfair Display, Georgia, serif');
    const ovr = normalizeBrandBook({ style: 'dark', colors: [{ role: 'bg', hex: '#000000' }] });
    expect(ovr.colors.find((c) => c.role === 'bg')?.hex).toBe('#000000');
    expect(ovr.colors.find((c) => c.role === 'primary')?.hex).toBe('#d6b26f');
  });
  it('шрифты-заглушки и длинные строки → из стиля', () => {
    const s = normalizeBrandBook({ fonts: { heading: '  ', body: 'y'.repeat(200) } });
    expect(s.fonts.heading).toBe('Manrope, system-ui, sans-serif');
    expect(s.fonts.body).toBe('Golos Text, system-ui, sans-serif');
    const s2 = normalizeBrandBook({ fonts: { heading: 'Georgia, serif', body: 'Inter, sans-serif' } });
    expect(s2.fonts.heading).toBe('Georgia, serif');
    expect(s2.fonts.body).toBe('Inter, sans-serif');
  });
  it('brand/tagline тримятся и обрезаются, version', () => {
    const s = normalizeBrandBook({
      brand: '  Мой   бренд  ',
      tagline: 'a'.repeat(260),
      version: '2.5'
    });
    expect(s.brand).toBe('Мой бренд');
    expect(s.tagline.length).toBe(200);
    expect(s.version).toBe('2.5');
    expect(normalizeBrandBook({ version: 'v'.repeat(40) }).version.length).toBe(16);
    expect(normalizeBrandBook({ version: '   ' }).version).toBe('1.0');
  });
  it('вход не мутируется и нормализация идемпотентна', () => {
    const raw = {
      brand: ' Acme ',
      style: 'tech',
      format: 'square',
      sections: ['rules', 'colors'],
      colors: [{ role: 'primary', hex: '#123456' }, { role: 'bg', hex: '#000000' }],
      fonts: { heading: 'Unbounded, sans-serif', body: 'Inter, sans-serif' }
    };
    const before = JSON.stringify(raw);
    const s = normalizeBrandBook(raw);
    expect(JSON.stringify(raw)).toBe(before);
    const s2 = normalizeBrandBook(s);
    expect(s2).toEqual(s);
  });
});

describe('brandBookPages: структура и форматы', () => {
  it('7 страниц в фиксированном порядке, размеры и фон по формату', () => {
    const s = settings({ format: 'a4' });
    const pages = brandBookPages(s);
    expect(pages.map((p) => p.id)).toEqual(['cover', 'logo', 'colors', 'typography', 'space', 'components', 'rules']);
    expect(pages.map((p) => p.title)).toEqual([
      'Обложка',
      'Логотип и знак',
      'Палитра',
      'Типографика',
      'Сетка и отступы',
      'Компоненты',
      'Правила и тон'
    ]);
    for (const f of BRAND_FORMATS) {
      const ps = brandBookPages(settings({ format: f.id }));
      for (const p of ps) {
        expect(p.w).toBe(f.w);
        expect(p.h).toBe(f.h);
        expect(p.background).toBe('#ffffff');
      }
    }
  });
  it('подмножество разделов сохраняет порядок BRAND_SECTIONS', () => {
    const s = normalizeBrandBook({ ...settings(), sections: ['rules', 'colors', 'typography'] });
    const pages = brandBookPages(s);
    expect(pages.map((p) => p.id)).toEqual(['cover', 'colors', 'typography', 'rules']);
  });
  it('валидность узлов и отсутствие выхода за границы — все форматы и все разделы', () => {
    for (const f of BRAND_FORMATS) {
      for (const style of BRAND_STYLES) {
        const s = normalizeBrandBook({
          ...settings(),
          style: style.id,
          format: f.id
        });
        const pages = brandBookPages(s, { logo: logoNodes() });
        expect(pages.length).toBe(7);
        for (const p of pages) expectValidPage(p);
      }
    }
  });
  it('тёмные стили: фон страницы = bg', () => {
    const ps = brandBookPages(settings({ style: 'dark', colors: brandStyle('dark').colors }));
    expect(ps[0].background).toBe('#0f1115');
  });
  it('ключевые тексты на страницах', () => {
    const s = settings({ tagline: 'Сайты под ключ' });
    const pages = brandBookPages(s);
    const byId = new Map(pages.map((p) => [p.id, p]));
    const cover = allText(byId.get('cover')!.nodes);
    expect(cover).toContain('БРЕНД-БУК');
    expect(cover).toContain('Acme Studio');
    expect(cover).toContain('Сайты под ключ');
    expect(cover).toContain('Версия 1.0');
    expect(allText(byId.get('colors')!.nodes)).toContain('Палитра');
    const colText = allText(byId.get('colors')!.nodes);
    for (const c of s.colors) expect(colText).toContain(c.hex.toUpperCase());
    expect(allText(byId.get('colors')!.nodes)).toContain('Цвета используются только из этой палитры');
    expect(allText(byId.get('typography')!.nodes)).toContain('Аа Бб Вв');
    expect(allText(byId.get('typography')!.nodes)).toContain('40 / 1.1');
    expect(allText(byId.get('space')!.nodes)).toContain('12 колонок');
    expect(allText(byId.get('components')!.nodes)).toContain('Основная кнопка');
    const rules = allText(byId.get('rules')!.nodes);
    expect(rules).toContain('Говорим');
    expect(rules).toContain('Не говорим');
    expect(rules).toContain('Этот бренд-бук собран в Project Tor · версия 1.0');
    for (const p of pages) {
      if (p.id !== 'cover') expect(allText(p.nodes)).toContain('БРЕНД-БУК · ACME STUDIO');
    }
  });
  it('пустой бренд без слогана и длинные строки не ломают вёрстку', () => {
    const empty = brandBookPages(normalizeBrandBook({ brand: '', tagline: '' }));
    expect(allText(empty[0].nodes)).toContain('Бренд');
    for (const p of empty) expectValidPage(p);
    const long = brandBookPages(
      normalizeBrandBook({
        brand: 'Очень длинное название бренда с большим количеством слов и букв',
        tagline: 'Очень длинный слоган '.repeat(12),
        format: 'slide'
      })
    );
    for (const p of long) expectValidPage(p);
  });
  it('логотип: клоны с новыми id, внутри страницы, исходник не тронут', () => {
    const logo = logoNodes();
    const before = JSON.stringify(logo);
    const pages = brandBookPages(settings(), { logo });
    expect(JSON.stringify(logo)).toBe(before);
    const cover = pages[0];
    const nodes = flatten(cover.nodes);
    expect(nodes.some((n) => n.type === 'text' && (n as TextNode).text === 'ЛОГО')).toBe(true);
    expect(nodes.some((n) => n.id === 'lg1' || n.id === 'lg2')).toBe(false);
    expectValidPage(cover);
    const logoPage = pages.find((p) => p.id === 'logo')!;
    expect(allText(logoPage.nodes)).toContain('ЛОГО');
    expectValidPage(logoPage);
  });
});

describe('applyBrandBook', () => {
  const userSheet = (): Sheet => ({
    id: 'sheet_1',
    name: 'Главная',
    w: 1200,
    h: 800,
    background: '#ffffff',
    nodes: [rectNode('u1')]
  });

  it('создаёт листы с префиксом, активный = обложка, doc.nodes = её узлы', () => {
    const d0 = doc({ nodes: [rectNode('u1')], sheets: [userSheet()], activeSheetId: 'sheet_1' });
    const before = JSON.stringify(d0);
    const res = applyBrandBook(d0, { brand: 'Acme', tagline: 'Студия', style: 'tech' });
    expect(JSON.stringify(d0)).toBe(before);
    const sheets = res.doc.sheets ?? [];
    expect(sheets.length).toBe(8);
    expect(sheets[0].name).toBe('Главная');
    const bb = sheets.filter((s) => s.name.startsWith(BRAND_SHEET_PREFIX));
    expect(bb.length).toBe(7);
    expect(bb.map((s) => s.name)).toEqual([
      'Бренд-бук · Обложка',
      'Бренд-бук · Логотип и знак',
      'Бренд-бук · Палитра',
      'Бренд-бук · Типографика',
      'Бренд-бук · Сетка и отступы',
      'Бренд-бук · Компоненты',
      'Бренд-бук · Правила и тон'
    ]);
    const active = sheets.find((s) => s.id === res.doc.activeSheetId)!;
    expect(active.name).toBe('Бренд-бук · Обложка');
    expect(res.doc.nodes).toBe(active.nodes);
    expect(res.doc.size).toEqual({ w: 900, h: 1273 });
    expect(res.doc.background).toBe('#0b0d10');
    expect(res.doc.brandbook?.brand).toBe('Acme');
    expect(res.doc.brandbook?.style).toBe('tech');
    expect(res.pages).toEqual(['cover', 'logo', 'colors', 'typography', 'space', 'components', 'rules']);
    expect(res.log.length).toBe(1);
    expect(res.log[0]).toContain('Бренд-бук «Acme»: 7 стр.');
    expect(active.nodes).toBe(bb[0].nodes);
    expect(active.nodes.map((n) => n.id)).toEqual(res.doc.nodes.map((n) => n.id));
  });
  it('повторный apply заменяет листы бренд-бука, число листов не растёт', () => {
    const d0 = doc({ nodes: [rectNode('u1')], sheets: [userSheet()], activeSheetId: 'sheet_1' });
    const r1 = applyBrandBook(d0, { brand: 'Acme' });
    const r2 = applyBrandBook(r1.doc, { brand: 'Acme 2', tagline: 'Новый' });
    const sheets = r2.doc.sheets ?? [];
    expect(sheets.length).toBe(8);
    expect(sheets.filter((s) => s.name.startsWith(BRAND_SHEET_PREFIX)).length).toBe(7);
    expect(sheets.filter((s) => s.name === 'Главная').length).toBe(1);
    expect(r2.doc.brandbook?.brand).toBe('Acme 2');
    expect(new Set(sheets.map((s) => s.id)).size).toBe(sheets.length);
    const active = sheets.find((s) => s.id === r2.doc.activeSheetId)!;
    expect(active.name).toBe('Бренд-бук · Обложка');
    expect(r2.doc.nodes).toBe(active.nodes);
  });
  it('если активным был лист бренд-бука — переключается на новый', () => {
    const d0 = doc({ nodes: [], sheets: [userSheet()], activeSheetId: 'sheet_1' });
    const r1 = applyBrandBook(d0, { brand: 'Acme' });
    expect(r1.doc.sheets?.find((s) => s.id === r1.doc.activeSheetId)?.name).toBe('Бренд-бук · Обложка');
    const colorSheet = r1.doc.sheets!.find((s) => s.name === 'Бренд-бук · Палитра')!;
    const d2: Document = { ...r1.doc, activeSheetId: colorSheet.id, nodes: colorSheet.nodes, size: { w: colorSheet.w, h: colorSheet.h } };
    const r2 = applyBrandBook(d2, { brand: 'Acme' });
    const sheets = r2.doc.sheets ?? [];
    expect(sheets.length).toBe(8);
    expect(sheets.filter((s) => s.name.startsWith(BRAND_SHEET_PREFIX)).length).toBe(7);
    expect(sheets.find((s) => s.id === r2.doc.activeSheetId)?.name).toBe('Бренд-бук · Обложка');
  });
  it('без листов: бренд-бук создаёт только свои страницы, служебного «Листа 1» нет', () => {
    const res = applyBrandBook(doc(), { brand: 'Acme' });
    expect(res.doc.sheets?.length).toBe(7);
    expect(res.doc.sheets?.[0].name).toBe('Бренд-бук · Обложка');
    expect(res.doc.sheets?.some((s) => /^Лист \d+$/.test(s.name))).toBe(false);
  });
  it('логотип по logoIds попадает на страницы, исходник не меняется', () => {
    const logo = rectNode('lg1', 100, 100, 200, 60, 'ЛОГО');
    const d0 = doc({ nodes: [logo] });
    const res = applyBrandBook(d0, { brand: 'Acme', logoIds: ['lg1'] });
    const cover = res.doc.nodes;
    const txt = allText(cover);
    expect(txt).toContain('ЛОГО');
    expect(flatten(cover).some((n) => n.id === 'lg1')).toBe(false);
    expect(logo.x).toBe(100);
    expect(JSON.stringify(d0.nodes[0])).toBe(JSON.stringify(logo));
  });
});

describe('applyBrandBookStep', () => {
  it('части parts_* убирают страницы', () => {
    const res = applyBrandBookStep(doc(), {
      parts_logo: false,
      parts_colors: false,
      parts_type: 'false',
      parts_space: true,
      parts_components: false,
      parts_rules: true
    });
    const bb = (res.doc.sheets ?? []).filter((s) => s.name.startsWith(BRAND_SHEET_PREFIX));
    expect(bb.map((s) => s.name)).toEqual([
      'Бренд-бук · Обложка',
      'Бренд-бук · Сетка и отступы',
      'Бренд-бук · Правила и тон'
    ]);
    expect(res.log[0]).toContain('3 стр.');
  });
  it('цвета из step переопределяют стиль, style меняет остальные', () => {
    const res = applyBrandBookStep(doc(), {
      style: 'dark',
      color_primary: '#12AB34',
      color_bg: '#FEFEFE'
    });
    const bb = res.doc.brandbook as BrandBookSettings;
    expect(bb.style).toBe('dark');
    const byRole = (r: string): string => bb.colors.find((c: BrandColor) => c.role === r)?.hex ?? '';
    expect(byRole('primary')).toBe('#12ab34');
    expect(byRole('bg')).toBe('#fefefe');
    expect(byRole('accent')).toBe('#f2f0eb');
    expect(bb.fonts.heading).toBe('Playfair Display, Georgia, serif');
  });
  it('шрифты: auto → из стиля, явный стек → применяется', () => {
    const auto = applyBrandBookStep(doc(), { style: 'tech', font_heading: 'auto', font_body: 'auto' });
    const autoBook = auto.doc.brandbook as BrandBookSettings;
    expect(autoBook.fonts.heading).toBe('Unbounded, system-ui, sans-serif');
    expect(autoBook.fonts.body).toBe('Golos Text, system-ui, sans-serif');
    const custom = applyBrandBookStep(doc(), {
      style: 'tech',
      font_heading: 'Russo One, sans-serif',
      font_body: 'Inter, system-ui, sans-serif'
    });
    const customBook = custom.doc.brandbook as BrandBookSettings;
    expect(customBook.fonts.heading).toBe('Russo One, sans-serif');
    expect(customBook.fonts.body).toBe('Inter, system-ui, sans-serif');
  });
  it('логотип: none игнорирует ids, auto учитывает выделение', () => {
    const logo = rectNode('lg1', 100, 100, 200, 60, 'ЛОГО');
    const base = doc({ nodes: [logo] });
    const none = applyBrandBookStep(base, { brand: 'Acme', logo: 'none' }, ['lg1']);
    const auto = applyBrandBookStep(base, { brand: 'Acme', logo: 'auto' }, ['lg1']);
    const noIds = applyBrandBookStep(base, { brand: 'Acme', logo: 'auto' });
    expect(allText(none.doc.nodes)).not.toContain('ЛОГО');
    expect(allText(auto.doc.nodes)).toContain('ЛОГО');
    expect(allText(noIds.doc.nodes)).not.toContain('ЛОГО');
    expect(flatten(auto.doc.nodes).some((n) => n.id === 'lg1')).toBe(false);
    const autoTxt = flatten(auto.doc.nodes).filter((n) => n.type === 'text' && (n as TextNode).text === 'ЛОГО');
    expect(autoTxt.length).toBe(1);
    expect(autoTxt[0].id).not.toBe('lg1');
  });
  it('brand, tagline, format, version по умолчанию', () => {
    const res = applyBrandBookStep(doc({ cms: { title: 'Титул' } }), {
      brand: '',
      tagline: '  Слоган  ',
      format: 'square'
    });
    expect(res.doc.brandbook?.brand).toBe('Титул');
    expect(res.doc.brandbook?.tagline).toBe('Слоган');
    expect(res.doc.brandbook?.format).toBe('square');
    expect(res.doc.size).toEqual({ w: 1080, h: 1080 });
    const res2 = applyBrandBookStep(doc(), { brand: 'Рома' });
    expect(res2.doc.brandbook?.brand).toBe('Рома');
    expect(res2.doc.brandbook?.version).toBe('1.0');
  });
});

describe('brandBookHtml', () => {
  it('doctype, экранирование, число страниц и встроенные svg', () => {
    const d = doc({});
    const html = brandBookHtml(d, { settings: { brand: 'A<script>alert(1)</script>', tagline: 'x' } });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<title>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    const sections = html.match(/<section class="bb-page"/g) ?? [];
    expect(sections.length).toBe(7);
    expect(html).toContain('data-page="cover"');
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(html).toContain('aspect-ratio: 900 / 1273');
    expect(html).toContain('@media print');
    expect(html).toContain('break-after:page');
    expect(html).not.toContain('href="http');
    expect(html).not.toMatch(/<link\b/i);
  });
  it('части, формат и число секций', () => {
    const html = brandBookHtml(doc(), {
      settings: { brand: 'Acme', format: 'slide', sections: ['colors', 'rules'] },
      title: 'Свой титул'
    });
    expect(html).toContain('<title>Свой титул</title>');
    expect((html.match(/<section class="bb-page"/g) ?? []).length).toBe(3);
    expect(html).toContain('data-page="colors"');
    expect(html).toContain('data-page="rules"');
    expect(html).not.toContain('data-page="logo"');
    expect(html).toContain('aspect-ratio: 1280 / 720');
  });
  it('логотип по logoIds попадает в разметку', () => {
    const d = doc({ nodes: [rectNode('lg1', 100, 100, 200, 60, 'ЛОГО')] });
    const html = brandBookHtml(d, { settings: { brand: 'Acme' }, logoIds: ['lg1'] });
    expect(html).toContain('ЛОГО');
  });
});

describe('плагин Бренд-бук', () => {
  const plugin = BRANDBOOK_PLUGINS[0];

  it('метаданные и состав', () => {
    expect(BRANDBOOK_PLUGINS.length).toBe(1);
    expect(plugin.id).toBe('plug_brandbook');
    expect(plugin.name).toBe('Бренд-бук');
    expect(plugin.icon).toEqual({ kind: 'emoji', value: '📘' });
    expect(plugin.author).toBe('builtin');
    expect(plugin.version).toBe(1);
    expect(plugin.createdAt).toBe(1700000000000);
    expect(plugin.updatedAt).toBe(1700000000000);
    expect(plugin.description).toContain('бренд-бук');
    expect(plugin.tags).toEqual(['бренд-бук', 'брендбук', 'стиль', 'гайдлайн', 'генератор']);
    expect(plugin.sheetHint).toContain('Бренд-бук');
    expect(plugin.ops.length).toBe(1);
    expect(plugin.ops[0].op).toBe('generate');
    expect(plugin.ops[0].kind).toBe('brandbook');
  });

  it('20 параметров с нужными id', () => {
    expect(plugin.params?.length).toBe(20);
    expect(plugin.params!.map((p) => p.id)).toEqual([
      'brand',
      'tagline',
      'style',
      'format',
      'color_primary',
      'color_accent',
      'color_bg',
      'color_surface',
      'color_text',
      'color_muted',
      'color_line',
      'font_heading',
      'font_body',
      'logo',
      'parts_logo',
      'parts_colors',
      'parts_type',
      'parts_space',
      'parts_components',
      'parts_rules'
    ]);
    const byId = new Map(plugin.params!.map((p) => [p.id, p]));
    expect(byId.get('style')?.type).toBe('select');
    expect(byId.get('style')?.options?.length).toBe(6);
    expect(byId.get('format')?.options?.map((o) => o.value)).toEqual(['a4', 'slide', 'square']);
    expect(byId.get('font_heading')?.options?.[0]).toEqual({ value: 'auto', label: 'Из стиля' });
    expect(byId.get('parts_rules')?.type).toBe('toggle');
    expect(byId.get('parts_rules')?.default).toBe(true);
    expect(byId.get('color_primary')?.type).toBe('color');
  });

  it('sanitizeParams сохраняет 20 параметров, sanitizePresets — 5 пресетов', () => {
    const params = sanitizeParams(plugin.params);
    expect(params.length).toBe(20);
    expect(params.map((p) => p.id)).toEqual(plugin.params!.map((p) => p.id));
    const presets = sanitizePresets(plugin.presets, params);
    expect(presets.length).toBe(5);
    expect(presets.map((p) => p.id)).toEqual(['minimal', 'dark', 'tech', 'editorial', 'bright']);
    for (const pr of presets) {
      expect(pr.values.style).toBe(pr.id);
      expect(pr.values.format).toBe('a4');
      expect(pr.values.parts_logo).toBe(true);
      expect(pr.values.font_heading).toBe('auto');
      expect('brand' in pr.values).toBe(false);
      expect('tagline' in pr.values).toBe(false);
      expect('logo' in pr.values).toBe(false);
    }
    expect(pluginDefaults(plugin).parts_colors).toBe(true);
    expect(pluginDefaults(plugin).style).toBe('minimal');
    expect(Object.keys(pluginDefaults(plugin)).length).toBe(20);
  });

  it('resolvePluginOps с пресетом tech → шаг generate kind brandbook', () => {
    const tech = plugin.presets!.find((p) => p.id === 'tech')!;
    const ops = resolvePluginOps(plugin, tech.values);
    expect(ops.length).toBe(1);
    const step = ops[0] as Record<string, unknown>;
    expect(step.op).toBe('generate');
    expect(step.kind).toBe('brandbook');
    expect(step.style).toBe('tech');
    expect(step.format).toBe('a4');
    expect(step.brand).toBe('');
    expect(step.font_heading).toBe('auto');
    expect(step.parts_logo).toBe(true);
    expect(step.parts_colors).toBe(true);
    expect(step.parts_type).toBe(true);
    expect(step.parts_space).toBe(true);
    expect(step.parts_components).toBe(true);
    expect(step.parts_rules).toBe(true);
    expect(typeof step.parts_logo).toBe('boolean');
  });

  it('resolvePluginOps с переопределениями: булевы части и строки', () => {
    const ops = resolvePluginOps(plugin, {
      preset: undefined,
      style: 'editorial',
      format: 'square',
      brand: 'Acme',
      color_primary: '#123456',
      parts_rules: false,
      parts_logo: 'false'
    } as unknown as Record<string, string | number | boolean>);
    const step = ops[0] as Record<string, unknown>;
    expect(step.style).toBe('editorial');
    expect(step.format).toBe('square');
    expect(step.brand).toBe('Acme');
    expect(step.color_primary).toBe('#123456');
    expect(step.parts_rules).toBe(false);
    expect(step.parts_logo).toBe(false);
    expect(step.parts_colors).toBe(true);
  });

  it('шаг из плагина применяется к документу', () => {
    const tech = plugin.presets!.find((p) => p.id === 'tech')!;
    const step = resolvePluginOps(plugin, { ...tech.values, brand: 'Acme' })[0] as Record<string, unknown>;
    const res = applyBrandBookStep(doc(), step);
    expect(res.doc.sheets?.filter((s) => s.name.startsWith(BRAND_SHEET_PREFIX)).length).toBe(7);
    expect(res.doc.brandbook?.style).toBe('tech');
    expect(res.doc.brandbook?.brand).toBe('Acme');
    expect(res.doc.sheets?.find((s) => s.id === res.doc.activeSheetId)?.name).toBe('Бренд-бук · Обложка');
  });
});
