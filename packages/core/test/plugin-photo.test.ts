import { describe, expect, it } from 'vitest';
import {
  mergePluginState,
  photoSteps,
  pluginBrief,
  pluginDefaults,
  pluginFull,
  pluginValues,
  resolvePluginOps,
  sanitizeParams,
  splitPluginOps,
  upsertPlugin,
  type Plugin
} from '../src/plugins';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { STYLE_PRESETS } from '../src/photoFx';
import { toolContract } from '../src/tools';

describe('плагин с фото-шагами', () => {
  it('фото-шаги отделяются от операций доски', () => {
    const ops = [
      { op: 'add', type: 'rect', x: 0, y: 0, w: 10, h: 10 },
      { op: 'photo', action: 'remove_bg', target: 'last' },
      { op: 'photo', action: 'style', style: 'noir' }
    ];
    const { board, photo } = splitPluginOps(ops);
    expect(board.length).toBe(1);
    expect(photo.length).toBe(2);
    expect(photo[0].action).toBe('remove_bg');
    expect(photoSteps(ops).length).toBe(2);
  });

  it('плагин ретуши сохраняет фото-шаги и их видно в описании', () => {
    const res = upsertPlugin([], {
      name: 'Ретушь',
      when: 'ретушь',
      ops: [{ op: 'photo', action: 'remove_bg', mode: 'auto' }],
      author: 'agent'
    });
    expect(photoSteps(res.plugin.ops).length).toBe(1);
    expect(pluginFull(res.plugin)).toContain('remove_bg');
    expect(pluginBrief(res.plugin)).toContain('фото-шагов: 1');
  });

  it('встроенный плагин ретуши снимает фон одним композитным шагом', () => {
    const p = BUILTIN_PLUGINS.find((x) => x.id === 'plug_photo_retouch');
    expect(p).toBeTruthy();
    const steps = photoSteps(p!.ops);
    expect(steps.length).toBe(1);
    expect(steps[0].action).toBe('retouch');
    expect(p!.tags).toContain('ретушь');
  });

  it('встроенный плагин стиля фото тонирует картинку', () => {
    const p = BUILTIN_PLUGINS.find((x) => x.id === 'plug_photo_style');
    expect(p).toBeTruthy();
    expect(photoSteps(p!.ops).some((s) => s.action === 'style')).toBe(true);
  });
});

const PHOTO_IDS = [
  'plug_photo_retouch',
  'plug_photo_style',
  'plug_smart_bg',
  'plug_smart_color',
  'plug_object_shadow'
] as const;

function photoPlugin(id: (typeof PHOTO_IDS)[number]) {
  const p = BUILTIN_PLUGINS.find((x) => x.id === id);
  if (!p) throw new Error('нет плагина ' + id);
  return p;
}

describe('фото-плагины: общие правила параметров и пресетов', () => {
  it('у всех пяти есть параметры, пресеты и параметр target', () => {
    for (const id of PHOTO_IDS) {
      const p = photoPlugin(id);
      expect(p.params?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(p.params?.length ?? 0).toBeLessThanOrEqual(8);
      expect(p.presets?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(p.presets?.length ?? 0).toBeLessThanOrEqual(8);
      const target = p.params!.find((x) => x.id === 'target');
      expect(target?.type).toBe('select');
      expect(target?.default).toBe('auto');
      expect(target?.options?.map((o) => o.value)).toEqual(['auto', 'selected', 'last', 'first', 'all']);
      expect(p.version).toBeGreaterThanOrEqual(2);
      expect(p.changelog.length).toBeGreaterThan(0);
    }
  });

  it('id параметров латинские и уникальные, дефолты валидны', () => {
    for (const id of PHOTO_IDS) {
      const p = photoPlugin(id);
      const ids = p.params!.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const prm of p.params!) {
        expect(prm.id).toMatch(/^[a-z0-9_]+$/);
        expect(prm.label.length).toBeGreaterThan(0);
        if (prm.type === 'select') {
          expect(prm.options?.some((o) => o.value === String(prm.default))).toBe(true);
        }
        if (prm.type === 'range') {
          expect(typeof prm.default).toBe('number');
          expect(prm.default as number).toBeGreaterThanOrEqual(prm.min as number);
          expect(prm.default as number).toBeLessThanOrEqual(prm.max as number);
          expect(prm.step as number).toBeGreaterThan(0);
        }
        if (prm.type === 'toggle') expect(typeof prm.default).toBe('boolean');
        if (prm.type === 'color') expect(prm.default).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('пресеты без target, первый совпадает с дефолтами, строки короткие', () => {
    for (const id of PHOTO_IDS) {
      const p = photoPlugin(id);
      const defaults = pluginDefaults(p);
      for (const preset of p.presets!) {
        expect(preset.id).toMatch(/^[a-z0-9_]+$/);
        expect('target' in preset.values).toBe(false);
        for (const [k, v] of Object.entries(preset.values)) {
          expect(p.params!.some((x) => x.id === k)).toBe(true);
          if (typeof v === 'string') expect(v.length).toBeLessThanOrEqual(400);
        }
        expect(preset.label.length).toBeGreaterThan(0);
        expect((preset.hint ?? '').length).toBeLessThanOrEqual(200);
      }
      const first = p.presets![0];
      for (const [k, v] of Object.entries(first.values)) expect(v).toEqual(defaults[k]);
    }
  });

  it('санитайзер сохраняет dependsOn и не ломает параметры встроенных плагинов', () => {
    const p = photoPlugin('plug_photo_retouch');
    const clean = sanitizeParams(p.params);
    expect(clean.length).toBe(p.params!.length);
    const bg = clean.find((x) => x.id === 'bg_color');
    expect(bg?.dependsOn).toEqual({ id: 'remove', in: ['color'] });
    expect(sanitizeParams([{ id: 'c', label: 'C', type: 'color', default: '#ffffff', dependsOn: { id: 'm', in: ['a', 'b'] } }])[0].dependsOn).toEqual({
      id: 'm',
      in: ['a', 'b']
    });
  });
});

describe('plug_photo_retouch: параметры и пресеты', () => {
  const p = photoPlugin('plug_photo_retouch');

  it('8 параметров и 5 пресетов по спеке', () => {
    expect(p.params!.map((x) => x.id)).toEqual([
      'target',
      'remove',
      'bg_color',
      'tolerance',
      'feather',
      'contrast',
      'saturation',
      'sharpen'
    ]);
    expect(p.presets!.map((x) => x.id)).toEqual(['standard', 'portrait', 'product', 'soft', 'nocut']);
    expect(pluginDefaults(p)).toMatchObject({
      target: 'auto',
      remove: 'auto',
      bg_color: '#ffffff',
      tolerance: 42,
      feather: 1,
      contrast: 0.08,
      saturation: 0.05,
      sharpen: 0.35
    });
  });

  it('дефолтный шаг retouch: числа числами, строки строками', () => {
    const steps = resolvePluginOps(p);
    expect(steps.length).toBe(1);
    const s = steps[0] as unknown as {
      op: string;
      action: string;
      target: string;
      remove: unknown;
      color: unknown;
      tolerance: unknown;
      feather: unknown;
      contrast: unknown;
      saturation: unknown;
      sharpen: unknown;
    };
    expect(s.op).toBe('photo');
    expect(s.action).toBe('retouch');
    expect(s.target).toBe('auto');
    expect(s.remove).toBe('auto');
    expect(s.color).toBe('#ffffff');
    expect(typeof s.tolerance).toBe('number');
    expect(s.tolerance).toBe(42);
    expect(s.feather).toBe(1);
    expect(s.contrast).toBe(0.08);
    expect(s.saturation).toBe(0.05);
    expect(s.sharpen).toBe(0.35);
  });

  it('пресет product подставляет remove=color и цвет #ffffff', () => {
    const product = p.presets!.find((x) => x.id === 'product')!;
    const s = resolvePluginOps(p, product.values)[0] as unknown as Record<string, unknown>;
    expect(s.remove).toBe('color');
    expect(s.color).toBe('#ffffff');
    expect(s.tolerance).toBe(24);
    expect(s.feather).toBe(1);
    expect(s.contrast).toBe(0.1);
    expect(s.saturation).toBe(0.08);
    expect(s.sharpen).toBe(0.55);
  });

  it('пресет nocut оставляет фон, но сохраняет тон', () => {
    const nocut = p.presets!.find((x) => x.id === 'nocut')!;
    const s = resolvePluginOps(p, nocut.values)[0] as unknown as Record<string, unknown>;
    expect(s.remove).toBe('none');
    expect(s.contrast).toBe(0.08);
    expect(s.sharpen).toBe(0.35);
  });

  it('pluginValues обрезает допуск и сглаживание за пределами диапазона', () => {
    expect(pluginValues(p, { tolerance: 999 }).tolerance).toBe(120);
    expect(pluginValues(p, { tolerance: -10 }).tolerance).toBe(0);
    expect(pluginValues(p, { feather: 9 }).feather).toBe(4);
    expect(pluginValues(p, { contrast: 5 }).contrast).toBe(0.5);
    expect(pluginValues(p, { sharpen: 2 }).sharpen).toBe(1);
    expect(pluginValues(p, { remove: 'какая-то' }).remove).toBe('auto');
    expect(pluginValues(p, { tolerance: 'NaN' }).tolerance).toBe(42);
  });
});

describe('plug_photo_style: параметры и пресеты', () => {
  const p = photoPlugin('plug_photo_style');

  it('4 параметра, 5 пресетов, стили из STYLE_PRESETS', () => {
    expect(p.params!.map((x) => x.id)).toEqual(['target', 'style', 'grain', 'contrast']);
    expect(p.presets!.map((x) => x.id)).toEqual(['editorial', 'noir', 'film', 'cinematic', 'sepia']);
    expect(pluginDefaults(p)).toMatchObject({ target: 'auto', style: 'editorial', grain: 0.12, contrast: 0.06 });
    const known = STYLE_PRESETS.map((x) => x.id);
    const styleParam = p.params!.find((x) => x.id === 'style')!;
    expect(styleParam.options!.map((o) => o.value)).toEqual(known);
    expect(known).toContain(String(styleParam.default));
    for (const preset of p.presets!) expect(known).toContain(String(preset.values.style));
  });

  it('дефолтный ops — один style-шаг с grade-числами', () => {
    const steps = resolvePluginOps(p);
    expect(steps.length).toBe(1);
    const s = steps[0] as unknown as {
      action: string;
      style: string;
      grade: { contrast: unknown; grain: unknown };
    };
    expect(s.action).toBe('style');
    expect(s.style).toBe('editorial');
    expect(s.grade).toEqual({ contrast: 0.06, grain: 0.12 });
    expect(typeof s.grade.contrast).toBe('number');
    expect(typeof s.grade.grain).toBe('number');
  });

  it('пресет noir даёт style=noir и grade {contrast:0.08, grain:0.08}', () => {
    const noir = p.presets!.find((x) => x.id === 'noir')!;
    const s = resolvePluginOps(p, noir.values)[0] as unknown as {
      style: string;
      grade: { contrast: number; grain: number };
    };
    expect(s.style).toBe('noir');
    expect(s.grade).toEqual({ contrast: 0.08, grain: 0.08 });
  });

  it('grain обрезается в 0..0.5, contrast в -0.4..0.4', () => {
    expect(pluginValues(p, { grain: 5 }).grain).toBe(0.5);
    expect(pluginValues(p, { grain: -1 }).grain).toBe(0);
    expect(pluginValues(p, { contrast: 5 }).contrast).toBe(0.4);
    expect(pluginValues(p, { contrast: -5 }).contrast).toBe(-0.4);
    expect(pluginValues(p, { style: 'чужой' }).style).toBe('editorial');
  });
});

describe('plug_smart_bg: параметры и пресеты', () => {
  const p = photoPlugin('plug_smart_bg');

  it('5 параметров, 6 пресетов, дефолты neural/6/2/true', () => {
    expect(p.params!.map((x) => x.id)).toEqual(['target', 'engine', 'tolerance', 'feather', 'defringe']);
    expect(p.presets!.map((x) => x.id)).toEqual(['neural', 'clean', 'busy', 'hard', 'soft', 'nodefringe']);
    expect(pluginDefaults(p)).toMatchObject({ target: 'auto', engine: 'neural', tolerance: 6, feather: 2, defringe: true });
    const engine = p.params!.find((x) => x.id === 'engine')!;
    expect(engine.type).toBe('select');
    expect(engine.options?.map((o) => o.value)).toEqual(['neural', 'color']);
    // допуск и сглаживание — только для быстрого движка по цветам
    expect(p.params!.find((x) => x.id === 'tolerance')!.dependsOn).toEqual({ id: 'engine', in: ['color'] });
    expect(p.params!.find((x) => x.id === 'feather')!.dependsOn).toEqual({ id: 'engine', in: ['color'] });
  });

  it('дефолтный шаг передаёт движок, числа числами и флаг булевым', () => {
    const s = resolvePluginOps(p)[0] as unknown as {
      action: string;
      engine: unknown;
      tolerance: unknown;
      feather: unknown;
      defringe: unknown;
    };
    expect(s.action).toBe('smart_bg');
    expect(s.engine).toBe('neural');
    expect(s.tolerance).toBe(6);
    expect(typeof s.tolerance).toBe('number');
    expect(s.feather).toBe(2);
    expect(s.defringe).toBe(true);
    const color = resolvePluginOps(p, { engine: 'color' })[0] as unknown as { engine: string };
    expect(color.engine).toBe('color');
    expect(pluginValues(p, { engine: 'чужой' }).engine).toBe('neural');
  });

  it('пресеты soft и nodefringe меняют нужные поля', () => {
    const soft = p.presets!.find((x) => x.id === 'soft')!;
    expect((resolvePluginOps(p, soft.values)[0] as unknown as { feather: number }).feather).toBe(5);
    const nodefringe = p.presets!.find((x) => x.id === 'nodefringe')!;
    expect((resolvePluginOps(p, nodefringe.values)[0] as unknown as { defringe: boolean }).defringe).toBe(false);
    const busy = p.presets!.find((x) => x.id === 'busy')!;
    expect((resolvePluginOps(p, busy.values)[0] as unknown as { tolerance: number }).tolerance).toBe(14);
  });

  it('tolerance обрезается в 0..30, defringe — строго булев', () => {
    expect(pluginValues(p, { tolerance: 100 }).tolerance).toBe(30);
    expect(pluginValues(p, { tolerance: -3 }).tolerance).toBe(0);
    expect(pluginValues(p, { defringe: false }).defringe).toBe(false);
    expect(pluginValues(p, { defringe: 'да' }).defringe).toBe(false);
  });
});

describe('plug_smart_color: параметры и пресеты', () => {
  const p = photoPlugin('plug_smart_color');

  it('3 параметра, 4 пресета, дефолты 0.85/true', () => {
    expect(p.params!.map((x) => x.id)).toEqual(['target', 'strength', 'vibrance']);
    expect(p.presets!.map((x) => x.id)).toEqual(['auto', 'gentle', 'max', 'no_vibrance']);
    expect(pluginDefaults(p)).toMatchObject({ target: 'auto', strength: 0.85, vibrance: true });
  });

  it('дефолтный шаг: strength число, vibrance булево', () => {
    const s = resolvePluginOps(p)[0] as unknown as {
      action: string;
      strength: unknown;
      vibrance: unknown;
    };
    expect(s.action).toBe('auto_color');
    expect(s.strength).toBe(0.85);
    expect(typeof s.strength).toBe('number');
    expect(s.vibrance).toBe(true);
  });

  it('пресет no_vibrance выключает vibrance, strength обрезается в 0..1', () => {
    const nv = p.presets!.find((x) => x.id === 'no_vibrance')!;
    expect((resolvePluginOps(p, nv.values)[0] as unknown as { vibrance: boolean }).vibrance).toBe(false);
    expect(pluginValues(p, { strength: 5 }).strength).toBe(1);
    expect(pluginValues(p, { strength: -1 }).strength).toBe(0);
  });
});

describe('plug_object_shadow: параметры и пресеты', () => {
  const p = photoPlugin('plug_object_shadow');

  it('7 параметров, 4 пресета, дефолты по спеке', () => {
    expect(p.params!.map((x) => x.id)).toEqual([
      'target',
      'auto_cut',
      'shift_x',
      'shift_y',
      'blur',
      'opacity',
      'color'
    ]);
    expect(p.presets!.map((x) => x.id)).toEqual(['soft', 'float', 'contact', 'hard']);
    expect(pluginDefaults(p)).toMatchObject({
      target: 'auto',
      auto_cut: true,
      shift_x: 0,
      shift_y: 5,
      blur: 3.5,
      opacity: 0.42,
      color: '#000000'
    });
  });

  it('дефолтный шаг передаёт cut булевым и проценты числами', () => {
    const s = resolvePluginOps(p)[0] as unknown as Record<string, unknown>;
    expect(s.action).toBe('object_shadow');
    expect(s.cut).toBe(true);
    expect(s.dxPct).toBe(0);
    expect(s.dyPct).toBe(5);
    expect(s.blurPct).toBe(3.5);
    expect(s.opacity).toBe(0.42);
    expect(s.color).toBe('#000000');
    expect(typeof s.dyPct).toBe('number');
    expect(typeof s.blurPct).toBe('number');
  });

  it('пресет float: dyPct 14, blurPct 9, opacity 0.32', () => {
    const fl = p.presets!.find((x) => x.id === 'float')!;
    const s = resolvePluginOps(p, fl.values)[0] as unknown as Record<string, unknown>;
    expect(s.dyPct).toBe(14);
    expect(s.blurPct).toBe(9);
    expect(s.opacity).toBe(32 / 100);
    expect(s.cut).toBe(true);
  });

  it('диапазоны сдвигов и размытия соблюдены', () => {
    expect(pluginValues(p, { shift_x: 100 }).shift_x).toBe(15);
    expect(pluginValues(p, { shift_x: -100 }).shift_x).toBe(-15);
    expect(pluginValues(p, { shift_y: 100 }).shift_y).toBe(25);
    expect(pluginValues(p, { blur: 100 }).blur).toBe(15);
    expect(pluginValues(p, { opacity: 5 }).opacity).toBe(0.9);
    expect(pluginValues(p, { opacity: 0.01 }).opacity).toBe(0.1);
  });
});

describe('плагины не затираются другими записями', () => {
  const plugin: Plugin = {
    id: 'plug_keep',
    name: 'Плагин',
    description: '',
    when: '',
    icon: { kind: 'emoji', value: 'P' },
    ops: [],
    finish: '',
    tags: [],
    author: 'agent',
    version: 1,
    changelog: [],
    createdAt: 0,
    updatedAt: 0
  };

  it('запись без plugins сохраняет прежние', () => {
    const prev = { approaches: [], memory: [], plugins: [plugin] };
    const next = { approaches: [], memory: [] };
    const merged = mergePluginState(prev, next);
    expect(merged.plugins?.length).toBe(1);
    expect(merged.plugins?.[0].id).toBe('plug_keep');
  });

  it('явные plugins побеждают прежние', () => {
    const prev = { approaches: [], memory: [], plugins: [plugin] };
    const next = { approaches: [], memory: [], plugins: [] };
    expect(mergePluginState<typeof prev>(prev, next).plugins.length).toBe(0);
  });

  it('без прежнего состояния получаем пустой список, а не undefined', () => {
    const merged = mergePluginState(null, { approaches: [], memory: [] });
    expect(merged.plugins).toEqual([]);
  });

  it('прежнее состояние без plugins не ломает слияние', () => {
    const merged = mergePluginState({ approaches: [], memory: [] }, { approaches: [], memory: [] });
    expect(merged.plugins).toEqual([]);
  });
});

describe('приоритет плагина в промпте', () => {
  const contract = toolContract();

  it('плагин и рецепт разведены', () => {
    expect(contract).toContain('Плагин (plugin)');
    expect(contract).toContain('Не рисуй макет вместо плагина');
    expect(contract).toContain('Рецепт (use_skill)');
  });

  it('в описании plugin есть фото-шаги', () => {
    expect(contract).toContain('фото-шаги');
  });

  it('промпт остаётся в лимите', () => {
    expect(contract.length).toBeLessThan(9600);
  });
});
