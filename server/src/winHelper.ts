/**
 * Нативный помощник для Windows: снимок экрана, мышь/клавиатура и список окон
 * без PowerShell и .NET-скриптов. Исходник на C# компилируется один раз
 * системным компилятором .NET Framework (csc.exe, есть в Windows 10/11) и
 * кладётся рядом в data/computer/torwin.exe. Все аргументы — только ASCII
 * (текст передаётся base64), ответ — UTF-8.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const WIN_HELPER_CS = [
  'using System;',
  'using System.Diagnostics;',
  'using System.Drawing;',
  'using System.Drawing.Imaging;',
  'using System.Runtime.InteropServices;',
  'using System.Text;',
  'using System.Threading;',
  'static class TorWin {',
  '  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();',
  '  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
  '  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);',
  '  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);',
  '  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }',
  '  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }',
  '  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }',
  '  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }',
  '  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);',
  '  static int Shot(string file, int maxW) {',
  '    try { SetProcessDPIAware(); } catch { }',
  '    Rectangle vs = System.Windows.Forms.SystemInformation.VirtualScreen;',
  '    int sw = vs.Width, sh = vs.Height;',
  '    if (sw <= 0 || sh <= 0) { Console.Error.WriteLine("рабочий стол не найден (нет активной сессии)"); return 2; }',
  '    int nw = sw, nh = sh;',
  '    if (maxW > 0 && sw > maxW) { nh = (int)Math.Round((double)sh * maxW / sw); nw = maxW; }',
  '    using (Bitmap full = new Bitmap(sw, sh, PixelFormat.Format24bppRgb)) {',
  '      using (Graphics g = Graphics.FromImage(full)) { g.CopyFromScreen(vs.Left, vs.Top, 0, 0, new Size(sw, sh)); }',
  '      Bitmap outBmp = full;',
  '      if (nw != sw) {',
  '        outBmp = new Bitmap(nw, nh, PixelFormat.Format24bppRgb);',
  '        using (Graphics og = Graphics.FromImage(outBmp)) {',
  '          og.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;',
  '          og.DrawImage(full, 0, 0, nw, nh);',
  '        }',
  '      }',
  '      try {',
  '        ImageCodecInfo codec = null;',
  '        foreach (ImageCodecInfo ci in ImageCodecInfo.GetImageEncoders()) { if (ci.MimeType == "image/jpeg") { codec = ci; break; } }',
  '        EncoderParameters ep = new EncoderParameters(1);',
  '        ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 62L);',
  '        outBmp.Save(file, codec, ep);',
  '      } finally {',
  '        if (outBmp != full) outBmp.Dispose();',
  '      }',
  '    }',
  '    Console.WriteLine(sw + " " + sh + " " + nw + " " + nh);',
  '    return 0;',
  '  }',
  '  static void Key(ushort vk, bool down) { keybd_event((byte)vk, 0, down ? 0u : 2u, UIntPtr.Zero); }',
  '  static void TypeText(string s) {',
  '    foreach (char ch in s) {',
  '      if (ch == (char)13) continue;',
  '      if (ch == (char)10 || ch == (char)9) {',
  '        ushort vk = ch == (char)10 ? (ushort)13 : (ushort)9;',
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
  '  static int Input(string[] a, int start) {',
  '    int i = start;',
  '    while (i < a.Length) {',
  '      string op = a[i++];',
  '      if (op == "move") {',
  '        int x = int.Parse(a[i++]); int y = int.Parse(a[i++]);',
  '        SetCursorPos(x, y); Thread.Sleep(40);',
  '      } else if (op == "click") {',
  '        int x = int.Parse(a[i++]); int y = int.Parse(a[i++]);',
  '        string btn = a[i++]; string dbl = a[i++];',
  '        if (x > -100000 && y > -100000) { SetCursorPos(x, y); Thread.Sleep(90); }',
  '        uint down = btn == "right" ? 8u : (btn == "middle" ? 32u : 2u);',
  '        mouse_event(down, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(45); mouse_event(down * 2, 0, 0, 0, UIntPtr.Zero);',
  '        if (dbl == "1") { Thread.Sleep(90); mouse_event(down, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(45); mouse_event(down * 2, 0, 0, 0, UIntPtr.Zero); }',
  '        Thread.Sleep(120);',
  '      } else if (op == "scroll") {',
  '        int up = int.Parse(a[i++]); int n = int.Parse(a[i++]);',
  '        mouse_event(2048u, 0, 0, up == 1 ? n * 120 : -n * 120, UIntPtr.Zero);',
  '        Thread.Sleep(120);',
  '      } else if (op == "type") {',
  '        string b64 = a[i++];',
  '        TypeText(Encoding.UTF8.GetString(Convert.FromBase64String(b64)));',
  '        Thread.Sleep(80);',
  '      } else if (op == "keydown") {',
  '        Key((ushort)int.Parse(a[i++]), true); Thread.Sleep(35);',
  '      } else if (op == "keyup") {',
  '        Key((ushort)int.Parse(a[i++]), false); Thread.Sleep(35);',
  '      } else if (op == "sleep") {',
  '        Thread.Sleep(int.Parse(a[i++]));',
  '      } else {',
  '        Console.Error.WriteLine("неизвестное действие: " + op); return 2;',
  '      }',
  '    }',
  '    Console.WriteLine("ok");',
  '    return 0;',
  '  }',
  '  static int Windows() {',
  '    Process[] ps = Process.GetProcesses();',
  '    Array.Sort(ps, delegate(Process x, Process y) { return string.Compare(x.MainWindowTitle, y.MainWindowTitle, StringComparison.CurrentCulture); });',
  '    foreach (Process p in ps) {',
  '      try {',
  '        string title = p.MainWindowTitle;',
  '        if (string.IsNullOrEmpty(title)) continue;',
  '        Console.WriteLine(p.Id + "\\t" + p.ProcessName + "\\t" + title.Replace("\\t", " ").Replace("\\r", " ").Replace("\\n", " "));',
  '      } catch { }',
  '    }',
  '    return 0;',
  '  }',
  '  static int Main(string[] args) {',
  '    try { Console.OutputEncoding = Encoding.UTF8; } catch { }',
  '    try {',
  '      if (args.Length < 1) { Console.Error.WriteLine("нет команды"); return 2; }',
  '      if (args[0] == "shot") return Shot(args[1], args.Length > 2 ? int.Parse(args[2]) : 1920);',
  '      if (args[0] == "input") return Input(args, 1);',
  '      if (args[0] == "windows") return Windows();',
  '      Console.Error.WriteLine("неизвестная команда: " + args[0]);',
  '      return 2;',
  '    } catch (Exception e) {',
  '      Console.Error.WriteLine(e.Message);',
  '      return 1;',
  '    }',
  '  }',
  '}'
].join('\n');

let cachedExe: string | null = null;
let failedAt = 0;
let building: Promise<string | null> | null = null;

function runBuild(bin: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; out: string }> {
  return new Promise((res) => {
    try {
      execFile(bin, args, { cwd, timeout: timeoutMs, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code?: number }).code as number) : null) : 0;
        res({ code, out: String(stdout ?? '') + String(stderr ?? '') });
      });
    } catch (e) {
      res({ code: null, out: String((e as Error)?.message || e) });
    }
  });
}

/** Компилятор C# из .NET Framework (есть в Windows 10/11) — без PowerShell. */
export function findCsc(): string | null {
  const windir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const dirs = ['Microsoft.NET\\Framework64\\v4.0.30319', 'Microsoft.NET\\Framework\\v4.0.30319'];
  for (const rel of dirs) {
    const p = join(windir, rel, 'csc.exe');
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Собирает (один раз) и возвращает путь к torwin.exe. null — собрать не вышло
 * (нет csc.exe, ошибка компиляции): тогда вызывающий код идёт запасным путём.
 */
export function ensureWinHelper(dir: string): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (cachedExe && existsSync(cachedExe)) return Promise.resolve(cachedExe);
  if (Date.now() - failedAt < 60000) return Promise.resolve(null);
  if (building) return building;
  building = (async (): Promise<string | null> => {
    try {
      mkdirSync(dir, { recursive: true });
      const csc = findCsc();
      if (!csc) {
        failedAt = Date.now();
        return null;
      }
      const fw = dirname(csc);
      const csPath = join(dir, 'torwin.cs');
      const exePath = join(dir, 'torwin.exe');
      const verPath = join(dir, 'torwin.ver');
      const hash = createHash('sha1').update(WIN_HELPER_CS).digest('hex').slice(0, 16);
      const fresh = existsSync(exePath) && existsSync(verPath) && readFileSync(verPath, 'utf8').trim() === hash;
      if (!fresh) {
        writeFileSync(csPath, WIN_HELPER_CS, 'utf8');
        const r = await runBuild(
          csc,
          [
            '/nologo',
            '/target:exe',
            '/optimize+',
            '/out:' + exePath,
            '/r:' + join(fw, 'System.Drawing.dll'),
            '/r:' + join(fw, 'System.Windows.Forms.dll'),
            csPath
          ],
          dir,
          45000
        );
        if (r.code !== 0 || !existsSync(exePath)) {
          failedAt = Date.now();
          return null;
        }
        writeFileSync(verPath, hash, 'utf8');
      }
      cachedExe = exePath;
      return exePath;
    } catch {
      failedAt = Date.now();
      return null;
    }
  })();
  const p = building;
  void p.finally(() => {
    if (building === p) building = null;
  });
  return p;
}
