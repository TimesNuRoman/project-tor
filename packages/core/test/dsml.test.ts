import { describe, expect, it } from 'vitest';
import { parseDSMLCalls, parseToolCalls, stripToolBlocks, visibleStreamText } from '../src/tools';

const DSML =
  '<｜DSML｜calls>\n' +
  '<｜DSML｜invoke name="read_canvas">\n' +
  '<｜DSML｜parameter name="args" string="false">{}\n' +
  '</｜DSML｜parameter>\n' +
  '</｜DSML｜invoke>\n' +
  '<｜DSML｜invoke name="add_rect">\n' +
  '<｜DSML｜parameter name="args" string="false">{"x":10,"y":20}\n' +
  '</｜DSML｜parameter>\n' +
  '</｜DSML｜invoke>\n' +
  '</｜DSML｜calls>';

describe('вызовы DeepSeek (DSML)', () => {
  it('разбирает DSML-вызовы', () => {
    const calls = parseDSMLCalls(DSML);
    expect(calls.length).toBe(2);
    expect(calls[0].tool).toBe('read_canvas');
    expect(calls[1].tool).toBe('add_rect');
    expect(calls[1].args.x).toBe(10);
  });

  it('подхватывает DSML в общем разборе', () => {
    const calls = parseToolCalls('Размышляю\n' + DSML);
    expect(calls.map((c) => c.tool)).toEqual(['read_canvas', 'add_rect']);
  });

  it('убирает DSML из текста для показа', () => {
    const clean = stripToolBlocks('Сделаю так\n' + DSML);
    expect(clean).toBe('Сделаю так');
    expect(clean.includes('DSML')).toBe(false);
  });
});

const DSML_NAMED =
  '<｜DSML｜calls>\n' +
  '<｜DSML｜invoke name="update_node">\n' +
  '<｜DSML｜parameter name="id" string="true">n12</｜DSML｜parameter>\n' +
  '<｜DSML｜parameter name="w" string="false">320</｜DSML｜parameter>\n' +
  '<｜DSML｜parameter name="h" string="false">180</｜DSML｜parameter>\n' +
  '<｜DSML｜parameter name="fill" string="true">#F6F1E9</｜DSML｜parameter>\n' +
  '<｜DSML｜parameter name="radius" string="false">16</｜DSML｜parameter>\n' +
  '<｜DSML｜parameter name="y" string="false">40</｜DSML｜parameter>\n' +
  '</｜DSML｜invoke>\n' +
  '</｜DSML｜calls>';

describe('вызовы DSML с параметрами по именам (DeepSeek)', () => {
  it('разбирает параметры прямо по именам аргументов', () => {
    const calls = parseDSMLCalls(DSML_NAMED);
    expect(calls.length).toBe(1);
    expect(calls[0].tool).toBe('update_node');
    expect(calls[0].args).toEqual({ id: 'n12', w: 320, h: 180, fill: '#F6F1E9', radius: 16, y: 40 });
  });

  it('подхватывает именованные параметры в общем разборе', () => {
    const calls = parseToolCalls('Сейчас поправлю.\n' + DSML_NAMED);
    expect(calls.map((c) => c.tool)).toEqual(['update_node']);
    expect(calls[0].args.fill).toBe('#F6F1E9');
  });

  it('чистит сырой DSML из готового текста', () => {
    const clean = stripToolBlocks('Готово\n' + DSML_NAMED + '\nДальше');
    expect(clean.includes('DSML')).toBe(false);
    expect(clean.includes('update_node')).toBe(false);
  });
});

describe('видимый текст во время потока', () => {
  it('обрезает незавершённый вызов и отдаёт только текст до него', () => {
    const part = 'Поправлю блок\n<｜DSML｜calls>\n<｜DSML｜invoke name="update_node">\n<｜DSML｜parameter name="id" string="true">n1';
    expect(visibleStreamText(part).trim()).toBe('Поправлю блок');
    expect(visibleStreamText(part).includes('DSML')).toBe(false);
  });

  it('не отдаёт обрывок тега в конце', () => {
    expect(visibleStreamText('Поправлю блок\n<｜D').trim()).toBe('Поправлю блок');
    expect(visibleStreamText('Поправлю блок\n<').trim()).toBe('Поправлю блок');
    expect(visibleStreamText('Поправлю блок\n1 < 2').trim()).toBe('Поправлю блок\n1 < 2');
    expect(visibleStreamText('текст <｜DSML｜parameter name="a"').trim()).toBe('текст');
  });

  it('возвращает текст после закрытого блока вызовов', () => {
    const full = 'Начало\n' + DSML_NAMED + '\nГотово, обновил блок.';
    expect(visibleStreamText(full)).toBe('Начало\n\nГотово, обновил блок.');
  });
});
