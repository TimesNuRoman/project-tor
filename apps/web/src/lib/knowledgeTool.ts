/**
 * Действия хранилища знаний для агента.
 *
 * Вынесено отдельно от цикла агента, чтобы поведение можно было
 * проверить само по себе: иерархия подходов, чтение подхода,
 * дополнение подхода и работа с памятью.
 */
import {
  createApproachById,
  extendApproachById,
  getApproach,
  getMemory,
  getTree,
  loadKnowledge,
  rememberEntry
} from './knowledge';

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return fallback;
}

function list(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean);
  if (typeof raw === 'string')
    return raw
      .split(/[,;]/g)
      .map((x) => x.trim())
      .filter(Boolean);
  return [];
}

function limitOf(v: unknown, fallback = 20): number {
  const n = Number(v ?? fallback);
  return Number.isFinite(n) && n > 0 ? Math.min(200, Math.round(n)) : fallback;
}

/**
 * Выполняет действие хранилища и возвращает текст для агента.
 * action: list | get | extend | create | remember | recall
 */
export async function runKnowledgeAction(
  action: string,
  input: Record<string, unknown>
): Promise<string> {
  await loadKnowledge();
  try {
    if (action === 'list') {
      const tree = getTree({
        category: str(input.category) || undefined,
        group: str(input.group) || undefined,
        tag: str(input.tag) || undefined,
        tool: str(input.tool) || undefined,
        format: str(input.format) || undefined,
        query: str(input.query) || undefined,
        limit: limitOf(input.limit)
      });
      const catLines = tree.categories
        .map((c) => c.title + ' (' + c.count + ') — ' + c.hint)
        .join('\n');
      const found = tree.approaches
        .map(
          (a) =>
            '• ' +
            a.id +
            ' | ' +
            a.title +
            ' | ' +
            a.hint +
            (a.variants.length ? ' | своих вариантов: ' + a.variants.length : '')
        )
        .join('\n');
      return (
        'Категории подходов:\n' +
        catLines +
        '\n\nПодходы' +
        (tree.approaches.length ? ':\n' + found : ' по фильтру не нашлось.') +
        '\nФильтры: category, group, tag, tool, format, query. Всего подходов: ' +
        tree.total +
        '.'
      );
    }

    if (action === 'get') {
      const id = str(input.id);
      const approach = getApproach(id);
      if (!approach) return 'Подход ' + id + ' не найден. Список — action=list.';
      return [
        'Подход: ' + approach.title + ' (' + approach.id + ')',
        'Категория: ' + approach.category + ' / ' + approach.group,
        'Когда применять: ' + approach.hint,
        approach.summary ? 'Суть: ' + approach.summary : '',
        'Шаги:',
        ...approach.steps.map(
          (s, i) => '  ' + (i + 1) + '. ' + s.text + (s.tool ? ' [' + s.tool + ']' : '')
        ),
        'Инструменты: ' + approach.tools.join(', '),
        'Теги: ' + approach.tags.join(', '),
        approach.variants.length
          ? 'Свои варианты: ' +
            approach.variants.map((v) => v.title + ' — ' + v.note).join('; ')
          : ''
      ]
        .filter(Boolean)
        .join('\n');
    }

    if (action === 'extend') {
      const res = await extendApproachById(str(input.id), {
        title: str(input.title, 'Вариант'),
        note: str(input.note),
        addedBy: 'agent'
      });
      return res.message;
    }

    if (action === 'create') {
      const res = await createApproachById({
        category: str(input.category, 'composition'),
        group: str(input.group) || undefined,
        title: str(input.title, 'Свой подход'),
        hint: str(input.hint) || undefined,
        summary: str(input.summary) || undefined,
        steps: list(input.steps).map((s) => ({ text: s })),
        tools: list(input.tools),
        tags: list(input.tags),
        formats: list(input.formats),
        author: 'agent'
      });
      return res.message;
    }

    if (action === 'remember') {
      const res = await rememberEntry({
        kind: (str(input.kind, 'decision') as never) ?? 'decision',
        title: str(input.title, 'Знание'),
        body: str(input.body),
        tags: list(input.tags),
        approachIds: list(input.approachIds),
        author: 'agent',
        source: str(input.source) || undefined,
        weight: Number(input.weight ?? 0.6)
      });
      return (
        (res.created ? 'Записано в хранилище: ' : 'Обновлено в хранилище: ') +
        res.entry.title +
        ' (' +
        res.entry.id +
        ').'
      );
    }

    if (action === 'recall') {
      const entries = getMemory({
        kind: str(input.kind) || undefined,
        tag: str(input.tag) || undefined,
        approachId: str(input.approachId) || undefined,
        query: str(input.query) || undefined,
        limit: Number(input.limit ?? 10)
      });
      if (!entries.length) return 'В хранилище по этому запросу пусто.';
      return (
        'Из хранилища:\n' +
        entries
          .map(
            (m) =>
              '• ' +
              m.id +
              ' | ' +
              m.kind +
              ' | ' +
              m.title +
              ' | ' +
              m.body.slice(0, 200).replace(/\s+/g, ' ')
          )
          .join('\n')
      );
    }

    return 'Неизвестное действие хранилища: ' + action + '. Действия: list, get, extend, create, remember, recall.';
  } catch (err) {
    return 'Хранилище не ответило: ' + ((err as Error)?.message ?? 'ошибка');
  }
}
