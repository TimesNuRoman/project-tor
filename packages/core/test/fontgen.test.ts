import { describe, expect, it } from 'vitest';
import {
  FONTGEN_GLYPH_COUNT,
  FONTGEN_SAMPLE,
  FONTGEN_STYLES,
  buildFontGenGlyphs,
  buildFontGenTtf,
  fontGenCssFamily,
  fontGenFamily,
  fontGenRng,
  fontGenStyleLabel,
  isFontGenRecipe,
  isFontGenStyle,
  normalizeFontGenRecipe,
  randomFontGenRecipe,
  rerollFontGenRecipe
} from '../src/fontgen';
import { exportHtml } from '../src/export/html';

const NOW = 1700000000000;

function u16(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}
function i16(b: Uint8Array, o: number): number {
  const v = u16(b, o);
  return v & 0x8000 ? v - 0x10000 : v;
}
function u32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function sum32(b: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < b.length; i += 4) {
    s = (s + (((b[i] << 24) | ((b[i + 1] || 0) << 16) | ((b[i + 2] || 0) << 8) | (b[i + 3] || 0)) >>> 0)) >>> 0;
  }
  return s >>> 0;
}

function tables(ttf: Uint8Array): Record<string, { offset: number; length: number; sum: number }> {
  const out: Record<string, { offset: number; length: number; sum: number }> = {};
  const n = u16(ttf, 4);
  for (let i = 0; i < n; i++) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(ttf[p], ttf[p + 1], ttf[p + 2], ttf[p + 3]);
    out[tag] = { sum: u32(ttf, p + 4), offset: u32(ttf, p + 8), length: u32(ttf, p + 12) };
  }
  return out;
}

/** Поиск глифа по коду в cmap формата 4 (как это делает рендерер). */
function cmapLookup(ttf: Uint8Array, cmapOff: number, cp: number): number {
  const nSub = u16(ttf, cmapOff + 2);
  let off = 0;
  for (let s = 0; s < nSub; s++) {
    const rec = cmapOff + 4 + s * 8;
    const plat = u16(ttf, rec);
    const enc = u16(ttf, rec + 2);
    if (plat === 3 && enc === 1) off = cmapOff + u32(ttf, rec + 4);
  }
  if (!off || u16(ttf, off) !== 4) return 0;
  const segCount = u16(ttf, off + 6) / 2;
  const endBase = off + 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;
  for (let i = 0; i < segCount; i++) {
    const end = u16(ttf, endBase + i * 2);
    const start = u16(ttf, startBase + i * 2);
    if (cp >= start && cp <= end) {
      const delta = i16(ttf, deltaBase + i * 2);
      const ro = u16(ttf, rangeBase + i * 2);
      if (ro !== 0) return 0;
      return (cp + delta) & 0xffff;
    }
  }
  return 0;
}

describe('fontgen: рецепт и стили', () => {
  it('есть 7 стилей и русские подписи', () => {
    expect(FONTGEN_STYLES.length).toBe(7);
    const ids = FONTGEN_STYLES.map((s) => s.id);
    expect(ids).toEqual(['ribbon', 'blob', 'pixel', 'inline', 'stencil', 'extrude', 'rough']);
    for (const s of FONTGEN_STYLES) {
      expect(s.label.length).toBeGreaterThan(2);
      expect(fontGenStyleLabel(s.id)).toBe(s.label);
      expect(isFontGenStyle(s.id)).toBe(true);
    }
    expect(isFontGenStyle('nope')).toBe(false);
    expect(isFontGenStyle(null)).toBe(false);
  });

  it('случайный рецепт детерминирован по зерну и держит параметры в рамках', () => {
    const a = randomFontGenRecipe(4821);
    const b = randomFontGenRecipe(4821);
    expect(a).toEqual(b);
    expect(a.seed).toBe(4821);
    for (const st of FONTGEN_STYLES) {
      for (let k = 0; k < 20; k++) {
        const r = randomFontGenRecipe(1000 + k * 977, st.id);
        expect(r.style).toBe(st.id);
        expect(r.weight).toBeGreaterThanOrEqual(0.5);
        expect(r.weight).toBeLessThanOrEqual(1.8);
        expect(r.slant).toBeGreaterThanOrEqual(-0.32);
        expect(r.slant).toBeLessThanOrEqual(0.42);
        expect(r.wave).toBeGreaterThanOrEqual(0);
        expect(r.wave).toBeLessThanOrEqual(1);
        expect(r.width).toBeGreaterThanOrEqual(0.72);
        expect(r.width).toBeLessThanOrEqual(1.32);
        expect(r.contrast).toBeGreaterThanOrEqual(0);
        expect(r.contrast).toBeLessThanOrEqual(0.7);
      }
    }
    // разные зёрна — разные рецепты
    expect(randomFontGenRecipe(4821).wave).not.toBe(randomFontGenRecipe(777).wave);
  });

  it('«другой вариант» меняет зерно, но оставляет стиль', () => {
    const r = randomFontGenRecipe(4821, 'stencil');
    const n = rerollFontGenRecipe(r);
    expect(n.style).toBe('stencil');
    expect(n.seed).not.toBe(r.seed);
    expect(isFontGenRecipe(n)).toBe(true);
  });

  it('normalizeFontGenRecipe проверяет и чинит мусор', () => {
    expect(normalizeFontGenRecipe(null)).toBeNull();
    expect(normalizeFontGenRecipe('x')).toBeNull();
    expect(normalizeFontGenRecipe({ style: 'nope' })).toBeNull();
    const ok = normalizeFontGenRecipe({ style: 'pixel', seed: 42, weight: 99, wave: -5, slant: 9 });
    expect(ok).not.toBeNull();
    expect(ok!.weight).toBe(1.8);
    expect(ok!.wave).toBe(0);
    expect(ok!.slant).toBe(0.42);
    expect(ok!.v).toBe(1);
    expect(normalizeFontGenRecipe({ style: 'blob', seed: -7 })!.seed).toBe(7);
    expect(isFontGenRecipe({ style: 'blob', seed: 5 })).toBe(true);
    expect(isFontGenRecipe({ style: 'blob' })).toBe(false);
  });

  it('семейство и CSS-строка', () => {
    const fam = fontGenFamily({ seed: 4821 });
    expect(fam).toBe('TorType 4821');
    expect(fontGenCssFamily({ seed: 4821 })).toBe("'TorType 4821', sans-serif");
    expect(fontGenRng(7)()).toBe(fontGenRng(7)());
  });
});

describe('fontgen: глифы и TTF', () => {
  const recipe = randomFontGenRecipe(4821, 'ribbon');

  it('глифы: полный алфавит, контуры и рамки', () => {
    const gs = buildFontGenGlyphs(recipe);
    expect(gs.length).toBe(FONTGEN_GLYPH_COUNT);
    expect(gs[0].ch).toBe('.notdef');
    const has = new Set(gs.map((g) => g.ch));
    // кириллица, включая те буквы, что совпадают с латинскими
    for (const ch of 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя'.split('')) {
      expect(has.has(ch)).toBe(true);
    }
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?-—:;()«»…"'.split('')) {
      expect(has.has(ch)).toBe(true);
    }
    // «О» — кольцо из двух контуров; «Пиксель»-стиль не ломает замкнутость
    const o = gs.find((g) => g.ch === 'О')!;
    expect(o.contours.length).toBe(2);
    for (const g of gs) {
      if (g.ch === ' ') {
        expect(g.contours.length).toBe(0);
        continue;
      }
      expect(g.contours.length).toBeGreaterThan(0);
      for (const c of g.contours) {
        expect(c.length).toBeGreaterThanOrEqual(3);
        for (const p of c) {
          expect(Number.isInteger(p[0])).toBe(true);
          expect(Number.isInteger(p[1])).toBe(true);
          expect(Math.abs(p[0])).toBeLessThan(32000);
          expect(Math.abs(p[1])).toBeLessThan(32000);
        }
      }
      // координаты точек лежат в рамке глифа
      for (const c of g.contours) {
        for (const p of c) {
          expect(p[0]).toBeGreaterThanOrEqual(g.xMin);
          expect(p[0]).toBeLessThanOrEqual(g.xMax);
          expect(p[1]).toBeGreaterThanOrEqual(g.yMin);
          expect(p[1]).toBeLessThanOrEqual(g.yMax);
        }
      }
    }
    // строчные — капитель: ниже прописных
    const cap = gs.find((g) => g.ch === 'Н')!;
    const low = gs.find((g) => g.ch === 'н')!;
    expect(low.yMax).toBeLessThan(cap.yMax);
    expect(low.yMin).toBeGreaterThanOrEqual(-1);
    expect(low.yMin).toBeLessThanOrEqual(8); // нижний штрих лежит на базовой линии
  });

  it('TTF: структура, таблицы, контрольные суммы', () => {
    const ttf = buildFontGenTtf(recipe, NOW);
    expect(ttf.length).toBeGreaterThan(8000);
    expect(ttf.length).toBeLessThan(260000);
    expect(u32(ttf, 0)).toBe(0x00010000);
    expect(u32(ttf, 12)).toBe(0x4f532f32); // 'OS/2' — таблицы отсортированы по тегу
    const t = tables(ttf);
    expect(Object.keys(t).sort()).toEqual(['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);
    // смещения таблиц выровнены по 4
    for (const k of Object.keys(t)) expect(t[k].offset % 4).toBe(0);
    // контрольная сумма каждой таблицы (с дозаполнением нулями до 4)
    for (const k of Object.keys(t)) {
      const d = Array.from(ttf.slice(t[k].offset, t[k].offset + t[k].length));
      // у head контрольная сумма считается до подстановки checkSumAdjustment
      if (k === 'head') for (let i = 8; i < 12; i++) d[i] = 0;
      const padded = new Uint8Array(Math.ceil(d.length / 4) * 4);
      padded.set(d);
      expect(sum32(padded), k).toBe(t[k].sum);
    }
    // проверка head с учётом checkSumAdjustment: сумма всего файла = 0xB1B0AFBA
    expect(sum32(ttf)).toBe(0xb1b0afba);
    // head
    const head = t['head'].offset;
    expect(u16(ttf, head + 18)).toBe(1000); // unitsPerEm
    expect(i16(ttf, head + 50)).toBe(1); // indexToLocFormat: long
    expect(u32(ttf, head + 12)).toBe(0x5f0f3cf5); // magic
    const loca = t['loca'].offset;
    const numGlyphs = u16(ttf, t['maxp'].offset + 4);
    expect(numGlyphs).toBe(FONTGEN_GLYPH_COUNT);
    expect(t['loca'].length).toBe((numGlyphs + 1) * 4);
    expect(u32(ttf, loca + numGlyphs * 4)).toBe(t['glyf'].length);
    expect(t['hmtx'].length).toBe(numGlyphs * 4);
    // glyf: у «О» (второе вхождение по счёту) два контура
    const gs = buildFontGenGlyphs(recipe);
    const gidO = gs.findIndex((g) => g.ch === 'О');
    const go = u32(ttf, loca + gidO * 4);
    expect(i16(ttf, t['glyf'].offset + go)).toBe(2);
    // name: семейство лежит в таблице
    const fam = fontGenFamily(recipe);
    let nameStr = '';
    for (let i = 0; i + 1 < t['name'].length; i += 2) nameStr += String.fromCharCode((ttf[t['name'].offset + i] << 8) | ttf[t['name'].offset + i + 1]);
    expect(nameStr).toContain(fam);
  });

  it('cmap: все знаки набора находят глиф (а не .notdef)', () => {
    const ttf = buildFontGenTtf(recipe, NOW);
    const t = tables(ttf);
    const chars = FONTGEN_SAMPLE.replace(/\s/g, '') + 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?-—:;()«»…"';
    for (const ch of chars.split('')) {
      const gid = cmapLookup(ttf, t['cmap'].offset, ch.codePointAt(0)!);
      expect(gid, ch).toBeGreaterThan(0);
    }
    expect(cmapLookup(ttf, t['cmap'].offset, 0x20)).toBeGreaterThan(0); // пробел
    expect(cmapLookup(ttf, t['cmap'].offset, 0x1f600)).toBe(0);
  });

  it('экспорт HTML встраивает @font-face сгенерированного шрифта', () => {
    const base = {
      id: 't1', type: 'text' as const, name: 'Заголовок', x: 20, y: 20, w: 400, h: 60, rotation: 0, opacity: 1,
      visible: true, locked: false, radius: 0, fill: '#111111', stroke: null, strokeWidth: 1, text: 'Привет', fontSize: 40, fontWeight: 400,
      fontFamily: "sans-serif", align: 'left' as const, lineHeight: 1.2
    };
    const plain = exportHtml({ version: 1, size: { w: 600, h: 300 }, background: '#fff', nodes: [base] });
    expect(plain).not.toContain('@font-face');
    const gen = exportHtml({ version: 1, size: { w: 600, h: 300 }, background: '#fff', nodes: [{ ...base, fontGen: recipe, fontFamily: fontGenCssFamily(recipe) }] });
    expect(gen).toContain('@font-face');
    expect(gen).toContain(fontGenFamily(recipe));
    expect(gen).toContain('data:font/ttf;base64,');
    expect(gen.length).toBeGreaterThan(plain.length + 5000);
  });

  it('сборка детерминирована, зерно меняет шрифт, стили разные', () => {
    const a = buildFontGenTtf(recipe, NOW);
    const b = buildFontGenTtf(recipe, NOW);
    expect(Array.from(a.slice(0, 200))).toEqual(Array.from(b.slice(0, 200)));
    expect(a.length).toBe(b.length);
    expect(Array.from(a)).toEqual(Array.from(b));
    const other = buildFontGenTtf({ ...recipe, seed: 777 }, NOW);
    expect(a.length).not.toBe(other.length);
    const sizes = new Set<number>();
    for (const st of FONTGEN_STYLES) {
      const r = randomFontGenRecipe(4821, st.id);
      const ttf = buildFontGenTtf(r, NOW);
      expect(u32(ttf, 0)).toBe(0x00010000);
      expect(sum32(ttf)).toBe(0xb1b0afba);
      expect(ttf.length).toBeGreaterThan(8000);
      sizes.add(ttf.length);
    }
    // шрифты разных стилей отличаются по размеру (характер разный)
    expect(sizes.size).toBeGreaterThanOrEqual(5);
  });
});
