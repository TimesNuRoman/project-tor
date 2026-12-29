import { describe, expect, it } from 'vitest';
import {
  base64Utf8,
  showMime,
  shownTextFile,
  textFileSize,
  textFileUrl,
  TOOL_LABELS,
  toolContract,
  toolSchemas,
  TOOLS
} from '../src';

/** Обратное декодирование base64 в UTF-8 (как это делает браузер в data URL). */
function decode(dataUrl: string): string {
  const body = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Buffer.from(body, 'base64').toString('utf8');
}

describe('show: фото и файлы агента в чате', () => {
  it('MIME по расширению, неизвестное — поток байтов', () => {
    expect(showMime('index.html')).toBe('text/html');
    expect(showMime('отчёт.MD')).toBe('text/markdown');
    expect(showMime('design.svg')).toBe('image/svg+xml');
    expect(showMime('shot.png')).toBe('image/png');
    expect(showMime('файл.неизвестно')).toBe('application/octet-stream');
    expect(showMime('')).toBe('application/octet-stream');
  });

  it('base64 UTF-8 совпадает с эталоном, включая кириллицу и эмодзи', () => {
    for (const s of ['', 'hello', 'привет, мир', '😀', 'строка\nс переводом\tи табом', 'a'.repeat(500)]) {
      expect(base64Utf8(s)).toBe(Buffer.from(s, 'utf8').toString('base64'));
    }
  });

  it('размер текста в UTF-8 байтах', () => {
    expect(textFileSize('abc')).toBe(3);
    expect(textFileSize('привет')).toBe(12);
    expect(textFileSize('😀')).toBe(4);
  });

  it('текстовый файл: data URL с MIME, размером и безопасным именем', () => {
    const content = '# Отчёт\n\n- сделано: шапка и подвал';
    const url = textFileUrl('отчёт.md', content);
    expect(url.startsWith('data:text/markdown;base64,')).toBe(true);
    expect(decode(url)).toBe(content);

    const item = shownTextFile('../папка/отчёт.md', content, 'Отчёт по макету');
    expect(item.kind).toBe('file');
    expect(item.name).toBe('отчёт.md');
    expect(item.mime).toBe('text/markdown');
    expect(item.size).toBe(Buffer.byteLength(content, 'utf8'));
    expect(item.caption).toBe('Отчёт по макету');
    expect(decode(item.url)).toBe(content);

    const bad = shownTextFile('a:b*c?.html', '<h1>ok</h1>');
    expect(bad.name).not.toMatch(/[:*?]/);
    expect(bad.mime).toBe('text/html');
    expect(shownTextFile('', 'x').name).toBe('file.txt');
  });

  it('инструмент show есть в схемах и контракте, подпись для ленты', () => {
    const spec = TOOLS.find((t) => t.name === 'show');
    expect(spec).toBeTruthy();
    expect(spec!.args.find((a) => a.name === 'action')?.required).toBe(true);
    const schema = toolSchemas().find((t) => t.name === 'show');
    expect(schema).toBeTruthy();
    expect(schema!.input_schema.required).toContain('action');
    expect(Object.keys(schema!.input_schema.properties)).toEqual(
      expect.arrayContaining(['action', 'id', 'path', 'name', 'content', 'format', 'caption', 'x', 'y', 'w', 'h'])
    );
    expect(TOOL_LABELS.show).toBe('Показываю в чате');
    const contract = toolContract();
    expect(contract).toContain('- show ');
    expect(contract).toContain('screenshot — снимок листа');
    expect(contract).toMatch(/фото\/файл в чат — show/);
    expect(contract.length).toBeLessThan(9600);
  });
});
