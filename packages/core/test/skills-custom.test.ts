import { describe, expect, it } from 'vitest';
import {
  SKILLS,
  entriesFromSkills,
  findSkill,
  findSkillIn,
  forkSkill,
  isBuiltinSkill,
  isEditableSkill,
  parseSkillCanvas,
  parseSkillOps,
  runTool,
  sanitizeSkillOps,
  searchEntries,
  skillBrief,
  skillPlan,
  skillSlug,
  toolContract,
  toolSchemas,
  upsertSkill,
  type Document,
  type Skill,
  type SkillInput
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

const OPS = [{ op: 'add', type: 'rect', x: 0, y: 0, w: 100, h: 60, fill: '#FF0000' }];

describe('свои скиллы: чистка операций и листа', () => {
  it('sanitizeSkillOps берёт только объекты с op и не мутирует вход', () => {
    const src = [{ op: 'add', type: 'rect', x: 1 }, null, 'строка', { x: 1 }, { op: '' }, { op: 'update', id: 'a', patch: { x: 2 } }];
    const out = sanitizeSkillOps(src);
    expect(out.length).toBe(2);
    expect(out[0].op).toBe('add');
    expect(out[1].op).toBe('update');
    (out[0] as unknown as { x: number }).x = 99;
    expect((src[0] as { x: number }).x).toBe(1);
    expect(sanitizeSkillOps('не массив' as unknown)).toEqual([]);
  });

  it('sanitizeSkillOps ограничивает 400 операциями', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ op: 'add', type: 'rect', x: i }));
    expect(sanitizeSkillOps(many).length).toBe(400);
  });

  it('parseSkillOps разбирает JSON-строку и массив, битое — null', () => {
    expect(parseSkillOps(JSON.stringify(OPS))).toEqual(OPS);
    expect(parseSkillOps(OPS)).toEqual(OPS);
    expect(parseSkillOps('')).toEqual([]);
    expect(parseSkillOps('[]')).toEqual([]);
    expect(parseSkillOps('не json')).toBeNull();
    expect(parseSkillOps('{"op":"add"}')).toBeNull();
    expect(parseSkillOps(42 as unknown)).toBeNull();
    expect(parseSkillOps(undefined)).toEqual([]);
  });

  it('parseSkillCanvas понимает строку, объект и массив и зажимает границы', () => {
    expect(parseSkillCanvas('1440x900')).toEqual({ w: 1440, h: 900 });
    expect(parseSkillCanvas('1080×1080')).toEqual({ w: 1080, h: 1080 });
    expect(parseSkillCanvas(' 390 х 844 ')).toEqual({ w: 390, h: 844 });
    expect(parseSkillCanvas({ w: 1200, h: 628 })).toEqual({ w: 1200, h: 628 });
    expect(parseSkillCanvas({ width: 800, height: 600 })).toEqual({ w: 800, h: 600 });
    expect(parseSkillCanvas([512, 512])).toEqual({ w: 512, h: 512 });
    expect(parseSkillCanvas('5x5')).toEqual({ w: 16, h: 16 });
    expect(parseSkillCanvas('99999x2')).toEqual({ w: 8192, h: 16 });
    expect(parseSkillCanvas('abc')).toBeNull();
    expect(parseSkillCanvas({ w: -1, h: 10 })).toBeNull();
    expect(parseSkillCanvas({})).toBeNull();
    expect(parseSkillCanvas(null)).toBeNull();
  });
});

describe('свои скиллы: id, автор, поиск', () => {
  it('skillSlug транслитерирует название и разрешает совпадения', () => {
    expect(skillSlug('Прайс студии')).toBe('prays_studii');
    expect(skillSlug('Прайс студии', ['prays_studii'])).toBe('prays_studii_2');
    expect(skillSlug('Прайс студии', ['prays_studii', 'prays_studii_2'])).toBe('prays_studii_3');
    expect(skillSlug('!!!')).toBe('skill');
    expect(skillSlug('A'.repeat(100)).length).toBeLessThanOrEqual(36);
  });

  it('встроенные скиллы помечены как встроенные, свои — редактируемые', () => {
    expect(isBuiltinSkill(SKILLS[0])).toBe(true);
    expect(isEditableSkill(SKILLS[0])).toBe(false);
    const custom: Skill = { ...SKILLS[0], id: 'my_skill', author: 'agent' };
    expect(isBuiltinSkill(custom)).toBe(false);
    expect(isEditableSkill(custom)).toBe(true);
    expect(isEditableSkill({ ...SKILLS[0], author: 'user' })).toBe(true);
  });

  it('findSkillIn ищет по id, названию и «когда» в своём списке', () => {
    const custom: Skill = {
      id: 'prays',
      title: 'Прайс студии',
      when: 'клиент просит стоимость услуг',
      canvas: { w: 1440, h: 900 },
      ops: [],
      finish: '',
      author: 'agent'
    };
    const all = [...SKILLS, custom];
    expect(findSkillIn(all, 'prays')?.id).toBe('prays');
    expect(findSkillIn(all, 'ПРАЙС')?.id).toBe('prays');
    expect(findSkillIn(all, 'стоимость')?.id).toBe('prays');
    expect(findSkillIn(all, 'landing')?.id).toBe('landing');
    expect(findSkillIn(all, 'нет такого')).toBeNull();
    expect(findSkillIn(all, '')).toBeNull();
    // старый findSkill по-прежнему знает только встроенные
    expect(findSkill('prays')).toBeNull();
  });

  it('skillBrief помечает свой скилл и показывает лист и теги', () => {
    const custom: Skill = {
      id: 'prays',
      title: 'Прайс',
      when: 'нужен прайс',
      canvas: { w: 1440, h: 900 },
      ops: [],
      finish: '',
      author: 'agent',
      tags: ['прайс']
    };
    expect(skillBrief(custom)).toContain('[свой]');
    expect(skillBrief(custom)).toContain('1440×900');
    expect(skillBrief(custom)).toContain('[прайс]');
    expect(skillBrief(SKILLS[0])).not.toContain('[свой]');
  });
});

describe('свои скиллы: сохранение и форк', () => {
  it('upsertSkill создаёт скилл: имя, лист, операции, автор, версия', () => {
    const custom: SkillInput[] = [];
    void custom;
    const input = { name: 'Прайс студии', when: 'клиент просит стоимость', canvas: '1440x900', ops: OPS, finish: 'вставь цены', tags: 'Прайс, Услуги, прайс' };
    const res = upsertSkill([], input, 1000);
    expect(res.created).toBe(true);
    const sk = res.skill;
    expect(sk.id).toBe('prays_studii');
    expect(sk.title).toBe('Прайс студии');
    expect(sk.when).toBe('клиент просит стоимость');
    expect(sk.canvas).toEqual({ w: 1440, h: 900 });
    expect(sk.ops).toEqual(OPS);
    expect(sk.finish).toBe('вставь цены');
    expect(sk.tags).toEqual(['прайс', 'услуги']);
    expect(sk.author).toBe('agent');
    expect(sk.version).toBe(1);
    expect(sk.createdAt).toBe(1000);
    expect(sk.updatedAt).toBe(1000);
    expect(res.skills.length).toBe(1);
  });

  it('upsertSkill без полей подставляет разумные значения по умолчанию', () => {
    const res = upsertSkill([], { name: '' }, 5);
    expect(res.skill.title).toBe('Свой скилл');
    expect(res.skill.canvas).toEqual({ w: 1440, h: 900 });
    expect(res.skill.ops).toEqual([]);
    expect(res.skill.id).toBe('svoy_skill');
    const res2 = upsertSkill([], { title: 'Визитка' }, 5);
    expect(res2.skill.title).toBe('Визитка');
    expect(res2.skill.author).toBe('agent');
  });

  it('upsertSkill дорабатывает свой скилл: версия растёт, лишнее не затирается', () => {
    const first = upsertSkill([], { name: 'Прайс', when: 'нужен прайс', ops: OPS, finish: 'цены', tags: 'прайс', canvas: '1200x800' }, 1000);
    const second = upsertSkill(first.skills, { id: first.skill.id, finish: 'новые цены' }, 2000);
    expect(second.created).toBe(false);
    expect(second.skill.version).toBe(2);
    expect(second.skill.createdAt).toBe(1000);
    expect(second.skill.updatedAt).toBe(2000);
    expect(second.skill.title).toBe('Прайс');
    expect(second.skill.when).toBe('нужен прайс');
    expect(second.skill.ops).toEqual(OPS);
    expect(second.skill.tags).toEqual(['прайс']);
    expect(second.skill.canvas).toEqual({ w: 1200, h: 800 });
    expect(second.skill.finish).toBe('новые цены');
    expect(second.skills.length).toBe(1);
    expect(first.skills[0].finish).toBe('цены'); // вход не мутирован
  });

  it('upsertSkill с чужим id создаёт скилл с этим id, а не перезаписывает чужой', () => {
    const first = upsertSkill([], { name: 'Прайс', ops: OPS }, 1);
    const res = upsertSkill(first.skills, { id: 'custom_id', name: 'Другой скилл' }, 2);
    expect(res.created).toBe(true);
    expect(res.skill.id).toBe('custom_id');
    expect(res.skills.map((s) => s.id)).toEqual(['prays', 'custom_id']);
  });

  it('forkSkill делает свою копию встроенного, не трогая прототип', () => {
    const base = SKILLS[0];
    const forked = forkSkill(base, { name: 'Мой лендинг' }, SKILLS, 500);
    expect(forked.id).toBe(base.id + '_v2');
    expect(forked.title).toBe('Мой лендинг');
    expect(forked.author).toBe('agent');
    expect(forked.forkOf).toBe(base.id);
    expect(forked.version).toBe(1);
    expect(forked.ops.length).toBe(base.ops.length);
    expect(forked.ops).not.toBe(base.ops);
    expect(forked.createdAt).toBe(500);
    (forked.ops[0] as unknown as { fill?: string }).fill = '#000000';
    expect((base.ops[0] as unknown as { fill?: string }).fill).not.toBe('#000000');
    expect(base.author).toBeUndefined();
  });

  it('forkSkill нумерует копии и умеет переопределять поля', () => {
    const base = SKILLS[0];
    const first = forkSkill(base, {}, SKILLS, 1);
    expect(first.title).toBe(base.title + ' — своя');
    const second = forkSkill(base, { canvas: '1080x1080', ops: [{ op: 'add', type: 'rect', x: 1 }], when: 'иначе', finish: 'своё', tags: 'мой' }, [...SKILLS, first], 2);
    expect(second.id).toBe(base.id + '_v3');
    expect(second.canvas).toEqual({ w: 1080, h: 1080 });
    expect(second.ops.length).toBe(1);
    expect(second.when).toBe('иначе');
    expect(second.finish).toBe('своё');
    expect(second.tags).toEqual(['мой']);
    expect(second.forkOf).toBe(base.id);
  });

  it('цикл: форк → сохранение правок → применение операций', () => {
    let own: Skill[] = [];
    const forked = forkSkill(SKILLS[0], { name: 'Лендинг-прайс', when: 'клиент просит прайс' }, [...SKILLS, ...own], 10);
    own = [forked];
    const saved = upsertSkill(own, { id: forked.id, name: 'Лендинг-прайс v2', ops: [...forked.ops, { op: 'text', text: 'Цены', x: 96, y: 300, w: 400, size: 32 }] as never }, 20);
    expect(saved.created).toBe(false);
    expect(saved.skill.version).toBe(2);
    expect(saved.skill.forkOf).toBe('landing');
    own = saved.skills;
    const found = findSkillIn([...SKILLS, ...own], 'лендинг-прайс');
    expect(found?.id).toBe(forked.id);
    const plan = skillPlan(found!);
    expect(plan).toContain('СКИЛЛ: Лендинг-прайс v2');
    const doc = runTool(empty(), { tool: 'apply_ops', args: { ops: JSON.stringify(found!.ops) } });
    expect(doc.doc.nodes.length).toBeGreaterThan(5);
    expect(doc.summary).toContain('Выполнено операций');
  });
});

describe('свои скиллы в поиске и инструменте skill', () => {
  it('entriesFromSkills добавляет свои скиллы с тегом «свой» и не дублирует встроенные', () => {
    const builtin = entriesFromSkills();
    expect(builtin.length).toBe(SKILLS.length);
    expect(builtin.every((x) => x.kind === 'skill' && x.use === 'use_skill skill=' + x.id)).toBe(true);
    const custom: Skill = {
      id: 'prays',
      title: 'Прайс студии',
      when: 'клиент просит стоимость услуг',
      canvas: { w: 1440, h: 900 },
      ops: [],
      finish: 'вставь цены',
      author: 'agent',
      tags: ['услуги']
    };
    const withOwn = entriesFromSkills([custom, { ...SKILLS[0], author: 'agent' }]);
    expect(withOwn.length).toBe(SKILLS.length + 1);
    const entry = withOwn.find((x) => x.id === 'prays')!;
    expect(entry.tags).toContain('свой');
    expect(entry.use).toBe('use_skill skill=prays');
    const r = searchEntries('прайс студии', withOwn);
    expect(r.hits[0].id).toBe('prays');
    const r2 = searchEntries('свой', withOwn);
    expect(r2.hits.map((h) => h.id)).toContain('prays');
  });

  it('runTool skill возвращает skillAction для всех действий и не меняет доску', () => {
    const d = empty();
    for (const action of ['list', 'get', 'save', 'fork', 'use', 'remove']) {
      const r = runTool(d, { tool: 'skill', args: { action } });
      expect(r.skillAction).toBe(action);
      expect(r.doc).toBe(d);
    }
  });

  it('runTool skill: без action — list, неизвестное действие честно называется', () => {
    const d = empty();
    expect(runTool(d, { tool: 'skill', args: {} }).skillAction).toBe('list');
    const bad = runTool(d, { tool: 'skill', args: { action: 'магия' } });
    expect(bad.skillAction).toBe('магия');
    expect(bad.summary).toContain('fork');
  });

  it('инструмент skill есть в схеме и контракте, контракт в лимите', () => {
    const schema = toolSchemas().find((s) => s.name === 'skill');
    expect(schema).toBeTruthy();
    expect(schema?.input_schema.required).toEqual(['action']);
    expect(schema?.input_schema.properties.action).toBeTruthy();
    expect(schema?.input_schema.properties.ops).toBeTruthy();
    const c = toolContract();
    expect(c.length).toBeLessThan(9600);
    expect(c).toContain('- skill ');
    expect(c).toContain('skill save');
    expect(c).toContain('skill fork');
    // закреплённые строки не пострадали
    expect(c).toContain('fork (id, name? — своя копия встроенного)');
    expect(c).toContain('Рецепт (use_skill)');
    expect(c).toContain('lettering');
    expect(c).toContain('backdrop');
    expect(c).toContain('composition');
  });
});
