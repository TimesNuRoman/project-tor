/**
 * Инструмент агента «instagram» — Instagram владельца (Meta):
 * статус подключения, профиль с последними публикациями, публикация поста,
 * продление доступа. Схема отдельная (как telegram/github), вход в Instagram
 * идёт через токен Meta; сам токен хранит сайт и в запросы к ИИ он не попадает.
 */
import type { ToolSchema } from '@panel/core';
import {
  IG_MAX_CAPTION,
  IG_MAX_CAROUSEL,
  IG_NEED_SETUP,
  igAccountLabel,
  igDisconnect,
  igProfile,
  igPublish,
  igRefresh,
  igStatus,
  igTokenLeft
} from './igMeta';

export const INSTAGRAM_TOOL_SCHEMA: ToolSchema = {
  name: 'instagram',
  description:
    'Instagram владельца (его аккаунт, вход Интеграции → Instagram): профиль, последние публикации, публикация поста. ' +
    'action: status|profile|feed|publish|refresh|disconnect. ' +
    'profile — профиль и последние публикации; publish — caption + imageUrl (или carousel — список ссылок до 10); ' +
    'Instagram принимает только картинки по публичной ссылке (JPG/PNG), подпись до 2200 символов. ' +
    'Не подключён — сказать пользователю открыть Интеграции → Instagram и войти через Facebook.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | profile | feed | publish | refresh | disconnect' },
      caption: { type: 'string', description: 'Подпись к посту (publish), до 2200 символов' },
      imageUrl: { type: 'string', description: 'Ссылка на картинку поста http(s):// (publish)' },
      carousel: {
        type: 'array',
        description: 'Карусель: до 10 ссылок на картинки http(s):// (publish, вместо imageUrl)',
        items: { type: 'string' }
      }
    },
    required: ['action']
  }
};

export interface InstagramOut {
  summary: string;
}

const MAX_OUT = 6000;
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function cap(s: string): string {
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + '\n… (обрезано)' : s;
}

function fmtStatus(st: Awaited<ReturnType<typeof igStatus>>): string {
  if (!st.accounts.length) return st.error ? IG_NEED_SETUP + ' (' + st.error + ')' : IG_NEED_SETUP;
  const a = st.accounts[0];
  const parts = [
    igAccountLabel(a),
    a.name || '',
    a.followers ? 'подписчиков: ' + a.followers : '',
    a.media_count ? 'публикаций: ' + a.media_count : '',
    igTokenLeft(a)
  ].filter(Boolean);
  return 'Instagram подключён: ' + parts.join(' · ');
}

function fmtProfile(p: Awaited<ReturnType<typeof igProfile>>): string {
  if (!p.connected) return IG_NEED_SETUP;
  const pr = p.profile ?? {};
  const lines: string[] = [];
  lines.push('Профиль Instagram: ' + (pr.username ? '@' + pr.username : p.account?.username ? '@' + p.account.username : '—'));
  if (pr.name) lines.push('Имя: ' + pr.name);
  if (pr.biography) lines.push('Биография: ' + pr.biography);
  if (pr.website) lines.push('Сайт: ' + pr.website);
  if (pr.followers !== null && pr.followers !== undefined) lines.push('Подписчиков: ' + pr.followers);
  if (pr.follows !== null && pr.follows !== undefined) lines.push('Подписок: ' + pr.follows);
  if (pr.media_count !== null && pr.media_count !== undefined) lines.push('Публикаций: ' + pr.media_count);
  if (p.recent.length) {
    lines.push('Последние публикации:');
    for (const m of p.recent.slice(0, 12)) {
      const head = m.timestamp ? new Date(m.timestamp).toLocaleDateString('ru-RU') + ' · ' : '';
      const type = m.type ? m.type.toLowerCase().replace(/_/g, ' ') + ' · ' : '';
      const likes = m.likes !== null && m.likes !== undefined ? '♥ ' + m.likes + ' ' : '';
      const comments = m.comments !== null && m.comments !== undefined ? '💬 ' + m.comments : '';
      lines.push('- ' + head + type + (m.text ? tr(m.text, 120) : '(без подписи)') + ' · ' + likes + comments + (m.permalink ? ' · ' + m.permalink : ''));
    }
  } else {
    lines.push('Публикаций пока нет.');
  }
  if (p.error) lines.push('Замечание: ' + p.error);
  return lines.join('\n');
}

export async function runInstagramAction(input: Record<string, unknown>): Promise<InstagramOut> {
  const action = String(input.action ?? '').trim().toLowerCase();
  try {
    if (action === 'status' || action === 'info' || action === '') {
      return { summary: fmtStatus(await igStatus()) };
    }
    if (action === 'profile' || action === 'feed' || action === 'posts' || action === 'media') {
      return { summary: cap(fmtProfile(await igProfile())) };
    }
    if (action === 'publish' || action === 'post') {
      const caption = String(input.caption ?? input.text ?? '').trim();
      const imageUrl = String(input.imageUrl ?? input.image_url ?? '').trim();
      const carousel = Array.isArray(input.carousel) ? input.carousel.map((u) => String(u).trim()).filter(Boolean) : [];
      if (!imageUrl && !carousel.length) {
        return { summary: 'Instagram: нужна ссылка на картинку (imageUrl) или carousel — без картинки пост не публикуется.' };
      }
      if (caption.length > IG_MAX_CAPTION) {
        return { summary: 'Instagram: подпись длиннее ' + IG_MAX_CAPTION + ' символов (' + caption.length + ').' };
      }
      if (carousel.length > IG_MAX_CAROUSEL) {
        return { summary: 'Instagram: в карусели максимум ' + IG_MAX_CAROUSEL + ' картинок.' };
      }
      const r = await igPublish({ caption, imageUrl: carousel.length ? undefined : imageUrl, carousel: carousel.length ? carousel : undefined });
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'пост не опубликован') };
      return { summary: 'Instagram: пост опубликован' + (r.permalink ? ' · ' + r.permalink : '') };
    }
    if (action === 'refresh') {
      const r = await igRefresh();
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'не удалось продлить доступ') };
      return { summary: 'Instagram: доступ продлён' + (r.days ? ' ещё на ~' + r.days + ' дн.' : '') };
    }
    if (action === 'disconnect') {
      const r = await igDisconnect();
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'не удалось отключить') };
      return { summary: r.note || 'Instagram отключён — токен Meta удалён.' };
    }
    return { summary: 'Instagram: неизвестное действие «' + action + '». Доступны: status, profile, feed, publish, refresh, disconnect.' };
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Instagram: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Instagram: ' + tr(msg || 'ошибка', 300) };
  }
}
