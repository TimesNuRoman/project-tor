/**
 * Инструмент агента «replay» — реплеи компьютера: сохранённые сценарии
 * однотипных задач (список шагов: открыть программу, подождать окно, нажать,
 * напечатать, команда). Реплей выполняется без круга к модели на каждом шаге,
 * а результат сверяет нейросеть по финальному снимку экрана и цели реплея.
 * Живёт вне TOOLS / toolContract() (отдельная схема, как computer и dev).
 */
import type { ShownFile, ToolSchema } from '@panel/core';
import { replayDelete, replayGet, replayRun, replaySave, replaysList } from './wsApi';

export const REPLAY_TOOL_SCHEMA: ToolSchema = {
  name: 'replay',
  description:
    'Реплеи компьютера — сохранённые сценарии типовых задач: list — показать реплеи; get — шаги (name или id); ' +
    'save — сохранить или обновить реплей (name, goal — что должно получиться, steps — массив шагов); delete — удалить; ' +
    'run — выполнить реплей и получить снимок экрана для проверки результата. Шаги: {action:"launch", app:"хром"}, ' +
    '{action:"wait", ms:1500} или {action:"wait", window:"Telegram"}, {action:"type", text:"…"}, {action:"key", key:"enter"}, ' +
    '{action:"click", x:100, y:200}, {action:"scroll", dir:"down", amount:3}, {action:"exec", cmd:"…"}, {action:"screenshot"}.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'list | get | save | delete | run' },
      id: { type: 'string', description: 'id реплея (get, delete, run, save)' },
      name: { type: 'string', description: 'Название реплея (save, get, run, delete)' },
      goal: { type: 'string', description: 'Что должно получиться после выполнения — по этому проверяем снимок (save)' },
      steps: {
        type: 'array',
        description: 'Шаги реплея: [{action:"launch",app:"хром"}, {action:"wait",ms:1500}, …]',
        items: { type: 'object' }
      }
    },
    required: ['action']
  }
};

export interface ReplayHooks {
  onShow?: (item: ShownFile) => void;
}

export interface ReplayOut {
  summary: string;
  /** data URL снимка экрана после выполнения — уходит модели для проверки. */
  image?: string;
}

function stepText(st: Record<string, unknown>): string {
  const a = String(st.action ?? '');
  if (a === 'launch') {
    const args = Array.isArray(st.args) && st.args.length ? ' ' + (st.args as unknown[]).join(' ') : '';
    return 'открыть «' + String(st.app ?? '') + '»' + args;
  }
  if (a === 'exec') {
    const c = String(st.cmd ?? '');
    return 'команда «' + (c.length > 70 ? c.slice(0, 70) + '…' : c) + '»';
  }
  if (a === 'wait') {
    if (st.window) return 'ждать окно «' + String(st.window) + '»' + (st.ms ? ' до ' + Math.round(Number(st.ms) / 1000) + ' с' : '');
    return 'пауза ' + (Number(st.ms) || 1000) + ' мс';
  }
  if (a === 'type') {
    const t = String(st.text ?? '');
    return 'набрать «' + (t.length > 50 ? t.slice(0, 50) + '…' : t) + '»';
  }
  if (a === 'key') return 'клавиши ' + String(st.key ?? '');
  if (a === 'click') return 'клик (' + st.x + ', ' + st.y + ')' + (st.double ? ' двойной' : st.button === 'right' ? ' правой' : '');
  if (a === 'rightclick') return 'клик правой кнопкой (' + st.x + ', ' + st.y + ')';
  if (a === 'doubleclick') return 'двойной клик (' + st.x + ', ' + st.y + ')';
  if (a === 'move') return 'мышь в (' + st.x + ', ' + st.y + ')';
  if (a === 'scroll') return 'прокрутка ' + (st.dir === 'up' ? 'вверх' : 'вниз') + ' ×' + (st.amount ?? 3);
  if (a === 'screenshot') return 'снимок экрана';
  if (a === 'windows') return 'список окон';
  if (a === 'input') return 'действия ввода';
  return a || '?';
}

function stepResultText(r: Record<string, unknown>): string {
  const a = String(r.action ?? '');
  let base = a;
  if (a === 'launch') base = 'открыть «' + String(r.app ?? '') + '»';
  else if (a === 'exec') base = 'команда «' + String(r.cmd ?? '').slice(0, 50) + '»';
  else if (a === 'wait') base = r.window ? 'ждать окно «' + String(r.window) + '»' : 'пауза ' + (Number(r.ms) || 1000) + ' мс';
  else if (a === 'screenshot') base = 'снимок экрана';
  else if (a === 'type' || a === 'key' || a === 'click' || a === 'rightclick' || a === 'doubleclick' || a === 'move' || a === 'scroll' || a === 'input') base = 'действие ввода (' + a + ')';
  const ms = Number(r.ms) || 0;
  const tail = r.ok ? 'ок' + (ms >= 1000 ? ' · ' + (ms / 1000).toFixed(1) + ' с' : '') : 'ОШИБКА: ' + String(r.error ?? 'не вышло');
  return base + ' — ' + tail + (r.note ? ' (' + String(r.note) + ')' : '');
}

function isOffline(msg: string): boolean {
  return /not found|404|Неверный ответ сервера|Сервер не отвечает|Failed to fetch|Load failed/i.test(msg);
}

export async function runReplayAction(input: Record<string, unknown>, hooks?: ReplayHooks): Promise<ReplayOut> {
  const action = String(input.action ?? '').trim().toLowerCase();
  const name = String(input.name ?? '').trim();
  const id = String(input.id ?? '').trim();
  try {
    if (action === 'list' || action === 'all' || !action) {
      const r = await replaysList();
      if (!r.ok) return { summary: 'Список реплеев не получен: ' + String(r.error ?? 'ошибка') };
      const list = Array.isArray(r.replays) ? (r.replays as Record<string, unknown>[]) : [];
      if (!list.length) {
        return { summary: 'Реплеев пока нет. Сохрани первый: action save, name — название, goal — что должно получиться, steps — шаги (launch, wait, type, key, click, exec…).' };
      }
      const lines = list.slice(0, 30).map((rep) => {
        const goal = rep.goal ? ' — ' + String(rep.goal) : '';
        const runs = Number(rep.runs) || 0;
        const stat = runs ? ' · запусков ' + runs + (rep.lastOk === false ? ' (последний с ошибкой)' : rep.lastOk === true ? ' (последний удачный)' : '') : '';
        return '- ' + String(rep.name ?? '?') + ' [' + String(rep.id ?? '') + '], шагов ' + (Number(rep.stepsCount) || 0) + goal + stat;
      });
      return { summary: 'Реплеи (' + list.length + '):\n' + lines.join('\n') };
    }
    if (action === 'get' || action === 'show' || action === 'steps') {
      const key = id || name;
      if (!key) return { summary: 'Укажи id или name реплея.' };
      const r = await replaysList();
      const list = Array.isArray(r.replays) ? (r.replays as Record<string, unknown>[]) : [];
      const brief = list.find((x) => String(x.id) === key) ?? list.find((x) => String(x.name ?? '').toLowerCase() === key.toLowerCase()) ?? list.find((x) => String(x.name ?? '').toLowerCase().includes(key.toLowerCase()));
      if (!brief) return { summary: 'Реплей «' + key + '» не найден' + (list.length ? '. Есть: ' + list.map((x) => String(x.name)).join(', ') : '.') };
      const full = await replayGet(String(brief.id));
      const rep = (full && full.replay ? full.replay : brief) as Record<string, unknown>;
      const steps = Array.isArray(rep.steps) ? (rep.steps as Record<string, unknown>[]) : [];
      const goal = rep.goal ? 'Цель: ' + String(rep.goal) + '\n' : '';
      const lines = steps.map((s, i) => (i + 1) + '. ' + stepText(s));
      return { summary: 'Реплей «' + String(rep.name ?? key) + '» (' + steps.length + ' шагов):\n' + goal + lines.join('\n') };
    }
    if (action === 'save' || action === 'add' || action === 'create' || action === 'update' || action === 'remember') {
      if (!name && !id) return { summary: 'Укажи name — название реплея.' };
      const r = await replaySave({ ...(id ? { id } : {}), ...(name ? { name } : {}), ...(input.goal ? { goal: String(input.goal) } : {}), steps: input.steps });
      if (!r.ok) return { summary: 'Реплей не сохранён: ' + String(r.error ?? 'ошибка') };
      const rep = (r.replay ?? {}) as Record<string, unknown>;
      const steps = Array.isArray(rep.steps) ? (rep.steps as Record<string, unknown>[]) : [];
      return {
        summary:
          'Реплей «' + String(rep.name ?? name) + '» сохранён [' + String(rep.id ?? '') + '], шагов ' + steps.length +
          (rep.goal ? ', цель: ' + String(rep.goal) : '') + '. Запустить: action run.'
      };
    }
    if (action === 'delete' || action === 'remove' || action === 'del') {
      if (!id && !name) return { summary: 'Укажи id или name реплея.' };
      const r = await replaysList();
      const list = Array.isArray(r.replays) ? (r.replays as Record<string, unknown>[]) : [];
      const brief = id
        ? list.find((x) => String(x.id) === id)
        : list.find((x) => String(x.name ?? '').toLowerCase() === name.toLowerCase()) ?? list.find((x) => String(x.name ?? '').toLowerCase().includes(name.toLowerCase()));
      if (!brief) return { summary: 'Реплей «' + (name || id) + '» не найден.' };
      const del = await replayDelete(String(brief.id));
      if (!del.ok) return { summary: 'Реплей не удалён: ' + String(del.error ?? 'ошибка') };
      return { summary: 'Реплей «' + String(brief.name ?? name) + '» удалён.' };
    }
    if (action === 'run' || action === 'play' || action === 'exec' || action === 'execute' || action === 'start') {
      if (!id && !name) return { summary: 'Укажи name или id реплея для запуска.' };
      const r = await replaysList();
      const list = Array.isArray(r.replays) ? (r.replays as Record<string, unknown>[]) : [];
      const key = id || name.toLowerCase();
      const brief = id
        ? list.find((x) => String(x.id) === id)
        : list.find((x) => String(x.name ?? '').toLowerCase() === key) ??
          list.find((x) => String(x.name ?? '').toLowerCase().startsWith(key)) ??
          list.find((x) => String(x.name ?? '').toLowerCase().includes(key));
      if (!brief) {
        return {
          summary:
            'Реплей «' + (name || id) + '» не найден' +
            (list.length ? '. Есть: ' + list.map((x) => String(x.name)).join(', ') + '.' : '. Реплеев пока нет — сохрани шаги через action save.')
        };
      }
      const run = await replayRun(String(brief.id), { withShot: true });
      if (!Array.isArray(run.steps) && run.error) {
        return { summary: 'Реплей не выполнен: ' + String(run.error) };
      }
      const rep = (run.replay ?? brief) as Record<string, unknown>;
      const resSteps = Array.isArray(run.steps) ? (run.steps as Record<string, unknown>[]) : [];
      const dur = ((Number(run.durationMs) || 0) / 1000).toFixed(1);
      const ok = !!run.ok;
      const lines = resSteps.map((s) => String(s.n ?? '?') + '. ' + stepResultText(s));
      const goal = rep.goal ? ' Цель: «' + String(rep.goal) + '».' : '';
      const head = ok
        ? 'Реплей «' + String(rep.name ?? name) + '» выполнен за ' + dur + ' с.'
        : 'Реплей «' + String(rep.name ?? name) + '» остановлен на шаге ' + String(run.failedAt ?? '?') + ' за ' + dur + ' с.';
      const image = typeof run.image === 'string' && run.image.startsWith('data:') ? run.image : '';
      let tail = '';
      if (image) {
        const mime = /^data:([^;]+);/.exec(image)?.[1] ?? 'image/jpeg';
        hooks?.onShow?.({
          kind: 'image',
          name: 'Снимок после реплея.' + (mime === 'image/png' ? 'png' : 'jpg'),
          mime,
          url: image,
          caption: 'После реплея «' + String(rep.name ?? name) + '»'
        });
        tail = ' Снимок экрана после выполнения приложен: сверь его с целью и скажи пользователю, получилось ли.' + goal;
      } else {
        tail = ' Снимок экрана не получен — проверь результат через windows или exec.' + goal;
      }
      return {
        summary: head + '\n' + lines.join('\n') + tail,
        ...(image ? { image } : {})
      };
    }
    return { summary: 'Неизвестное действие replay: ' + action + '. Доступно: list, get, save, delete, run.' };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (isOffline(msg)) {
      return { summary: 'Компьютер не на связи: реплеи доступны, когда Project Tor запущен на компьютере (личный сервер).' };
    }
    return { summary: 'Реплей не ответил: ' + msg.slice(0, 300) };
  }
}
