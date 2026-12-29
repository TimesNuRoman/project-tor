import { describe, expect, it } from 'vitest';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { pluginDefaults, pluginValues, resolvePluginOps, splitPluginOps, type Plugin } from '../src/plugins';

/** Девять новых фото-инструментов уровня Lightroom/Photoshop. */
const NEW_IDS = [
  'plug_photo_tone',
  'plug_photo_color',
  'plug_photo_detail',
  'plug_photo_select',
  'plug_photo_portrait',
  'plug_photo_focus',
  'plug_photo_repair',
  'plug_photo_geometry',
  'plug_photo_art'
] as const;

function byId(id: string): Plugin {
  const p = BUILTIN_PLUGINS.find((x) => x.id === id);
  if (!p) throw new Error('нет плагина ' + id);
  return p;
}

describe('новые фото-плагины: строение и параметры', () => {
  it('все девять на месте, с параметрами, пресетами и фото-шагом', () => {
    for (const id of NEW_IDS) {
      const p = byId(id);
      expect(p.author).toBe('builtin');
      expect(p.params?.length ?? 0).toBeGreaterThanOrEqual(8);
      expect(p.presets?.length ?? 0).toBeGreaterThanOrEqual(4);
      expect(p.presets?.length ?? 0).toBeLessThanOrEqual(5);
      expect(p.finish.length).toBeGreaterThan(0);
      expect(p.tags.length).toBeGreaterThan(0);
      expect((p.sheetHint ?? '').length).toBeGreaterThan(0);
      const { board, photo } = splitPluginOps(resolvePluginOps(p));
      expect(board.length).toBe(0);
      expect(photo.length).toBe(1);
      expect(photo[0].op).toBe('photo');
      expect(String(photo[0].action ?? '')).not.toContain('{{');
    }
  });

  it('параметр target первый и единый для всех', () => {
    for (const id of NEW_IDS) {
      const p = byId(id);
      const t = p.params![0];
      expect(t.id).toBe('target');
      expect(t.type).toBe('select');
      expect(t.default).toBe('auto');
      expect(t.options?.map((o) => o.value)).toEqual(['auto', 'selected', 'last', 'first', 'all']);
    }
  });

  it('id параметров латинские и уникальные, дефолты валидны', () => {
    for (const id of NEW_IDS) {
      const p = byId(id);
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
          expect(typeof prm.min).toBe('number');
          expect(typeof prm.max).toBe('number');
          expect(prm.default as number).toBeGreaterThanOrEqual(prm.min as number);
          expect(prm.default as number).toBeLessThanOrEqual(prm.max as number);
          expect(prm.step as number).toBeGreaterThan(0);
        }
        if (prm.type === 'toggle') expect(typeof prm.default).toBe('boolean');
        if (prm.type === 'color') expect(prm.default).toMatch(/^#[0-9a-f]{6}$/);
        if (prm.type === 'text') expect(typeof prm.default).toBe('string');
        if (prm.dependsOn) {
          const dep = p.params!.find((x) => x.id === prm.dependsOn!.id);
          expect(dep).toBeTruthy();
          if (dep!.type === 'toggle') {
            expect(prm.dependsOn!.in.every((v) => v === 'true' || v === 'false')).toBe(true);
          } else {
            expect(dep!.type).toBe('select');
            const vals = new Set((dep!.options ?? []).map((o) => o.value));
            for (const v of prm.dependsOn!.in) expect(vals.has(v)).toBe(true);
          }
        }
      }
    }
  });

  it('пресеты без target, ключи — только свои параметры, значения в допустимых пределах', () => {
    for (const id of NEW_IDS) {
      const p = byId(id);
      const ids = new Set(p.params!.map((x) => x.id));
      expect(new Set(p.presets!.map((x) => x.id)).size).toBe(p.presets!.length);
      for (const preset of p.presets!) {
        expect(preset.id).toMatch(/^[a-z0-9_]+$/);
        expect(preset.label.length).toBeGreaterThan(0);
        expect('target' in preset.values).toBe(false);
        expect((preset.hint ?? '').length).toBeLessThanOrEqual(200);
        for (const [k, v] of Object.entries(preset.values)) {
          expect(ids.has(k)).toBe(true);
          const prm = p.params!.find((x) => x.id === k)!;
          expect(pluginDefaults(p)[k]).toBeDefined();
          if (prm.type === 'select') {
            expect(prm.options?.some((o) => o.value === String(v))).toBe(true);
          }
          if (prm.type === 'range') {
            expect(typeof v).toBe('number');
            expect(v as number).toBeGreaterThanOrEqual(prm.min as number);
            expect(v as number).toBeLessThanOrEqual(prm.max as number);
          }
          if (prm.type === 'toggle') expect(typeof v).toBe('boolean');
          if (prm.type === 'color') expect(String(v)).toMatch(/^#[0-9a-f]{6}$/);
          if (prm.type === 'text') expect(String(v).length).toBeLessThanOrEqual(prm.maxLength ?? 400);
        }
      }
    }
  });

  it('значения плагина подставляются в ops: числа и булевы остаются числами', () => {
    const tone = byId('plug_photo_tone');
    const values = pluginValues(tone, { preset: 'hdr', exposure: 0.4, shadows: 0.5 });
    expect(values.preset).toBe('hdr');
    expect(values.exposure).toBe(0.4);
    const [step] = resolvePluginOps(tone, values) as Array<Record<string, unknown>>;
    expect(step.action).toBe('tone');
    expect(step.preset).toBe('hdr');
    expect(step.exposure).toBe(0.4);
    expect(step.shadows).toBe(0.5);
    expect(step.target).toBe('auto');
    const color = byId('plug_photo_color');
    const [cstep] = resolvePluginOps(color, { auto_wb: true }) as Array<Record<string, unknown>>;
    expect(cstep.auto_wb).toBe(true);
    expect((cstep.split as Record<string, unknown>).strength).toBe(0);
  });

  it('дефолты tone/color/detail — тождественные (нулевые)', () => {
    for (const id of ['plug_photo_tone', 'plug_photo_color', 'plug_photo_detail'] as const) {
      const p = byId(id);
      const d = pluginDefaults(p);
      expect(d.preset).toBe('none');
      for (const [k, v] of Object.entries(d)) {
        if (k === 'target' || k === 'preset') continue;
        const prm = p.params!.find((x) => x.id === k)!;
        if (prm.type === 'range') {
          if (k === 'detail') expect(v).toBe(50);
          else if (k === 'gamma') expect(v).toBe(1);
          else if (k === 'level_white') expect(v).toBe(255);
          else expect(v === 0 || k.startsWith('split_') || k.startsWith('grad_') || k.startsWith('hdr_') || k.startsWith('micro_radius') || k === 'sharpen_radius' || k === 'sharp_threshold' || k === 'halo').toBe(true);
        }
        if (prm.type === 'toggle') expect(v).toBe(false);
      }
    }
  });
});
