import { describe, expect, it } from 'vitest';
import { addKitComponent, kitApplyWidth, kitPreviewDoc, kitWidthValue, type Document } from '../src/index';

const empty = (): Document => ({
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#ffffff',
  nodes: [],
  activeSheetId: 'sheet_1',
  sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 800, background: '#ffffff', nodes: [] }]
});

describe('kit: ширина контейнера', () => {
  it('kitWidthValue: числа 200–1600, auto и пусто — без ограничения', () => {
    expect(kitWidthValue('')).toBe(null);
    expect(kitWidthValue('auto')).toBe(null);
    expect(kitWidthValue('100%')).toBe(null);
    expect(kitWidthValue('480')).toBe(480);
    expect(kitWidthValue('768px')).toBe(768);
    expect(kitWidthValue('120')).toBe(null);
    expect(kitWidthValue('9999')).toBe(null);
    expect(kitWidthValue('широко')).toBe(null);
  });

  it('kitApplyWidth: добавляет max-width и центрирование в корневой тег', () => {
    const out = kitApplyWidth('<section class="mk mk-block" data-mk-id="1">x</section>', '480');
    expect(out.startsWith('<section class="mk mk-block" data-mk-id="1" style="max-width:480px;margin-left:auto;margin-right:auto">')).toBe(true);
    expect(kitApplyWidth('<div class="mk" style="color:red">x</div>', 360)).toContain('style="color:red;max-width:360px;margin-left:auto;margin-right:auto"');
    expect(kitApplyWidth('<div class="mk">x</div>', 'auto')).toBe('<div class="mk">x</div>');
  });

  it('addKitComponent: width из параметров ограничивает корневой блок', () => {
    const r = addKitComponent(empty(), 'table', { width: '640' });
    expect(r.changed).toBe(true);
    const html = r.doc.sheets![0].code!.html;
    expect(html).toContain('data-mk-id="1"');
    expect(html).toContain('max-width:640px;margin-left:auto;margin-right:auto');
    expect(r.summary).toContain('Ширина контейнера: 640 px');
    const r2 = addKitComponent(empty(), 'table', {});
    expect(r2.doc.sheets![0].code!.html).not.toContain('max-width:');
  });

  it('kitPreviewDoc: ширина контейнера задаёт и max-width блока, и ширину окна превью', () => {
    const doc320 = kitPreviewDoc('table', {}, 320, empty());
    expect(doc320).toContain('min-width:320px');
    const doc480 = kitPreviewDoc('table', { width: '480' }, 320, empty());
    expect(doc480).toContain('min-width:480px');
    expect(doc480).toContain('max-width:480px');
  });
});
