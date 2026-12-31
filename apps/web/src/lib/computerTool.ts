/**
 * Инструмент агента «computer» — компьютер пользователя: снимок экрана, мышь и
 * клавиатура, запуск программ, список окон и терминал. Живёт вне TOOLS / toolContract()
 * (отдельная схема, как dev, kit, browser), поэтому контракт ядра не растёт.
 * Работает, когда Project Tor запущен на компьютере (личный сервер); из облака
 * инструмент честно отвечает, что компьютер не на связи.
 */
import type { ShownFile, ToolSchema } from '@panel/core';
import { computerAction, computerStatus } from './wsApi';
import { digestConsoleSummary } from './consoleLog';
import { mapNoteCommand, scheduleMapSync } from './projectMap';

export const COMPUTER_TOOL_SCHEMA: ToolSchema = {
  name: 'computer',
  description:
'Компьютер пользователя. batch — несколько действий подряд одним вызовом: steps: [{action:"launch",app:"…"},{action:"wait",ms:800},{action:"click",x,y},{action:"type",text:"…"},{action:"key",key:"enter"},{action:"screenshot"}] — выполнит по порядку и вернёт сводку и последний снимок; ' +
    'exec — команда в терминале (cmd, cwd — папка, по умолчанию домашняя); exec с background:true — запустить долгую команду (бот, сервер, watch) в фоне: сразу вернёт id, процесс работает сам; procs — список фоновых процессов, proc_logs (id, lines) — логи, proc_stop (id) — остановить; ' +
    'Фоновый режим (не трогает мышь, курсор и активное окно пользователя): iso_browser — свой headless-браузер для сайтов (op: open — url, shot — снимок, click — selector/text/x/y, type — selector/text, key, scroll, text, back/forward/reload, status, close; параметры url, selector, op); iso_windows — список окон (hwnd/title/размер), iso_tree — дерево элементов UI Automation (window: title или hwnd, max), iso_invoke — нажать элемент (window, index из iso_tree), iso_set — вписать текст в поле (window, index, text), iso_shot — снимок окна в фоне (window), iso_click — клик в окне по x,y от окна, iso_launch — запустить программу свёрнутой (path, args); ' +
    'launch — открыть программу, сайт или файл по названию («хром», «телеграм», «калькулятор», «ютуб», путь, ссылка); ' +
    'args — аргументы программы; apps — найти программы по слову (q); screenshot — снимок экрана; ' +
    'click/move/scroll/type/key — мышь и клавиатура (key: "ctrl+c", "enter"); wait (ms) — пауза; ' +
    'windows — окна; steps — только ввод подряд.',
  input_schema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'launch | batch | wait | apps | screenshot | click | move | scroll | type | key | steps | windows | exec | procs | proc_logs | proc_stop'
      },
      x: { type: 'number', description: 'Координата X по снимку экрана' },
      y: { type: 'number', description: 'Координата Y по снимку экрана' },
      button: { type: 'string', description: 'left | right | middle (click)' },
      double: { type: 'boolean', description: 'Двойной клик (click)' },
      dir: { type: 'string', description: 'up | down (scroll)' },
      amount: { type: 'number', description: 'Щелчков колеса (scroll)' },
      text: { type: 'string', description: 'Текст для набора (type)' },
      key: { type: 'string', description: 'Сочетание: ctrl+c, enter (key)' },
      app: { type: 'string', description: 'Программа, файл или ссылка (launch): «хром», «телеграм», «калькулятор», «ютуб», путь' },
      args: { type: 'array', items: { type: 'string' }, description: 'Аргументы программы (launch)' },
      q: { type: 'string', description: 'Слово для поиска установленных программ (apps)' },
      cmd: { type: 'string', description: 'Команда терминала (exec)' },
      cwd: { type: 'string', description: 'Папка, где выполнить команду (exec): путь на компьютере, по умолчанию домашняя папка' },
      timeoutMs: { type: 'number', description: 'Лимит времени, мс (exec)' },
      background: { type: 'boolean', description: 'true — запустить в фоне, не ждать конца (exec)' },
      id: { type: 'string', description: 'Id фонового процесса (proc_logs, proc_stop)' },
      lines: { type: 'number', description: 'Строк логов (proc_logs, по умолчанию 120)' },
      steps: {
        type: 'array',
        description: 'Действия подряд: [{action:"click",x,y}]',
        items: { type: 'object' }
      },
      op: { type: 'string', description: 'Операция изолированного браузера: open | shot | click | type | key | scroll | text | back | forward | reload | status | close' },
      url: { type: 'string', description: 'Адрес для iso_browser open' },
      selector: { type: 'string', description: 'CSS-селектор элемента (iso_browser click/type)' },
      window: { type: 'string', description: 'Заголовок или hwnd окна для iso_tree/iso_shot/iso_invoke/iso_set/iso_click' },
      index: { type: 'number', description: 'Номер элемента i из iso_tree (iso_invoke/iso_set)' },
      path: { type: 'string', description: 'Путь к программе (iso_launch)' },
      full: { type: 'boolean', description: 'true — снимок всей страницы (iso_browser shot)' },
      ms: { type: 'number', description: 'Пауза для wait, мс' }
    },
    required: ['action']
  }
};

export interface ComputerHooks {
  onShow?: (item: ShownFile) => void;
}

export interface ComputerOut {
  summary: string;
  /** data URL снимка экрана — уходит модели, чтобы она видела экран. */
  image?: string;
  /** launch: программа найдена и запущена. */
  opened?: boolean;
  /** launch: название программы, которую открыли (или разрешили). */
  name?: string;
  /** launch: похожие программы, если название неоднозначное. */
  candidates?: string[];
}

/** Масштаб последнего снимка: пиксели снимка → пиксели экрана (для кликов). */
let shotScale = { x: 1, y: 1 };

function num(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function scaledX(v: unknown): number | undefined {
  const n = num(v);
  return n === undefined ? undefined : Math.round(n * shotScale.x);
}

function scaledY(v: unknown): number | undefined {
  const n = num(v);
  return n === undefined ? undefined : Math.round(n * shotScale.y);
}

function normAct(a: string): string {
  const s = a.toLowerCase();
  if (s === 'rightclick' || s === 'right-click') return 'rightclick';
  if (s === 'doubleclick' || s === 'double-click' || s === 'dblclick') return 'doubleclick';
  if (s === 'wheel') return 'wheel';
  if (s === 'type' || s === 'text' || s === 'input') return 'type';
  if (s === 'key' || s === 'press' || s === 'hotkey') return 'key';
  if (s === 'open' || s === 'start' || s === 'run' || s === 'program' || s === 'launchapp' || s === 'launch_app' || s === 'quickopen' || s === 'quick_open') return 'launch';
  if (s === 'apps' || s === 'applications' || s === 'programs' || s === 'installed' || s === 'find' || s === 'find_apps' || s === 'findapps' || s === 'search_apps' || s === 'list_apps' || s === 'listapps') return 'apps';
  if (s === 'cmd' || s === 'terminal' || s === 'shell' || s === 'exec_bg' || s === 'execbg' || s === 'bg' || s === 'background' || s === 'run_bg' || s === 'runbg' || s === 'detach') return 'exec';
  if (s === 'procs' || s === 'proc_list' || s === 'processes' || s === 'bg_procs' || s === 'proc' || s === 'list_procs') return 'procs';
  if (s === 'proc_logs' || s === 'proclogs' || s === 'bg_logs' || s === 'logs') return 'proc_logs';
  if (s === 'proc_stop' || s === 'procstop' || s === 'bg_stop' || s === 'stop' || s === 'kill') return 'proc_stop';
  if (s === 'shot' || s === 'screen') return 'screenshot';
  return s;
}

/** Одно действие ввода из аргументов модели → шаг для сервера (координаты уже в пикселях экрана). */
function toStep(input: Record<string, unknown>): Record<string, unknown> | null {
  const act = normAct(String(input.action ?? input.type ?? ''));
  if (act === 'click' || act === 'rightclick' || act === 'doubleclick') {
    const step: Record<string, unknown> = { action: 'click' };
    if (act === 'rightclick') step.button = 'right';
    else if (input.button) step.button = String(input.button);
    if (act === 'doubleclick' || input.double) step.double = true;
    const x = scaledX(input.x);
    const y = scaledY(input.y);
    if (x !== undefined && y !== undefined) {
      step.x = x;
      step.y = y;
    }
    return step;
  }
  if (act === 'move') {
    const x = scaledX(input.x);
    const y = scaledY(input.y);
    if (x === undefined || y === undefined) return null;
    return { action: 'move', x, y };
  }
  if (act === 'scroll' || act === 'wheel') {
    const d = String(input.dir ?? input.direction ?? 'down').toLowerCase();
    const amt = num(input.amount);
    return { action: 'scroll', dir: d === 'up' ? 'up' : 'down', ...(amt !== undefined ? { amount: amt } : {}) };
  }
  if (act === 'type') {
    const text = String(input.text ?? input.value ?? input.content ?? '');
    if (!text) return null;
    return { action: 'type', text };
  }
  if (act === 'key') {
    const key = String(input.key ?? input.combo ?? input.keys ?? '').trim();
    if (!key) return null;
    return { action: 'key', key };
  }
  return null;
}

function stepText(step: Record<string, unknown>): string {
  const a = String(step.action ?? '');
  if (a === 'click') {
    const b = String(step.button ?? 'left');
    const what = b === 'right' ? 'клик правой кнопкой' : b === 'middle' ? 'клик средней кнопкой' : step.double ? 'двойной клик' : 'клик';
    return step.x !== undefined ? what + ' в (' + step.x + ', ' + step.y + ')' : what;
  }
  if (a === 'move') return 'мышь в (' + step.x + ', ' + step.y + ')';
  if (a === 'scroll') return 'прокрутка ' + (step.dir === 'up' ? 'вверх' : 'вниз') + ' ×' + (step.amount ?? 3);
  if (a === 'type') {
    const t = String(step.text ?? '');
    return 'набран текст «' + (t.length > 60 ? t.slice(0, 60) + '…' : t) + '»';
  }
  if (a === 'key') return 'нажаты клавиши ' + String(step.key ?? '');
  return a;
}

function isOffline(msg: string): boolean {
  return /not found|404|Неверный ответ сервера|Сервер не отвечает|Failed to fetch|Load failed/i.test(msg);
}

export async function runComputerAction(input: Record<string, unknown>, hooks?: ComputerHooks): Promise<ComputerOut> {
  const action = normAct(String(input.action ?? '').trim());
  try {
    if (action.startsWith('iso_')) {
      const r = await computerAction({ ...input, action });
      if (r.ok === false) return { summary: 'Фоновый режим: ' + String(r.error ?? 'ошибка') };
      if (action === 'iso_windows') {
        const wins = Array.isArray(r.windows) ? (r.windows as Record<string, unknown>[]) : [];
        if (!wins.length) return { summary: 'Фоновые окна не найдены.' };
        return {
          summary:
            'Окна для фоновой работы (' + wins.length + '):\n' +
            wins.slice(0, 30).map((w) => '- ' + String(w.title || '(без названия)') + ' [hwnd ' + String(w.hwnd ?? '') + ', ' + String(w.w ?? w.width ?? '?') + '×' + String(w.h ?? w.height ?? '?') + (w.visible === false ? ', скрыто' : '') + ']').join('\n')
        };
      }
      if (action === 'iso_tree') {
        const els = Array.isArray(r.elements) ? (r.elements as Record<string, unknown>[]) : [];
        const winInfo = r.window && typeof r.window === 'object' ? (r.window as Record<string, unknown>) : {};
        if (!els.length) return { summary: 'В окне «' + String(winInfo.title ?? '') + '» не нашлось элементов UI Automation.' };
        return {
          summary:
            'Элементы окна «' + String(winInfo.title ?? '') + '» (hwnd ' + String(winInfo.hwnd ?? '') + ', всего ' + els.length + '):\n' +
            els.slice(0, 120).map((e) => {
              const pat = Array.isArray(e.pat) && e.pat.length ? ' [' + (e.pat as unknown[]).join(',') + ']' : '';
              const nm = String(e.name ?? '').trim();
              return String(e.i ?? '') + '. ' + String(e.type ?? '') + (nm ? ' «' + nm + '»' : '') + (e.id ? ' #' + String(e.id) : '') + ' (' + String(e.w ?? 0) + '×' + String(e.h ?? 0) + ')' + pat;
            }).join('\n')
        };
      }
      if (r.image) {
        const image = String(r.image);
        const mime = String(r.mime ?? 'image/jpeg');
        const winInfo = r.window && typeof r.window === 'object' ? (r.window as Record<string, unknown>) : {};
        const caption = action === 'iso_browser' ? 'Изолированный браузер' : 'Окно в фоне' + (winInfo.title ? ': ' + String(winInfo.title) : '');
        hooks?.onShow?.({ kind: 'image', name: action === 'iso_browser' ? 'Изолированный браузер.jpg' : 'Снимок окна.jpg', mime, url: image, caption });
        return {
          summary:
            (action === 'iso_browser' ? 'Снимок изолированного браузера' : 'Снимок окна в фоне') +
            ' показан и приложен тебе.' +
            (r.width && r.height ? ' Размер ' + String(r.width) + '×' + String(r.height) + '.' : '') +
            (r.url ? ' Страница: ' + String(r.url) + (r.title ? ' — ' + String(r.title) : '') + '.' : '') +
            (action === 'iso_browser' ? ' Клик/ввод делай в изолированном браузере (по selector/text или x,y этого снимка).' : ' Клик по элементу — iso_invoke, поле — iso_set (индекс из iso_tree).'),
          image
        };
      }
      if (action === 'iso_browser') {
        const op = String(input.op ?? '').toLowerCase() || 'status';
        if (op === 'open' || op === 'goto' || op === 'navigate') {
          const txt = String(r.text ?? '').replace(/\s+/g, ' ').trim();
          return { summary: 'Изолированный браузер открыл ' + String(r.url ?? '') + (r.title ? ' — «' + String(r.title) + '»' : '') + (txt ? '.\n' + txt.slice(0, 1400) : '') };
        }
        if (op === 'text' || op === 'read') {
          return { summary: 'Страница ' + String(r.url ?? '') + ' — «' + String(r.title ?? '') + '»:\n' + String(r.text ?? '').slice(0, 6000) };
        }
        if (op === 'click' || op === 'rightclick' || op === 'doubleclick') return { summary: 'В изолированном браузере: ' + op + ' в (' + String(r.x ?? '') + ', ' + String(r.y ?? '') + ')' + (r.target ? ' по «' + String(r.target) + '»' : '') + '.' };
        if (op === 'type' || op === 'fill' || op === 'input') return { summary: 'В изолированном браузере введён текст (' + String(r.length ?? 0) + ' симв.).' };
        if (op === 'key' || op === 'press') return { summary: 'В изолированном браузере нажато: ' + String(r.key ?? '') + '.' };
        if (op === 'scroll') return { summary: 'Изолированный браузер прокручен (' + String(r.dy ?? 0) + ').' };
        if (op === 'close' || op === 'stop') return { summary: 'Изолированный браузер закрыт.' };
        if (op === 'status') return { summary: r.running ? 'Изолированный браузер открыт: ' + String(r.url ?? '') + (r.title ? ' — ' + String(r.title) : '') + '.' : 'Изолированный браузер не запущен.' };
        return { summary: 'Изолированный браузер: ' + op + ' выполнено.' };
      }
      if (action === 'iso_invoke') return { summary: 'В окне в фоне нажат элемент (' + String(r.how ?? 'invoke') + ').' };
      if (action === 'iso_set') return { summary: 'В окне в фоне поле заполнено (' + String(r.how ?? 'value') + ').' };
      if (action === 'iso_click') return { summary: 'В окне в фоне клик по координатам.' };
      if (action === 'iso_launch') return { summary: 'Программа запущена свёрнутой' + (r.pid ? ' (pid ' + String(r.pid) + ')' : '') + '.' };
      return { summary: 'Фоновый режим выполнен.' };
    }
    if (action === 'screenshot') {
      const r = await computerAction({ action: 'screenshot' });
      if (!r.ok) return { summary: 'Снимок экрана не получился: ' + String(r.error ?? 'ошибка') };
      const image = String(r.image ?? '');
      const mime = String(r.mime ?? 'image/jpeg');
      const w = Number(r.width) || 0;
      const h = Number(r.height) || 0;
      const sw = Number(r.screenWidth) || w;
      const sh = Number(r.screenHeight) || h;
      shotScale = { x: w > 0 && sw > 0 ? sw / w : 1, y: h > 0 && sh > 0 ? sh / h : 1 };
      const name = mime === 'image/png' ? 'Снимок экрана.png' : 'Снимок экрана.jpg';
      hooks?.onShow?.({ kind: 'image', name, mime, url: image, caption: 'Снимок экрана' });
      const scaled = Math.abs(shotScale.x - 1) > 0.01 || Math.abs(shotScale.y - 1) > 0.01;
      const size = w && h ? ' Снимок ' + w + '×' + h + (scaled ? ' (экран ' + sw + '×' + sh + ')' : '') + '.' : '';
      return {
        summary:
          'Снимок экрана показан в чате и приложен тебе.' +
          size +
          ' Координаты x, y для click/move указывай в пикселях этого снимка — на экран они пересчитываются сами.',
        image
      };
    }
    if (action === 'click' || action === 'rightclick' || action === 'doubleclick' || action === 'move' || action === 'type' || action === 'key' || action === 'scroll' || action === 'wheel') {
      const step = toStep(input);
      if (!step) {
        return { summary: 'Не хватает параметров для ' + action + ': move — нужны x и y; type — text; key — key.' };
      }
      const r = await computerAction({ action: 'input', steps: [step] });
      if (!r.ok) return { summary: 'Компьютер не выполнил действие: ' + String(r.error ?? 'ошибка') };
      return { summary: 'Готово: ' + stepText(step) + '.' };
    }
    if (action === 'wait' || action === 'sleep' || action === 'pause') {
      const ms = Math.max(0, Math.min(15000, Number(input.ms ?? input.timeoutMs ?? input.amount) || 500));
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { summary: 'Подождал ' + ms + ' мс.' };
    }
    if (action === 'batch' || action === 'actions' || action === 'sequence' || action === 'multi') {
      const raw = Array.isArray(input.steps)
        ? (input.steps as unknown[])
        : Array.isArray(input.actions)
          ? (input.actions as unknown[])
          : [];
      if (!raw.length) {
        return {
          summary:
            'В batch нет действий: передай steps — массив вида [{action:"launch",app:"…"},{action:"wait",ms:800},{action:"click",x,y},{action:"type",text:"…"},{action:"key",key:"enter"},{action:"screenshot"}].'
        };
      }
      const parts: string[] = [];
      let image: string | undefined;
      let okCount = 0;
      const limit = Math.min(raw.length, 20);
      for (let i = 0; i < limit; i++) {
        const a = (raw[i] && typeof raw[i] === 'object' ? raw[i] : {}) as Record<string, unknown>;
        const sub = normAct(String(a.action ?? a.type ?? ''));
        if (sub === 'batch' || sub === 'actions' || sub === 'sequence' || sub === 'multi') {
          parts.push(i + 1 + ') batch → вложенный batch пропущен');
          continue;
        }
        const r = await runComputerAction(a, hooks);
        const line = r.summary.replace(/\s+/g, ' ').trim();
        parts.push(i + 1 + ') ' + (line.length > 200 ? line.slice(0, 200) + '…' : line));
        if (r.image) image = r.image;
        const stop = /не на связи|Компьютер не ответил|не выполнил|Не удалось запустить|Снимок экрана не получился/i.test(r.summary);
        if (stop) break;
        okCount++;
      }
      const tail = raw.length > 20 ? ' Выполнены первые 20 из ' + raw.length + '.' : '';
      const pic = image ? ' Последний снимок экрана приложен.' : '';
      return {
        summary: 'Пакет computer: выполнено действий ' + okCount + ' из ' + Math.min(raw.length, 20) + ':' + tail + pic + '\n' + parts.join('\n'),
        ...(image ? { image } : {})
      };
    }
    if (action === 'steps') {
      const raw = Array.isArray(input.steps) ? (input.steps as Record<string, unknown>[]) : [];
      const steps: Record<string, unknown>[] = [];
      for (const s of raw) {
        const st = toStep((s ?? {}) as Record<string, unknown>);
        if (st) steps.push(st);
      }
      if (!steps.length) {
        return { summary: 'В steps нет понятных действий — нужны move, click, scroll, type или key.' };
      }
      const r = await computerAction({ action: 'input', steps });
      if (!r.ok) return { summary: 'Компьютер не выполнил действия: ' + String(r.error ?? 'ошибка') };
      return { summary: 'Выполнено действий: ' + steps.length + ' — ' + steps.map(stepText).join('; ') + '.' };
    }
    if (action === 'launch') {
      const app = String(input.app ?? input.program ?? input.target ?? input.name ?? input.query ?? '').trim();
      if (!app) {
        return { summary: 'Не указано, что запустить: передай app — название программы («хром», «телеграм», «калькулятор», «ютуб»), путь к файлу или ссылку.' };
      }
      const args = Array.isArray(input.args) ? (input.args as unknown[]).map((a) => String(a)) : [];
      const r = await computerAction({ action: 'launch', app, args });
      if (!r.ok) {
        const cand = Array.isArray(r.candidates) ? (r.candidates as unknown[]).map((c) => String(c)).filter(Boolean) : [];
        if (cand.length) {
          return {
            summary:
              'Не понял точно, что открыть из «' + app + '». Похожие программы: ' + cand.slice(0, 6).join(', ') + '. Уточни название и вызови launch снова.',
            candidates: cand.slice(0, 6)
          };
        }
        return { summary: 'Не удалось запустить «' + app + '»: ' + String(r.error ?? 'ошибка') };
      }
      const opened = String(r.name ?? app);
      return { summary: 'Запустил: ' + opened + '.', opened: true, name: opened };
    }
    if (action === 'apps') {
      const q = String(input.q ?? input.query ?? input.app ?? input.name ?? '').trim();
      const r = await computerAction({ action: 'apps', q });
      if (!r.ok) return { summary: 'Список программ не получен: ' + String(r.error ?? 'ошибка') };
      const list = Array.isArray(r.apps) ? (r.apps as { name?: string }[]) : [];
      if (!list.length) {
        return { summary: q ? 'Среди установленных программ нет похожих на «' + q + '».' : 'Установленные программы не найдены.' };
      }
      const lines = list.slice(0, 24).map((a) => '- ' + String(a.name ?? '?'));
      return { summary: (q ? 'Похожие программы на «' + q + '»' : 'Установленные программы') + ' (' + list.length + '):\n' + lines.join('\n') };
    }
    if (action === 'windows' || action === 'list' || action === 'list_windows' || action === 'listwindows') {
      const r = await computerAction({ action: 'windows' });
      if (!r.ok) return { summary: 'Список окон не получен: ' + String(r.error ?? 'ошибка') };
      const list = Array.isArray(r.windows) ? (r.windows as { name?: string; title?: string }[]) : [];
      if (!list.length) return { summary: 'Открытых окон не видно' + (r.note ? ' (' + String(r.note) + ')' : '') + '.' };
      const lines = list.slice(0, 20).map((w) => {
        const title = String(w.title ?? '').trim();
        const nm = String(w.name ?? '').trim();
        return '- ' + (title || nm || '?') + (title && nm ? ' — ' + nm : '');
      });
      return { summary: 'Открытые окна (' + list.length + '):\n' + lines.join('\n') };
    }
    if (action === 'exec') {
      const cmd = String(input.cmd ?? input.command ?? '').trim();
      if (!cmd) return { summary: 'Пустая команда: передай cmd — что выполнить в терминале.' };
      const cwd = String(input.cwd ?? input.dirname ?? '').trim();
      const rawAct = String(input.action ?? '').toLowerCase();
      const wantBg =
        input.background === true ||
        input.background === 1 ||
        input.background === 'true' ||
        input.background === '1' ||
        input.detach === true ||
        ['bg', 'background', 'exec_bg', 'execbg', 'run_bg', 'runbg', 'detach'].includes(rawAct);
      if (wantBg) {
        const b = await computerAction({ action: 'exec', cmd, ...(cwd ? { cwd } : {}), background: true });
        if (b.ok === false) return { summary: 'Не удалось запустить в фоне: ' + String(b.error ?? 'ошибка') };
        try {
          mapNoteCommand(cmd, String(b.cwd ?? cwd ?? ''), 'computer');
        } catch {
          /* журнал карты не должен ломать терминал */
        }
        scheduleMapSync(900);
        const label = cmd.length > 90 ? cmd.slice(0, 90) + '…' : cmd;
        const id = String(b.id ?? '');
        return {
          summary:
            'Запущено в фоне: процесс ' + id + ' — ' + label + ' (папка: ' + String(b.cwd ?? cwd ?? 'домашняя') + ').\n' +
            'Команда не ждёт завершения: процесс работает сам. Логи — computer action=proc_logs id=' + id +
            '; список — computer action=procs; остановить — computer action=proc_stop id=' + id + '.'
        };
      }
      const r = await computerAction({ action: 'exec', cmd, ...(cwd ? { cwd } : {}), ...(input.timeoutMs ? { timeoutMs: Number(input.timeoutMs) } : {}) });
      try {
        if (r.ok !== false) mapNoteCommand(cmd, String(r.cwd ?? cwd ?? ''), 'computer');
      } catch {
        /* журнал карты не должен ломать терминал */
      }
      if (r.ok !== false) scheduleMapSync(900);
      const code = r.code;
      const dur = Number(r.durationMs) || 0;
      const out = (String(r.stdout ?? '') + (r.stderr ? '\n' + String(r.stderr) : '')).trim();
      const label = cmd.length > 90 ? cmd.slice(0, 90) + '…' : cmd;
      const failed = !r.timedOut && code !== 0;
      const where = r.cwd ? ' (папка: ' + String(r.cwd) + ')' : '';
      const head = r.timedOut
        ? 'Терминал: ' + label + where + ' — не уложилась в отведённое время и остановлена'
        : 'Терминал: ' + label + where + (failed ? ' — ОШИБКА' : '') + ', код ' + (code === null || code === undefined ? '—' : String(code)) + ', за ' + (dur / 1000).toFixed(1) + ' с';
      if (!out) return { summary: head + ' — вывода нет' };
      return { summary: head + ':\n' + (await digestConsoleSummary('computer-exec', out)) };
    }
    if (action === 'procs') {
      const r = await computerAction({ action: 'procs' });
      if (r.ok === false) return { summary: 'Список фоновых процессов не получен: ' + String(r.error ?? 'ошибка') };
      const list = Array.isArray(r.procs) ? (r.procs as Record<string, unknown>[]) : [];
      if (!list.length) return { summary: 'Фоновых процессов на компьютере нет.' };
      const lines = list.slice(-20).map((p) => {
        const st = String(p.status ?? '') + (p.exitCode !== null && p.exitCode !== undefined ? ', код ' + String(p.exitCode) : '');
        return '- ' + String(p.id ?? '?') + ' [' + st + '] ' + String(p.cmd ?? '') + ' (папка: ' + String(p.cwd ?? '') + ', строк логов: ' + String(p.lines ?? 0) + ')';
      });
      return { summary: 'Фоновые процессы на компьютере (' + list.length + '):\n' + lines.join('\n') };
    }
    if (action === 'proc_logs') {
      const id = String(input.id ?? input.proc ?? input.procId ?? '').trim();
      const lines = Math.max(1, Math.min(500, Number(input.lines) || 120));
      const r = await computerAction({ action: 'proc_logs', ...(id ? { id } : {}), lines });
      if (r.ok === false) return { summary: 'Логи не получены: ' + String(r.error ?? 'ошибка') };
      const out = Array.isArray(r.lines) ? (r.lines as unknown[]).map((l) => String(l)).join('\n') : '';
      const head =
        'Фоновый процесс ' + String(r.id ?? id ?? '') + ' [' + String(r.status ?? '') +
        (r.exitCode !== null && r.exitCode !== undefined ? ', код ' + String(r.exitCode) : '') + '] — ' +
        String(r.cmd ?? '') + ' (папка: ' + String(r.cwd ?? '') + ')';
      if (!out) return { summary: head + ' — вывода пока нет.' };
      return { summary: head + ':\n' + (await digestConsoleSummary('computer-proc', out)) };
    }
    if (action === 'proc_stop') {
      const id = String(input.id ?? input.proc ?? input.procId ?? '').trim();
      const r = await computerAction({ action: 'proc_stop', ...(id ? { id } : {}) });
      if (r.ok === false) return { summary: 'Не удалось остановить: ' + String(r.error ?? 'ошибка') };
      return { summary: 'Фоновый процесс ' + String(r.id ?? id ?? '') + ' остановлен.' };
    }
    if (action === 'status') {
      const r = await computerStatus();
      return { summary: 'Компьютер на связи: ' + JSON.stringify(r) };
    }
    return {
      summary:
        'Неизвестное действие computer: ' +
        action +
        '. Доступно: launch, batch, wait, apps, screenshot, click, move, scroll, type, key, steps, windows, exec (background:true — в фоне), procs, proc_logs, proc_stop.'
    };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (isOffline(msg)) {
      return { summary: 'Компьютер не на связи: управление доступно, когда Project Tor запущен на компьютере (личный сервер).' };
    }
    return { summary: 'Компьютер не ответил: ' + msg.slice(0, 300) };
  }
}
