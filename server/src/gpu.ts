/**
 * Поиск видеокарты на машине: nvidia-smi, WMI (Windows), lspci/sysfs (Linux),
 * Apple Silicon (macOS). Результат кэшируется на полминуты.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import {
  defaultGpuName,
  gpuVendorFromPciId,
  parseLspciGpu,
  parseNvidiaSmi,
  parseWmiGpu,
  type GpuInfo
} from '@panel/core';

function runText(cmd: string, args: string[], timeoutMs = 5000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      resolve(err ? null : String(stdout ?? ''));
    });
  });
}

let cache: { at: number; gpu: GpuInfo | null } | null = null;

/** Сбросить кэш (например, после установки драйвера или для теста). */
export function clearGpuCache(): void {
  cache = null;
}

/** Видеокарта машины или null, если не нашли. */
export async function detectGpu(force = false): Promise<GpuInfo | null> {
  if (!force && cache && Date.now() - cache.at < 30000) return cache.gpu;
  const gpu = await probeGpu();
  cache = { at: Date.now(), gpu };
  return gpu;
}

async function probeGpu(): Promise<GpuInfo | null> {
  const plat = process.platform;
  if (plat === 'darwin') {
    return { vendor: 'apple', name: process.arch === 'arm64' ? 'Apple Silicon (Metal)' : 'Intel Mac (Metal)' };
  }
  // NVIDIA: nvidia-smi знает и точную память, и версию драйвера
  const smi = await runText('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']);
  const nv = smi ? parseNvidiaSmi(smi) : null;
  if (nv) return nv;
  if (plat === 'win32') {
    const ps = await runText('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress'
    ]);
    const w = ps ? parseWmiGpu(ps) : null;
    if (w) return w;
    return null;
  }
  // Linux: lspci -nn, затем /sys/class/drm
  const pci = await runText('lspci', ['-nn']);
  const l = pci ? parseLspciGpu(pci) : null;
  if (l) return l;
  return linuxSysfsGpu();
}

function linuxSysfsGpu(): GpuInfo | null {
  try {
    const base = '/sys/class/drm';
    for (const name of readdirSync(base)) {
      if (!/^card\d+$/.test(name)) continue;
      const dev = base + '/' + name + '/device';
      let raw = '';
      try {
        raw = readFileSync(dev + '/vendor', 'utf8').trim();
      } catch {
        continue;
      }
      const vendor = gpuVendorFromPciId(raw);
      if (vendor === 'unknown') continue;
      let vramBytes: number | undefined;
      try {
        const v = Number(readFileSync(dev + '/mem_info_vram_total', 'utf8').trim());
        if (Number.isFinite(v) && v > 0) vramBytes = v;
      } catch {
        /* встроенная видеокарта — без своей памяти */
      }
      const info: GpuInfo = { vendor, name: defaultGpuName(vendor) };
      if (vramBytes) info.vramBytes = vramBytes;
      return info;
    }
  } catch {
    /* не Linux или sysfs недоступен */
  }
  return null;
}
