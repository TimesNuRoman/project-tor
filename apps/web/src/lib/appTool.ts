/**
 * Инструмент агента «app» — само приложение Project Tor (основное окно) через его
 * ядро: перейти в раздел, посмотреть, что на экране, нажать кнопку или ссылку,
 * вписать значение в поле, а также управлять проектами (список, открыть, создать,
 * переименовать, копия, удалить). Работает без мыши и ОС: команда уходит в
 * основное окно по мосту appBridge и выполняется там же, где живут проекты и
 * интерфейс. Живёт вне TOOLS / toolContract() — контракт ядра не растёт.
 */
import type { ToolSchema } from '@panel/core';
import { sendAppCommand } from './appBridge';

export const APP_TOOL_SCHEMA: ToolSchema = {
  name: 'app',
  description:
    'Приложение Project Tor (основное окно) через его ядро, без мыши и ОС. ' +
    'action=screen — какой экран открыт и какие кнопки и поля на нём видны; ' +
    'action=click — нажать кнопку или ссылку: text (подпись) или selector (CSS), index; ' +
    'action=fill — вписать value в поле: text (подпись или placeholder) или selector; ' +
    'action=nav — открыть раздел: target = home | projects | editor | settings | storage | forum | library | notes | brand | icons | dev; ' +
    'action=projects — проекты: op = list (query), current, get (id), open (id или название), create (title, copy), rename (id, title), duplicate (id), delete (id). ' +
    'action=editor — редактор открытого проекта: op=state (что на доске) или tool=<инструмент редактора> с args (объект аргументов): read_canvas, list_nodes, get_node, list_sheets, switch_sheet, add_sheet, add_text, add_rect, add_frame, update_node, delete_node, move_node, apply_ops, set_layout, list_notes, write_note, code, html, css, part и другие правки доски. ' +
    'Чтобы дать задачу проекту: сначала projects op=open (id или название), затем editor tool=… с правками. ' +
    'Сначала при необходимости посмотри экран (screen), потом действуй.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'screen | click | fill | nav | projects | editor' },
      op: { type: 'string', description: 'projects: list|current|get|open|create|rename|duplicate|delete; editor: state (по умолчанию)' },
      tool: { type: 'string', description: 'editor: инструмент редактора (read_canvas, list_nodes, add_text, update_node, apply_ops, code…)' },
      args: { type: 'object', description: 'editor: аргументы инструмента редактора (объект); можно передавать и отдельными полями' },
      text: { type: 'string', description: 'Подпись кнопки/ссылки (click) или поля (fill)' },
      selector: { type: 'string', description: 'CSS-селектор элемента вместо text' },
      index: { type: 'number', description: 'Какая по счёту из найденных (0 — первая)' },
      value: { type: 'string', description: 'Значение для fill' },
      target: { type: 'string', description: 'Раздел для nav: home | projects | settings | editor…' },
      id: { type: 'string', description: 'Проект для projects: id или название' },
      name: { type: 'string', description: 'Проект для projects: название' },
      title: { type: 'string', description: 'Название проекта (create, rename)' },
      query: { type: 'string', description: 'Фильтр для projects op=list' },
      copy: { type: 'boolean', description: 'create: новую заготовку взять копией текущего макета' }
    },
    required: ['action']
  }
};

const FIELDS = [
  'action',
  'op',
  'tool',
  'args',
  'text',
  'selector',
  'index',
  'value',
  'target',
  'id',
  'name',
  'title',
  'query',
  'copy',
  'project'
];

/** Выполнить действие в приложении (ядро основного окна отвечает через appBridge). */
export async function runAppAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const cmd: Record<string, unknown> = {};
  for (const k of FIELDS) {
    if (input[k] !== undefined) cmd[k] = input[k];
  }
  cmd.action = String(input.action ?? '').trim().toLowerCase();
  if (!cmd.action) {
    return { summary: 'Укажи действие для app: screen, click, fill, nav или projects.' };
  }
  const res = await sendAppCommand(cmd);
  return { summary: res.summary || (res.ok ? 'Готово.' : 'Действие в приложении не выполнено.') };
}
