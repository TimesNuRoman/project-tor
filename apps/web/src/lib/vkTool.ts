/**
 * Инструмент агента «vk»: профиль VK и записи на стене через личный сервер Project Tor.
 */
import type { ToolSchema } from '@panel/core';
import { VK_NEED_SETUP, vkAction, type VkStatus } from './vk';

export const VK_TOOL_SCHEMA: ToolSchema = {
  name: 'vk',
  description:
    'VK-аккаунт пользователя (Интеграции → VK): профиль, стена. ' +
    'action: status | profile | wall_list | wall_post. ' +
    'wall_list — ownerId (по умолчанию свой), count (1..50); wall_post — text (текст записи), ownerId (по умолчанию свой).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | profile | wall_list | wall_post' },
      ownerId: { type: 'string', description: 'ID владельца стены (по умолчанию текущий пользователь)' },
      count: { type: 'number', description: 'Сколько записей вернуть (wall_list, 1..50)' },
      text: { type: 'string', description: 'Текст новой записи (wall_post)' }
    },
    required: ['action']
  }
};

const MAX_OUT = 6500;
function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function fmtStatus(r: Record<string, unknown>): string {
  const s = r as unknown as VkStatus;
  if (!s.connected && !s.clientId) return VK_NEED_SETUP;
  if (s.connected) return 'VK подключён' + (s.name ? ': ' + s.name : '') + (s.userId ? ' (id ' + s.userId + ')' : '') + '.\nДоступно: profile, wall_list, wall_post.';
  return 'VK OAuth настроен, но вход не выполнен — нажми «Войти через VK» в Интеграциях → VK.';
}

function fmtResult(action: string, r: Record<string, unknown>): string {
  if (!r.ok) {
    if (r.needSetup) return VK_NEED_SETUP;
    return 'VK: ' + (String(r.error ?? '') || 'действие не выполнено');
  }
  switch (action) {
    case 'status':
      return fmtStatus(r);
    case 'profile':
      return cap('VK-профиль: ' + String(r.name ?? '') + (r.screenName ? ' (@' + String(r.screenName) + ')' : '') + (r.userId ? ' · id ' + String(r.userId) : '') + (r.email ? ' · ' + String(r.email) : ''));
    case 'wall_list':
    case 'wall_get': {
      const items = Array.isArray(r.items) ? (r.items as Record<string, unknown>[]) : [];
      if (!items.length) return 'VK: записей на стене нет.';
      return cap(
        'VK, стена ' + String(r.ownerId ?? '') + ' (записей: ' + String(r.count ?? items.length) + '):\n' +
          items.map((it, i) => (i + 1) + '. [' + String(it.id ?? '') + '] ' + tr(it.text, 220) + ' · ' + String(it.date ?? '') + ' · лайков ' + String(it.likes ?? 0)).join('\n')
      );
    }
    case 'wall_post':
      return 'VK: запись опубликована' + (r.postId ? ' (id ' + String(r.postId) + ')' : '') + '.';
    default:
      return cap('VK: готово. ' + JSON.stringify(r).slice(0, 500));
  }
}

export async function runVkAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const action = String(input?.action ?? 'status').trim().toLowerCase();
  try {
    const r = await vkAction(input ?? {});
    return { summary: fmtResult(action, r) };
  } catch (e) {
    return { summary: 'VK: ' + String((e as Error)?.message || e || 'ошибка') };
  }
}
