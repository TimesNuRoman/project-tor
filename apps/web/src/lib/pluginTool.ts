/**
 * Действия библиотеки плагинов для агента.
 *
 * Вынесено отдельно от цикла агента: плагин может быть написан,
 * доработан, показан списком или применён к доске.
 */
import {
  applyPlugin,
  forkPluginById,
  getPlugin,
  isEditable,
  listPlugins,
  loadPlugins,
  pluginBrief,
  pluginFull,
  removePlugin,
  savePlugin,
  type PhotoSkip
} from './plugins';
import {
  pluginValues,
  type BatchOp,
  type Document,
  type Plugin,
  type PluginParam,
  type PluginPreset,
  type PluginValues
} from '@panel/core';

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

function parseOps(raw: unknown): BatchOp[] {
  if (Array.isArray(raw)) return raw.filter((x) => x && typeof x === 'object') as BatchOp[];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.filter((x) => x && typeof x === 'object') as BatchOp[];
  } catch {
    return [];
  }
  return [];
}

/** JSON-объект из строки или готового объекта. */
function parseObject(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* не JSON */
  }
  return null;
}

/** JSON-массив из строки или готового массива; null — не передан или не разобрался. */
function parseArray(raw: unknown): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed;
  } catch {
    /* не JSON */
  }
  return null;
}

/**
 * Значения настроек для plugin use: дефолты → пресет → params.
 * Из params берутся только известные id; типы, границы и варианты
 * проверяет pluginValues.
 */
export function pluginRunValues(plugin: Plugin, input: Record<string, unknown>): PluginValues {
  const overrides: PluginValues = {};
  const presetId = str(input.preset).trim();
  if (presetId) {
    const preset = (plugin.presets ?? []).find((p) => p.id === presetId);
    if (preset) Object.assign(overrides, preset.values);
  }
  const params = parseObject(input.params);
  if (params) {
    for (const param of plugin.params ?? []) {
      if (!(param.id in params)) continue;
      const v = params[param.id];
      if (v === undefined || v === null) continue;
      overrides[param.id] =
        typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
    }
  }
  return pluginValues(plugin, overrides);
}

export interface PluginRun {
  doc: Document;
  summary: string;
  photoSkip?: PhotoSkip;
}

/**
 * Выполняет действие плагина.
 * action: list | get | save | use | remove
 */
export async function runPluginAction(
  action: string,
  input: Record<string, unknown>,
  doc: Document,
  selection?: string[]
): Promise<PluginRun> {
  await loadPlugins();
  try {
    if (action === 'list') {
      const found = listPlugins({
        tag: str(input.tag) || undefined,
        query: str(input.query) || undefined,
        author: str(input.author) || undefined
      });
      if (!found.length) {
        return {
          doc,
          summary:
            'Плагинов по фильтру не нашлось. Проверь фильтр (tag, query) или напиши свой: ' +
            'Свою заготовку пиши с нуля: action=save (name, description, when, icon, ops — JSON-массив операций, finish, tags), ' +
            'а готовый встроенный бери за основу: action=fork id=<id> (name — своё название) и правь копию через action=save по её id (какие поля передал — те и меняются). ' +
            'В ops можно класть фото-шаги {"op":"photo","action":"remove_bg","target":"last"} и шаги-генераторы {"op":"generate","kind":"fonts"|"frames"|…,"preset":"neon"}. ' +
            'Макет рисовать вместо плагина не нужно.'
        };
      }
      return {
        doc,
        summary:
          'Плагины в библиотеке (' +
          found.length +
          '):\n' +
          found.map((p) => '• ' + pluginBrief(p)).join('\n') +
          '\nФильтры: tag, query. Применить — action=use по id. Нет подходящего — напиши свой: action=save. Понравился встроенный, но нужно иначе — копия без порчи оригинала: action=fork id=… (name — своё название), затем действие save по её id и use.'
      };
    }

    if (action === 'get') {
      const id = str(input.id);
      const plugin = getPlugin(id);
      if (!plugin) {
        return {
          doc,
          summary:
            'Плагин ' + id + ' не найден. Список — action=list. Нет подходящего — напиши свой: action=save.'
        };
      }
      return {
        doc,
        summary:
          pluginFull(plugin) +
          '\nПрименить на доску — action=use по id (' +
          plugin.id +
          ').' +
          (isEditable(plugin)
            ? ' Доработать свою — action=save id=' + plugin.id + ' (передавай только изменяемые поля).'
            : ' Доработать под себя — action=fork id=' + plugin.id + ' (name — своё название), потом save и use по id копии.')
      };
    }

    if (action === 'fork') {
      const baseId = str(input.id).trim();
      if (!baseId) {
        return {
          doc,
          summary:
            'Укажи прототип: action=fork id=plug_frame_gen (список — action=list). Своё название — name, остальные поля по желанию.'
        };
      }
      const params = parseArray(input.params);
      const presets = parseArray(input.presets);
      const res = await forkPluginById(baseId, {
        name: str(input.name).trim() || undefined,
        description: str(input.description) || undefined,
        when: str(input.when) || undefined,
        icon: str(input.icon) || undefined,
        ops: input.ops === undefined ? undefined : parseOps(input.ops),
        finish: str(input.finish) || undefined,
        tags: input.tags === undefined ? undefined : list(input.tags),
        params: params ? (params as PluginParam[]) : undefined,
        presets: presets ? (presets as PluginPreset[]) : undefined,
        sheetHint: str(input.sheetHint) || undefined
      });
      if (!res.ok || !res.plugin) return { doc, summary: res.message };
      return {
        doc,
        summary:
          res.message +
          ' Дальше правь копию: action=save id=' +
          res.plugin.id +
          ' (передавай только изменяемые поля: name, description, when, icon, ops, finish, tags, params, presets, sheetHint). Применить — action=use id=' +
          res.plugin.id +
          '. Прототип не тронут.'
      };
    }

    if (action === 'save') {
      const id = str(input.id).trim();
      const cur = id ? getPlugin(id) : undefined;
      if (cur && !isEditable(cur)) {
        return {
          doc,
          summary:
            '«' +
            cur.name +
            '» (' +
            cur.id +
            ') встроенный — напрямую не меняется. Сделай форк: action=fork id=' +
            cur.id +
            ' (name — своё название), потом правь копию: action=save id=<новый id>.'
        };
      }
      const params = parseArray(input.params);
      const presets = parseArray(input.presets);
      const res = await savePlugin({
        id: id || undefined,
        name: str(input.name).trim() || cur?.name || 'Плагин',
        description: str(input.description) || undefined,
        when: str(input.when) || undefined,
        icon: str(input.icon) || undefined,
        ops: input.ops === undefined ? undefined : parseOps(input.ops),
        finish: str(input.finish) || undefined,
        tags: input.tags === undefined ? undefined : list(input.tags),
        params: params ? (params as PluginParam[]) : undefined,
        presets: presets ? (presets as PluginPreset[]) : undefined,
        sheetHint: str(input.sheetHint) || undefined
      });
      return {
        doc,
        summary:
          res.message +
          (res.created ? '' : ' Изменены только переданные поля.') +
          ' Операций в скелете: ' +
          res.plugin.ops.length +
          '. Настроек: ' +
          (res.plugin.params?.length ?? 0) +
          ', пресетов: ' +
          (res.plugin.presets?.length ?? 0) +
          '. Иконка: ' +
          res.plugin.icon.value +
          '.'
      };
    }

    if (action === 'use') {
      const id = str(input.id);
      const plugin = getPlugin(id);
      if (!plugin) return { doc, summary: 'Плагин ' + id + ' не найден. Список — action=list.' };
      const values = pluginRunValues(plugin, input);
      const applied = await applyPlugin(plugin, doc, selection, values);
      return {
        doc: applied.doc,
        summary: applied.summary,
        ...(applied.photoSkip ? { photoSkip: applied.photoSkip } : {})
      };
    }

    if (action === 'remove') {
      const res = await removePlugin(str(input.id));
      return { doc, summary: res.message };
    }

    return { doc, summary: 'Неизвестное действие плагина: ' + action + '.' };
  } catch (err) {
    return { doc, summary: 'Плагин не ответил: ' + ((err as Error)?.message ?? 'ошибка') };
  }
}
