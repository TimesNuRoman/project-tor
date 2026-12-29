import { describe, expect, it } from 'vitest';
import {
  STORAGE_KINDS,
  fileExt,
  formatFileSize,
  storageFileName,
  storageKindLabel,
  storageKindOf,
  storageKindOne
} from '../src/files';

describe('файлы хранилища', () => {
  it('расширение без точки и в нижнем регистре', () => {
    expect(fileExt('design.PNG')).toBe('png');
    expect(fileExt('brand-book.html')).toBe('html');
    expect(fileExt('archive.tar.gz')).toBe('gz');
    expect(fileExt('README')).toBe('');
    expect(fileExt('.hidden')).toBe('');
    expect(fileExt('trailing.')).toBe('');
    expect(fileExt('C:\\Users\\me\\photo.jpeg')).toBe('jpeg');
  });

  it('вид файла по расширению', () => {
    expect(storageKindOf('design.png')).toBe('image');
    expect(storageKindOf('photo.JPG')).toBe('image');
    expect(storageKindOf('design.svg')).toBe('svg');
    expect(storageKindOf('report.pdf')).toBe('pdf');
    expect(storageKindOf('design.html')).toBe('html');
    expect(storageKindOf('site.zip')).toBe('archive');
    expect(storageKindOf('project.design')).toBe('design');
    expect(storageKindOf('old.pen')).toBe('design');
    expect(storageKindOf('design.tokens.json')).toBe('code');
    expect(storageKindOf('tokens.css')).toBe('code');
    expect(storageKindOf('notes.txt')).toBe('code');
    expect(storageKindOf('data.unknownext')).toBe('other');
  });

  it('вид файла по MIME, если расширения нет', () => {
    expect(storageKindOf('blob', 'image/png')).toBe('image');
    expect(storageKindOf('blob', 'image/svg+xml;charset=utf-8')).toBe('svg');
    expect(storageKindOf('blob', 'application/pdf')).toBe('pdf');
    expect(storageKindOf('blob', 'text/html;charset=utf-8')).toBe('html');
    expect(storageKindOf('blob', 'application/zip')).toBe('archive');
    expect(storageKindOf('blob', 'application/json')).toBe('code');
    expect(storageKindOf('blob', 'application/octet-stream')).toBe('other');
    expect(storageKindOf('blob', '')).toBe('other');
    // расширение важнее MIME
    expect(storageKindOf('design.svg', 'text/plain')).toBe('svg');
  });

  it('подписи видов: множественное и единственное число', () => {
    expect(storageKindLabel('image')).toBe('Картинки');
    expect(storageKindLabel('archive')).toBe('Архивы');
    expect(storageKindOne('image')).toBe('Картинка');
    expect(storageKindOne('archive')).toBe('Архив');
    expect(storageKindOne('other')).toBe('Файл');
    expect(STORAGE_KINDS.length).toBe(8);
    expect(STORAGE_KINDS.map((k) => k.id)).toContain('pdf');
  });

  it('размер по-человечески', () => {
    expect(formatFileSize(0)).toBe('0 Б');
    expect(formatFileSize(-5)).toBe('0 Б');
    expect(formatFileSize(Number.NaN)).toBe('0 Б');
    expect(formatFileSize(512)).toBe('512 Б');
    expect(formatFileSize(1024)).toBe('1,0 КБ');
    expect(formatFileSize(1536)).toBe('1,5 КБ');
    expect(formatFileSize(150 * 1024)).toBe('150 КБ');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2,5 МБ');
    expect(formatFileSize(1024 * 1024 * 1024)).toBe('1,0 ГБ');
  });

  it('имя файла очищается от путей и запрещённых символов', () => {
    expect(storageFileName('  my report.pdf  ')).toBe('my report.pdf');
    expect(storageFileName('C:\\temp\\photo.png')).toBe('photo.png');
    expect(storageFileName('a/b/c.svg')).toBe('c.svg');
    expect(storageFileName('bad:name*?.txt')).toBe('bad name .txt');
    expect(storageFileName('...hidden.design')).toBe('hidden.design');
    expect(storageFileName('', 'file')).toBe('file');
    expect(storageFileName('   ', 'file')).toBe('file');
    expect(storageFileName('x'.repeat(200)).length).toBe(120);
  });
});
