/**
 * Инструмент агента «tasks» — ТаскМенеджер: планирование задач и отслеживание выполнения.
 * Работает с задачами vMemory (те же, что на экране «Память → Задачи» и в vmemory scope=tasks):
 * первая строка задачи — название, следующие строки — шаги плана вида «[ ] шаг» / «[x] шаг».
 * Можно ставить задачу с планом, отмечать шаги и задачу целиком, смотреть прогресс.
 */
import type { ToolSchema } from '@panel/core';
import { vmAddTask, vmRemoveTask, vmTasks, vmToggleTask, vmUpdateTask, type VmTask } from './vmemory';

export const TASKS_TOOL_SCHEMA: ToolSchema = {
  name: 'tasks',
  description:
    'ТаскМенеджер: планирование задач и отслеживание выполнения (задачи vMemory — видны на экране «Память → Задачи» и в vmemory scope=tasks). ' +
    'action: list (filter all|open|done, query) — список задач с id, статусом и прогрессом шагов; ' +
    'plan (title, steps) — создать задачу с планом из шагов (steps — массив строк или строка «шаг; шаг»); ' +
    'add (text) — добавить задачу; ' +
    'step (id, step — номер шага с 1 или часть текста, done: true|false) — отметить шаг выполненным или вернуть в работу; ' +
    'done (id, done: true|false) — задача выполнена / снова в работе; ' +
    'update (id, text) — переписать текст или план; ' +
    'remove (id) — удалить задачу; clear: true — убрать все выполненные; progress — сводка выполнения.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'list | plan | add | step | done | update | remove | clear | progress' },
      id: { type: 'string', description: 'Id задачи (vm_task_…)' },
      title: { type: 'string', description: 'Название задачи (plan, add)' },
      text: { type: 'string', description: 'Текст задачи (add, update); можно многострочно' },
      steps: {
        type: 'array',
        items: { type: 'string' },
        description: 'Шаги плана для plan: массив строк (или строка «шаг; шаг» )'
      },
      step: { type: 'string', description: 'Какой шаг отметить: номер с 1 или часть текста шага (step)' },
      done: { type: 'boolean', description: 'true — выполнено, false — снова в работе (step, done)' },
      filter: { type: 'string', description: 'Фильтр списка: all | open | done (list)' },
      query: { type: 'string', description: 'Поиск по словам в задачах (list)' }
    },
    required: ['action']
  }
};

const STEP_RE = /^\[( |x|X)\]\s*/;

function splitLines(text: string): string[] {
  return String(text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function titleOf(t: VmTask): string {
  return splitLines(t.text)[0]?.replace(STEP_RE, '') || 'задача';
}

interface StepInfo {
  index: number;
  text: string;
  done: boolean;
}

function stepsOf(t: VmTask): StepInfo[] {
  const lines = splitLines(t.text);
  return lines.slice(1).map((l, i) => ({
    index: i + 1,
    text: l.replace(STEP_RE, ''),
    done: /^\[x\]\s*/i.test(l)
  }));
}

function progOf(t: VmTask): string {
  const st = stepsOf(t);
  if (!st.length) return '';
  const done = st.filter((s) => s.done).length;
  return 'шагов ' + done + '/' + st.length;
}

function taskLine(t: VmTask): string {
  const prog = progOf(t);
  return (
    t.id + ' · ' + (t.done ? 'выполнено' : 'в работе') + (prog ? ' · ' + prog : '') + ' · «' + titleOf(t).slice(0, 90) + '»'
  );
}

function stepsText(input: Record<string, unknown>): string[] {
  const raw = input.steps ?? input.plan ?? input.checklist;
  if (Array.isArray(raw)) return raw.map((s) => String(s ?? '').trim()).filter(Boolean);
  if (typeof raw === 'string') {
    return raw
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function findTask(id: string): VmTask | undefined {
  return vmTasks().find((t) => t.id === id);
}

function ts(): string {
  return Date.now().toString(36);
}

/** Читаемый список задач. */
function listText(list: VmTask[], filter: string, query: string): string {
  const q = query.trim().toLowerCase();
  const filtered = list.filter((t) => {
    if (filter === 'open' && t.done) return false;
    if (filter === 'done' && !t.done) return false;
    if (q && !t.text.toLowerCase().includes(q)) return false;
    return true;
  });
  if (!filtered.length) {
    return (
      'Задач' + (filter === 'open' ? ' в работе' : filter === 'done' ? ' выполненных' : '') + (q ? ' по «' + query + '»' : '') + ' нет. ' +
      'Новую задачу с планом создай: tasks action=plan title="…" steps=["шаг 1","шаг 2"].'
    );
  }
  const lines = filtered.slice(0, 30).map(taskLine);
  const heads = 'Задачи (' + filtered.length + '): ' + 'в работе ' + list.filter((t) => !t.done).length + ', выполнено ' + list.filter((t) => t.done).length + '.';
  const details = filtered.slice(0, 8).map((t) => {
    const st = stepsOf(t);
    if (!st.length) return '';
    return '\n' + t.id + ': ' + st.map((s) => (s.done ? '[x] ' : '[ ] ') + s.text).join(' · ');
  });
  return heads + '\n' + lines.join('\n') + (details.join('').trim() ? '\nШаги:' + details.join('') : '');
}

export async function runTasksAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const action = String(input.action ?? '').trim().toLowerCase();
  const id = String(input.id ?? '').trim();
  const deleteId = String(input.delete ?? input.remove_id ?? '').trim();

  if (action === 'list' || action === 'show' || action === 'search') {
    const filter = String(input.filter ?? 'all').toLowerCase();
    const ok = filter === 'open' || filter === 'done' ? filter : 'all';
    return { summary: listText(vmTasks(), ok, String(input.query ?? '')) };
  }

  if (action === 'progress' || action === 'stats' || action === 'status') {
    const all = vmTasks();
    const open = all.filter((t) => !t.done);
    const done = all.filter((t) => t.done);
    const withSteps = all.filter((t) => stepsOf(t).length);
    let stepsDone = 0;
    let stepsTotal = 0;
    for (const t of withSteps) {
      const st = stepsOf(t);
      stepsTotal += st.length;
      stepsDone += st.filter((s) => s.done).length;
    }
    const lines = [
      'ТаскМенеджер: всего задач ' + all.length + ', в работе ' + open.length + ', выполнено ' + done.length + '.',
      withSteps.length ? 'Шагов в планах: ' + stepsDone + '/' + stepsTotal + ' выполнено.' : ''
    ].filter(Boolean);
    if (open.length) {
      lines.push('В работе:');
      for (const t of open.slice(0, 12)) {
        const st = stepsOf(t);
        const next = st.find((s) => !s.done);
        lines.push(
          '- ' + t.id + ' · «' + titleOf(t).slice(0, 80) + '»' + (progOf(t) ? ' (' + progOf(t) + ')' : '') +
            (next ? ' → следующий шаг: ' + next.index + '. ' + next.text.slice(0, 80) : '')
        );
      }
    }
    return { summary: lines.join('\n') };
  }

  if (action === 'add' || action === 'plan' || action === 'create') {
    const title = String(input.title ?? input.text ?? '').trim().split('\n')[0].slice(0, 240);
    const steps = stepsText(input);
    if (!title && !steps.length) return { summary: 'Укажи название задачи: tasks action=plan title="Что сделать" steps=["шаг 1","шаг 2"].' };
    const base = title || steps[0];
    const created = vmAddTask(base);
    if (!created) return { summary: 'Пустое название — задача не добавлена.' };
    let finalText = base;
    if (steps.length) {
      const rest = steps.filter((s) => s !== base);
      if (rest.length) finalText = base + '\n' + rest.map((s) => '[ ] ' + s).join('\n');
      vmUpdateTask(created.id, finalText);
      return {
        summary:
          'Задача-план создана: ' + created.id + ' · «' + base.slice(0, 90) + '» · шагов ' + rest.length +
          '. Отмечай шаги: tasks action=step id=' + created.id + ' step=<номер или текст> done=true.'
      };
    }
    return { summary: 'Задача добавлена: ' + created.id + ' · «' + base.slice(0, 90) + '».' };
  }

  if (action === 'update' || action === 'edit' || action === 'rename') {
    if (!id) return { summary: 'Укажи id задачи (список: tasks action=list).' };
    const cur = findTask(id);
    if (!cur) return { summary: 'Задачи ' + id + ' нет. Список: tasks action=list.' };
    const rawText = input.text !== undefined ? String(input.text) : input.title !== undefined ? String(input.title) : '';
    const steps = stepsText(input);
    let next = rawText.trim();
    if (!next && steps.length) {
      next = titleOf(cur) + '\n' + steps.map((s) => '[ ] ' + s).join('\n');
    }
    if (steps.length && next && !next.includes('\n')) {
      next = next + '\n' + steps.map((s) => '[ ] ' + s).join('\n');
    }
    if (!next) return { summary: 'Укажи новый текст: tasks action=update id=' + id + ' text="…".' };
    const updated = vmUpdateTask(id, next);
    if (!updated) return { summary: 'Не удалось обновить задачу ' + id + '.' };
    return { summary: 'Задача обновлена: ' + id + ' · «' + titleOf(updated).slice(0, 90) + '»' + (progOf(updated) ? ' · ' + progOf(updated) : '') + '.' };
  }

  if (action === 'step' || action === 'step_done' || action === 'toggle_step') {
    if (!id) return { summary: 'Укажи id задачи (список: tasks action=list).' };
    const cur = findTask(id);
    if (!cur) return { summary: 'Задачи ' + id + ' нет. Список: tasks action=list.' };
    const lines = splitLines(cur.text);
    const steps = stepsOf(cur);
    if (!steps.length) {
      return { summary: 'У задачи ' + id + ' нет шагов плана. Добавь их: tasks action=update id=' + id + ' text="название\n[ ] шаг 1\n[ ] шаг 2".' };
    }
    const want = input.step ?? input.index ?? input.number;
    const needle = String(want ?? '').trim();
    if (!needle) return { summary: 'Укажи номер шага (с 1) или часть его текста: tasks action=step id=' + id + ' step=1 done=true.' };
    const byNum = /^\d+$/.test(needle) ? Number(needle) : NaN;
    const target =
      Number.isFinite(byNum) && byNum >= 1 && byNum <= steps.length
        ? steps[byNum - 1]
        : steps.find((s) => s.text.toLowerCase().includes(needle.toLowerCase()));
    if (!target) {
      return { summary: 'Шаг «' + needle + '» в задаче ' + id + ' не найден. Шаги: ' + steps.map((s) => s.index + '. ' + s.text).join('; ') + '.' };
    }
    const mark = typeof input.done === 'boolean' ? input.done : !target.done;
    const lineIdx = target.index; // строки задачи: 0 — название, далее шаги
    const oldLine = lines[lineIdx] ?? '';
    const cleanStep = oldLine.replace(STEP_RE, '').trim();
    lines[lineIdx] = (mark ? '[x] ' : '[ ] ') + cleanStep;
    const updated = vmUpdateTask(id, lines.join('\n'));
    if (!updated) return { summary: 'Не удалось сохранить шаг задачи ' + id + '.' };
    const all = stepsOf(updated);
    const done = all.filter((s) => s.done).length;
    const nowAllDone = done === all.length;
    return {
      summary:
        'Шаг ' + target.index + ' «' + cleanStep.slice(0, 80) + '» ' + (mark ? 'выполнен' : 'возвращён в работу') +
        '. В задаче ' + id + ' шагов ' + done + '/' + all.length +
        (nowAllDone && !updated.done ? ' — все шаги закрыты, отметь задачу: tasks action=done id=' + id + ' done=true.' : '') + '.'
    };
  }

  if (action === 'done' || action === 'complete' || action === 'toggle') {
    if (!id) return { summary: 'Укажи id задачи (список: tasks action=list).' };
    const cur = findTask(id);
    if (!cur) return { summary: 'Задачи ' + id + ' нет. Список: tasks action=list.' };
    const want = typeof input.done === 'boolean' ? input.done : !cur.done;
    vmToggleTask(id, want);
    const steps = stepsOf(cur);
    const notes: string[] = [];
    if (want && steps.length && steps.some((s) => !s.done)) {
      notes.push('в плане осталось незакрытых шагов: ' + steps.filter((s) => !s.done).length);
    }
    if (!want && steps.length && steps.every((s) => s.done)) {
      notes.push('все шаги отмечены выполненными — при необходимости сними отметку с нужного: tasks action=step id=' + id + ' step=<номер> done=false');
    }
    return {
      summary:
        'Задача ' + id + ' «' + titleOf(cur).slice(0, 80) + '» ' + (want ? 'отмечена выполненной' : 'снова в работе') +
        (notes.length ? ' (' + notes.join('; ') + ')' : '') + '.'
    };
  }

  if (action === 'remove' || action === 'delete' || action === 'clear') {
    if (action === 'clear' || input.clear === true) {
      const before = vmTasks().length;
      const after = vmRemoveTask().length;
      return { summary: 'Убрал выполненные задачи: осталось ' + after + ' из ' + before + '.' };
    }
    const rid = id || deleteId;
    if (!rid) return { summary: 'Укажи id задачи для удаления (или action=clear — убрать выполненные).' };
    const cur = findTask(rid);
    if (!cur) return { summary: 'Задачи ' + rid + ' нет. Список: tasks action=list.' };
    vmRemoveTask(rid);
    return { summary: 'Удалил задачу ' + rid + ' «' + titleOf(cur).slice(0, 80) + '».' };
  }

  return {
    summary:
      'Не знаю действие «' + action + '» у tasks. Доступно: list, plan (title, steps), add (text), step (id, step, done), done (id, done), update (id, text), remove (id), clear, progress. (случайный ' + ts() + ')'
  };
}
