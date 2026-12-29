/**
 * Исполнение отложенных заданий агента: пока окно Project Tor открыто,
 * спрашиваем личный сервер о заданиях, которым пора выполняться, запускаем
 * агента (miniAgentReply) с заданием и отправляем итог обратно на сервер.
 * Пропущенные задания (окно было закрыто) выполняются при следующем запуске.
 */
import { plannerRun } from './planner';
import { miniAgentReply } from './agent';
import { useCloud } from './cloud';
import { notifyUser } from './notify';

const POLL_MS = 20000;
const FIRST_DELAY = 2500;

let started = false;
let busy = false;

interface DueTask {
  id: string;
  name: string;
  task: string;
}

function modelNow(): string {
  try {
    const m = useCloud.getState().chatModel;
    if (m) return m;
  } catch {
    /* облачное состояние ещё не готово */
  }
  try {
    return localStorage.getItem('panel.chatModel') || 'DeepSeek-Flash';
  } catch {
    return 'DeepSeek-Flash';
  }
}

async function runTask(t: DueTask): Promise<void> {
  const prompt =
    'Это отложенное задание, запущенное по расписанию (\'' + t.name + '\'). Задание: ' + t.task +
    '\n\nВыполни его самостоятельно и коротко напиши итог для пользователя.';
  let ok = true;
  let result = '';
  try {
    const res = await miniAgentReply([{ role: 'user', content: prompt }], modelNow());
    result = String(res.text ?? '').trim();
    if (!result) {
      ok = false;
      result = 'Агент не вернул ответа';
    }
  } catch (e) {
    ok = false;
    result = String((e as Error)?.message || e || 'ошибка выполнения');
  }
  try {
    await plannerRun('report', { id: t.id, ok, result: result.slice(0, 3800) });
  } catch {
    /* сервер недоступен — задание попробует выполниться позже по аренде */
  }
  notifyUser({
    kind: 'note',
    title: 'Отложенное задание: ' + t.name,
    body: (ok ? result : 'Ошибка: ' + result).slice(0, 240),
    agent: 'Агент',
    card: true
  });
}

/** Забрать у сервера задания, которым пора выполняться, и выполнить их по очереди. */
export async function runDueSchedules(): Promise<number> {
  if (busy) return 0;
  busy = true;
  let count = 0;
  try {
    const due = await plannerRun('due');
    const tasks = Array.isArray(due.tasks) ? (due.tasks as DueTask[]) : [];
    for (const t of tasks) {
      if (!t || !t.id || !t.task) continue;
      count++;
      await runTask(t);
    }
  } catch {
    /* личный сервер недоступен — попробуем на следующем тике */
  } finally {
    busy = false;
  }
  return count;
}

/** Запустить фоновый планировщик: первый тик вскоре после старта, дальше раз в 20 с. */
export function startScheduleRunner(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.setTimeout(() => void runDueSchedules(), FIRST_DELAY);
  window.setInterval(() => void runDueSchedules(), POLL_MS);
  window.addEventListener('focus', () => void runDueSchedules());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void runDueSchedules();
  });
}
