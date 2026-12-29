import { describe, expect, it } from 'vitest';
import {
  buildCmsSite,
  codeDocument,
  exportHtml,
  faviconLinks,
  hasFaviconLink,
  insertCmsBlock,
  isRasterFavicon,
  previewSheetHtml,
  setCmsSettings,
  siteFavicon,
  siteFaviconSvg,
  wsBuildPreview,
  wsStarterProject,
  type Document,
  type Sheet
} from '../src/index';

function sheet(id: string, name: string, extra: Partial<Sheet> = {}): Sheet {
  return { id, name, w: 800, h: 600, background: '#FFFFFF', nodes: [], ...extra };
}

function docWith(sheets: Sheet[], active = sheets[0].id): Document {
  const a = sheets.find((s) => s.id === active) ?? sheets[0];
  return { version: 1, size: { w: a.w, h: a.h }, background: a.background, nodes: a.nodes, sheets, activeSheetId: a.id };
}

const decode = (uri: string) => decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ''));

describe('фавикон по умолчанию для сайтов редактора', () => {
  it('значок — первая буква названия на акцентной подложке', () => {
    const svg = siteFaviconSvg('Студия Гармония');
    expect(svg).toContain('fill="#FF4D2E"');
    expect(svg).toContain('>С</text>');
    expect(svg).toContain('fill="#FFFFFF"');
    expect(siteFaviconSvg('dvor.by')).toContain('>D</text>');
    expect(siteFaviconSvg('   ')).toContain('>С</text>');
    expect(siteFaviconSvg('')).toContain('>С</text>');
  });

  it('на светлом акценте буква тёмная, на тёмном — белая; чужой цвет заменяется фирменным', () => {
    expect(siteFaviconSvg('Студия', { accent: '#EDE82B' })).toContain('fill="#EDE82B"');
    expect(siteFaviconSvg('Студия', { accent: '#EDE82B' })).toContain('fill="#12161C">С<');
    expect(siteFaviconSvg('Студия', { accent: '#C86B33' })).toContain('fill="#FFFFFF">С<');
    expect(siteFaviconSvg('Студия', { accent: 'red;background:url(x)' })).toContain('fill="#FF4D2E"');
  });

  it('фавикон — data-URI с SVG внутри', () => {
    const uri = siteFavicon('Мастерская');
    expect(uri.startsWith('data:image/svg+xml,')).toBe(true);
    const svg = decode(uri);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('>М</text>');
  });

  it('свой значок в исходнике распознаётся, ссылки для head собираются', () => {
    expect(hasFaviconLink('<link rel="icon" href="/i.png" />')).toBe(true);
    expect(hasFaviconLink("<link rel='shortcut icon' href='i.ico'>")).toBe(true);
    expect(hasFaviconLink('<link rel="stylesheet" href="a.css" />')).toBe(false);
    expect(hasFaviconLink('')).toBe(false);

    const one = faviconLinks('data:image/svg+xml,AAA');
    expect(one).toContain('<link rel="icon" href="data:image/svg+xml,AAA" />');
    expect(one).not.toContain('apple-touch-icon');
    const png = faviconLinks('data:image/png;base64,AAAA', { appleTouch: isRasterFavicon('data:image/png;base64,AAAA') });
    expect(png).toContain('apple-touch-icon');
    expect(isRasterFavicon('data:image/svg+xml,AAA')).toBe(false);
    expect(faviconLinks('')).toBe('');
  });

  it('кодовый лист получает значок вкладки из названия, свой <link rel=icon> главнее', () => {
    const html = codeDocument({ html: '<p>x</p>', css: '', js: '' }, { title: 'Лендинг' });
    expect(html).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(decode(/<link rel="icon" href="(data:image\/svg\+xml,[^"]+)"/.exec(html)![1])).toContain('>Л</text>');

    const own = codeDocument({ html: '<link rel="icon" href="/my.svg" /><p>x</p>', css: '', js: '' }, { title: 'Лендинг' });
    expect(own).toContain('/my.svg');
    expect(own).not.toContain('data:image/svg+xml,');
  });

  it('экспорт блочного листа и просмотр макета тоже со значком', () => {
    const block = exportHtml({ version: 1, size: { w: 400, h: 300 }, background: '#fff', nodes: [] }, { title: 'Визитка' });
    expect(block).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(block)![0])).toContain('>В</text>');

    const d = docWith([
      sheet('s_code', 'Промо', { code: { html: '<p id="a">x</p>', css: '', js: '' } }),
      sheet('s_blocks', 'Слои')
    ]);
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(previewSheetHtml(d, 's_code'))![0])).toContain('>П</text>');
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(previewSheetHtml(d, 's_blocks'))![0])).toContain('>С</text>');
  });

  it('CMS-сайт: без загруженного фавикона — буква названия на акценте темы', () => {
    let d: Document = { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
    d = insertCmsBlock(d, 'hero', undefined).doc;
    d = setCmsSettings(d, { title: 'Студия', favicon: '' });
    const site = buildCmsSite(d);
    const home = site.pages.find((p) => p.page === 'home')!.html;
    expect(home).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(home)![0])).toContain('>С</text>');
    // подложка — акцент тёмной темы по умолчанию (#EDE82B)
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(home)![0])).toContain('fill="#EDE82B"');
  });

  it('CMS-сайт: загруженный фавикон главнее, для PNG добавляется apple-touch-icon', () => {
    let d: Document = { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
    d = insertCmsBlock(d, 'hero', undefined).doc;
    d = setCmsSettings(d, { title: 'Студия', favicon: 'data:image/png;base64,AAAA' });
    const home = buildCmsSite(d).pages[0].html;
    expect(home).toContain('<link rel="icon" href="data:image/png;base64,AAAA" />');
    expect(home).toContain('<link rel="apple-touch-icon" href="data:image/png;base64,AAAA" />');
    expect(home).not.toContain('data:image/svg+xml,');
  });

  it('сборка превью воркспейса ставит значок, если в проекте своего нет, и не дублирует чужой', () => {
    const build = wsBuildPreview(wsStarterProject());
    expect(build.html).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(decode(/data:image\/svg\+xml,[^"]+/.exec(build.html)![0])).toContain('>М</text>');

    const p = wsStarterProject();
    p.entries['index.html'] = {
      kind: 'file',
      content: p.entries['index.html'].content.replace('</head>', '<link rel="icon" href="/own.svg" /></head>')
    };
    const own = wsBuildPreview(p);
    expect(own.html).toContain('/own.svg');
    expect(own.html).not.toContain('data:image/svg+xml,');
  });
});
