import { describe, expect, it } from 'vitest';
import {
  buildAgentContext,
  compactSchema,
  makeStepKeeper,
  setSheetCode,
  toolSchemas,
  toolSchemasCompact,
  runTool,
  trimOldSteps,
  type Document,
  type SheetCode
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

describe('компактные схемы инструментов', () => {
  it('compactSchema ужимает описания, но сохраняет имя, типы и обязательные поля', () => {
    const full = {
      name: 'demo',
      description: 'Первое предложение про инструмент. ' + 'Длинное пояснение '.repeat(40),
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'list | get | add — ' + 'подробности '.repeat(30) },
          limit: { type: 'number', description: 'Сколько вернуть' }
        },
        required: ['action']
      }
    };
    const c = compactSchema(full, 80, 30);
    expect(c.name).toBe('demo');
    expect(c.description.length).toBeLessThanOrEqual(81);
    expect(c.input_schema.required).toEqual(['action']);
    expect(c.input_schema.properties.action.type).toBe('string');
    expect(c.input_schema.properties.action.description.length).toBeLessThanOrEqual(31);
    expect(c.input_schema.properties.limit.description).toBe('Сколько вернуть');
  });

  it('toolSchemasCompact — те же инструменты, что и toolSchemas, но в разы меньше', () => {
    const full = toolSchemas();
    const compact = toolSchemasCompact(140, 30);
    expect(compact.length).toBe(full.length);
    expect(compact.map((s) => s.name)).toEqual(full.map((s) => s.name));
    for (let i = 0; i < full.length; i++) {
      expect(compact[i].input_schema.required ?? []).toEqual(full[i].input_schema.required ?? []);
      expect(Object.keys(compact[i].input_schema.properties)).toEqual(
        Object.keys(full[i].input_schema.properties)
      );
    }
    const fullLen = JSON.stringify(full).length;
    const compactLen = JSON.stringify(compact).length;
    expect(compactLen).toBeLessThan(fullLen - 2500);
  });
});

describe('контекст листа в режиме кода', () => {
  const big: SheetCode = {
    html: '<section class="hero">' + '<p>Текст</p>'.repeat(2000) + '</section>',
    css: '.hero{display:flex}' + '.x{color:red}'.repeat(2000),
    js: 'const a = 1;' + 'console.log(a);'.repeat(2000)
  };

  it('buildAgentContext отдаёт код с лимитом и подсказкой, где продолжить', () => {
    const doc = setSheetCode(empty(), big);
    const full = buildAgentContext(doc);
    const slim = buildAgentContext(doc, 160, { code: { htmlMax: 6000, cssMax: 4000, jsMax: 2000 } });
    expect(slim.length).toBeLessThan(full.length);
    expect(slim.length).toBeLessThan(16000);
    expect(slim).toContain('РЕЖИМ КОДА');
    expect(slim).toContain('code read offset=');
    expect(slim).toContain('code patch');
  });
});

describe('обрезка истории шагов агента', () => {
  it('makeStepKeeper удаляет старые шаги после базовой истории', () => {
    const messages: { role: string; content: string }[] = [
      { role: 'user', content: 'задача' }
    ];
    const keeper = makeStepKeeper(messages, messages.length, 2);
    for (let step = 0; step < 5; step++) {
      keeper.mark();
      messages.push({ role: 'assistant', content: 'шаг ' + step });
      messages.push({ role: 'user', content: 'результат ' + step });
    }
    keeper.mark();
    const dropped = keeper.prune();
    expect(dropped).toBeGreaterThan(0);
    expect(messages[0].content).toBe('задача');
    // остались только последние два шага плюс новый пустой
    const texts = messages.map((m) => m.content).join('|');
    expect(texts).not.toContain('шаг 1');
    expect(texts).not.toContain('шаг 2');
    expect(texts).toContain('шаг 4');
  });

  it('trimOldSteps ужимает длинные результаты и убирает старые снимки', () => {
    const messages: { role: string; content: unknown }[] = [
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: '1', content: 'x'.repeat(5000) },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }
        ]
      },
      { role: 'assistant', content: 'и'.repeat(5000) },
      { role: 'assistant', content: 'свежий ответ' }
    ];
    trimOldSteps(messages, 2);
    const first = messages[0].content as { type: string; content?: string }[];
    expect(String(first[0].content).length).toBeLessThan(1300);
    expect(String(first[0].content)).toContain('сокращено');
    expect(first[1].type).toBe('text');
    expect((messages[1].content as string).length).toBeLessThan(2100);
    expect(messages[2].content).toBe('свежий ответ');
  });

  it('trimOldSteps не выкидывает фото пользователя из базовой истории, но ужимает старые снимки шагов', () => {
    const messages: { role: string; content: unknown }[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'посмотри фото' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }
        ]
      },
      { role: 'assistant', content: 'шаг 0' },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 's1', content: 'Снимок листа' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BBB' } }
        ]
      }
    ];
    // Первый шаг запуска: базовые сообщения (с фото пользователя) не трогаем.
    trimOldSteps(messages, 1, 1200, 2000, 1200, 1);
    const base = messages[0].content as { type: string }[];
    expect(base[1].type).toBe('image');
    // Шаг стал старым: снимок агента заменён пометкой, фото пользователя на месте.
    trimOldSteps(messages, messages.length, 1200, 2000, 1200, 1);
    expect((messages[0].content as { type: string }[])[1].type).toBe('image');
    const step = messages[2].content as { type: string; text?: string }[];
    expect(step[1].type).toBe('text');
    expect(step[1].text).toBe('[снимок был показан ранее]');
  });
});

describe('ужимание аргументов инструментов и больших выводов', () => {
  it('trimOldSteps ужимает огромные строки в tool_use даже свежего шага', () => {
    const huge = '<section>' + 'я'.repeat(60000) + '</section>';
    const messages: { role: string; content: unknown; tool_calls?: unknown }[] = [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'code', input: { action: 'write', html: huge } }]
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Код листа записан' }] }
    ];
    trimOldSteps(messages, 0);
    const blocks = messages[0].content as { type: string; input: { action: string; html: string } }[];
    expect(blocks[0].input.action).toBe('write');
    expect(blocks[0].input.html.length).toBeLessThan(1400);
    expect(blocks[0].input.html).toContain('сокращено');
    expect(JSON.stringify(messages).length).toBeLessThan(3000);
  });

  it('trimOldSteps ужимает аргументы OpenAI tool_calls и не ломает JSON', () => {
    const args = JSON.stringify({ action: 'write', html: 'x'.repeat(50000), w: 1200 });
    const messages: { role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string }[] = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'code', arguments: args } }]
      },
      { role: 'tool', tool_call_id: 'c1', content: 'ok' }
    ];
    trimOldSteps(messages, 0);
    const calls = messages[0].tool_calls as { function: { name: string; arguments: string } }[];
    const parsed = JSON.parse(calls[0].function.arguments);
    expect(calls[0].function.name).toBe('code');
    expect(parsed.action).toBe('write');
    expect(parsed.w).toBe(1200);
    expect(parsed.html.length).toBeLessThan(1400);
    expect(calls[0].function.arguments.length).toBeLessThan(2000);
  });
});

describe('инструменты не отдают лишнего', () => {
  it('read_canvas и view_canvas на листе-коде дают краткую структуру, а не исходник целиком', () => {
    const doc = setSheetCode(empty(), {
      html: '<section>' + '<p>Очень длинный текст</p>'.repeat(3000) + '</section>',
      css: '.a{color:red}'.repeat(3000),
      js: 'const x = 1;'.repeat(3000)
    });
    const read = runTool(doc, { tool: 'read_canvas', args: {} });
    const view = runTool(doc, { tool: 'view_canvas', args: {} });
    for (const r of [read, view]) {
      // на кодовом листе инструменты блоков не отдают весь исходник
      expect(r.summary.length).toBeLessThan(16000);
      expect(r.summary).toMatch(/режиме кода|РЕЖИМ КОДА/);
      expect(r.summary).not.toContain('<p>Очень длинный текст</p>'.repeat(50));
      expect(r.summary).not.toContain('.a{color:red}'.repeat(50));
    }
  });

  it('get_node не возвращает base64 картинки и огромные строки', () => {
    const doc: Document = {
      ...empty(),
      nodes: [
        {
          id: 'img1',
          type: 'image',
          name: 'Фото',
          x: 10,
          y: 10,
          w: 100,
          h: 100,
          src: 'data:image/png;base64,' + 'A'.repeat(50000)
        } as never
      ]
    };
    const r = runTool(doc, { tool: 'get_node', args: { id: 'img1' } });
    expect(r.summary.length).toBeLessThan(4000);
    expect(r.summary).not.toContain('A'.repeat(1000));
    expect(r.summary).toContain('сокращено');
  });
});
