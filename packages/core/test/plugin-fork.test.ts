import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PLUGINS,
  forkPlugin,
  isEditable,
  pluginBrief,
  pluginDefaults,
  pluginForks,
  pluginFull,
  resolvePluginOps,
  toolContract,
  upsertPlugin
} from '../src/index';
import type { Plugin } from '../src/plugins';
import { parseToolCalls, runTool } from '../src/tools';
import type { Document } from '../src/types';

function doc(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

function builtin(id: string): Plugin {
  const p = BUILTIN_PLUGINS.find((x) => x.id === id);
  if (!p) throw new Error('нет встроенного ' + id);
  return p;
}

describe('форки плагинов: ядро', () => {
  it('forkPlugin снимает копию встроенного: новый id, автор agent, версия 1', () => {
    const base = builtin('plug_frame_gen');
    const snap = JSON.stringify(base);
    const fork = forkPlugin(base);
    expect(JSON.stringify(base)).toBe(snap);
    expect(fork.id).not.toBe(base.id);
    expect(fork.id).toMatch(/^plug_/);
    expect(fork.name).toBe(base.name + ' — своя');
    expect(fork.author).toBe('agent');
    expect(isEditable(fork)).toBe(true);
    expect(isEditable(base)).toBe(false);
    expect(fork.version).toBe(1);
    expect(fork.forkOf).toBe(base.id);
    expect(fork.forkVersion).toBe(base.version);
    expect(fork.ops).toEqual(base.ops);
    expect(fork.ops).not.toBe(base.ops);
    expect(fork.ops[0]).not.toBe(base.ops[0]);
    expect(fork.params).toEqual(base.params);
    expect(fork.presets).toEqual(base.presets);
    expect(fork.tags).toEqual(base.tags);
    expect(fork.when).toBe(base.when);
    expect(fork.finish).toBe(base.finish);
    expect(fork.icon).toEqual(base.icon);
    expect(fork.changelog.length).toBe(1);
    expect(fork.changelog[0]).toContain('форк');
    expect(fork.changelog[0]).toContain(base.name);
    expect(Number.isFinite(fork.createdAt)).toBe(true);
    expect(Number.isFinite(fork.updatedAt)).toBe(true);
  });

  it('копия с параметрами даёт те же операции при тех же настройках', () => {
    for (const id of ['plug_frame_gen', 'plug_font_gen', 'plug_composition', 'plug_backdrop', 'plug_photo_style']) {
      const base = builtin(id);
      const fork = forkPlugin(base);
      const def = pluginDefaults(fork);
      expect(def).toEqual(pluginDefaults(base));
      expect(resolvePluginOps(fork, def)).toEqual(resolvePluginOps(base, def));
      for (const preset of base.presets ?? []) {
        expect(resolvePluginOps(fork, preset.values)).toEqual(resolvePluginOps(base, preset.values));
      }
      expect(JSON.stringify(resolvePluginOps(fork))).not.toContain('{{');
      // копия не делит объекты с оригиналом
      if (base.params?.length) expect(fork.params![0]).not.toBe(base.params![0]);
    }
  });

  it('patch переопределяет поля копии и чистит настройки', () => {
    const base = builtin('plug_backdrop');
    const fork = forkPlugin(base, {
      name: '  Мои подложки  ',
      description: 'Только тёплые',
      when: 'тёплая подложка',
      tags: ['Своё', 'фото', 'своё'],
      ops: [{ op: 'generate', kind: 'backdrop', style: 'frame', scheme: 'sand', format: 'wide' } as never],
      finish: 'Поправь фото',
      icon: '🧱',
      params: [
        { id: 'style', label: 'Стиль', type: 'select', default: 'nope', options: [{ value: 'frame', label: 'Паспарту' }] },
        { id: 'style', label: 'Дубль', type: 'text', default: 'x' },
        { id: 'какой-то id', label: 'Поле', type: 'range', min: 10, max: 2, default: 99 }
      ],
      presets: [{ id: 'p1', label: 'Пресет', values: { style: 'frame' } }],
      sheetHint: 'Подсказка'
    });
    expect(fork.name).toBe('Мои подложки');
    expect(fork.description).toBe('Только тёплые');
    expect(fork.when).toBe('тёплая подложка');
    expect(fork.tags).toEqual(['своё', 'фото']);
    expect(fork.ops).toEqual([{ op: 'generate', kind: 'backdrop', style: 'frame', scheme: 'sand', format: 'wide' }]);
    expect(fork.finish).toBe('Поправь фото');
    expect(fork.icon).toEqual({ kind: 'emoji', value: '🧱' });
    expect(fork.sheetHint).toBe('Подсказка');
    expect(fork.params!.length).toBe(3);
    expect(fork.params![1].id).toBe('style_2');
    expect(fork.params![2].id).toBe('id');
    expect(fork.params![0].default).toBe('frame');
    const p2 = fork.params![2];
    expect(p2.min).toBe(2);
    expect(p2.max).toBe(10);
    expect(p2.default).toBe(10);
    expect(fork.presets!.length).toBe(1);
    expect(fork.presets![0].values).toEqual({ style: 'frame' });
    // оригинал не тронут
    expect(base.name).toBe('Подложки для фото');
    expect(base.ops.length).toBe(1);
    expect(base.tags).not.toContain('своё');
  });

  it('пустые ops и name допустимы; форк форка и своего плагина', () => {
    const base = builtin('plug_frame_gen');
    const empty = forkPlugin(base, { ops: [], name: '   ' });
    expect(empty.ops).toEqual([]);
    expect(empty.name).toBe(base.name + ' — своя');
    const again = forkPlugin(empty);
    expect(again.id).not.toBe(empty.id);
    expect(again.forkOf).toBe(empty.id);
    const own: Plugin = { ...empty, id: 'plug_own', author: 'agent', forkOf: undefined, forkVersion: undefined };
    const copy = forkPlugin(own);
    expect(copy.forkOf).toBe('plug_own');
    expect(copy.author).toBe('agent');
    expect(copy.version).toBe(1);
    expect(pluginForks([base, empty, own, copy], 'plug_own').map((p) => p.id)).toEqual([copy.id]);
    expect(pluginForks([base, empty, own, copy], base.id).map((p) => p.id)).toContain(empty.id);
  });

  it('upsertPlugin сохраняет forkOf при доработке копии и поднимает версию', () => {
    const base = builtin('plug_font_gen');
    const fork = forkPlugin(base, { name: 'Мой шрифт' });
    const list = [...BUILTIN_PLUGINS, fork];
    const upd = upsertPlugin(list, {
      id: fork.id,
      name: 'Мой шрифт v2',
      ops: [{ op: 'generate', kind: 'fonts', preset: 'neon' } as never]
    });
    expect(upd.created).toBe(false);
    expect(upd.plugin.id).toBe(fork.id);
    expect(upd.plugin.version).toBe(2);
    expect(upd.plugin.forkOf).toBe(base.id);
    expect(upd.plugin.forkVersion).toBe(base.version);
    expect(upd.plugin.ops.length).toBe(1);
    expect(upd.plugin.params).toEqual(fork.params);
    expect(upd.plugin.presets).toEqual(fork.presets);
    expect(upd.plugin.author).toBe('agent');
    // без forkOf — обычный плагин
    const plain = upsertPlugin(upd.plugins, { name: 'С нуля', ops: [] });
    expect(plain.plugin.forkOf).toBeUndefined();
    expect(plain.plugin.forkVersion).toBeUndefined();
  });

  it('pluginFull и pluginBrief показывают форк и прототип', () => {
    const base = builtin('plug_backdrop');
    const fork = forkPlugin(base, { name: 'Тёплые подложки' });
    const full = pluginFull(fork);
    expect(full).toContain('Тёплые подложки');
    expect(full).toContain('Форк встроенного: plug_backdrop');
    expect(full).toContain('версия прототипа');
    expect(pluginBrief(fork)).toContain('форк plug_backdrop');
    expect(pluginBrief(base)).not.toContain('форк');
    expect(pluginFull(base)).not.toContain('Форк встроенного');
  });
});

describe('форки плагинов: инструмент plugin', () => {
  it('runTool распознаёт action=fork и отдаёт его приложению', () => {
    const call = parseToolCalls('{"tool":"plugin","args":{"action":"fork","id":"plug_frame_gen","name":"Мои рамки"}}')[0];
    expect(call.tool).toBe('plugin');
    const res = runTool(doc(), call);
    expect(res.pluginAction).toBe('fork');
    expect(res.summary).toContain('fork');
    const bad = runTool(doc(), { tool: 'plugin', args: { action: 'клонировать' } } as never);
    expect(bad.pluginAction).toBe('клонировать');
    expect(bad.summary).toContain('fork');
  });

  it('контракт укладывается в лимит и объясняет fork', () => {
    const c = toolContract();
    expect(c.length).toBeLessThan(9600);
    expect(c).toContain('fork (id, name? — своя копия встроенного)');
  });
});
