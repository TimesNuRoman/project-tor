/**
 * Обновление приложения: проверка файла обновлений на сайте и установка
 * новой версии на компьютере (скачать установщик, проверить sha256, отдать путь окну).
 */
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  APP_VERSION,
  UPDATE_MANIFEST_URL,
  parseUpdateManifest,
  type UpdateManifest
} from '@panel/core';
import { download, type Progress } from './localModel.js';

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

/** Папка, куда скачивается установщик обновления. */
export function updatesDir(): string {
  return join(dataRoot(), 'updates');
}

/** Откуда брать файл обновлений (можно подменить для проверок). */
export function manifestUrl(): string {
  return process.env.PANEL_UPDATE_URL ?? UPDATE_MANIFEST_URL;
}

/** Скачивает и разбирает update.json. */
export async function fetchUpdateManifest(): Promise<UpdateManifest> {
  let res: Response;
  try {
    res = await fetch(manifestUrl(), {
      headers: { 'user-agent': 'Panel/0.1 (+https://panel-editor.space.mcode.io)' },
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw new Error('Не удалось связаться с сервером обновлений — проверь интернет и повтори');
  }
  if (!res.ok) throw new Error('Сервер обновлений ответил ошибкой ' + res.status);
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Сервер обновлений вернул не JSON — попробуй позже');
  }
  return parseUpdateManifest(json);
}

/** Сведения о среде: версия, платформа, можно ли ставить обновление сами. */
export function updateEnv(): {
  version: string;
  platform: string;
  arch: string;
  canInstall: boolean;
  desktop: boolean;
} {
  return {
    version: APP_VERSION,
    platform: process.platform,
    arch: process.arch,
    canInstall: process.platform === 'win32',
    desktop: true
  };
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((res, rej) => {
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => res());
    stream.on('error', rej);
  });
  return hash.digest('hex');
}

/** Фоновая задача установки обновления. */
export interface UpdateJob {
  id: string;
  kind: 'update';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
  /** Готовый установщик: путь на диске (после проверки sha256). */
  installerPath?: string;
  /** Версия, которую ставим. */
  version?: string;
  build?: string;
}

const jobs = new Map<string, UpdateJob>();
let seq = 0;

/** Задача обновления по id. */
export function getUpdateJob(id: string): UpdateJob | undefined {
  return jobs.get(id);
}

/** Скачивает установщик по файлу обновлений и проверяет контрольную сумму. */
export async function installUpdate(job: UpdateJob, manifest: UpdateManifest): Promise<void> {
  const ins = manifest.installer;
  if (!ins) throw new Error('В файле обновлений нет ссылки на установщик');
  if (process.platform !== 'win32') {
    throw new Error('Автоматическая установка пока только для Windows — скачай установщик вручную');
  }
  mkdirSync(updatesDir(), { recursive: true });
  const safe = basename(ins.name || 'project-tor-setup.exe').replace(/[^\w.\-]+/g, '_');
  const name = /\.exe$/i.test(safe) ? safe : safe + '.exe';
  const target = join(updatesDir(), name);
  try {
    await download(ins.url, target, (p: Progress) => {
      job.received = p.received;
      job.total = p.total;
    });
  } catch (err) {
    throw new Error('Не удалось скачать установщик: ' + ((err as Error)?.message ?? 'ошибка сети'));
  }
  if (ins.sha256) {
    const sum = await sha256File(target);
    if (sum !== ins.sha256.toLowerCase()) {
      rmSync(target, { force: true });
      throw new Error('Установщик не прошёл проверку контрольной суммы — попробуй ещё раз');
    }
  }
  job.installerPath = target;
  job.version = manifest.version;
  job.build = manifest.build;
}

/** Запускает загрузку установщика в фоне. */
export function startUpdateInstallJob(): UpdateJob {
  const job: UpdateJob = {
    id: 'upd_' + ++seq + '_' + Date.now().toString(36),
    kind: 'update',
    label: 'Обновление Project Tor',
    received: 0,
    total: 0,
    state: 'running'
  };
  jobs.set(job.id, job);
  void (async () => {
    try {
      const manifest = await fetchUpdateManifest();
      await installUpdate(job, manifest);
      job.state = 'done';
    } catch (err) {
      job.state = 'error';
      job.error = (err as Error)?.message ?? 'ошибка';
    }
  })();
  return job;
}
