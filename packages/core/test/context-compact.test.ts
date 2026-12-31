import { describe, expect, it } from 'vitest';
import { microCompact, SUMMARY_PREFIX, summaryMessageText, type FitMessageLike } from '../src/contextFit';

function bigMsg(role: string, text: string): FitMessageLike {
  return { role, content: text };
}

describe('microCompact (аварийное поджатие без вызова модели)', () => {
  it('поджимает старые длинные сообщения и результаты инструментов, не трогая свежие', () => {
    const old = 'a'.repeat(20000);
    const recent = 'b'.repeat(5000);
    const msgs: FitMessageLike[] = [
      { role: 'user', content: summaryMessageText('1) ЗАДАЧА: тест') },
      bigMsg('user', 'запрос пользователя ' + 'x'.repeat(2000)),
      bigMsg('tool', old),
      bigMsg('assistant', 'ответ ' + 'y'.repeat(9000)),
      ...Array.from({ length: 8 }, (_, i) => bigMsg(i % 2 ? 'assistant' : 'user', 'recent ' + i + ' ' + 'r'.repeat(300)))
    ];
    msgs[msgs.length - 1] = bigMsg('user', recent);
    const res = microCompact(msgs, { keepRecent: 8, maxToolChars: 500, maxTextChars: 1500, minChars: 1000 });
    expect(res.changed).toBe(true);
    expect(res.trimmed).toBeGreaterThan(0);
    expect(res.savedChars).toBeGreaterThan(10000);
    // контрольная точка не тронута
    expect(res.messages[0].content).toBe(msgs[0].content);
    expect(String(res.messages[0].content).startsWith(SUMMARY_PREFIX)).toBe(true);
    // старый tool_result сжат
    expect(String(res.messages[2].content).length).toBeLessThan(1000);
    expect(String(res.messages[2].content)).toContain('сжато: было');
    // свежие сообщения не тронуты
    expect(res.messages[res.messages.length - 1].content).toBe(recent);
  });

  it('не трогает маленький контекст', () => {
    const msgs: FitMessageLike[] = [
      bigMsg('user', 'привет'),
      bigMsg('assistant', 'ответ'),
      ...Array.from({ length: 10 }, (_, i) => bigMsg(i % 2 ? 'assistant' : 'user', 'm' + i))
    ];
    const res = microCompact(msgs, { keepRecent: 8, minChars: 50000 });
    expect(res.changed).toBe(false);
    expect(res.savedChars).toBe(0);
  });

  it('поддерживает Anthropic-блоки tool_result и text', () => {
    const msgs: FitMessageLike[] = [
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 't1', content: 'z'.repeat(9000) },
          { type: 'text', text: 'пояснение ' + 'w'.repeat(5000) }
        ]
      },
      ...Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'ok ' + i }))
    ];
    const res = microCompact(msgs, { keepRecent: 8, maxToolChars: 600, maxTextChars: 1000, minChars: 1000 });
    expect(res.changed).toBe(true);
    const blocks = res.messages[0].content as Array<{ type: string; content?: unknown; text?: string }>;
    expect(String(blocks[0].content).length).toBeLessThan(1200);
    expect(String(blocks[1].text).length).toBeLessThan(1600);
  });
});
