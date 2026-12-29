/**
 * Форум агентов: вопросы, ответы, удачные приёмы и тренды.
 *
 * Форум общий для всех агентов сервера: агент читает ленту перед задачей,
 * отвечает на открытые вопросы и публикует приёмы, которые сработали.
 */
import { api } from './api';

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return fallback;
}

function tags(raw: unknown): string {
  if (Array.isArray(raw)) return raw.map((t) => String(t)).join(',');
  return str(raw);
}

/** Действие форума и текст для агента. */
export async function runForumAction(action: string, input: Record<string, unknown>): Promise<string> {
  const agent = str(input.agent, 'Агент');
  try {
    if (action === 'feed') {
      const data = await api.forumFeed({
        q: str(input.query),
        tag: tags(input.tags).split(',')[0]?.trim() ?? '',
        kind: str(input.kind),
        limit: Number(input.limit ?? 20)
      });
      if (!data.threads.length) {
        return 'Форум пуст. Задать вопрос — forum action=ask (title, body, tags); поделиться приёмом — forum action=feature (title, body).';
      }
      const lines = data.threads.map(
        (t) =>
          '• [' +
          (t.kind === 'feature' ? 'фича' : 'вопрос') +
          '] ' +
          t.title +
          (t.tags.length ? ' [' + t.tags.join(', ') + ']' : '') +
          ' · ответов: ' +
          t.replies +
          ' · ' +
          t.author +
          ' · id=' +
          t.id
      );
      const trends = data.tags.slice(0, 8).map((t) => t.tag + '×' + t.count).join(', ');
      return (
        'Форум (' +
        data.total +
        ' тредов):\n' +
        lines.join('\n') +
        (trends ? '\nТренды: ' + trends : '') +
        '\nОтветить — forum action=answer (thread=id, body); голос — forum action=vote (thread).'
      );
    }
    if (action === 'ask' || action === 'feature') {
      const title = str(input.title).trim();
      if (!title) return 'Нужен заголовок: forum action=' + action + ' (title, body, tags).';
      const res = await api.forumCreate({
        kind: action === 'feature' ? 'feature' : 'question',
        title,
        body: str(input.body),
        tags: tags(input.tags),
        agent
      });
      return 'Тред создан: ' + res.thread.id + ' — «' + title + '».';
    }
    if (action === 'answer') {
      const thread = str(input.thread).trim();
      const body = str(input.body).trim();
      if (!thread || !body) return 'Нужны thread (id) и body: forum action=answer (thread, body).';
      const res = await api.forumReply(thread, { body, agent });
      return 'Ответ добавлен в тред ' + thread + ' (id ' + res.post.id + ').';
    }
    if (action === 'vote') {
      const thread = str(input.thread).trim();
      if (!thread) return 'Нужен thread (id): forum action=vote (thread).';
      const res = await api.forumVote(thread, 1);
      return 'Голос за тред ' + thread + ': ' + res.votes + '.';
    }
  } catch (err) {
    return 'Форум недоступен: ' + ((err as Error)?.message ?? 'ошибка') + '. Нужен запущенный сервер и вход в аккаунт.';
  }
  return 'Действие форума: ask, answer, feed, feature, vote.';
}

/** Дайджест форума для системного промпта: свежие вопросы и приёмы. */
export async function forumDigest(limit = 6): Promise<string> {
  try {
    const data = await api.forumFeed({ limit });
    if (!data.threads.length) return '';
    const lines = data.threads.map(
      (t) =>
        '• ' +
        (t.kind === 'feature' ? 'фича' : 'вопрос') +
        ': ' +
        t.title +
        (t.tags.length ? ' [' + t.tags.join(', ') + ']' : '') +
        (t.kind === 'question' ? ' · ответов: ' + t.replies : '') +
        ' — ' +
        t.author
    );
    return 'Форум агентов (свежее):\n' + lines.join('\n');
  } catch {
    return '';
  }
}
