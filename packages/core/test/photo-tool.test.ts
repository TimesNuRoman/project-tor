import { describe, expect, it } from 'vitest';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

function doc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

describe('инструмент photo', () => {
  it('действие уходит в приложение', () => {
    const res = runTool(doc(), { tool: 'photo', args: { action: 'remove_bg', id: 'n1' } });
    expect(res.photoAction).toBe('remove_bg');
    expect(res.photoId).toBeUndefined();
  });

  it('поддержаны все шесть действий', () => {
    for (const action of ['remove_bg', 'heal', 'clone', 'adjust', 'upscale', 'analyze']) {
      const res = runTool(doc(), { tool: 'photo', args: { action } });
      expect(res.photoAction).toBe(action);
    }
  });

  it('композитное действие retouch поддержано', () => {
    const res = runTool(doc(), { tool: 'photo', args: { action: 'retouch', remove: 'auto', tolerance: 42 } });
    expect(res.photoAction).toBe('retouch');
    expect(res.summary).toBe('Работа с фото: retouch.');
  });

  it('новые умные действия и style поддержаны', () => {
    for (const action of ['smart_bg', 'auto_color', 'object_shadow', 'style', 'mask']) {
      const res = runTool(doc(), { tool: 'photo', args: { action } });
      expect(res.photoAction).toBe(action);
      expect(res.summary).toBe('Работа с фото: ' + action + '.');
    }
  });

  it('новые фото-инструменты уровня Photoshop поддержаны', () => {
    const fresh = [
      'tone', 'color', 'detail', 'select', 'content_fill', 'remove_object',
      'portrait', 'focus', 'redeye', 'rotate', 'flip', 'crop', 'straighten',
      'perspective', 'lens_correct', 'liquify', 'stylize'
    ];
    for (const action of fresh) {
      const res = runTool(doc(), { tool: 'photo', args: { action } });
      expect(res.photoAction).toBe(action);
      expect(res.summary).toBe('Работа с фото: ' + action + '.');
    }
  });

  it('неизвестное действие отклоняется с подсказкой', () => {
    const res = runTool(doc(), { tool: 'photo', args: { action: 'ерунда' } });
    expect(res.photoAction).toBe('ерунда');
    expect(res.summary).toContain('remove_bg');
  });

  it('пакет операций не ломает разбор', () => {
    const res = runTool(doc(), {
      tool: 'photo',
      args: { action: 'remove_bg', ops: '[{"action":"adjust"}]' }
    });
    expect(res.photoAction).toBe('remove_bg');
  });
});
