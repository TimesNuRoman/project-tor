import type { Document, SceneNode } from '@panel/core';
import { updateNode } from '@panel/core';
import type { StylePreset } from './presets';

/** Применяет пресет стиля к документу: цвета, шрифты, скругления. */
export function applyStylePreset(doc: Document, preset: StylePreset): Document {
  let next: Document = { ...doc, background: preset.bg };
  for (const node of doc.nodes) {
    const patch: Record<string, unknown> = {};
    if (node.type === 'text') {
      patch.fill = preset.text;
      patch.fontFamily = preset.font;
      patch.stroke = null;
    } else if (node.type === 'rect' || node.type === 'frame' || node.type === 'image') {
      patch.fill = preset.surface;
      patch.stroke = preset.accent;
      patch.radius = preset.radius;
    } else if (node.type === 'ellipse' || node.type === 'line') {
      patch.fill = node.type === 'ellipse' ? preset.accent : null;
      patch.stroke = preset.accent;
    }
    if (Object.keys(patch).length) {
      next = updateNode(next, node.id, patch as Partial<SceneNode>);
    }
  }
  return next;
}
