import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  APP_VERSION,
  UPDATE_MANIFEST_URL,
  compareVersions,
  isBuildStamp,
  isUpdateAvailable,
  parseUpdateManifest,
  versionParts,
  type UpdateManifest
} from '../src/update';

const manifest = (over: Partial<UpdateManifest> = {}): UpdateManifest => ({
  version: '0.1.0',
  build: 'my517u1c',
  releasedAt: '2026-12-26',
  notes: ['Каталог моделей'],
  installer: {
    url: 'https://panel-editor.space.mcode.io/download/project-tor-setup-0.1.0-x64.exe',
    size: 76917680,
    sha256: 'abc',
    name: 'project-tor-setup-0.1.0-x64.exe'
  },
  ...over
});

describe('версия приложения', () => {
  it('APP_VERSION совпадает с версией в package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      version: string;
    };
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('файл обновлений лежит на сайте', () => {
    expect(UPDATE_MANIFEST_URL).toBe('https://panel-editor.space.mcode.io/update.json');
  });

  it('версия раскладывается на числа', () => {
    expect(versionParts('0.1.2')).toEqual([0, 1, 2]);
    expect(versionParts('v1.2.3')).toEqual([1, 2, 3]);
    expect(compareVersions('0.1.0-rc', '0.1.0')).toBe(0);
  });

  it('версии сравниваются по числам', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.1')).toBe(-1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
  });
});

describe('сборки и доступность обновления', () => {
  it('метка сборки вида myXXXXXX', () => {
    expect(isBuildStamp('my517u1c')).toBe(true);
    expect(isBuildStamp('my0abc12')).toBe(true);
    expect(isBuildStamp('abc')).toBe(false);
    expect(isBuildStamp('')).toBe(false);
    expect(isBuildStamp(undefined)).toBe(false);
  });

  it('та же сборка — обновление не нужно', () => {
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my517u1c' }, manifest())).toBe(false);
  });

  it('новая сборка той же версии — обновление есть', () => {
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my517u1c' }, manifest({ build: 'my999zzz' }))).toBe(true);
    // старая сборка на сайте — откатываться не предлагаем
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my999zzz' }, manifest({ build: 'my517u1c' }))).toBe(false);
  });

  it('версия новее — обновление есть, даже если сборка та же', () => {
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my517u1c' }, manifest({ version: '0.2.0' }))).toBe(true);
    expect(isUpdateAvailable({ version: '0.2.0', build: 'my517u1c' }, manifest({ version: '0.1.0' }))).toBe(false);
  });

  it('без меток сборки сравниваем только версию', () => {
    expect(isUpdateAvailable({ version: '0.1.0' }, manifest({ build: 'my999zzz' }))).toBe(false);
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my517u1c' }, manifest({ build: '' }))).toBe(false);
    // нестандартные метки — считаем, что сборка отличается
    expect(isUpdateAvailable({ version: '0.1.0', build: 'abc' }, manifest({ build: 'def' }))).toBe(true);
  });
});

describe('разбор update.json', () => {
  it('полный файл читается', () => {
    const m = parseUpdateManifest({
      version: ' 0.1.0 ',
      build: 'my517u1c',
      releasedAt: '2026-12-26',
      notes: ['Первое', ' Второе ', ''],
      installer: { url: ' https://x/y.exe ', size: 123, sha256: 'ABCDEF', name: 'setup.exe' }
    });
    expect(m.version).toBe('0.1.0');
    expect(m.build).toBe('my517u1c');
    expect(m.notes).toEqual(['Первое', 'Второе']);
    expect(m.installer).toEqual({ url: 'https://x/y.exe', size: 123, sha256: 'abcdef', name: 'setup.exe' });
  });

  it('заметки строкой и без установщика', () => {
    const m = parseUpdateManifest({ version: '0.1.0', notes: 'Раз\nДва\n' });
    expect(m.notes).toEqual(['Раз', 'Два']);
    expect(m.installer).toBeNull();
    expect(m.build).toBe('');
  });

  it('кривой файл — понятная ошибка', () => {
    expect(() => parseUpdateManifest(null)).toThrow(/пустой или не JSON/);
    expect(() => parseUpdateManifest({})).toThrow(/не указана версия/);
    expect(() => parseUpdateManifest({ version: '   ' })).toThrow(/не указана версия/);
  });
});
