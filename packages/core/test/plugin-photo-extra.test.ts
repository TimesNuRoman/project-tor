import { describe, expect, it } from 'vitest';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { pluginValues, resolvePluginOps, sanitizeParams, sanitizePresets, type Plugin } from '../src/plugins';
import { adjustPhoto, removeBackground, type PixelImage } from '../src/photo';
import { objectShadow, smartColorCorrect, smartRemoveBackground } from '../src/photoSmart';
import { STYLE_PRESETS, applyStyle } from '../src/photoFx';

const IDS = [
  'plug_photo_retouch',
  'plug_photo_style',
  'plug_smart_bg',
  'plug_smart_color',
  'plug_object_shadow'
];

function plugin(id: string): Plugin {
  const p = BUILTIN_PLUGINS.find((x) => x.id === id);
  if (!p) throw new Error('нет плагина ' + id);
  return p;
}

/** Единственный фото-шаг плагина после подстановки значений. */
function step(id: string, values?: Record<string, string | number | boolean>): Record<string, unknown> {
  const steps = resolvePluginOps(plugin(id), values);
  expect(steps.length).toBe(1);
  expect(steps[0].op).toBe('photo');
  return steps[0] as unknown as Record<string, unknown>;
}

/** Картинка с ровным светлым фоном и синим объектом в центре. */
function picture(w = 24, h = 24): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  const x0 = Math.floor(w * 0.3);
  const x1 = Math.ceil(w * 0.7);
  const y0 = Math.floor(h * 0.3);
  const y1 = Math.ceil(h * 0.7);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inner = x >= x0 && x < x1 && y >= y0 && y < y1;
      data[i] = inner ? 30 : 245;
      data[i + 1] = inner ? 60 : 245;
      data[i + 2] = inner ? 200 : 245;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

/** Вырезанный объект: прозрачный фон и квадрат в центре. */
function cutout(w = 40, h = 40): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inner = x >= 12 && x <= 27 && y >= 12 && y <= 27;
      if (!inner) continue;
      data[i] = 220;
      data[i + 1] = 60;
      data[i + 2] = 40;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

describe('фото-плагины: дефолтный запуск повторяет прежнее поведение', () => {
  it('ретушь: retouch с дефолтами = remove_bg + adjust по спеке', () => {
    const src = picture();
    const old = adjustPhoto(removeBackground(src, { mode: 'auto', tolerance: 42, feather: 1 }), {
      contrast: 0.08,
      saturation: 0.05,
      sharpen: 0.35
    });
    const s = step('plug_photo_retouch');
    expect(s.remove).toBe('auto');
    expect(s.tolerance).toBe(42);
    expect(s.feather).toBe(1);
    const next = adjustPhoto(
      removeBackground(src, {
        mode: s.remove as 'auto',
        tolerance: s.tolerance as number,
        feather: s.feather as number
      }),
      {
        contrast: s.contrast as number,
        saturation: s.saturation as number,
        sharpen: s.sharpen as number
      }
    );
    expect(next.width).toBe(old.width);
    expect(next.height).toBe(old.height);
    expect(Array.from(next.data)).toEqual(Array.from(old.data));
  });

  it('стиль: style editorial + grade = прежние style editorial и adjust', () => {
    const src = picture();
    const preset = STYLE_PRESETS.find((x) => x.id === 'editorial')!;
    const old = adjustPhoto(applyStyle(src, preset), { grain: 0.12, contrast: 0.06 });
    const s = step('plug_photo_style');
    expect(s.style).toBe('editorial');
    expect(s.grade).toEqual({ contrast: 0.06, grain: 0.12 });
    const g = s.grade as { contrast: number; grain: number };
    const next = adjustPhoto(applyStyle(src, preset), { contrast: g.contrast, grain: g.grain });
    expect(Array.from(next.data)).toEqual(Array.from(old.data));
  });

  it('умный фон: дефолтные опции равны вызову движка без опций', () => {
    const src = picture();
    const old = smartRemoveBackground(src);
    const s = step('plug_smart_bg');
    const next = smartRemoveBackground(src, {
      tolerance: s.tolerance as number,
      feather: s.feather as number,
      defringe: s.defringe as boolean
    });
    expect(Array.from(next.data)).toEqual(Array.from(old.data));
  });

  it('умный цвет: дефолтные опции равны вызову движка без опций', () => {
    const src = picture();
    const old = smartColorCorrect(src);
    const s = step('plug_smart_color');
    const next = smartColorCorrect(src, {
      strength: s.strength as number,
      vibrance: s.vibrance as boolean
    });
    expect(Array.from(next.data)).toEqual(Array.from(old.data));
  });

  it('тень: дефолтные проценты равны прежнему вызову object_shadow без опций', () => {
    const src = cutout();
    const old = objectShadow(src);
    const s = step('plug_object_shadow');
    expect(s.cut).toBe(true);
    const next = objectShadow(src, {
      dxPct: s.dxPct as number,
      dyPct: s.dyPct as number,
      blurPct: s.blurPct as number,
      opacity: s.opacity as number,
      color: s.color as string
    });
    expect(next.width).toBe(old.width);
    expect(next.height).toBe(old.height);
    expect(Array.from(next.data)).toEqual(Array.from(old.data));
  });
});

describe('фото-плагины: пресеты и target', () => {
  it('все пять дают ровно один фото-шаг с target-плейсхолдером по умолчанию auto', () => {
    for (const id of IDS) {
      const s = step(id);
      expect(s.target).toBe('auto');
    }
  });

  it('target заменяется значением и не принимает чужое', () => {
    for (const id of IDS) {
      expect(step(id, { target: 'all' }).target).toBe('all');
      expect(step(id, { target: 'first' }).target).toBe('first');
      expect(step(id, { target: 'ерунда' }).target).toBe('auto');
    }
  });

  it('все пресеты валидны и отличаются от дефолта (кроме первого)', () => {
    for (const id of IDS) {
      const p = plugin(id);
      const base = step(id);
      const first = step(id, p.presets![0].values);
      expect(first).toEqual(base);
      for (let i = 1; i < p.presets!.length; i++) {
        const preset = p.presets![i];
        const s = step(id, preset.values);
        expect(s).not.toEqual(base);
        for (const [k, v] of Object.entries(preset.values)) {
          expect(pluginValues(p, preset.values)[k]).toEqual(v);
        }
      }
    }
  });

  it('у пресетов нет target — он остаётся пользовательским', () => {
    for (const id of IDS) {
      const p = plugin(id);
      for (const preset of p.presets!) expect('target' in preset.values).toBe(false);
      expect(step(id, { ...p.presets![1].values, target: 'selected' }).target).toBe('selected');
    }
  });

  it('санитайзер пресетов сохраняет все значения встроенных плагинов', () => {
    for (const id of IDS) {
      const p = plugin(id);
      const params = sanitizeParams(p.params);
      const presets = sanitizePresets(p.presets, params);
      expect(presets.length).toBe(p.presets!.length);
      for (let i = 0; i < presets.length; i++) {
        expect(presets[i].id).toBe(p.presets![i].id);
        expect(presets[i].label).toBe(p.presets![i].label);
        expect(presets[i].values).toEqual(p.presets![i].values);
      }
    }
  });
});
