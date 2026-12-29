/**
 * Кладёт бинарник Node рядом с приложением под именем, которое ждёт Tauri:
 * src-tauri/binaries/panel-server-<target-triple>[.exe].
 * Для своей ОС берём текущий node, для чужой — качаем официальный с nodejs.org.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../src-tauri/binaries');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function hostTriple() {
  try {
    const out = execFileSync('rustc', ['-vV'], { encoding: 'utf8' });
    const host = out.split('\n').find((l) => l.startsWith('host:'));
    if (host) return host.slice(6).trim();
  } catch {
    /* rustc ещё не установлен — угадываем по платформе */
  }
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'i686' : 'x86_64';
  if (process.platform === 'win32') return arch + '-pc-windows-msvc';
  if (process.platform === 'darwin') return arch + '-apple-darwin';
  return arch + '-unknown-linux-gnu';
}

const target = arg('--target') ?? hostTriple();
const isWin = target.includes('windows');
const out = resolve(outDir, 'panel-server-' + target + (isWin ? '.exe' : ''));
mkdirSync(outDir, { recursive: true });

if (target === hostTriple()) {
  copyFileSync(process.execPath, out);
  chmodSync(out, 0o755);
  console.log('sidecar: текущий node →', out);
} else {
  const platform = isWin ? 'win' : target.includes('apple') ? 'darwin' : 'linux';
  const arch = target.startsWith('aarch64') ? 'arm64' : target.startsWith('i686') ? 'x86' : 'x64';
  const version = process.versions.node;
  const base = 'https://nodejs.org/dist/v' + version;
  const tmp = resolve(outDir, '.tmp-' + target);
  mkdirSync(tmp, { recursive: true });
  if (isWin) {
    const res = await fetch(base + '/win-' + arch + '/node.exe');
    if (!res.ok) throw new Error('не удалось скачать node.exe: ' + res.status);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  } else {
    const url = base + '/node-v' + version + '-' + platform + '-' + arch + '.tar.gz';
    const res = await fetch(url);
    if (!res.ok) throw new Error('не удалось скачать node: ' + res.status);
    const tgz = resolve(tmp, 'node.tar.gz');
    writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
    execFileSync('tar', ['-xzf', tgz, '-C', tmp]);
    copyFileSync(resolve(tmp, 'node-v' + version + '-' + platform + '-' + arch, 'bin', 'node'), out);
    chmodSync(out, 0o755);
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log('sidecar: node ' + version + ' для ' + target + ' →', out);
}
