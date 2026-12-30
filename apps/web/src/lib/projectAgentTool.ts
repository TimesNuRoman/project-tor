/**
 * Инструмент «project_agent» для мини-чата: одна команда — поручить задачу
 * агенту проекта в основном окне. Там живут редактор, проект, выбранная модель
 * и полные инструменты доски; агент выполнит задачу и вернёт свой итоговый ответ
 * обратно в мини-чат.
 */
import type { ToolSchema } from '@panel/core';
import { sendAppCommand, type AppCommandResult } from './appBridge';

export const PROJECT_AGENT_TOOL_SCHEMA: ToolSchema = {
  name: 'project_agent',
  description:
    'Поручить задачу агенту проекта одной командой: выбранная модель работает в открытом проекте (доска, листы, код, заметки, файлы) и возвращает свой итоговый ответ. ' +
    'task — что сделать и что вернуть; model — id модели, если нужна не выбранная; project — id или название проекта, если нужен не открытый.',
  input_schema: {
    type: 'object',
    properties: {
      task: { type: 'string', description: 'Задача агенту проекта: что сделать и какой итог вернуть.' },
      model: {
        type: 'string',
        description: 'Необязательно: id модели (например, openai/gpt-5). По умолчанию — модель, выбранная в проекте.'
      },
      project: { type: 'string', description: 'Необязательно: id или название проекта. По умолчанию — открытый проект.' }
    },
    required: ['task']
  }
};

export async function runProjectAgentTool(input: Record<string, unknown>): Promise<{ summary: string }> {
  const task = String(input.task ?? input.prompt ?? '').trim();
  if (!task) {
    return { summary: 'Агенту проекта нужна задача: укажи task — что сделать и что вернуть.' };
  }
  const cmd: Record<string, unknown> = { action: 'project_agent', task: task.slice(0, 12000) };
  const model = String(input.model ?? '').trim();
  if (model) cmd.model = model;
  const project = String(input.project ?? input.projectId ?? '').trim();
  if (project) cmd.project = project;
  const res: AppCommandResult = await sendAppCommand(cmd, { timeoutMs: 20 * 60 * 1000 });
  const summary = res.summary || (res.ok ? 'Агент проекта выполнил задачу.' : 'Агент проекта не выполнил задачу.');
  return { summary };
}
