import { buildFontGenTtf, fontGenFamily, normalizeFontGenRecipe, type FontGenRecipe } from '@panel/core';

/**
 * Регистрация сгенерированных шрифтов в браузере: собираем TTF по рецепту
 * (с кэшем байтов), заводим FontFace и добавляем его в document.fonts.
 * Семейство включает отпечаток параметров, поэтому правка ручек даёт новое имя
 * и не конфликтует со старым начертанием в document.fonts.
 */
const bytesByKey = new Map<string, Uint8Array>();
const ready = new Set<string>();
const waiting = new Map<string, Promise<string>>();

function keyOf(r: FontGenRecipe): string {
  return [r.seed, r.style, r.weight, r.slant, r.wave, r.width, r.contrast].join('|');
}

/** TTF-байты шрифта по рецепту (кэшируются). */
export function fontGenTtf(r: FontGenRecipe): Uint8Array {
  const n = normalizeFontGenRecipe(r);
  if (!n) throw new Error('Некорректный рецепт шрифта');
  const key = keyOf(n);
  let b = bytesByKey.get(key);
  if (!b) {
    b = buildFontGenTtf(n);
    bytesByKey.set(key, b);
  }
  return b;
}

/** Шрифт уже в document.fonts? */
export function isFontGenReady(r: FontGenRecipe): boolean {
  const n = normalizeFontGenRecipe(r);
  return !!n && ready.has(fontGenFamily(n));
}

/** Зарегистрировать шрифт (если ещё нет) и вернуть имя семейства. */
export function ensureFontGen(r: FontGenRecipe): Promise<string> {
  const n = normalizeFontGenRecipe(r);
  if (!n) return Promise.reject(new Error('Некорректный рецепт шрифта'));
  const family = fontGenFamily(n);
  if (ready.has(family)) return Promise.resolve(family);
  const pending = waiting.get(family);
  if (pending) return pending;
  const job = (async () => {
    if (typeof document === 'undefined' || typeof FontFace === 'undefined') return family;
    // даём браузеру отрисовать «собираю…» перед синхронной сборкой TTF
    await new Promise((res) => setTimeout(res, 0));
    const bytes = fontGenTtf(n);
    const face = new FontFace(family, bytes.slice().buffer);
    await face.load();
    document.fonts.add(face);
    ready.add(family);
    return family;
  })();
  waiting.set(family, job);
  job.then(
    () => waiting.delete(family),
    () => waiting.delete(family)
  );
  return job;
}

/** Собрать все сгенерированные шрифты, использованные в документе. */
export function ensureDocFonts(doc: { nodes?: unknown }): void {
  const seen = new Set<string>();
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const n of list as { type?: string; fontGen?: unknown; children?: unknown }[]) {
      if (!n) continue;
      const r = normalizeFontGenRecipe(n.fontGen);
      if (n.type === 'text' && r) {
        const fam = fontGenFamily(r);
        if (!seen.has(fam) && !ready.has(fam)) {
          seen.add(fam);
          void ensureFontGen(r).catch(() => {});
        }
      }
      if (Array.isArray(n.children)) walk(n.children);
    }
  };
  walk(doc.nodes);
}
