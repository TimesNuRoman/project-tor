import { describe, expect, it } from 'vitest';
import {
  defaultIcon,
  filterPlugins,
  isEditable,
  isImageIcon,
  normalizeIcon,
  pluginBrief,
  pluginDefaults,
  pluginFull,
  pluginTags,
  pluginValues,
  resolvePluginOps,
  upsertPlugin,
  type Plugin
} from '../src/plugins';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { runTool } from '../src/tools';
import type { BatchOp } from '../src/batch';
import type { Document } from '../src/types';

function doc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

describe('плагины', () => {
  it('встроенные плагины пригодны к применению', () => {
    expect(BUILTIN_PLUGINS.length).toBeGreaterThan(3);
    for (const p of BUILTIN_PLUGINS) {
      expect(p.name.length).toBeGreaterThan(3);
      expect(p.when.length).toBeGreaterThan(8);
      expect(p.ops.length).toBeGreaterThan(0);
      expect(p.icon.value.length).toBeGreaterThan(0);
      expect(p.author).toBe('builtin');
    }
  });

  it('встроенный плагин нельзя доработать', () => {
    expect(isEditable(BUILTIN_PLUGINS[0])).toBe(false);
  });

  it('агент пишет плагин: он появляется и его видно в библиотеке', () => {
    const res = upsertPlugin([], {
      name: 'Мой блок',
      description: 'Свой блок под задачу',
      when: 'просят свой блок',
      icon: '🎯',
      ops: [{ op: 'add', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000' }],
      finish: 'Дописать текст',
      tags: ['Свой'],
      author: 'agent'
    });
    expect(res.created).toBe(true);
    expect(res.plugin.author).toBe('agent');
    expect(res.plugin.version).toBe(1);
    expect(res.plugin.icon.value).toBe('🎯');
    expect(res.plugin.tags).toEqual(['свой']);
    expect(isEditable(res.plugin)).toBe(true);
    const found = filterPlugins(res.plugins, { query: 'свой блок' });
    expect(found.length).toBe(1);
  });

  it('доработка плагина повышает версию и пишет историю', () => {
    const first = upsertPlugin([], { name: 'Плагин', ops: [], author: 'agent' });
    const second = upsertPlugin(first.plugins, {
      id: first.plugin.id,
      name: 'Плагин',
      ops: [{ op: 'add', type: 'rect' }],
      author: 'agent'
    });
    expect(second.created).toBe(false);
    expect(second.plugin.version).toBe(2);
    expect(second.plugin.changelog.length).toBeGreaterThan(0);
    expect(second.plugin.ops.length).toBe(1);
  });

  it('иконка: эмодзи или картинка', () => {
    expect(normalizeIcon('🎨', 'x').kind).toBe('emoji');
    expect(normalizeIcon('data:image/png;base64,AAA', 'x').kind).toBe('image');
    expect(normalizeIcon(undefined, 'Лендинг').value).toBe('Л');
    expect(defaultIcon('Пост').value).toBe('П');
    expect(isImageIcon('https://x.dev/a.png')).toBe(true);
    expect(isImageIcon('🎨')).toBe(false);
  });

  it('фильтры по тегу, автору и слову', () => {
    const list = filterPlugins(BUILTIN_PLUGINS, { tag: 'живопись' });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((p) => p.tags.includes('живопись'))).toBe(true);
    expect(filterPlugins(BUILTIN_PLUGINS, { author: 'agent' }).length).toBe(0);
    expect(filterPlugins(BUILTIN_PLUGINS, { query: 'цитата' }).length).toBeGreaterThan(0);
    expect(pluginTags(BUILTIN_PLUGINS).length).toBeGreaterThan(5);
  });

  it('короткая и полная формы плагина', () => {
    const p = BUILTIN_PLUGINS[0];
    expect(pluginBrief(p).length).toBeLessThan(pluginFull(p).length);
    expect(pluginFull(p)).toContain('Когда применять');
  });
});

describe('инструмент plugin', () => {
  it('действие уходит в приложение', () => {
    const res = runTool(doc(), { tool: 'plugin', args: { action: 'list' } });
    expect(res.pluginAction).toBe('list');
    expect(res.summary).toContain('плагин');
  });

  it('неизвестное действие отклоняется', () => {
    const res = runTool(doc(), { tool: 'plugin', args: { action: 'ерунда' } });
    expect(res.pluginAction).toBe('ерунда');
    expect(res.summary).toContain('use');
  });

  it('все пять действий поддерживаются', () => {
    for (const action of ['list', 'get', 'save', 'use', 'remove']) {
      const res = runTool(doc(), { tool: 'plugin', args: { action } });
      expect(res.pluginAction).toBe(action);
    }
  });
});

describe('настройки плагина', () => {
  const mk = (): Plugin =>
    upsertPlugin([], {
      name: 'С настройками',
      ops: [
        {
          op: 'photo',
          action: 'retouch',
          target: '{{target}}',
          remove: '{{remove}}',
          bg_color: '{{bg_color}}',
          tolerance: '{{tolerance}}',
          adjust: { contrast: '{{contrast}}', sharpen: '{{sharpen}}' }
        } as unknown as BatchOp
      ],
      params: [
        {
          id: 'target',
          label: 'К каким картинкам',
          type: 'select',
          default: 'auto',
          options: [
            { value: 'auto', label: 'Выбранная, иначе последняя' },
            { value: 'selected', label: 'Только выбранная' }
          ]
        },
        {
          id: 'remove',
          label: 'Фон',
          type: 'select',
          default: 'auto',
          options: [
            { value: 'auto', label: 'Авто' },
            { value: 'color', label: 'По цвету' }
          ]
        },
        {
          id: 'bg_color',
          label: 'Цвет фона',
          type: 'color',
          default: '#ffffff',
          dependsOn: { id: 'remove', in: ['color'] }
        },
        { id: 'tolerance', label: 'Допуск', type: 'range', default: 12, min: 0, max: 60, step: 1, unit: '%' },
        { id: 'contrast', label: 'Контраст', type: 'range', default: 0.08, min: -1, max: 1, step: 0.01 },
        { id: 'sharpen', label: 'Резкость', type: 'range', default: 0.35, min: 0, max: 1, step: 0.01 },
        { id: 'glow', label: 'Свечение', type: 'toggle', default: false }
      ],
      presets: [
        {
          id: 'white',
          label: 'Товар на белом',
          values: { remove: 'color', bg_color: '#ffffff', tolerance: 24 }
        },
        { id: 'nobg', label: 'Без снятия фона', values: { remove: 'auto' } }
      ],
      sheetHint: 'Подсказка окна'
    }).plugin;

  it('дефолты и проверка значений по типам', () => {
    const p = mk();
    const d = pluginDefaults(p);
    expect(d.target).toBe('auto');
    expect(d.remove).toBe('auto');
    expect(d.tolerance).toBe(12);
    expect(d.glow).toBe(false);

    const v = pluginValues(p, {
      tolerance: 999,
      target: 'ерунда',
      glow: 'true',
      contrast: '0.5',
      unknown: 42
    });
    expect(v.tolerance).toBe(60);
    expect(v.target).toBe('auto');
    expect(v.glow).toBe(true);
    expect(v.contrast).toBe(0.5);
    expect('unknown' in v).toBe(false);
  });

  it('resolvePluginOps подставляет значения и сохраняет типы', () => {
    const p = mk();
    const ops = resolvePluginOps(p, { target: 'selected', remove: 'color', tolerance: 24, glow: true });
    const step = ops[0] as unknown as Record<string, unknown>;
    expect(step.target).toBe('selected');
    expect(step.remove).toBe('color');
    expect(step.tolerance).toBe(24);
    expect(typeof step.tolerance).toBe('number');
    const adjust = step.adjust as Record<string, unknown>;
    expect(typeof adjust.contrast).toBe('number');
    expect(adjust.contrast).toBeCloseTo(0.08);
    expect(typeof adjust.sharpen).toBe('number');
  });

  it('resolvePluginOps без настроек возвращает копию операций', () => {
    const plain = upsertPlugin([], { name: 'Без настроек', ops: [{ op: 'add', type: 'rect' }] }).plugin;
    const ops = resolvePluginOps(plain);
    expect(ops.length).toBe(1);
    expect(ops[0]).not.toBe(plain.ops[0]);
    expect(ops[0]).toEqual(plain.ops[0]);
  });

  it('presets отбрасывают неизвестные id, лимитируют диапазон и хранят dependsOn', () => {
    const p = mk();
    const preset = p.presets?.find((x) => x.id === 'white');
    expect(preset).toBeTruthy();
    expect(preset?.values).toEqual({ remove: 'color', bg_color: '#ffffff', tolerance: 24 });
    expect(p.sheetHint).toBe('Подсказка окна');
    const param = p.params?.find((x) => x.id === 'bg_color');
    expect(param?.dependsOn).toEqual({ id: 'remove', in: ['color'] });
    // пресеты с неизвестными ключами не протекают в собранный пресет
    const res = upsertPlugin([], {
      name: 'X',
      params: [{ id: 'mode', label: 'Режим', type: 'text', default: 'a' }],
      presets: [{ id: 'p', label: 'P', values: { mode: 'b', nope: 1 } }]
    });
    expect(res.plugin.presets?.[0].values).toEqual({ mode: 'b' });
  });
});
