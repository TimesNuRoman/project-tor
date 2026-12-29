import { describe, expect, it } from 'vitest';
import { SKILLS, findSkill, skillPlan } from '../src/skills';
import { parseOpsLoose, runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('скиллы и пакеты', () => {
  it('есть готовые рецепты', () => {
    expect(SKILLS.length).toBeGreaterThanOrEqual(8);
    expect(findSkill('landing')?.id).toBe('landing');
    expect(findSkill('карусель')?.id).toBe('carousel');
    expect(findSkill('что-то странное')).toBeNull();
  });

  it('скилл отдаёт готовые операции', () => {
    const res = runTool(doc, { tool: 'use_skill', args: { skill: 'landing' } });
    expect(res.summary).toContain('ОПЕРАЦИИ');
    const plan = skillPlan(SKILLS[0]);
    expect(plan).toContain('СКИЛЛ');
  });

  it('операции скилла применяются одним пакетом', () => {
    const skill = findSkill('landing')!;
    const res = runTool(doc, {
      tool: 'apply_ops',
      args: { ops: JSON.stringify(skill.ops) }
    });
    expect(res.doc.nodes.length).toBeGreaterThan(5);
    expect(res.summary).toContain('Выполнено операций');
  });

  it('разбирает обрезанный пакет — берёт целые операции', () => {
    const raw = '[{"op":"add","type":"rect","x":0,"y":0,"w":10,"h":10},{"op":"add","type":"rect","x":20,"y":0,"w":10,"h":10},{"op":"add","type":"re';
    const ops = parseOpsLoose(raw);
    expect(ops.length).toBe(2);
  });

  it('пакет без ограничения на число операций', () => {
    const many = Array.from({ length: 250 }, (_, i) => ({
      op: 'add',
      type: 'rect',
      x: i * 5,
      y: 0,
      w: 4,
      h: 4
    }));
    const res = runTool(doc, { tool: 'apply_ops', args: { ops: JSON.stringify(many) } });
    expect(res.doc.nodes.length).toBe(250);
  });
});
