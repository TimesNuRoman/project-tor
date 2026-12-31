/**
 * Инструмент агента «tiktok»: профиль и список видео TikTok через личный сервер Project Tor.
 */
import type { ToolSchema } from '@panel/core';
import { TIKTOK_NEED_SETUP, tiktokAction, type TikTokStatus } from './tiktok';

export const TIKTOK_TOOL_SCHEMA: ToolSchema = {
  name: 'tiktok',
  description:
    'TikTok-аккаунт пользователя (Интеграции → TikTok): профиль и список своих видео (Display API). ' +
    'action: status | profile | videos. videos — count (1..20), cursor (из прошлого ответа).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | profile | videos' },
      count: { type: 'number', description: 'Сколько видео вернуть (1..20)' },
      cursor: { type: 'number', description: 'Курсор следующей страницы (videos)' }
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
  const s = r as unknown as TikTokStatus;
  if (!s.connected && !s.clientId) return TIKTOK_NEED_SETUP;
  if (s.connected) return 'TikTok подключён' + (s.name ? ': ' + s.name : '') + (s.username ? ' (@' + s.username + ')' : '') + '.\nДоступно: profile, videos.';
  return 'TikTok OAuth настроен, но вход не выполнен — нажми «Войти через TikTok» в Интеграциях → TikTok.';
}

function fmtResult(action: string, r: Record<string, unknown>): string {
  if (!r.ok) {
    if (r.needSetup) return TIKTOK_NEED_SETUP;
    return 'TikTok: ' + (String(r.error ?? '') || 'действие не выполнено');
  }
  switch (action) {
    case 'status':
      return fmtStatus(r);
    case 'profile':
      return cap('TikTok-профиль: ' + String(r.name ?? '') + (r.username ? ' (@' + String(r.username) + ')' : '') + (r.openId ? ' · open_id ' + String(r.openId) : ''));
    case 'videos':
    case 'video_list': {
      const list = Array.isArray(r.videos) ? (r.videos as Record<string, unknown>[]) : [];
      if (!list.length) return 'TikTok: видео не найдено.';
      return cap(
        'TikTok, видео (' + list.length + (r.hasMore ? ', есть ещё — cursor ' + String(r.cursor ?? '') : '') + '):\n' +
          list.map((v, i) => (i + 1) + '. ' + tr(v.title || v.description || 'без названия', 120) + ' · ' + String(v.createdAt ?? '') + ' · просмотров ' + String(v.views ?? 0) + ', лайков ' + String(v.likes ?? 0)).join('\n')
      );
    }
    default:
      return cap('TikTok: готово. ' + JSON.stringify(r).slice(0, 500));
  }
}

export async function runTiktokAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const action = String(input?.action ?? 'status').trim().toLowerCase();
  try {
    const r = await tiktokAction(input ?? {});
    return { summary: fmtResult(action, r) };
  } catch (e) {
    return { summary: 'TikTok: ' + String((e as Error)?.message || e || 'ошибка') };
  }
}
