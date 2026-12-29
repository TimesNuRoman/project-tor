import { describe, expect, it } from 'vitest';
import {
  BACKDROP_FORMATS,
  BACKDROP_PHOTOS,
  BACKDROP_SCHEMES,
  BACKDROP_SHEET_PREFIX,
  BACKDROP_STYLES,
  BUILTIN_PLUGINS,
  applyBackdrop,
  applyBackdropStep,
  applyGenerateStep,
  backdropArt,
  backdropCount,
  backdropDefaults,
  backdropFormat,
  backdropHtml,
  backdropScheme,
  backdropStyle,
  backdropVariantId,
  normalizeBackdrop as norm,
  resolveBackdropPhoto,
  toolContract
} from '../src/index';
import type { BackdropSettings } from '../src/backdrops';
import type { Document, SceneNode } from '../src/types';
import { pluginDefaults, resolvePluginOps, sanitizeParams, sanitizePresets } from '../src/plugins';

const HEX = /^#[0-9a-f]{6}$/i;
const ALLOWED = new Set(['rect', 'ellipse', 'image']);

function doc(over: Partial<Document> = {}): Document {
  return { version: 1, size: { w: 1600, h: 1200 }, background: '#ffffff', nodes: [], ...over };
}

function settings(over: Partial<BackdropSettings> = {}): BackdropSettings {
  return { ...backdropDefaults(), ...over };
}

function flat(nodes: SceneNode[]): SceneNode[] {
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

describe('подложки: каталог', () => {
  it('12 стилей, 14 схем, 6 форматов, 16 фото — id уникальны', () => {
    expect(BACKDROP_STYLES.length).toBe(12);
    expect(BACKDROP_SCHEMES.length).toBe(14);
    expect(BACKDROP_FORMATS.length).toBe(6);
    expect(BACKDROP_PHOTOS.length).toBe(16);
    expect(new Set(BACKDROP_STYLES.map((s) => s.id)).size).toBe(12);
    expect(new Set(BACKDROP_SCHEMES.map((s) => s.id)).size).toBe(14);
    expect(new Set(BACKDROP_FORMATS.map((f) => f.id)).size).toBe(6);
    expect(new Set(BACKDROP_PHOTOS.map((p) => p.id)).size).toBe(16);
    expect(BACKDROP_STYLES.map((s) => s.id)).toEqual([
      'plate',
      'capsule',
      'circle',
      'frame',
      'split',
      'blob',
      'dots',
      'corner',
      'stack',
      'ribbon',
      'tilt',
      'outline'
    ]);
    expect(BACKDROP_FORMATS.map((f) => f.id)).toEqual(['wide', 'landscape', 'square', 'card', 'portrait', 'story']);

    for (const s of BACKDROP_STYLES) {
      expect(s.id).toMatch(/^[a-z]+$/);
      expect(s.label.length).toBeGreaterThan(1);
      expect(s.hint.length).toBeGreaterThan(6);
      expect(BACKDROP_PHOTOS.some((p) => p.id === s.photo), s.id + ' фото по умолчанию').toBe(true);
    }
    for (const sc of BACKDROP_SCHEMES) {
      expect(sc.id).toMatch(/^[a-z]+$/);
      expect(sc.label.length).toBeGreaterThan(2);
      expect(sc.hint.length).toBeGreaterThan(4);
      for (const k of ['bg', 'surface', 'accent', 'accent2', 'ink', 'line', 'onAccent'] as const) {
        expect(sc[k], sc.id + ' ' + k).toMatch(HEX);
      }
    }
    for (const f of BACKDROP_FORMATS) {
      expect(f.w).toBeGreaterThanOrEqual(700);
      expect(f.w).toBeLessThanOrEqual(1600);
      expect(f.h).toBeGreaterThanOrEqual(700);
      expect(f.h).toBeLessThanOrEqual(1600);
      expect(f.label.length).toBeGreaterThan(2);
    }
    for (const p of BACKDROP_PHOTOS) {
      expect(p.src).toMatch(/^\/photos\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/);
      expect(p.label.length).toBeGreaterThan(1);
    }
    expect(backdropCount()).toBe(168);
  });

  it('поиск по id не падает на мусоре', () => {
    expect(backdropStyle('tilt').id).toBe('tilt');
    expect(backdropStyle('нет-такого').id).toBe('plate');
    expect(backdropStyle(undefined).id).toBe('plate');
    expect(backdropStyle(42 as unknown as string).id).toBe('plate');
    expect(backdropScheme('berry').id).toBe('berry');
    expect(backdropScheme('нет-такого').id).toBe('lemon');
    expect(backdropScheme(null).id).toBe('lemon');
    expect(backdropFormat('story').id).toBe('story');
    expect(backdropFormat('нет-такого').id).toBe('wide');
    expect(backdropFormat(7 as unknown as string).id).toBe('wide');
    expect(backdropVariantId('tilt', 'berry')).toBe('tilt:berry');
  });

  it('normalizeBackdrop чистит вход и не мутирует его', () => {
    const raw = { style: 'unknown', scheme: 'violet', format: 'nope', photo: 'нет', accent: 'красный' };
    const snap = JSON.stringify(raw);
    expect(norm(raw)).toEqual({ style: 'plate', scheme: 'violet', format: 'card', photo: 'auto', accent: '' });
    expect(JSON.stringify(raw)).toBe(snap);
    expect(norm(undefined)).toEqual(backdropDefaults());
    expect(norm(null)).toEqual(backdropDefaults());
    expect(norm('строка')).toEqual(backdropDefaults());
    expect(norm({ accent: '#abc' }).accent).toBe('#aabbcc');
    expect(norm({ style: 'circle', photo: 'portrait' }).photo).toBe('portrait');
    // NaN/Infinity не ломают
    const weird = norm({ style: NaN, scheme: Infinity as unknown as string, format: null, photo: 42 });
    expect(weird).toEqual(backdropDefaults());
  });

  it('фото с доски: node:<id> и запасной вариант', () => {
    const withImg = doc({
      nodes: [
        {
          id: 'im_1',
          type: 'image',
          name: 'Фото',
          x: 0,
          y: 0,
          w: 200,
          h: 120,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          src: 'https://example.test/pic.jpg'
        } as unknown as SceneNode
      ]
    });
    expect(resolveBackdropPhoto('node:im_1', 'plate', withImg)).toEqual({
      id: 'node:im_1',
      src: 'https://example.test/pic.jpg'
    });
    expect(norm({ photo: 'node:im_1' }, withImg).photo).toBe('node:im_1');
    // узла нет или это не картинка — падаем на авто
    expect(norm({ photo: 'node:missing' }, withImg).photo).toBe('auto');
    expect(norm({ photo: 'node:im_1' }).photo).toBe('auto');
    const fallback = resolveBackdropPhoto('нет', 'circle', withImg);
    expect(fallback.id).toBe(backdropStyle('circle').photo);
    expect(fallback.src).toMatch(/^\/photos\//);
  });
});

describe('подложки: сборка', () => {
  it('все 168 вариантов собираются: только rect/ellipse/image, конечные координаты, уникальные id', () => {
    const types = new Set<string>();
    for (const s of BACKDROP_STYLES) {
      for (const sc of BACKDROP_SCHEMES) {
        const art = backdropArt({ style: s.id, scheme: sc.id, format: 'card', photo: 'auto', accent: '' });
        expect(art.style).toBe(s.id);
        expect(art.scheme).toBe(sc.id);
        expect(art.w).toBe(960);
        expect(art.h).toBe(1200);
        expect(art.title).toContain(s.label);
        expect(art.title).toContain(sc.label);
        expect(art.background).toMatch(HEX);
        expect(art.nodes.length).toBeGreaterThanOrEqual(2);
        expect(art.nodes.some((n) => n.type === 'image'), s.id + '/' + sc.id + ' фото').toBe(true);
        const ids = new Set<string>();
        for (const n of art.nodes) {
          types.add(n.type);
          expect(ALLOWED.has(n.type), s.id + ' ' + n.type).toBe(true);
          for (const v of [n.x, n.y, n.w, n.h]) expect(Number.isFinite(v)).toBe(true);
          expect(n.w).toBeGreaterThan(0);
          expect(n.h).toBeGreaterThan(0);
          expect(ids.has(n.id)).toBe(false);
          ids.add(n.id);
        }
        // никаких лишних полей вне базовых
        for (const n of flat(art.nodes)) {
          if (n.type === 'image') expect(typeof (n as { src?: unknown }).src).toBe('string');
        }
      }
    }
    expect([...types].sort()).toEqual(['ellipse', 'image', 'rect']);
  });

  it('один вариант — одинаковая геометрия при повторном вызове (id новые)', () => {
    const a = backdropArt(settings({ style: 'split', scheme: 'sky', format: 'wide', photo: 'arch' }));
    const b = backdropArt(settings({ style: 'split', scheme: 'sky', format: 'wide', photo: 'arch' }));
    const strip = (art: typeof a) => art.nodes.map((n) => ({ ...n, id: '' }));
    expect(strip(a)).toEqual(strip(b));
    expect(a.nodes[0].id).not.toBe(b.nodes[0].id);
    expect(a.nodes.every((n) => n.id.startsWith('bd_'))).toBe(true);
  });

  it('форматы задают размер холста', () => {
    for (const f of BACKDROP_FORMATS) {
      const art = backdropArt(settings({ format: f.id }));
      expect(art.w).toBe(f.w);
      expect(art.h).toBe(f.h);
      // всё фото внутри холста
      const imgs = art.nodes.filter((n) => n.type === 'image');
      for (const im of imgs) {
        expect(im.x).toBeGreaterThanOrEqual(0);
        expect(im.y).toBeGreaterThanOrEqual(0);
        expect(im.x + im.w).toBeLessThanOrEqual(f.w + 0.5);
        expect(im.y + im.h).toBeLessThanOrEqual(f.h + 0.5);
      }
    }
  });

  it('свой акцент меняет цвет декора, пустой — возвращает акцент схемы', () => {
    const base = backdropArt(settings({ style: 'plate', scheme: 'lemon', accent: '' }));
    const over = backdropArt(settings({ style: 'plate', scheme: 'lemon', accent: '#12AB34' }));
    const json1 = JSON.stringify(base.nodes);
    const json2 = JSON.stringify(over.nodes);
    expect(json1).not.toBe(json2);
    expect(json2.toLowerCase()).toContain('#12ab34');
    // вход не мутируется
    const s = settings({ style: 'ribbon', scheme: 'olive', format: 'story', accent: '#0000FF' });
    const snap = JSON.stringify(s);
    backdropArt(s);
    norm(s);
    expect(JSON.stringify(s)).toBe(snap);
  });

  it('мусорные настройки не роняют сборку', () => {
    const bad = { style: 'zzz', scheme: 42, format: NaN, photo: {}, accent: '#нецвет' } as unknown as BackdropSettings;
    const art = backdropArt(bad);
    expect(art.w).toBeGreaterThan(0);
    expect(art.h).toBeGreaterThan(0);
    expect(art.nodes.length).toBeGreaterThan(1);
    expect(() => backdropArt({} as BackdropSettings)).not.toThrow();
  });
});

describe('подложки: применение к доске', () => {
  it('applyBackdrop кладёт фрейм с детьми и запоминает настройки', () => {
    const before = doc();
    const snap = JSON.stringify(before);
    const res = applyBackdrop(before, { style: 'tilt', scheme: 'berry', format: 'card', photo: 'city', accent: '' });
    expect(JSON.stringify(before)).toBe(snap);
    expect(res.frameId).toMatch(/^fr_/);
    expect(res.log.length).toBe(1);
    expect(res.log[0]).toContain('Подложка');
    expect(res.doc.nodes.length).toBe(1);
    const frame = res.doc.nodes[0] as unknown as { id: string; type: string; name: string; w: number; h: number; children: SceneNode[] };
    expect(frame.id).toBe(res.frameId);
    expect(frame.type).toBe('frame');
    expect(frame.name.startsWith(BACKDROP_SHEET_PREFIX)).toBe(true);
    expect(frame.name).toContain('Под углом');
    expect(frame.w).toBe(960);
    expect(frame.h).toBe(1200);
    expect(Array.isArray(frame.children)).toBe(true);
    expect(frame.children.length).toBeGreaterThan(1);
    expect(frame.children.every((c) => ALLOWED.has(c.type))).toBe(true);
    expect(res.doc.backdrop).toEqual({ style: 'tilt', scheme: 'berry', format: 'card', photo: 'city', accent: '' });
  });

  it('новый фрейм встаёт под существующим содержимым, явные x/y уважаются', () => {
    const base = doc({
      nodes: [
        {
          id: 'r_1',
          type: 'rect',
          name: 'Плашка',
          x: 100,
          y: 100,
          w: 300,
          h: 200,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          fill: '#111111'
        } as unknown as SceneNode
      ]
    });
    const res = applyBackdrop(base, { style: 'plate', format: 'card' });
    const frame = res.doc.nodes.find((n) => n.id === res.frameId)!;
    expect(frame.x).toBe(100);
    expect(frame.y).toBeGreaterThanOrEqual(300);
    const placed = applyBackdrop(base, { style: 'plate' }, { x: 10, y: 20 });
    const f2 = placed.doc.nodes.find((n) => n.id === placed.frameId)!;
    expect(f2.x).toBe(10);
    expect(f2.y).toBe(20);
    // дети сдвинуты вместе с фреймом
    const child = (f2 as unknown as { children: SceneNode[] }).children[0];
    const art = backdropArt({ ...backdropDefaults(), ...(placed.doc.backdrop ?? {}) });
    expect(child.x).toBe(10 + art.nodes[0].x);
    expect(child.y).toBe(20 + art.nodes[0].y);
  });

  it('шаг генератора kind: backdrop работает через applyGenerateStep и applyBackdropStep', () => {
    const a = applyBackdropStep(doc(), { style: 'circle', scheme: 'mint', format: 'square' });
    expect(a.doc.nodes.length).toBe(1);
    expect(a.doc.backdrop?.style).toBe('circle');
    expect(a.doc.backdrop?.scheme).toBe('mint');
    const b = applyGenerateStep(doc(), { op: 'generate', kind: 'backdrop', style: 'outline', scheme: 'midnight', format: 'story', x: 5, y: 7 });
    expect(b.doc.nodes.length).toBe(1);
    expect(b.doc.nodes[0].x).toBe(5);
    expect(b.doc.nodes[0].y).toBe(7);
    expect(b.doc.backdrop?.style).toBe('outline');
    expect(b.doc.backdrop?.format).toBe('story');
    expect(b.log.length).toBeGreaterThan(0);
  });

  it('повторное применение сохраняет прежние настройки для незаданных полей', () => {
    const first = applyBackdrop(doc(), { style: 'dots', scheme: 'sunset', format: 'wide' });
    const second = applyBackdrop(first.doc, { scheme: 'steel' });
    expect(second.doc.backdrop?.style).toBe('dots');
    expect(second.doc.backdrop?.scheme).toBe('steel');
    expect(second.doc.backdrop?.format).toBe('wide');
    expect(second.doc.nodes.length).toBe(2);
  });
});

describe('подложки: экспорт', () => {
  it('backdropHtml — автономный HTML5 со встроенным SVG', () => {
    const html = backdropHtml(settings({ style: 'frame', scheme: 'sand', format: 'wide' }));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<svg');
    expect(html).toContain('viewBox="0 0 1440 900"');
    expect(html).toContain('lang="ru"');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/href="https?:/);
    expect(html).not.toMatch(/src="https?:/);
    const own = backdropHtml(settings({ style: 'tilt', format: 'square' }), undefined, {
      title: '<Тест> & "кавычки"'
    });
    expect(own).toContain('&lt;Тест&gt; &amp; &quot;кавычки&quot;');
    expect(own).toContain('viewBox="0 0 1080 1080"');
  });
});

describe('подложки: плагин', () => {
  const plugin = BUILTIN_PLUGINS.find((p) => p.id === 'plug_backdrop')!;

  it('плагин зарегистрирован со всеми полями', () => {
    expect(plugin).toBeTruthy();
    expect(plugin.name).toBe('Подложки для фото');
    expect(plugin.description.length).toBeLessThanOrEqual(300);
    expect(plugin.when.length).toBeLessThanOrEqual(240);
    expect(plugin.sheetHint?.length ?? 0).toBeLessThanOrEqual(300);
    expect(plugin.params?.length).toBe(5);
    expect(plugin.params?.map((p) => p.id)).toEqual(['style', 'scheme', 'format', 'photo', 'accent']);
    const styleParam = plugin.params!.find((p) => p.id === 'style')!;
    expect(styleParam.options?.map((o) => o.value)).toEqual(BACKDROP_STYLES.map((s) => s.id));
    const schemeParam = plugin.params!.find((p) => p.id === 'scheme')!;
    expect(schemeParam.options?.length).toBe(14);
    expect(schemeParam.options?.map((o) => o.value)).toEqual(BACKDROP_SCHEMES.map((s) => s.id));
    const formatParam = plugin.params!.find((p) => p.id === 'format')!;
    expect(formatParam.options?.length).toBe(6);
    const photoParam = plugin.params!.find((p) => p.id === 'photo')!;
    expect(photoParam.options?.length).toBe(17);
    expect(photoParam.options?.[0].value).toBe('auto');
    expect(plugin.presets?.length).toBe(12);
    for (const pr of plugin.presets ?? []) {
      expect(Object.keys(pr.values).sort()).toEqual(['accent', 'format', 'photo', 'scheme', 'style']);
      expect(BACKDROP_STYLES.some((s) => s.id === pr.values.style), pr.id).toBe(true);
      expect(BACKDROP_SCHEMES.some((s) => s.id === pr.values.scheme), pr.id).toBe(true);
      expect(BACKDROP_FORMATS.some((f) => f.id === pr.values.format), pr.id).toBe(true);
      expect(pr.values.photo === 'auto' || BACKDROP_PHOTOS.some((p) => p.id === pr.values.photo), pr.id).toBe(true);
    }
    expect(sanitizeParams(plugin.params).length).toBe(5);
    expect(sanitizePresets(plugin.presets, plugin.params!).length).toBe(12);
    expect(plugin.ops?.length).toBe(1);
    expect((plugin.ops![0] as unknown as { kind: string }).kind).toBe('backdrop');
    expect(plugin.tags?.length).toBeLessThanOrEqual(10);
    expect(plugin.version).toBe(1);
    expect(plugin.author).toBe('builtin');
  });

  it('значения по умолчанию и пресеты подставляются в шаг без шаблонов', () => {
    const def = pluginDefaults(plugin);
    expect(def.style).toBe('plate');
    expect(def.scheme).toBe('lemon');
    expect(def.format).toBe('card');
    expect(def.photo).toBe('auto');
    expect(def.accent).toBe('');
    const ops1 = resolvePluginOps(plugin, def);
    expect(ops1.length).toBe(1);
    expect((ops1[0] as unknown as { kind: string }).kind).toBe('backdrop');
    expect((ops1[0] as unknown as { style: string }).style).toBe('plate');
    // каждый пресет даёт рабочую подложку
    for (const pr of plugin.presets ?? []) {
      const ops = resolvePluginOps(plugin, pr.values);
      const step = ops[0] as unknown as Record<string, unknown>;
      expect(JSON.stringify(step)).not.toContain('{{');
      const res = applyGenerateStep(doc(), { ...(step as unknown as { op: 'generate'; kind: string }) });
      expect(res.doc.nodes.length, pr.id).toBe(1);
      expect(res.doc.backdrop?.style).toBe(pr.values.style);
      expect(res.doc.backdrop?.scheme).toBe(pr.values.scheme);
      expect(res.doc.backdrop?.format).toBe(pr.values.format);
    }
  });

  it('контракт инструментов укладывается в лимит и знает про backdrop', () => {
    const len = toolContract().length;
    expect(len).toBeLessThan(9600);
    expect(toolContract()).toContain('backdrop');
  });
});
