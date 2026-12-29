import { describe, expect, it } from 'vitest';
import {
  CMS_BLOCKS,
  CMS_CSS,
  CMS_CSS_BODY,
  CMS_PAGES,
  CMS_SETTINGS_DEFAULT,
  CMS_TEMPLATES,
  CMS_THEMES,
  PLUGIN_CMS_ID,
  applyCmsPlugin,
  buildCmsSite,
  cmsAudit,
  cmsBlocksForPage,
  cmsBottom,
  cmsCss,
  cmsFontLinks,
  cmsFrames,
  cmsFramesByPage,
  cmsPageTitle,
  cmsSettings,
  cmsSettingsFromParams,
  cmsTemplateMissing,
  cmsZipName,
  insertCmsBlock,
  insertCmsTemplate,
  moveCmsBlock,
  normalizeCmsSettings,
  parseSocialsList,
  removeCmsBlock,
  setCmsContacts,
  setCmsPageMeta,
  setCmsSettings,
  setCmsTheme,
  themeTokens
} from '../src/cms';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { sanitizeParams, sanitizePresets, resolvePluginOps, upsertPlugin } from '../src/plugins';
import { applyBatch } from '../src/batch';
import { findNode, updateNode } from '../src/ops';
import type { Document, SceneNode } from '../src/types';

function doc(): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
}

function withBlocks(ids: [string, string?][]): Document {
  let d = doc();
  for (const [id, page] of ids) d = insertCmsBlock(d, id, page as never).doc;
  return d;
}

describe('CMS: реестр блоков', () => {
  it('id блоков уникальны, у каждого есть тексты, узлы и HTML', () => {
    const ids = CMS_BLOCKS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CMS_BLOCKS.length).toBe(18);
    for (const b of CMS_BLOCKS) {
      expect(b.name.length).toBeGreaterThan(2);
      expect(b.h).toBeGreaterThan(100);
      expect(b.pages.length).toBeGreaterThan(0);
      const nodes = b.nodes();
      expect(nodes.length).toBeGreaterThan(0);
      // каждый слот из texts есть среди текстовых слоёв блока
      const names = new Set(nodes.map((n) => n.name));
      for (const slot of Object.keys(b.texts)) {
        if (slot.startsWith('pl') || slot === 'ft1' || slot === 'ft2') continue;
        expect(names.has('t:' + slot)).toBe(true);
      }
    }
  });

  it('все id узлов уникальны по документу', () => {
    const d = withBlocks(CMS_BLOCKS.map((b) => [b.id, b.pages[0]] as [string, string]));
    const seen = new Set<string>();
    const walk = (n: SceneNode) => {
      expect(seen.has(n.id)).toBe(false);
      seen.add(n.id);
      if ('children' in n && Array.isArray((n as { children?: SceneNode[] }).children)) (n as { children: SceneNode[] }).children.forEach(walk);
    };
    d.nodes.forEach(walk);
  });

  it('на каждую страницу есть блоки', () => {
    expect(cmsBlocksForPage('home').length).toBe(12);
    expect(cmsBlocksForPage('about').map((b) => b.id)).toEqual(['page-head', 'about-text', 'team']);
    expect(cmsBlocksForPage('contacts').map((b) => b.id)).toEqual(['page-head', 'contacts']);
    expect(cmsBlocksForPage('article').map((b) => b.id)).toEqual(['page-head', 'article-head', 'article-body', 'related']);
  });

  it('плагин plug_cms есть в встроенных', () => {
    const p = BUILTIN_PLUGINS.find((x) => x.id === PLUGIN_CMS_ID);
    expect(p).toBeTruthy();
    expect(p!.ops.length).toBeGreaterThan(0);
    // ops плагина оставляют CMS-метку на фрейме
    const res = applyBatch(doc(), p!.ops);
    const frames = cmsFrames(res.doc);
    expect(frames.length).toBe(1);
    expect(frames[0].block.id).toBe('hero');
  });
});

describe('CMS: вставка, порядок, удаление', () => {
  it('вставка ставит фрейм в низ доски с детьми и меткой', () => {
    const d = withBlocks([['hero'], ['pricing']]);
    const frames = cmsFrames(d);
    expect(frames.map((f) => f.block.id)).toEqual(['hero', 'pricing']);
    const hero = frames[0].node;
    expect(hero.type).toBe('frame');
    expect(hero.name).toBe('CMS · Первый экран');
    expect(hero.w).toBe(1440);
    expect(hero.cms).toEqual({ block: 'hero', page: 'home' });
    expect((hero as { children: SceneNode[] }).children.length).toBeGreaterThan(5);
    // второй блок ниже первого и не наезжает на него
    expect(frames[1].node.y).toBeGreaterThanOrEqual(hero.y + hero.h);
  });

  it('дети фрейма лежат внутри него (абсолютные координаты) и едут вместе с ним', () => {
    let d = withBlocks([['hero'], ['pricing'], ['faq']]);
    const check = (doc: Document) => {
      for (const f of cmsFrames(doc)) {
        const kids = (f.node as { children: SceneNode[] }).children;
        expect(kids.length).toBeGreaterThan(0);
        for (const k of kids) {
          expect(k.x).toBeGreaterThanOrEqual(f.node.x);
          expect(k.x + k.w).toBeLessThanOrEqual(f.node.x + f.node.w + 1);
          expect(k.y).toBeGreaterThanOrEqual(f.node.y);
          expect(k.y).toBeLessThanOrEqual(f.node.y + f.node.h + 1);
        }
      }
    };
    check(d);
    const faqBefore = cmsFrames(d)[2];
    const faqKid = (faqBefore.node as { children: SceneNode[] }).children[0].y;
    const ids = cmsFrames(d).map((f) => f.node.id);
    d = moveCmsBlock(d, ids[2], -1);
    const faqAfter = cmsFrames(d).find((f) => f.node.id === ids[2])!;
    expect((faqAfter.node as { children: SceneNode[] }).children[0].y - faqKid).toBe(faqAfter.node.y - faqBefore.node.y);
    check(d);
  });

  it('блок внутренней страницы встаёт на выбранную страницу', () => {
    const d = withBlocks([['page-head', 'about'], ['about-text']]);
    const by = cmsFramesByPage(d);
    expect(by.about.map((f) => f.block.id)).toEqual(['page-head', 'about-text']);
    expect(by.home.length).toBe(0);
  });

  it('перемещение меняет порядок и координаты, край не двигается', () => {
    let d = withBlocks([['hero'], ['pricing'], ['faq']]);
    const ids = cmsFrames(d).map((f) => f.node.id);
    d = moveCmsBlock(d, ids[1], 1);
    expect(cmsFrames(d).map((f) => f.block.id)).toEqual(['hero', 'faq', 'pricing']);
    const ys = cmsFrames(d).map((f) => f.node.y);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[2]);
    const before = d;
    d = moveCmsBlock(d, cmsFrames(d)[0].node.id, -1);
    expect(d).toBe(before);
  });

  it('удаление убирает фрейм, чужой id игнорируется', () => {
    let d = withBlocks([['hero'], ['faq']]);
    const id = cmsFrames(d)[0].node.id;
    d = removeCmsBlock(d, id);
    expect(cmsFrames(d).map((f) => f.block.id)).toEqual(['faq']);
    expect(removeCmsBlock(d, 'nope')).toBe(d);
    expect(findNode(d, id)).toBeNull();
  });
});

describe('CMS: сборка сайта', () => {
  it('пустая доска даёт главную-заглушку и пустые страницы', () => {
    const site = buildCmsSite(doc(), { title: 'Мой сайт' });
    expect(site.pages.map((p) => p.page)).toEqual(['home']);
    expect(site.empty).toEqual(['about', 'contacts', 'article']);
    expect(site.pages[0].html).toContain('Мой сайт');
    expect(site.files.map((f) => f.name)).toEqual(['index.html', 'style.css']);
  });

  it('лендинг собирается в один index.html, тексты берутся с доски', () => {
    let d = withBlocks([['hero'], ['services'], ['pricing'], ['faq'], ['cta'], ['contacts'], ['footer']]);
    const hero = cmsFrames(d)[0].node;
    const title = (hero as { children: SceneNode[] }).children.find((n) => n.name === 't:title')!;
    d = updateNode(d, title.id, { text: 'Привет, мир' } as never);
    const site = buildCmsSite(d, { title: 'Студия' });
    expect(site.pages.length).toBe(1);
    const html = site.pages[0].html;
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Привет, мир');
    expect(html).toContain('id="services"');
    expect(html).toContain('id="pricing"');
    expect(html).toContain('id="faq"');
    expect(html).toContain('<details class="faq" open>');
    expect(html).toContain('<link rel="stylesheet" href="style.css" />');
    expect(site.files.find((f) => f.name === 'style.css')!.data).toBe(CMS_CSS);
    // ссылки меню ведут на якоря главной
    expect(html).toContain('href="#services"');
    expect(html).toContain('href="#pricing"');
  });

  it('многостраничный сайт: шапка и подвал общие, ссылки на страницы рабочие', () => {
    const d = withBlocks([
      ['hero'], ['services'], ['contacts'], ['footer'],
      ['page-head', 'about'], ['about-text', 'about'], ['team', 'about'],
      ['page-head', 'contacts'], ['contacts', 'contacts'],
      ['page-head', 'article'], ['article-head', 'article'], ['article-body', 'article']
    ]);
    const site = buildCmsSite(d, { title: 'Студия' });
    expect(site.pages.map((p) => p.page)).toEqual(['home', 'about', 'contacts', 'article']);
    expect(site.empty).toEqual([]);
    const about = site.pages.find((p) => p.page === 'about')!.html;
    expect(about).toContain('class="hd"'); // шапка из первого экрана
    expect(about).toContain('href="index.html#services"');
    expect(about).toContain('href="contacts.html"');
    expect(about).toContain('class="ft"'); // подвал с главной
    expect(about).toContain('class="about-grid"');
    const contacts = site.pages.find((p) => p.page === 'contacts')!.html;
    expect(contacts).toContain('id="contacts"');
    expect(contacts).toContain('type="submit"');
    const article = site.pages.find((p) => p.page === 'article')!.html;
    expect(article).toContain('<blockquote>');
    expect(site.files.map((f) => f.name)).toEqual(['index.html', 'about.html', 'contacts.html', 'article.html', 'style.css']);
    // подвал главной перечисляет все существующие страницы
    const home = site.pages[0].html;
    expect(home).toContain('href="about.html"');
    expect(home).toContain('href="article.html"');
  });

  it('тексты экранируются', () => {
    let d = withBlocks([['about-text', 'about']]);
    const frame = cmsFrames(d)[0].node as SceneNode & { children: SceneNode[] };
    const p1 = frame.children.find((n) => n.name === 't:p1')!;
    d = updateNode(d, p1.id, { text: '<script>alert(1)</script> & "кавычки"' } as never);
    const html = buildCmsSite(d).pages.find((p) => p.page === 'about')!.html;
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;кавычки&quot;');
  });

  it('предпросмотр переписывает ссылки на сообщения окну CMS', () => {
    const d = withBlocks([['hero'], ['footer'], ['page-head', 'about']]);
    const html = buildCmsSite(d, { preview: true, inlineCss: true }).pages[0].html;
    expect(html).not.toContain('href="about.html"');
    expect(html).toContain('data-cms-page="about"');
    expect(html).toContain("type:'cms:goto'");
    expect(html).toContain('<style>');
  });

  it('без слоёв-слотов блок берёт тексты по умолчанию', () => {
    const d = doc();
    const frame = { ...(insertCmsBlock(d, 'faq').frame as SceneNode) } as SceneNode & { children: SceneNode[] };
    frame.children = [];
    d.nodes = [frame];
    const html = buildCmsSite(d, { title: 'X' }).pages[0].html;
    expect(html).toContain('Сколько стоит сайт?');
  });

  it('ZIP-архив корректный', () => {
    const d = withBlocks([['hero'], ['page-head', 'about'], ['about-text', 'about']]);
    const site = buildCmsSite(d, { title: 'Студия' });
    const z = site.zip;
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x04034b50); // локальный заголовок
    const end = z.length - 22;
    expect(dv.getUint32(end, true)).toBe(0x06054b50); // конец центрального каталога
    expect(dv.getUint16(end + 8, true)).toBe(site.files.length);
    expect(dv.getUint16(end + 10, true)).toBe(site.files.length);
    const dec = new TextDecoder();
    // в архиве лежат имена файлов и содержимое страниц
    const text = dec.decode(z);
    for (const f of site.files) expect(text).toContain(f.name);
    expect(text).toContain('Студия');
    // смещения центрального каталога указывают на локальные заголовки
    const cdOff = dv.getUint32(end + 16, true);
    expect(dv.getUint32(cdOff, true)).toBe(0x02014b50);
  });

  it('имя архива — из названия сайта', () => {
    expect(cmsZipName('Студия')).toBe('студия.zip');
    expect(cmsZipName('  My Site!  ')).toBe('my-site.zip');
    expect(cmsZipName('')).toBe('site.zip');
  });

  it('CMS_PAGES перечисляет четыре страницы', () => {
    expect(CMS_PAGES.map((p) => p.file)).toEqual(['index.html', 'about.html', 'contacts.html', 'article.html']);
    expect(cmsBottom(doc())).toBe(0);
  });
});

// ===== Апгрейд CMS-плагина: настройки, тема, якоря, SEO, контакты, шаблоны, аудит =====

describe('CMS: настройки сайта в документе', () => {
  it('пустой документ даёт дефолты, частичный doc.cms сливается с ними', () => {
    expect(cmsSettings(doc())).toEqual(CMS_SETTINGS_DEFAULT);
    const d: Document = { ...doc(), cms: { title: 'Студия', lang: 'en', theme: CMS_THEMES.light } };
    const s = cmsSettings(d);
    expect(s.title).toBe('Студия');
    expect(s.lang).toBe('en');
    expect(s.theme.preset).toBe('light');
    expect(s.theme.bg).toBe('#F6F1E9');
    expect(s.description).toBe('');
    expect(s.contacts).toEqual({ phone: '', email: '', address: '', hours: '' });
  });

  it('нормализация: цвета, язык, адрес, фавикон, соцсети, длины и лишние поля', () => {
    const th = normalizeCmsSettings({ theme: { bg: '#abc', text: '#AABBCC', accent: 'red' } }).theme;
    expect(th.bg).toBe('#abc');
    expect(th.text).toBe('#AABBCC');
    expect(th.accent).toBe('#EDE82B');
    expect(normalizeCmsSettings({ theme: { bg: '#12345' } }).theme.bg).toBe('#0B0B0B');

    expect(normalizeCmsSettings({ lang: 'ru-RU' }).lang).toBe('ru-RU');
    expect(normalizeCmsSettings({ lang: 'russian' }).lang).toBe('ru');

    expect(normalizeCmsSettings({ siteUrl: 'example.by/' }).siteUrl).toBe('');
    expect(normalizeCmsSettings({ siteUrl: 'https://example.by/' }).siteUrl).toBe('https://example.by');
    expect(normalizeCmsSettings({ siteUrl: 'https://example.by' }).siteUrl).toBe('https://example.by');

    expect(normalizeCmsSettings({ favicon: 'https://example.by/i.png' }).favicon).toBe('');
    expect(normalizeCmsSettings({ favicon: 'data:image/png;base64,AAAA' }).favicon).toBe('data:image/png;base64,AAAA');
    expect(normalizeCmsSettings({ favicon: 'data:image/png;base64,' + 'A'.repeat(220 * 1024) }).favicon).toBe('');

    const many = Array.from({ length: 9 }, (_, i) => ({ label: 'S' + i, url: 'https://t.me/' + i }));
    const socs = normalizeCmsSettings({ socials: [...many, { label: 'XSS', url: 'javascript:alert(1)' }] }).socials;
    expect(socs.length).toBe(8);
    expect(socs.some((s) => s.url.startsWith('javascript:'))).toBe(false);

    expect(normalizeCmsSettings({ title: 'x'.repeat(200), description: 'y'.repeat(400) }).title.length).toBe(80);
    expect(normalizeCmsSettings({ description: 'y'.repeat(400) }).description.length).toBe(200);
    expect(normalizeCmsSettings({ extra: 'поле из будущей версии', title: 42 as never }).title).toBe('');

    const pages = normalizeCmsSettings({ pages: { home: { inMenu: false, title: 'Главная' }, about: { inMenu: false } } }).pages;
    expect(pages.home).toEqual({ title: 'Главная' }); // inMenu у главной отброшен, название осталось
    expect(pages.about).toEqual({ inMenu: false });
  });

  it('setCmsSettings чистый и идемпотентный, вложенные хелперы не мутируют документ', () => {
    const d = doc();
    const before = JSON.stringify(d);
    const next = setCmsSettings(d, { title: 'Студия' });
    expect(next).not.toBe(d);
    expect(d.cms).toBeUndefined();
    expect(JSON.stringify(d)).toBe(before);
    expect(next.cms?.title).toBe('Студия');
    expect(next.nodes).toBe(d.nodes);

    const again = setCmsSettings(next, { title: 'Студия' });
    expect(again.cms).toEqual(next.cms);

    const withTheme = setCmsTheme(next, { preset: 'light' });
    expect(withTheme.cms?.theme?.bg).toBe('#F6F1E9');
    expect(withTheme.cms?.title).toBe('Студия');
    const withContact = setCmsContacts(withTheme, { phone: '+375 (29) 111-22-33' });
    expect(withContact.cms?.contacts?.phone).toBe('+375 (29) 111-22-33');
    expect(withContact.cms?.contacts?.email).toBe('');
    const withMeta = setCmsPageMeta(withContact, 'about', { title: 'О компании', inMenu: false });
    expect(withMeta.cms?.pages?.about).toEqual({ title: 'О компании', inMenu: false });
    expect(withMeta.cms?.title).toBe('Студия');
  });
});

describe('CMS: тема, палитра, шрифты', () => {
  it('дефолтный CSS совпадает с CMS_CSS, а тело стилей без литеральных цветов', () => {
    expect(cmsCss(CMS_SETTINGS_DEFAULT)).toBe(CMS_CSS);
    expect(CMS_CSS_BODY.match(/#[0-9a-fA-F]{3,8}/g) ?? []).toEqual([]);
    expect(CMS_CSS_BODY.includes('rgba(')).toBe(false);
    expect(CMS_CSS).toContain(':root{--bg:#0B0B0B;');
    expect(CMS_CSS).toContain('font:400 17px/1.6 var(--font-body)');
  });

  it('светлая тема даёт свои токены', () => {
    const css = cmsCss(setCmsSettings(doc(), { theme: CMS_THEMES.light }).cms ? { ...CMS_SETTINGS_DEFAULT, theme: CMS_THEMES.light } : CMS_SETTINGS_DEFAULT);
    expect(css).toContain('--bg:#F6F1E9');
    expect(css).toContain('--accent:#C86B33');
    expect(css).toContain('--accent-ink:#FFFFFF');
    expect(css).toContain('--text:#141416');
  });

  it('своя тема вычисляет цвет текста на акценте по яркости', () => {
    const t1 = themeTokens({ preset: 'custom', bg: '#FFFFFF', text: '#000000', accent: '#FFFFFF', fontHead: 'unbounded', fontBody: 'golos' });
    expect(t1['--accent-ink']).toBe('#0B0B0B');
    const t2 = themeTokens({ preset: 'custom', bg: '#FFFFFF', text: '#000000', accent: '#000000', fontHead: 'unbounded', fontBody: 'golos' });
    expect(t2['--accent-ink']).toBe('#FFFFFF');
    expect(t2['--bg2']).toBe('#FFFFFF');
  });

  it('подключение шрифтов зависит от темы, системные — без внешних запросов', () => {
    const def = cmsFontLinks(CMS_THEMES['tor-dark']);
    expect(def).toContain('Unbounded');
    expect(def).toContain('Golos+Text');
    expect(def).toContain('preconnect');
    expect(cmsFontLinks({ ...CMS_THEMES['tor-dark'], fontHead: 'manrope' })).toContain('Manrope');
    expect(cmsFontLinks({ ...CMS_THEMES['tor-dark'], fontHead: 'system', fontBody: 'system' })).toBe('');

    const d = setCmsSettings(withBlocks([['hero'], ['footer']]), {
      theme: { ...CMS_THEMES['tor-dark'], fontHead: 'system', fontBody: 'system', preset: 'custom' }
    });
    const site = buildCmsSite(d);
    expect(site.pages[0].html).not.toContain('fonts.googleapis.com');
    expect(String(site.files.find((f) => f.name === 'style.css')!.data)).toContain('--font-head:system-ui');
  });
});

describe('CMS: SEO', () => {
  const base = () =>
    setCmsSettings(withBlocks([['hero'], ['contacts'], ['footer'], ['page-head', 'about'], ['about-text', 'about']]), {
      title: 'Студия',
      description: 'Делаем сайты'
    });

  it('язык, title и description по умолчанию и после настройки', () => {
    const html = buildCmsSite(base(), { title: 'Студия' }).pages[0].html;
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<title>Студия</title>');
    expect(html).toContain('<meta name="description" content="Делаем сайты" />');
    expect(html).toContain('<meta name="theme-color" content="#0B0B0B" />');

    const site = buildCmsSite(setCmsSettings(base(), { lang: 'en', title: 'Studio', description: '' }));
    const home = site.pages[0].html;
    expect(home).toContain('<html lang="en">');
    expect(home).toContain('<title>Studio</title>');
    expect(home).not.toContain('name="description"');
    const about = site.pages.find((p) => p.page === 'about')!.html;
    expect(about).toContain('<title>О нас — Studio</title>');
  });

  it('метаданные страницы меняют меню, подвал, title и description', () => {
    let d = base();
    d = setCmsPageMeta(d, 'about', { title: 'О компании', description: 'Про нас' });
    const site = buildCmsSite(d);
    const about = site.pages.find((p) => p.page === 'about')!;
    expect(about.title).toBe('О компании');
    expect(about.html).toContain('<title>О компании — Студия</title>');
    expect(about.html).toContain('<meta name="description" content="Про нас" />');
    const home = site.pages[0].html;
    expect(home).toContain('>О компании</a>'); // в подвале
    expect(home).toContain('name="description" content="Делаем сайты"');
    expect(cmsPageTitle(cmsSettings(d), 'about')).toBe('О компании');
  });

  it('с siteUrl появляются canonical, OG, sitemap и robots; без него файлы прежние', () => {
    const noUrl = buildCmsSite(base());
    expect(noUrl.files.map((f) => f.name)).toEqual(['index.html', 'about.html', 'style.css']);

    const d = setCmsSettings(base(), { siteUrl: 'https://example.by/', favicon: 'data:image/png;base64,AAAA' });
    const site = buildCmsSite(d);
    expect(site.files.map((f) => f.name)).toEqual(['index.html', 'about.html', 'style.css', 'sitemap.xml', 'robots.txt']);
    const home = site.pages[0].html;
    expect(home).toContain('<link rel="canonical" href="https://example.by/" />');
    expect(home).toContain('<meta property="og:url" content="https://example.by/" />');
    expect(home).toContain('<meta property="og:locale" content="ru_RU" />');
    expect(home).toContain('<meta property="og:type" content="website" />');
    expect(home).toContain('<link rel="icon" href="data:image/png;base64,AAAA" />');
    const about = site.pages.find((p) => p.page === 'about')!.html;
    expect(about).toContain('<link rel="canonical" href="https://example.by/about.html" />');
    const sm = String(site.files.find((f) => f.name === 'sitemap.xml')!.data);
    expect(sm).toContain('<loc>https://example.by/</loc>');
    expect(sm).toContain('<loc>https://example.by/about.html</loc>');
    expect(sm).not.toContain('lastmod');
    const rb = String(site.files.find((f) => f.name === 'robots.txt')!.data);
    expect(rb).toContain('Sitemap: https://example.by/sitemap.xml');
  });

  it('inMenu: false убирает страницу из меню и подвала, но не из sitemap', () => {
    const d = setCmsSettings(base(), { siteUrl: 'https://example.by' });
    const d2 = setCmsPageMeta(d, 'about', { inMenu: false });
    const site = buildCmsSite(d2);
    expect(site.pages.map((p) => p.page)).toEqual(['home', 'about']);
    expect(site.pages[0].html).not.toContain('href="about.html"');
    expect(String(site.files.find((f) => f.name === 'sitemap.xml')!.data)).toContain('about.html');
  });

  it('пользовательские строки экранируются в head', () => {
    const d = setCmsSettings(withBlocks([['hero']]), { title: '<b>&"Студия"', description: 'кавычки " и <тег>' });
    const html = buildCmsSite(d).pages[0].html;
    expect(html).not.toContain('<b>&');
    expect(html).toContain('&lt;b&gt;&amp;&quot;Студия&quot;');
    expect(html).toContain('кавычки &quot; и &lt;тег&gt;');
  });
});

describe('CMS: якоря и ссылки', () => {
  it('id="top" ровно один и стоит на body, а не на шапке страницы', () => {
    const d = withBlocks([['hero'], ['contacts'], ['footer'], ['page-head', 'about'], ['article-head', 'article'], ['article-body', 'article']]);
    for (const p of buildCmsSite(d).pages) {
      const ids = p.html.match(/id="top"/g) ?? [];
      expect(ids.length).toBe(1);
      expect(p.html).toContain('<body id="top">');
      expect(p.html).not.toContain('class="phead" id="top"');
    }
  });

  it('дубли секций получают суффикс -2, id в документе уникальны', () => {
    const d = withBlocks([['hero'], ['services'], ['services'], ['footer']]);
    const html = buildCmsSite(d).pages[0].html;
    expect(html).toContain('id="services"');
    expect(html).toContain('id="services-2"');
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('пункт меню без секции не выводится, кнопка героя ведёт на верх', () => {
    const html = buildCmsSite(withBlocks([['hero'], ['contacts'], ['footer']])).pages[0].html;
    expect(html).not.toContain('#cases');
    expect(html).not.toContain('#pricing');
    expect(html).toContain('href="#contacts"');
    expect(html).toContain('href="#top"');
  });

  it('c.link не оставляет мёртвых хешей, aria-current на текущей странице', () => {
    const d = withBlocks([['hero'], ['services'], ['contacts'], ['footer'], ['page-head', 'about'], ['about-text', 'about']]);
    const site = buildCmsSite(d);
    expect(site.anchors.home).toEqual(['hero', 'services', 'contacts']);
    const about = site.pages.find((p) => p.page === 'about')!.html;
    expect(about).toContain('href="index.html#services"');
    expect(about).not.toContain('#nope');
    expect(about).toContain('aria-current="page"');
    const home = site.pages[0].html;
    expect(home).toContain('<a class="hd-brand" href="#top" aria-current="page">');
  });

  it('tel: и mailto: только для валидных значений', () => {
    let d = withBlocks([['contacts']]);
    d = setCmsSettings(d, { contacts: { phone: '+375 (29) 123-45-67', email: 'info@studio.by', address: '', hours: '' } });
    let html = buildCmsSite(d, { title: 'X' }).pages[0].html;
    expect(html).toContain('href="tel:+375291234567"');
    expect(html).toContain('href="mailto:info@studio.by"');

    d = setCmsSettings(d, { contacts: { phone: 'нет цифр', email: 'не почта', address: '', hours: '' } });
    html = buildCmsSite(d, { title: 'X' }).pages[0].html;
    expect(html).not.toContain('tel:');
    expect(html).not.toContain('mailto:');
    expect(html).toContain('нет цифр');
    expect(html).toContain('не почта');
  });
});

describe('CMS: контакты и соцсети', () => {
  it('настройки подставляются в контакты и подвал, правка слота важнее', () => {
    let d = withBlocks([['contacts'], ['footer']]);
    d = setCmsSettings(d, {
      contacts: { phone: '+375 (29) 111-22-33', email: 'info@studio.by', address: 'Барановичи', hours: '' },
      socials: [{ label: 'Telegram', url: 'https://t.me/studio' }]
    });
    let html = buildCmsSite(d, { title: 'X' }).pages[0].html;
    expect(html).toContain('+375 (29) 111-22-33');
    expect(html).not.toContain('000-00-00');
    expect(html).toContain('mailto:info@studio.by');
    expect((html.match(/class="soc"/g) ?? []).length).toBe(2);
    expect(html).toContain('<a href="https://t.me/studio" target="_blank" rel="noopener noreferrer">Telegram</a>');

    // правка слота на доске важнее настроек
    const contactsFrame = cmsFrames(d).find((f) => f.block.id === 'contacts')!;
    const kids = (contactsFrame.node as { children: SceneNode[] }).children;
    const telNode = kids.find((n) => n.name === 't:phone')!;
    const edited = updateNode(d, telNode.id, { text: 'Наш телефон: 123' } as never);
    html = buildCmsSite(edited, { title: 'X' }).pages[0].html;
    expect(html).toContain('Наш телефон: 123');
    expect((html.match(/\+375 \(29\) 111-22-33/g) ?? []).length).toBe(1); // остался только в подвале

    // пустой слот не «воскрешается» настройкой
    const emptied = updateNode(d, telNode.id, { text: '' } as never);
    html = buildCmsSite(emptied, { title: 'X' }).pages[0].html;
    expect(html).not.toContain('<span>Телефон</span><a');
  });

  it('вставка блока контактов кладёт телефон из настроек в слой', () => {
    const s = cmsSettings(setCmsSettings(doc(), { contacts: { phone: '+375 (44) 555-66-77', email: '', address: '', hours: '' } }));
    const res = insertCmsBlock(doc(), 'contacts', 'contacts', s);
    const kids = (res.frame as SceneNode & { children: SceneNode[] }).children;
    const tel = kids.find((n) => n.name === 't:phone') as unknown as { text: string };
    expect(tel.text).toBe('+375 (44) 555-66-77');
    const old = insertCmsBlock(doc(), 'contacts', 'contacts');
    const oldTel = ((old.frame as SceneNode & { children: SceneNode[] }).children.find((n) => n.name === 't:phone') as unknown as { text: string }).text;
    expect(oldTel).toBe('+375 (29) 000-00-00');
  });

  it('пустой список соцсетей не даёт разметки', () => {
    const html = buildCmsSite(withBlocks([['contacts'], ['footer']]), { title: 'X' }).pages[0].html;
    expect(html).not.toContain('class="soc"');
  });

  it('parseSocialsList разбирает строку и пропускает мусор', () => {
    expect(parseSocialsList('VK=https://vk.com/x; TG=https://t.me/y')).toEqual([
      { label: 'VK', url: 'https://vk.com/x' },
      { label: 'TG', url: 'https://t.me/y' }
    ]);
    expect(parseSocialsList('мусор; JS=javascript:alert(1); mail=mailto:hi@studio.by\nTG=https://t.me/x')).toEqual([
      { label: 'mail', url: 'mailto:hi@studio.by' },
      { label: 'TG', url: 'https://t.me/x' }
    ]);
    expect(parseSocialsList('')).toEqual([]);
  });
});

describe('CMS: стартовые наборы', () => {
  it('landing-full даёт 12 блоков, повтор ничего не добавляет', () => {
    const one = insertCmsTemplate(doc(), 'landing-full');
    expect(one.added.length).toBe(12);
    expect(one.skipped.length).toBe(0);
    expect(cmsFrames(one.doc).length).toBe(12);
    const two = insertCmsTemplate(one.doc, 'landing-full');
    expect(two.added).toEqual([]);
    expect(two.skipped.length).toBe(12);
    expect(cmsFrames(two.doc).length).toBe(12);
    expect(cmsTemplateMissing(two.doc, 'landing-full').length).toBe(0);
  });

  it('site собирает 4 страницы (21 блок), page ограничивает выборку', () => {
    const res = insertCmsTemplate(doc(), 'site');
    expect(res.added.length).toBe(21);
    const by = cmsFramesByPage(res.doc);
    expect(by.home.length).toBe(12);
    expect(by.about.map((f) => f.block.id)).toEqual(['page-head', 'about-text', 'team']);
    expect(by.contacts.map((f) => f.block.id)).toEqual(['page-head', 'contacts']);
    expect(by.article.map((f) => f.block.id)).toEqual(['page-head', 'article-head', 'article-body', 'related']);
    const site = buildCmsSite(res.doc);
    expect(site.pages.map((p) => p.page)).toEqual(['home', 'about', 'contacts', 'article']);
    expect(site.empty).toEqual([]);

    const onlyAbout = insertCmsTemplate(doc(), 'site', { page: 'about' });
    expect(onlyAbout.added.map((a) => a.block)).toEqual(['page-head', 'about-text', 'team']);
    expect(cmsFramesByPage(onlyAbout.doc).home.length).toBe(0);
  });

  it('CMS_TEMPLATES содержит три набора с нужными размерами', () => {
    expect(CMS_TEMPLATES.map((t) => t.id)).toEqual(['landing-min', 'landing-full', 'site']);
    expect(CMS_TEMPLATES.find((t) => t.id === 'landing-min')!.items.length).toBe(6);
    expect(insertCmsTemplate(doc(), 'landing-min').added.length).toBe(6);
  });
});

describe('CMS: проверка перед сборкой', () => {
  it('пустая доска — ошибка empty-board, пустые страницы — предупреждения', () => {
    const list = cmsAudit(doc());
    expect(list.find((w) => w.code === 'empty-board')!.level).toBe('error');
    expect(list.filter((w) => w.code === 'empty-page').length).toBe(3);
    expect(buildCmsSite(doc()).warnings.some((w) => w.code === 'empty-board')).toBe(true);
  });

  it('нет первого экрана, дубли шапки и подвала, пустой слот', () => {
    expect(cmsAudit(withBlocks([['contacts'], ['footer']])).some((w) => w.code === 'no-hero')).toBe(true);
    expect(cmsAudit(withBlocks([['hero'], ['hero']])).some((w) => w.code === 'dup-hero')).toBe(true);
    expect(cmsAudit(withBlocks([['hero'], ['footer'], ['footer']])).some((w) => w.code === 'dup-footer')).toBe(true);
    expect(cmsAudit(withBlocks([['hero'], ['services'], ['services']])).some((w) => w.code === 'dup-anchor')).toBe(true);

    let d = withBlocks([['hero']]);
    const kids = (cmsFrames(d)[0].node as { children: SceneNode[] }).children;
    const title = kids.find((n) => n.name === 't:title')!;
    d = updateNode(d, title.id, { text: '' } as never);
    expect(cmsAudit(d).some((w) => w.code === 'empty-slot')).toBe(true);
  });

  it('контакты-заглушки, длинный заголовок, пустая страница', () => {
    expect(cmsAudit(withBlocks([['hero'], ['contacts']])).some((w) => w.code === 'contacts-placeholder')).toBe(true);
    const long = setCmsSettings(withBlocks([['hero']]), { title: 'Т'.repeat(80) });
    expect(cmsAudit(long).some((w) => w.code === 'title-long')).toBe(true);
    const short = setCmsSettings(withBlocks([['hero']]), { title: 'Студия', description: 'Коротко' });
    expect(cmsAudit(short).some((w) => w.code === 'title-long')).toBe(false);
    const pages = cmsAudit(withBlocks([['hero']])).filter((w) => w.code === 'empty-page');
    expect(pages.map((w) => w.page)).toEqual(['about', 'contacts', 'article']);
  });

  it('битые адрес, фавикон и соцсети ловятся по сырым значениям', () => {
    const d: Document = {
      ...withBlocks([['hero'], ['contacts']]),
      cms: { siteUrl: 'example.by', favicon: 'https://example.by/i.png', socials: [{ label: 'X', url: 'javascript:alert(1)' }] }
    };
    const codes = cmsAudit(d).map((w) => w.code);
    expect(codes).toContain('bad-site-url');
    expect(codes).toContain('bad-favicon');
    expect(codes).toContain('bad-social');
  });

  it('без hero и footer шапка внутренних страниц простая, без фантомных текстов', () => {
    const d = withBlocks([['page-head', 'about'], ['about-text', 'about']]);
    const html = buildCmsSite(d).pages.find((p) => p.page === 'about')!.html;
    expect(html).toContain('<header class="hd"><div class="wrap hd-in">');
    expect(html).not.toContain('Обсудить проект');
    expect(html).toContain('class="hd-brand"');
    expect(html).not.toContain('class="ft"');
  });
});

describe('CMS: плагин и путь агента', () => {
  const plug = BUILTIN_PLUGINS.find((p) => p.id === PLUGIN_CMS_ID)!;

  it('plug_cms объявляет параметры и пресеты, они проходят санитайзер', () => {
    expect(plug.params && plug.params.length).toBeGreaterThanOrEqual(13);
    expect(plug.presets && plug.presets.length).toBe(3);
    const params = sanitizeParams(plug.params);
    expect(params.length).toBe((plug.params ?? []).length);
    for (const p of params) expect(p.id).toMatch(/^[a-z0-9_]+$/);
    const presets = sanitizePresets(plug.presets, params);
    expect(presets.length).toBe(3);
    const ids = new Set(params.map((p) => p.id));
    for (const pr of presets) {
      for (const k of Object.keys(pr.values)) expect(ids.has(k)).toBe(true);
    }
    expect(plug.sheetHint).toBeTruthy();
  });

  it('resolvePluginOps подставляет {{title}}', () => {
    const ops = resolvePluginOps(plug, { title: 'Студия' });
    const title = ops.find((o) => (o as { name?: string }).name === 't:title') as unknown as { text: string };
    expect(title.text).toBe('Студия');
  });

  it('cmsSettingsFromParams переносит значения параметров в настройки', () => {
    const res = cmsSettingsFromParams({
      title: 'Студия',
      phone: '+375 (29) 123-45-67',
      theme: 'light',
      accent: '#123456',
      fonts: 'system',
      socials: 'TG=https://t.me/x',
      template: 'landing-min'
    });
    expect(res.template).toBe('landing-min');
    expect(res.settings.title).toBe('Студия');
    expect(res.settings.contacts && res.settings.contacts.phone).toBe('+375 (29) 123-45-67');
    expect(res.settings.theme).toEqual({
      preset: 'custom',
      bg: '#F6F1E9',
      text: '#141416',
      accent: '#123456',
      fontHead: 'system',
      fontBody: 'system'
    });
    expect(res.settings.socials).toEqual([{ label: 'TG', url: 'https://t.me/x' }]);

    const empty = cmsSettingsFromParams({});
    expect(empty.settings).toEqual({});
    expect(empty.template).toBe('hero');
  });

  it('applyCmsPlugin пишет настройки и блоки, без values — только hero, повтор идемпотентен', () => {
    const noValues = applyCmsPlugin(doc());
    expect(noValues.doc.cms).toBeUndefined();
    expect(noValues.added).toEqual([{ block: 'hero', page: 'home' }]);
    const againNo = applyCmsPlugin(noValues.doc);
    expect(againNo.added).toEqual([]);
    expect(againNo.skipped).toEqual([{ block: 'hero', page: 'home' }]);
    expect(cmsFrames(againNo.doc).length).toBe(1);

    const res = applyCmsPlugin(doc(), { title: 'Студия', template: 'landing-min', theme: 'light' });
    expect(res.doc.cms?.title).toBe('Студия');
    expect(cmsSettings(res.doc).theme.preset).toBe('light');
    expect(res.added.length).toBe(6);
    expect(res.summary).toContain('Добавлено: 6');
    const repeat = applyCmsPlugin(res.doc, { title: 'Студия', template: 'landing-min', theme: 'light' });
    expect(repeat.added).toEqual([]);
    expect(cmsFrames(repeat.doc).length).toBe(6);
  });

  it('upsertPlugin сохраняет params и presets', () => {
    const res = upsertPlugin([], {
      name: 'Мой CMS',
      params: [{ id: 'title', label: 'Название', type: 'text', default: '' }],
      presets: [{ id: 'p1', label: 'Пресет', values: { title: 'X' } }]
    });
    expect(res.plugin.params?.length).toBe(1);
    expect(res.plugin.presets?.length).toBe(1);
    const upd = upsertPlugin(res.plugins, { id: res.plugin.id, name: 'Мой CMS' });
    expect(upd.plugin.params?.length).toBe(1);
    expect(upd.plugin.presets?.length).toBe(1);
  });
});

describe('CMS: детерминированность и устойчивость', () => {
  it('сборка детерминирована при opts.when и не мутирует документ', () => {
    const d = setCmsSettings(insertCmsTemplate(doc(), 'site').doc, { title: 'Студия' });
    const before = JSON.stringify(d);
    const when = new Date(2026, 11, 24, 12, 0, 0);
    const a = buildCmsSite(d, { when });
    const b = buildCmsSite(d, { when });
    expect(a.pages.map((p) => p.html)).toEqual(b.pages.map((p) => p.html));
    expect(a.files.map((f) => f.name)).toEqual(b.files.map((f) => f.name));
    expect(String(a.files.find((f) => f.name === 'style.css')!.data)).toBe(cmsCss(cmsSettings(d)));
    const dec = new TextDecoder();
    expect(dec.decode(a.zip)).toBe(dec.decode(b.zip));
    expect(JSON.stringify(d)).toBe(before);
  });

  it('длинные слова и тексты собираются без ошибок и без обрывков тегов', () => {
    let d = withBlocks([['hero'], ['faq'], ['footer']]);
    const hero = cmsFrames(d)[0].node as SceneNode & { children: SceneNode[] };
    const title = hero.children.find((n) => n.name === 't:title')!;
    d = updateNode(d, title.id, { text: 'Я'.repeat(160) + ' <b>' } as never);
    d = setCmsSettings(d, { title: 'Н'.repeat(300), description: 'О'.repeat(400) });
    const site = buildCmsSite(d);
    const html = site.pages[0].html;
    expect(html).toContain('Я'.repeat(160) + ' &lt;b&gt;');
    expect(String(site.files.find((f) => f.name === 'style.css')!.data)).toContain('overflow-wrap:anywhere');
    expect((html.match(/<section/g) ?? []).length).toBe((html.match(/<\/section>/g) ?? []).length);
    expect(html).not.toContain('id="<');
  });
});
