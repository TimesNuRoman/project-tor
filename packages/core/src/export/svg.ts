import type { Document, SceneNode } from '../types';
import { isContainer } from '../geometry';
import { activeSheetOf, codeIsEmpty, codeSvg } from '../code';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

interface SvgLinear {
  angle: number;
  stops: { offset: number; color: string }[];
}

/** Разбирает CSS linear-gradient(...) в угол и стопы для SVG-градиента. */
function parseLinear(fill: string | null): SvgLinear | null {
  if (!fill || !fill.startsWith('linear-gradient')) return null;
  const inner = fill.slice(fill.indexOf('(') + 1, fill.lastIndexOf(')'));
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  let angle = 180;
  const stops: { offset: number; color: string }[] = [];
  for (const part of parts) {
    const deg = part.match(/^(-?[0-9.]+)deg$/);
    if (deg) {
      angle = parseFloat(deg[1]);
      continue;
    }
    const pct = part.match(/^(-?[0-9.]+)%\s+(.+)$/);
    if (pct) {
      stops.push({ offset: parseFloat(pct[1]) / 100, color: pct[2] });
      continue;
    }
    // CSS-порядок «цвет процент»: #FFB020 53.8%
    const rev = part.match(/^(.+?)\s+(-?[0-9.]+)%$/);
    if (rev) {
      stops.push({ offset: parseFloat(rev[2]) / 100, color: rev[1].trim() });
      continue;
    }
    stops.push({ offset: stops.length === 0 ? 0 : 1, color: part });
  }
  if (stops.length < 2) return null;
  return { angle, stops };
}

function linearDef(id: string, def: SvgLinear): string {
  const rad = (def.angle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const stops = def.stops
    .map((s) => '<stop offset="' + Number(s.offset.toFixed(4)) + '" stop-color="' + esc(s.color) + '" />')
    .join('');
  return (
    '<linearGradient id="' + id + '" gradientUnits="objectBoundingBox" x1="' + (0.5 - dx / 2) + '" y1="' +
    (0.5 - dy / 2) + '" x2="' + (0.5 + dx / 2) + '" y2="' + (0.5 + dy / 2) + '">' + stops + '</linearGradient>'
  );
}

function transformOf(n: SceneNode): string {
  if (!n.rotation) return '';
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  return ' transform="rotate(' + n.rotation + ' ' + cx + ' ' + cy + ')"';
}

function render(n: SceneNode, indent: string): string {
  const t = transformOf(n);
  const op = n.opacity !== 1 ? ' opacity="' + n.opacity + '"' : '';
  if (isContainer(n)) {
    const inner = n.children.map((c) => render(c, indent + '  ')).join('\n');
    return (
      indent + '<g id="' + n.id + '"' + t + op + '>\n' +
      indent + '  <rect x="' + n.x + '" y="' + n.y + '" width="' + n.w + '" height="' + n.h +
      '" fill="' + (n.fill || 'none') + '"' +
      (n.stroke ? ' stroke="' + n.stroke + '" stroke-width="' + n.strokeWidth + '"' : '') +
      ' rx="' + (n.radius || 0) + '" />\n' +
      inner + (inner ? '\n' : '') + indent + '</g>'
    );
  }
  if (n.type === 'ellipse') {
    return indent + '<ellipse cx="' + (n.x + n.w / 2) + '" cy="' + (n.y + n.h / 2) + '" rx="' + n.w / 2 +
      '" ry="' + n.h / 2 + '" fill="' + (n.fill || 'none') + '"' +
      (n.stroke ? ' stroke="' + n.stroke + '" stroke-width="' + n.strokeWidth + '"' : '') + t + op + ' />';
  }
  if (n.type === 'line') {
    return indent + '<line x1="' + n.x + '" y1="' + n.y + '" x2="' + (n.x + n.w) + '" y2="' + (n.y + n.h) +
      '" stroke="' + (n.stroke || '#000') + '" stroke-width="' + (n.strokeWidth || 1) + '"' + t + op + ' />';
  }
  if (n.type === 'path') {
    const p = n as SceneNode & { d: string };
    return indent + '<path d="' + esc(p.d) + '" fill="' + (n.fill || 'none') + '"' +
      (n.stroke ? ' stroke="' + n.stroke + '" stroke-width="' + n.strokeWidth + '"' : '') + t + op + ' />';
  }
  if (n.type === 'text') {
    const tx = n as SceneNode & { text: string; fontSize: number; fontWeight: number; fontFamily: string; align: string; lineHeight: number };
    const anchor = tx.align === 'center' ? 'middle' : tx.align === 'right' ? 'end' : 'start';
    const txPos = tx.align === 'center' ? n.x + n.w / 2 : tx.align === 'right' ? n.x + n.w : n.x;
    const lines = tx.text.split('\n');
    const lh = tx.fontSize * tx.lineHeight;
    const tspans = lines
      .map((ln, i) => '<tspan x="' + txPos + '" dy="' + (i === 0 ? 0 : lh) + '">' + esc(ln) + '</tspan>')
      .join('');
    const ls = (n as SceneNode & { letterSpacing?: number }).letterSpacing;
    const lsAttr = typeof ls === 'number' && Number.isFinite(ls) && ls ? ' letter-spacing="' + ls + '"' : '';
    // Заливка букв фото (pattern) или градиентом части слова (linearGradient).
    let textFill = n.fill || '#000';
    let defs = '';
    const fillImg = (n as SceneNode & { fillImage?: string }).fillImage;
    if (typeof fillImg === 'string' && fillImg.trim()) {
      const pid = 'txtimg-' + n.id;
      // objectBoundingBox: плитка паттерна = габариты глифов надписи, фото не повторяется.
      defs =
        indent + '<defs><pattern id="' + pid + '" patternUnits="objectBoundingBox" patternContentUnits="objectBoundingBox" x="0" y="0" width="1" height="1"><image href="' +
        esc(fillImg.trim()) + '" x="0" y="0" width="1" height="1" preserveAspectRatio="xMidYMid slice" /></pattern></defs>\n';
      textFill = 'url(#' + pid + ')';
    } else {
      const lin = parseLinear(n.fill ?? null);
      if (lin) {
        const gid = 'txtgrad-' + n.id;
        defs = indent + '<defs>' + linearDef(gid, lin) + '</defs>\n';
        textFill = 'url(#' + gid + ')';
      }
    }
    return defs + indent + '<text x="' + txPos + '" y="' + (n.y + tx.fontSize) + '" font-family="' + esc(tx.fontFamily) +
      '" font-size="' + tx.fontSize + '" font-weight="' + tx.fontWeight + '" text-anchor="' + anchor +
      '" fill="' + textFill + '"' + lsAttr + t + op + '>' + tspans + '</text>';
  }
  if (n.type === 'image') {
    const im = n as SceneNode & { src: string };
    const img = '<image href="' + esc(im.src) + '" x="' + n.x + '" y="' + n.y + '" width="' + n.w +
      '" height="' + n.h + '" preserveAspectRatio="xMidYMid slice"' + t + op + ' />';
    const rad = Number(n.radius) || 0;
    if (rad > 0 && !n.rotation) {
      // Скошенные углы фото: clipPath с тем же прямоугольником, что и рамка узла.
      const cid = 'clip-' + n.id;
      return (
        indent + '<clipPath id="' + cid + '"><rect x="' + n.x + '" y="' + n.y + '" width="' + n.w + '" height="' + n.h +
        '" rx="' + rad + '" /></clipPath>\n' + indent + '<g clip-path="url(#' + cid + ')">' + img + '</g>'
      );
    }
    return indent + img;
  }
  return indent + '<rect x="' + n.x + '" y="' + n.y + '" width="' + n.w + '" height="' + n.h +
    '" fill="' + (n.fill || 'none') + '"' +
    (n.stroke ? ' stroke="' + n.stroke + '" stroke-width="' + n.strokeWidth + '"' : '') +
    ' rx="' + (n.radius || 0) + '"' + t + op + ' />';
}

export function exportSvg(doc: Document): string {
  const code = activeSheetOf(doc)?.code;
  if (code && !codeIsEmpty(code)) {
    // Лист в режиме кода: статичный снимок страницы (без скриптов).
    return codeSvg(code, { w: doc.size.w, h: doc.size.h, background: doc.background });
  }
  const body = doc.nodes.map((n) => render(n, '  ')).join('\n');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
    'width="' + doc.size.w + '" height="' + doc.size.h + '" viewBox="0 0 ' + doc.size.w + ' ' + doc.size.h + '">' +
    '\n  <rect width="100%" height="100%" fill="' + doc.background + '" />\n' + body + '\n</svg>\n'
  );
}
