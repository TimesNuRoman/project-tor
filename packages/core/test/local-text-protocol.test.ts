import { describe, expect, it } from 'vitest';
import { textToolContract, explainLocalEngineError } from '../src/localChat';

describe('текстовый протокол вызова инструментов', () => {
  it('собирает контракт из схем инструментов', () => {
    const contract = textToolContract([
      { type: 'function', function: { name: 'dev', description: 'Работа с файлами', parameters: { type: 'object', properties: { path: { type: 'string' }, op: { type: 'string' } } } } },
      { name: 'notify', description: 'Уведомление', input_schema: { type: 'object', properties: { text: { type: 'string' } } } }
    ]);
    expect(contract).toContain('ТЫ РАБОТАЕШЬ С ДОСКОЙ ЧЕРЕЗ ИНСТРУМЕНТЫ.');
    expect(contract).toContain('{"tool":"имя","args":{...}}');
    expect(contract).toContain('- dev path,op — Работа с файлами');
    expect(contract).toContain('- notify text — Уведомление');
  });

  it('пустой список инструментов даёт пустой контракт', () => {
    expect(textToolContract([])).toBe('');
    expect(textToolContract(undefined)).toBe('');
  });

  it('узнаёт ошибку шаблона без нативных вызовов', () => {
    const p = explainLocalEngineError('automatic parser generation failed');
    expect(p?.needsText).toBe(true);
    expect(p?.message).toContain('нативный вызов инструментов');
    const q = explainLocalEngineError('this model does not support tools');
    expect(q?.needsText).toBe(true);
  });
});
