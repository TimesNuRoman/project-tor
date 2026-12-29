/**
 * Свои инструменты движка: агент дописывает инструменты сам, и они становятся
 * обычными вызовами модели (со схемой, шагами и подстановкой {{param}}).
 */
import { api } from './api';
import { knowledgeNow, loadKnowledge, saveKnowledge } from './knowledge';
import {
  customToolContract,
  customToolSchemas,
  sanitizeCustomArgs,
  sanitizeCustomSteps,
  sanitizeToolName,
  type CustomToolDef
} from '@panel/core';

let cache: CustomToolDef[] = [];
let loaded = false;

/** Загружает список своих инструментов: локальная копия + сервер, если он доступен. */
export async function loadCustomTools(force = false): Promise<CustomToolDef[]> {
  if (loaded && !force) return cache;
  const st = await loadKnowledge();
  cache = st.tools ?? [];
  try {
    const data = await api.customTools();
    if (Array.isArray(data.tools)) {
      cache = data.tools;
      const cur = knowledgeNow();
      await saveKnowledge({ ...cur, tools: cache });
    }
  } catch {
    /* сервер недоступен (статический сайт/офлайн) — пользуемся локальными */
  }
  loaded = true;
  return cache;
}

async function saveLocalTools(tools: CustomToolDef[]): Promise<void> {
  cache = tools;
  loaded = true;
  const cur = knowledgeNow();
  await saveKnowledge({ ...cur, tools });
}

export function customToolList(): CustomToolDef[] {
  return cache;
}

export function findCustomTool(name: string): CustomToolDef | undefined {
  return cache.find((t) => t.name === name);
}

/** Схемы своих инструментов для function calling. */
export function customSchemas(): ReturnType<typeof customToolSchemas> {
  return customToolSchemas(cache);
}

/** Строки контракта про свои инструменты (текстовый протокол). */
export function customContract(): string[] {
  return customToolContract(cache);
}

/** Подстановка {{param}} в аргументы шага. */
export function substituteArgs(args: unknown, params: Record<string, unknown>): unknown {
  if (typeof args === 'string') {
    const whole = args.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
    if (whole) {
      const value = params[whole[1]];
      if (value !== undefined && value !== null) {
        return typeof value === 'object' ? value : String(value);
      }
      return '';
    }
    return args.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) =>
      params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
    );
  }
  if (Array.isArray(args)) return args.map((a) => substituteArgs(a, params));
  if (args && typeof args === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
      out[k] = substituteArgs(v, params);
    }
    return out;
  }
  return args;
}

/**
 * Выполняет свой инструмент: шаги один за другим, аргументы — из вызова и defaults.
 * exec выполняет шаг (обычный инструмент движка) и возвращает его итог.
 */
export async function runCustomTool(
  tool: CustomToolDef,
  args: Record<string, unknown>,
  exec: (name: string, toolArgs: Record<string, unknown>) => Promise<{ doc: unknown; summary: string }>
): Promise<{ doc: unknown; summary: string }> {
  const params: Record<string, unknown> = {};
  for (const a of tool.args ?? []) {
    const value = args?.[a.name];
    params[a.name] = value !== undefined && value !== null && value !== '' ? value : a.default;
  }
  const lines: string[] = [];
  let doc: unknown = null;
  for (const step of tool.steps ?? []) {
    const stepArgs = substituteArgs(step.args ?? {}, params) as Record<string, unknown>;
    const res = await exec(step.tool, stepArgs);
    doc = res.doc;
    lines.push(step.tool + ' → ' + res.summary);
  }
  return { doc, summary: lines.join('\n') };
}

/** Действия tool_def: create | list | remove. */
export async function runToolDefAction(action: string, input: Record<string, unknown>): Promise<string> {
  const agent = String(input.agent ?? 'Агент');
  try {
    if (action === 'list') {
      const tools = await loadCustomTools(true);
      if (!tools.length) return 'Своих инструментов нет. Создать — tool_def action=create (name, description, args, steps).';
      const lines = tools.map(
        (t) =>
          '• ' +
          t.name +
          (t.args?.length ? ' (' + t.args.map((a) => a.name).join(', ') + ')' : '') +
          ' — ' +
          (t.description || 'свой инструмент') +
          ' · шаги: ' +
          (t.steps ?? []).map((s) => s.tool).join('→')
      );
      return 'Свои инструменты (' + tools.length + '):\n' + lines.join('\n') + '\nВызвать можно как обычный инструмент: ' + tools.map((t) => t.name).join(', ') + '.';
    }
    if (action === 'create') {
      const name = sanitizeToolName(input.name);
      if (!name) return 'Имя инструмента: латиница, цифры и _, с маленькой буквы (например hero_block).';
      const steps = sanitizeCustomSteps(input.steps);
      if (!steps.length) return 'Нужны шаги: tool_def action=create (name, args, steps), steps — JSON [{"tool":"add_text","args":{"text":"{{title}}"}}].';
      const args = sanitizeCustomArgs(input.args);
      const description = String(input.description ?? '');
      const tagsRaw = String(input.tags ?? '')
        .split(/[,;]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const local: CustomToolDef = {
        id: 'tool_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name,
        description,
        args,
        steps,
        tags: tagsRaw,
        author: agent
      };
      let savedOnServer = false;
      let toolId = local.id;
      try {
        const res = await api.customToolCreate({
          name,
          description,
          args,
          steps,
          tags: String(input.tags ?? ''),
          agent
        });
        toolId = res.tool.id;
        savedOnServer = true;
        await loadCustomTools(true);
      } catch {
        /* сервера нет — сохраняем на этом устройстве, инструмент всё равно работает */
        const current = (await loadCustomTools()).filter((t) => t.name !== name && t.id !== local.id);
        await saveLocalTools([...current, local]);
      }
      return (
        'Инструмент создан: ' +
        name +
        ' (id ' +
        toolId +
        ') — шагов: ' +
        steps.length +
        '. Теперь его можно вызывать как обычный инструмент.' +
        (savedOnServer ? '' : ' Сохранён на этом устройстве: сервер не подключён, синхронизации нет.')
      );
    }
    if (action === 'remove') {
      const id = String(input.id ?? '').trim();
      if (!id) return 'Нужен id инструмента: tool_def action=remove (id).';
      try {
        await api.customToolRemove(id);
        await loadCustomTools(true);
        return 'Инструмент ' + id + ' удалён.';
      } catch {
        const current = await loadCustomTools();
        if (!current.some((t) => t.id === id)) return 'Инструмент ' + id + ' не найден на этом устройстве.';
        await saveLocalTools(current.filter((t) => t.id !== id));
        return 'Инструмент ' + id + ' удалён (локально: сервер не подключён).';
      }
    }
  } catch (err) {
    return 'Свои инструменты недоступны: ' + ((err as Error)?.message ?? 'ошибка') + '.';
  }
  return 'Действие tool_def: create, list, remove.';
}
