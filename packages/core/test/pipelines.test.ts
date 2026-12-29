import { describe, expect, it } from 'vitest';
import {
  PIPELINES,
  applyPipelineVars,
  entriesFromPipelines,
  findPipelineIn,
  forkPipeline,
  getVarPath,
  isBuiltinPipeline,
  isEditablePipeline,
  parsePipelineParams,
  parsePipelineSteps,
  pipelineBrief,
  pipelinePlan,
  pipelineSlug,
  resolvePipelineParams,
  runTool,
  sanitizePipelineParams,
  sanitizePipelineSteps,
  searchEntries,
  searchKindFilter,
  toolContract,
  toolSchemas,
  upsertPipeline,
  type Document,
  type Pipeline,
  type PipelineInput
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

const STEPS = [
  { tool: 'read_canvas', args: {} },
  { tool: 'apply_ops', args: { ops: '{{last.ops}}' }, note: 'собрать' }
];

describe('пайплайны: чистка шагов и параметров', () => {
  it('sanitizePipelineSteps оставляет только объекты с tool и клонирует args', () => {
    const args = { x: 10, nested: { y: 2 } };
    const src = [{ tool: 'read_canvas', args }, null, 'строка', { tool: '' }, { tool: ' inspect_layout ', note: 'проверка', optional: true }, { args: {} }];
    const out = sanitizePipelineSteps(src);
    expect(out.length).toBe(2);
    expect(out[0].tool).toBe('read_canvas');
    expect(out[0].args).toEqual({ x: 10, nested: { y: 2 } });
    expect(out[0].args).not.toBe(args);
    expect(out[1]).toEqual({ tool: 'inspect_layout', note: 'проверка', optional: true });
    (out[0].args as { x: number }).x = 99;
    expect(args.x).toBe(10);
    expect(sanitizePipelineSteps('не массив' as unknown)).toEqual([]);
  });

  it('sanitizePipelineSteps ограничивает 40 шагами', () => {
    const many = Array.from({ length: 60 }, () => ({ tool: 'read_canvas' }));
    expect(sanitizePipelineSteps(many).length).toBe(40);
  });

  it('parsePipelineSteps разбирает JSON-строку и массив, битое — null', () => {
    expect(parsePipelineSteps(JSON.stringify(STEPS))).toHaveLength(2);
    expect(parsePipelineSteps(STEPS)).toHaveLength(2);
    expect(parsePipelineSteps('')).toEqual([]);
    expect(parsePipelineSteps('[]')).toEqual([]);
    expect(parsePipelineSteps('не json')).toBeNull();
    expect(parsePipelineSteps('{"tool":"read_canvas"}')).toBeNull();
    expect(parsePipelineSteps(42 as unknown)).toBeNull();
    expect(parsePipelineSteps(undefined)).toEqual([]);
  });

  it('sanitizePipelineParams понимает массив объектов, строку «имя=умолчание», объект', () => {
    const fromArr = sanitizePipelineParams([
      { name: 'x', default: 100, required: true, label: 'Отступ', hint: 'в px' },
      { name: 'title', default: 'Заголовок' },
      { name: 'x', default: 5 },
      { name: '' }
    ]);
    expect(fromArr).toEqual([
      { name: 'x', label: 'Отступ', default: 100, required: true, hint: 'в px' },
      { name: 'title', default: 'Заголовок' }
    ]);
    const fromStr = sanitizePipelineParams('size=48, color=#EDE82B, logo');
    expect(fromStr).toEqual([{ name: 'size', default: '48' }, { name: 'color', default: '#EDE82B' }, { name: 'logo' }]);
    const fromObj = sanitizePipelineParams({ a: 1, b: 'два' });
    expect(fromObj).toEqual([{ name: 'a', default: 1 }, { name: 'b', default: 'два' }]);
    expect(sanitizePipelineParams('!?')).toEqual([]);
  });

  it('sanitizePipelineParams ограничивает 12 параметрами и чистит имена', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ name: 'p' + i }));
    expect(sanitizePipelineParams(many).length).toBe(12);
    const clean = sanitizePipelineParams([{ name: '  -x! ' }, { name: '!!имя' }]);
    expect(clean.map((p) => p.name)).toEqual(['x', 'имя']);
  });

  it('parsePipelineParams: JSON-массив/объект/строка, битый JSON — null', () => {
    expect(parsePipelineParams('[{"name":"x","default":10}]')).toEqual([{ name: 'x', default: 10 }]);
    expect(parsePipelineParams('{"x":10,"y":"да"}')).toEqual([{ name: 'x', default: 10 }, { name: 'y', default: 'да' }]);
    expect(parsePipelineParams('x=10, y')).toEqual([{ name: 'x', default: '10' }, { name: 'y' }]);
    expect(parsePipelineParams('[')).toBeNull();
    expect(parsePipelineParams('42')).toEqual([]);
    expect(parsePipelineParams(undefined)).toEqual([]);
  });
});

describe('пайплайны: id, поиск, сохранение, форк', () => {
  it('pipelineSlug транслитерирует название с запасным id «pipeline»', () => {
    expect(pipelineSlug('Аудит перед сдачей')).toBe('audit_pered_sdachey');
    expect(pipelineSlug('Аудит перед сдачей', ['audit_pered_sdachey'])).toBe('audit_pered_sdachey_2');
    expect(pipelineSlug('!!!')).toBe('pipeline');
  });

  it('findPipelineIn ищет по id, названию и «когда»', () => {
    const custom: Pipeline = {
      id: 'my_pipe',
      title: 'Быстрый прайс',
      when: 'клиент просит стоимость',
      steps: STEPS,
      author: 'agent'
    };
    const all = [...PIPELINES, custom];
    expect(findPipelineIn(all, 'my_pipe')?.id).toBe('my_pipe');
    expect(findPipelineIn(all, 'БЫСТРЫЙ')?.id).toBe('my_pipe');
    expect(findPipelineIn(all, 'стоимость')?.id).toBe('my_pipe');
    expect(findPipelineIn(all, 'pipe_audit')?.id).toBe('pipe_audit');
    expect(findPipelineIn(all, 'нет такого')).toBeNull();
    expect(findPipelineIn(all, '')).toBeNull();
  });

  it('встроенные пайплайны валидны: шаги — существующие инструменты, без вложенных и скриншотов', () => {
    expect(PIPELINES.length).toBeGreaterThanOrEqual(3);
    const names = new Set(toolSchemas().map((s) => s.name));
    for (const p of PIPELINES) {
      expect(p.id).toBeTruthy();
      expect(p.title).toBeTruthy();
      expect(p.when).toBeTruthy();
      expect(p.steps.length).toBeGreaterThanOrEqual(2);
      for (const st of p.steps) {
        expect(names.has(st.tool), p.id + ': ' + st.tool).toBe(true);
        expect(st.tool).not.toBe('pipeline');
        expect(st.tool).not.toBe('take_screenshot');
      }
      expect(isBuiltinPipeline(p)).toBe(true);
      expect(isEditablePipeline(p)).toBe(false);
    }
    const landing = PIPELINES.find((p) => p.id === 'pipe_landing')!;
    expect(landing.steps.some((s) => s.tool === 'apply_ops' && s.args?.ops === '{{last.ops}}')).toBe(true);
    expect(pipelineBrief(landing)).toContain('шагов 3');
    expect(pipelineBrief(landing)).not.toContain('[свой]');
    expect(pipelinePlan(landing)).toContain('ПАЙПЛАЙН:');
  });

  it('upsertPipeline создаёт пайплайн: имя, шаги, параметры, автор, версия', () => {
    const res = upsertPipeline([], { name: 'Аудит перед сдачей', when: 'проверить макет', steps: STEPS, params: 'порог=80', tags: 'Аудит, быстро, аудит' }, 100);
    expect(res.created).toBe(true);
    const p = res.pipeline;
    expect(p.id).toBe('audit_pered_sdachey');
    expect(p.title).toBe('Аудит перед сдачей');
    expect(p.when).toBe('проверить макет');
    expect(p.steps).toEqual(STEPS);
    expect(p.params).toEqual([{ name: 'порог', default: '80' }]);
    expect(p.tags).toEqual(['аудит', 'быстро']);
    expect(p.author).toBe('agent');
    expect(p.version).toBe(1);
    expect(p.createdAt).toBe(100);
    expect(p.updatedAt).toBe(100);
    expect(isEditablePipeline(p)).toBe(true);
  });

  it('upsertPipeline дорабатывает свой: версия растёт, лишнее не затирается', () => {
    const first = upsertPipeline([], { name: 'Аудит', when: 'проверка', steps: STEPS, params: 'x=1', tags: 'быстро' }, 100);
    const second = upsertPipeline(first.pipelines, { id: first.pipeline.id, when: 'проверка перед сдачей' }, 200);
    expect(second.created).toBe(false);
    expect(second.pipeline.version).toBe(2);
    expect(second.pipeline.createdAt).toBe(100);
    expect(second.pipeline.updatedAt).toBe(200);
    expect(second.pipeline.title).toBe('Аудит');
    expect(second.pipeline.steps).toEqual(STEPS);
    expect(second.pipeline.params).toEqual([{ name: 'x', default: '1' }]);
    expect(second.pipeline.tags).toEqual(['быстро']);
    expect(second.pipeline.when).toBe('проверка перед сдачей');
    expect(first.pipelines[0].when).toBe('проверка');
  });

  it('forkPipeline делает свою копию, не трогая прототип', () => {
    const base = PIPELINES[0];
    const forked = forkPipeline(base, { name: 'Мой аудит' }, PIPELINES, 500);
    expect(forked.id).toBe(base.id + '_v2');
    expect(forked.title).toBe('Мой аудит');
    expect(forked.author).toBe('agent');
    expect(forked.forkOf).toBe(base.id);
    expect(forked.version).toBe(1);
    expect(forked.steps).toEqual(base.steps);
    expect(forked.steps).not.toBe(base.steps);
    expect(forked.steps[0]).not.toBe(base.steps[0]);
    (forked.steps[0] as { tool: string }).tool = 'list_nodes';
    expect(base.steps[0].tool).toBe('read_canvas');
  });

  it('forkPipeline нумерует копии и умеет переопределять поля', () => {
    const base = PIPELINES[0];
    const first = forkPipeline(base, {}, PIPELINES, 1);
    expect(first.title).toBe(base.title + ' — своя');
    const second = forkPipeline(
      base,
      { steps: [{ tool: 'inspect_layout' }], params: 'depth=2', when: 'иначе', tags: 'мой' },
      [...PIPELINES, first],
      2
    );
    expect(second.id).toBe(base.id + '_v3');
    expect(second.steps).toEqual([{ tool: 'inspect_layout' }]);
    expect(second.params).toEqual([{ name: 'depth', default: '2' }]);
    expect(second.when).toBe('иначе');
    expect(second.tags).toEqual(['мой']);
    expect(second.forkOf).toBe(base.id);
  });
});

describe('пайплайны: подстановки и параметры запуска', () => {
  it('getVarPath читает вложенные пути и не падает на мусоре', () => {
    const vars = { x: 10, canvas: { w: 1440, h: 900 }, last: { id: 'n1', ops: [{ op: 'add' }] } };
    expect(getVarPath(vars, 'x')).toBe(10);
    expect(getVarPath(vars, 'canvas.w')).toBe(1440);
    expect(getVarPath(vars, 'last.id')).toBe('n1');
    expect(getVarPath(vars, 'last.ops')).toEqual([{ op: 'add' }]);
    expect(getVarPath(vars, 'nope.deep')).toBeUndefined();
    expect(getVarPath(vars, 'x.y')).toBeUndefined();
  });

  it('applyPipelineVars: целая строка — с типом, внутри строки — текстом', () => {
    const vars = { size: 48, flag: true, title: 'Привет', canvas: { w: 1440 }, last: { ops: [{ op: 'add' }], id: 'n7' } };
    expect(applyPipelineVars('{{size}}', vars)).toBe(48);
    expect(applyPipelineVars('{{flag}}', vars)).toBe(true);
    expect(applyPipelineVars('{{title}}', vars)).toBe('Привет');
    expect(applyPipelineVars('{{last.ops}}', vars)).toBe(JSON.stringify([{ op: 'add' }]));
    expect(applyPipelineVars('{{last.id}}', vars)).toBe('n7');
    expect(applyPipelineVars('Заголовок: {{title}} ({{canvas.w}}px)', vars)).toBe('Заголовок: Привет (1440px)');
    expect(applyPipelineVars('{{ неизвестно }}', vars)).toBe('{{ неизвестно }}');
    expect(applyPipelineVars('x {{size}} y', vars)).toBe('x 48 y');
  });

  it('applyPipelineVars рекурсивно обходит объекты и массивы и не мутирует вход', () => {
    const args = { w: '{{w}}', steps: [{ text: 'a {{w}}' }, '{{w}}'], nested: { h: '{{h}}' }, keep: 5, none: null };
    const vars = { w: 100, h: 50 };
    const out = applyPipelineVars(args, vars) as typeof args & { w: unknown };
    expect(out.w).toBe(100);
    expect(out.steps).toEqual([{ text: 'a 100' }, 100]);
    expect(out.nested.h).toBe(50);
    expect(out.keep).toBe(5);
    expect(out.none).toBeNull();
    expect(args.w).toBe('{{w}}');
  });

  it('applyPipelineVars понимает кириллические имена и дефисы', () => {
    const vars = { 'размер-шрифта': 24, 'название': 'Прайс' };
    expect(applyPipelineVars('{{ название }}', vars)).toBe('Прайс');
    expect(applyPipelineVars('{{размер-шрифта}}', vars)).toBe(24);
  });

  it('resolvePipelineParams: дефолты → переданные, обязательные без значения — missing', () => {
    const p: Pipeline = {
      id: 'p',
      title: 'P',
      when: 'w',
      steps: STEPS,
      params: [
        { name: 'size', default: 48 },
        { name: 'title', required: true },
        { name: 'color', default: '#000' }
      ]
    };
    const a = resolvePipelineParams(p, { title: 'Прайс', color: '#EDE82B' });
    expect(a.missing).toEqual([]);
    expect(a.values).toEqual({ size: 48, title: 'Прайс', color: '#EDE82B' });
    const b = resolvePipelineParams(p, '{"title":"Из строки","size":64}');
    expect(b.values).toEqual({ size: 64, title: 'Из строки', color: '#000' });
    const c = resolvePipelineParams(p, { title: '' });
    expect(c.missing).toEqual(['title']);
    const d = resolvePipelineParams(p, 'не json');
    expect(d.missing).toEqual(['title']);
    expect(resolvePipelineParams({ id: 'q', title: 'Q', when: 'w', steps: STEPS } as Pipeline, undefined).values).toEqual({});
  });
});

describe('пайплайны в поиске и инструменте pipeline', () => {
  it('entriesFromPipelines: встроенные и свои с тегом «свой», без дублей', () => {
    const builtin = entriesFromPipelines();
    expect(builtin.length).toBe(PIPELINES.length);
    expect(builtin.every((x) => x.kind === 'pipeline' && (x.use ?? '').startsWith('pipeline run id='))).toBe(true);
    const custom: Pipeline = {
      id: 'fast_price',
      title: 'Быстрый прайс',
      when: 'быстро собрать прайс-лист',
      steps: STEPS,
      params: [{ name: 'title', required: true }],
      tags: ['прайс'],
      author: 'agent'
    };
    const withOwn = entriesFromPipelines([custom, { ...PIPELINES[0], author: 'agent' }]);
    expect(withOwn.length).toBe(PIPELINES.length + 1);
    const entry = withOwn.find((x) => x.id === 'fast_price')!;
    expect(entry.tags).toContain('свой');
    expect(entry.use).toBe('pipeline run id=fast_price params={…}');
    expect(entry.hint).toContain('параметры: title');
    const r = searchEntries('быстрый прайс', withOwn);
    expect(r.hits[0].id).toBe('fast_price');
    expect(searchEntries('аудит макета', withOwn).hits.some((h) => h.id === 'pipe_audit')).toBe(true);
    expect(searchKindFilter('pipelines')).toEqual(['pipeline']);
  });

  it('runTool pipeline возвращает pipelineAction и не меняет доску', () => {
    const d = empty();
    for (const action of ['list', 'get', 'save', 'fork', 'run', 'remove']) {
      const r = runTool(d, { tool: 'pipeline', args: { action } });
      expect(r.pipelineAction).toBe(action);
      expect(r.doc).toBe(d);
    }
  });

  it('runTool pipeline: без action — list, неизвестное действие честно называется', () => {
    const d = empty();
    expect(runTool(d, { tool: 'pipeline', args: {} }).pipelineAction).toBe('list');
    const bad = runTool(d, { tool: 'pipeline', args: { action: 'магия' } });
    expect(bad.pipelineAction).toBe('магия');
    expect(bad.summary).toContain('run');
  });

  it('инструмент pipeline есть в схеме и контракте, контракт в лимите', () => {
    const schema = toolSchemas().find((s) => s.name === 'pipeline');
    expect(schema).toBeTruthy();
    expect(schema?.input_schema.required).toEqual(['action']);
    expect(schema?.input_schema.properties.steps).toBeTruthy();
    expect(schema?.input_schema.properties.params).toBeTruthy();
    const c = toolContract();
    expect(c.length).toBeLessThan(9600);
    expect(c).toContain('- pipeline ');
    expect(c).toContain('pipeline save');
    expect(c).toContain('pipeline run');
    expect(c).toContain('{{last.ops}}');
    expect(c).toContain('{{last.id}}');
    // закреплённые строки не пострадали
    expect(c).toContain('fork (id, name? — своя копия встроенного)');
    expect(c).toContain('Рецепт (use_skill)');
    expect(c).toContain('Плагин (plugin)');
    expect(c).toContain('Не рисуй макет вместо плагина');
    expect(c).toContain('фото-шаги');
    expect(c).toContain('lettering');
    expect(c).toContain('backdrop');
    expect(c).toContain('composition');
    expect(c).toContain('skill save');
    expect(c).toContain('skill fork');
  });
});
