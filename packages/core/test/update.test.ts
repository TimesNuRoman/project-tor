import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  APP_VERSION,
  UPDATE_MANIFEST_URL,
  compareVersions,
  isBuildStamp,
  isUpdateAvailable,
  parseGithubRelease,
  parseReleaseNotes,
  parseReleaseTag,
  parseUpdateManifest,
  releaseTag,
  UPDATE_GITHUB_REPO,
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

describe('релизы GitHub', () => {
  const rel = (over: Record<string, unknown> = {}) => ({
    tag_name: 'v0.1.0-my999zzz',
    name: 'Project Tor 0.1.0',
    body: '- Каталог моделей\n- Проверка обновлений\n\nbuild: my999zzz\nsha256: ' + 'a'.repeat(64),
    published_at: '2026-12-27T10:00:00Z',
    html_url: 'https://github.com/TimesNuRoman/project-tor/releases/tag/v0.1.0-my999zzz',
    draft: false,
    prerelease: false,
    assets: [
      { name: 'sources.zip', size: 100, browser_download_url: 'https://github.com/x/sources.zip' },
      {
        name: 'project-tor-setup-0.1.0-my999zzz-x64.exe',
        size: 12345,
        browser_download_url: 'https://github.com/TimesNuRoman/project-tor/releases/download/v0.1.0-my999zzz/setup.exe',
        digest: null
      }
    ],
    ...over
  });

  it('репозиторий обновлений — публичный репозиторий проекта', () => {
    expect(UPDATE_GITHUB_REPO).toBe('TimesNuRoman/project-tor');
  });

  it('тег релиза собирается и разбирается', () => {
    expect(releaseTag('0.1.0', 'my97db1r')).toBe('v0.1.0-my97db1r');
    expect(releaseTag('0.2.0')).toBe('v0.2.0');
    expect(parseReleaseTag('v0.1.0-my97db1r')).toEqual({ version: '0.1.0', build: 'my97db1r' });
    expect(parseReleaseTag('v0.2.0')).toEqual({ version: '0.2.0', build: '' });
    expect(parseReleaseTag('0.1.0')).toEqual({ version: '0.1.0', build: '' });
    expect(parseReleaseTag('v1.0.0+my123abc')).toEqual({ version: '1.0.0', build: 'my123abc' });
    expect(() => parseReleaseTag('')).toThrow(/не указан тег/);
    expect(() => parseReleaseTag('release-latest')).toThrow(/не похож на версию/);
  });

  it('заметки из описания релиза без служебных строк', () => {
    const p = parseReleaseNotes('- Первое\n* Второе\n\nbuild: my1\nsha256: ' + 'b'.repeat(64) + '\nСтрока без маркера');
    expect(p.notes).toEqual(['Первое', 'Второе', 'Строка без маркера']);
    expect(p.sha256).toBe('b'.repeat(64));
  });

  it('релиз превращается в манифест обновления', () => {
    const m = parseGithubRelease(rel(), 'TimesNuRoman/project-tor');
    expect(m.version).toBe('0.1.0');
    expect(m.build).toBe('my999zzz');
    expect(m.releasedAt).toBe('2026-12-27');
    expect(m.notes).toEqual(['Каталог моделей', 'Проверка обновлений']);
    expect(m.source).toBe('github');
    expect(m.repo).toBe('TimesNuRoman/project-tor');
    expect(m.releaseUrl).toBe('https://github.com/TimesNuRoman/project-tor/releases/tag/v0.1.0-my999zzz');
    expect(m.installer).toEqual({
      url: 'https://github.com/TimesNuRoman/project-tor/releases/download/v0.1.0-my999zzz/setup.exe',
      size: 12345,
      sha256: 'a'.repeat(64),
      name: 'project-tor-setup-0.1.0-my999zzz-x64.exe'
    });
    expect(isUpdateAvailable({ version: APP_VERSION, build: 'my97db1r' }, m)).toBe(true);
    expect(isUpdateAvailable({ version: APP_VERSION, build: 'my999zzz' }, m)).toBe(false);
  });

  it('digest ассета важнее строки sha256 в описании', () => {
    const m = parseGithubRelease(
      rel({
        assets: [
          {
            name: 'Project.Tor.Setup.exe',
            size: 777,
            browser_download_url: 'https://github.com/x/setup.exe',
            digest: 'sha256:' + 'c'.repeat(64)
          }
        ]
      })
    );
    expect(m.installer && m.installer.sha256).toBe('c'.repeat(64));
    expect(m.installer && m.installer.size).toBe(777);
  });

  it('без .exe в ассетах установщика нет, новая версия всё равно видна', () => {
    const m = parseGithubRelease(rel({ tag_name: 'v0.2.0', assets: [{ name: 'readme.txt', size: 1 }] }));
    expect(m.installer).toBeNull();
    expect(m.version).toBe('0.2.0');
    expect(m.build).toBe('');
    expect(isUpdateAvailable({ version: '0.1.0', build: 'my97db1r' }, m)).toBe(true);
  });

  it('черновик, предрелиз и кривой тег отклоняются', () => {
    expect(() => parseGithubRelease(rel({ draft: true }))).toThrow(/черновик/);
    expect(() => parseGithubRelease(rel({ prerelease: true }))).toThrow(/предварительный/);
    expect(() => parseGithubRelease(rel({ tag_name: 'nightly' }))).toThrow(/не похож на версию/);
    expect(() => parseGithubRelease(null)).toThrow(/пустой ответ/);
  });

  it('update.json с сайта — источник site, поля GitHub сохраняются', () => {
    expect(parseUpdateManifest({ version: '0.1.0' }).source).toBe('site');
    const m = parseUpdateManifest({
      version: '0.1.0',
      build: 'my1',
      source: 'github',
      repo: 'TimesNuRoman/project-tor',
      releaseUrl: 'https://github.com/TimesNuRoman/project-tor/releases/tag/v0.1.0-my1'
    });
    expect(m.source).toBe('github');
    expect(m.repo).toBe('TimesNuRoman/project-tor');
    expect(m.releaseUrl).toContain('/releases/tag/');
  });
});

