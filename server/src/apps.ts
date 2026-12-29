/**
 * Каталог установленных приложений и быстрый запуск «по-человечески»:
 * «открой хром», «запусти калькулятор», «телега», «ютуб» — сами находим программу
 * (Ярлыки меню Пуск и Get-StartApps на Windows, .app в /Applications на macOS,
 * .desktop в XDG на Linux), понимаем синонимы и сайты, а если не уверены —
 * возвращаем похожие варианты, чтобы агент уточнил.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export type LaunchFn = (target: string, args?: string[]) => Promise<{ ok: boolean; error?: string }>;

export interface AppEntry {
  /** Человеческое название программы. */
  name: string;
  /** Что запускать: путь к .lnk/.app, AppID (uwp), exe/команда или ссылка. */
  target: string;
  kind: 'app' | 'uwp' | 'cmd' | 'url';
  /** Аргументы команды (для .desktop на Linux). */
  args?: string[];
  /** Доп. названия, по которым тоже узнаём программу. */
  aliases?: string[];
}

export interface OpenResult {
  ok: boolean;
  error?: string;
  name?: string;
  target?: string;
  kind?: string;
  /** Похожие программы, если запрос неоднозначный или ничего не нашли. */
  candidates?: string[];
  /** Пробный запуск без реального старта (для проверок и отладки). */
  dry?: boolean;
}

/* ---------------- нормализация и синонимы ---------------- */

function norm(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const LEAD_WORDS = /^(?:мне|нам|плиз|пожалуйста|также|и|программу|приложение|сайт|страницу|ссылку|папку|директорию|файл)(?:[,\s]+)/i;
const TAIL_WORDS = /,?\s+(?:пожалуйста|плиз|пж|срочно)$/i;

/** Убирает вежливость и глаголы: «открой, пожалуйста, калькулятор» → «калькулятор». */
export function cleanQuery(raw: string): string {
  let s = String(raw ?? '')
    .trim()
    .replace(/^[«"']+|[»"']+$/g, '')
    .trim();
  for (let i = 0; i < 5; i++) {
    const before = s;
    s = s
      .replace(/^(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|включи(?:те)?|вруби|стартуй|open|start|launch|run)(?:[,\s]+)/i, '')
      .replace(LEAD_WORDS, '')
      .replace(TAIL_WORDS, '')
      .replace(/[.!?,;:]+$/g, '')
      .trim();
    if (s === before) break;
  }
  return s.slice(0, 200);
}

/** Основа слова без падежного окончания: «телегу»/«телега» → «телег», «ютубе» → «ютуб». */
function stemWord(w: string): string {
  if (w.length < 4) return w;
  const cut = w.replace(
    /(?:ами|ями|ого|его|ому|ему|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ах|ях|ам|ям|ом|ем|а|я|у|ю|е|и|ы|о|ь)$/u,
    ''
  );
  return cut.length >= 3 ? cut : w;
}

/** Нормализованная строка, каждое слово — в основе. */
function stemAll(s: string): string {
  return norm(s).split(' ').map(stemWord).filter(Boolean).join(' ');
}

interface Alias {
  name: string;
  words: string[];
  url?: string;
  win?: string;
  mac?: string;
  linux?: string;
  /** Доп. слова для поиска в каталоге программ. */
  queries?: string[];
}

const ALIASES: Alias[] = [
  // Браузеры
  { name: 'Google Chrome', words: ['хром', 'chrome', 'гугл хром', 'google chrome', 'браузер'], queries: ['chrome', 'google chrome', 'chromium'], win: 'chrome', mac: 'Google Chrome', linux: 'google-chrome' },
  { name: 'Яндекс Браузер', words: ['яндекс браузер', 'yandex browser', 'яндекс'], queries: ['яндекс браузер', 'yandex'], win: 'browser', mac: 'Yandex', linux: 'yandex-browser' },
  { name: 'Firefox', words: ['фаерфокс', 'файрфокс', 'firefox', 'мозила', 'mozilla'], queries: ['firefox'], win: 'firefox', mac: 'Firefox', linux: 'firefox' },
  { name: 'Microsoft Edge', words: ['эдж', 'edge', 'microsoft edge', 'едж'], queries: ['edge', 'microsoft edge'], win: 'msedge', mac: 'Microsoft Edge', linux: 'microsoft-edge' },
  { name: 'Opera', words: ['опера', 'opera'], queries: ['opera'], win: 'opera', mac: 'Opera', linux: 'opera' },
  // Мессенджеры и связь
  { name: 'Telegram', words: ['телеграм', 'телега', 'телеграмм', 'тг', 'telegram'], queries: ['telegram'], win: 'telegram', mac: 'Telegram', linux: 'telegram-desktop' },
  { name: 'WhatsApp', words: ['ватсап', 'вотсап', 'вацап', 'whatsapp'], queries: ['whatsapp'], win: 'whatsapp', mac: 'WhatsApp', linux: 'whatsapp' },
  { name: 'Discord', words: ['дискорд', 'discord'], queries: ['discord'], win: 'discord', mac: 'Discord', linux: 'discord' },
  { name: 'Viber', words: ['вайбер', 'viber'], queries: ['viber'], win: 'viber', mac: 'Viber', linux: 'viber' },
  { name: 'Skype', words: ['скайп', 'skype'], queries: ['skype'], win: 'skype', mac: 'Skype', linux: 'skype' },
  { name: 'Zoom', words: ['зум', 'zoom'], queries: ['zoom'], win: 'zoom', mac: 'zoom.us', linux: 'zoom' },
  // Офис и документы
  { name: 'Microsoft Word', words: ['ворд', 'word', 'microsoft word'], queries: ['word', 'libreoffice writer', 'writer'], win: 'winword', mac: 'Microsoft Word' },
  { name: 'Microsoft Excel', words: ['эксель', 'ексель', 'excel', 'microsoft excel'], queries: ['excel', 'libreoffice calc', 'calc'], win: 'excel', mac: 'Microsoft Excel' },
  { name: 'Microsoft PowerPoint', words: ['поверпоинт', 'пауэрпоинт', 'powerpoint', 'презентация'], queries: ['powerpoint', 'libreoffice impress', 'impress'], win: 'powerpnt', mac: 'Microsoft PowerPoint' },
  { name: 'Outlook', words: ['аутлук', 'outlook', 'почта', 'gmail'], url: 'https://mail.google.com', queries: ['outlook'], win: 'outlook', mac: 'Microsoft Outlook', linux: 'thunderbird' },
  { name: 'Блокнот', words: ['блокнот', 'notepad', 'заметки'], queries: ['notepad', 'блокнот', 'text editor', 'gedit', 'kate'], win: 'notepad', mac: 'TextEdit', linux: 'gedit' },
  { name: 'Калькулятор', words: ['калькулятор', 'calculator', 'calc'], queries: ['calculator', 'калькулятор'], win: 'calc', mac: 'Calculator', linux: 'gnome-calculator' },
  { name: 'Проводник', words: ['проводник', 'файлы', 'файловый менеджер', 'explorer', 'files'], queries: ['explorer', 'файлы', 'files', 'nautilus', 'dolphin', 'thunar'], win: 'explorer', mac: 'Finder', linux: 'nautilus' },
  { name: 'Настройки', words: ['настройки', 'параметры', 'settings'], queries: ['settings', 'настройки', 'параметры'], win: 'ms-settings:', mac: 'System Settings', linux: 'gnome-control-center' },
  { name: 'Терминал', words: ['терминал', 'консоль', 'командная строка', 'terminal', 'cmd', 'powershell'], queries: ['terminal', 'терминал', 'console', 'консоль'], win: 'wt', mac: 'Terminal', linux: 'x-terminal-emulator' },
  { name: 'Paint', words: ['пейнт', 'паинт', 'paint', 'mspaint', 'рисование'], queries: ['paint', 'paint.net'], win: 'mspaint', mac: 'Preview' },
  { name: 'Диспетчер задач', words: ['диспетчер задач', 'task manager'], queries: ['task manager', 'диспетчер задач'], win: 'taskmgr', mac: 'Activity Monitor', linux: 'gnome-system-monitor' },
  { name: 'Ножницы', words: ['ножницы', 'snipping tool', 'скриншот'], queries: ['snipping', 'ножницы'], win: 'snippingtool', mac: 'Screenshot' },
  { name: 'Панель управления', words: ['панель управления', 'control panel'], queries: ['control panel', 'панель управления'], win: 'control', mac: 'System Settings' },
  { name: 'Реестр', words: ['реестр', 'regedit'], queries: ['registry', 'реестр'], win: 'regedit' },
  // Разработка и программы
  { name: 'Visual Studio Code', words: ['вс код', 'vs code', 'vscode', 'вижуал студио код', 'visual studio code', 'код'], queries: ['visual studio code', 'vs code', 'code'], win: 'code', mac: 'Visual Studio Code', linux: 'code' },
  { name: 'Steam', words: ['стим', 'steam'], queries: ['steam'], win: 'steam', mac: 'Steam', linux: 'steam' },
  { name: 'Epic Games', words: ['эпик', 'epic games', 'epic'], queries: ['epic games'], win: 'com.epicgames.launcher', mac: 'Epic Games Launcher' },
  { name: 'Spotify', words: ['спотифай', 'spotify'], queries: ['spotify'], win: 'spotify', mac: 'Spotify', linux: 'spotify' },
  { name: 'Photoshop', words: ['фотошоп', 'photoshop'], queries: ['photoshop'], win: 'photoshop', mac: 'Adobe Photoshop' },
  { name: 'Figma', words: ['фигма', 'figma'], queries: ['figma'], win: 'figma', mac: 'Figma' },
  { name: 'Blender', words: ['блендер', 'blender'], queries: ['blender'], win: 'blender', mac: 'Blender', linux: 'blender' },
  { name: 'OBS Studio', words: ['обс', 'obs', 'obs studio'], queries: ['obs studio', 'obs'], win: 'obs64', mac: 'OBS', linux: 'obs' },
  { name: 'Notion', words: ['ноушен', 'notion'], queries: ['notion'], win: 'notion', mac: 'Notion' },
  { name: '1С', words: ['1с', '1c'], queries: ['1с', '1c'], win: '1cv8' },
  { name: 'Total Commander', words: ['тотал коммандер', 'total commander'], queries: ['total commander'], win: 'totalcmd' },
  { name: 'WinRAR', words: ['винрар', 'winrar'], queries: ['winrar'], win: 'winrar' },
  { name: 'Teams', words: ['тимс', 'teams', 'microsoft teams'], queries: ['teams', 'microsoft teams'], win: 'ms-teams', mac: 'Microsoft Teams', linux: 'teams' },
  // Сайты
  { name: 'YouTube', words: ['ютуб', 'youtube', 'ютьюб'], url: 'https://www.youtube.com' },
  { name: 'YouTube Music', words: ['ютуб музыка', 'youtube music'], url: 'https://music.youtube.com' },
  { name: 'Google', words: ['гугл', 'google', 'гугл поиск'], url: 'https://www.google.com' },
  { name: 'Яндекс', words: ['яндекс', 'yandex', 'яндекс поиск'], url: 'https://ya.ru' },
  { name: 'ВКонтакте', words: ['вк', 'vk', 'вконтакте', 'vkontakte'], url: 'https://vk.com' },
  { name: 'Instagram', words: ['инстаграм', 'instagram', 'инста'], url: 'https://www.instagram.com' },
  { name: 'GitHub', words: ['гитхаб', 'github'], url: 'https://github.com' },
  { name: 'Переводчик', words: ['переводчик', 'перевод', 'translate'], url: 'https://translate.yandex.by' },
  { name: 'Карты', words: ['карты', 'maps', 'яндекс карты'], url: 'https://yandex.by/maps' },
  { name: 'Кинопоиск', words: ['кинопоиск', 'kinopoisk'], url: 'https://www.kinopoisk.ru' },
  { name: 'Авито', words: ['авито', 'avito'], url: 'https://www.avito.ru' },
  { name: 'Ozon', words: ['озон', 'ozon'], url: 'https://ozon.by' },
  { name: 'Wildberries', words: ['вайлдберриз', 'валберис', 'wildberries'], url: 'https://www.wildberries.by' },
  { name: 'TikTok', words: ['тикток', 'tiktok'], url: 'https://www.tiktok.com' },
  { name: 'X', words: ['твиттер', 'twitter', 'x'], url: 'https://x.com' },
  { name: 'Reddit', words: ['реддит', 'reddit'], url: 'https://www.reddit.com' },
  { name: 'Википедия', words: ['википедия', 'wikipedia'], url: 'https://ru.wikipedia.org' },
  { name: 'Хабр', words: ['хабр', 'habr'], url: 'https://habr.com' },
  { name: 'DeepSeek', words: ['дипсик', 'deepseek'], url: 'https://chat.deepseek.com' },
  { name: 'ChatGPT', words: ['чатгпт', 'chatgpt'], url: 'https://chatgpt.com' }
];

/** Синоним по фразе целиком (с учётом падежей): «хром», «включи телегу» → Telegram. */
export function resolveAlias(query: string): Alias | null {
  const q = stemAll(query);
  if (!q) return null;
  for (const a of ALIASES) {
    if (a.words.some((w) => stemAll(w) === q)) return a;
  }
  return null;
}

/* ---------------- каталог установленных программ ---------------- */

let cache: { at: number; ttl: number; apps: AppEntry[] } | null = null;
const CACHE_MS = 5 * 60 * 1000;

export async function listApps(force = false): Promise<AppEntry[]> {
  if (!force && cache && Date.now() - cache.at < cache.ttl) return cache.apps;
  let apps: AppEntry[] = [];
  try {
    if (process.platform === 'win32') apps = await winApps();
    else if (process.platform === 'darwin') apps = macApps();
    else apps = linuxApps();
  } catch {
    apps = [];
  }
  // Пустой список (не успела PowerShell / нет каталогов) кэшируем ненадолго.
  cache = { at: Date.now(), ttl: apps.length ? CACHE_MS : 15000, apps };
  return apps;
}

function runBin(bin: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((res) => {
    try {
      execFile(
        bin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
        (err: (Error & { code?: string | number | null }) | null, stdout, stderr) => {
          res({
            code: err ? (typeof err.code === 'number' ? err.code : null) : 0,
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? '')
          });
        }
      );
    } catch (e) {
      res({ code: null, stdout: '', stderr: String((e as Error)?.message || e) });
    }
  });
}

function spawnDetached(bin: string, args: string[]): Promise<{ ok: boolean; error?: string }> {
  return new Promise((res) => {
    try {
      const child = spawn(bin, args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: homedir() });
      let settled = false;
      child.on('error', (e) => {
        if (settled) return;
        settled = true;
        res({ ok: false, error: 'Не удалось запустить «' + bin + '»: ' + e.message });
      });
      child.unref();
      setTimeout(() => {
        if (settled) return;
        settled = true;
        res({ ok: true });
      }, 140);
    } catch (e) {
      res({ ok: false, error: String((e as Error)?.message || e) });
    }
  });
}

/* ---- Windows: меню Пуск (.lnk) + Get-StartApps (UWP и классика) ---- */

const JUNK = /uninstall|удалить|деинсталл|readme|прочти|help|справк|website|веб-сайт|manual|руководств|license|лиценз|release notes|обновлен|update|feedback|отзыв|documentation|документац|unins/i;

function walkLinks(dir: string, out: { path: string; name: string }[], depth = 0): void {
  if (depth > 4) return;
  let entries: Dirent[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      walkLinks(full, out, depth + 1);
    } else if (ent.isFile() && /\.lnk$/i.test(ent.name)) {
      const name = ent.name.replace(/\.lnk$/i, '').trim();
      if (!name || JUNK.test(name)) continue;
      out.push({ path: full, name });
    }
  }
}

async function winStartApps(): Promise<{ name: string; appid: string }[]> {
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Get-StartApps | ForEach-Object { [string]$_.Name + [char]9 + [string]$_.AppID }'
  ].join('\n');
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  const r = await runBin(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
    15000
  );
  if (r.code !== 0) return [];
  const list: { name: string; appid: string }[] = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    const name = parts[0].trim();
    const appid = parts.slice(1).join('\t').trim();
    if (!name || !appid || JUNK.test(name)) continue;
    list.push({ name, appid });
  }
  return list;
}

async function winApps(): Promise<AppEntry[]> {
  const links: { path: string; name: string }[] = [];
  const pd = process.env.ProgramData || 'C:\\ProgramData';
  const ad = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  walkLinks(join(pd, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), links);
  walkLinks(join(ad, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), links);
  const out: AppEntry[] = [];
  const seen = new Set<string>();
  for (const l of links) {
    const key = norm(l.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: l.name, target: l.path, kind: 'app' });
  }
  // UWP-приложения (Калькулятор, Фото, Почта и т. п.) запускаются через shell:AppsFolder.
  const start = await winStartApps();
  for (const s of start) {
    const key = norm(s.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: s.name, target: s.appid, kind: 'uwp' });
  }
  return out;
}

/* ---- macOS: .app в /Applications ---- */

function macApps(): AppEntry[] {
  const dirs = ['/Applications', '/System/Applications', '/System/Applications/Utilities', join(homedir(), 'Applications')];
  const out: AppEntry[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!/\.app$/i.test(n)) continue;
      const name = n.replace(/\.app$/i, '').trim();
      const key = norm(name);
      if (!name || seen.has(key)) continue;
      seen.add(key);
      out.push({ name, target: join(dir, n), kind: 'app' });
    }
  }
  return out;
}

/* ---- Linux: .desktop из XDG ---- */

function linuxDirs(): string[] {
  if (process.env.PANEL_APPS_DIR) return process.env.PANEL_APPS_DIR.split(':').filter(Boolean);
  const xdg = process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share';
  const all = [
    join(homedir(), '.local', 'share', 'applications'),
    ...xdg.split(':').filter(Boolean).map((d) => join(d, 'applications')),
    '/usr/share/applications',
    '/usr/local/share/applications'
  ];
  return [...new Set(all)];
}

/** Разбор Exec из .desktop: кавычки, экранирование, без %u/%F и «env VAR=…». */
export function parseExec(raw: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote = '';
  let has = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = '';
      } else if (ch === '\\' && i + 1 < raw.length) {
        cur += raw[++i];
      } else {
        cur += ch;
      }
      has = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || cur) {
        tokens.push(cur);
        cur = '';
        has = false;
      }
    } else if (ch === '\\' && i + 1 < raw.length) {
      cur += raw[++i];
      has = true;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has || cur) tokens.push(cur);
  // Поля-подстановки %f %u %F %U %i %c %k и т. п. убираем.
  const cleaned = tokens.filter((t) => !/^%[a-zA-Z]$/.test(t));
  // «env BAMF_DESKTOP_FILE_HINT=… firefox» → «firefox»
  let i = 0;
  while (i < cleaned.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(cleaned[i]) || cleaned[i] === 'env')) i++;
  return cleaned.slice(i);
}

function linuxDesktops(): { file: string; name: string; aliases: string[]; exec: string[] }[] {
  const out: { file: string; name: string; aliases: string[]; exec: string[] }[] = [];
  const seen = new Set<string>();
  for (const dir of linuxDirs()) {
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const f of names) {
      if (!f.endsWith('.desktop')) continue;
      const file = join(dir, f);
      let text = '';
      try {
        if (statSync(file).size > 128 * 1024) continue;
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const kv: Record<string, string> = {};
      let inEntry = false;
      for (const line of text.split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.startsWith('#')) continue;
        if (s.startsWith('[')) {
          if (inEntry) break;
          inEntry = s === '[Desktop Entry]';
          continue;
        }
        if (!inEntry) continue;
        const eq = s.indexOf('=');
        if (eq <= 0) continue;
        kv[s.slice(0, eq).trim()] = s.slice(eq + 1).trim();
      }
      if (!inEntry || !kv.Name || !kv.Exec) continue;
      if ((kv.Type && kv.Type !== 'Application') || kv.NoDisplay === 'true' || kv.Hidden === 'true') continue;
      const exec = parseExec(kv.Exec);
      if (!exec.length) continue;
      const name = kv.Name.replace(/\s+/g, ' ').trim();
      const key = norm(name);
      if (!name || seen.has(key) || JUNK.test(name)) continue;
      seen.add(key);
      const aliases: string[] = [];
      for (const k of Object.keys(kv)) {
        if (/^Name(\[.*])?$/.test(k) && k !== 'Name') aliases.push(kv[k]);
      }
      if (kv.GenericName) aliases.push(kv.GenericName);
      if (kv.Keywords) for (const w of kv.Keywords.split(';')) if (w.trim()) aliases.push(w.trim());
      out.push({ file, name, aliases, exec });
    }
  }
  return out;
}

function linuxApps(): AppEntry[] {
  const out: AppEntry[] = [];
  const seen = new Set<string>();
  for (const d of linuxDesktops()) {
    const keys = [norm(d.name), ...d.aliases.map(norm)];
    if (keys.some((k) => k && seen.has(k))) continue;
    for (const k of keys) if (k) seen.add(k);
    out.push({ name: d.name, target: d.exec[0], kind: 'cmd', args: d.exec.slice(1), aliases: d.aliases });
  }
  return out;
}

/* ---------------- поиск и оценка совпадения ---------------- */

export interface FoundApp {
  name: string;
  target: string;
  kind: string;
  score: number;
}

function scoreEntry(query: string, e: AppEntry): number {
  const q = stemAll(query);
  if (!q) return 0;
  const names = [e.name, ...(e.aliases ?? [])].map(stemAll).filter(Boolean);
  let best = 0;
  for (const n of names) {
    if (n === q) {
      best = Math.max(best, 1);
      continue;
    }
    if (n.startsWith(q)) {
      best = Math.max(best, 0.92);
      continue;
    }
    const qt = q.split(' ');
    const nt = n.split(' ');
    if (qt.every((t) => nt.some((x) => x === t))) {
      best = Math.max(best, 0.88);
      continue;
    }
    if (q.length >= 3 && n.includes(q)) {
      best = Math.max(best, 0.84);
      continue;
    }
    if (qt.every((t) => nt.some((x) => x.startsWith(t) || (t.length >= 4 && x.includes(t))))) {
      best = Math.max(best, 0.78);
    }
  }
  return best;
}

/** Найти программы по названию или слову (для модели и людей). */
export async function findApps(query: string, limit = 20): Promise<FoundApp[]> {
  const apps = await listApps();
  const q = cleanQuery(query);
  const qs = q ? [q] : [];
  // Синоним тоже подсказывает, что искать: «хром» → chrome.
  const alias = q ? resolveAlias(q) : null;
  if (alias) qs.push(...(alias.queries ?? [alias.name]));
  const ranked: FoundApp[] = [];
  for (const e of apps) {
    let best = 0;
    for (const s of qs) best = Math.max(best, scoreEntry(s, e));
    if (!q) best = 0.5;
    if (best <= 0) continue;
    ranked.push({ name: e.name, target: e.target, kind: e.kind, score: best });
  }
  ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return ranked.slice(0, Math.max(1, Math.min(100, limit)));
}

/* ---------------- ссылки, пути, команды ---------------- */

const TLDS = new Set([
  'ru', 'by', 'kz', 'ua', 'com', 'org', 'net', 'io', 'ai', 'dev', 'app', 'me', 'tv', 'co', 'info', 'site',
  'online', 'shop', 'pro', 'us', 'uk', 'de', 'fr', 'to', 'gg', 'xyz', 'tech', 'space', 'cloud', 'link',
  'live', 'one', 'store', 'club', 'fm', 'su', 'be', 'pl', 'it', 'es', 'cn', 'jp'
]);

export function asUrl(query: string): string | null {
  const q = query.trim();
  if (/^(?:https?|ftp|mailto|tg|steam|zoommtg|ms-settings|vscode):/i.test(q)) return q;
  if (/^www\.[^\s]+$/i.test(q)) return 'https://' + q;
  const m = q.match(/^([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+)(?:[/?#].*)?$/i);
  if (m && !/\s/.test(q)) {
    const tld = m[1].split('.').pop()?.toLowerCase() ?? '';
    if (TLDS.has(tld)) return 'https://' + q;
  }
  return null;
}

function looksLikePath(q: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(q) || q.startsWith('/') || q.startsWith('~/') || q.startsWith('.\\') || q.startsWith('./');
}

function expandPath(q: string): string {
  if (q.startsWith('~/')) return join(homedir(), q.slice(2));
  return q;
}

/** Есть ли такая программа в PATH (без пути, без пробелов). */
function inPath(cmd: string): boolean {
  if (!/^[a-zA-Z0-9_.-]+$/.test(cmd)) return false;
  const dirs = (process.env.PATH || '').split(delimiter()).filter(Boolean);
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const d of dirs) {
    for (const ext of exts) {
      try {
        if (existsSync(join(d, cmd + ext))) return true;
      } catch {
        /* пропускаем */
      }
    }
  }
  return false;
}

function delimiter(): string {
  return process.platform === 'win32' ? ';' : ':';
}

/* ---------------- запуск ---------------- */

/** Стандартные папки пользователя: «открой загрузки» → ~/Downloads. */
const STANDARD_FOLDERS: Record<string, string> = {
  'загрузки': 'Downloads',
  'файлы загрузки': 'Downloads',
  'downloads': 'Downloads',
  'документы': 'Documents',
  'documents': 'Documents',
  'рабочий стол': 'Desktop',
  'desktop': 'Desktop',
  'картинки': 'Pictures',
  'изображения': 'Pictures',
  'pictures': 'Pictures',
  'музыка': 'Music',
  'music': 'Music',
  'видео': 'Videos',
  'videos': 'Videos'
};

async function launchEntry(
  e: AppEntry,
  extraArgs: string[],
  launch: LaunchFn,
  dry?: boolean
): Promise<OpenResult> {
  if (dry) return { ok: true, name: e.name, target: e.target, kind: e.kind, dry: true };
  if (e.kind === 'uwp') {
    const r = await spawnDetached('explorer.exe', ['shell:AppsFolder\\' + e.target]);
    if (!r.ok) return { ok: false, error: r.error, name: e.name };
    return { ok: true, name: e.name, target: e.target, kind: e.kind };
  }
  if (e.kind === 'cmd' && process.platform !== 'win32') {
    const r = await spawnDetached(e.target, [...(e.args ?? []), ...extraArgs]);
    if (!r.ok) return { ok: false, error: r.error, name: e.name };
    return { ok: true, name: e.name, target: e.target, kind: e.kind };
  }
  const r = await launch(e.target, extraArgs);
  if (!r.ok) return { ok: false, error: r.error, name: e.name };
  return { ok: true, name: e.name, target: e.target, kind: e.kind };
}

async function launchCommand(
  name: string,
  cmdLine: string,
  extraArgs: string[],
  launch: LaunchFn,
  dry?: boolean
): Promise<OpenResult> {
  const parts = cmdLine.trim().split(/\s+/);
  const bin = parts[0];
  const pre = parts.slice(1);
  if (!bin) return { ok: false, error: 'пустая команда запуска' };
  if (dry) return { ok: true, name, target: bin, kind: 'cmd', dry: true };
  if (process.platform === 'win32') {
    // На Windows «start» сам разбирается с exe и протоколами (ms-settings:, wt и т. п.).
    const r = await launch(bin, [...pre, ...extraArgs]);
    if (!r.ok) return { ok: false, error: r.error, name };
    return { ok: true, name, target: bin, kind: 'cmd' };
  }
  const r = await spawnDetached(bin, [...pre, ...extraArgs]);
  if (!r.ok) return { ok: false, error: r.error, name };
  return { ok: true, name, target: bin, kind: 'cmd' };
}

/**
 * Открыть программу, сайт или файл по-человечески: синонимы («хром», «телега»),
 * каталог установленных программ, ссылки, пути и команды PATH.
 * launch — функция реального запуска (на Windows это cmd start, на mac open…),
 * поэтому сам модуль ничего не знает про особенности платформы запуска.
 */
export async function openApp(
  rawQuery: string,
  extraArgs: string[] = [],
  launch: LaunchFn,
  opts: { dry?: boolean } = {}
): Promise<OpenResult> {
  const query = cleanQuery(rawQuery);
  if (!query) return { ok: false, error: 'Не указано, что открыть' };
  const dry = opts.dry === true;

  // 1. Ссылка: https://…, www.…, youtube.com, mailto:…
  const url = asUrl(query);
  if (url) {
    if (dry) return { ok: true, name: url, target: url, kind: 'url', dry: true };
    const r = await launch(url, []);
    if (!r.ok) return { ok: false, error: r.error, target: url };
    return { ok: true, name: url, target: url, kind: 'url' };
  }

  // 2. Путь к файлу или папке на диске.
  if (looksLikePath(query)) {
    const p = expandPath(query);
    if (!existsSync(p)) return { ok: false, error: 'Файл или папка не найдены: ' + query };
    const entry: AppEntry = { name: basename(p) || p, target: p, kind: 'app' };
    return launchEntry(entry, extraArgs, launch, dry);
  }

  // 2.5. Стандартные папки: «загрузки», «документы», «рабочий стол»…
  const folder = STANDARD_FOLDERS[norm(query)];
  if (folder) {
    const dir = join(homedir(), folder);
    if (existsSync(dir)) {
      return launchEntry({ name: basename(dir), target: dir, kind: 'app' }, extraArgs, launch, dry);
    }
  }

  // 3. Известные программы и сайты по-русски и по-английски.
  const alias = resolveAlias(query);
  if (alias) {
    if (alias.url) {
      if (dry) return { ok: true, name: alias.name, target: alias.url, kind: 'url', dry: true };
      const r = await launch(alias.url, []);
      if (!r.ok) return { ok: false, error: r.error, name: alias.name };
      return { ok: true, name: alias.name, target: alias.url, kind: 'url' };
    }
    const direct =
      process.platform === 'win32' ? alias.win : process.platform === 'darwin' ? alias.mac : alias.linux;
    if (direct) return launchCommand(alias.name, direct, extraArgs, launch, dry);
    // Прямой команды для этой платформы нет — ищем в каталоге по словам синонима.
    const apps = await listApps();
    const ranked = await rankFor([...(alias.queries ?? []), alias.name], apps);
    if (ranked.length && ranked[0].score >= 0.7) return launchEntry(ranked[0].entry, extraArgs, launch, dry);
  }

  // 4. Установленные программы каталога.
  const apps = await listApps();
  const ranked = await rankFor([query], apps);
  if (ranked.length) {
    const top = ranked[0];
    const second = ranked[1];
    if (top.score >= 0.78 && (!second || top.score - second.score >= 0.06 || top.score >= 0.95)) {
      return launchEntry(top.entry, extraArgs, launch, dry);
    }
    if (top.score >= 0.5) {
      return {
        ok: false,
        error: 'Не понял точно, какую программу открыть',
        candidates: ranked.slice(0, 6).map((r) => r.entry.name)
      };
    }
  }

  // 5. Команда из PATH: code, notepad, firefox, gnome-calculator…
  if (inPath(query)) return launchCommand(query, query, extraArgs, launch, dry);

  const near = apps.length
    ? ranked.slice(0, 6).map((r) => r.entry.name)
    : [];
  return { ok: false, error: 'Не нашёл приложение «' + query + '»', candidates: near.length ? near : undefined };
}

async function rankFor(
  queries: string[],
  apps: AppEntry[]
): Promise<{ entry: AppEntry; score: number }[]> {
  const out: { entry: AppEntry; score: number }[] = [];
  for (const e of apps) {
    let best = 0;
    for (const q of queries) best = Math.max(best, scoreEntry(q, e));
    if (best > 0) out.push({ entry: e, score: best });
  }
  out.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));
  return out;
}
