import type { Document, SceneNode } from '../types';
import { isContainer } from '../geometry';
import { activeSheetOf, codeDocument, codeIsEmpty } from '../code';
import { faviconLinks, siteFavicon } from '../favicon';
import { buildFontGenTtf, fontGenFamily, normalizeFontGenRecipe } from '../fontgen';

/** Base64 для встраивания сгенерированного шрифта в HTML (работает и в браузере, и в Node). */
function b64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? chars[c & 63] : '=';
  }
  return out;
}

/** @font-face для сгенерированных шрифтов, использованных в текстах документа. */
export function fontGenFaceCss(doc: Document): string {
  const seen = new Set<string>();
  const rules: string[] = [];
  const walk = (list: SceneNode[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const n of list) {
      if (!n) continue;
      const r = normalizeFontGenRecipe((n as { fontGen?: unknown }).fontGen);
      if (n.type === 'text' && r) {
        const fam = fontGenFamily(r);
        if (!seen.has(fam)) {
          seen.add(fam);
          rules.push(
            '@font-face{font-family:\'' + fam + '\';src:url(data:font/ttf;base64,' + b64(buildFontGenTtf(r)) + ") format('truetype');font-weight:400;font-style:normal}"
          );
        }
      }
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(doc.nodes);
  return rules.join('\n');
}

export interface HtmlExportOptions {
  /** Include a wrapper element sized to the document. */
  wrap?: boolean;
  /** Emit Tailwind-friendly class names instead of inline styles. */
  tailwind?: boolean;
  title?: string;
  /** Адрес страницы для canonical и og:url. */
  seoUrl?: string;
  /** Своё meta description (иначе берётся из текста страницы). */
  seoDescription?: string;
  /** Картинка для og:image (иначе первая картинка страницы). */
  seoImage?: string;
  siteName?: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Экранирование адреса картинки внутри CSS url('...'). */
function cssUrl(s: string): string {
  return s.replace(/[()'\"\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}

function styleOf(n: SceneNode): string {
  const parts: string[] = [];
  parts.push('position:absolute');
  parts.push('left:' + n.x + 'px');
  parts.push('top:' + n.y + 'px');
  parts.push('width:' + n.w + 'px');
  parts.push('height:' + n.h + 'px');
  if ((n.glass ?? 0) > 0) {
    parts.push('backdrop-filter:blur(' + n.glass + 'px)');
    parts.push('-webkit-backdrop-filter:blur(' + n.glass + 'px)');
    if (!n.fill) parts.push('background:rgba(255,255,255,0.55)');
  }
  if (n.rotation) parts.push('transform:rotate(' + n.rotation + 'deg)');
  if (n.opacity !== 1) parts.push('opacity:' + n.opacity);
  if (n.fill) parts.push('background:' + n.fill);
  else parts.push('background:transparent');
  if (n.stroke) {
    parts.push('border:' + n.strokeWidth + 'px solid ' + n.stroke);
    parts.push('box-sizing:border-box');
  }
  if (n.type === 'rect' || n.type === 'frame' || n.type === 'image' || n.type === 'group') {
    if (n.radius) parts.push('border-radius:' + n.radius + 'px');
  }
  if (n.type === 'ellipse') parts.push('border-radius:50%');
  if (n.type === 'line') {
    parts.push('background:transparent');
    if (n.stroke) parts.push('border-top:' + Math.max(1, n.strokeWidth) + 'px solid ' + n.stroke);
    parts.push('height:0px');
    const angle = (Math.atan2(n.h, n.w) * 180) / Math.PI;
    parts.push('transform:rotate(' + angle + 'deg)');
    parts.push('transform-origin:left center');
  }
  if (n.type === 'text') {
    const t = n as SceneNode & {
      fontSize: number;
      fontWeight: number;
      fontFamily: string;
      align: string;
      lineHeight: number;
      text: string;
    };
    // Цвет букв — заливка узла (градиент и фото красятся ниже, в paint).
    const fillColor = typeof n.fill === 'string' ? n.fill.trim() : '';
    if (fillColor && !/gradient\(/i.test(fillColor)) parts.push('color:' + fillColor);
    parts.push('font-size:' + t.fontSize + 'px');
    parts.push('font-weight:' + t.fontWeight);
    parts.push('font-family:' + t.fontFamily);
    parts.push('text-align:' + t.align);
    parts.push('line-height:' + t.lineHeight);
    parts.push('white-space:pre-wrap');
    parts.push('overflow:hidden');
    parts.push('background:transparent');
  }
  return parts.join(';');
}

function renderNode(n: SceneNode, indent: string): string {
  const style = styleOf(n);
  const cls = ' class="' + n.type + '"';
  if (isContainer(n)) {
    const inner = n.children.map((c) => renderNode(c, indent + '  ')).join('\n');
    const tag = n.type === 'frame' ? 'div' : 'div';
    return (
      indent + '<' + tag + cls + ' style="' + style + '" data-name="' + esc(n.name) + '">\n' +
      inner +
      (inner ? '\n' : '') +
      indent + '</' + tag + '>'
    );
  }
  if (n.type === 'text') {
    const t = n as SceneNode & { text: string; fillImage?: string };
    const clip = 'color:transparent;-webkit-background-clip:text;background-clip:text';
    let paint = '';
    const fillImg = typeof t.fillImage === 'string' ? t.fillImage.trim() : '';
    if (fillImg) {
      paint = ';' + clip + ';background-image:url(\'' + cssUrl(fillImg) + '\');background-size:cover;background-position:center;background-repeat:no-repeat';
    } else if (typeof n.fill === 'string' && n.fill.startsWith('linear-gradient')) {
      paint = ';' + clip + ';background:' + n.fill;
    }
    return indent + '<div' + cls + ' style="' + style + paint + '" data-name="' + esc(n.name) + '">' + esc(t.text) + '</div>';
  }
  if (n.type === 'image') {
    const im = n as SceneNode & { src: string };
    return (
      indent + '<img' + cls + ' style="' + style + ';object-fit:cover" src="' + esc(im.src) +
      '" width="' + Math.max(1, Math.round(n.w)) + '" height="' + Math.max(1, Math.round(n.h)) +
      '" alt="' + esc(n.name) + '" />'
    );
  }
  if (n.type === 'path') {
    const p = n as SceneNode & { d: string };
    return indent + '<svg' + cls + ' style="' + style + '" viewBox="0 0 ' + n.w + ' ' + n.h + '"><path d="' + esc(p.d) + '" fill="' + (n.fill || 'none') + '" stroke="' + (n.stroke || 'none') + '" stroke-width="' + n.strokeWidth + '"/></svg>';
  }
  return indent + '<div' + cls + ' style="' + style + '" data-name="' + esc(n.name) + '"></div>';
}

export function exportHtml(doc: Document, opts: HtmlExportOptions = {}): string {
  const code = activeSheetOf(doc)?.code;
  const seoOpts = {
    ...(opts.seoUrl ? { url: opts.seoUrl } : {}),
    ...(opts.seoDescription ? { description: opts.seoDescription } : {}),
    ...(opts.seoImage ? { image: opts.seoImage } : {}),
    ...(opts.siteName ? { siteName: opts.siteName } : {})
  };
  if (code && !codeIsEmpty(code)) {
    // Лист в режиме кода: страница с авто-SEO (заголовки, вкладки, FAQ, размеры картинок, метатеги).
    return codeDocument(code, {
      title: opts.title ?? 'Макет',
      w: doc.size.w,
      h: doc.size.h,
      background: doc.background,
      seo: seoOpts
    });
  }
  const body = doc.nodes.map((n) => renderNode(n, '  ')).join('\n');
  const inner =
    '  <div class="canvas" style="position:relative;width:' + doc.size.w + 'px;height:' + doc.size.h +
    'px;background:' + doc.background + '">\n' + body + '\n  </div>';
  const faces = fontGenFaceCss(doc);
  const html =
    '<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8" />\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
    '<title>' + esc(opts.title || 'Panel design') + '</title>\n' +
    faviconLinks(siteFavicon(opts.title || 'Panel design')) + '\n' +
    '<style>\n' + (faces ? faces + '\n' : '') + 'body{margin:0;display:flex;justify-content:center;align-items:flex-start;min-height:100vh;background:' +
    doc.background + '}\n</style>\n</head>\n<body>\n' + inner + '\n</body>\n</html>';
  return html;
}
