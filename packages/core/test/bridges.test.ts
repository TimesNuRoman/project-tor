import { describe, expect, it } from 'vitest';
import {
  AGY_PREFIX,
  ZED_MODELS_FALLBACK,
  ZED_PREFIX,
  agyModelLabel,
  bridgeModelId,
  bridgeModelKey,
  bridgeModelNote,
  bridgeProvider,
  bridgeProviderTitle,
  buildAgyPrompt,
  buildZedEnvelope,
  createAgyStreamConverter,
  createZedStreamConverter,
  isBridgeModel,
  normalizeZedCatalog,
  normalizeZedModelId,
  parseAgyModels,
  parseAgyStreamLine,
  zedModelLabel
} from '../src/bridges';

const sseParse = (s: string): any[] =>
  s
    .split('\n\n')
    .map((p) => p.trim())
    .filter((p) => p.startsWith('data: '))
    .map((p) => p.slice(6))
    .filter((p) => p !== '[DONE]')
    .map((p) => JSON.parse(p));

describe('мосты Antigravity и Zed: id моделей', () => {
  it('разбирает префиксы провайдеров', () => {
    expect(bridgeProvider('antigravity/gemini-helium')).toBe('antigravity');
    expect(bridgeProvider('zed/claude-sonnet-5')).toBe('zed');
    expect(bridgeProvider('local/Qwen.gguf')).toBeNull();
    expect(bridgeProvider('pollinations/gpt-oss')).toBeNull();
    expect(bridgeProvider('')).toBeNull();
    expect(isBridgeModel('antigravity/gemini-hydrogen')).toBe(true);
    expect(isBridgeModel('MiniMax-M3')).toBe(false);
  });
  it('чистое имя модели и обратная сборка ключа', () => {
    expect(bridgeModelId('antigravity/gemini-helium')).toBe('gemini-helium');
    expect(bridgeModelId('zed/gpt-5.5')).toBe('gpt-5.5');
    expect(bridgeModelId('MiniMax-M3')).toBe('MiniMax-M3');
    expect(bridgeModelKey('antigravity', 'gemini-helium')).toBe(AGY_PREFIX + 'gemini-helium');
    expect(bridgeModelKey('zed', 'gpt-5.5')).toBe(ZED_PREFIX + 'gpt-5.5');
  });
  it('подписи провайдеров и моделей', () => {
    expect(bridgeProviderTitle('antigravity')).toBe('Antigravity');
    expect(bridgeProviderTitle('zed')).toBe('Zed');
    expect(agyModelLabel('gemini-helium')).toBe('Gemini Helium');
    expect(agyModelLabel('claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(agyModelLabel('gemini-4-neon-xhigh')).toBe('Gemini 4 Neon Extra High');
    expect(zedModelLabel('claude-sonnet-5')).toBe('Claude Sonnet 5');
    expect(zedModelLabel('zed/gpt-6-luna')).toBe('GPT-6 Luna');
    expect(zedModelLabel('unknown-model')).toBe('Unknown Model');
    expect(bridgeModelNote('antigravity/gemini-helium')).toContain('agy');
    expect(bridgeModelNote('zed/gpt-5.5')).toContain('Zed');
    expect(bridgeModelNote('MiniMax-M3')).toBe('');
  });
});

describe('Antigravity: вывод «agy models»', () => {
  it('JSON-массив строк и объектов', () => {
    expect(parseAgyModels('["gemini-helium","claude-opus-5-5"]').map((m) => m.id)).toEqual(['gemini-helium', 'claude-opus-5-5']);
    const objs = parseAgyModels(JSON.stringify([{ id: 'gemini-hydrogen', display_name: 'Gemini Hydrogen' }, { model: 'gemini-4-neon-xhigh', description: 'Extra High' }]));
    expect(objs[0]).toMatchObject({ id: 'gemini-hydrogen', name: 'Gemini Hydrogen' });
    expect(objs[1]).toMatchObject({ id: 'gemini-4-neon-xhigh', name: 'Gemini 4 Neon Extra High', note: 'Extra High' });
    expect(parseAgyModels('{"models":[{"id":"gemini-3-flash","name":"Gemini 3 Flash"}]}')).toEqual([{ id: 'gemini-3-flash', name: 'Gemini 3 Flash' }]);
  });
  it('обычные строки: имя, описание, заголовки и дубли', () => {
    const text = [
      'Available models:',
      '',
      '  * gemini-helium      Gemini Helium — быстрая модель',
      '- claude-opus-5-5 — Claude Opus 5.5',
      'gemini-helium  повтор',
      'Usage: agy -p --model <id>',
      'gpt-5.5 | GPT-5.5 | размышления'
    ].join('\n');
    const models = parseAgyModels(text);
    expect(models.map((m) => m.id)).toEqual(['gemini-helium', 'claude-opus-5-5', 'gpt-5.5']);
    expect(models[0]).toMatchObject({ id: 'gemini-helium', name: 'Gemini Helium', note: 'быстрая модель' });
    expect(models[1].id).toBe('claude-opus-5-5');
  });
  it('пустой вывод и мусор', () => {
    expect(parseAgyModels('')).toEqual([]);
    expect(parseAgyModels('no models found')).toEqual([]);
    expect(parseAgyModels('{}')).toEqual([]);
  });
});

describe('Antigravity: запрос и поток', () => {
  it('переписка схлопывается в один промпт с системой и последним вопросом', () => {
    const prompt = buildAgyPrompt([
      { role: 'system', content: 'Ты дизайнер.' },
      { role: 'user', content: 'Собери шапку' },
      { role: 'assistant', content: 'Готово' },
      { role: 'user', content: 'Добавь меню' }
    ]);
    expect(prompt).toContain('Ты дизайнер.');
    expect(prompt).toContain('Собери шапку');
    expect(prompt).toContain('Ассистент:\nГотово');
    expect(prompt).toContain('Добавь меню');
    expect(prompt.indexOf('Ты дизайнер.')).toBeLessThan(prompt.indexOf('Добавь меню'));
    expect(prompt.trimEnd().endsWith('Ответь на последнее сообщение пользователя. Не используй свои инструменты и не меняй файлы — просто напиши ответ.')).toBe(true);
  });
  it('длинная история — старые реплики выбрасываются, последняя остаётся', () => {
    const messages = [{ role: 'system', content: 'Система' }];
    for (let i = 0; i < 30; i++) messages.push({ role: 'user', content: 'Старое сообщение номер ' + i + ' ' + 'текст '.repeat(60) });
    messages.push({ role: 'user', content: 'ПОСЛЕДНИЙ ВОПРОС' });
    const prompt = buildAgyPrompt(messages, 4000);
    expect(prompt.length).toBeLessThanOrEqual(4000);
    expect(prompt).toContain('ПОСЛЕДНИЙ ВОПРОС');
    expect(prompt).toContain('Система');
    expect(prompt).not.toContain('Старое сообщение номер 0 ');
  });
  it('разбор строк NDJSON', () => {
    expect(parseAgyStreamLine('{"event":"init","conversation_id":"c1","init":{"cwd":"/w","permission_mode":"request-review"}}')).toEqual({});
    const delta = parseAgyStreamLine('{"event":"step_update","step_update":{"step_index":3,"state":"DONE","step_type":"agent_response","text_delta":"Привет"}}');
    expect(delta).toEqual({ text: 'Привет' });
    expect(parseAgyStreamLine('{"event":"step_update","step_update":{"step_type":"thinking","text_delta":"думаю"}}')).toEqual({ thinking: 'думаю' });
    expect(parseAgyStreamLine('{"event":"step_update","step_update":{"step_type":"user_input","text_delta":"запрос"}}')).toEqual({});
    expect(parseAgyStreamLine('{"event":"result","result":{"status":"SUCCESS","response":"Готовый ответ","usage":{"total_tokens":10}}}')).toMatchObject({ response: 'Готовый ответ', finished: true });
    expect(parseAgyStreamLine('{"event":"result","result":{"status":"ERROR","error":"нет квоты"}}')).toMatchObject({ error: 'нет квоты', finished: true });
    expect(parseAgyStreamLine('{"event":"result","status":"CANCELLED"}')).toMatchObject({ error: 'Antigravity CLI не смог ответить', finished: true });
    expect(parseAgyStreamLine('не json')).toBeNull();
    expect(parseAgyStreamLine('')).toBeNull();
  });
  it('поток agy превращается в OpenAI SSE (дельты, затем DONE)', () => {
    const conv = createAgyStreamConverter('antigravity/gemini-helium');
    let out = '';
    out += conv.push('{"event":"init"}\n{"event":"step_update","step_update":{"step_type":"agent_response","text_del');
    out += conv.push('ta":"Привет, "}}\n');
    out += conv.push('{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"мир"}}\n');
    out += conv.push('{"event":"result","result":{"status":"SUCCESS","response":"Привет, мир"}}\n');
    out += conv.finish();
    const chunks = sseParse(out);
    const text = chunks.map((c) => c.choices?.[0]?.delta?.content ?? '').join('');
    expect(text).toBe('Привет, мир');
    expect(chunks[0].choices[0].delta.role).toBe('assistant');
    expect(chunks[chunks.length - 1].choices[0].finish_reason).toBe('stop');
    expect(out.endsWith('data: [DONE]\n\n')).toBe(true);
    expect(conv.error()).toBeNull();
  });
  it('если дельт не было — берём финальный response из result', () => {
    const conv = createAgyStreamConverter('antigravity/gemini-hydrogen');
    let out = conv.push('{"event":"init"}\n{"event":"result","result":{"status":"SUCCESS","response":"Ответ целиком"}}\n');
    out += conv.finish();
    const text = sseParse(out).map((c) => c.choices?.[0]?.delta?.content ?? '').join('');
    expect(text).toBe('Ответ целиком');
  });
  it('ошибка agy попадает в error()', () => {
    const conv = createAgyStreamConverter('antigravity/gemini-hydrogen');
    let out = conv.push('{"event":"result","result":{"status":"ERROR","error":"нужен вход"}}\n');
    out += conv.finish();
    expect(conv.error()?.message).toBe('нужен вход');
    expect(out).not.toContain('[DONE]');
  });
});

describe('Zed: каталог и запрос', () => {
  it('нормализация id и каталога', () => {
    expect(normalizeZedModelId('zed/gpt-5.5')).toBe('gpt-5.5');
    expect(normalizeZedModelId('zed-ai/Claude-Sonnet-5')).toBe('claude-sonnet-5');
    expect(normalizeZedModelId('gpt-6-luna')).toBe('gpt-6-luna');
    const cat = normalizeZedCatalog({
      models: [
        { id: 'claude-sonnet-5', display_name: 'Claude Sonnet 5', provider: 'anthropic', max_token_count: 1000000, max_output_tokens: 128000, supports_thinking: true, supports_images: true, supports_tools: true, is_latest: true },
        { id: 'disabled-model', is_disabled: true },
        { id: 'gpt-6-luna', display_name: 'GPT-6 Luna', provider: 'open_ai', max_token_count: 400000, max_output_tokens: 128000, supports_reasoning: true, supports_tools: true }
      ],
      default_model: 'gpt-6-luna',
      recommended_models: ['claude-sonnet-5']
    });
    expect(cat.defaultModel).toBe('gpt-6-luna');
    expect(cat.recommended).toEqual(['claude-sonnet-5']);
    expect(cat.models.map((m) => m.id)).toEqual(['claude-sonnet-5', 'gpt-6-luna']);
    expect(cat.models[0]).toMatchObject({ name: 'Claude Sonnet 5', provider: 'anthropic', context: 1000000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true });
    expect(cat.models[1]).toMatchObject({ supportsReasoning: true, supportsImages: false });
    expect(ZED_MODELS_FALLBACK.length).toBeGreaterThanOrEqual(10);
    expect(ZED_MODELS_FALLBACK.every((m) => m.id && m.name && m.provider)).toBe(true);
  });
  it('конверт для Anthropic-модели: система, история, инструменты и результаты', () => {
    const env = buildZedEnvelope(
      {
        model: 'zed/claude-sonnet-5',
        max_tokens: 2048,
        messages: [
          { role: 'system', content: 'Ты дизайнер.' },
          { role: 'user', content: 'Собери шапку' },
          { role: 'assistant', content: 'Сейчас', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'code', arguments: '{"action":"read"}' } }] },
          { role: 'tool', tool_call_id: 'call_1', content: 'код листа' },
          { role: 'user', content: 'Добавь меню' }
        ],
        tools: [{ type: 'function', function: { name: 'code', description: 'Код листа', parameters: { type: 'object', properties: { action: { type: 'string' } } } } }]
      },
      { id: 'claude-sonnet-5', provider: 'anthropic', output: 64000 }
    );
    expect(env.provider).toBe('anthropic');
    expect(env.model).toBe('claude-sonnet-5');
    expect(env.intent).toBe('user_prompt');
    expect(typeof env.thread_id).toBe('string');
    const req = env.provider_request as any;
    expect(req.model).toBe('claude-sonnet-5');
    expect(req.max_tokens).toBe(2048);
    expect(req.system).toBe('Ты дизайнер.');
    expect(req.tools[0]).toEqual({ name: 'code', description: 'Код листа', input_schema: { type: 'object', properties: { action: { type: 'string' } } } });
    expect(req.messages[0]).toEqual({ role: 'user', content: [{ type: 'text', text: 'Собери шапку' }] });
    expect(req.messages[1].content[1]).toEqual({ type: 'tool_use', id: 'call_1', name: 'code', input: { action: 'read' } });
    expect(req.messages[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: [{ type: 'text', text: 'код листа' }], is_error: false }] });
    expect(req.messages[3]).toEqual({ role: 'user', content: [{ type: 'text', text: 'Добавь меню' }] });
  });
  it('конверт для OpenAI-модели: Responses API (instructions, input, function_call)', () => {
    const env = buildZedEnvelope(
      {
        model: 'gpt-6-luna',
        max_tokens: 4096,
        messages: [
          { role: 'system', content: 'Ты дизайнер.' },
          { role: 'user', content: 'Привет' },
          { role: 'assistant', content: '', tool_calls: [{ id: 'call_9', type: 'function', function: { name: 'list_nodes', arguments: '{"limit":5}' } }] },
          { role: 'tool', tool_call_id: 'call_9', content: 'узлы' }
        ],
        tools: [{ type: 'function', function: { name: 'list_nodes', description: 'Список', parameters: { type: 'object', properties: {} } } }]
      },
      { id: 'gpt-6-luna', provider: 'open_ai', output: 128000 }
    );
    expect(env.provider).toBe('open_ai');
    const req = env.provider_request as any;
    expect(req.stream).toBe(true);
    expect(req.instructions).toBe('Ты дизайнер.');
    expect(req.max_output_tokens).toBe(4096);
    expect(req.input[0]).toEqual({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Привет' }] });
    expect(req.input[1]).toEqual({ type: 'function_call', call_id: 'call_9', name: 'list_nodes', arguments: '{"limit":5}' });
    expect(req.input[2]).toEqual({ type: 'function_call_output', call_id: 'call_9', output: 'узлы' });
    expect(req.tools[0]).toEqual({ type: 'function', name: 'list_nodes', description: 'Список', parameters: { type: 'object', properties: {} } });
    expect(env.temperature).toBe(1);
  });
});

describe('Zed: поток → OpenAI SSE', () => {
  it('Anthropic-события: текст и tool_use', () => {
    const conv = createZedStreamConverter('zed/claude-sonnet-5');
    let out = conv.push(
      [
        '{"event":{"type":"message_start","message":{"model":"claude-sonnet-5"}}}',
        '{"event":{"type":"content_block_delta","index":0,"delta":{"text":"Сейчас "}}}',
        '{"event":{"type":"content_block_delta","index":0,"delta":{"text":"соберу"}}}',
        '{"event":{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"code","input":{}}}}',
        '{"event":{"type":"content_block_delta","index":1,"delta":{"partial_json":"{\\"action\\":\\"read\\"}"}}}',
        '{"event":{"type":"content_block_stop","index":1}}',
        '{"event":{"type":"message_delta","delta":{"stop_reason":"tool_use"}}}',
        '{"event":{"type":"message_stop"}}'
      ].join('\n') + '\n'
    );
    out += conv.finish();
    const chunks = sseParse(out);
    const text = chunks.map((c) => c.choices?.[0]?.delta?.content ?? '').join('');
    expect(text).toBe('Сейчас соберу');
    const tc = chunks.map((c) => c.choices?.[0]?.delta?.tool_calls?.[0]).find(Boolean);
    expect(tc).toMatchObject({ id: 'toolu_1', type: 'function', function: { name: 'code', arguments: '{"action":"read"}' } });
    const finish = chunks[chunks.length - 1].choices[0].finish_reason;
    expect(finish).toBe('tool_calls');
    expect(conv.error()).toBeNull();
  });
  it('Responses-события: текст, function_call и completed', () => {
    const conv = createZedStreamConverter('zed/gpt-6-luna');
    let out = conv.push(
      [
        '{"event":{"type":"response.created","response":{"model":"gpt-6-luna"}}}',
        '{"event":{"type":"response.output_text.delta","delta":"Готово"}}',
        '{"event":{"type":"response.output_item.added","output_index":1,"item":{"type":"function_call","call_id":"call_7","name":"apply_ops","arguments":""}}}',
        '{"event":{"type":"response.function_call_arguments.delta","output_index":1,"delta":"{\\"ops\\":[]}"}}',
        '{"event":{"type":"response.output_item.done","output_index":1,"item":{"type":"function_call","arguments":"{\\"ops\\":[]}"}}}',
        '{"event":{"type":"response.completed","response":{"output":[{"type":"function_call"}]}}}'
      ].join('\n') + '\n'
    );
    out += conv.finish();
    const chunks = sseParse(out);
    expect(chunks.map((c) => c.choices?.[0]?.delta?.content ?? '').join('')).toBe('Готово');
    const tc = chunks.map((c) => c.choices?.[0]?.delta?.tool_calls?.[0]).find(Boolean);
    expect(tc).toMatchObject({ id: 'call_7', function: { name: 'apply_ops', arguments: '{"ops":[]}' } });
    expect(chunks[chunks.length - 1].choices[0].finish_reason).toBe('tool_calls');
  });
  it('stream_ended завершает поток, ошибка попадает в error()', () => {
    const c1 = createZedStreamConverter('zed/gpt-5.5');
    let out1 = c1.push('{"status":"stream_ended"}\n');
    out1 += c1.finish();
    expect(out1.endsWith('data: [DONE]\n\n')).toBe(true);
    expect(c1.error()).toBeNull();
    const c2 = createZedStreamConverter('zed/gpt-5.5');
    c2.push('{"event":{"type":"error","error":{"message":"limit reached"}}}\n');
    expect(c2.error()?.message).toBe('limit reached');
  });
  it('битые строки и обрывки не ломают поток', () => {
    const conv = createZedStreamConverter('zed/gpt-5.5');
    let out = conv.push('не json\n{"event":');
    out += conv.push('{"type":"response.output_text.delta","delta":"ок"}}');
    out += conv.finish();
    expect(sseParse(out).map((c) => c.choices?.[0]?.delta?.content ?? '').join('')).toBe('ок');
  });
});
