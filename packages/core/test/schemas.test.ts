import { describe, expect, it } from 'vitest';
import { toolSchemas } from '../src/tools';

describe('схемы инструментов', () => {
  it('готовит схемы для function calling', () => {
    const schemas = toolSchemas();
    expect(schemas.length).toBeGreaterThan(20);
    const add = schemas.find((s) => s.name === 'add_frame');
    expect(add?.input_schema.type).toBe('object');
    expect(add?.input_schema.properties.w.type).toBe('number');
    expect(add?.input_schema.required).toContain('w');
    const list = schemas.find((s) => s.name === 'list_nodes');
    expect(list?.input_schema.properties.type.type).toBe('string');
    const move = schemas.find((s) => s.name === 'move_to_sheet');
    expect(move?.input_schema.properties.ids.type).toBe('array');
  });
});
