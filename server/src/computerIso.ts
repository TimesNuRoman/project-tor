/**
 * Изолированный computer use: работа в фоне, не трогая активное окно пользователя.
 *  - iso_browser: собственный headless Chromium/Edge (CDP) — без окна на экране.
 *  - iso_windows / iso_tree / iso_shot / iso_invoke / iso_set / iso_click / iso_launch:
 *    фоновые окна Windows через UI Automation и PrintWindow, без SendInput и фокуса.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function isoDir(): string {
  const dir = resolve(dataRoot(), 'computer', 'iso');
  mkdirSync(dir, { recursive: true });
  return dir;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ============================ изолированный браузер (CDP) ============================ */

interface IsoBrowser {
  proc: ChildProcess;
  port: number;
  ws: any;
  nextId: number;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>;
  ready: Promise<void>;
}
let browser: IsoBrowser | null = null;

function browserCandidates(): string[] {
  const env = String(process.env.PANEL_ISO_BROWSER ?? '').trim();
  const list: string[] = [];
  if (env) list.push(env);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    list.push(
      join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe')
    );
    if (local) list.push(join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    list.push('/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable');
  }
  return list;
}
function findBrowser(): string | null {
  for (const p of browserCandidates()) {
    try {
      if (p && existsSync(p)) return p;
    } catch {
      /* следующий */
    }
  }
  return null;
}
function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => res(port));
    });
  });
}

async function stopBrowser(): Promise<void> {
  const b = browser;
  browser = null;
  if (!b) return;
  try {
    b.ws?.close();
  } catch {
    /* ignore */
  }
  try {
    b.proc.kill();
  } catch {
    /* ignore */
  }
  for (const [, p] of b.pending) p.reject(new Error('браузер закрыт'));
  b.pending.clear();
}

async function startBrowser(): Promise<IsoBrowser> {
  if (browser) {
    try {
      await browser.ready;
      if (browser.proc.exitCode === null) return browser;
    } catch {
      /* перезапуск */
    }
    await stopBrowser();
  }
  const exe = findBrowser();
  if (!exe) throw new Error('Не найден Chromium/Chrome/Edge для изолированного браузера');
  const port = await freePort();
  const dir = join(isoDir(), 'profile-' + randomBytes(4).toString('hex'));
  mkdirSync(dir, { recursive: true });
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--mute-audio',
    '--hide-scrollbars', '--window-size=1440,900', '--remote-debugging-port=' + port,
    '--user-data-dir=' + dir, 'about:blank'
  ];
  const proc = spawn(exe, args, { windowsHide: true, stdio: 'ignore' });
  const b: IsoBrowser = { proc, port, ws: null, nextId: 1, pending: new Map(), ready: Promise.resolve() };
  b.ready = (async () => {
    let target: any = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1500) });
        if (res.ok) {
          const list = (await res.json()) as any[];
          target = list.find((t) => t.type === 'page') || null;
          if (target && target.webSocketDebuggerUrl) break;
        }
      } catch {
        /* стартует */
      }
      if (proc.exitCode !== null) throw new Error('Изолированный браузер не запустился (код ' + String(proc.exitCode) + ')');
      await sleep(250);
    }
    if (!target || !target.webSocketDebuggerUrl) throw new Error('Изолированный браузер не открыл CDP');
    const ws = new WebSocket(String(target.webSocketDebuggerUrl));
    b.ws = ws;
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('CDP: таймаут подключения')), 8000);
      ws.addEventListener('open', () => {
        clearTimeout(t);
        res();
      });
      ws.addEventListener('error', () => {
        clearTimeout(t);
        rej(new Error('CDP: ошибка подключения'));
      });
    });
    ws.addEventListener('message', (ev: any) => {
      try {
        const data = JSON.parse(String(ev.data));
        if (data.id && b.pending.has(data.id)) {
          const p = b.pending.get(data.id)!;
          b.pending.delete(data.id);
          if (data.error) p.reject(new Error(String(data.error.message || 'CDP error')));
          else p.resolve(data.result);
        }
      } catch {
        /* ignore */
      }
    });
    ws.addEventListener('close', () => {
      for (const [, p] of b.pending) p.reject(new Error('CDP закрыт'));
      b.pending.clear();
    });
    await cdp(b, 'Page.enable');
    await cdp(b, 'Runtime.enable');
  })();
  browser = b;
  await b.ready;
  return b;
}

function cdp(b: IsoBrowser, method: string, params: Record<string, unknown> = {}, timeoutMs = 15000): Promise<any> {
  return new Promise((res, rej) => {
    if (!b.ws || b.ws.readyState !== 1) {
      rej(new Error('CDP не подключён'));
      return;
    }
    const id = b.nextId++;
    const t = setTimeout(() => {
      if (b.pending.has(id)) {
        b.pending.delete(id);
        rej(new Error('CDP: таймаут ' + method));
      }
    }, timeoutMs);
    b.pending.set(id, {
      resolve: (v) => {
        clearTimeout(t);
        res(v);
      },
      reject: (e) => {
        clearTimeout(t);
        rej(e);
      }
    });
    b.ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(b: IsoBrowser, expression: string): Promise<any> {
  const r = await cdp(b, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) throw new Error(String(r.exceptionDetails.text || 'ошибка на странице'));
  return r && r.result ? r.result.value : undefined;
}
async function waitReady(b: IsoBrowser, ms = 15000): Promise<void> {
  const until = Date.now() + ms;
  for (;;) {
    try {
      const state = await evaluate(b, 'document.readyState');
      if (state === 'complete' || state === 'interactive') return;
    } catch {
      /* грузится */
    }
    if (Date.now() > until) return;
    await sleep(250);
  }
}
async function elementCenter(b: IsoBrowser, selector: string, text: string): Promise<{ x: number; y: number; label: string } | null> {
  const sel = JSON.stringify(String(selector || ''));
  const txt = JSON.stringify(String(text || ''));
  const expr =
    '(() => { const sel = ' + sel + ', txt = ' + txt + '; let el = null;' +
    ' if (sel) el = document.querySelector(sel);' +
    ' else if (txt) { const nodes = Array.from(document.querySelectorAll("a,button,input,textarea,select,[role=button],[role=link],[role=tab],[role=menuitem],label,summary"));' +
    ' const low = txt.toLowerCase(); el = nodes.find((n) => ((n.innerText || n.value || n.getAttribute("aria-label") || n.getAttribute("placeholder") || "") + "").toLowerCase().includes(low)) || null; }' +
    ' if (!el) return null; try { el.scrollIntoView({ block: "center", inline: "center" }); } catch (e) {}' +
    ' const r = el.getBoundingClientRect(); if (!r.width || !r.height) return null;' +
    ' return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: ((el.innerText || el.value || el.getAttribute("aria-label") || el.tagName) + "").trim().slice(0, 80) }; })()';
  return await evaluate(b, expr);
}

async function isoBrowserAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const op = String(body.op ?? body.operation ?? body.cmd ?? '').toLowerCase() || 'status';
  try {
    if (op === 'close' || op === 'stop') {
      await stopBrowser();
      return { ok: true, note: 'Изолированный браузер закрыт' };
    }
    if (op === 'status') {
      if (!browser) return { ok: true, running: false };
      const b = browser;
      await b.ready;
      const url = await evaluate(b, 'location.href').catch(() => '');
      const title = await evaluate(b, 'document.title').catch(() => '');
      return { ok: true, running: true, url, title };
    }
    const b = await startBrowser();
    if (op === 'open' || op === 'goto' || op === 'navigate') {
      let url = String(body.url ?? body.href ?? '').trim();
      if (!url) return { ok: false, error: 'Не указан url' };
      if (!/^[a-z]+:/i.test(url)) url = /^[^\s]+\.[^\s]+/.test(url) && !url.includes(' ') ? 'https://' + url : 'https://yandex.ru/search/?text=' + encodeURIComponent(url);
      await cdp(b, 'Page.navigate', { url }, 25000);
      await waitReady(b, 15000);
      await sleep(300);
      const info = await evaluate(b, '({ url: location.href, title: document.title, text: ((document.body && document.body.innerText) || "").slice(0, 1400) })');
      return { ok: true, ...info };
    }
    if (op === 'shot' || op === 'screenshot') {
      const full = body.full === true || body.full === '1';
      let params: Record<string, unknown> = { format: 'jpeg', quality: 72 };
      if (full) {
        const m = await cdp(b, 'Page.getLayoutMetrics');
        const cs = (m && (m.cssContentSize || m.contentSize)) || null;
        if (cs) params = { format: 'jpeg', quality: 70, captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.min(cs.width, 2000), height: Math.min(cs.height, 6000), scale: 1 } };
      }
      const r = await cdp(b, 'Page.captureScreenshot', params, 25000);
      const dims = await evaluate(b, '({ w: window.innerWidth, h: window.innerHeight, url: location.href, title: document.title })').catch(() => ({ w: 1440, h: 900 }));
      return { ok: true, image: 'data:image/jpeg;base64,' + String((r && r.data) || ''), mime: 'image/jpeg', width: dims.w || 1440, height: dims.h || 900, url: dims.url || '', title: dims.title || '' };
    }
    if (op === 'click' || op === 'rightclick' || op === 'doubleclick') {
      let x = Number(body.x);
      let y = Number(body.y);
      let label = '';
      const sel = String(body.selector ?? body.sel ?? '').trim();
      const text = String(body.text ?? body.label ?? '').trim();
      if ((!Number.isFinite(x) || !Number.isFinite(y)) && (sel || text)) {
        const c = await elementCenter(b, sel, text);
        if (!c) return { ok: false, error: 'Элемент не найден' + (sel ? ' по селектору ' + sel : ' по тексту «' + text + '»') };
        x = c.x;
        y = c.y;
        label = c.label;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'Нужны x,y или selector/text' };
      const button = op === 'rightclick' ? 'right' : 'left';
      await cdp(b, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await sleep(40);
      const clicks = op === 'doubleclick' ? 2 : 1;
      for (let i = 0; i < clicks; i++) {
        await cdp(b, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: i + 1 });
        await cdp(b, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: i + 1 });
        await sleep(60);
      }
      await sleep(200);
      return { ok: true, x: Math.round(x), y: Math.round(y), ...(label ? { target: label } : {}) };
    }
    if (op === 'type' || op === 'fill' || op === 'input') {
      const text = String(body.text ?? body.value ?? '');
      const sel = String(body.selector ?? body.sel ?? '').trim();
      if (sel) {
        const c = await elementCenter(b, sel, '');
        if (!c) return { ok: false, error: 'Поле не найдено по селектору ' + sel };
        await cdp(b, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
        await cdp(b, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
        await sleep(100);
        if (body.clear === true) {
          const clr = '(() => { const el = document.querySelector(' + JSON.stringify(sel) + '); if (el) { if ("value" in el) el.value = ""; else el.innerText = ""; el.dispatchEvent(new Event("input", { bubbles: true })); } })()';
          await evaluate(b, clr).catch(() => {});
        }
      }
      await cdp(b, 'Input.insertText', { text });
      await sleep(120);
      if (body.submit === true) {
        const k = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
        await cdp(b, 'Input.dispatchKeyEvent', { type: 'keyDown', ...k });
        await cdp(b, 'Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        await sleep(600);
        await waitReady(b, 8000);
      }
      return { ok: true, length: text.length };
    }
    if (op === 'key' || op === 'press') {
      const raw = String(body.key ?? body.keys ?? '').trim();
      if (!raw) return { ok: false, error: 'Не указан key (например Enter или ctrl+a)' };
      const parts = raw.split('+').map((s) => s.trim()).filter(Boolean);
      const main = parts.pop() || '';
      let modifiers = 0;
      for (const m of parts.map((s) => s.toLowerCase())) {
        if (m === 'alt') modifiers |= 1;
        if (m === 'ctrl' || m === 'control') modifiers |= 2;
        if (m === 'meta' || m === 'cmd' || m === 'win') modifiers |= 4;
        if (m === 'shift') modifiers |= 8;
      }
      const keyMap: Record<string, { key: string; code: string; vk: number }> = {
        enter: { key: 'Enter', code: 'Enter', vk: 13 }, return: { key: 'Enter', code: 'Enter', vk: 13 },
        tab: { key: 'Tab', code: 'Tab', vk: 9 }, escape: { key: 'Escape', code: 'Escape', vk: 27 }, esc: { key: 'Escape', code: 'Escape', vk: 27 },
        backspace: { key: 'Backspace', code: 'Backspace', vk: 8 }, delete: { key: 'Delete', code: 'Delete', vk: 46 },
        arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 }, up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
        arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
        arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, left: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
        arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 }, right: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
        space: { key: ' ', code: 'Space', vk: 32 }, home: { key: 'Home', code: 'Home', vk: 36 }, end: { key: 'End', code: 'End', vk: 35 },
        pageup: { key: 'PageUp', code: 'PageUp', vk: 33 }, pagedown: { key: 'PageDown', code: 'PageDown', vk: 34 }
      };
      const low = main.toLowerCase();
      let info = keyMap[low];
      if (!info && main.length === 1) {
        const ch = main.toUpperCase();
        const code = /[A-Z]/.test(ch) ? 'Key' + ch : /[0-9]/.test(ch) ? 'Digit' + ch : '';
        info = { key: main, code, vk: ch.charCodeAt(0) };
      }
      if (!info) return { ok: false, error: 'Клавиша не распознана: ' + raw };
      const kp = { key: info.key, code: info.code, windowsVirtualKeyCode: info.vk, nativeVirtualKeyCode: info.vk, modifiers };
      await cdp(b, 'Input.dispatchKeyEvent', { type: 'keyDown', ...kp });
      await cdp(b, 'Input.dispatchKeyEvent', { type: 'keyUp', ...kp });
      await sleep(300);
      return { ok: true, key: raw };
    }
    if (op === 'scroll') {
      const dy = Number(body.dy ?? body.deltaY ?? (body.dir === 'up' ? -600 : 600)) || 0;
      const dx = Number(body.dx ?? body.deltaX ?? 0) || 0;
      await cdp(b, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: dx, deltaY: dy });
      await sleep(250);
      return { ok: true, dy, dx };
    }
    if (op === 'text' || op === 'read') {
      const max = Math.max(100, Math.min(40000, Number(body.max ?? 8000) || 8000));
      const info = await evaluate(b, '({ url: location.href, title: document.title, text: ((document.body && document.body.innerText) || "").slice(0, ' + max + ') })');
      return { ok: true, ...info };
    }
    if (op === 'back' || op === 'forward' || op === 'reload') {
      if (op === 'reload') await cdp(b, 'Page.reload', {});
      else await evaluate(b, op === 'back' ? 'history.back()' : 'history.forward()');
      await sleep(700);
      await waitReady(b, 10000);
      const info = await evaluate(b, '({ url: location.href, title: document.title })');
      return { ok: true, ...info };
    }
    return { ok: false, error: 'Неизвестная операция изолированного браузера: ' + op };
  } catch (e) {
    if (/CDP закрыт|таргет/i.test(String((e as Error)?.message))) await stopBrowser();
    return { ok: false, error: String((e as Error)?.message || e) };
  }
}

/* ============================ фоновые окна Windows ============================ */

let psCache: string | null = null;
function psScript(): string {
  if (psCache) return psCache;
  psCache = readFileSync(fileURLToPath(new URL('./iso-helper.ps1', import.meta.url)), 'utf8');
  return psCache;
}

function runIsoPs(arg: Record<string, unknown>, timeoutMs = 30000): Promise<Record<string, unknown>> {
  return new Promise((res) => {
    if (process.platform !== 'win32') {
      res({ ok: false, error: 'Фоновые окна через UI Automation доступны только на Windows' });
      return;
    }
    try {
      const scriptPath = join(isoDir(), 'iso-helper.ps1');
      try {
        const src = psScript();
        const cur = existsSync(scriptPath) ? readFileSync(scriptPath, 'utf8') : '';
        if (cur !== src) {
          writeFileSync(scriptPath, src, 'utf8');
        }
      } catch (e) {
        res({ ok: false, error: 'Нет iso-helper.ps1 рядом с сервером: ' + String((e as Error)?.message || e) });
        return;
      }
      const envArg = Buffer.from(JSON.stringify(arg), 'utf8').toString('base64');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', env: { ...process.env, TOR_ISO_ARG: envArg } },
        (err, stdout, stderr) => {
          if (err && !stdout) {
            res({ ok: false, error: String((err as Error)?.message || stderr || 'powershell').slice(0, 300) });
            return;
          }
          const lines = String(stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          const last = [...lines].reverse().find((l) => l.startsWith('{'));
          if (!last) {
            res({ ok: false, error: String(stderr || stdout || 'пустой ответ Windows').slice(0, 300) });
            return;
          }
          try {
            res(JSON.parse(last) as Record<string, unknown>);
          } catch {
            res({ ok: false, error: 'не разобрали ответ Windows: ' + last.slice(0, 200) });
          }
        }
      );
    } catch (e) {
      res({ ok: false, error: String((e as Error)?.message || e) });
    }
  });
}

async function findWindowId(target: unknown, title: unknown): Promise<{ hwnd: number; title: string; rect?: { x: number; y: number; w: number; h: number } } | null> {
  const direct = Number(target);
  if (Number.isFinite(direct) && direct > 0) return { hwnd: Math.round(direct), title: String(title ?? '') };
  const needle = String(target ?? title ?? '').trim().toLowerCase();
  if (!needle) return null;
  const r = await runIsoPs({ op: 'windows' });
  const wins = Array.isArray(r.windows) ? (r.windows as Record<string, unknown>[]) : [];
  const hit = wins.find((w) => String(w.title ?? '').toLowerCase().includes(needle));
  if (!hit) return null;
  return { hwnd: Number(hit.hwnd), title: String(hit.title ?? ''), rect: { x: Number(hit.x) || 0, y: Number(hit.y) || 0, w: Number(hit.w) || 0, h: Number(hit.h) || 0 } };
}

export async function isoWindowsAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const op = String(body.op ?? body.action ?? '').replace(/^iso_/, '').toLowerCase();
  try {
    if (op === 'windows') return await runIsoPs({ op: 'windows' });
    const win = await findWindowId(body.window ?? body.hwnd ?? body.target, body.title);
    if (op !== 'launch' && !win) return { ok: false, error: 'Окно не найдено — проверь iso_windows' };
    if (op === 'tree') {
      const r = await runIsoPs({ op: 'tree', hwnd: win!.hwnd, max: Number(body.max) || 250 });
      return { ...r, window: { hwnd: win!.hwnd, title: win!.title, ...(win!.rect || {}) } };
    }
    if (op === 'shot' || op === 'screenshot') {
      const file = join(isoDir(), 'win-' + randomBytes(5).toString('hex') + '.jpg');
      const r = await runIsoPs({ op: 'shot', hwnd: win!.hwnd, file, maxW: Number(body.maxW) || 1200 });
      if (!r.ok) return r;
      try {
        const buf = readFileSync(file);
        rmSync(file, { force: true });
        return {
          ok: true,
          image: 'data:image/jpeg;base64,' + buf.toString('base64'),
          mime: 'image/jpeg',
          width: r.width,
          height: r.height,
          window: { hwnd: win!.hwnd, title: win!.title, ...(win!.rect || {}) },
          note: 'Снимок окна в фоне (PrintWindow); клик по элементу — iso_invoke, поля — iso_set.'
        };
      } catch (e) {
        return { ok: false, error: 'Не удалось прочитать снимок окна: ' + String((e as Error)?.message || e) };
      }
    }
    if (op === 'invoke') return await runIsoPs({ op: 'invoke', hwnd: win!.hwnd, index: Number(body.index ?? body.i ?? -1) });
    if (op === 'set' || op === 'type' || op === 'fill') {
      const text = String(body.text ?? body.value ?? '');
      return await runIsoPs({ op: 'set', hwnd: win!.hwnd, index: Number(body.index ?? body.i ?? -1), textB64: Buffer.from(text, 'utf8').toString('base64') });
    }
    if (op === 'click') return await runIsoPs({ op: 'click', hwnd: win!.hwnd, x: Math.round(Number(body.x) || 0), y: Math.round(Number(body.y) || 0) });
    if (op === 'launch') {
      const path = String(body.path ?? body.app ?? '').trim();
      if (!path) return { ok: false, error: 'Не указан path программы' };
      const args = Array.isArray(body.args) ? (body.args as unknown[]).map((a) => String(a)).join(' ') : String(body.args ?? '');
      return await runIsoPs({ op: 'launch', path, args });
    }
    return { ok: false, error: 'Неизвестная операция фоновых окон: ' + op };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
}

export async function isoAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = String(body.action ?? '').toLowerCase();
  if (action === 'iso_browser') return await isoBrowserAction(body);
  if (action.startsWith('iso_')) return await isoWindowsAction({ ...body, op: action });
  return { ok: false, error: 'неизвестное изолированное действие' };
}
export function isoCaps(): { browser: string | null; windowsBg: boolean } {
  return { browser: findBrowser(), windowsBg: process.platform === 'win32' };
}
