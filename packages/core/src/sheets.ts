import type { Document, SceneNode, Sheet } from './types';

/** Гарантирует наличие листов и активного листа. */
export function ensureSheets(doc: Document): Document {
  if (!doc.sheets || !doc.sheets.length) {
    const sheet: Sheet = {
      id: 'sheet_1',
      name: 'Лист 1',
      w: doc.size.w,
      h: doc.size.h,
      background: doc.background,
      nodes: doc.nodes
    };
    return { ...doc, sheets: [sheet], activeSheetId: sheet.id };
  }
  return doc;
}

/** Синхронизирует содержимое активного листа с документом. */
export function syncActiveSheet(doc: Document): Document {
  if (!doc.sheets || !doc.sheets.length) return doc;
  const id = doc.activeSheetId ?? doc.sheets[0].id;
  let changed = false;
  const sheets = doc.sheets.map((s) => {
    if (s.id !== id) return s;
    if (
      s.nodes === doc.nodes &&
      s.w === doc.size.w &&
      s.h === doc.size.h &&
      s.background === doc.background
    ) {
      return s;
    }
    changed = true;
    return {
      ...s,
      nodes: doc.nodes,
      w: doc.size.w,
      h: doc.size.h,
      background: doc.background
    };
  });
  const next =
    !changed && doc.activeSheetId === id ? doc : { ...doc, sheets, activeSheetId: id };
  return dropServiceSheet(next);
}

/**
 * Служебный «Лист 1» без кода не храним: проект живёт на одном бесконечном
 * канвасе. Настоящие листы (несколько страниц, брендбук, лист с кодом,
 * лист с собственным именем) остаются.
 */
function dropServiceSheet(doc: Document): Document {
  if (!doc.sheets || doc.sheets.length !== 1) return doc;
  const only = doc.sheets[0];
  if (only.code || !/^Лист \d+$/.test(only.name.trim())) return doc;
  const { sheets: _sheets, activeSheetId: _active, ...rest } = doc;
  return rest;
}

/** Все листы, включая активный. */
/** Находит лист по id или по названию (без учёта регистра). */
export function findSheet(doc: Document, idOrName: string): Sheet | null {
  const sheets = listSheets(doc);
  const key = idOrName.trim().toLowerCase();
  return (
    sheets.find((s) => s.id.toLowerCase() === key) ??
    sheets.find((s) => s.name.trim().toLowerCase() === key) ??
    sheets.find((s) => s.name.trim().toLowerCase().includes(key)) ??
    null
  );
}

export function listSheets(doc: Document): Sheet[] {
  if (!doc.sheets || !doc.sheets.length) {
    return [
      {
        id: doc.activeSheetId ?? 'sheet_1',
        name: 'Лист 1',
        w: doc.size.w,
        h: doc.size.h,
        background: doc.background,
        nodes: doc.nodes
      }
    ];
  }
  return doc.sheets;
}

/** Переключает активный лист. */
export function switchSheet(doc: Document, sheetId: string): Document {
  const sheets = listSheets(doc);
  const target = sheets.find((s) => s.id === sheetId);
  if (!target) return doc;
  const synced = syncActiveSheet(doc);
  const nextSheets = sheets.map((s) =>
    s.id === target.id
      ? { ...s, nodes: target.nodes, w: target.w, h: target.h, background: target.background }
      : s
  );
  return {
    ...synced,
    sheets: nextSheets,
    activeSheetId: target.id,
    nodes: target.nodes,
    size: { w: target.w, h: target.h },
    background: target.background
  };
}

/** Добавляет новый лист и делает его активным. */
export function addSheet(
  doc: Document,
  name?: string,
  size?: { w: number; h: number }
): Document {
  const synced = ensureSheets(syncActiveSheet(doc));
  const sheets = listSheets(synced);
  // предсказуемый id: sheet_1, sheet_2, ... — модель не выдумывает
  let n = sheets.length + 1;
  while (sheets.some((s) => s.id === 'sheet_' + n)) n += 1;
  const id = 'sheet_' + n;
  const sheet: Sheet = {
    id,
    name: name ?? 'Лист ' + (sheets.length + 1),
    w: size?.w ?? doc.size.w,
    h: size?.h ?? doc.size.h,
    background: doc.background,
    nodes: []
  };
  return {
    ...synced,
    sheets: [...sheets, sheet],
    activeSheetId: id,
    nodes: [],
    size: { w: sheet.w, h: sheet.h }
  };
}

/** Переименовывает лист. */
export function renameSheet(doc: Document, sheetId: string, name: string): Document {
  const sheets = listSheets(doc).map((s) => (s.id === sheetId ? { ...s, name } : s));
  return { ...doc, sheets };
}

/** Удаляет лист (активный удалить нельзя). */
export function removeSheet(doc: Document, sheetId: string): Document {
  const sheets = listSheets(doc);
  if (sheets.length <= 1) return doc;
  const active = doc.activeSheetId ?? sheets[0].id;
  if (active === sheetId) return doc;
  return { ...doc, sheets: sheets.filter((s) => s.id !== sheetId) };
}

/** Переносит узлы на другой лист (или копирует их). */
export function moveNodesToSheet(
  doc: Document,
  ids: string[],
  sheetId: string,
  mode: 'move' | 'copy' = 'move'
): Document {
  const sheets = listSheets(doc);
  const target = sheets.find((s) => s.id === sheetId);
  if (!target) return doc;
  const active = doc.activeSheetId ?? sheets[0].id;

  // ищем узлы на любом листе
  const picked: SceneNode[] = [];
  const sourceById = new Map<string, string>();
  for (const s of sheets) {
    for (const n of s.nodes) {
      if (!ids.includes(n.id)) continue;
      picked.push(n);
      sourceById.set(n.id, s.id);
    }
  }
  if (!picked.length) return doc;

  const nextSheets = sheets.map((s) => {
    let nodes = s.nodes;
    if (mode === 'move') {
      nodes = nodes.filter((n) => !ids.includes(n.id));
    }
    if (s.id === target.id) {
      const existing = new Set(nodes.map((n) => n.id));
      nodes = [...nodes, ...picked.filter((n) => !existing.has(n.id))];
    }
    return { ...s, nodes };
  });

  const synced = syncActiveSheet(doc);
  const activeSheet = nextSheets.find((s) => s.id === active);
  return {
    ...synced,
    sheets: nextSheets,
    nodes: activeSheet ? activeSheet.nodes : synced.nodes
  };
}

/** Ищет узел по id на любом листе. */
export function findOnAnySheet(
  doc: Document,
  id: string
): { node: SceneNode; sheetId: string } | null {
  for (const s of listSheets(doc)) {
    const stack = [...s.nodes];
    while (stack.length) {
      const n = stack.shift()!;
      if (n.id === id) return { node: n, sheetId: s.id };
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) stack.push(...kids);
    }
  }
  return null;
}
