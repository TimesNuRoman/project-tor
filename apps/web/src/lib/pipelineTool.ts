/**
 * Действия пайплайнов для агента.
 *
 * Пайплайн — именованная цепочка вызовов инструментов, которая выполняется
 * за один заход (один вызов модели вместо многих): шаги {tool, args} идут
 * подряд через тот же исполнитель, что и обычные вызовы агента, с подстановками
 * {{param}}, {{canvas.w}}, {{last.ops}} и {{last.id}}. Встроенные пайплайны
 * живут в ядре, свои — в хранилище знаний (IndexedDB + синхронизация).
 */
import {
  PIPELINES,
  applyPipelineVars,
  findPipelineIn,
  forkPipeline,
  isEditablePipeline,
  parsePipelineParams,
  parsePipelineSteps,
  pipelineBrief,
  pipelinePlan,
  resolvePipelineParams,
  toolSchemas,
  upsertPipeline,
  type Document,
  type Pipeline,
  type PipelineInput,
  type PipelineParam,
  type PipelineStep
} from '@panel/core';
import { getSyncConfig, knowledgeNow, loadKnowledge, saveKnowledge } from './knowledge';

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function strList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === 'string')
    return raw
      .split(/[,;]/g)
      .map((x) => x.trim())
      .filter(Boolean);
  return [];
}

/** Сохранённые свои пайплайны (без встроенных и без дублей). */
export function customPipelines(): Pipeline[] {
  const stored = knowledgeNow().pipelines ?? [];
  const builtin = new Set(PIPELINES.map((p) => p.id));
  const seen = new Set<string>();
  const out: Pipeline[] = [];
  for (const p of stored) {
    if (!p || typeof p.id !== 'string' || !p.id || !isEditablePipeline(p)) continue;
    if (builtin.has(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/** Все пайплайны: встроенные плюс свои. */
export function allPipelines(): Pipeline[] {
  return [...PIPELINES, ...customPipelines()];
}

/** Все пайплайны с гарантией, что хранилище прочитано. */
export async function loadPipelines(): Promise<Pipeline[]> {
  await loadKnowledge();
  return allPipelines();
}

async function saveCustomPipelines(list: Pipeline[], push = true): Promise<void> {
  const state = knowledgeNow();
  await saveKnowledge({ ...state, pipelines: list });
  if (!push) return;
  const cfg = getSyncConfig();
  if (cfg.enabled && cfg.token) void pushPipelinesToServer(cfg.url, cfg.token);
}

/** Шаги, которые нельзя класть в пайплайн (и почему). */
const STEP_FORBIDDEN: Record<string, string> = {
  pipeline: 'вложенный пайплайн не поддерживается — вынеси его шаги наверх',
  take_screenshot: 'снимок доски внутри пайплайна не вернёт картинку модели — вызови take_screenshot отдельно до или после',
  project: 'смена проекта внутри пайплайна не поддерживается — открой проект отдельным вызовом до запуска'
};

function validateSteps(p: Pipeline): string | null {
  if (!p.steps.length) {
    return 'steps пусты: нужен JSON-массив шагов вида [{"tool":"read_canvas","args":{}},{"tool":"apply_ops","args":{"ops":"{{last.ops}}"}}].';
  }
  const names = new Set(toolSchemas().map((s) => s.name));
  for (let i = 0; i < p.steps.length; i++) {
    const st = p.steps[i];
    if (STEP_FORBIDDEN[st.tool]) return 'Шаг ' + (i + 1) + ' («' + st.tool + '»): ' + STEP_FORBIDDEN[st.tool] + '.';
    if (!names.has(st.tool)) {
      return 'Шаг ' + (i + 1) + ': неизвестный инструмент «' + st.tool + '». Имя бери из списка инструментов.';
    }
  }
  return null;
}

export interface PipelineSave {
  ok: boolean;
  pipeline?: Pipeline;
  created?: boolean;
  message: string;
}

/** Сохранить новый или доработать свой пайплайн. */
export async function savePipeline(input: PipelineInput): Promise<PipelineSave> {
  await loadPipelines();
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const builtin = id ? PIPELINES.find((p) => p.id === id) : undefined;
  if (builtin) {
    return {
      ok: false,
      message:
        '«' +
        builtin.title +
        '» (' +
        builtin.id +
        ') — встроенный пайплайн, напрямую не меняется. Сделай свою копию: pipeline action=fork id=' +
        builtin.id +
        ' (name — своё название), потом правь копию: pipeline action=save id=<новый id>.'
    };
  }
  const cur = id ? customPipelines().find((p) => p.id.toLowerCase() === id.toLowerCase()) : undefined;
  const res = upsertPipeline(customPipelines(), {
    ...input,
    id: cur?.id ?? (id || undefined),
    author: input.author ?? 'agent'
  });
  const bad = validateSteps(res.pipeline);
  if (bad) return { ok: false, message: bad };
  await saveCustomPipelines(res.pipelines);
  return {
    ok: true,
    pipeline: res.pipeline,
    created: res.created,
    message:
      (res.created ? 'Пайплайн создан: ' : 'Пайплайн доработан: ') +
      '«' +
      res.pipeline.title +
      '» (' +
      res.pipeline.id +
      ', версия ' +
      (res.pipeline.version ?? 1) +
      ').'
  };
}

/** Сделать свою копию (форк) пайплайна: прототип не меняется, копия — своя. */
export async function forkPipelineById(id: string, patch: Partial<PipelineInput> = {}): Promise<PipelineSave> {
  await loadPipelines();
  const all = allPipelines();
  const base = findPipelineIn(all, id);
  if (!base) return { ok: false, message: 'Пайплайн ' + id + ' не найден. Список — pipeline action=list.' };
  const forked = forkPipeline(base, patch, all);
  const bad = validateSteps(forked);
  if (bad) return { ok: false, message: bad };
  const next = customPipelines().filter((p) => p.id !== forked.id);
  await saveCustomPipelines([...next, forked]);
  return {
    ok: true,
    pipeline: forked,
    created: true,
    message:
      'Форк создан: «' +
      forked.title +
      '» (' +
      forked.id +
      '), прототип ' +
      base.id +
      '. Шагов: ' +
      forked.steps.length +
      '. Дальше правь копию: pipeline action=save id=' +
      forked.id +
      ' (передавай только изменяемые поля: name, when, steps, params, tags, description). Запустить — pipeline action=run id=' +
      forked.id +
      '. Прототип не тронут.'
  };
}

/** Удалить свой пайплайн (встроенный удалить нельзя). */
export async function removePipelineById(id: string): Promise<{ ok: boolean; message: string }> {
  await loadPipelines();
  const found = findPipelineIn(allPipelines(), id);
  if (!found) return { ok: false, message: 'Пайплайн ' + id + ' не найден. Список — pipeline action=list.' };
  if (!isEditablePipeline(found)) {
    return {
      ok: false,
      message:
        'Встроенный пайплайн «' +
        found.title +
        '» удалить нельзя. Свою копию — можно: pipeline action=fork id=' +
        found.id +
        ' (name — своё название), потом pipeline action=remove по id копии.'
    };
  }
  const own = customPipelines();
  if (!own.some((p) => p.id === found.id)) {
    return { ok: false, message: 'Пайплайн «' + found.title + '» не свой — удалить нельзя.' };
  }
  await saveCustomPipelines(own.filter((p) => p.id !== found.id));
  return { ok: true, message: 'Пайплайн «' + found.title + '» (' + found.id + ') удалён.' };
}

function available(list: Pipeline[]): string {
  return list
    .map((p) => p.id)
    .slice(0, 60)
    .join(', ');
}

/** Одна строка без переносов, не длиннее max. */
function oneLine(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** Ошибка шага? Смотрим начало текста ответа инструмента. */
const FAIL_RE =
  /^(Ошибка|Не удалось|Неизвестн|Такого|Не понял|Список операций не разобран|ops не разобран|steps |canvas не разобран|params не разобран|Плагин .* не найден|Скилл .* не найден|Пайплайн .* не найден|Узел .* не найден|Плагинов по фильтру не нашлось|Скиллы по фильтру не нашлись|Хранилище не ответило|Плагин не ответил|Скиллы не ответили|Скилл не ответил|Код не разобрался|Страница не|Не найден|Не найдена|Не указан)/;

export function pipelineStepFailed(summary: string): boolean {
  return FAIL_RE.test((summary ?? '').trim());
}

/** Достаёт операции из ответа шага use/get скилла — для {{last.ops}}. */
function extractOps(summary: string): unknown[] | undefined {
  const markers: { m: string; lineOnly: boolean }[] = [
    { m: 'ОПЕРАЦИИ (выполни одним apply_ops):\n', lineOnly: false },
    { m: 'ОПЕРАЦИИ (JSON):\n', lineOnly: true }
  ];
  for (const { m, lineOnly } of markers) {
    const idx = summary.indexOf(m);
    if (idx < 0) continue;
    const rest = summary.slice(idx + m.length);
    const text = lineOnly ? rest.split('\n')[0] : rest.trim();
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) return parsed;
    } catch {
      /* не JSON — пропускаем */
    }
  }
  return undefined;
}

export interface PipelineExecResult {
  doc: Document;
  summary: string;
  nodeId?: string;
}

/** Исполнитель одного шага: обычный вызов инструмента со всеми действиями приложения. */
export type PipelineExec = (
  doc: Document,
  tool: string,
  args: Record<string, unknown>
) => Promise<PipelineExecResult>;

export interface PipelineRunOutput {
  doc: Document;
  summary: string;
}

/**
 * Выполняет действие пайплайна и возвращает текст для агента.
 * action: list | get | save | fork | run | remove
 */
export async function runPipelineAction(
  action: string,
  input: Record<string, unknown>,
  doc: Document,
  exec?: PipelineExec
): Promise<PipelineRunOutput> {
  await loadPipelines();
  try {
    if (action === 'list') {
      const all = allPipelines();
      const q = str(input.query).trim().toLowerCase();
      const tag = str(input.tag).trim().toLowerCase();
      const limRaw = Number(input.limit ?? 50);
      const limit = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(200, Math.round(limRaw)) : 50;
      const found = all.filter((p) => {
        if (tag && !(p.tags ?? []).some((t) => t.toLowerCase() === tag)) return false;
        if (q) {
          const hay = [p.id, p.title, p.when, p.description ?? '', ...(p.tags ?? []), ...p.steps.map((s) => s.tool)]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const own = all.filter((p) => isEditablePipeline(p)).length;
      const head =
        'Пайплайны (показано ' +
        Math.min(found.length, limit) +
        ' из ' +
        found.length +
        '): встроенных ' +
        (all.length - own) +
        ', своих ' +
        own +
        '.';
      const hints =
        'Запустить — pipeline action=run id=<id> (params — объект значений): все шаги выполнятся за один вызов модели. ' +
        'Повторяемая задача из нескольких вызовов — pipeline action=save (name, when, steps: JSON-массив [{tool, args}], params, tags): в args работают {{param}}, {{canvas.w}}, {{last.ops}}, {{last.id}}. ' +
        'Встроенный под себя — pipeline action=fork id=<id> (name — своё название), потом save и run по копии.';
      if (!found.length) {
        return {
          doc,
          summary: 'Пайплайны по фильтру не нашлись. ' + head + (q || tag ? ' Сбрось query/tag или измени слова.' : '') + ' ' + hints
        };
      }
      return {
        doc,
        summary: head + '\n' + found.slice(0, limit).map((p) => '• ' + pipelineBrief(p)).join('\n') + '\n' + hints
      };
    }

    if (action === 'get') {
      const key = str(input.id ?? input.pipeline ?? input.name).trim();
      const all = allPipelines();
      const pipe = findPipelineIn(all, key);
      if (!pipe) {
        return {
          doc,
          summary:
            'Пайплайн ' +
            (key || '—') +
            ' не найден. Доступные: ' +
            available(all) +
            '. Свой создаётся: pipeline action=save (name, when, steps, params, tags).'
        };
      }
      return {
        doc,
        summary:
          pipelinePlan(pipe) +
          '\nАвтор: ' +
          (isEditablePipeline(pipe) ? (pipe.author === 'user' ? 'пользователь' : 'агент') : 'встроенный') +
          (pipe.tags?.length ? '; теги: ' + pipe.tags.join(', ') : '') +
          (pipe.forkOf ? '; прототип: ' + pipe.forkOf : '') +
          '\nЗапустить — pipeline action=run id=' +
          pipe.id +
          (pipe.params?.length ? ' params={…}' : '') +
          '. ' +
          (isEditablePipeline(pipe)
            ? 'Доработать — pipeline action=save id=' + pipe.id + ' (передавай только изменяемые поля). Удалить — pipeline action=remove id=' + pipe.id + '.'
            : 'Своя копия для правок — pipeline action=fork id=' + pipe.id + ' (name — своё название), потом save и run по копии.')
      };
    }

    if (action === 'save') {
      const all = allPipelines();
      const id = str(input.id).trim();
      const cur = id ? all.find((p) => p.id.toLowerCase() === id.toLowerCase()) : undefined;
      if (cur && !isEditablePipeline(cur)) {
        return {
          doc,
          summary:
            '«' +
            cur.title +
            '» (' +
            cur.id +
            ') — встроенный пайплайн, напрямую не меняется. Сделай свою копию: pipeline action=fork id=' +
            cur.id +
            ' (name — своё название), потом правь её: pipeline action=save id=<новый id>.'
        };
      }
      const name = str(input.name ?? input.title).trim();
      if (!cur && !name) {
        return {
          doc,
          summary:
            'Укажи name — название пайплайна. Пример: pipeline action=save name="Аудит перед сдачей", when="проверить макет", steps=[{"tool":"read_canvas","args":{}},{"tool":"inspect_layout","args":{}}], params="порог=80".'
        };
      }
      let steps: PipelineStep[] | undefined;
      if (input.steps !== undefined) {
        const parsed = parsePipelineSteps(input.steps);
        if (!parsed) {
          return {
            doc,
            summary:
              'steps не разобраны: нужен JSON-массив шагов вида [{"tool":"read_canvas","args":{}},{"tool":"apply_ops","args":{"ops":"{{last.ops}}"}}].'
          };
        }
        steps = parsed;
      }
      let params: PipelineParam[] | undefined;
      if (input.params !== undefined) {
        const parsed = parsePipelineParams(input.params);
        if (!parsed) {
          return {
            doc,
            summary:
              'params не разобраны: нужен JSON-массив [{"name":"x","default":100,"required":false}] или строка "имя=умолчание, другое".'
          };
        }
        params = parsed;
      }
      const res = await savePipeline({
        id: cur ? cur.id : id || undefined,
        title: name || cur?.title || 'Свой пайплайн',
        when: input.when !== undefined ? str(input.when) : undefined,
        description: input.description !== undefined ? str(input.description) : undefined,
        steps,
        params,
        tags: input.tags !== undefined ? strList(input.tags) : undefined
      });
      if (!res.ok || !res.pipeline) return { doc, summary: res.message };
      const p = res.pipeline;
      return {
        doc,
        summary:
          res.message +
          ' Шагов: ' +
          p.steps.length +
          ', параметров: ' +
          (p.params?.length ?? 0) +
          '.' +
          (res.created ? '' : ' Изменены только переданные поля.') +
          ' Запуск — pipeline action=run id=' +
          p.id +
          (p.params?.length ? ' params={…}' : '') +
          '. Правки — pipeline action=save id=' +
          p.id +
          '.'
      };
    }

    if (action === 'fork') {
      const baseId = str(input.id ?? input.pipeline).trim();
      if (!baseId) {
        return {
          doc,
          summary:
            'Укажи прототип: pipeline action=fork id=pipe_audit (список — pipeline action=list). Своё название — name, остальные поля по желанию.'
        };
      }
      let steps: PipelineStep[] | undefined;
      if (input.steps !== undefined) {
        const parsed = parsePipelineSteps(input.steps);
        if (!parsed) return { doc, summary: 'steps не разобраны: нужен JSON-массив шагов вида [{"tool":"read_canvas","args":{}}].' };
        steps = parsed;
      }
      let params: PipelineParam[] | undefined;
      if (input.params !== undefined) {
        const parsed = parsePipelineParams(input.params);
        if (!parsed) return { doc, summary: 'params не разобраны: нужен JSON-массив параметров или строка "имя=умолчание".' };
        params = parsed;
      }
      const name = str(input.name ?? input.title).trim();
      const res = await forkPipelineById(baseId, {
        name: name || undefined,
        when: str(input.when) || undefined,
        description: str(input.description) || undefined,
        steps,
        params,
        tags: input.tags !== undefined ? strList(input.tags) : undefined
      });
      return { doc, summary: res.message };
    }

    if (action === 'run') {
      const key = str(input.id ?? input.pipeline ?? input.name).trim();
      const all = allPipelines();
      const pipe = findPipelineIn(all, key);
      if (!pipe) {
        return {
          doc,
          summary:
            'Пайплайн ' +
            (key || '—') +
            ' не найден. Доступные: ' +
            available(all) +
            '. Свой можно создать: pipeline action=save (name, when, steps, params).'
        };
      }
      if (!exec) {
        return { doc, summary: 'Пайплайн «' + pipe.title + '» можно запустить только из цикла агента.' };
      }
      // Значения параметров: input.params (объект или JSON-строка) + одноимённые поля на верхнем уровне.
      let rawParams: unknown = input.params;
      if (typeof rawParams === 'string' && rawParams.trim().startsWith('{')) {
        try {
          rawParams = JSON.parse(rawParams) as unknown;
        } catch {
          return { doc, summary: 'params не разобраны: нужен JSON-объект значений {"имя":"значение"}.' };
        }
      }
      const merged: Record<string, unknown> = {};
      if (rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)) {
        for (const [k, v] of Object.entries(rawParams as Record<string, unknown>)) merged[k] = v;
      }
      for (const p of pipe.params ?? []) {
        if (input[p.name] !== undefined && merged[p.name] === undefined) merged[p.name] = input[p.name];
      }
      const { values, missing } = resolvePipelineParams(pipe, merged);
      if (missing.length) {
        return {
          doc,
          summary:
            'Пайплайн «' +
            pipe.title +
            '»: не хватает параметров: ' +
            missing.join(', ') +
            '. Передай их в params, например {"' +
            missing[0] +
            '":"…"}, или задай default при сохранении.'
        };
      }
      let cur = doc;
      const logs: { ok: boolean; text: string }[] = [];
      let last: Record<string, unknown> = {};
      let failed = false;
      for (let i = 0; i < pipe.steps.length; i++) {
        const step = pipe.steps[i];
        const label = i + 1 + '. ';
        if (step.tool === 'pipeline' || step.tool === 'take_screenshot') {
          const why = STEP_FORBIDDEN[step.tool] ?? 'шаг запрещён';
          logs.push({ ok: false, text: label + '✗ ' + step.tool + ' — ' + why });
          if (step.optional) continue;
          failed = true;
          break;
        }
        const vars: Record<string, unknown> = {
          ...values,
          canvas: { w: cur.size.w, h: cur.size.h },
          last
        };
        const args = applyPipelineVars(step.args ?? {}, vars) as Record<string, unknown>;
        let out: PipelineExecResult;
        try {
          out = await exec(cur, step.tool, args);
        } catch (err) {
          out = { doc: cur, summary: 'Ошибка шага: ' + ((err as Error)?.message ?? 'ошибка') };
        }
        cur = out.doc;
        const ok = !pipelineStepFailed(out.summary);
        logs.push({
          ok,
          text: label + (ok ? '✓ ' : '✗ ') + step.tool + (step.note ? ' (' + step.note + ')' : '') + ' — ' + oneLine(out.summary, 200)
        });
        const captured: Record<string, unknown> = { id: out.nodeId ?? '', summary: out.summary };
        const ops = extractOps(out.summary);
        if (ops) captured.ops = ops;
        last = captured;
        if (!ok && !step.optional) {
          failed = true;
          break;
        }
      }
      const okCount = logs.filter((l) => l.ok).length;
      const header =
        'Пайплайн «' +
        pipe.title +
        '» ' +
        (failed ? 'остановлен на шаге ' + logs.length + ' из ' + pipe.steps.length : 'выполнен') +
        ': ' +
        okCount +
        ' из ' +
        pipe.steps.length +
        ' шагов за один вызов модели.';
      const footer = failed
        ? 'Ошибку исправь и запусти снова или продолжи оставшиеся шаги вручную.'
        : 'Дальше — по задаче: доска уже обновлена, лишних обращений к модели не было.';
      return { doc: cur, summary: header + '\n' + logs.map((l) => l.text).join('\n') + '\n' + footer };
    }

    if (action === 'remove') {
      const id = str(input.id ?? input.name).trim();
      if (!id) return { doc, summary: 'Укажи id пайплайна: pipeline action=remove id=<id>. Список — pipeline action=list.' };
      const res = await removePipelineById(id);
      return { doc, summary: res.message };
    }

    return { doc, summary: 'Неизвестное действие пайплайна: ' + action + '. Действия: list, get, save, fork, run, remove.' };
  } catch (err) {
    return { doc, summary: 'Пайплайн не ответил: ' + ((err as Error)?.message ?? 'ошибка') };
  }
}

/**
 * Забирает свои пайплайны с сервера и сливает с локальными.
 * Встроенные приходят из пакета, поэтому сервер их не перезаписывает.
 */
export async function pullPipelinesFromServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    await loadPipelines();
    const res = await fetch(url + '/api/pipelines', {
      headers: { authorization: 'Bearer ' + token }
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { pipelines?: Pipeline[] };
    const remote = (data.pipelines ?? []).filter((p) => p && p.id && isEditablePipeline(p));
    const map = new Map<string, Pipeline>();
    for (const p of customPipelines()) map.set(p.id, p);
    for (const p of remote) {
      if (PIPELINES.some((b) => b.id === p.id)) continue;
      const cur = map.get(p.id);
      if (!cur || (p.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) map.set(p.id, p);
    }
    // Тянем с сервера — обратно отправлять нечего.
    await saveCustomPipelines([...map.values()], false);
    return true;
  } catch {
    return false;
  }
}

/** Отправляет свои пайплайны на сервер. */
export async function pushPipelinesToServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    await loadPipelines();
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    for (const p of customPipelines()) {
      const res = await fetch(url + '/api/pipelines', {
        method: 'POST',
        headers,
        body: JSON.stringify(p)
      });
      if (!res.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}
