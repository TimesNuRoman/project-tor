import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Добавляем к бандлу версию сборки: браузер и CDN не будут держать старый файл.
const dir = resolve(process.cwd(), 'dist');
const file = resolve(dir, 'index.html');
const stamp = Date.now().toString(36);
let html = readFileSync(file, 'utf8');
// Важно: НЕ добавляем ?v= к адресам ассетов. Имена файлов и так с хэшем, а динамические
// чанки импортируют файл входа без query — с ?v= браузер считал бы это вторым модулем
// и запускал приложение дважды.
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
