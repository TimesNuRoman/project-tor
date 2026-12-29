import { describe, expect, it } from 'vitest';
import {
  SUMMARY_PREFIX,
  buildSummaryMessage,
  compactDescribe,
  compactTool,
  contentText,
  estimateMessageTokens,
  estimateMessagesTokens,
  estimatePromptTokens,
  estimateTokens,
  estimateToolTokens,
  estimateToolsTokens,
  CONTEXT_WINDOW_TOKENS,
  CONTEXT_WINDOW_TRIGGER,
  fitContextWindow,
  findCutIndex,
  isSummaryMessage,
  pickTools,
  queryWords,
  summaryBody,
  summaryMessageText,
  summaryTranscript,
  trimToolResults,
  truncateMiddle,
  type FitMessageLike,
  type FitToolLike
} from '../src/contextFit';

const tool = (name: string, description = 'описание'): FitToolLike => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties: {} } }
});

const openaiTool = (name: string, description = 'описание') => ({
  type: 'function' as const,
  function: { name, description, parameters: { type: 'object' as const, properties: {} } }
});

describe('оценка токенов', () => {
  it('пустой текст — 0, короткий — хотя бы 1', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('ok')).toBe(1);
  });

  it('кириллица дороже латиницы по символам', () => {
    const latin = estimateTokens('abcdefghijklmnopqrstuvwxyz');
    const cyr = estimateTokens('абвгдеёжзийклмнопрстуфхцчшщ');
    expect(cyr).toBeGreaterThan(latin);
  });

  it('текстовое содержимое сообщения и картинки', () => {
    expect(contentText('привет')).toBe('привет');
    expect(contentText(null)).toBe('');
    expect(
      contentText([
        { type: 'text', text: 'смотри' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }
      ])
    ).toBe('смотри [изображение]');
    const plain: FitMessageLike = { role: 'user', content: 'привет' };
    const withImage: FitMessageLike = {
      role: 'user',
      content: [
        { type: 'text', text: 'привет' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }
      ]
    };
    expect(estimateMessageTokens(withImage) - estimateMessageTokens(plain)).toBeGreaterThanOrEqual(250);
  });

  it('вызовы инструментов в сообщении ассистента считаются', () => {
    const a: FitMessageLike = { role: 'assistant', content: null };
    const b: FitMessageLike = {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: '1', type: 'function', function: { name: 'code', arguments: JSON.stringify({ action: 'write', code: 'x'.repeat(400) }) } }]
    };
    expect(estimateMessageTokens(b)).toBeGreaterThan(estimateMessageTokens(a) + 100);
  });

  it('схемы инструментов: короткое описание дешевле, общий бюджет = сообщения + инструменты', () => {
    const long = openaiTool('photo', 'Очень длинное описание. '.repeat(60));
    const short = compactTool(long, 110);
    expect(estimateToolTokens(short)).toBeLessThan(estimateToolTokens(long));
    expect(short.function.name).toBe('photo');
    expect(short.function.description.endsWith('…')).toBe(true);
    expect(short.function.description.length).toBeLessThanOrEqual(111);
    expect(JSON.stringify(short.function.parameters)).toBe(JSON.stringify(long.function.parameters));
    const msgs: FitMessageLike[] = [{ role: 'system', content: 'система' }];
    expect(estimatePromptTokens(msgs, [short])).toBe(estimateMessagesTokens(msgs) + estimateToolsTokens([short]));
  });

  it('compactDescribe режет по границе слова и не трогает короткие', () => {
    expect(compactDescribe('коротко', 50)).toBe('коротко');
    const d = compactDescribe('Слово '.repeat(40), 60);
    expect(d.length).toBeLessThanOrEqual(61);
    expect(d.endsWith('…')).toBe(true);
    expect(d).not.toContain('  ');
  });
});

describe('отбор инструментов под задачу', () => {
  it('значимые слова запроса без стоп-слов и коротких', () => {
    expect(queryWords('Сделай, пожалуйста, красивый лендинг для кафе')).toEqual(['сделай', 'красивый', 'лендинг', 'для', 'кафе'].filter((w) => !['сделай', 'для'].includes(w)));
    expect(queryWords('')).toEqual([]);
  });

  const tools = [
    openaiTool('code', 'Пишет и правит код листа'),
    openaiTool('photo', 'Удалить фон, ретушь, фильтры фото'),
    openaiTool('add_text', 'Добавить текстовый слой на лист'),
    openaiTool('forum', 'Вопросы и ответы на форуме')
  ];

  it('большой бюджет — оставляем все в исходном порядке', () => {
    const picked = pickTools(tools, { query: 'добавь текст', budgetTokens: 100000 });
    expect(picked.map((t) => t.function.name)).toEqual(['code', 'photo', 'add_text', 'forum']);
  });

  it('маленький бюджет — обязательные + близкие к запросу', () => {
    const picked = pickTools(tools, { query: 'добавь текст заголовка', budgetTokens: 100, essential: ['code'] });
    const names = picked.map((t) => t.function.name);
    expect(names).toContain('code');
    expect(names).toContain('add_text');
    expect(names).not.toContain('photo');
    expect(names).not.toContain('forum');
    // исходный порядок сохранён
    expect(names).toEqual(['code', 'add_text']);
  });

  it('недавно вызванный инструмент попадает в набор', () => {
    const picked = pickTools(tools, { query: 'добавь текст', budgetTokens: 160, essential: ['code'], recent: ['forum'] });
    const names = picked.map((t) => t.function.name);
    expect(names).toContain('forum');
    expect(names).toContain('code');
  });

  it('обязательный инструмент попадает первым даже в крошечный бюджет', () => {
    const picked = pickTools(tools, { query: '', budgetTokens: 1, essential: ['code'] });
    expect(picked.map((t) => t.function?.name)).toEqual(['code']);
  });
});

describe('обрезка результатов инструментов', () => {
  const big = (n: number) => 'строка вывода '.repeat(n);
  const msgs: FitMessageLike[] = [
    { role: 'user', content: 'сделай' },
    { role: 'tool', tool_call_id: '1', content: big(300) },
    { role: 'tool', tool_call_id: '2', content: big(300) },
    { role: 'tool', tool_call_id: '3', content: big(300) },
    { role: 'tool', tool_call_id: '4', content: big(300) }
  ];

  it('старые результаты — короткие, последние — длиннее, остальные сообщения не тронуты', () => {
    const r = trimToolResults(msgs, { maxChars: 700, recentChars: 2500, keepRecent: 2 });
    expect(r.savedChars).toBeGreaterThan(0);
    const sizes = r.messages.slice(1).map((m) => contentText(m.content).length);
    expect(sizes[0]).toBeLessThan(760);
    expect(sizes[1]).toBeLessThan(760);
    expect(sizes[2]).toBeGreaterThan(2500);
    expect(sizes[3]).toBeGreaterThan(2500);
    expect(r.messages[0].content).toBe('сделай');
    expect(contentText(r.messages[1].content)).toContain('сокращено: было');
  });

  it('повторная обрезка ничего не меняет', () => {
    const once = trimToolResults(msgs, { maxChars: 700, recentChars: 2500, keepRecent: 2 });
    const twice = trimToolResults(once.messages, { maxChars: 700, recentChars: 2500, keepRecent: 2 });
    expect(twice.savedChars).toBe(0);
    expect(twice.messages).toEqual(once.messages);
  });

  it('короткие результаты не трогаем', () => {
    const small: FitMessageLike[] = [
      { role: 'tool', tool_call_id: '1', content: 'ок' },
      { role: 'user', content: big(500) }
    ];
    const r = trimToolResults(small, {});
    expect(r.savedChars).toBe(0);
    expect(r.messages[0].content).toBe('ок');
  });
});

describe('граница сводки и сообщение со сводкой', () => {
  const u = (t: string): FitMessageLike => ({ role: 'user', content: t });
  const a = (t: string): FitMessageLike => ({ role: 'assistant', content: t });

  it('всё помещается — режем с нуля', () => {
    expect(findCutIndex([u('раз'), a('два'), u('три')], 100000)).toBe(0);
  });

  it('маленький бюджет — оставляем последний вопрос пользователя', () => {
    const m = [u('первый вопрос'), a('ответ'), u('второй вопрос'), a('ответ два'), u('третий вопрос')];
    expect(findCutIndex(m, 1)).toBe(4);
  });

  it('режем по реплике ассистента, а не по середине пары', () => {
    const m = [u('раз'.repeat(50)), a('два'.repeat(50)), u('три'.repeat(50)), a('четыре'.repeat(50)), u('пять')];
    const cut = findCutIndex(m, 200);
    expect(cut).toBeGreaterThan(0);
    expect(m[cut].role).toBe('assistant');
  });

  it('не разрывает вызов инструмента и его результаты', () => {
    const m: FitMessageLike[] = [
      u('нарисуй'),
      { role: 'assistant', content: null, tool_calls: [{ type: 'function', function: { name: 'code', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: '1', content: 'результат '.repeat(200) },
      { role: 'tool', tool_call_id: '2', content: 'результат '.repeat(200) },
      { role: 'assistant', content: 'готово' },
      u('спасибо')
    ];
    for (const budget of [1, 30, 60, 100, 400, 500]) {
      const cut = findCutIndex(m, budget);
      expect(m[cut]?.role === 'tool').toBe(false);
    }
  });

  it('сообщение со сводкой узнаётся и читается', () => {
    const msg = buildSummaryMessage('Пользователь просил лендинг. Сделано: шапка.');
    expect(isSummaryMessage(msg)).toBe(true);
    expect(msg.content.startsWith(SUMMARY_PREFIX)).toBe(true);
    expect(summaryBody(msg)).toBe('Пользователь просил лендинг. Сделано: шапка.');
    expect(isSummaryMessage({ role: 'user', content: 'обычный вопрос' })).toBe(false);
    expect(isSummaryMessage({ role: 'assistant', content: summaryMessageText('x') })).toBe(false);
    expect(summaryBody({ role: 'user', content: summaryMessageText('текст') })).toBe('текст');
  });

  it('стенограмма для суммаризатора: кто что сказал и что вызывал', () => {
    const transcript = summaryTranscript([
      u('сделай лендинг для кафе'),
      { role: 'assistant', content: null, tool_calls: [{ type: 'function', function: { name: 'code', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: '1', content: 'записано '.repeat(100) },
      { role: 'assistant', content: 'Готово, лендинг на листе.' }
    ]);
    expect(transcript).toContain('Пользователь: сделай лендинг для кафе');
    expect(transcript).toContain('[вызвал: code]');
    expect(transcript).toContain('[результат инструмента]:');
    expect(transcript).toContain('Агент: Готово, лендинг на листе.');
    expect(transcript.length).toBeLessThan(1200);
  });

  it('truncateMiddle сохраняет начало и конец', () => {
    const text = 'начало ' + 'середина '.repeat(200) + 'конец';
    const cut = truncateMiddle(text, 100);
    expect(cut.length).toBeLessThanOrEqual(100);
    expect(cut.startsWith('начало')).toBe(true);
    expect(cut.endsWith('конец')).toBe(true);
    expect(truncateMiddle('коротко', 100)).toBe('коротко');
  });
});

describe('окно контекста 200k: старая половина отбрасывается, окно сдвигается', () => {
  const msg = (role: string, text: string): FitMessageLike => ({ role, content: text });
  const big = (marker: string, chars: number): string => marker + ' ' + 'a'.repeat(chars);

  it('небольшой запрос не трогается', () => {
    const list = [msg('user', 'привет'), msg('assistant', 'ответ'), msg('user', 'ещё')];
    const fit = fitContextWindow(list, { system: 'система', tools: [tool('code')] });
    expect(CONTEXT_WINDOW_TOKENS).toBe(200000);
    expect(fit.trimmed).toBe(false);
    expect(fit.dropped).toBe(0);
    expect(fit.messages).toHaveLength(3);
  });

  it('при приближении к 200k старая половина отбрасывается, новая остаётся', () => {
    // два ответа примерно по 150k токенов каждый: вместе больше порога 180k
    const old = msg('assistant', big('OLD_MARKER', 480000));
    const recent = msg('assistant', big('NEW_MARKER', 480000));
    const list = [
      msg('user', 'первый вопрос'),
      old,
      msg('user', 'второй вопрос'),
      recent,
      msg('user', 'третий вопрос')
    ];
    const fit = fitContextWindow(list, {});
    expect(fit.trimmed).toBe(true);
    expect(fit.dropped).toBeGreaterThan(0);
    const text = JSON.stringify(fit.messages);
    expect(text).not.toContain('OLD_MARKER');
    expect(text).toContain('NEW_MARKER');
    expect(fit.messages[fit.messages.length - 1].content).toBe('третий вопрос');
    expect(fit.tokens).toBeLessThanOrEqual(Math.floor(CONTEXT_WINDOW_TOKENS * CONTEXT_WINDOW_TRIGGER));
  });

  it('порог 90%: ниже порога ничего не режем, выше — сдвигаем', () => {
    const near = [msg('assistant', big('NEAR', 530000))]; // ~165k токенов < 180k
    expect(fitContextWindow(near, {}).trimmed).toBe(false);
    const over = [msg('assistant', big('OVER', 600000)), msg('user', 'вопрос')]; // ~187k токенов > 180k
    const fit = fitContextWindow(over, {});
    expect(fit.trimmed).toBe(true);
    expect(fit.messages).toHaveLength(1);
    expect(fit.messages[0].content).toBe('вопрос');
  });

  it('система и инструменты входят в окно и могут вызвать сдвиг', () => {
    const list = [msg('user', 'q1'), msg('assistant', 'a1'), msg('user', 'q2'), msg('assistant', 'a2'), msg('user', 'q3')];
    const small = fitContextWindow(list, { system: 'с', tools: [tool('t')] });
    expect(small.trimmed).toBe(false);
    const hugeSystem = 'с'.repeat(370000); // ~185k токенов только система
    const fit = fitContextWindow(list, { system: hugeSystem, tools: [tool('t')] });
    expect(fit.trimmed).toBe(true);
  });

  it('большое число шагов: режем половинами, пока не уложимся', () => {
    const list: FitMessageLike[] = [];
    for (let i = 0; i < 20; i++) {
      list.push(msg('user', 'q' + i));
      list.push(msg('assistant', big('ANS' + i, 300000))); // ~94k токенов каждый
    }
    list.push(msg('user', 'финал'));
    const fit = fitContextWindow(list, {});
    expect(fit.trimmed).toBe(true);
    expect(fit.tokens).toBeLessThanOrEqual(180000);
    expect(fit.messages[fit.messages.length - 1].content).toBe('финал');
    expect(JSON.stringify(fit.messages)).toContain('ANS19');
    expect(JSON.stringify(fit.messages)).not.toContain('ANS0 ');
  });
});
