/**
 * Библиотека плагинов.
 *
 * Плагины пишет агент (инструмент plugin, action=save) и пользователь.
 * Хранятся в общем хранилище знаний: локально в IndexedDB, а с сервером —
 * по аккаунту, поэтому написанное плагином доступно и на другом устройстве.
 */
import {
  BUILTIN_PLUGINS,
  PLUGIN_CMS_ID,
  applyBatch,
  applyCmsPlugin,
  applyGenerateStep,
  defaultIcon,
  filterPlugins,
  forkPlugin,
  isEditable,
  pluginForks,
  photoSteps,
  pluginBrief,
  pluginFull,
  pluginTags,
  resolvePluginOps,
  splitPluginOps,
  upsertPlugin,
  type BatchOp,
  type Document,
  type GenerateStep,
  type PhotoStep,
  type Plugin,
  type PluginIcon,
  type PluginInput,
  type PluginParam,
  type PluginPreset,
  type PluginValues,
  type SceneNode
} from '@panel/core';
import {
  getSyncConfig,
  knowledgeNow,
  loadKnowledge,
  onKnowledge,
  saveKnowledge
} from './knowledge';
import { runPhotoAction } from './photoTool';

/** Все плагины: встроенные плюс написанные. */
export function allPlugins(): Plugin[] {
  const stored = knowledgeNow().plugins ?? [];
  const missing = BUILTIN_PLUGINS.filter((b) => !stored.some((p) => p.id === b.id));
  return [...stored, ...missing];
}

/** Все плагины с гарантией, что хранилище прочитано. */
export async function allPluginsLoaded(): Promise<Plugin[]> {
  await loadPlugins();
  return allPlugins();
}

export async function loadPlugins(): Promise<Plugin[]> {
  const state = await loadKnowledge();
  const stored = state.plugins ?? [];
  // Встроенные плагины всегда в наличии: свои — поверх них.
  const missing = BUILTIN_PLUGINS.filter((b) => !stored.some((p) => p.id === b.id));
  if (missing.length) {
    await saveKnowledge({ ...state, plugins: [...stored, ...missing] });
  }
  return allPlugins();
}

export function onPlugins(fn: (p: Plugin[]) => void): () => void {
  return onKnowledge(() => fn(allPlugins()));
}

async function savePlugins(plugins: Plugin[], push = true): Promise<void> {
  const state = knowledgeNow();
  await saveKnowledge({ ...state, plugins });
  // Если сервер подключён — отправляем библиотеку в аккаунт,
  // иначе плагин остался бы только на этом устройстве.
  if (!push) return;
  const cfg = getSyncConfig();
  if (cfg.enabled && cfg.token) void pushPluginsToServer(cfg.url, cfg.token);
}

export function getPlugin(id: string): Plugin | undefined {
  return allPlugins().find((p) => p.id === id);
}

export function listPlugins(f: { tag?: string; query?: string; author?: string } = {}): Plugin[] {
  return filterPlugins(allPlugins(), f);
}

export function pluginFacets(): { tags: string[]; authors: string[] } {
  const authors = [...new Set(allPlugins().map((p) => p.author))];
  return { tags: pluginTags(allPlugins()), authors };
}

/** Сохранить или доработать плагин. */
export async function savePlugin(input: {
  id?: string;
  name: string;
  description?: string;
  when?: string;
  icon?: string;
  ops?: BatchOp[];
  finish?: string;
  tags?: string[];
  params?: PluginParam[];
  presets?: PluginPreset[];
  sheetHint?: string;
}): Promise<{ plugin: Plugin; created: boolean; message: string }> {
  const cur = input.id ? allPlugins().find((p) => p.id === input.id) : undefined;
  if (cur && !isEditable(cur)) {
    return {
      plugin: cur,
      created: false,
      message:
        'Встроенный плагин «' + cur.name + '» напрямую не меняется — сделай форк: action=fork id=' + cur.id + '.'
    };
  }
  const res = upsertPlugin(allPlugins(), {
    id: input.id,
    name: input.name,
    description: input.description,
    when: input.when,
    icon: input.icon,
    ops: input.ops,
    finish: input.finish,
    tags: input.tags,
    params: input.params,
    presets: input.presets,
    sheetHint: input.sheetHint,
    author: 'agent'
  });
  await savePlugins(res.plugins);
  return {
    plugin: res.plugin,
    created: res.created,
    message:
      (res.created ? 'Плагин создан: ' : 'Плагин доработан: ') +
      res.plugin.name +
      ' (' +
      res.plugin.id +
      ', версия ' +
      res.plugin.version +
      ').'
  };
}

/** Сделать свою копию (форк) плагина: встроенный не меняется, копия — своя. */
export async function forkPluginById(
  id: string,
  patch: Partial<PluginInput> = {}
): Promise<{ ok: boolean; plugin?: Plugin; message: string }> {
  const all = allPlugins();
  const base = all.find((p) => p.id === id);
  if (!base) return { ok: false, message: 'Плагин ' + id + ' не найден. Список — action=list.' };
  const forked = forkPlugin(base, patch);
  const before = pluginForks(all, base.id);
  const next = all.some((p) => p.id === forked.id)
    ? all.map((p) => (p.id === forked.id ? forked : p))
    : [...all, forked];
  await savePlugins(next);
  return {
    ok: true,
    plugin: forked,
    message:
      'Форк создан: «' +
      forked.name +
      '» (' +
      forked.id +
      '), прототип ' +
      base.id +
      '. Операций: ' +
      forked.ops.length +
      ', настроек: ' +
      (forked.params?.length ?? 0) +
      ', пресетов: ' +
      (forked.presets?.length ?? 0) +
      '.' +
      (before.length
        ? ' Другие твои форки: ' + before.map((p) => '«' + p.name + '» (' + p.id + ')').join(', ') + '.'
        : '')
  };
}

/** Удалить свой плагин. */
export async function removePlugin(id: string): Promise<{ ok: boolean; message: string }> {
  const found = getPlugin(id);
  if (!found) return { ok: false, message: 'Плагин ' + id + ' не найден.' };
  if (!isEditable(found)) {
    return { ok: false, message: 'Встроенный плагин «' + found.name + '» удалить нельзя.' };
  }
  await savePlugins(allPlugins().filter((p) => p.id !== id));
  return { ok: true, message: 'Плагин «' + found.name + '» удалён.' };
}

/** Причина пропуска фото-шага: картинки нет или ничего не выделено. */
export type PhotoSkip = 'no_image' | 'no_selection';

export interface PhotoTargets {
  nodes: SceneNode[];
  skip?: PhotoSkip;
}

/** Все узлы доски в порядке появления, включая вложенные в фреймы и группы. */
function allNodes(doc: Document): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) walk(kids);
    }
  };
  walk(doc.nodes ?? []);
  return out;
}

function isImageWithSrc(n: SceneNode): boolean {
  return n.type === 'image' && !!(n as { src?: string }).src;
}

/** Картинки на доске с загруженным src — в порядке появления. */
export function boardImages(doc: Document): SceneNode[] {
  return allNodes(doc).filter(isImageWithSrc);
}

/** Картинки из выделения: сама картинка или вложенные в выбранный фрейм/группу. */
function selectedImages(doc: Document, selection?: string[]): SceneNode[] {
  if (!selection || !selection.length) return [];
  const ids = new Set(selection);
  const out: SceneNode[] = [];
  const walk = (nodes: SceneNode[], inside: boolean) => {
    for (const n of nodes) {
      const hit = inside || ids.has(n.id);
      if (hit && isImageWithSrc(n)) out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) walk(kids, hit);
    }
  };
  walk(doc.nodes ?? [], false);
  return out;
}

const PHOTO_TARGETS = ['first', 'last', 'all', 'selected', 'auto'] as const;

/**
 * Кого обрабатывает фото-шаг: явный id, либо first/last/all/selected/auto.
 * Неизвестная цель трактуется как последняя картинка (совместимость).
 */
export function photoTargets(doc: Document, step: PhotoStep, selection?: string[]): PhotoTargets {
  if (step.id) {
    const found = allNodes(doc).find((n) => n.id === step.id);
    return found && isImageWithSrc(found) ? { nodes: [found] } : { nodes: [], skip: 'no_image' };
  }
  const images = boardImages(doc);
  if (!images.length) return { nodes: [], skip: 'no_image' };
  const target = step.target && (PHOTO_TARGETS as readonly string[]).includes(step.target) ? step.target : 'last';
  if (target === 'all') return { nodes: images };
  if (target === 'first') return { nodes: [images[0]] };
  if (target === 'selected') {
    const picked = selectedImages(doc, selection);
    return picked.length ? { nodes: picked } : { nodes: [], skip: 'no_selection' };
  }
  if (target === 'auto') {
    const picked = selectedImages(doc, selection);
    if (picked.length) return { nodes: picked };
    return { nodes: [images[images.length - 1]] };
  }
  return { nodes: [images[images.length - 1]] };
}

/** Выполняет фото-шаги плагина по картинкам доски. */
export async function runPhotoSteps(
  steps: PhotoStep[],
  doc: Document,
  selection?: string[]
): Promise<{ doc: Document; lines: string[]; photoSkip?: PhotoSkip }> {
  const lines: string[] = [];
  let next = doc;
  let applied = 0;
  let skip: PhotoSkip | undefined;
  for (const step of steps) {
    const targets = photoTargets(next, step, selection);
    if (!targets.nodes.length) {
      const why: PhotoSkip = targets.skip ?? 'no_image';
      skip = skip ?? why;
      lines.push(
        why === 'no_selection'
          ? 'Фото-шаг ' + step.action + ': не выбрана картинка — пропущен.'
          : 'Фото-шаг ' + step.action + ': картинки на доске нет — пропущен.'
      );
      continue;
    }
    for (const node of targets.nodes) {
      const appliedStep = await runPhotoAction(step.action, { ...step, id: node.id }, next);
      next = appliedStep.doc;
      applied += 1;
      lines.push(appliedStep.summary);
    }
  }
  // Все фото-шаги пропущены — документ не меняем и сообщаем причину.
  if (!applied) return { doc, lines, photoSkip: skip ?? 'no_image' };
  return { doc: next, lines };
}

/**
 * Применить скелет плагина к доске.
 *
 * Операции доски выполняются сразу, фото-шаги — отдельным проходом
 * (их считает браузер через canvas), поэтому функция асинхронная.
 */
export async function applyPlugin(
  plugin: Plugin,
  doc: Document,
  selection?: string[],
  values?: PluginValues
): Promise<{ doc: Document; summary: string; photoSkip?: PhotoSkip }> {
  // CMS-плагин собирает блоки и настройки через свой движок: params → doc.cms и стартовый набор.
  if (plugin.id === PLUGIN_CMS_ID) {
    const cms = applyCmsPlugin(doc, values);
    return { doc: cms.doc, summary: cms.summary };
  }
  const { board, photo, generate } = splitPluginOps(resolvePluginOps(plugin, values));
  const res = applyBatch(doc, board);
  let next = res.doc;
  const lines = res.log.length ? res.log : [];
  let photoSkip: PhotoSkip | undefined;

  if (generate.length) {
    for (const step of generate as GenerateStep[]) {
      const gen = applyGenerateStep(next, step, selection);
      next = gen.doc;
      lines.push(...gen.log);
    }
  }

  if (photo.length) {
    const photoRun = await runPhotoSteps(photo, next, selection);
    next = photoRun.doc;
    lines.push(...photoRun.lines);
    photoSkip = photoRun.photoSkip;
  }

  return {
    doc: next,
    summary:
      'Плагин «' +
      plugin.name +
      '» применён.\n' +
      (lines.length ? lines.slice(0, 12).join('\n') : 'Операций нет') +
      (plugin.finish ? '\nДальше: ' + plugin.finish : ''),
    ...(photoSkip ? { photoSkip } : {})
  };
}

/**
 * Забирает плагины с сервера и сливает с локальными.
 * Встроенные приходят из пакета, поэтому сервер их не перезаписывает.
 */
export async function pullPluginsFromServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    // Сначала читаем локальное хранилище: без этого в кэше пусто,
    // и слияние затеряло бы плагины, которые есть только на устройстве.
    await loadPlugins();
    const res = await fetch(url + '/api/plugins', {
      headers: { authorization: 'Bearer ' + token }
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { plugins?: Plugin[] };
    const remote = (data.plugins ?? []).filter((p) => p && p.id);
    const map = new Map<string, Plugin>();
    for (const p of allPlugins()) map.set(p.id, p);
    for (const p of remote) {
      const cur = map.get(p.id);
      if (!cur || (p.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) map.set(p.id, p);
    }
    // Тянем с сервера — обратно отправлять нечего.
    await savePlugins([...map.values()], false);
    return true;
  } catch {
    return false;
  }
}

/** Отправляет написанные плагины на сервер. */
export async function pushPluginsToServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    // Без загрузки хранилища в кэше пусто — на сервер ушли бы только
    // встроенные плагины, а написанные агентом потерялись бы.
    await loadPlugins();
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    for (const p of allPlugins()) {
      if (p.author === 'builtin') continue;
      const res = await fetch(url + '/api/plugins', {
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

export { defaultIcon, isEditable, pluginBrief, pluginFull, pluginForks, pluginTags };
export type { Plugin, PluginIcon };
