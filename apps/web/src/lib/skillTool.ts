/**
 * Действия своих скиллов для агента.
 *
 * Встроенные рецепты (SKILLS) плюс те, что агент или пользователь сохранил
 * в хранилище знаний: скилл — повторяемый макет (имя, лист, когда применять
 * и JSON-операции как в apply_ops). Свои скиллы можно создавать, дорабатывать,
 * форкать из встроенных, применять и удалять; они синхронизируются с аккаунтом.
 */
import {
  SKILLS,
  findSkillIn,
  forkSkill,
  isEditableSkill,
  parseSkillCanvas,
  parseSkillOps,
  skillBrief,
  skillPlan,
  upsertSkill,
  type BatchOp,
  type Document,
  type Skill,
  type SkillInput
} from '@panel/core';
import { getSyncConfig, knowledgeNow, loadKnowledge, saveKnowledge } from './knowledge';
import { describeInstaAnalysis, resolveInstaSrc, instaSkillFromImage, fetchInstaPostByLink, isInstaPostLink } from './instaTool';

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

/** Сохранённые свои скиллы (без встроенных и без дублей). */
export function customSkills(): Skill[] {
  const stored = knowledgeNow().skills ?? [];
  const builtin = new Set(SKILLS.map((s) => s.id));
  const seen = new Set<string>();
  const out: Skill[] = [];
  for (const s of stored) {
    if (!s || typeof s.id !== 'string' || !s.id || !isEditableSkill(s)) continue;
    if (builtin.has(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

/** Все скиллы: встроенные плюс свои. */
export function allSkills(): Skill[] {
  return [...SKILLS, ...customSkills()];
}

/** Все скиллы с гарантией, что хранилище прочитано. */
export async function loadSkills(): Promise<Skill[]> {
  await loadKnowledge();
  return allSkills();
}

async function saveCustomSkills(skills: Skill[], push = true): Promise<void> {
  const state = knowledgeNow();
  await saveKnowledge({ ...state, skills });
  // Если сервер подключён — отправляем скиллы в аккаунт.
  if (!push) return;
  const cfg = getSyncConfig();
  if (cfg.enabled && cfg.token) void pushSkillsToServer(cfg.url, cfg.token);
}

export interface SkillSave {
  ok: boolean;
  skill?: Skill;
  created?: boolean;
  message: string;
}

/** Сохранить новый или доработать свой скилл. */
export async function saveSkill(input: SkillInput): Promise<SkillSave> {
  await loadSkills();
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const builtin = id ? SKILLS.find((s) => s.id === id) : undefined;
  if (builtin) {
    return {
      ok: false,
      message:
        '«' +
        builtin.title +
        '» (' +
        builtin.id +
        ') — встроенный скилл, напрямую не меняется. Сделай свою копию: skill action=fork id=' +
        builtin.id +
        ' (name — своё название), потом правь копию: skill action=save id=<новый id>.'
    };
  }
  const res = upsertSkill(customSkills(), { ...input, author: input.author ?? 'agent' });
  await saveCustomSkills(res.skills);
  return {
    ok: true,
    skill: res.skill,
    created: res.created,
    message:
      (res.created ? 'Скилл создан: ' : 'Скилл доработан: ') +
      '«' +
      res.skill.title +
      '» (' +
      res.skill.id +
      ', версия ' +
      (res.skill.version ?? 1) +
      ').'
  };
}

/** Сделать свою копию (форк) скилла: прототип не меняется, копия — своя. */
export async function forkSkillById(id: string, patch: Partial<SkillInput> = {}): Promise<SkillSave> {
  await loadSkills();
  const all = allSkills();
  const base = findSkillIn(all, id);
  if (!base) return { ok: false, message: 'Скилл ' + id + ' не найден. Список — skill action=list.' };
  const forked = forkSkill(base, patch, all);
  const next = customSkills().filter((s) => s.id !== forked.id);
  await saveCustomSkills([...next, forked]);
  return {
    ok: true,
    skill: forked,
    created: true,
    message:
      'Форк создан: «' +
      forked.title +
      '» (' +
      forked.id +
      '), прототип ' +
      base.id +
      '. Операций: ' +
      forked.ops.length +
      '. Дальше правь копию: skill action=save id=' +
      forked.id +
      ' (передавай только изменяемые поля: name, when, canvas, ops, finish, tags). Применить — skill action=use id=' +
      forked.id +
      '. Прототип не тронут.'
  };
}

/** Удалить свой скилл (встроенный удалить нельзя). */
export async function removeSkillById(id: string): Promise<{ ok: boolean; message: string }> {
  await loadSkills();
  const found = findSkillIn(allSkills(), id);
  if (!found) return { ok: false, message: 'Скилл ' + id + ' не найден. Список — skill action=list.' };
  if (!isEditableSkill(found)) {
    return {
      ok: false,
      message:
        'Встроенный скилл «' +
        found.title +
        '» удалить нельзя. Свою копию — можно: skill action=fork id=' +
        found.id +
        ' (name — своё название), потом skill action=remove по id копии.'
    };
  }
  const own = customSkills();
  if (!own.some((s) => s.id === found.id)) {
    return { ok: false, message: 'Скилл «' + found.title + '» не свой — удалить нельзя.' };
  }
  await saveCustomSkills(own.filter((s) => s.id !== found.id));
  return { ok: true, message: 'Скилл «' + found.title + '» (' + found.id + ') удалён.' };
}

function available(all: Skill[]): string {
  return all
    .map((s) => s.id)
    .slice(0, 60)
    .join(', ');
}

/**
 * Выполняет действие скилла и возвращает текст для агента.
 * action: list | get | save | fork | use | remove
 */
export async function runSkillAction(
  action: string,
  input: Record<string, unknown>,
  doc?: Document
): Promise<string> {
  await loadSkills();
  try {

    if (action === 'from_post') {
      const raw = str(input.url ?? input.link ?? input.image ?? input.src ?? input.id).trim();
      let src = '';
      let postNote = '';
      if (isInstaPostLink(raw)) {
        // Ссылка на пост: его открывает локальный сервер (oEmbed + картинка поста).
        try {
          const post = await fetchInstaPostByLink(raw);
          src = post.image;
          const who = post.author ? '@' + post.author : '';
          const cap = post.caption ? post.caption.replace(/\s+/g, ' ').slice(0, 110) : '';
          const line = [who, cap].filter(Boolean).join(': ');
          if (line) postNote = ' Пост ' + line + '.';
        } catch (e) {
          return (
            'По ссылке разобрать не вышло: ' +
            (e as Error).message +
            ' Если пост не открывается, загрузи скриншот поста на доску и повтори: skill action=from_post image=<id узла> (или data URL).'
          );
        }
      } else {
        src = resolveInstaSrc(input, doc) || (/^(data:image|https?:|blob:)/i.test(raw) ? raw : '');
      }
      if (!src) {
        return 'Для разбора нужна ссылка на пост Instagram (url=https://www.instagram.com/p/… или /reel/…) или картинка поста: положи её на доску и передай id узла в image (или data URL).';
      }
      const title = str(input.name ?? input.title).trim() || undefined;
      const { skill, analysis } = await instaSkillFromImage(src, { title });
      const saved = await saveSkill({
        title: skill.title,
        when: skill.when,
        canvas: skill.canvas.w + 'x' + skill.canvas.h,
        ops: skill.ops,
        finish: skill.finish,
        tags: skill.tags
      });
      const s = saved.skill ?? skill;
      return (
        describeInstaAnalysis(analysis) +
        postNote +
        ' ' +
        (saved.ok ? 'Скилл создан: «' + s.title + '» (' + s.id + ', версия ' + (s.version ?? 1) + ').' : saved.message) +
        ' Применить к доске — skill action=use id=' + s.id + ' (операции одним apply_ops).'
      );
    }

    if (action === 'list') {
      const all = allSkills();
      const q = str(input.query).trim().toLowerCase();
      const tag = str(input.tag).trim().toLowerCase();
      const limRaw = Number(input.limit ?? 50);
      const limit = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(200, Math.round(limRaw)) : 50;
      const found = all.filter((s) => {
        if (tag && !(s.tags ?? []).some((t) => t.toLowerCase() === tag)) return false;
        if (q) {
          const hay = [s.id, s.title, s.when, s.finish, ...(s.tags ?? [])].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const own = all.filter((s) => isEditableSkill(s)).length;
      const head = 'Скиллы (показано ' + Math.min(found.length, limit) + ' из ' + found.length + '): встроенных ' + (all.length - own) + ', своих ' + own + '.';
      const lines = found.slice(0, limit).map((s) => '• ' + skillBrief(s));
      const hints =
        'Применить — skill action=use id=<id> (или use_skill skill=<id>): операции выполняй одним apply_ops. ' +
        'Свой повторяемый макет сохрани: skill action=save (name, when, canvas, ops — JSON-массив как в apply_ops, finish, tags). ' +
        'Понравился встроенный, но нужно иначе — skill action=fork id=<id> (name — своё название), потом save и use по id копии.';
      if (!found.length) {
        return 'Скиллы по фильтру не нашлись. ' + head + (q || tag ? ' Сбрось query/tag или измени слова.' : '') + ' ' + hints;
      }
      return head + '\n' + lines.join('\n') + '\n' + hints;
    }

    if (action === 'get') {
      const key = str(input.id ?? input.skill ?? input.name).trim();
      const all = allSkills();
      const skill = findSkillIn(all, key);
      if (!skill) {
        return 'Скилл ' + (key || '—') + ' не найден. Доступные: ' + available(all) + '. Свой создаётся: skill action=save (name, when, canvas, ops, finish, tags).';
      }
      return [
        skillPlan(skill),
        'Автор: ' +
          (isEditableSkill(skill) ? (skill.author === 'user' ? 'пользователь' : 'агент') : 'встроенный') +
          (skill.tags?.length ? '; теги: ' + skill.tags.join(', ') : '') +
          (skill.forkOf ? '; прототип: ' + skill.forkOf : ''),
        'ОПЕРАЦИИ (JSON):',
        JSON.stringify(skill.ops),
        isEditableSkill(skill)
          ? 'Доработать — skill action=save id=' + skill.id + ' (передавай только изменяемые поля: name, when, canvas, ops, finish, tags). Удалить — skill action=remove id=' + skill.id + '.'
          : 'Своя копия для правок — skill action=fork id=' + skill.id + ' (name — своё название), потом save и use по копии.'
      ].join('\n');
    }

    if (action === 'save') {
      const all = allSkills();
      const id = str(input.id).trim();
      let cur = id ? all.find((s) => s.id.toLowerCase() === id.toLowerCase()) : undefined;
      if (cur && !isEditableSkill(cur)) {
        return (
          '«' +
          cur.title +
          '» (' +
          cur.id +
          ') — встроенный скилл, напрямую не меняется. Сделай свою копию: skill action=fork id=' +
          cur.id +
          ' (name — своё название), потом правь её: skill action=save id=<новый id>.'
        );
      }
      const name = str(input.name ?? input.title).trim();
      if (!cur && !name) {
        return 'Укажи name — название скилла. Пример: skill action=save name="Прайс студии", when="нужен прайс", canvas="1440x900", ops=[{"op":"add",...}], finish="что доделать", tags="прайс, услуги".';
      }
      let ops: BatchOp[] | undefined;
      if (input.ops !== undefined) {
        const parsed = parseSkillOps(input.ops);
        if (!parsed) {
          return 'ops не разобран: нужен JSON-массив операций, как в apply_ops. Пример: [{"op":"add","type":"rect","x":0,"y":0,"w":1440,"h":900,"fill":"#FFFFFF"}].';
        }
        ops = parsed;
      }
      let canvas: { w: number; h: number } | undefined;
      if (input.canvas !== undefined) {
        const parsed = parseSkillCanvas(input.canvas);
        if (!parsed) return 'canvas не разобран: укажи "1440x900" или {"w":1440,"h":900}.';
        canvas = parsed;
      }
      if (!canvas && !cur && doc?.size) canvas = { w: doc.size.w, h: doc.size.h };
      const res = await saveSkill({
        id: cur ? cur.id : id || undefined,
        title: name || cur?.title || 'Свой скилл',
        when: input.when !== undefined ? str(input.when) : undefined,
        canvas,
        ops,
        finish: input.finish !== undefined ? str(input.finish) : undefined,
        tags: input.tags !== undefined ? strList(input.tags) : undefined
      });
      if (!res.ok || !res.skill) return res.message;
      const sk = res.skill;
      return (
        res.message +
        ' Операций: ' +
        sk.ops.length +
        ', лист ' +
        sk.canvas.w +
        '×' +
        sk.canvas.h +
        '.' +
        (res.created ? '' : ' Изменены только переданные поля.') +
        ' Применить — skill action=use id=' +
        sk.id +
        ' (операции выполняй одним apply_ops). Правки — skill action=save id=' +
        sk.id +
        '.'
      );
    }

    if (action === 'fork') {
      const baseId = str(input.id ?? input.skill).trim();
      if (!baseId) {
        return 'Укажи прототип: skill action=fork id=landing (список — skill action=list). Своё название — name, остальные поля по желанию.';
      }
      let ops: BatchOp[] | undefined;
      if (input.ops !== undefined) {
        const parsed = parseSkillOps(input.ops);
        if (!parsed) return 'ops не разобран: нужен JSON-массив операций, как в apply_ops.';
        ops = parsed;
      }
      let canvas: { w: number; h: number } | undefined;
      if (input.canvas !== undefined) {
        const parsed = parseSkillCanvas(input.canvas);
        if (!parsed) return 'canvas не разобран: укажи "1440x900" или {"w":1440,"h":900}.';
        canvas = parsed;
      }
      const name = str(input.name ?? input.title).trim();
      const res = await forkSkillById(baseId, {
        name: name || undefined,
        when: str(input.when) || undefined,
        canvas,
        ops,
        finish: str(input.finish) || undefined,
        tags: input.tags !== undefined ? strList(input.tags) : undefined
      });
      return res.message;
    }

    if (action === 'use') {
      const key = str(input.id ?? input.skill ?? input.name).trim();
      const all = allSkills();
      const skill = findSkillIn(all, key);
      if (!skill) {
        return 'Скилл ' + (key || '—') + ' не найден. Доступные: ' + available(all) + '. Свой можно создать: skill action=save (name, when, canvas, ops, finish, tags).';
      }
      return (
        skillPlan(skill) +
        '\nОПЕРАЦИИ (выполни одним apply_ops):\n' +
        JSON.stringify(skill.ops)
      );
    }

    if (action === 'remove') {
      const id = str(input.id ?? input.name).trim();
      if (!id) return 'Укажи id скилла: skill action=remove id=<id>. Список — skill action=list.';
      const res = await removeSkillById(id);
      return res.message;
    }

    return 'Неизвестное действие скилла: ' + action + '. Действия: list, get, save, fork, use, remove.';
  } catch (err) {
    return 'Скиллы не ответили: ' + ((err as Error)?.message ?? 'ошибка');
  }
}

/**
 * Забирает свои скиллы с сервера и сливает с локальными.
 * Встроенные приходят из пакета, поэтому сервер их не перезаписывает.
 */
export async function pullSkillsFromServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    await loadSkills();
    const res = await fetch(url + '/api/skills', {
      headers: { authorization: 'Bearer ' + token }
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { skills?: Skill[] };
    const remote = (data.skills ?? []).filter((s) => s && s.id && isEditableSkill(s));
    const map = new Map<string, Skill>();
    for (const s of customSkills()) map.set(s.id, s);
    for (const s of remote) {
      if (SKILLS.some((b) => b.id === s.id)) continue;
      const cur = map.get(s.id);
      if (!cur || (s.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) map.set(s.id, s);
    }
    // Тянем с сервера — обратно отправлять нечего.
    await saveCustomSkills([...map.values()], false);
    return true;
  } catch {
    return false;
  }
}

/** Отправляет свои скиллы на сервер. */
export async function pushSkillsToServer(url: string, token: string): Promise<boolean> {
  if (!url || !token) return false;
  try {
    await loadSkills();
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    for (const s of customSkills()) {
      const res = await fetch(url + '/api/skills', {
        method: 'POST',
        headers,
        body: JSON.stringify(s)
      });
      if (!res.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}
