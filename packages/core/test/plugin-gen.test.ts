import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PLUGINS,
  CREATIVE_FONTS,
  FRAME_PRESETS,
  applyFontGenerator,
  applyFrameGenerator,
  applyGenerateStep,
  findNode,
  pluginFull,
  resolvePluginOps,
  sanitizeParams,
  sanitizePresets
} from '../src/index';
import type { GenerateStep } from '../src/generator';
import type { Document, SceneNode } from '../src/types';

type TNode = SceneNode & {
  text: string;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  uppercase?: boolean;
  letterSpacing?: number;
  lineHeight: number;
  shadow?: string;
  fill?: string | null;
};

function doc(background = '#ffffff'): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background, nodes: [] };
}

function rect(id: string, x = 200, y = 160, w = 400, h = 300): SceneNode {
  return {
    id,
    type: 'rect',
    name: 'Плитка',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#cccccc',
    stroke: null,
    strokeWidth: 1,
    radius: 0
  } as unknown as SceneNode;
}

function text(id: string, size: number, x = 100, y = 100): SceneNode {
  return {
    id,
    type: 'text',
    name: 'Текст',
    x,
    y,
    w: 600,
    h: Math.round(size * 1.3),
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#000000',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text: 'Привет',
    fontSize: size,
    fontWeight: 400,
    fontFamily: 'Golos Text, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.2
  } as unknown as SceneNode;
}

const fontsPlugin = BUILTIN_PLUGINS.find((p) => p.id === 'plug_font_gen')!;
const framesPlugin = BUILTIN_PLUGINS.find((p) => p.id === 'plug_frame_gen')!;

/** Шаг генератора, собранный из ops плагина с подстановкой настроек. */
function stepOf(plugin: typeof fontsPlugin, values?: Record<string, string | number | boolean>): GenerateStep {
  const ops = resolvePluginOps(plugin, values);
  expect(ops.length).toBe(1);
  return ops[0] as unknown as GenerateStep;
}

/** Шрифтовые свойства узла — для сравнения результата окна и плагина. */
function styleOf(n: SceneNode): Record<string, unknown> {
  const t = n as TNode;
  return {
    fontFamily: t.fontFamily,
    fontWeight: t.fontWeight,
    uppercase: t.uppercase,
    letterSpacing: t.letterSpacing,
    lineHeight: t.lineHeight,
    fill: t.fill,
    fontSize: t.fontSize,
    shadow: t.shadow,
    gen: t.gen
  };
}

/** Геометрия и цвета узла рамки — для сравнения результата окна и плагина. */
function shapeOf(n: SceneNode): Record<string, unknown> {
  return {
    type: n.type,
    name: n.name,
    x: n.x,
    y: n.y,
    w: n.w,
    h: n.h,
    fill: n.fill,
    stroke: n.stroke,
    strokeWidth: n.strokeWidth,
    radius: n.radius,
    shadow: n.shadow,
    dash: n.dash
  };
}

/** Общие требования к настройкам и пресетам плагина. */
function checkPluginShape(plugin: typeof fontsPlugin): void {
  const params = plugin.params ?? [];
  const presets = plugin.presets ?? [];
  expect(params.length).toBe(7);
  expect(presets.length).toBe(5);
  expect(new Set(params.map((p) => p.id)).size).toBe(7);
  const ids = new Set(params.map((p) => p.id));
  for (const p of params) {
    expect(p.id, p.id).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(p.label.length).toBeGreaterThan(0);
    if (p.hint) expect(p.hint.length).toBeLessThanOrEqual(400);
    expect(p.label.length).toBeLessThanOrEqual(80);
    if (p.type === 'select') {
      expect(p.options && p.options.length > 0, p.id).toBe(true);
      expect(p.options!.some((o) => o.value === String(p.default)), p.id).toBe(true);
    }
    if (p.type === 'range') {
      expect(typeof p.default).toBe('number');
      expect(p.default as number).toBeGreaterThanOrEqual(p.min ?? -Infinity);
      expect(p.default as number).toBeLessThanOrEqual(p.max ?? Infinity);
      expect((p.step ?? 0) > 0, p.id).toBe(true);
    }
    if (typeof p.default === 'string') expect(p.default.length).toBeLessThanOrEqual(400);
  }
  for (const pr of presets) {
    expect(pr.id).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(pr.label.length).toBeGreaterThan(0);
    for (const key of Object.keys(pr.values)) {
      expect(ids.has(key), pr.id + ': ' + key).toBe(true);
    }
    const presetParam = params.find((p) => p.id === 'preset')!;
    expect(presetParam.options!.some((o) => o.value === String(pr.values.preset)), pr.id).toBe(true);
  }
  // Нормализация параметров и пресетов ничего не теряет и не ломает дефолты.
  const cleanParams = sanitizeParams(params);
  expect(cleanParams.map((p) => p.id)).toEqual(params.map((p) => p.id));
  for (const p of cleanParams) {
    const orig = params.find((x) => x.id === p.id)!;
    expect(p.default, p.id).toBe(orig.default);
  }
  const cleanPresets = sanitizePresets(presets, cleanParams);
  expect(cleanPresets.length).toBe(presets.length);
}

describe('plug_font_gen: настройки и пресеты', () => {
  it('7 настроек и 5 пресетов по спеке', () => {
    checkPluginShape(fontsPlugin);
    expect(fontsPlugin.params!.map((p) => p.id)).toEqual([
      'preset',
      'text',
      'text_case',
      'tracking',
      'scale',
      'color',
      'glow'
    ]);
    expect(fontsPlugin.presets!.map((p) => p.id)).toEqual(['neon', 'poster', 'script', 'premium', 'pixel']);
    const preset = fontsPlugin.params!.find((p) => p.id === 'preset')!;
    for (const id of CREATIVE_FONTS.map((f) => f.id)) {
      expect(preset.options!.some((o) => o.value === id), id).toBe(true);
    }
  });

  it('значения пресетов соответствуют спеке', () => {
    const byId = new Map(fontsPlugin.presets!.map((p) => [p.id, p.values]));
    expect(byId.get('neon')).toEqual({
      preset: 'neon',
      text_case: 'keep',
      tracking: 1,
      scale: 1,
      color: '',
      glow: 'auto'
    });
    expect(byId.get('poster')).toEqual({ preset: 'poster', scale: 1.15, tracking: 1, glow: 'auto' });
    expect(byId.get('script')).toEqual({ preset: 'script', scale: 1.1, text_case: 'keep' });
    expect(byId.get('premium')).toEqual({ preset: 'premium', tracking: 1.2, text_case: 'upper' });
    expect(byId.get('pixel')).toEqual({ preset: 'pixel', scale: 0.75, tracking: 1 });
  });

  it('ops — один шаг generate, дефолты подставляются с типами', () => {
    const step = stepOf(fontsPlugin);
    expect(step.op).toBe('generate');
    expect(step.kind).toBe('fonts');
    expect(step.preset).toBe('auto');
    expect(String(step.textCase)).toBe('keep');
    expect(step.tracking).toBe(1);
    expect(typeof step.tracking).toBe('number');
    expect(step.scale).toBe(1);
    expect(typeof step.scale).toBe('number');
    expect(step.color).toBe('');
    expect(step.glow).toBe('auto');
    expect(step.text).toBe('');
  });

  it('plugin use подставляет числа числом, строки строкой', () => {
    const step = stepOf(fontsPlugin, { preset: 'poster', scale: 1.3 });
    expect(step.kind).toBe('fonts');
    expect(step.preset).toBe('poster');
    expect(step.scale).toBe(1.3);
    expect(typeof step.scale).toBe('number');
    // Строковое число из plugin use тоже приходит числом.
    const str = stepOf(fontsPlugin, { tracking: '1.5' });
    expect(str.tracking).toBe(1.5);
    expect(typeof str.tracking).toBe('number');
  });

  it('пресет разворачивается в значения шага', () => {
    const poster = fontsPlugin.presets!.find((p) => p.id === 'poster')!;
    const step = stepOf(fontsPlugin, poster.values);
    expect(step.preset).toBe('poster');
    expect(step.scale).toBe(1.15);
    expect(step.tracking).toBe(1);
    const premium = fontsPlugin.presets!.find((p) => p.id === 'premium')!;
    const pstep = stepOf(fontsPlugin, premium.values);
    expect(pstep.preset).toBe('premium');
    expect(pstep.tracking).toBe(1.2);
    expect(String(pstep.textCase)).toBe('upper');
  });

  it('дефолтный запуск плагина на пустой доске создаёт пример заголовка', () => {
    const res = applyGenerateStep(doc(), stepOf(fontsPlugin));
    expect(res.doc.nodes.length).toBe(1);
    const node = res.doc.nodes[0] as TNode;
    expect(node.text).toBe('Заголовок');
    expect(node.fontSize).toBe(90);
    expect(CREATIVE_FONTS.some((p) => p.fontFamily === node.fontFamily)).toBe(true);
    // «auto» — это осознанный выбор, а не неизвестный пресет.
    expect(res.log.join(' ')).not.toContain('не найден');
    expect(res.log[res.log.length - 1]).toContain('Шрифт:');
  });

  it('дефолтный запуск плагина на доске стилизует самый крупный текст', () => {
    const d: Document = { ...doc(), nodes: [rect('r'), text('small', 22), text('big', 96)] };
    const res = applyGenerateStep(d, stepOf(fontsPlugin));
    const big = findNode(res.doc, 'big') as TNode;
    const small = findNode(res.doc, 'small') as TNode;
    expect(CREATIVE_FONTS.some((p) => p.fontFamily === big.fontFamily)).toBe(true);
    expect(small.fontFamily).toContain('Golos Text');
  });

  it('окно и plugin use дают одинаковый документ', () => {
    const d: Document = { ...doc(), nodes: [text('t', 64)] };
    const values = { preset: 'poster', scale: 1.3, text_case: 'upper', tracking: 1.5, color: '#FF0000', glow: 'off' };
    const viaPlugin = applyGenerateStep(d, stepOf(fontsPlugin, values));
    const direct = applyFontGenerator(d, {
      preset: 'poster',
      scale: 1.3,
      textCase: 'upper',
      tracking: 1.5,
      color: '#FF0000',
      glow: 'off'
    });
    expect(styleOf(viaPlugin.doc.nodes[0])).toEqual(styleOf(direct.doc.nodes[0]));
  });

  it('повторное применение плагина не плодит пример и не копит масштаб', () => {
    const step = stepOf(fontsPlugin, { preset: 'neon', scale: 1.5 });
    const once = applyGenerateStep(doc(), step);
    const twice = applyGenerateStep(once.doc, step);
    expect(twice.doc.nodes.length).toBe(1);
    expect((twice.doc.nodes[0] as TNode).fontSize).toBe(135);
    const thrice = applyGenerateStep(twice.doc, stepOf(fontsPlugin, { preset: 'neon', scale: 1.5, text: 'Скидка' }));
    expect(thrice.doc.nodes.length).toBe(1);
    expect((thrice.doc.nodes[0] as TNode).text).toBe('Скидка');
    expect((thrice.doc.nodes[0] as TNode).fontSize).toBe(135);
  });

  it('pluginFull показывает настройки и пресеты', () => {
    const full = pluginFull(fontsPlugin);
    expect(full).toContain('Настройки');
    expect(full).toContain('tracking');
    expect(full).toContain('glow');
    expect(full).toContain('Пресеты');
    expect(full).toContain('poster');
  });
});

describe('plug_frame_gen: настройки и пресеты', () => {
  it('7 настроек и 5 пресетов по спеке', () => {
    checkPluginShape(framesPlugin);
    expect(framesPlugin.params!.map((p) => p.id)).toEqual([
      'preset',
      'padding',
      'stroke',
      'color',
      'backing',
      'radius',
      'label'
    ]);
    expect(framesPlugin.presets!.map((p) => p.id)).toEqual([
      'polaroid',
      'card',
      'passepartout',
      'corners',
      'offset'
    ]);
    const preset = framesPlugin.params!.find((p) => p.id === 'preset')!;
    for (const p of FRAME_PRESETS) {
      expect(preset.options!.some((o) => o.value === p.id), p.id).toBe(true);
    }
  });

  it('значения пресетов и дефолты настроек соответствуют спеке', () => {
    const byId = new Map(framesPlugin.presets!.map((p) => [p.id, p.values]));
    expect(byId.get('polaroid')).toEqual({ preset: 'polaroid', padding: 18, backing: 'auto', label: '' });
    expect(byId.get('card')).toEqual({ preset: 'card', padding: 32, backing: 'white', radius: 24 });
    expect(byId.get('passepartout')).toEqual({ preset: 'passepartout', padding: 48, backing: 'white' });
    expect(byId.get('corners')).toEqual({ preset: 'corners', padding: 28, stroke: 3 });
    expect(byId.get('offset')).toEqual({ preset: 'offset', padding: 20, backing: 'accent', stroke: 2 });

    const step = stepOf(framesPlugin);
    expect(step.op).toBe('generate');
    expect(step.kind).toBe('frames');
    expect(step.preset).toBe('auto');
    expect(step.padding).toBe(0);
    expect(step.stroke).toBe(0);
    expect(step.radius).toBe(0);
    expect(typeof step.padding).toBe('number');
    expect(step.color).toBe('');
    expect(step.backing).toBe('auto');
    expect(step.label).toBe('');
  });

  it('plugin use: preset и padding подставляются числами', () => {
    const step = stepOf(framesPlugin, { preset: 'card', padding: 40 });
    expect(step.kind).toBe('frames');
    expect(step.preset).toBe('card');
    expect(step.padding).toBe(40);
    expect(typeof step.padding).toBe('number');
  });

  it('дефолтные настройки плагина равны прямому вызову генератора', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const viaPlugin = applyGenerateStep(d, stepOf(framesPlugin, { preset: 'double' }));
    const direct = applyFrameGenerator(d, { preset: 'double' });
    expect(viaPlugin.doc.nodes.map(shapeOf)).toEqual(direct.doc.nodes.map(shapeOf));
  });

  it('дефолтный запуск на пустой доске создаёт демо-область', () => {
    const res = applyGenerateStep(doc(), stepOf(framesPlugin));
    expect(res.doc.nodes.length).toBeGreaterThanOrEqual(3);
    const captions = res.doc.nodes.filter((n) => n.type === 'text') as TNode[];
    expect(captions.some((n) => n.text === 'Ваш кадр')).toBe(true);
    expect(res.log.join(' ')).toContain('Создана демо-область для рамки');
  });

  it('окно и plugin use для рамок дают одинаковый документ', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const values = {
      preset: 'card',
      padding: 40,
      stroke: 3,
      color: '#FF0000',
      backing: 'dark',
      radius: 12,
      label: 'Заголовок'
    };
    const viaPlugin = applyGenerateStep(d, stepOf(framesPlugin, values));
    const direct = applyFrameGenerator(d, {
      preset: 'card',
      padding: 40,
      stroke: 3,
      color: '#FF0000',
      backing: 'dark',
      radius: 12,
      label: 'Заголовок'
    });
    expect(viaPlugin.doc.nodes.map(shapeOf)).toEqual(direct.doc.nodes.map(shapeOf));
  });

  it('повторное применение плагина заменяет рамку, смена пресета — тоже', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const once = applyGenerateStep(d, stepOf(framesPlugin, { preset: 'card' }));
    expect(once.doc.nodes.length).toBe(2);
    const twice = applyGenerateStep(once.doc, stepOf(framesPlugin, { preset: 'card' }));
    expect(twice.doc.nodes.length).toBe(2);
    expect(twice.doc.nodes[0].name).toBe('Карточка');
    const other = applyGenerateStep(twice.doc, stepOf(framesPlugin, { preset: 'thin' }));
    expect(other.doc.nodes.length).toBe(2);
    expect(other.doc.nodes[0].name).toBe('Тонкая линия');
  });

  it('pluginFull показывает настройки и пресеты', () => {
    const full = pluginFull(framesPlugin);
    expect(full).toContain('Настройки');
    expect(full).toContain('backing');
    expect(full).toContain('radius');
    expect(full).toContain('Пресеты');
    expect(full).toContain('polaroid');
  });
});
