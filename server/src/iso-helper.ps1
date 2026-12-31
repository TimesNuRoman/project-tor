$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class TorIsoWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
}
"@ -ReferencedAssemblies System.Drawing

$raw = $env:TOR_ISO_ARG
if (-not $raw) { Write-Output '{"ok":false,"error":"no args"}'; exit 0 }
$arg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($raw)) | ConvertFrom-Json
function Out-Json($obj) { Write-Output ($obj | ConvertTo-Json -Depth 8 -Compress) }
function Find-El($hwnd, $index) {
  $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$hwnd)
  if ($root -eq $null) { return $null }
  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  if ($index -lt 0 -or $index -ge $all.Count) { return $null }
  return $all.Item($index)
}
$op = [string]$arg.op

if ($op -eq 'windows') {
  $out = @()
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($w in $wins) {
    try {
      $h = [long]$w.Current.NativeWindowHandle
      if ($h -eq 0) { continue }
      $r = New-Object 'TorIsoWin+RECT'
      [void][TorIsoWin]::GetWindowRect([IntPtr]$h, [ref]$r)
      $ww = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
      if ($ww -le 0 -or $hh -le 0) { continue }
      $sb = New-Object System.Text.StringBuilder 256
      [void][TorIsoWin]::GetClassName([IntPtr]$h, $sb, 256)
      $out += @{ hwnd = $h; title = [string]$w.Current.Name; pid = [int]$w.Current.ProcessId; cls = $sb.ToString(); x = $r.Left; y = $r.Top; w = $ww; h = $hh; visible = [bool][TorIsoWin]::IsWindowVisible([IntPtr]$h) }
    } catch {}
  }
  Out-Json @{ ok = $true; windows = $out }
  exit 0
}

if ($op -eq 'tree') {
  $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$arg.hwnd)
  if ($root -eq $null) { Out-Json @{ ok = $false; error = 'окно не найдено' }; exit 0 }
  $max = 300; if ($arg.max) { $max = [int]$arg.max }
  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $out = @(); $idx = 0
  foreach ($el in $all) {
    if ($idx -ge $max) { break }
    try {
      $rect = $el.Current.BoundingRectangle
      $ex = 0; $ey = 0; $ew = 0; $eh = 0
      if (-not [double]::IsInfinity($rect.X) -and -not [double]::IsNaN($rect.X)) { $ex = [int]$rect.X; $ey = [int]$rect.Y; $ew = [int]$rect.Width; $eh = [int]$rect.Height }
      $pats = @()
      foreach ($pt in @([System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.ValuePattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern, [System.Windows.Automation.SelectionItemPattern]::Pattern, [System.Windows.Automation.ExpandCollapsePattern]::Pattern, [System.Windows.Automation.ScrollPattern]::Pattern)) {
        $ob = $null
        if ($el.TryGetCurrentPattern($pt, [ref]$ob)) {
          $nmPat = $pt.ProgrammaticName
          $nmPat = $nmPat.Replace('PatternIdentifiers.', '').Replace('Pattern', '')
          $pats += $nmPat
        }
      }
      $nm = [string]$el.Current.Name
      if ($nm.Length -gt 120) { $nm = $nm.Substring(0, 120) }
      $ct = $el.Current.ControlType.ProgrammaticName.Replace('ControlType.', '')
      $out += @{ i = $idx; type = $ct; name = $nm; id = [string]$el.Current.AutomationId; enabled = [bool]$el.Current.IsEnabled; off = [bool]$el.Current.IsOffscreen; x = $ex; y = $ey; w = $ew; h = $eh; pat = $pats }
    } catch {}
    $idx++
  }
  Out-Json @{ ok = $true; count = $idx; elements = $out }
  exit 0
}

if ($op -eq 'invoke') {
  $el = Find-El $arg.hwnd ([int]$arg.index)
  if ($el -eq $null) { Out-Json @{ ok = $false; error = 'элемент не найден' }; exit 0 }
  $ob = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$ob)) { $ob.Invoke(); Out-Json @{ ok = $true; how = 'invoke' }; exit 0 }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$ob)) { $ob.Toggle(); Out-Json @{ ok = $true; how = 'toggle' }; exit 0 }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$ob)) { $ob.Select(); Out-Json @{ ok = $true; how = 'select' }; exit 0 }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$ob)) { $ob.Expand(); Out-Json @{ ok = $true; how = 'expand' }; exit 0 }
  Out-Json @{ ok = $false; error = 'у элемента нет действия вызова (Invoke/Toggle/Select/Expand)' }
  exit 0
}

if ($op -eq 'set') {
  $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$arg.textB64))
  $el = Find-El $arg.hwnd ([int]$arg.index)
  if ($el -eq $null) { Out-Json @{ ok = $false; error = 'элемент не найден' }; exit 0 }
  $ob = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$ob)) { $ob.SetValue($text); Out-Json @{ ok = $true; how = 'value' }; exit 0 }
  Out-Json @{ ok = $false; error = 'у элемента нет поля значения (ValuePattern)' }
  exit 0
}

if ($op -eq 'click') {
  $h = [IntPtr][long]$arg.hwnd; $cx = [int]$arg.x; $cy = [int]$arg.y
  $lp = [IntPtr](($cy -shl 16) -bor ($cx -band 0xFFFF))
  [void][TorIsoWin]::PostMessage($h, 0x0200, [IntPtr]::Zero, $lp); Start-Sleep -Milliseconds 30
  [void][TorIsoWin]::PostMessage($h, 0x0201, [IntPtr]1, $lp); Start-Sleep -Milliseconds 50
  [void][TorIsoWin]::PostMessage($h, 0x0202, [IntPtr]::Zero, $lp)
  Out-Json @{ ok = $true }
  exit 0
}

if ($op -eq 'shot') {
  $h = [IntPtr][long]$arg.hwnd; $file = [string]$arg.file; $maxW = 1200; if ($arg.maxW) { $maxW = [int]$arg.maxW }
  $r = New-Object 'TorIsoWin+RECT'; [void][TorIsoWin]::GetWindowRect($h, [ref]$r)
  $ww = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
  if ($ww -le 0 -or $hh -le 0) { Out-Json @{ ok = $false; error = 'у окна нет размера' }; exit 0 }
  $bmp = New-Object System.Drawing.Bitmap($ww, $hh)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  $ok = [TorIsoWin]::PrintWindow($h, $hdc, 2)
  if (-not $ok) { $ok = [TorIsoWin]::PrintWindow($h, $hdc, 0) }
  $g.ReleaseHdc($hdc); $g.Dispose()
  if ($maxW -gt 0 -and $ww -gt $maxW) {
    $nh = [int]($hh * $maxW / $ww)
    $small = New-Object System.Drawing.Bitmap($maxW, $nh)
    $sg = [System.Drawing.Graphics]::FromImage($small)
    $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $sg.DrawImage($bmp, 0, 0, $maxW, $nh); $sg.Dispose(); $bmp.Dispose(); $bmp = $small; $ww = $maxW; $hh = $nh
  }
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]70)
  $bmp.Save($file, $codec, $ep); $bmp.Dispose()
  Out-Json @{ ok = [bool]$ok; width = $ww; height = $hh }
  exit 0
}

if ($op -eq 'launch') {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = [string]$arg.path
  if ($arg.args) { $psi.Arguments = [string]$arg.args }
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Minimized
  $psi.UseShellExecute = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  Out-Json @{ ok = $true; pid = $p.Id }
  exit 0
}

Out-Json @{ ok = $false; error = ('неизвестная операция: ' + $op) }
