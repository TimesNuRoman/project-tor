import { describe, expect, it } from 'vitest';
import {
  DESIGN_ACCEPT,
  DESIGN_EXT,
  DESIGN_FORMAT,
  DESIGN_VERSION,
  designFileName,
  parseDesign,
  serializeDesign
} from '../src/designFile';
import type { Document } from '../src/types';

function sampleDoc(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#ffffff', nodes: [] };
}

describe('формат .design', () => {
  it('сохраняет сигнатуру, версию и метаданные', () => {
    const text = serializeDesign(sampleDoc(), { title: 'Мой макет', savedAt: '2026-12-24T18:00:00.000Z' });
    const env = JSON.parse(text);
    expect(env.format).toBe(DESIGN_FORMAT);
    expect(env.format).toBe('project-tor/design');
    expect(env.version).toBe(DESIGN_VERSION);
    expect(env.app).toBe('Project Tor');
    expect(env.title).toBe('Мой макет');
    expect(env.savedAt).toBe('2026-12-24T18:00:00.000Z');
    expect(Array.isArray(env.doc.nodes)).toBe(true);
  });

  it('читается обратно один в один', () => {
    const doc = sampleDoc();
    const parsed = parseDesign(serializeDesign(doc, { title: 'Тест' }));
    expect(parsed.kind).toBe('design');
    expect(parsed.version).toBe(1);
    expect(parsed.title).toBe('Тест');
    expect(parsed.doc).toEqual(doc);
  });

  it('понимает старый .pen с голым документом', () => {
    const doc = sampleDoc();
    const parsed = parseDesign(JSON.stringify(doc));
    expect(parsed.kind).toBe('pen');
    expect(parsed.doc).toEqual(doc);
  });

  it('пустой и битый файл — понятная ошибка', () => {
    expect(() => parseDesign('')).toThrowError('Файл пустой');
    expect(() => parseDesign('не json')).toThrowError('не JSON');
    expect(() => parseDesign('{"nodes":5}')).toThrowError('Не похоже на макет');
    expect(() => parseDesign('[]')).toThrowError('Не похоже на макет');
  });

  it('чужой формат и будущая версия отклоняются с объяснением', () => {
    expect(() => parseDesign('{"format":"figma/fig","doc":{"nodes":[]}}')).toThrowError('Неизвестный формат');
    expect(() =>
      parseDesign(JSON.stringify({ format: DESIGN_FORMAT, version: 99, doc: sampleDoc() }))
    ).toThrowError('более новой версией');
    expect(() => parseDesign(JSON.stringify({ format: DESIGN_FORMAT, version: 1, doc: {} }))).toThrowError(
      'повреждён'
    );
  });

  it('имя файла из названия макета', () => {
    expect(designFileName('Мой сайт')).toBe('мой-сайт.design');
    expect(designFileName('  Лендинг «Зайцев»  ')).toBe('лендинг-зайцев.design');
    expect(designFileName('')).toBe('project.design');
    expect(designFileName('***')).toBe('project.design');
    expect(DESIGN_EXT).toBe('.design');
    expect(DESIGN_ACCEPT).toContain('.design');
    expect(DESIGN_ACCEPT).toContain('.pen');
  });
});
