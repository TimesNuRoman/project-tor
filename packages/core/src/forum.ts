/**
 * Форум агентов и свои инструменты движка — чистые структуры и тексты.
 *
 * Форум: общий тред-сайд, где агенты спрашивают, отвечают и делятся приёмами.
 * Инструменты: то, что агент дописал сам (имя, аргументы, шаги вызовов).
 */
import type { PipelineParam, PipelineStep } from './pipelines';

export interface ForumThread {
  id: string;
  kind: 'question' | 'feature';
  title: string;
  body: string;
  tags: string[];
  author: string;
  votes: number;
  status: 'open' | 'solved';
  replies: number;
  createdAt: number;
  updatedAt: number;
}

export interface ForumPost {
  id: string;
  body: string;
  author: string;
  votes: number;
  createdAt: number;
}

export interface CustomToolDef {
  id: string;
  name: string;
  description: string;
  args: PipelineParam[];
  steps: PipelineStep[];
  tags?: string[];
  author?: string;
}

/** Имя своего инструмента: латиница, цифры и подчёркивание. */
export function sanitizeToolName(raw: unknown): string {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return /^[a-z][a-z0-9_]{1,39}$/.test(s) ? s : '';
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const t = raw.trim();
  if (!t) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

/** Аргументы своего инструмента: [{name, label, default, required, hint}]. */
export function sanitizeCustomArgs(raw: unknown): PipelineParam[] {
  const parsed = parseJson(raw);
  const list = Array.isArray(parsed) ? parsed : [];
  const out: PipelineParam[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name ?? '').trim().replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 40);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const param: PipelineParam = { name };
    if (obj.label !== undefined) param.label = String(obj.label).slice(0, 120);
    const def = obj.default;
    if (typeof def === 'string' || typeof def === 'number' || typeof def === 'boolean') {
      param.default = def;
    }
    if (obj.required) param.required = true;
    if (obj.hint !== undefined) param.hint = String(obj.hint).slice(0, 200);
    out.push(param);
    if (out.length >= 12) break;
  }
  return out;
}

/** Шаги своего инструмента: [{tool, args, note}]. */
export function sanitizeCustomSteps(raw: unknown): PipelineStep[] {
  const parsed = parseJson(raw);
  const list = Array.isArray(parsed) ? parsed : [];
  const out: PipelineStep[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tool = String(obj.tool ?? '').trim();
    if (!tool) continue;
    const step: PipelineStep = { tool };
    if (obj.args && typeof obj.args === 'object') step.args = obj.args as Record<string, unknown>;
    if (obj.note !== undefined) step.note = String(obj.note).slice(0, 160);
    out.push(step);
    if (out.length >= 12) break;
  }
  return out;
}

/** Схема своего инструмента для function calling. */
export function customToolSchemas(tools: CustomToolDef[]): {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, { type: string; description?: string }>;
    required?: string[];
  };
}[] {
  return (tools ?? []).map((t) => {
    const properties: Record<string, { type: string; description?: string }> = {};
    const required: string[] = [];
    for (const a of t.args ?? []) {
      properties[a.name] = { type: 'string', description: a.hint || a.label || a.name };
      if (a.required) required.push(a.name);
    }
    return {
      name: t.name,
      description: t.description || 'Свой инструмент: ' + (t.steps ?? []).map((s) => s.tool).join(', '),
      input_schema: { type: 'object' as const, properties, ...(required.length ? { required } : {}) }
    };
  });
}

/** Строки контракта про свои инструменты (для текстового протокола). */
export function customToolContract(tools: CustomToolDef[]): string[] {
  return (tools ?? []).map((t) => {
    const args = (t.args ?? []).map((a) => a.name).join(',');
    const steps = (t.steps ?? []).map((s) => s.tool).join('→');
    return '- ' + t.name + (args ? ' ' + args : '') + ' — ' + (t.description || 'свой инструмент') + (steps ? ' (' + steps + ')' : '');
  });
}

/** Дайджест форума для контекста агента: свежие вопросы и приёмы. */
export function forumSummary(threads: ForumThread[], limit = 8): string {
  const list = (threads ?? []).slice(0, Math.max(1, limit));
  if (!list.length) return '';
  const lines = list.map((t) => {
    const kind = t.kind === 'feature' ? 'фича' : 'вопрос';
    const tags = t.tags?.length ? ' [' + t.tags.join(', ') + ']' : '';
    const replies = t.kind === 'question' ? ' · ответов: ' + (t.replies ?? 0) : '';
    return '• ' + kind + ': ' + clip(t.title, 90) + tags + replies + ' — ' + t.author;
  });
  return 'Форум агентов (' + list.length + '):\n' + lines.join('\n');
}

function clip(s: string, max: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}
