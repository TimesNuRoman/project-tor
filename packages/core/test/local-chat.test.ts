import { describe, expect, it } from 'vitest';
import {
  explainLocalEngineError,
  lenientJson,
  normalizeLocalMessages,
  parseToolCalls,
  stripToolBlocks,
  visibleStreamText
} from '../src';

describe('локальные модели: текстовые вызовы инструментов', () => {
  it('OpenAI-формат текстом: type=function, function.name, arguments-объект', () => {
    const raw =
      'Сейчас поправлю шапку.\n{"type":"function","function":{"name":"code","arguments":{"action":"write","html":"<h1>Привет</h1>","css":"h1{color:#ff4d2e}"}}}';
    expect(parseToolCalls(raw)).toEqual([
      { tool: 'code', args: { action: 'write', html: '<h1>Привет</h1>', css: 'h1{color:#ff4d2e}' } }
    ]);
  });

  it('arguments строкой JSON и массив вызовов (tool_calls)', () => {
    const raw = JSON.stringify({
      tool_calls: [
        { id: 'call_1', type: 'function', function: { name: 'code', arguments: '{"action":"patch","target":"html","find":"a","replace":"b"}' } },
        { id: 'call_2', type: 'function', function: { name: 'read_canvas', arguments: '{}' } }
      ]
    });
    expect(parseToolCalls(raw)).toEqual([
      { tool: 'code', args: { action: 'patch', target: 'html', find: 'a', replace: 'b' } },
      { tool: 'read_canvas', args: {} }
    ]);
  });

  it('массив из двух независимых вызовов в тексте', () => {
    const raw =
      '[{"type":"function","function":{"name":"list_sheets","arguments":{}}},{"name":"list_layers","arguments":"{}"}]';
    expect(parseToolCalls(raw)).toEqual([{ tool: 'list_sheets', args: {} }, { tool: 'list_layers', args: {} }]);
  });

  it('Qwen/Llama: <tool_call>{…}</tool_call> и Hermes {"name","arguments"}', () => {
    const qwen = '<tool_call>\n{"name": "code", "arguments": {"action": "read"}}\n</tool_call>';
    expect(parseToolCalls(qwen)).toEqual([{ tool: 'code', args: { action: 'read' } }]);
    const llama = 'Правлю. <|tool_call|>{"name":"write_note","arguments":{"text":"готово"}}';
    expect(parseToolCalls(llama)).toEqual([{ tool: 'write_note', args: { text: 'готово' } }]);
    const anthropic = '{"type":"tool_use","name":"code","input":{"action":"clear"}}';
    expect(parseToolCalls(anthropic)).toEqual([{ tool: 'code', args: { action: 'clear' } }]);
  });

  it('Mistral: [TOOL_CALLS] [{…}]', () => {
    const raw = '[TOOL_CALLS] [{"name": "list_sheets", "arguments": {}}]';
    expect(parseToolCalls(raw)).toEqual([{ tool: 'list_sheets', args: {} }]);
  });

  it('наш прежний формат и блок tool работают как раньше', () => {
    expect(parseToolCalls('{"tool":"code","args":{"action":"read"}}')).toEqual([{ tool: 'code', args: { action: 'read' } }]);
    const fenced = 'Сейчас.\n' + String.fromCharCode(96).repeat(3) + 'tool\n{"tool":"read_canvas","args":{}}\n' + String.fromCharCode(96).repeat(3);
    expect(parseToolCalls(fenced)).toEqual([{ tool: 'read_canvas', args: {} }]);
  });

  it('lenientJson чинит переводы строк в строках и висячие запятые', () => {
    const broken = '{"action":"write","html":"<h1>Привет</h1>\n<p>Текст</p>","css":"h1 { color: red; }",}';
    expect(lenientJson(broken)).toEqual({
      action: 'write',
      html: '<h1>Привет</h1>\n<p>Текст</p>',
      css: 'h1 { color: red; }'
    });
    expect(lenientJson('не json')).toBeNull();
  });

  it('вызов с сырым переносом строки внутри html всё равно разбирается', () => {
    const raw = '{"type":"function","function":{"name":"code","arguments":{"action":"write","html":"<h1>А</h1>\n<p>Б</p>"}}}';
    // имитируем настоящий сырой перевод строки в строке JSON
    const rawNewline = raw.replace('\\n', '\n');
    expect(parseToolCalls(rawNewline)).toEqual([
      { tool: 'code', args: { action: 'write', html: '<h1>А</h1>\n<p>Б</p>' } }
    ]);
  });

  it('обычный текст и HTML без признаков вызова не считаются вызовом', () => {
    expect(parseToolCalls('Готово! Заголовок и кнопка на месте.')).toEqual([]);
    expect(parseToolCalls('<section class="hero"><h1>Студия</h1></section>')).toEqual([]);
    expect(parseToolCalls('{"action":"write","html":"<h1>x</h1>"}')).toEqual([]);
  });

  it('stripToolBlocks прячет текстовый вызов, оставляя текст ответа', () => {
    const raw =
      'Сейчас поправлю шапку. {"type":"function","function":{"name":"code","arguments":{"action":"write","html":"<h1>Привет</h1>"}}} Готово.';
    expect(stripToolBlocks(raw)).toContain('Сейчас поправлю шапку.');
    expect(stripToolBlocks(raw)).toContain('Готово.');
    expect(stripToolBlocks(raw)).not.toContain('function');
    expect(stripToolBlocks('<tool_call>{"name":"code","arguments":{"action":"read"}}</tool_call>')).toBe('');
  });

  it('visibleStreamText скрывает и недописанный вызов', () => {
    expect(visibleStreamText('Привет! {"type":"function","function":{"name":"code","arguments":{"html":"<h1>А')).toBe('Привет! ');
    expect(visibleStreamText('Готово. <tool_call>{"name":"list')).toBe('Готово. ');
    const complete =
      'Сейчас. {"type":"function","function":{"name":"code","arguments":{"action":"read"}}} Затем.';
    expect(visibleStreamText(complete)).toBe('Сейчас.  Затем.');
  });
});

describe('локальные модели: сообщения и ошибки шаблона', () => {
  it('normalizeLocalMessages — ровно одно системное сообщение в начале', () => {
    const out = normalizeLocalMessages([
      { role: 'system', content: 'Правила' },
      { role: 'user', content: 'Привет' },
      { role: 'assistant', content: 'Слушаю' },
      { role: 'system', content: 'Добавка' }
    ]);
    expect(out[0]).toEqual({ role: 'system', content: 'Правила\n\nДобавка' });
    expect(out.filter((m) => m.role === 'system').length).toBe(1);
    expect(out.slice(1).map((m) => m.role)).toEqual(['user', 'assistant']);
    // системное не первым — переезжает в начало
    const moved = normalizeLocalMessages([
      { role: 'user', content: 'раз' },
      { role: 'system', content: 'правила' }
    ]);
    expect(moved.map((m) => m.role)).toEqual(['system', 'user']);
    // без системных — порядок не меняется
    const none = normalizeLocalMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
    expect(none.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('explainLocalEngineError узнаёт ошибки шаблона и инструментов', () => {
    const sys = explainLocalEngineError('{"error":{"message":"Error: Jinja Exception: System message must be at the beginning."}}');
    expect(sys?.needsText).toBe(true);
    const schema = explainLocalEngineError(
      '{"error":{"message":"Unable to generate parser for this template. Automatic parser generation failed: json_schema"}}'
    );
    expect(schema?.needsText).toBe(true);
    expect(explainLocalEngineError('tools param requires --jinja flag')?.needsText).toBe(true);
    expect(explainLocalEngineError('model file not found')).toBeNull();
    expect(explainLocalEngineError('')).toBeNull();
  });
});
