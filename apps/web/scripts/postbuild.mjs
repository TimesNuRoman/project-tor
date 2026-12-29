import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Добавляем к бандлу версию сборки: браузер и CDN не будут держать старый файл.
const dir = resolve(process.cwd(), 'dist');
const file = resolve(dir, 'index.html');
const stamp = Date.now().toString(36);
let html = readFileSync(file, 'utf8');
html = html.replace(/(<script[^>]*src=")([^"]+)(")/g, (m, a, src, b) => a + src + '?v=' + stamp + b);
html = html.replace(/(<link[^>]*href=")([^"]*\/assets\/[^"]+)(")/g, (m, a, href, b) => a + href + '?v=' + stamp + b);
if (!html.includes('Cache-Control')) {
  html = html.replace(
    '<meta charset="utf-8" />',
    '<meta charset="utf-8" />\n    <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />'
  );
}
html = html.replace(
  '</head>',
  '<script>window.__PANEL_BUILD = ' + JSON.stringify(stamp) + ';</script>\n  </head>'
);
writeFileSync(file, html);
console.log('postbuild: versioned assets, stamp', stamp);
