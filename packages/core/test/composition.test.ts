import { describe, expect, it } from 'vitest';
import {
  COMP_LAYOUTS,
  COMP_PHOTOS,
  COMP_REFERENCES,
  COMP_SHEET_PREFIX,
  BUILTIN_PLUGINS,
  applyComposition,
  applyCompositionStep,
  applyGenerateStep,
  compContent,
  compReference,
  compositionArt,
  compositionCount,
  compositionDefaults,
  compositionHtml,
  compositionVariantId,
  normalizeComposition as norm,
  toolContract
} from '../src/index';
import type { CompLayoutId, CompositionSettings } from '../src/comp-types';
import type { Document, SceneNode } from '../src/types';
import { pluginDefaults, resolvePluginOps, sanitizeParams, sanitizePresets } from '../src/plugins';

const HEX = /^#[0-9a-f]{6}$/;
const ALLOWED = new Set(['rect', 'ellipse', 'text', 'image']);

function doc(over: Partial<Document> = {}): Document {
  return { version: 1, size: { w: 900, h: 1273 }, background: '#ffffff', nodes: [], ...over };
}

function settings(over: Partial<CompositionSettings> = {}): CompositionSettings {
  return { ...compositionDefaults(), ...over };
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

describe('композиции: референсы', () => {
  it('24 референса с уникальными id и валидными полями', () => {
    expect(COMP_REFERENCES.length).toBe(24);
    const ids = new Set(COMP_REFERENCES.map((r) => r.id));
    expect(ids.size).toBe(24);
    expect(COMP_REFERENCES[0].id).toBe('apple');
    expect(COMP_REFERENCES.some((r) => r.id === 'nike')).toBe(true);
    const themes = new Set(COMP_REFERENCES.map((r) => r.theme));
    expect(themes.has('light')).toBe(true);
    expect(themes.has('dark')).toBe(true);
    const media = new Set(COMP_REFERENCES.map((r) => r.media));
    expect(media.has('photo')).toBe(true);
    expect(media.has('ui')).toBe(true);
    expect(media.has('abstract')).toBe(true);
    const heroes = new Set(COMP_REFERENCES.map((r) => r.hero));
    expect(heroes.has('center')).toBe(true);
    expect(heroes.has('split')).toBe(true);
    expect(heroes.has('cover')).toBe(true);
    expect(heroes.has('stack')).toBe(true);
    const buttons = new Set(COMP_REFERENCES.map((r) => r.button));
    expect(buttons.has('solid')).toBe(true);
    expect(buttons.has('outline')).toBe(true);
    expect(buttons.has('pill')).toBe(true);

    for (const r of COMP_REFERENCES) {
      expect(r.id).toMatch(/^[a-z0-9-]+$/);
      expect(r.brand.length).toBeGreaterThan(1);
      expect(r.site).toMatch(/^[a-z0-9.-]+\.[a-z]{2,}$/);
      expect(r.label.length).toBeGreaterThan(1);
      expect(r.hint.length).toBeGreaterThan(8);
      expect(r.hint.length).toBeLessThanOrEqual(200);
      expect(r.tags.length).toBeGreaterThanOrEqual(3);
      expect(r.tags.length).toBeLessThanOrEqual(4);
      for (const k of ['bg', 'surface', 'text', 'muted', 'line', 'accent', 'accent2', 'onAccent'] as const) {
        expect(r.palette[k], r.id + ' ' + k).toMatch(HEX);
      }
      expect(r.headingFont.length).toBeGreaterThan(3);
      expect(r.bodyFont.length).toBeGreaterThan(3);
      expect(r.headingWeight).toBeGreaterThanOrEqual(400);
      expect(r.headingWeight).toBeLessThanOrEqual(900);
      expect(['none', 'upper']).toContain(r.headingCase);
      expect(Number.isFinite(r.headingTracking)).toBe(true);
      expect(r.radius).toBeGreaterThanOrEqual(0);
      expect(r.radius).toBeLessThanOrEqual(40);
      expect(['airy', 'compact', 'bold']).toContain(r.density);
    }
  });

  it('compReference находит по id и не падает на мусоре', () => {
    const nike = compReference('nike');
    expect(nike.brand).toBe('Nike');
    expect(compReference('нет-такого').id).toBe('apple');
    expect(compReference(undefined).id).toBe('apple');
    expect(compReference(42 as unknown as string).id).toBe('apple');
    expect(compReference(null).id).toBe('apple');
  });

  it('вход не мутируется', () => {
    const before = JSON.stringify(COMP_REFERENCES);
    compReference('stripe');
    const s = settings({ layout: 'promo', reference: 'nike' });
    const snap = JSON.stringify(s);
    compositionArt(s);
    norm(s);
    expect(JSON.stringify(COMP_REFERENCES)).toBe(before);
    expect(JSON.stringify(s)).toBe(snap);
  });
});

describe('композиции: каталог и сборка', () => {
  it('8 типов, 192 варианта, размеры по типам', () => {
    expect(COMP_LAYOUTS.map((l) => l.id)).toEqual(['hero', 'split', 'catalog', 'portfolio', 'pricing', 'about', 'app', 'promo']);
    expect(compositionCount()).toBe(192);
    expect(compositionVariantId('hero', 'apple')).toBe('hero:apple');
    expect(COMP_PHOTOS.length).toBeGreaterThanOrEqual(10);
    for (const p of COMP_PHOTOS) {
      expect(p.src).toBe('/photos/' + p.id + '.jpg');
      expect(p.label.length).toBeGreaterThan(2);
    }
    const prom = COMP_LAYOUTS.find((l) => l.id === 'promo')!;
    expect([prom.w, prom.h]).toEqual([1080, 1080]);
  });

  it('compositionDefaults: пустой док и док с названием из CMS', () => {
    const d0 = compositionDefaults();
    expect(d0.layout).toBe('hero');
    expect(d0.reference).toBe('apple');
    expect(d0.brand).toBe('');
    expect(d0.photo).toBe('auto');
    expect(d0.accent).toBe('');
    const d1 = compositionDefaults(doc({ cms: { title: 'Северный дом' } }));
    expect(d1.brand).toBe('Северный дом');
    expect(d1.brand.length).toBeLessThanOrEqual(40);
  });

  it('normalizeComposition: мусор → дефолты, валидные поля сохраняются', () => {
    expect(norm(null)).toEqual(compositionDefaults());
    expect(norm('строка')).toEqual(compositionDefaults());
    expect(norm({ layout: 'нет', reference: 'нет', photo: 'нет', accent: 'зелёный' })).toMatchObject({
      layout: 'hero',
      reference: 'apple',
      photo: 'auto',
      accent: ''
    });
    const ok = norm({
      layout: 'pricing',
      reference: 'vercel',
      brand: '  Акме  ',
      title: 'x'.repeat(300),
      subtitle: 'y'.repeat(400),
      cta: 'z'.repeat(80),
      photo: 'coffee',
      accent: '#ABC'
    });
    expect(ok.layout).toBe('pricing');
    expect(ok.reference).toBe('vercel');
    expect(ok.brand).toBe('Акме');
    expect(ok.title.length).toBe(120);
    expect(ok.subtitle.length).toBe(200);
    expect(ok.cta.length).toBe(28);
    expect(ok.photo).toBe('coffee');
    expect(ok.accent).toBe('#aabbcc');
    const wrongTypes = norm({ layout: 42, reference: { a: 1 }, brand: null, title: 7, photo: [] });
    expect(wrongTypes.layout).toBe('hero');
    expect(wrongTypes.reference).toBe('apple');
    expect(wrongTypes.brand).toBe('');
    expect(wrongTypes.title).toBe('');
    expect(wrongTypes.photo).toBe('auto');
  });

  it('compContent: осмысленные дефолты для каждого типа и галерея из 6 фото', () => {
    for (const l of COMP_LAYOUTS) {
      const c1 = compContent(settings({ layout: l.id }));
      expect(c1.title.length, l.id).toBeGreaterThan(8);
      expect(c1.subtitle.length, l.id).toBeGreaterThan(10);
      expect(c1.cta.length, l.id).toBeGreaterThan(2);
      expect(c1.brand).toBe('НОРД');
      expect(c1.nav.length).toBeGreaterThanOrEqual(3);
      expect(c1.gallery.length).toBe(6);
      expect(new Set(c1.gallery).size).toBe(6);
      expect(c1.gallery[0]).toBe(c1.photo);
      expect(c1.photo.startsWith('/photos/')).toBe(true);
    }
    const custom = compContent(settings({ layout: 'hero', brand: 'Ладога', title: 'Свой заголовок', subtitle: 'Свой текст', cta: 'Жми', photo: 'coffee' }));
    expect(custom.brand).toBe('Ладога');
    expect(custom.title).toBe('Свой заголовок');
    expect(custom.subtitle).toBe('Свой текст');
    expect(custom.cta).toBe('Жми');
    expect(custom.photo).toBe('/photos/coffee.jpg');
    expect(custom.gallery[0]).toBe('/photos/coffee.jpg');
  });

  it('compositionArt: все 8 типов × 24 референса дают корректные узлы', () => {
    for (const layout of COMP_LAYOUTS) {
      for (const ref of COMP_REFERENCES) {
        const s = settings({ layout: layout.id as CompLayoutId, reference: ref.id, brand: 'Акме' });
        const art = compositionArt(s);
        expect(art.layout, layout.id + '/' + ref.id).toBe(layout.id);
        expect(art.reference).toBe(ref.id);
        expect(art.w).toBe(layout.w);
        expect(art.h).toBe(layout.h);
        expect(art.background, ref.id).toBe(ref.palette.bg);
        expect(art.title).toContain('Акме');
        expect(art.title.length).toBeLessThanOrEqual(120);
        expect(art.nodes.length, layout.id + '/' + ref.id).toBeGreaterThanOrEqual(12);
        const ids = new Set<string>();
        for (const n of art.nodes) {
          const where = layout.id + '/' + ref.id + ' ' + n.name;
          expect(ALLOWED.has(n.type), where + ' тип ' + n.type).toBe(true);
          expect(ids.has(n.id), where + ' дубль id').toBe(false);
          ids.add(n.id);
          for (const v of [n.x, n.y, n.w, n.h, n.rotation, n.opacity]) {
            expect(Number.isFinite(v), where + ' не число').toBe(true);
          }
          expect(n.w, where).toBeGreaterThan(0);
          expect(n.h, where).toBeGreaterThan(0);
          // декоративные пятна (opacity ≤ 0.25) по спеке могут выходить за край холста
          if (n.opacity > 0.25) {
            expect(n.x, where + ' x<0').toBeGreaterThanOrEqual(-1);
            expect(n.y, where + ' y<0').toBeGreaterThanOrEqual(-1);
            expect(n.x + n.w, where + ' выход вправо').toBeLessThanOrEqual(art.w + 4);
            expect(n.y + n.h, where + ' выход вниз').toBeLessThanOrEqual(art.h + 4);
          }
          expect(n.visible).toBe(true);
          expect(n.locked).toBe(false);
          if (n.fill !== null && n.fill !== undefined) {
            expect(n.fill).not.toContain('gradient');
            expect(n.fill).not.toBe('transparent');
          }
          if (n.type === 'text') {
            const t = n as SceneNode & { text: string; fontSize: number; fontWeight: number; fontFamily: string; lineHeight: number };
            expect(typeof t.text).toBe('string');
            expect(t.text.length, where).toBeGreaterThan(0);
            expect(Number.isFinite(t.fontSize)).toBe(true);
            expect(t.fontSize).toBeGreaterThanOrEqual(8);
            expect(Number.isFinite(t.lineHeight)).toBe(true);
            expect(typeof t.fontFamily).toBe('string');
            expect(['left', 'center', 'right']).toContain((n as { align: string }).align);
          }
          if (n.type === 'image') {
            const im = n as SceneNode & { src: string };
            expect(im.src.startsWith('/photos/'), where).toBe(true);
            expect((n as { fit?: string }).fit).toBe('cover');
          }
        }
      }
    }
  });

  it('акцентный цвет переопределяет палитру референса', () => {
    const base = compositionArt(settings({ layout: 'hero', reference: 'apple' }));
    const over = compositionArt(settings({ layout: 'hero', reference: 'apple', accent: '#ff0000' }));
    const countFill = (nodes: SceneNode[], fill: string): number => nodes.filter((n) => n.fill === fill).length;
    expect(countFill(over.nodes, '#ff0000')).toBeGreaterThan(countFill(base.nodes, '#ff0000'));
    expect(countFill(over.nodes, '#0071e3')).toBe(0);
  });

  it('капс референса применяется к заголовкам (Nike)', () => {
    const art = compositionArt(settings({ layout: 'promo', reference: 'nike', title: 'Открытая студия' }));
    const texts = art.nodes.filter((n) => n.type === 'text').map((n) => String((n as { text: string }).text));
    const joined = texts.join(' ');
    expect(joined).toContain('ОТКРЫТАЯ');
    expect(joined).not.toContain('Открытая');
  });

  it('длинный заголовок переносится и не выходит за холст', () => {
    const art = compositionArt(settings({ layout: 'hero', reference: 'apple', title: 'Очень длинный заголовок который должен переноситься на несколько строк и не вылезать за границы' }));
    for (const n of art.nodes) {
      if (n.opacity <= 0.25) continue;
      expect(n.x + n.w).toBeLessThanOrEqual(art.w + 4);
      expect(n.y + n.h).toBeLessThanOrEqual(art.h + 4);
    }
  });
});

describe('композиции: применение на доску', () => {
  it('applyComposition добавляет фрейм с детьми и сохраняет настройки', () => {
    const d0 = doc();
    const res = applyComposition(d0, { layout: 'split', reference: 'stripe', brand: 'Тест' });
    expect(d0.nodes.length, 'вход не мутирован').toBe(0);
    const frame = res.doc.nodes.find((n) => n.id === res.frameId)!;
    expect(frame).toBeTruthy();
    expect(frame.type).toBe('frame');
    expect(frame.name.startsWith(COMP_SHEET_PREFIX)).toBe(true);
    expect(frame.name).toContain('Stripe');
    expect(frame.x).toBe(0);
    expect(frame.y).toBe(0);
    const art = compositionArt(res.doc.composition as CompositionSettings);
    expect(frame.w).toBe(art.w);
    expect(frame.h).toBe(art.h);
    expect(frame.fill).toBe(art.background);
    const kids = (frame as unknown as { children: SceneNode[] }).children;
    expect(kids.length).toBe(art.nodes.length);
    const fl = flat(res.doc.nodes);
    const ids = new Set(fl.map((n) => n.id));
    expect(ids.size).toBe(fl.length);
    expect(res.doc.composition?.layout).toBe('split');
    expect(res.doc.composition?.reference).toBe('stripe');
    expect(res.doc.composition?.brand).toBe('Тест');
    expect(res.log.length).toBe(1);
    expect(res.log[0]).toContain('Stripe');
    // дети лежат внутри холста фрейма
    for (const k of kids) {
      if (k.opacity <= 0.25) continue;
      expect(k.x).toBeGreaterThanOrEqual(-1);
      expect(k.y).toBeGreaterThanOrEqual(-1);
      expect(k.x + k.w).toBeLessThanOrEqual(frame.w + frame.x + 4);
      expect(k.y + k.h).toBeLessThanOrEqual(frame.h + frame.y + 4);
    }
  });

  it('несколько композиций встают одна под другой без наложения', () => {
    let d = doc();
    const r1 = applyComposition(d, { layout: 'hero', reference: 'apple' });
    d = r1.doc;
    const r2 = applyComposition(d, { layout: 'promo', reference: 'nike' });
    d = r2.doc;
    const f1 = d.nodes.find((n) => n.id === r1.frameId)!;
    const f2 = d.nodes.find((n) => n.id === r2.frameId)!;
    expect(f2.y).toBeGreaterThanOrEqual(f1.y + f1.h + 100);
    expect(r2.doc.nodes.filter((n) => n.type === 'frame').length).toBe(2);
  });

  it('applyComposition с явными координатами и с прошлой композицией из doc', () => {
    const d = doc({
      composition: { layout: 'about', reference: 'kinfolk', brand: 'Ладога', title: 'О нас' }
    });
    const res = applyComposition(d, undefined, { x: 500, y: 300 });
    const frame = res.doc.nodes.find((n) => n.id === res.frameId)!;
    expect(frame.x).toBe(500);
    expect(frame.y).toBe(300);
    expect(res.doc.composition?.layout).toBe('about');
    expect(res.doc.composition?.reference).toBe('kinfolk');
  });

  it('applyCompositionStep читает поля шага и не падает на мусоре', () => {
    const res = applyCompositionStep(doc(), {
      op: 'generate',
      kind: 'composition',
      layout: 'promo',
      reference: 'nike',
      brand: 'Тест',
      title: 'Привет',
      photo: 'coffee',
      accent: '#112233'
    });
    const frame = res.doc.nodes.find((n) => n.type === 'frame')!;
    expect(frame.name).toContain('Nike');
    expect(res.doc.composition?.layout).toBe('promo');
    expect(res.doc.composition?.reference).toBe('nike');
    expect(res.doc.composition?.brand).toBe('Тест');
    expect(res.doc.composition?.photo).toBe('coffee');
    expect(res.doc.composition?.accent).toBe('#112233');
    const texts = flat(res.doc.nodes).filter((n) => n.type === 'text').map((n) => String((n as { text: string }).text));
    expect(texts.join(' ')).toContain('ПРИВЕТ');

    const bad = applyCompositionStep(doc(), { op: 'generate', kind: 'composition', layout: '???', reference: 42, title: {} });
    expect(bad.doc.composition?.layout).toBe('hero');
    expect(bad.doc.composition?.reference).toBe('apple');
    expect(bad.doc.nodes.length).toBe(1);
  });

  it('applyGenerateStep маршрутизирует kind composition', () => {
    const res = applyGenerateStep(doc(), { op: 'generate', kind: 'composition', layout: 'catalog', reference: 'airbnb' });
    expect(res.doc.nodes.length).toBe(1);
    expect(res.doc.nodes[0].type).toBe('frame');
    expect(res.doc.composition?.layout).toBe('catalog');
    expect(res.log.length).toBeGreaterThan(0);
  });

  it('compositionHtml: автономный HTML5 со встроенным SVG', () => {
    const html = compositionHtml(settings({ layout: 'hero', reference: 'apple', brand: 'Акме', title: 'Заголовок' }));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<svg');
    expect(html).toContain('viewBox="0 0 1440 900"');
    expect(html).toContain('lang="ru"');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/href="https?:/);
    expect(html).not.toMatch(/src="https?:/);
    const withTitle = compositionHtml(settings({ layout: 'promo', reference: 'nike', brand: 'A&B' }), { title: '<Тест> & "кавычки"' });
    expect(withTitle).toContain('&lt;Тест&gt; &amp; &quot;кавычки&quot;');
    expect(withTitle).toContain('viewBox="0 0 1080 1080"');
  });
});

describe('композиции: плагин', () => {
  const plugin = BUILTIN_PLUGINS.find((p) => p.id === 'plug_composition')!;

  it('плагин зарегистрирован со всеми полями', () => {
    expect(plugin).toBeTruthy();
    expect(plugin.name).toBe('Дизайнерские композиции');
    expect(plugin.description.length).toBeLessThanOrEqual(300);
    expect(plugin.params?.length).toBe(8);
    expect(plugin.params?.map((p) => p.id)).toEqual(['layout', 'reference', 'brand', 'title', 'subtitle', 'cta', 'photo', 'accent']);
    const layoutParam = plugin.params!.find((p) => p.id === 'layout')!;
    expect(layoutParam.options?.map((o) => o.value)).toEqual(COMP_LAYOUTS.map((l) => l.id));
    const refParam = plugin.params!.find((p) => p.id === 'reference')!;
    expect(refParam.options?.length).toBe(24);
    expect(refParam.options?.map((o) => o.value)).toEqual(COMP_REFERENCES.map((r) => r.id));
    expect(plugin.presets?.length).toBe(12);
    for (const pr of plugin.presets ?? []) {
      expect(pr.values.layout, pr.id).toBeTruthy();
      expect(pr.values.reference, pr.id).toBeTruthy();
      expect(Object.keys(pr.values).sort()).toEqual(['accent', 'brand', 'cta', 'layout', 'photo', 'reference', 'subtitle', 'title']);
    }
    expect(sanitizeParams(plugin.params).length).toBe(8);
    expect(sanitizePresets(plugin.presets, plugin.params!).length).toBe(12);
    expect(plugin.ops?.length).toBe(1);
    expect((plugin.ops![0] as unknown as { kind: string }).kind).toBe('composition');
  });

  it('значения по умолчанию и пресеты подставляются в шаг', () => {
    const def = pluginDefaults(plugin);
    expect(def.layout).toBe('hero');
    expect(def.reference).toBe('apple');
    expect(def.photo).toBe('auto');
    expect(def.accent).toBe('');
    const ops1 = resolvePluginOps(plugin, def);
    expect(ops1.length).toBe(1);
    expect((ops1[0] as unknown as { kind: string }).kind).toBe('composition');
    expect((ops1[0] as unknown as { layout: string }).layout).toBe('hero');
    const promo = plugin.presets!.find((p) => p.values.layout === 'promo') ?? plugin.presets![0];
    const ops2 = resolvePluginOps(plugin, promo.values);
    expect((ops2[0] as unknown as { layout: string }).layout).toBe(promo.values.layout);
    expect((ops2[0] as unknown as { reference: string }).reference).toBe(promo.values.reference);
    // Шаг плагина не содержит незаполненных шаблонов
    expect(JSON.stringify(ops2[0])).not.toContain('{{');
  });

  it('контракт инструментов всё ещё укладывается в лимит', () => {
    const len = toolContract().length;
    expect(len).toBeLessThan(9600);
    expect(toolContract()).toContain('composition');
  });
});
