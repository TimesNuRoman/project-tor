/**
 * Ядро приложения под управлением агента: мини-чат (и агент основного окна) шлют
 * команды через appBridge, а выполняются они здесь — в основном окне Project Tor,
 * где живут проекты, редактор и интерфейс. Никакой мыши и ОС: нажатия идут по
 * настоящим кнопкам приложения, проекты открываются и создаются теми же путями,
 * что и из окна «Проекты».
 */
import { findProjectRef, isBridgeModel, isLocalModel, type Document } from '@panel/core';
import { emptyDoc, useEditor } from '../state';
import { useCloud } from './cloud';
import { api } from './api';
import { registerAppBridge, type AppCommandResult } from './appBridge';
import {
  createLocalProject,
  deleteLocalProject,
  duplicateLocalProject,
  preserveCurrentWork,
  setLocalActiveId,
  updateLocalProject
} from './persist';
import { collectProjectRefs, runProjectAction } from './projectTool';
import { dropChatScope, syncChatScope } from './chat';
import { runAgent, runToolOnDoc } from './agent';
import { PERSONAS } from './agents';
import { captureSheet } from './canvasCapture';
import { hasKeyForModel } from './providers';

const SCREENS: Record<string, { label: string; hash: string }> = {
  home: { label: 'Главная', hash: '#/' },
  projects: { label: 'Проекты', hash: '#/app/projects' },
  editor: { label: 'Редактор', hash: '#/app/editor' },
  settings: { label: 'Настройки', hash: '#/app/settings' },
  integrations: { label: 'Интеграции', hash: '#/app/integrations' },
  storage: { label: 'Хранилище', hash: '#/app/storage' },
  forum: { label: 'Форум', hash: '#/app/forum' },
  library: { label: 'Библиотека', hash: '#/app/library' },
  notes: { label: 'Заметки', hash: '#/app/notes' },
  brand: { label: 'Брендбук', hash: '#/app/brand' },
  icons: { label: 'Иконки', hash: '#/app/icons' },
  dev: { label: 'Dev-среда', hash: '#/app/dev' }
};

const SCREEN_ALIASES: Record<string, string> = {
  главная: 'home',
  домой: 'home',
  проекты: 'projects',
  редактор: 'editor',
  'редактор кода': 'editor',
  настройки: 'settings',
  интеграции: 'integrations',
  хранилище: 'storage',
  форум: 'forum',
  библиотека: 'library',
  заметки: 'notes',
  брендбук: 'brand',
  иконки: 'icons',
  dev: 'dev',
  'dev-среда': 'dev'
};

function norm(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function screenLabel(hash: string): string {
  for (const s of Object.values(SCREENS)) {
    if (s.hash !== '#/' && hash.startsWith(s.hash)) return s.label;
  }
  if (hash.startsWith('#/mini')) return 'Мини-чат';
  return 'Главная';
}

function notifyProjects(): void {
  try {
    window.dispatchEvent(new Event('panel:projects-updated'));
  } catch {
    /* вне браузера */
  }
}

// ── Интерфейс: видимые элементы, подписи, нажатия и поля ────────────────────

const CLICKABLE =
  'button, a[href], [role="button"], [role="tab"], summary, input[type="submit"], input[type="button"]';

function isVisible(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
  if (Number(cs.opacity) === 0) return false;
  return true;
}

function elLabel(el: Element): string {
  const h = el as HTMLElement;
  const aria = el.getAttribute('aria-label') ?? '';
  const title = el.getAttribute('title') ?? '';
  const ph = el.getAttribute('placeholder') ?? '';
  const text = h.innerText ?? '';
  const val = el instanceof HTMLInputElement ? el.value : '';
  return String(aria || text || val || ph || title).replace(/\s+/g, ' ').trim().slice(0, 90);
}

function clickables(): HTMLElement[] {
  return [...document.querySelectorAll(CLICKABLE)].filter((x): x is HTMLElement => x instanceof HTMLElement && isVisible(x));
}

function visibleButtons(limit = 36): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const el of clickables()) {
    const label = elLabel(el);
    if (!label) continue;
    const key = norm(label);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= limit) break;
  }
  return out;
}

function fieldEls(): (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[] {
  return [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')].filter(
    (x): x is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
      (x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement || x instanceof HTMLSelectElement) &&
      isVisible(x)
  );
}

function fieldNames(el: Element): string[] {
  const parts: string[] = [];
  for (const attr of ['aria-label', 'placeholder', 'title', 'name', 'id']) {
    const v = el.getAttribute(attr);
    if (v) parts.push(v);
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    for (const l of el.labels ?? []) {
      const t = (l as HTMLElement).innerText;
      if (t) parts.push(String(t).slice(0, 120));
    }
  }
  return parts.map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function fieldLabel(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const ph = el.getAttribute('placeholder');
  if (ph) return ph;
  return fieldNames(el)[0] ?? elLabel(el) ?? el.tagName.toLowerCase();
}

function screenSummary(): string {
  const hash = location.hash || '#/';
  const btns = visibleButtons();
  const fields = fieldEls().map(fieldLabel).filter(Boolean);
  let s = 'Открыт экран «' + screenLabel(hash) + '» (' + hash + ').';
  if (btns.length) s += ' Кнопки: ' + btns.slice(0, 36).join('; ') + '.';
  if (fields.length) s += ' Поля: ' + [...new Set(fields)].slice(0, 16).join('; ') + '.';
  return s;
}

function scoreLabel(names: string[], want: string): number {
  let best = 0;
  for (const raw of names) {
    const n = norm(raw);
    if (!n) continue;
    if (n === want) best = Math.max(best, 3);
    else if (n.startsWith(want) || n.endsWith(want)) best = Math.max(best, 2);
    else if (n.includes(want) || (n.length >= 3 && want.includes(n))) best = Math.max(best, 1);
  }
  return best;
}

function findClickable(input: Record<string, unknown>): { el: HTMLElement | null; why: string } {
  const selector = String(input.selector ?? '').trim();
  const idxRaw = Number(input.index ?? 0);
  const idx = Number.isFinite(idxRaw) && idxRaw > 0 ? Math.round(idxRaw) : 0;
  if (selector) {
    let list: HTMLElement[] = [];
    try {
      list = [...document.querySelectorAll(selector)].filter(
        (x): x is HTMLElement => x instanceof HTMLElement && isVisible(x)
      );
    } catch {
      return { el: null, why: 'Некорректный CSS-селектор: ' + selector };
    }
    if (!list.length) return { el: null, why: 'По селектору «' + selector + '» ничего не видно.' };
    return { el: list[Math.min(idx, list.length - 1)], why: '' };
  }
  const want = norm(String(input.text ?? input.label ?? input.name ?? ''));
  if (!want) return { el: null, why: 'Укажи text (подпись кнопки) или selector.' };
  const scored: { el: HTMLElement; score: number; label: string }[] = [];
  for (const el of clickables()) {
    const label = elLabel(el);
    if (!label) continue;
    const score = scoreLabel([label], want);
    if (score) scored.push({ el, score, label });
  }
  scored.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  if (!scored.length) {
    return {
      el: null,
      why: 'Кнопка «' + String(input.text ?? '') + '» не нашлась. Видно: ' + (visibleButtons(24).join('; ') || 'ничего')
    };
  }
  const pick = scored[Math.min(idx, scored.length - 1)];
  return { el: pick.el, why: '' };
}

function findField(input: Record<string, unknown>): {
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  why: string;
} {
  const selector = String(input.selector ?? '').trim();
  const idxRaw = Number(input.index ?? 0);
  const idx = Number.isFinite(idxRaw) && idxRaw > 0 ? Math.round(idxRaw) : 0;
  if (selector) {
    let list: (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[] = [];
    try {
      list = [...document.querySelectorAll(selector)].filter(
        (x): x is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
          (x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement || x instanceof HTMLSelectElement) &&
          isVisible(x)
      );
    } catch {
      return { el: null, why: 'Некорректный CSS-селектор: ' + selector };
    }
    if (!list.length) return { el: null, why: 'По селектору «' + selector + '» поля не видно.' };
    return { el: list[Math.min(idx, list.length - 1)], why: '' };
  }
  const want = norm(String(input.text ?? input.label ?? input.field ?? ''));
  if (!want) return { el: null, why: 'Укажи text (подпись или placeholder поля) либо selector.' };
  const scored: { el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement; score: number; label: string }[] = [];
  for (const el of fieldEls()) {
    const label = fieldLabel(el);
    const score = scoreLabel(fieldNames(el), want);
    if (score) scored.push({ el, score, label });
  }
  scored.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  if (!scored.length) {
    return {
      el: null,
      why: 'Поле «' + String(input.text ?? '') + '» не нашлось. Поля: ' + (fieldEls().map(fieldLabel).join('; ') || 'нет')
    };
  }
  return { el: scored[Math.min(idx, scored.length - 1)].el, why: '' };
}

function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  if (el instanceof HTMLSelectElement) {
    const opt =
      [...el.options].find((o) => o.value === value) ??
      [...el.options].find((o) => norm(o.textContent ?? '') === norm(value));
    el.value = opt ? opt.value : value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const on = !/^(false|0|нет|off|no)$/i.test(norm(value));
    if (el.checked !== on) el.click();
    return;
  }
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function goScreen(target: string): { ok: boolean; summary: string } {
  const raw = norm(target);
  const key = SCREEN_ALIASES[raw] ?? raw;
  const s = SCREENS[key];
  if (!s) {
    return {
      ok: false,
      summary: 'Не знаю раздел «' + target + '». Доступно: ' + Object.keys(SCREENS).join(', ') + '.'
    };
  }
  if (location.hash !== s.hash) location.hash = s.hash;
  return { ok: true, summary: 'Открыл раздел «' + s.label + '» (' + s.hash + ').' };
}

// ── Проекты: список, открытие, создание, переименование, копия, удаление ────

async function projectsCommand(cmd: Record<string, unknown>): Promise<AppCommandResult> {
  const op = norm(String(cmd.op ?? cmd.operation ?? 'list')) || 'list';
  const doc = useEditor.getState().doc;

  if (op === 'list' || op === 'search') {
    const out = await runProjectAction('list', cmd, doc);
    return { ok: true, summary: out.summary };
  }
  if (op === 'current') {
    const out = await runProjectAction('current', cmd, doc);
    return { ok: true, summary: out.summary };
  }
  if (op === 'get' || op === 'show') {
    const out = await runProjectAction('get', cmd, doc);
    return { ok: true, summary: out.summary };
  }
  if (op === 'open' || op === 'switch') {
    const out = await runProjectAction('open', cmd, doc);
    const opened = /^Проект открыт/.test(out.summary);
    if (opened) {
      goScreen('editor');
      await sleep(220);
    }
    return { ok: opened, summary: out.summary + (opened ? ' Экран редактора открыт.' : '') };
  }

  if (op === 'create' || op === 'new' || op === 'add') {
    const title = String(cmd.title ?? cmd.name ?? '').trim() || 'Новый проект';
    const copyRaw = cmd.copy ?? cmd.fromCurrent;
    const copy = copyRaw === true || copyRaw === 'true' || copyRaw === 1 || copyRaw === '1';
    const cur = useEditor.getState().doc;
    const base = copy ? (JSON.parse(JSON.stringify(cur)) as Document) : emptyDoc();
    await preserveCurrentWork(cur);
    const cloud = useCloud.getState();
    const cloudOn = cloud.serverEnabled && !!cloud.token;
    if (cloudOn) {
      try {
        const created = await api.createProject(title);
        await api.saveProject(created.project.id, base, created.project.rev);
        await cloud.refresh();
        const loaded = await cloud.open(created.project.id);
        setLocalActiveId(null);
        useEditor.getState().loadDoc((loaded ?? base) as Document, 'создан проект');
        syncChatScope(true);
        notifyProjects();
        goScreen('editor');
        await sleep(220);
        return {
          ok: true,
          summary:
            'Создан облачный проект «' + title + '» (' + created.project.id + ') и открыт в редакторе.' +
            (copy ? ' В основу лёг текущий макет.' : '')
        };
      } catch (e) {
        return { ok: false, summary: 'Не удалось создать проект в облаке: ' + ((e as Error)?.message || 'ошибка') };
      }
    }
    try {
      const p = await createLocalProject(title, base);
      setLocalActiveId(p.id);
      useCloud.setState({ projectId: null, rev: 0 });
      useEditor.getState().loadDoc(base, 'создан проект');
      syncChatScope(true);
      notifyProjects();
      goScreen('editor');
      await sleep(220);
      return {
        ok: true,
        summary:
          'Создан проект «' + p.title + '» (' + p.id + ') и открыт в редакторе.' +
          (copy ? ' В основу лёг текущий макет.' : '')
      };
    } catch (e) {
      return { ok: false, summary: 'Не удалось создать проект: ' + ((e as Error)?.message || 'ошибка') };
    }
  }

  const key = String(cmd.id ?? cmd.name ?? cmd.project ?? '').trim();
  if (!key) {
    return {
      ok: false,
      summary: 'Укажи проект: id или название (список — projects op=list).'
    };
  }
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  const target = findProjectRef(refs, key);
  if (!target) {
    return {
      ok: false,
      summary: 'Проект «' + key + '» не найден. Доступные: ' + refs.map((r) => r.id + ' «' + r.title + '»').join(', ') + '.'
    };
  }

  if (op === 'rename') {
    const title = String(cmd.title ?? '').trim();
    if (!title) return { ok: false, summary: 'Для переименования нужен title — новое название.' };
    if (target.kind !== 'local') {
      return { ok: false, summary: 'Переименовать можно только локальный проект; «' + target.title + '» лежит в облаке.' };
    }
    updateLocalProject(target.id, { title });
    notifyProjects();
    await sleep(120);
    return { ok: true, summary: 'Проект «' + target.title + '» переименован в «' + title + '».' };
  }

  if (op === 'duplicate' || op === 'copy' || op === 'clone') {
    if (target.kind !== 'local') {
      return { ok: false, summary: 'Сделать копию можно только у локального проекта; «' + target.title + '» лежит в облаке.' };
    }
    const copy = await duplicateLocalProject(target.id);
    notifyProjects();
    await sleep(120);
    return copy
      ? { ok: true, summary: 'Создана копия «' + copy.title + '» (' + copy.id + ').' }
      : { ok: false, summary: 'Не удалось скопировать проект «' + target.title + '».' };
  }

  if (op === 'delete' || op === 'remove') {
    if (target.kind === 'local') {
      await deleteLocalProject(target.id);
      dropChatScope('lp:' + target.id);
      notifyProjects();
      syncChatScope();
      await sleep(120);
      return { ok: true, summary: 'Локальный проект «' + target.title + '» удалён из этого браузера (без корзины).' };
    }
    try {
      await api.deleteProject(target.id);
      dropChatScope('cl:' + target.id);
      const cloud = useCloud.getState();
      if (cloud.projectId === target.id) useCloud.setState({ projectId: null, rev: 0 });
      await cloud.refresh();
      syncChatScope();
      await sleep(120);
      return { ok: true, summary: 'Облачный проект «' + target.title + '» удалён с сервера (без корзины).' };
    } catch (e) {
      return { ok: false, summary: 'Не удалось удалить: ' + ((e as Error)?.message || 'ошибка') };
    }
  }

  return {
    ok: false,
    summary: 'Не знаю действие с проектом «' + op + '». Доступно: list, current, get, open, create, rename, duplicate, delete.'
  };
}

// ── Редактор открытого проекта: чтение и правки через инструменты ядра ─────

/** Инструменты редактора/доски, которые можно вызывать из мини-чата через app action=editor. */
const EDITOR_TOOLS = new Set([
  'read_canvas', 'list_nodes', 'get_node', 'list_sheets', 'switch_sheet', 'add_sheet', 'list_layers',
  'create_layer', 'assign_layer', 'set_layer', 'set_background',
  'add_frame', 'add_text', 'add_rect', 'add_ellipse', 'add_line', 'add_path', 'add_polygon', 'add_star',
  'add_nodes', 'add_slide', 'add_image', 'add_strokes', 'update_node', 'update_nodes', 'delete_node',
  'delete_nodes', 'move_node', 'move_nodes', 'duplicate_nodes', 'duplicate', 'rename_node', 'group',
  'ungroup', 'reorder', 'bring_to_front', 'send_to_back', 'align', 'distribute', 'arrange', 'apply_ops',
  'set_layout', 'select_nodes', 'move_to_sheet', 'list_notes', 'write_note',
  'code', 'html', 'css', 'part', 'canvas', 'zoom', 'fit', 'set_shadow', 'set_blur', 'set_gradient',
  'set_blend', 'set_spacing'
]);

async function editorCommand(cmd: Record<string, unknown>): Promise<AppCommandResult> {
  const toolName = norm(String(cmd.tool ?? ''));
  const op = norm(String(cmd.op ?? cmd.operation ?? ''));
  const st = useEditor.getState();
  const doc = st.doc;
  if (!toolName && (op === '' || op === 'state' || op === 'info' || op === 'look')) {
    const res = await runToolOnDoc(doc, 'read_canvas', {});
    return { ok: true, summary: res.summary };
  }
  if (!toolName) {
    return {
      ok: false,
      summary:
        'Укажи tool — инструмент редактора (read_canvas, list_nodes, list_sheets, add_text, add_rect, add_frame, update_node, delete_node, apply_ops, code и т. д.), либо op=state.'
    };
  }
  if (!EDITOR_TOOLS.has(toolName)) {
    return {
      ok: false,
      summary:
        'Инструмент «' + toolName + '» через редактор недоступен. Доступно: read_canvas, list_nodes, get_node, list_sheets, switch_sheet, add_sheet, add_text, add_rect, add_frame, update_node, delete_node, move_node, apply_ops, set_layout, list_notes, write_note, code, html, css, part и другие правки доски.'
    };
  }
  let args: Record<string, unknown> = {};
  if (cmd.args && typeof cmd.args === 'object' && !Array.isArray(cmd.args)) {
    args = { ...(cmd.args as Record<string, unknown>) };
  } else {
    // Поля команды кроме служебных тоже считаем аргументами инструмента редактора.
    for (const [k, v] of Object.entries(cmd)) {
      if (k === 'action' || k === 'op' || k === 'operation' || k === 'tool' || k === 'args') continue;
      args[k] = v;
    }
  }
  const before = JSON.stringify(doc);
  const res = await runToolOnDoc(doc, toolName, args);
  const changed = JSON.stringify(res.doc) !== before;
  if (changed) {
    st.commit(res.doc, 'мини-чат: ' + toolName);
    await sleep(140);
  }
  return {
    ok: true,
    summary: res.summary + (changed ? ' Правка внесена в открытый проект.' : '')
  };
}


// ── Агент проекта по команде из мини-чата: одна задача → итоговый ответ ──────

let projectAgentBusy = false;

/**
 * Поручить задачу агенту проекта в основном окне. Агент работает выбранной
 * моделью с полным набором инструментов проекта (доска, листы, код, заметки,
 * файлы), правки коммитятся в открытый проект, а наружу возвращается его итог.
 */
async function projectAgentCommand(cmd: Record<string, unknown>): Promise<AppCommandResult> {
  if (projectAgentBusy) {
    return { ok: false, summary: 'Агент проекта уже выполняет задачу — дождись её окончания.' };
  }
  const task = String(cmd.task ?? cmd.prompt ?? cmd.text ?? '').trim();
  if (!task) return { ok: false, summary: 'Укажи task — задачу для агента проекта.' };
  const projectKey = String(cmd.project ?? cmd.projectId ?? cmd.id ?? '').trim();
  if (projectKey) {
    const opened = await projectsCommand({ action: 'projects', op: 'open', id: projectKey });
    if (!opened.ok) return opened;
    await sleep(240);
  }
  const cloud = useCloud.getState();
  const model = String(cmd.model ?? '').trim() || cloud.chatModel || 'MiniMax-M3.1-Flash';
  const free = model.startsWith('pollinations/') || isLocalModel(model) || isBridgeModel(model);
  if (!free && !hasKeyForModel(model)) {
    return { ok: false, summary: 'Для модели ' + model + ' нужен ключ — он в настройках → ИИ-агент.' };
  }
  projectAgentBusy = true;
  try {
    const doc0 = useEditor.getState().doc;
    const result = await runAgent({
      messages: [{ role: 'user', content: task.slice(0, 12000) }],
      model,
      doc: doc0,
      personas: [PERSONAS[0]],
      multitask: cloud.multitask,
      branching: cloud.branching,
      reasoning: cloud.reasoning,
      noChitChat: true,
      getDoc: () => useEditor.getState().doc,
      onTool: (_agent, _step, nextDoc) => {
        useEditor.getState().commit(nextDoc, 'агент проекта');
      },
      captureShot: async (region) => {
        const d = useEditor.getState().doc;
        return d.nodes && d.nodes.length ? await captureSheet(d.size, 1100, region) : null;
      }
    });
    const text = result.agents
      .map((a) => (a.text || '').trim())
      .filter(Boolean)
      .join('\n\n')
      .trim();
    const steps = result.agents.reduce((n, a) => n + a.steps.length, 0);
    const fallback = result.fallback ? ' · ответила бесплатная модель Pollinations' : '';
    return {
      ok: true,
      summary:
        'Агент проекта · ' + model + ' · шагов: ' + steps + fallback + '\n' +
        (text || 'Задача выполнена, текстовый итог пуст.'),
      data: { text, steps, model }
    };
  } catch (err) {
    return { ok: false, summary: 'Агент проекта не справился: ' + String((err as Error)?.message ?? err ?? 'ошибка') };
  } finally {
    projectAgentBusy = false;
  }
}

// ── Разбор команды ──────────────────────────────────────────────────────────

export async function runAppCommand(cmd: Record<string, unknown>): Promise<AppCommandResult> {
  const action = norm(String(cmd.action ?? ''));
  try {
    if (action === 'screen' || action === 'look' || action === 'state' || action === 'what') {
      return { ok: true, summary: screenSummary() };
    }
    if (action === 'click' || action === 'press') {
      const found = findClickable(cmd);
      if (!found.el) return { ok: false, summary: found.why };
      const label = elLabel(found.el) || found.el.tagName.toLowerCase();
      try {
        found.el.scrollIntoView({ block: 'center', inline: 'center' });
      } catch {
        /* уже видно */
      }
      await sleep(60);
      found.el.click();
      await sleep(180);
      return { ok: true, summary: 'Нажал «' + label + '» на экране «' + screenLabel(location.hash || '#/') + '».' };
    }
    if (action === 'fill' || action === 'type' || action === 'set') {
      const found = findField(cmd);
      if (!found.el) return { ok: false, summary: found.why };
      const value = String(cmd.value ?? '');
      const label = fieldLabel(found.el);
      setFieldValue(found.el, value);
      await sleep(90);
      return {
        ok: true,
        summary: 'Вписал «' + value.slice(0, 80) + '» в поле «' + label + '».'
      };
    }
    if (action === 'nav' || action === 'go' || action === 'open') {
      const target = String(cmd.target ?? cmd.screen ?? cmd.text ?? '');
      const res = goScreen(target);
      if (res.ok) await sleep(240);
      return res;
    }
    if (action === 'projects' || action === 'project') {
      return await projectsCommand(cmd);
    }
    if (action === 'editor' || action === 'canvas' || action === 'doc') {
      return await editorCommand(cmd);
    }
    if (action === 'project_agent' || action === 'agent' || action === 'agent_task') {
      return await projectAgentCommand(cmd);
    }
    return {
      ok: false,
      summary: 'Не знаю действие «' + action + '». Доступно: screen, click, fill, nav, projects, editor, project_agent.'
    };
  } catch (err) {
    return { ok: false, summary: 'Ошибка в приложении: ' + String((err as Error)?.message ?? err ?? 'неизвестно') };
  }
}

/** Подключить ядро приложения к мосту (вызывается в основном окне Project Tor). */
export function startAppControl(): () => void {
  return registerAppBridge((cmd) => runAppCommand(cmd));
}
