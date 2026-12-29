/**
 * Инструмент агента «drive» — облачный диск пользователя (Яндекс.Диск,
 * Google Drive, Dropbox, OneDrive, WebDAV): список файлов, папки, скачивание,
 * загрузка, удаление и перемещение. Доступы хранит только личный сервер.
 */
import type { ToolSchema } from '@panel/core';
import { DRIVE_NEED_SETUP, driveRun, driveStatus, type DriveStatus } from './drive';

export const DRIVE_TOOL_SCHEMA: ToolSchema = {
  name: 'drive',
  description:
    'Облачный диск пользователя (Интеграции → Облачный диск: Яндекс.Диск, Google Drive, Dropbox, OneDrive, WebDAV). ' +
    'action: status|test|providers|list|download|upload|mkdir|delete|move. ' +
    'path — путь от корня с «/»: list — path (папка, по умолчанию /), download — path (файл); ' +
    'upload — path (папка), name, text (текст) или data (base64), mime; mkdir — path; delete — path; ' +
    'move — from (или path) и to (полный путь) или name (новое имя). download возвращает текст текстовых файлов.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | test | providers | list | download | upload | mkdir | delete | move' },
      path: { type: 'string', description: 'Путь на диске от корня: /, /документы, /документы/файл.txt' },
      name: { type: 'string', description: 'Имя файла для upload или новое имя для move' },
      text: { type: 'string', description: 'Текстовое содержимое файла для upload' },
      data: { type: 'string', description: 'Содержимое файла в base64 для upload (двоичные файлы)' },
      mime: { type: 'string', description: 'Тип файла для upload, например text/plain или image/png' },
      from: { type: 'string', description: 'Откуда переместить (move); можно передать path' },
      to: { type: 'string', description: 'Куда переместить: полный путь на диске (move)' }
    },
    required: ['action']
  }
};

export interface DriveOut {
  summary: string;
}

const MAX_OUT = 6500;

function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function humanBytes(n: number): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  return (v / 1024 / 1024).toFixed(2) + ' МБ';
}
function fmtStatus(st: DriveStatus): string {
  if (!st?.configured) return DRIVE_NEED_SETUP;
  const usage = st.used !== undefined ? ' · занято ' + humanBytes(st.used) + (st.total ? ' из ' + humanBytes(st.total) : '') : '';
  return (
    'Облачный диск подключён: ' + st.providerLabel + (st.account ? ' (' + st.account + ')' : '') + usage + '.\n' +
    'Доступно: list — файлы и папки; download — скачать и прочитать; upload — загрузить; mkdir — создать папку; delete — удалить; move — переименовать или переместить.'
  );
}

function failOf(r: Record<string, unknown>): DriveOut {
  const err = String(r.error ?? '');
  if (/не подключён/i.test(err)) return { summary: DRIVE_NEED_SETUP };
  return { summary: 'Облачный диск: ' + (err || 'действие не выполнено') };
}

function fmtResult(action: string, r: Record<string, unknown>): DriveOut {
  if (!r.ok) return failOf(r);
  if (action === 'test') {
    return {
      summary:
        'Облачный диск на связи: ' + String(r.providerLabel ?? r.provider ?? '') +
        (r.account ? ' (' + String(r.account) + ')' : '') +
        (r.used !== undefined ? ' · занято ' + humanBytes(Number(r.used)) + (r.total ? ' из ' + humanBytes(Number(r.total)) : '') : '') + '.'
    };
  }
  if (action === 'providers') {
    const list = Array.isArray(r.providers) ? (r.providers as Record<string, unknown>[]) : [];
    return { summary: 'Доступные облачные диски: ' + list.map((p) => String(p.label ?? p.id ?? '')).join(', ') + '.' };
  }
  if (action === 'list') {
    const list = Array.isArray(r.entries) ? (r.entries as Record<string, unknown>[]) : [];
    const path = String(r.path ?? '/');
    if (!list.length) return { summary: 'На облачном диске папка «' + path + '» пустая.' };
    const lines = list.map((e) => {
      const name = String(e.name ?? '?');
      if (e.dir) return '- «' + name + '/» (папка)';
      return '- ' + name + ' (' + humanBytes(Number(e.size) || 0) + (e.modified ? ' · ' + new Date(Number(e.modified)).toLocaleDateString('ru-RU') : '') + ')';
    });
    return { summary: cap('Облачный диск, папка «' + path + '» (' + list.length + '):\n' + lines.join('\n')) };
  }
  if (action === 'download') {
    const name = String(r.name ?? '');
    const size = humanBytes(Number(r.size) || 0);
    const text = typeof r.text === 'string' ? r.text : '';
    if (text) return { summary: cap('Файл «' + name + '» (' + size + ') с облачного диска:\n' + text) };
    return { summary: 'Файл «' + name + '» (' + size + ') скачан с облачного диска, но он двоичный — текстом не показать.' };
  }
  if (action === 'upload') {
    const e = (r.entry ?? {}) as Record<string, unknown>;
    return { summary: 'Файл загружен на облачный диск: ' + String(e.path ?? e.name ?? '') + ' (' + humanBytes(Number(e.size) || 0) + ').' };
  }
  if (action === 'mkdir') return { summary: 'Папка создана на облачном диске: ' + String(r.path ?? '') + '.' };
  if (action === 'delete') return { summary: 'Удалено с облачного диска: ' + String(r.path ?? '') + '.' };
  if (action === 'move') return { summary: 'Перемещено: ' + String(r.from ?? '') + ' → ' + String(r.to ?? '') + '.' };
  return { summary: 'Облачный диск: действие выполнено.' };
}

/** Выполнить действие инструмента «drive». */
export async function runDriveAction(input: Record<string, unknown>): Promise<DriveOut> {
  const actionRaw = String(input.action ?? '').trim().toLowerCase();
  const action = actionRaw || 'status';
  try {
    if (action === 'status' || action === 'info') {
      const st = await driveStatus();
      return { summary: fmtStatus(st) };
    }
    if (action === 'providers') {
      const r = await driveRun('providers', {});
      return fmtResult('providers', r);
    }
    const params: Record<string, unknown> = {};
    const str = (v: unknown) => String(v ?? '').trim();
    if (action === 'list' || action === 'ls' || action === 'files') {
      params.path = str(input.path ?? input.dir ?? '/');
    } else if (action === 'download' || action === 'get' || action === 'read') {
      params.path = str(input.path ?? input.file ?? '');
    } else if (action === 'upload' || action === 'put' || action === 'save') {
      params.path = str(input.path ?? input.dir ?? '/');
      params.name = str(input.name ?? input.filename ?? '');
      if (input.text !== undefined) params.text = String(input.text);
      if (input.data !== undefined) params.data = String(input.data);
      if (input.mime !== undefined) params.mime = str(input.mime);
    } else if (action === 'mkdir' || action === 'folder' || action === 'create_folder') {
      params.path = str(input.path ?? input.dir ?? '');
    } else if (action === 'delete' || action === 'remove' || action === 'del' || action === 'rm') {
      params.path = str(input.path ?? input.file ?? '');
    } else if (action === 'move' || action === 'rename' || action === 'mv') {
      params.from = str(input.from ?? input.path ?? '');
      if (input.to !== undefined) params.to = str(input.to);
      if (input.name !== undefined) params.name = str(input.name);
    } else if (action === 'test' || action === 'ping') {
      /* без параметров */
    }
    const r = await driveRun(action, params);
    return fmtResult(actionRaw, r);
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Облачный диск: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Облачный диск: ' + tr(msg || 'ошибка', 300) };
  }
}
