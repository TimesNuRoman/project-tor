import type { Plugin, PluginParam, PluginPreset } from './plugins';
import { DESIGN_CODE_PRESETS } from './designCode';

const T = 1700000000000;

const DC_PARAMS: PluginParam[] = [
  {
    id: 'preset',
    label: 'Стиль кода',
    type: 'select',
    default: 'strict',
    options: [
      { value: 'auto', label: 'Из документа (или строгий)' },
      ...DESIGN_CODE_PRESETS.map((p) => ({ value: p.id, label: p.label }))
    ],
    hint: 'Готовый набор токенов; «Из документа» берёт сохранённый в файле дизайн-код'
  },
  {
    id: 'action',
    label: 'Что сделать',
    type: 'select',
    default: 'apply',
    options: [
      { value: 'apply', label: 'Сохранить код и привести доску' },
      { value: 'save', label: 'Только сохранить код' },
      { value: 'extract', label: 'Собрать код из доски' },
      { value: 'fix', label: 'Исправить нарушения' }
    ],
    hint: '«Собрать из доски» берёт цвета, шрифты, кегли и радиусы из самих слоёв'
  },
  {
    id: 'name',
    label: 'Название',
    type: 'text',
    default: '',
    placeholder: 'Название системы',
    hint: 'Пусто — название из пресета'
  },
  {
    id: 'snap_colors',
    label: 'Сводить цвета к палитре',
    type: 'toggle',
    default: true
  },
  {
    id: 'snap_type',
    label: 'Сводить шрифты, кегли и веса',
    type: 'toggle',
    default: true
  },
  {
    id: 'snap_radius',
    label: 'Сводить радиусы к шкале',
    type: 'toggle',
    default: true
  },
  {
    id: 'target',
    label: 'К каким слоям',
    type: 'select',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Выбранные, иначе все' },
      { value: 'selected', label: 'Только выбранные' },
      { value: 'all', label: 'Все слои доски' }
    ],
    hint: 'Без выделения «auto» приводит всю доску'
  }
];

function dcPreset(id: string, label: string, hint: string): PluginPreset {
  return {
    id,
    label,
    hint,
    values: {
      preset: id,
      action: 'apply',
      name: '',
      snap_colors: true,
      snap_type: true,
      snap_radius: true
    }
  };
}

/** Встроенный плагин дизайн-кода: один шаг-генератор kind: 'design_code'. */
export const DESIGN_CODE_PLUGINS: Plugin[] = [
  {
    id: 'plug_design_code',
    name: 'Дизайн-код',
    description:
      'Единый дизайн-код проекта: палитра ролей, шрифты и веса, шкала кеглей, отступы, радиусы и тени. Сохраняет токены в документе, приводит цвета, шрифты, кегли и радиусы слоёв к коду, проверяет нарушения (включая контраст WCAG) и экспортирует tokens.css и tokens.json.',
    when: 'дизайн-код, дизайн-система, токены, единый стиль, палитра, шкала кеглей, привести к стилю, аудит стиля, консистентность, дизайн-гайд',
    icon: { kind: 'emoji', value: '📐' },
    params: DC_PARAMS,
    presets: DESIGN_CODE_PRESETS.map((p) => dcPreset(p.id, p.label, p.hint)),
    ops: [
      {
        op: 'generate',
        kind: 'design_code',
        preset: '{{preset}}',
        action: '{{action}}',
        name: '{{name}}',
        snap_colors: '{{snap_colors}}',
        snap_type: '{{snap_type}}',
        snap_radius: '{{snap_radius}}',
        target: '{{target}}'
      }
    ],
    finish: 'Открой окно «Дизайн-код»: проверь нарушения на доске, исправь их и скачай tokens.css или tokens.json.',
    tags: ['дизайн-код', 'токены', 'система', 'стиль', 'аудит', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      'Дизайн-код хранится в документе. Окно «Дизайн-код» — в Библиотеке → Плагины: пресеты, проверка доски, исправление и экспорт токенов.'
  }
];
