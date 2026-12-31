/**
 * Компьютер владельца: снимок экрана, мышь, клавиатура, запуск программ,
 * список окон и терминал. Работает в личном сервере (десктоп-приложение,
 * PANEL_HOST_MODE=1) без установки зависимостей:
 *   Windows — PowerShell + .NET (System.Windows.Forms / System.Drawing) и user32;
 *   macOS   — screencapture и osascript (System Events);
 *   Linux   — scrot / gnome-screenshot / import / grim и xdotool.
 * Маршруты доступны только с этого компьютера (loopback + локальный Origin)
 * или владельцу по токену; из облака (не host-режим) их нет.
 */
import { execFile, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyToken } from './auth.js';
import { findApps, openApp } from './apps.js';
import { deleteReplay, findReplayByName, getReplay, listReplays, recordReplayRun, saveReplay } from './replays.js';
import { ensureWinHelper } from './winHelper.js';
import { clientIp, isHostMode, isHostUser, isLocalOrigin, isLoopbackIp } from './host.js';
import { githubConsoleEnv } from './github.js';
import { decodeWinOutput } from './wincodec.js';
import { isoAction, isoCaps } from './computerIso.js';

export { decodeWinOutput };

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

function computerDir(): string {
  const dir = resolve(dataRoot(), 'computer');
  mkdirSync(dir, { recursive: true });
  return dir;
}

interface RunOut {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  missing: boolean;
}

function run(
  bin: string,
  args: string[],
  opts: { timeoutMs?: number; cwd?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<RunOut> {
  return new Promise((res) => {
    try {
      execFile(
        bin,
        args,
        {
          timeout: opts.timeoutMs ?? 20000,
          cwd: opts.cwd,
          env: opts.env ?? process.env,
          windowsHide: true,
          maxBuffer: 16 * 1024 * 1024,
          encoding: 'utf8'
        },
        (err: (Error & { code?: string | number | null; killed?: boolean }) | null, stdout, stderr) => {
          const missing = !!err && (err.code === 'ENOENT' || err.code === 'ENOTFOUND');
          const timedOut = !!err && (err.killed === true || err.code === 'ETIMEDOUT');
          const code = err ? (typeof err.code === 'number' ? err.code : null) : 0;
          res({
            code: missing || timedOut ? null : code,
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? ''),
            timedOut,
            missing
          });
        }
      );
    } catch (e) {
      res({ code: null, stdout: '', stderr: String((e as Error)?.message || e), timedOut: false, missing: true });
    }
  });
}

/** PowerShell без окна и профиля: скрипт в UTF-16LE base64 — не ломается на кавычках и кириллице. */
function ps(script: string, timeoutMs = 30000): Promise<RunOut> {
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  return run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
    { timeoutMs }
  );
}

function psQuote(s: string): string {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/**
 * Самые полезные строки ошибки Windows-команды: последние непустые строки.
 * Первой строкой PowerShell часто печатает предупреждение о политике запуска,
 * и настоящая причина терялась за ним.
 */
function tailError(text: string, max = 300): string {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return lines.slice(-2).join(' ').slice(0, max);
}

/** Ширина и высота PNG/JPEG из байтов файла (без внешних библиотек). */
export function imageSize(buf: Buffer, mime: string): { width: number; height: number } {
  if (
    mime === 'image/png' &&
    buf.length > 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (mime === 'image/jpeg' && buf.length > 4) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const m = buf[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      if (i + 4 > buf.length) break;
      const len = buf.readUInt16BE(i + 2);
      if (m === 0xc0 || m === 0xc1 || m === 0xc2 || m === 0xc3) {
        if (i + 9 <= buf.length) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        break;
      }
      i += 2 + (len >= 2 ? len : 2);
    }
  }
  return { width: 0, height: 0 };
}

/* ---------------- снимок экрана ---------------- */

export interface ShotResult {
  ok: boolean;
  image?: string;
  mime?: string;
  width?: number;
  height?: number;
  /** Экран целиком в пикселях этой системы (в этих координатах работают клики). */
  screenWidth?: number;
  screenHeight?: number;
  error?: string;
}

const SHOT_MAX_WIDTH = 1920;

function winShotScript(file: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    "Add-Type -Namespace TorWin -Name Dpi -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'",
    'try { [TorWin.Dpi]::SetProcessDPIAware() | Out-Null } catch { }',
    '$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$sw = [int]$vs.Width; $sh = [int]$vs.Height',
    'if ($sw -le 0 -or $sh -le 0) { throw "рабочий стол не найден (нет активной сессии)" }',
    '$nw = $sw; $nh = $sh',
    'if ($sw -gt ' + SHOT_MAX_WIDTH + ') { $nh = [int]([double]$sh * ' + SHOT_MAX_WIDTH + ' / $sw); $nw = ' + SHOT_MAX_WIDTH + ' }',
    '$full = New-Object System.Drawing.Bitmap($sw, $sh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)',
    '$fg = [System.Drawing.Graphics]::FromImage($full)',
    '$fg.CopyFromScreen($vs.Left, $vs.Top, 0, 0, (New-Object System.Drawing.Size($sw, $sh)))',
    '$fg.Dispose()',
    'if ($nw -ne $sw) {',
    '  $outBmp = New-Object System.Drawing.Bitmap($nw, $nh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)',
    '  $og = [System.Drawing.Graphics]::FromImage($outBmp)',
    '  $og.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
    '  $og.DrawImage($full, 0, 0, $nw, $nh)',
    '  $og.Dispose(); $full.Dispose()',
    '} else { $outBmp = $full }',
    "$codec = @([System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' })[0]",
    '$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)',
    '$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [int64]62)',
    '$outBmp.Save(' + psQuote(file) + ', $codec, $ep)',
    '$outBmp.Dispose()',
    'Write-Output ("{0} {1} {2} {3}" -f $sw, $sh, $nw, $nh)'
  ].join('\n');
}

async function hasBin(name: string): Promise<boolean> {
  const r = await run('which', [name], { timeoutMs: 4000 });
  return r.code === 0 && r.stdout.trim().length > 0;
}

async function linuxShot(filePng: string): Promise<RunOut> {
  const wayland = !!process.env.WAYLAND_DISPLAY;
  const order = wayland
    ? ['grim', 'gnome-screenshot', 'spectacle', 'scrot', 'import', 'maim']
    : ['scrot', 'gnome-screenshot', 'import', 'spectacle', 'maim', 'grim'];
  let last: RunOut = { code: null, stdout: '', stderr: '', timedOut: false, missing: true };
  for (const name of order) {
    if (!(await hasBin(name))) continue;
    if (name === 'gnome-screenshot') last = await run(name, ['-f', filePng]);
    else if (name === 'scrot') last = await run(name, ['-o', filePng]);
    else if (name === 'import') last = await run(name, ['-window', 'root', filePng]);
    else if (name === 'spectacle') last = await run(name, ['-b', '-n', '-o', filePng]);
    else last = await run(name, [filePng]);
    if (last.code === 0 && existsSync(filePng)) return last;
  }
  return last;
}

export async function takeShot(): Promise<ShotResult> {
  const plat = process.platform;
  const stamp = Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
  try {
    if (plat === 'win32') {
      const file = join(computerDir(), 'shot-' + stamp + '.jpg');
      // Сначала нативный помощник (torwin.exe): он не зависит от PowerShell и его
      // политики запуска. PowerShell/.NET — запасной путь, если собрать не удалось.
      let nums: number[] = [];
      let got = false;
      let why = '';
      const exe = await ensureWinHelper(computerDir());
      if (exe) {
        const h = await run(exe, ['shot', file, String(SHOT_MAX_WIDTH)], { timeoutMs: 25000 });
        if (h.code === 0 && existsSync(file)) {
          got = true;
          nums = h.stdout.trim().split(/\s+/).map((x) => Number(x));
        } else {
          why = tailError(h.stderr || h.stdout);
        }
      }
      if (!got) {
        const r = await ps(winShotScript(file), 25000);
        if (r.code === 0 && existsSync(file)) {
          got = true;
          nums = r.stdout.trim().split(/\s+/).map((x) => Number(x));
        } else if (!why) {
          why = tailError(r.stderr || r.stdout);
        }
      }
      if (!got) {
        return { ok: false, error: 'Снимок экрана не вышел' + (why ? ': ' + why.slice(0, 300) : ' (тайм-аут)') };
      }
      const buf = readFileSync(file);
      try {
        rmSync(file, { force: true });
      } catch {
        /* уже удалён */
      }
      const sw = Number.isFinite(nums[0]) ? nums[0] : 0;
      const sh = Number.isFinite(nums[1]) ? nums[1] : 0;
      const sz = imageSize(buf, 'image/jpeg');
      return {
        ok: true,
        image: 'data:image/jpeg;base64,' + buf.toString('base64'),
        mime: 'image/jpeg',
        width: sz.width || nums[2] || 0,
        height: sz.height || nums[3] || 0,
        screenWidth: sw || sz.width,
        screenHeight: sh || sz.height
      };
    }
    if (plat === 'darwin') {
      const file = join(computerDir(), 'shot-' + stamp + '.png');
      const cap = await run('screencapture', ['-x', '-t', 'png', file], { timeoutMs: 20000 });
      if (cap.code !== 0 || !existsSync(file)) {
        const why = (cap.stderr || cap.stdout).trim().slice(0, 300);
        return { ok: false, error: 'Снимок экрана не вышел' + (why ? ': ' + why : '') };
      }
      if (await hasBin('sips')) {
        const jpg = file.replace(/\.png$/, '.jpg');
        await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '62', '-Z', String(SHOT_MAX_WIDTH), file, '--out', jpg], {
          timeoutMs: 15000
        });
        if (existsSync(jpg)) {
          try {
            rmSync(file, { force: true });
          } catch {
            /* ok */
          }
          const buf = readFileSync(jpg);
          try {
            rmSync(jpg, { force: true });
          } catch {
            /* ok */
          }
          const sz = imageSize(buf, 'image/jpeg');
          const b = await run('osascript', ['-e', 'tell application "Finder" to get bounds of window of desktop'], {
            timeoutMs: 8000
          });
          const nums = b.stdout.trim().split(',').map((x) => Number(x.trim()));
          const sw = Number.isFinite(nums[2]) && nums[2] > 0 ? nums[2] : sz.width;
          const sh = Number.isFinite(nums[3]) && nums[3] > 0 ? nums[3] : sz.height;
          return {
            ok: true,
            image: 'data:image/jpeg;base64,' + buf.toString('base64'),
            mime: 'image/jpeg',
            width: sz.width,
            height: sz.height,
            screenWidth: sw,
            screenHeight: sh
          };
        }
      }
      const buf = readFileSync(file);
      try {
        rmSync(file, { force: true });
      } catch {
        /* ok */
      }
      const sz = imageSize(buf, 'image/png');
      return {
        ok: true,
        image: 'data:image/png;base64,' + buf.toString('base64'),
        mime: 'image/png',
        width: sz.width,
        height: sz.height,
        screenWidth: sz.width,
        screenHeight: sz.height
      };
    }
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      return { ok: false, error: 'Нет графической сессии (DISPLAY/WAYLAND_DISPLAY не заданы) — снимок экрана невозможен' };
    }
    const filePng = join(computerDir(), 'shot-' + stamp + '.png');
    const cap = await linuxShot(filePng);
    if (cap.code !== 0 || !existsSync(filePng)) {
      const why = (cap.stderr || cap.stdout).trim().split(/\r?\n/)[0]?.slice(0, 200) || '';
      return {
        ok: false,
        error:
          'Снимок экрана не вышел' +
          (why ? ': ' + why : ' — нужен gnome-screenshot, scrot, imagemagick (import) или grim')
      };
    }
    let buf = readFileSync(filePng);
    let mime = 'image/png';
    if (await hasBin('convert')) {
      const jpg = filePng.replace(/\.png$/, '.jpg');
      const conv = await run('convert', [filePng, '-resize', SHOT_MAX_WIDTH + 'x' + SHOT_MAX_WIDTH + '>', '-quality', '70', jpg]);
      if (conv.code === 0 && existsSync(jpg)) {
        buf = readFileSync(jpg);
        mime = 'image/jpeg';
        try {
          rmSync(jpg, { force: true });
        } catch {
          /* ok */
        }
      }
    }
    try {
      rmSync(filePng, { force: true });
    } catch {
      /* ok */
    }
    const sz = imageSize(buf, mime);
    return {
      ok: true,
      image: 'data:' + mime + ';base64,' + buf.toString('base64'),
      mime,
      width: sz.width,
      height: sz.height,
      screenWidth: sz.width,
      screenHeight: sz.height
    };
  } catch (e) {
    return { ok: false, error: 'Снимок экрана не вышел: ' + String((e as Error)?.message || e).slice(0, 300) };
  }
}

/* ---------------- ввод: мышь и клавиатура ---------------- */

export interface InputStep {
  action: 'move' | 'click' | 'scroll' | 'type' | 'key';
  x?: number;
  y?: number;
  button?: string;
  double?: boolean;
  dir?: string;
  amount?: number;
  text?: string;
  key?: string;
}

const WIN_VK: Record<string, number> = {
  ctrl: 0x11,
  control: 0x11,
  shift: 0x10,
  alt: 0x12,
  win: 0x5b,
  meta: 0x5b,
  cmd: 0x5b,
  enter: 0x0d,
  return: 0x0d,
  esc: 0x1b,
  escape: 0x1b,
  tab: 0x09,
  space: 0x20,
  backspace: 0x08,
  delete: 0x2e,
  del: 0x2e,
  insert: 0x2d,
  ins: 0x2d,
  up: 0x26,
  down: 0x28,
  left: 0x25,
  right: 0x27,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  pgup: 0x21,
  pagedown: 0x22,
  pgdn: 0x22,
  printscreen: 0x2c,
  plus: 0xbb,
  minus: 0xbd,
  comma: 0xbc,
  period: 0xbe,
  slash: 0xbf,
  dot: 0xbe
};

function winVk(tok: string): number | null {
  const t = tok.trim().toLowerCase();
  if (WIN_VK[t] !== undefined) return WIN_VK[t];
  if (/^f([1-9]|1[0-2])$/.test(t)) return 0x6f + Number(t.slice(1));
  if (/^[a-z]$/.test(t)) return t.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(t)) return t.charCodeAt(0);
  return null;
}

/** Раскладка сочетания клавиш «ctrl+shift+t» в виртуальные коды Windows. */
export function winKeyCombo(combo: string): { down: number[]; up: number[] } | null {
  const parts = String(combo ?? '')
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const vks: number[] = [];
  for (const p of parts) {
    const vk = winVk(p);
    if (vk == null) return null;
    vks.push(vk);
  }
  return { down: vks, up: [...vks].reverse() };
}

const WIN_INPUT_TYPE = [
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Threading;',
  'public static class TorInp {',
  '  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }',
  '  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }',
  '  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }',
  '  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }',
  '  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);',
  '  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
  '  [DllImport("user32.dll")] static extern bool SetCursorPos(int X, int Y);',
  '  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);',
  '  public static void Move(int x, int y) { SetCursorPos(x, y); }',
  '  public static void Click(string button) {',
  '    uint down = button == "right" ? 8u : (button == "middle" ? 32u : 2u);',
  '    mouse_event(down, 0, 0, 0, UIntPtr.Zero);',
  '    Thread.Sleep(45);',
  '    mouse_event(down * 2, 0, 0, 0, UIntPtr.Zero);',
  '  }',
  '  public static void Wheel(int delta) { mouse_event(2048u, 0, 0, delta, UIntPtr.Zero); }',
  '  public static void Key(ushort vk, bool down) { keybd_event((byte)vk, 0, down ? 0u : 2u, UIntPtr.Zero); }',
  '  public static void TypeText(string s) {',
  '    foreach (char ch in s) {',
  '      if (ch == 13) continue;',
  '      if (ch == 10 || ch == 9) {',
  '        ushort vk = ch == 10 ? (ushort)13 : (ushort)9;',
  '        Key(vk, true); Thread.Sleep(30); Key(vk, false); Thread.Sleep(30);',
  '        continue;',
  '      }',
  '      INPUT[] a = new INPUT[2];',
  '      a[0].type = 1; a[0].u.ki.wVk = 0; a[0].u.ki.wScan = (ushort)ch; a[0].u.ki.dwFlags = 4u;',
  '      a[1].type = 1; a[1].u.ki.wVk = 0; a[1].u.ki.wScan = (ushort)ch; a[1].u.ki.dwFlags = 6u;',
  '      SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));',
  '      Thread.Sleep(6);',
  '    }',
  '  }',
  '}'
].join('\n');

interface Prep {
  ok: boolean;
  error?: string;
  x?: number;
  y?: number;
  hasXY?: boolean;
}

function coords(step: InputStep): Prep {
  const hasX = step.x !== undefined && step.x !== null && (step.x as unknown) !== '';
  const hasY = step.y !== undefined && step.y !== null && (step.y as unknown) !== '';
  if (!hasX && !hasY) return { ok: true, hasXY: false };
  if (!hasX || !hasY) return { ok: false, error: 'нужны обе координаты: и x, и y' };
  const x = Math.round(Number(step.x));
  const y = Math.round(Number(step.y));
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000) {
    return { ok: false, error: 'некорректные координаты x/y' };
  }
  return { ok: true, hasXY: true, x, y };
}

function normButton(b: unknown): 'left' | 'right' | 'middle' {
  const s = String(b ?? 'left').toLowerCase();
  return s === 'right' || s === 'rmb' || s === 'пкм' ? 'right' : s === 'middle' ? 'middle' : 'left';
}

function normSteps(input: Record<string, unknown>): InputStep[] {
  const raw = Array.isArray(input.steps) ? (input.steps as Record<string, unknown>[]) : [input];
  const out: InputStep[] = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') continue;
    const base = s as unknown as InputStep;
    const action = String(s.action ?? s.type ?? '').toLowerCase();
    if (action === 'doubleclick' || action === 'dblclick') {
      out.push({ ...base, action: 'click', double: true });
      continue;
    }
    if (action === 'rightclick') {
      out.push({ ...base, action: 'click', button: 'right' });
      continue;
    }
    if (action === 'wheel') {
      out.push({ ...base, action: 'scroll' });
      continue;
    }
    if (action === 'move' || action === 'click' || action === 'scroll' || action === 'type' || action === 'key') {
      out.push({ ...base, action: action as InputStep['action'] });
    }
  }
  return out;
}

/** Аргументы для torwin.exe input: только ASCII, текст — в base64. */
export function winHelperInputArgs(steps: InputStep[]): { ok: boolean; error?: string; args?: string[] } {
  const a: string[] = ['input'];
  for (const st of steps) {
    if (st.action === 'move') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      if (!c.hasXY) return { ok: false, error: 'для move нужны координаты x и y' };
      a.push('move', String(c.x), String(c.y));
    } else if (st.action === 'click') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      const btn = normButton(st.button);
      a.push('click', String(c.hasXY ? c.x : -999999), String(c.hasXY ? c.y : -999999), btn, st.double ? '1' : '0');
    } else if (st.action === 'scroll') {
      const up = String(st.dir ?? 'down').toLowerCase() === 'up';
      const n = Math.max(1, Math.min(50, Math.round(Number(st.amount) || 3)));
      a.push('scroll', up ? '1' : '0', String(n));
    } else if (st.action === 'type') {
      const text = String(st.text ?? '');
      if (!text) continue;
      if (text.length > 4000) return { ok: false, error: 'слишком длинный текст для одной печати (до 4000 знаков)' };
      a.push('type', Buffer.from(text, 'utf8').toString('base64'));
    } else if (st.action === 'key') {
      const combo = winKeyCombo(String(st.key ?? ''));
      if (!combo) return { ok: false, error: 'не понял сочетание клавиш: ' + String(st.key ?? '') };
      for (const vk of combo.down) a.push('keydown', String(vk));
      a.push('sleep', '45');
      for (const vk of combo.up) a.push('keyup', String(vk));
    }
  }
  return { ok: true, args: a };
}

async function winInput(steps: InputStep[]): Promise<{ ok: boolean; error?: string }> {
  // Нативный помощник: без PowerShell, его Add-Type и политики запуска.
  const plan = winHelperInputArgs(steps);
  if (!plan.ok) return { ok: false, error: plan.error };
  if (plan.args && plan.args.length > 1) {
    const exe = await ensureWinHelper(computerDir());
    if (exe) {
      const h = await run(exe, plan.args, { timeoutMs: 30000 });
      if (h.code === 0) return { ok: true };
      const hwhy = tailError(h.stderr || h.stdout, 260);
      return { ok: false, error: 'Windows не выполнил действие: ' + (hwhy || 'тайм-аут') };
    }
  }
  const lines: string[] = ["$ErrorActionPreference = 'Stop'", "Add-Type -TypeDefinition @'", WIN_INPUT_TYPE, "'@"];
  for (const st of steps) {
    if (st.action === 'move') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      if (!c.hasXY) return { ok: false, error: 'для move нужны координаты x и y' };
      lines.push('[TorInp]::Move(' + c.x + ', ' + c.y + ') | Out-Null; Start-Sleep -Milliseconds 40');
    } else if (st.action === 'click') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      const btn = normButton(st.button);
      if (c.hasXY) lines.push('[TorInp]::Move(' + c.x + ', ' + c.y + ') | Out-Null; Start-Sleep -Milliseconds 90');
      const clickPs = "[TorInp]::Click('" + btn + "')";
      const tail = st.double ? '90; ' + clickPs + '; Start-Sleep -Milliseconds ' : '';
      lines.push(clickPs + '; Start-Sleep -Milliseconds ' + tail + '120');
    } else if (st.action === 'scroll') {
      const up = String(st.dir ?? 'down').toLowerCase() === 'up';
      const n = Math.max(1, Math.min(50, Math.round(Number(st.amount) || 3)));
      lines.push('[TorInp]::Wheel(' + (up ? n * 120 : -n * 120) + '); Start-Sleep -Milliseconds 120');
    } else if (st.action === 'type') {
      const text = String(st.text ?? '');
      if (!text) continue;
      if (text.length > 4000) return { ok: false, error: 'слишком длинный текст для одной печати (до 4000 знаков)' };
      const b64 = Buffer.from(text, 'utf8').toString('base64');
      lines.push(
        "$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "')); [TorInp]::TypeText($t); Start-Sleep -Milliseconds 80"
      );
    } else if (st.action === 'key') {
      const combo = winKeyCombo(String(st.key ?? ''));
      if (!combo) return { ok: false, error: 'не понял сочетание клавиш: ' + String(st.key ?? '') };
      for (const vk of combo.down) lines.push('[TorInp]::Key(' + vk + ', $true); Start-Sleep -Milliseconds 35');
      lines.push('Start-Sleep -Milliseconds 45');
      for (const vk of combo.up) lines.push('[TorInp]::Key(' + vk + ', $false); Start-Sleep -Milliseconds 35');
    }
  }
  lines.push("Write-Output 'ok'");
  const r = await ps(lines.join('\n'), 30000);
  if (r.code !== 0) {
    const why = tailError(r.stderr || r.stdout, 260);
    return { ok: false, error: 'Windows не выполнил действие: ' + (why || 'тайм-аут') };
  }
  return { ok: true };
}

const XDO_KEYS: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  win: 'Super_L',
  meta: 'Super_L',
  cmd: 'Super_L',
  enter: 'Return',
  return: 'Return',
  esc: 'Escape',
  escape: 'Escape',
  tab: 'Tab',
  space: 'space',
  backspace: 'BackSpace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'Prior',
  pgup: 'Prior',
  pagedown: 'Next',
  pgdn: 'Next',
  plus: 'plus',
  minus: 'minus',
  comma: 'comma',
  period: 'period',
  dot: 'period'
};

function xdoKey(combo: string): string | null {
  const parts = String(combo ?? '')
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const out: string[] = [];
  for (const p of parts) {
    const t = p.toLowerCase();
    if (XDO_KEYS[t]) out.push(XDO_KEYS[t]);
    else if (/^f([1-9]|1[0-2])$/.test(t)) out.push('F' + t.slice(1));
    else if (/^[a-z0-9]$/.test(t)) out.push(t);
    else return null;
  }
  return out.join('+');
}

async function linuxInput(steps: InputStep[]): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    return { ok: false, error: 'Нет графической сессии (DISPLAY/WAYLAND_DISPLAY)' };
  }
  if (!(await hasBin('xdotool'))) {
    return { ok: false, error: 'На Linux для мыши и клавиатуры нужен xdotool (например: sudo apt install xdotool)' };
  }
  const args: string[] = [];
  for (const st of steps) {
    if (st.action === 'move') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      if (!c.hasXY) return { ok: false, error: 'для move нужны координаты x и y' };
      args.push('mousemove', String(c.x), String(c.y));
    } else if (st.action === 'click') {
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      if (c.hasXY) args.push('mousemove', String(c.x), String(c.y));
      const btn = normButton(st.button);
      const num = btn === 'right' ? '3' : btn === 'middle' ? '2' : '1';
      if (st.double) args.push('click', '--repeat', '2', '--delay', '90', num);
      else args.push('click', num);
    } else if (st.action === 'scroll') {
      const up = String(st.dir ?? 'down').toLowerCase() === 'up';
      const n = Math.max(1, Math.min(50, Math.round(Number(st.amount) || 3)));
      args.push('click', '--repeat', String(n), '--delay', '40', up ? '4' : '5');
    } else if (st.action === 'type') {
      const text = String(st.text ?? '');
      if (!text) continue;
      if (text.length > 4000) return { ok: false, error: 'слишком длинный текст для одной печати (до 4000 знаков)' };
      args.push('type', '--delay', '25', '--', text);
    } else if (st.action === 'key') {
      const ks = xdoKey(String(st.key ?? ''));
      if (!ks) return { ok: false, error: 'не понял сочетание клавиш: ' + String(st.key ?? '') };
      args.push('key', ks);
    }
    args.push('sleep', '0.08');
  }
  if (!args.length) return { ok: true };
  const r = await run('xdotool', args, { timeoutMs: 20000 });
  if (r.code !== 0) {
    return { ok: false, error: 'xdotool не выполнил действие: ' + (r.stderr.trim().split(/\r?\n/)[0]?.slice(0, 200) || 'ошибка') };
  }
  return { ok: true };
}

const MAC_KEYS: Record<string, number> = {
  enter: 36,
  return: 36,
  tab: 48,
  space: 49,
  esc: 53,
  escape: 53,
  backspace: 51,
  delete: 117,
  forwarddelete: 117,
  up: 126,
  down: 125,
  left: 123,
  right: 124,
  home: 115,
  end: 119,
  pageup: 116,
  pagedown: 121,
  f1: 122,
  f2: 120,
  f3: 99,
  f4: 118,
  f5: 96,
  f6: 97,
  f7: 98,
  f8: 100,
  f9: 101,
  f10: 109,
  f11: 103,
  f12: 111
};

const MAC_MODS: Record<string, string> = {
  cmd: 'command down',
  command: 'command down',
  meta: 'command down',
  win: 'command down',
  ctrl: 'control down',
  control: 'control down',
  shift: 'shift down',
  alt: 'option down',
  option: 'option down'
};

async function osascript(args: string[]): Promise<{ ok: boolean; error?: string; stdout?: string }> {
  const r = await run('osascript', args, { timeoutMs: 15000 });
  if (r.code === 0) return { ok: true, stdout: r.stdout };
  const why = (r.stderr || r.stdout).trim().split(/\r?\n/)[0]?.slice(0, 260) || 'ошибка';
  const hint = /assistive|not allowed|accessibility/i.test(why)
    ? ' (нужно разрешение «Универсальный доступ» для Project Tor: Системные настройки → Конфиденциальность и безопасность → Универсальный доступ)'
    : '';
  return { ok: false, error: 'macOS не выполнил действие: ' + why + hint };
}

async function macInput(steps: InputStep[]): Promise<{ ok: boolean; error?: string }> {
  for (const st of steps) {
    if (st.action === 'move') {
      return { ok: false, error: 'На macOS перемещение мыши без клика не поддерживается — используй click с координатами' };
    }
    if (st.action === 'click') {
      const btn = normButton(st.button);
      if (btn !== 'left') return { ok: false, error: 'На macOS поддерживается только левый клик' };
      const c = coords(st);
      if (!c.ok) return { ok: false, error: c.error };
      const times = st.double ? 2 : 1;
      for (let i = 0; i < times; i++) {
        const script = c.hasXY
          ? 'tell application "System Events" to click at {' + c.x + ', ' + c.y + '}'
          : 'tell application "System Events" to click';
        const r = await osascript(['-e', script]);
        if (!r.ok) return { ok: false, error: r.error };
        if (i + 1 < times) await new Promise((res) => setTimeout(res, 90));
      }
    } else if (st.action === 'type') {
      const text = String(st.text ?? '');
      if (!text) continue;
      if (text.length > 4000) return { ok: false, error: 'слишком длинный текст для одной печати (до 4000 знаков)' };
      const r = await osascript([
        '-e',
        'on run argv',
        '-e',
        'tell application "System Events" to keystroke (item 1 of argv)',
        '-e',
        'end run',
        text
      ]);
      if (!r.ok) return { ok: false, error: r.error };
    } else if (st.action === 'key') {
      const parts = String(st.key ?? '')
        .split('+')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!parts.length) return { ok: false, error: 'пустое сочетание клавиш' };
      const mods: string[] = [];
      const keys: string[] = [];
      for (const p of parts) {
        if (MAC_MODS[p]) mods.push(MAC_MODS[p]);
        else keys.push(p);
      }
      const using = mods.length ? ' using {' + mods.join(', ') + '}' : '';
      const last = keys.length ? keys[keys.length - 1] : '';
      if (!last) return { ok: false, error: 'в сочетании нет основной клавиши' };
      let script = '';
      if (/^[a-z0-9]$/.test(last)) script = 'tell application "System Events" to keystroke "' + last + '"' + using;
      else if (MAC_KEYS[last] !== undefined) script = 'tell application "System Events" to key code ' + MAC_KEYS[last] + using;
      else return { ok: false, error: 'не понял клавишу: ' + last };
      const r = await osascript(['-e', script]);
      if (!r.ok) return { ok: false, error: r.error };
    } else if (st.action === 'scroll') {
      return { ok: false, error: 'На macOS прокрутка пока не поддерживается' };
    }
  }
  return { ok: true };
}

export async function sendInput(input: Record<string, unknown>): Promise<{ ok: boolean; error?: string; done?: number }> {
  const steps = normSteps(input);
  if (!steps.length) {
    return { ok: false, error: 'Не указано действие ввода (move, click, scroll, type, key)' };
  }
  const r =
    process.platform === 'win32'
      ? await winInput(steps)
      : process.platform === 'darwin'
        ? await macInput(steps)
        : await linuxInput(steps);
  return r.ok ? { ok: true, done: steps.length } : { ok: false, error: r.error };
}

/* ---------------- запуск программ ---------------- */

export function launchTarget(target: string, args: string[] = []): Promise<{ ok: boolean; error?: string }> {
  return new Promise((res) => {
    const t = String(target ?? '').trim();
    if (!t) {
      res({ ok: false, error: 'Не указана программа, файл или ссылка' });
      return;
    }
    if (t.length > 1000) {
      res({ ok: false, error: 'Слишком длинная команда запуска' });
      return;
    }
    try {
      let child: ReturnType<typeof spawn>;
      if (process.platform === 'win32') {
        child = spawn('cmd.exe', ['/d', '/c', 'start', '', t, ...args], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          cwd: homedir()
        });
      } else if (process.platform === 'darwin') {
        const a = args.length ? ['-a', t, '--args', ...args] : [t];
        child = spawn('open', a, { detached: true, stdio: 'ignore', cwd: homedir() });
      } else {
        const direct = args.length > 0 || (t.includes('/') && existsSync(t));
        child = spawn(direct ? t : 'xdg-open', direct ? args : [t], {
          detached: true,
          stdio: 'ignore',
          cwd: homedir()
        });
      }
      let settled = false;
      child.on('error', (e) => {
        if (settled) return;
        settled = true;
        res({ ok: false, error: 'Не удалось запустить «' + t + '»: ' + e.message });
      });
      child.unref();
      setTimeout(() => {
        if (settled) return;
        settled = true;
        res({ ok: true });
      }, 120);
    } catch (e) {
      res({ ok: false, error: 'Не удалось запустить «' + t + '»: ' + String((e as Error)?.message || e) });
    }
  });
}

/* ---------------- окна ---------------- */

export interface WinInfo {
  pid?: number;
  name: string;
  title: string;
}

export async function listWindows(): Promise<{ ok: boolean; windows?: WinInfo[]; error?: string; note?: string }> {
  try {
    if (process.platform === 'win32') {
      let text: string | null = null;
      let errText = '';
      const exe = await ensureWinHelper(computerDir());
      if (exe) {
        const h = await run(exe, ['windows'], { timeoutMs: 15000 });
        if (h.code === 0) text = h.stdout;
        else errText = h.stderr.trim().slice(0, 200);
      }
      if (text === null) {
        const script = [
          '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
          'Get-Process | Where-Object { $_.MainWindowTitle } | Sort-Object MainWindowTitle | ForEach-Object { [string]$_.Id + [char]9 + $_.ProcessName + [char]9 + $_.MainWindowTitle }'
        ].join('\n');
        const r = await ps(script, 15000);
        if (r.code !== 0) {
          return { ok: false, error: 'Список окон не получен: ' + (r.stderr.trim().slice(0, 200) || errText || 'ошибка') };
        }
        text = r.stdout;
      }
      const windows: WinInfo[] = [];
      for (const line of text.split(/\r?\n/)) {
        const parts = line.split('\t');
        if (parts.length < 3) continue;
        windows.push({ pid: Number(parts[0]) || undefined, name: parts[1], title: parts.slice(2).join(' ').trim() });
      }
      return { ok: true, windows: windows.slice(0, 60) };
    }
    if (process.platform === 'darwin') {
      const r = await osascript(['-e', 'tell application "System Events" to get name of every process whose visible is true']);
      if (!r.ok) return { ok: false, error: r.error };
      const names = (r.stdout ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      return { ok: true, windows: names.slice(0, 60).map((name) => ({ name, title: '' })) };
    }
    if (await hasBin('wmctrl')) {
      const r = await run('wmctrl', ['-l'], { timeoutMs: 8000 });
      const windows: WinInfo[] = [];
      for (const line of r.stdout.split(/\r?\n/)) {
        const m = line.match(/^(0x[0-9a-f]+)\s+\S+\s+(\S+)\s+(.*)$/i);
        if (m) windows.push({ name: m[2], title: m[3].trim() });
      }
      return { ok: true, windows: windows.slice(0, 60) };
    }
    return { ok: true, windows: [], note: 'На Linux список окон доступен с wmctrl (sudo apt install wmctrl)' };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e).slice(0, 300) };
  }
}

/* ---------------- терминал ---------------- */

export interface ExecResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
  /** Папка, в которой выполнялась команда (видно агенту, чтобы не гадать с путями). */
  cwd?: string;
}

const PS_VALUE_FLAGS = new Set([
  '-executionpolicy',
  '-ep',
  '-windowstyle',
  '-w',
  '-configuration',
  '-config',
  '-inputformat',
  '-if',
  '-outputformat',
  '-of',
  '-version',
  '-v',
  '-workingdirectory',
  '-wd',
  '-settingsfile',
  '-psconsolefile',
  '-psc'
]);

/** Снимает внешние кавычки со скрипта, если они обрамляют его целиком. */
function unwrapPsQuotes(s: string): string {
  if (s.length < 2 || s[0] !== '"' || s[s.length - 1] !== '"') return s;
  let i = 1;
  while (i < s.length) {
    if (s[i] === '\\' && i + 1 < s.length) {
      i += 2;
      continue;
    }
    if (s[i] === '"') break;
    i++;
  }
  return i === s.length - 1 ? s.slice(1, -1) : s;
}

/** Скрипт из -Command: кавычки, экранированные через \" (их не понимает cmd), раскрываются. */
function normalizePsScript(raw: string): string {
  return unwrapPsQuotes(raw.trim()).replace(/\\"/g, '"').trim();
}

/**
 * Если команда — прямой вызов PowerShell («powershell -Command "…"»), возвращает
 * её скрипт: такой скрипт выполняется через EncodedCommand, и кавычки с
 * кириллицей больше не ломаются о cmd.exe.
 */
/** Разбор простой команды на исполняемый файл и аргументы (без операторов cmd). */
function parseWinArgv(cmdRaw: string): string[] | null {
  const s = String(cmdRaw ?? '').replace(/\r\n/g, '\n');
  const args: string[] = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    let tok = '';
    let quoted = false;
    while (i < s.length) {
      const ch = s[i];
      if (ch === '"') {
        if (quoted && s[i + 1] === '"') {
          tok += '"';
          i += 2;
          continue;
        }
        quoted = !quoted;
        i++;
        continue;
      }
      if (!quoted && /\s/.test(ch)) break;
      if (!quoted && '&|<>^%!'.includes(ch)) return null;
      tok += ch;
      i++;
    }
    if (quoted) return null;
    args.push(tok);
  }
  return args.length ? args : null;
}

const WIN_BUILTINS = new Set([
  'dir', 'echo', 'cd', 'chdir', 'set', 'setlocal', 'endlocal', 'copy', 'move', 'del', 'erase', 'ren', 'rename', 'type',
  'more', 'start', 'call', 'prompt', 'title', 'cls', 'ver', 'vol', 'mkdir', 'md', 'rmdir', 'rd', 'pushd', 'popd', 'exit',
  'goto', 'if', 'for', 'attrib', 'xcopy', 'robocopy', 'tasklist', 'taskkill', 'where', 'findstr', 'sort', 'fc', 'path', 'time', 'date'
]);

function psLiteral(s: string): string {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/**
 * Кириллица или переносы строк в команде на Windows: cmd.exe и временный .cmd
 * искажают такие аргументы (UTF-8 превращается в кракозябры, тело обрезается по
 * первой строке). Простую команду запускаем напрямую через PowerShell
 * (EncodedCommand, UTF-16), где аргументы доходят как есть; если в команде есть
 * операторы cmd — честно говорим, что так нельзя, и подсказываем файл.
 */
export function winUnicodePlan(cmdRaw: string): { script: string } | { error: string } | null {
  const cmd = String(cmdRaw ?? '');
  const risky = /[^\x00-\x7F]/.test(cmd) || /\n/.test(cmd);
  if (!risky) return null;
  const argv = parseWinArgv(cmd);
  if (!argv) {
    return {
      error:
        'В команде кириллица или переносы строк вместе с операторами cmd (|, &&, >, %). ' +
        'Через cmd.exe такой текст исказится: запиши его в файл и передай файлом (например gh pr create --body-file body.md ' +
        'или gh api -F body=@body.md), либо упрости команду или вызови PowerShell явно.'
    };
  }
  const exe = argv[0];
  if (WIN_BUILTINS.has(exe.toLowerCase())) return null;
  return {
    script:
      '$ErrorActionPreference = "Continue"; & ' +
      psLiteral(exe) +
      (argv.length > 1 ? ' ' + argv.slice(1).map(psLiteral).join(' ') : '')
  };
}

export function psCommandPlan(cmdRaw: string): { bin: 'powershell' | 'pwsh'; script: string } | null {
  const cmd = String(cmdRaw ?? '').trim();
  if (!cmd) return null;
  let i = 0;
  if (cmd[0] === '"') {
    const end = cmd.indexOf('"', 1);
    if (end < 0) return null;
    i = end + 1;
  } else {
    while (i < cmd.length && !/\s/.test(cmd[i])) i++;
  }
  const exe = cmd.slice(0, i).replace(/^"|"$/g, '');
  const m = exe.match(/^(?:.*[\\/])?(powershell|pwsh)(?:\.exe)?$/i);
  if (!m) return null;
  const bin: 'powershell' | 'pwsh' = m[1].toLowerCase() === 'pwsh' ? 'pwsh' : 'powershell';
  const rest = cmd.slice(i);
  let j = 0;
  const readToken = (): { tok: string; quoted: boolean } | null => {
    while (j < rest.length && /\s/.test(rest[j])) j++;
    if (j >= rest.length) return null;
    if (rest[j] === '"') {
      let k = j + 1;
      while (k < rest.length && rest[k] !== '"') k++;
      const tok = rest.slice(j + 1, k);
      j = Math.min(rest.length, k + 1);
      return { tok, quoted: true };
    }
    let k = j;
    while (k < rest.length && !/\s/.test(rest[k])) k++;
    const tok = rest.slice(j, k);
    j = k;
    return { tok, quoted: false };
  };
  for (let guard = 0; guard < 32; guard++) {
    const save = j;
    const t = readToken();
    if (!t) return null;
    const low = t.tok.toLowerCase();
    if (!t.quoted && (low === '-command' || low === '-c' || low === '/command' || low === '/c')) {
      const script = normalizePsScript(rest.slice(j));
      return script ? { bin, script } : null;
    }
    if (
      !t.quoted &&
      (low === '-encodedcommand' || low === '-enc' || low === '-ec' || low === '-e' || low === '/encodedcommand')
    ) {
      const b = readToken();
      if (!b) return null;
      try {
        const script = Buffer.from(b.tok, 'base64').toString('utf16le').replace(/^\uFEFF/, '');
        return script ? { bin, script } : null;
      } catch {
        return null;
      }
    }
    if (!t.quoted && (low === '-file' || low === '-f' || low === '/file')) return null;
    if (!t.quoted && PS_VALUE_FLAGS.has(low)) {
      readToken();
      continue;
    }
    if (!t.quoted && (low.startsWith('-') || low.startsWith('/'))) continue;
    // без -Command первое слово — сама команда (powershell "dir")
    j = save;
    const script = normalizePsScript(rest.slice(j));
    return script ? { bin, script } : null;
  }
  return null;
}

interface SpawnOpts {
  winDecode?: boolean;
  verbatim?: boolean;
  cleanup?: string;
  cwd?: string;
}

function spawnExec(bin: string, args: string[], ms: number, LIMIT: number, opts: SpawnOpts = {}): Promise<ExecResult> {
  const started = Date.now();
  const win = process.platform === 'win32';
  return new Promise((res) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, {
        cwd: opts.cwd || homedir(),
        env: { ...process.env, ...githubConsoleEnv() },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: !win,
        windowsVerbatimArguments: !!opts.verbatim
      });
    } catch (e) {
      res({ ok: false, code: null, stdout: '', stderr: String((e as Error)?.message || e), durationMs: 0, timedOut: false, truncated: false });
      return;
    }
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;
    let truncated = false;
    const CAP = 512 * 1024;
    const push = (arr: Buffer[], d: Buffer | string, which: 'o' | 'e'): void => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(String(d), 'utf8');
      const total = (which === 'o' ? outBytes : errBytes) + b.length;
      if (total > CAP) {
        truncated = true;
        return;
      }
      arr.push(b);
      if (which === 'o') outBytes = total;
      else errBytes = total;
    };
    child.stdout?.on('data', (d: Buffer | string) => push(outChunks, d, 'o'));
    child.stderr?.on('data', (d: Buffer | string) => push(errChunks, d, 'e'));
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (!win && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          /* уже убит */
        }
      }
    }, ms);
    let done = false;
    const finish = (code: number | null, spawnErr?: string): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (opts.cleanup) {
        try {
          rmSync(opts.cleanup, { force: true });
        } catch {
          /* уже удалён */
        }
      }
      const dec = (arr: Buffer[]): string => {
        const buf = Buffer.concat(arr);
        const text = win && opts.winDecode ? decodeWinOutput(buf) : buf.toString('utf8');
        if (text.length > LIMIT) {
          truncated = true;
          return text.slice(0, LIMIT);
        }
        return text;
      };
      const stdout = dec(outChunks);
      const stderr = dec(errChunks) || spawnErr || '';
      res({
        ok: code === 0 && !timedOut && !spawnErr,
        code: code ?? null,
        stdout,
        stderr,
        durationMs: Date.now() - started,
        timedOut,
        truncated,
        cwd: opts.cwd || homedir()
      });
    };
    child.on('error', (e) => finish(null, e.message));
    child.on('close', (code) => finish(code));
  });
}

/** Команда длиннее — проси писать файлом: инлайн-команда в терминал не резиновая. */
export const EXEC_CMD_LIMIT = 32000;

export function execShell(cmdRaw: string, timeoutMsRaw?: number, cwdRaw?: string): Promise<ExecResult> {
  const cmd = String(cmdRaw ?? '').trim();
  if (!cmd) {
    return Promise.resolve({ ok: false, code: null, stdout: '', stderr: 'пустая команда', durationMs: 0, timedOut: false, truncated: false });
  }
  if (cmd.length > EXEC_CMD_LIMIT) {
    return Promise.resolve({
      ok: false,
      code: null,
      stdout: '',
      stderr: 'слишком длинная команда (до ' + EXEC_CMD_LIMIT + ' знаков) — большой скрипт или файл запиши файлом и запусти его',
      durationMs: 0,
      timedOut: false,
      truncated: false
    });
  }
  const ms = Math.max(500, Math.min(120000, Math.round(Number(timeoutMsRaw) || 30000)));
  const LIMIT = 150000;
  const wantCwd = String(cwdRaw ?? '').trim();
  let cwd = homedir();
  if (wantCwd) {
    const abs = resolve(wantCwd.replace(/^~(?=$|[\\/])/, homedir()));
    let st: ReturnType<typeof statSync> | null = null;
    try {
      st = statSync(abs);
    } catch {
      st = null;
    }
    if (!st || !st.isDirectory()) {
      return Promise.resolve({
        ok: false,
        code: null,
        stdout: '',
        stderr: 'папка не найдена: ' + wantCwd.slice(0, 200),
        durationMs: 0,
        timedOut: false,
        truncated: false
      });
    }
    cwd = abs;
  }
  if (process.platform !== 'win32') {
    return spawnExec('/bin/sh', ['-lc', cmd], ms, LIMIT, { cwd });
  }
  // Прямой вызов PowerShell: скрипт передаём целиком через EncodedCommand (UTF-16LE),
  // чтобы ни cmd.exe, ни экранирование кавычек бэкслешем его не портили.
  const plan = psCommandPlan(cmd);
  if (plan) {
    const script =
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8;\n' + plan.script;
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    return spawnExec(
      plan.bin === 'pwsh' ? 'pwsh.exe' : 'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      ms,
      LIMIT,
      { winDecode: true, cwd }
    );
  }
  // Кириллица и переносы строк: простую команду запускаем через PowerShell
  // (EncodedCommand), небезопасную — не выполняем и объясняем, как сделать файлом.
  const uni = winUnicodePlan(cmd);
  if (uni && 'error' in uni) {
    return Promise.resolve({
      ok: false,
      code: null,
      stdout: '',
      stderr: uni.error,
      durationMs: 0,
      timedOut: false,
      truncated: false
    });
  }
  if (uni) {
    const script =
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8;\n' + uni.script;
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    return spawnExec(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      ms,
      LIMIT,
      { winDecode: true, cwd }
    );
  }
  // Обычная команда — во временном .cmd: кавычки, \" и кириллица доходят как есть,
  // а chcp 65001 переводит консоль в UTF-8.
  const bat = join(computerDir(), 'cmd-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex') + '.cmd');
  try {
    writeFileSync(bat, '@echo off\r\nchcp 65001>nul\r\n' + cmd + '\r\n', 'utf8');
  } catch (e) {
    return Promise.resolve({
      ok: false,
      code: null,
      stdout: '',
      stderr: 'не удалось создать временный файл команды: ' + String((e as Error)?.message || e),
      durationMs: 0,
      timedOut: false,
      truncated: false
    });
  }
  return spawnExec(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + bat + '"'], ms, LIMIT, {
    winDecode: true,
    verbatim: true,
    cleanup: bat,
    cwd
  });
}

/* ---------------- фоновые процессы терминала ---------------- */

interface BgProc {
  id: string;
  cmd: string;
  cwd: string;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  pid: number | null;
  startedAt: number;
  logs: string[];
  child: ReturnType<typeof spawn> | null;
}

const BG_PROCS = new Map<string, BgProc>();
let bgSeq = 1;
const BG_MAX = 40;
const BG_LOG_MAX = 600;

function stripAnsiText(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
}

function bgPush(rec: BgProc, chunk: Buffer | string, isErr: boolean, winDecode: boolean): void {
  const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
  const text = winDecode ? decodeWinOutput(b) : b.toString('utf8');
  for (const line of stripAnsiText(text).split(/\r?\n/)) {
    const t = line.trimEnd();
    if (!t) continue;
    rec.logs.push((isErr ? '[err] ' : '') + t.slice(0, 400));
  }
  if (rec.logs.length > BG_LOG_MAX) rec.logs.splice(0, rec.logs.length - BG_LOG_MAX);
}

function bgInfo(p: BgProc): Record<string, unknown> {
  return {
    id: p.id,
    cmd: p.cmd.slice(0, 200),
    cwd: p.cwd,
    status: p.status,
    exitCode: p.exitCode,
    pid: p.pid,
    startedAt: p.startedAt,
    lines: p.logs.length
  };
}

function resolveBgCwd(cwdRaw: string): { cwd: string } | { error: string } {
  const wantCwd = String(cwdRaw ?? '').trim();
  if (!wantCwd) return { cwd: homedir() };
  const abs = resolve(wantCwd.replace(/^~(?=$|[\\/])/, homedir()));
  let st: ReturnType<typeof statSync> | null = null;
  try {
    st = statSync(abs);
  } catch {
    st = null;
  }
  if (!st || !st.isDirectory()) return { error: 'папка не найдена: ' + wantCwd.slice(0, 200) };
  return { cwd: abs };
}

function findBgProc(idRaw: string): BgProc | null {
  const id = String(idRaw ?? '').trim();
  if (id) return BG_PROCS.get(id) ?? null;
  const all = [...BG_PROCS.values()];
  return all.length ? all[all.length - 1] : null;
}

/**
 * Запустить команду в фоне (долгий процесс: бот, dev-сервер, watch).
 * Возвращает id — процесс живёт сам по себе, логи копятся в памяти (до 600 строк),
 * пока работает сервер Project Tor; останавливать через bgProcStop.
 */
export interface BgStartResult {
  ok: boolean;
  id?: string;
  pid?: number | null;
  cwd?: string;
  cmd?: string;
  error?: string;
}

export function execShellBackground(cmdRaw: string, cwdRaw?: string): BgStartResult {
  const cmd = String(cmdRaw ?? '').trim();
  if (!cmd) return { ok: false, error: 'пустая команда' };
  if (cmd.length > EXEC_CMD_LIMIT) {
    return { ok: false, error: 'слишком длинная команда (до ' + EXEC_CMD_LIMIT + ' знаков) — большой скрипт запиши файлом и запусти его' };
  }
  const cwdRes = resolveBgCwd(String(cwdRaw ?? ''));
  if ('error' in cwdRes) return { ok: false, error: cwdRes.error };
  const cwd = cwdRes.cwd;
  const win = process.platform === 'win32';
  let child: ReturnType<typeof spawn>;
  try {
    if (win) {
      const bat = join(computerDir(), 'bg-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex') + '.cmd');
      writeFileSync(bat, '@echo off\r\nchcp 65001>nul\r\n' + cmd + '\r\n', 'utf8');
      child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + bat + '"'], {
        cwd,
        env: { ...process.env, ...githubConsoleEnv() },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: true
      });
    } else {
      child = spawn('/bin/sh', ['-lc', cmd], {
        cwd,
        env: { ...process.env, ...githubConsoleEnv() },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true
      });
    }
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e).slice(0, 300) };
  }
  const id = 'bg' + bgSeq++;
  const rec: BgProc = {
    id,
    cmd,
    cwd,
    status: 'running',
    exitCode: null,
    pid: child.pid ?? null,
    startedAt: Date.now(),
    logs: [],
    child
  };
  child.stdout?.on('data', (d: Buffer | string) => bgPush(rec, d, false, win));
  child.stderr?.on('data', (d: Buffer | string) => bgPush(rec, d, true, win));
  child.on('error', (e: Error) => {
    if (rec.status === 'running') rec.status = 'exited';
    bgPush(rec, String(e?.message || e), true, false);
  });
  child.on('close', (code: number | null) => {
    if (rec.status === 'running') {
      rec.status = 'exited';
      rec.exitCode = code ?? null;
    }
  });
  try {
    child.unref();
  } catch {
    /* не критично */
  }
  BG_PROCS.set(id, rec);
  while (BG_PROCS.size > BG_MAX) {
    const first = BG_PROCS.keys().next().value;
    if (first === undefined) break;
    const old = BG_PROCS.get(first);
    if (old && old.status === 'running') break;
    BG_PROCS.delete(first);
  }
  return { ok: true, id, pid: rec.pid, cwd, cmd: cmd.slice(0, 200) };
}

export function bgProcsList(): { ok: true; procs: Record<string, unknown>[] } {
  return { ok: true, procs: [...BG_PROCS.values()].map(bgInfo) };
}

export function bgProcLogs(idRaw: string, linesRaw?: number): Record<string, unknown> {
  const rec = findBgProc(idRaw);
  if (!rec) return { ok: false, error: 'фоновый процесс не найден' + (idRaw ? ': ' + String(idRaw).slice(0, 40) : '') };
  const limit = Math.max(1, Math.min(500, Number(linesRaw) || 120));
  return {
    ok: true,
    id: rec.id,
    status: rec.status,
    exitCode: rec.exitCode,
    cmd: rec.cmd.slice(0, 200),
    cwd: rec.cwd,
    lines: rec.logs.slice(-limit)
  };
}

export function bgProcStop(idRaw: string): Record<string, unknown> {
  const rec = findBgProc(idRaw);
  if (!rec) return { ok: false, error: 'фоновый процесс не найден' + (idRaw ? ': ' + String(idRaw).slice(0, 40) : '') };
  const win = process.platform === 'win32';
  const pid = rec.pid;
  try {
    if (win && pid) {
      // На Windows убиваем всё дерево процесса (cmd.exe → python и т.п.).
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined);
      try {
        rec.child?.kill('SIGTERM');
      } catch {
        /* уже вышел */
      }
    } else if (pid) {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        rec.child?.kill('SIGTERM');
      }
      setTimeout(() => {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          /* уже убит */
        }
      }, 1500).unref?.();
    } else {
      rec.child?.kill('SIGTERM');
    }
  } catch {
    /* уже вышел */
  }
  rec.status = 'stopped';
  return { ok: true, id: rec.id };
}

/* ---------------- маршруты ---------------- */

async function computerGuard(req: any, reply: any): Promise<void> {
  if (!isHostMode()) {
    reply.code(404).send({ error: 'not found' });
    return;
  }
  const ip = clientIp(req);
  if (isLoopbackIp(ip)) {
    if (!isLocalOrigin(req)) {
      reply.code(403).send({ error: 'forbidden', message: 'Управление компьютером доступно только со страниц приложения на этом компьютере' });
      return;
    }
    return;
  }
  // Телефон или другое устройство через туннель — только владелец компьютера со своим токеном.
  const header = String(req.headers.authorization ?? '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload || !isHostUser(payload.uid)) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }
}

/* ---------------- реплеи: сценарии типовых задач ---------------- */

interface ReplayStepOut {
  ok: boolean;
  error?: string;
  note?: string;
  image?: string;
  mime?: string;
  width?: number;
  height?: number;
  screenWidth?: number;
  screenHeight?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, Math.max(0, ms)));
}

/** Один шаг реплея: те же действия, что у computer, плюс ожидание окна. */
async function runReplayStep(step: Record<string, unknown>): Promise<ReplayStepOut> {
  const act = String(step.action ?? '').toLowerCase();
  if (act === 'launch') {
    const args = Array.isArray(step.args) ? (step.args as unknown[]).map((a) => String(a)).slice(0, 20) : [];
    const r = await openApp(String(step.app ?? ''), args, launchTarget);
    return { ok: r.ok, error: r.ok ? undefined : r.error ?? 'не удалось открыть' };
  }
  if (act === 'exec') {
    const r = await execShell(String(step.cmd ?? ''), Number(step.timeoutMs) || undefined);
    const failed = r.timedOut || r.code !== 0;
    const tail = (r.stderr || r.stdout || '')
      .trim()
      .split(/\r?\n/)
      .slice(-2)
      .join(' ')
      .slice(0, 200);
    return {
      ok: !failed,
      error: failed ? (r.timedOut ? 'команда не уложилась во время' : 'код ' + (r.code ?? '—') + (tail ? ': ' + tail : '')) : undefined
    };
  }
  if (act === 'screenshot') {
    const s = await takeShot();
    return s.ok
      ? { ok: true, image: s.image, mime: s.mime, width: s.width, height: s.height, screenWidth: s.screenWidth, screenHeight: s.screenHeight }
      : { ok: false, error: s.error ?? 'снимок не получился' };
  }
  if (act === 'windows') {
    const r = await listWindows();
    if (!r.ok) return { ok: false, error: r.error ?? 'список окон не получен' };
    const names = (r.windows ?? [])
      .slice(0, 8)
      .map((w) => w.title || w.name)
      .filter(Boolean);
    return { ok: true, note: names.join('; ').slice(0, 200) };
  }
  if (act === 'wait') {
    const ms = Math.max(0, Math.min(30000, Number(step.ms) || 0));
    const win = String(step.window ?? '').trim().toLowerCase();
    if (!win) {
      await sleep(ms);
      return { ok: true };
    }
    const limit = ms || 10000;
    const deadline = Date.now() + limit;
    for (;;) {
      const r = await listWindows();
      const hit = (r.windows ?? []).some(
        (w) => String(w.title ?? '').toLowerCase().includes(win) || String(w.name ?? '').toLowerCase().includes(win)
      );
      if (hit) return { ok: true, note: 'окно «' + String(step.window) + '» появилось' };
      if (Date.now() >= deadline) {
        return { ok: false, error: 'окно «' + String(step.window) + '» не появилось за ' + Math.round(limit / 1000) + ' с' };
      }
      await sleep(350);
    }
  }
  if (act === 'input') {
    const r = await sendInput(step);
    return { ok: r.ok, error: r.error };
  }
  if (act === 'type' || act === 'key' || act === 'click' || act === 'rightclick' || act === 'doubleclick' || act === 'move' || act === 'scroll') {
    const stepIn: Record<string, unknown> = { ...step };
    if (act === 'rightclick') {
      stepIn.action = 'click';
      stepIn.button = 'right';
    } else if (act === 'doubleclick') {
      stepIn.action = 'click';
      stepIn.double = true;
    }
    const r = await sendInput({ steps: [stepIn] });
    return { ok: r.ok, error: r.error };
  }
  return { ok: false, error: 'неизвестное действие шага: ' + act };
}

export function registerComputer(app: any): void {
  if (!isHostMode()) return;

  app.get('/api/computer/status', { preHandler: computerGuard }, async () => {
    const plat = process.platform;
    const screenshot = plat === 'win32' || plat === 'darwin' ? true : !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
    return {
      ok: true,
      platform: plat,
      caps: {
        screenshot,
        input: plat === 'win32' || plat === 'darwin' ? true : await hasBin('xdotool'),
        launch: true,
        apps: true,
        exec: true,
        isolatedBrowser: !!isoCaps().browser,
        isolatedWindows: isoCaps().windowsBg
      }
    };
  });

  app.get('/api/computer/apps', { preHandler: computerGuard }, async (req: any) => {
    const q = String(req.query?.q ?? req.query?.query ?? '');
    const limit = Number(req.query?.limit) || 30;
    return { ok: true, apps: await findApps(q, limit) };
  });

  /* ---- Реплеи: сохранённые сценарии типовых задач компьютера ---- */

  app.get('/api/replays', { preHandler: computerGuard }, async () => ({ ok: true, replays: listReplays() }));

  app.get('/api/replays/:id', { preHandler: computerGuard }, async (req: any, reply: any) => {
    const key = String(req.params?.id ?? '');
    const replay = getReplay(key) ?? findReplayByName(key);
    if (!replay) return reply.code(404).send({ ok: false, error: 'Реплей не найден' });
    return { ok: true, replay };
  });

  app.post('/api/replays', { preHandler: computerGuard }, async (req: any, reply: any) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const r = saveReplay({
      id: b.id ? String(b.id) : undefined,
      name: b.name ? String(b.name) : undefined,
      goal: b.goal ? String(b.goal) : undefined,
      steps: b.steps
    });
    if (!r.ok) return reply.code(400).send({ ok: false, error: r.error });
    return { ok: true, replay: r.replay };
  });

  app.delete('/api/replays/:id', { preHandler: computerGuard }, async (req: any, reply: any) => {
    const r = deleteReplay(String(req.params?.id ?? ''));
    if (!r.ok) return reply.code(404).send({ ok: false, error: r.error });
    return { ok: true };
  });

  app.post('/api/replays/:id/run', { preHandler: computerGuard }, async (req: any, reply: any) => {
    const key = String(req.params?.id ?? '');
    const replay = getReplay(key) ?? findReplayByName(key);
    if (!replay) return reply.code(404).send({ ok: false, error: 'Реплей не найден' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const withShot = body.withShot !== false;
    const started = Date.now();
    const results: Record<string, unknown>[] = [];
    let failedAt = 0;
    let shot: { image?: string; mime?: string; width?: number; height?: number; screenWidth?: number; screenHeight?: number } | null = null;
    for (let i = 0; i < replay.steps.length; i++) {
      const st = replay.steps[i];
      const t0 = Date.now();
      let r: ReplayStepOut;
      try {
        r = await runReplayStep(st);
      } catch (e) {
        r = { ok: false, error: String((e as Error)?.message || e).slice(0, 200) };
      }
      const info: Record<string, unknown> = { n: i + 1, action: st.action, ok: r.ok, ms: Date.now() - t0 };
      if (st.action === 'launch' && st.app) info.app = st.app;
      if (st.action === 'exec' && st.cmd) info.cmd = String(st.cmd).slice(0, 90);
      if (st.action === 'wait') {
        if (st.window) info.window = st.window;
        else info.ms = st.ms ?? 1000;
      }
      if (r.error) info.error = String(r.error).slice(0, 240);
      if (r.note) info.note = String(r.note).slice(0, 160);
      results.push(info);
      if (st.action === 'screenshot' && r.ok && r.image) {
        shot = { image: r.image, mime: r.mime, width: r.width, height: r.height, screenWidth: r.screenWidth, screenHeight: r.screenHeight };
      }
      if (!r.ok) {
        failedAt = i + 1;
        break;
      }
      if (Date.now() - started > 120000) {
        failedAt = i + 1;
        results[results.length - 1] = { ...results[results.length - 1], ok: false, error: 'реплей идёт дольше 120 с — остановлен' };
        break;
      }
    }
    // Финальный снимок экрана — по нему нейросеть сверяет результат с целью реплея.
    if (withShot && !shot) {
      try {
        const s = await takeShot();
        if (s.ok && s.image) {
          shot = { image: s.image, mime: s.mime, width: s.width, height: s.height, screenWidth: s.screenWidth, screenHeight: s.screenHeight };
        } else {
          results.push({ n: results.length + 1, action: 'screenshot', ok: false, ms: 0, error: 'итоговый снимок экрана недоступен' });
        }
      } catch (e) {
        results.push({ n: results.length + 1, action: 'screenshot', ok: false, ms: 0, error: String((e as Error)?.message || e).slice(0, 160) });
      }
    }
    const ok = failedAt === 0;
    recordReplayRun(replay.id, ok);
    return {
      ok,
      replay: {
        id: replay.id,
        name: replay.name,
        ...(replay.goal ? { goal: replay.goal } : {}),
        stepsCount: replay.steps.length
      },
      steps: results,
      ...(failedAt ? { failedAt } : {}),
      durationMs: Date.now() - started,
      ...(shot ?? {})
    };
  });

  app.post('/api/computer/action', { preHandler: computerGuard }, async (req: any, reply: any) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = String(body.action ?? '').toLowerCase();
    try {
      if (action.startsWith('iso_')) return await isoAction(body);
      if (action === 'screenshot') return await takeShot();
      if (action === 'input') return await sendInput(body);
      if (action === 'launch') {
        const args = Array.isArray(body.args) ? (body.args as unknown[]).map((a) => String(a)).slice(0, 20) : [];
        const app = String(body.app ?? body.target ?? body.query ?? '');
        return await openApp(app, args, launchTarget, { dry: body.dry === true || body.dry === 1 || body.dry === '1' });
      }
      if (action === 'apps') {
        const q = String(body.q ?? body.query ?? body.app ?? '');
        const limit = Number(body.limit) || 30;
        return { ok: true, apps: await findApps(q, limit) };
      }
      if (action === 'windows') return await listWindows();
      if (action === 'exec') {
        const bg = body.background === true || body.background === 1 || body.background === '1' || body.background === 'true' || body.detach === true || body.bg === true;
        if (bg) return execShellBackground(String(body.cmd ?? ''), body.cwd ? String(body.cwd) : undefined);
        return await execShell(String(body.cmd ?? ''), Number(body.timeoutMs) || undefined, body.cwd ? String(body.cwd) : undefined);
      }
      if (action === 'procs' || action === 'proc_list') return bgProcsList();
      if (action === 'proc_logs') return bgProcLogs(String(body.id ?? ''), Number(body.lines) || undefined);
      if (action === 'proc_stop') return bgProcStop(String(body.id ?? ''));
      return reply.code(400).send({ ok: false, error: 'неизвестное действие: ' + action });
    } catch (e) {
      return reply.code(500).send({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
    }
  });
}
