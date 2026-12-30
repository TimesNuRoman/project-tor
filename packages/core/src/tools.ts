import type { Document, SceneNode } from './types';
import {
  addNode,
  autoNodeName,
  cloneSubtree,
  explodeNode,
  findNode,
  findParent,
  flattenGroups,
  moveNode,
  removeNode,
  reorder,
  updateNode
} from './ops';
import { applyOps, buildAgentContext, nodeTreeLine, type PanelOp } from './ops-protocol';
import {
  addSheet,
  findOnAnySheet,
  findSheet,
  listSheets,
  moveNodesToSheet,
  switchSheet
} from './sheets';
import { applyAutoLayout } from './autolayout';
import { compactSchema } from './contextFit';
import { evalExprStrict } from './expr';
import { sanitizeNodePatch, toBool, toIds, toNum, toStr } from './coerce';
import { buildStrokes, type BrushType } from './brush';
import { canvasMap, describeNode, inspectLayout, pathBBox, shiftPath } from './geometry';
import { applyBatch, type BatchOp } from './batch';
import { SKILLS, findSkill, skillPlan } from './skills';
import { buildShadow, SHADOW_PRESETS } from './geometry';
import {
  appendNode,
  assignLayer,
  createLayer,
  fillWithBrush,
  paintId,
  readBlend,
  readOpacityProfile,
  readSizeProfile,
  strokeNode,
  textureNode,
  updateLayer
} from './paint';
import { analyzeCanvas, describeAnalysis } from './analysis';
import type {
  AutoLayout,
  LayoutAlign,
  LayoutDirection,
  LayoutJustify
} from './autolayout';
import type { BlendMode, Layer, SceneNode as SNode } from './types';
import { filterNotes, formatNotes, shortLine, writeNote } from './notes';
import { describeDocState, describeNodeState } from './truth';
import { sanitizeCustomArgs, sanitizeCustomSteps, sanitizeToolName } from './forum';
import {
  codeContext,
  codeIsEmpty,
  codeSummary,
  emptyCode,
  isCodeSheet,
  normalizeCode,
  patchCode,
  setSheetCode,
  sheetCode,
  type CodePart
} from './code';
import {
  cssGet,
  cssOutline,
  cssRemoveRule,
  cssSetProp,
  codeBrief,
  htmlGet,
  htmlInsert,
  htmlMove,
  htmlOutlineText,
  htmlRemoveElement,
  htmlSetElement,
  htmlSetText
} from './codeEdit';
import {
  newPartId,
  normalizePart,
  partLine,
  partList,
  partsOutlineText,
  slugId,
  splitCodeToParts,
  syncParts
} from './codeParts';
import { codePartsHint, findCodePart, pickCodeImage } from './codeImage';
import { seoAuditText, seoFixCode, seoFixSummary } from './seo';
import type { CodePartBlock, SheetCode } from './types';

const FENCE = String.fromCharCode(96).repeat(3);


/**
 * Разбирает список операций. Если JSON обрезан (длинный пакет),
 * вытаскивает те объекты, которые успели прийти целиком.
 */
export function parseOpsLoose(raw: string): BatchOp[] {
  const text = raw.trim();
  if (!text) return [];
  try {
    const parsed = text.startsWith('[') ? JSON.parse(text) : JSON.parse(text).ops;
    if (Array.isArray(parsed)) return parsed as BatchOp[];
  } catch {
    /* разбираем по частям */
  }
  const out: BatchOp[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        const chunk = text.slice(start, i + 1);
        try {
          const obj = JSON.parse(chunk) as BatchOp;
          if (obj && typeof obj.op === 'string') out.push(obj);
        } catch {
          /* кусок не целый — пропускаем */
        }
        start = -1;
      }
    }
  }
  return out;
}

export interface ToolSpec {
  name: string;
  description: string;
  args: { name: string; type: string; desc: string; required?: boolean }[];
  example: string;
}

const FONT = 'Manrope, system-ui, sans-serif';

export const TOOLS: ToolSpec[] = [
  {
    name: 'list_sheets',
    description: 'Листы документа: id, название, размер, элементов. Активный помечен ★.',
    args: [],
    example: '{"tool":"list_sheets","args":{}}'
  },
  {
    name: 'list_layers',
    description: 'Слои: id, название, режим, плотность, узлов.',
    args: [],
    example: '{"tool":"list_layers","args":{}}'
  },
  {
    name: 'search',
    description:
      'Поиск: скиллы, плагины, подходы, знания, библиотека, фото, фильтры, проекты. Вернёт id и как применить.',
    args: [
      { name: 'query', type: 'string', desc: 'Слова запроса: «удалить фон», «неоновая подпись», «сетка 12 колонок»', required: true },
      { name: 'kind', type: 'string', desc: 'Раздел: all | skills | plugins | presets | approaches | memory | library | photo | pipelines | projects' },
      { name: 'limit', type: 'number', desc: 'Сколько результатов (по умолчанию 20)' }
    ],
    example: '{"tool":"search","args":{"query":"удалить фон"}}'
  },
  {
    name: 'project',
    description:
      'Проекты: list (фильтр), get (id), open (id), current, rate (id, category, tags), impact (id — вклад).',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | open | current', required: true },
      { name: 'id', type: 'string', desc: 'id проекта (get, open, rate, impact): lp_… или облачный; можно название' },
      { name: 'query', type: 'string', desc: 'Фильтр list по словам (название, содержимое)' },
      { name: 'category', type: 'string', desc: 'Категория проекта (rate): лендинг, баннер, интерфейс' },
      { name: 'tags', type: 'string', desc: 'Теги проекта (rate) через запятую' }
    ],
    example: '{"tool":"project","args":{"action":"open","id":"lp_abc"}}'
  },
  {
    name: 'code',
    description:
      'Код листа (HTML/CSS/JS): write, patch (target, find, replace), read, clear, split (на части), join, resize (w, h — лист); у read/write/patch — part=id.',
    args: [
      { name: 'action', type: 'string', desc: 'write | patch | read | clear | split | join | resize', required: true },
      { name: 'part', type: 'string', desc: 'id части (read, write, patch)' },
      { name: 'html', type: 'string', desc: 'Разметка (write): <section>…' },
      { name: 'css', type: 'string', desc: 'Стили (write)' },
      { name: 'js', type: 'string', desc: 'Скрипты (write)' },
      { name: 'target', type: 'string', desc: 'html | css | js (patch)' },
      { name: 'find', type: 'string', desc: 'Фрагмент для замены (patch) — буквально как в коде' },
      { name: 'replace', type: 'string', desc: 'Новый фрагмент (patch)' },
      { name: 'offset', type: 'number', desc: 'Смещение для read' },
      { name: 'w', type: 'number', desc: 'Ширина листа (resize)' },
      { name: 'h', type: 'number', desc: 'Высота листа (resize)' }
    ],
    example: '{"tool":"code","args":{"action":"patch","target":"html","find":"<h1>Старое</h1>","replace":"<h1>Новое</h1>"}}'
  },
  {
    name: 'html',
    description:
      'Точечно по разметке: outline (блоки), get, text, set, insert, remove, move (порядок блоков) — селектор из outline.',
    args: [
      { name: 'action', type: 'string', desc: 'outline | get | text | set | insert | remove | move', required: true },
      { name: 'selector', type: 'string', desc: 'Селектор из outline: #id, .class, tag, tag.class, :nth(N) (text, set, remove, get)' },
      { name: 'text', type: 'string', desc: 'Новый текст элемента (text); теги экранируются' },
      { name: 'html', type: 'string', desc: 'HTML фрагмента (set — замена элемента, insert — добавляемый блок)' },
      { name: 'ref', type: 'string', desc: 'Якорь insert — селектор соседнего блока (или родителя для start/end)' },
      { name: 'where', type: 'string', desc: 'insert/move: after (с ref) | before | start | end; move ещё up | down' },
      { name: 'part', type: 'string', desc: 'id части (если лист разбит на части)' }
    ],
    example: '{"tool":"html","args":{"action":"text","selector":"h1","text":"Новый заголовок"}}'
  },
  {
    name: 'part',
    description:
      'Части страницы (HTML/CSS/JS): list, get, add, rename, remove, move.',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | add | rename | remove | move', required: true },
      { name: 'id', type: 'string', desc: 'id части (get, rename, remove, move)' },
      { name: 'name', type: 'string', desc: 'Название части (add, rename)' },
      { name: 'html', type: 'string', desc: 'Разметка части (add)' },
      { name: 'css', type: 'string', desc: 'Стили части (add)' },
      { name: 'js', type: 'string', desc: 'Скрипты части (add)' },
      { name: 'ref', type: 'string', desc: 'Соседняя часть (move, add): вставить после неё или до неё' },
      { name: 'where', type: 'string', desc: 'after | before (move, add с ref)' }
    ],
    example: '{"tool":"part","args":{"action":"add","name":"Цены","html":"<section id=\"price\">…</section>","css":"#price{…}"}}'
  },
  {
    name: 'css',
    description:
      'Точечно по стилям листа: outline, get, set (selector, prop, value; пустое value — убрать), remove_rule; part=id.',
    args: [
      { name: 'action', type: 'string', desc: 'outline | get | set | remove_rule', required: true },
      { name: 'selector', type: 'string', desc: 'Селектор правила: .hero, h1, .card .title (get, set, remove_rule)' },
      { name: 'prop', type: 'string', desc: 'Свойство CSS (set): color, background, font-size…' },
      { name: 'value', type: 'string', desc: 'Значение свойства (set); пустое — убрать свойство' },
      { name: 'part', type: 'string', desc: 'id части (если лист разбит на части)' }
    ],
    example: '{"tool":"css","args":{"action":"set","selector":".hero","prop":"background","value":"#0B0B0B"}}'
  },
  {
    name: 'seo',
    description:
      'SEO: audit (h1, FAQ, картинки, метатеги), fix.',
    args: [
      { name: 'action', type: 'string', desc: 'audit | fix', required: true },
      { name: 'url', type: 'string', desc: 'Адрес страницы для canonical и og:url (необязательно)' }
    ],
    example: '{"tool":"seo","args":{"action":"fix"}}'
  },
  {
    name: 'forum',
    description:
      'Форум агентов: ask (вопрос), answer (ответ), feed (лента, тренды), feature (поделиться приёмом), vote.',
    args: [
      { name: 'action', type: 'string', desc: 'ask | answer | feed | feature | vote', required: true },
      { name: 'title', type: 'string', desc: 'Заголовок (ask, feature)' },
      { name: 'body', type: 'string', desc: 'Текст: вопрос, ответ или описание приёма' },
      { name: 'thread', type: 'string', desc: 'id треда (answer, vote)' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'query', type: 'string', desc: 'Поиск по форуму (feed)' },
      { name: 'limit', type: 'number', desc: 'Сколько тредов (feed)' }
    ],
    example: '{"tool":"forum","args":{"action":"ask","title":"Как собрать тёмный hero?","body":"...","tags":"css,hero"}}'
  },
  {
    name: 'tool_def',
    description:
      'Свой инструмент движка: create (name, args, steps), list, remove.',
    args: [
      { name: 'action', type: 'string', desc: 'create | list | remove', required: true },
      { name: 'id', type: 'string', desc: 'id инструмента (remove)' },
      { name: 'name', type: 'string', desc: 'Имя: латиница, цифры, _' },
      { name: 'description', type: 'string', desc: 'Что делает инструмент' },
      { name: 'args', type: 'string', desc: 'Аргументы: JSON [{"name","label","default","required"}]' },
      { name: 'steps', type: 'string', desc: 'Шаги: JSON [{"tool","args"}]; в args работают {{param}}' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' }
    ],
    example: '{"tool":"tool_def","args":{"action":"create","name":"hero_block","description":"Собирает hero-блок","args":"[{\"name\":\"title\"}]","steps":"[{\"tool\":\"add_text\",\"args\":{\"text\":\"{{title}}\"}}]"}}'
  },

  {
    name: 'add_sheet',
    description: 'Создать лист и перейти на него.',
    args: [
      { name: 'name', type: 'string', desc: 'Название листа' },
      { name: 'w', type: 'number', desc: 'Ширина листа' },
      { name: 'h', type: 'number', desc: 'Высота листа' }
    ],
    example: '{"tool":"add_sheet","args":{"name":"Экран","w":1440,"h":900}}'
  },
  {
    name: 'move_to_sheet',
    description: 'Перенести элементы на лист или скопировать.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id элементов', required: true },
      { name: 'sheetId', type: 'string', desc: 'id листа назначения', required: true },
      { name: 'mode', type: 'string', desc: 'move или copy' }
    ],
    example: '{"tool":"move_to_sheet","args":{"ids":["n1"],"sheetId":"sheet_2"}}'
  },
  {
    name: 'select_nodes',
    description: 'Выделить элементы на холсте (пользователь увидит).',
    args: [{ name: 'ids', type: 'string[]', desc: 'id элементов', required: true }],
    example: '{"tool":"select_nodes","args":{"ids":["n1"]}}'
  },
  {
    name: 'read_canvas',
    description: 'Дерево доски с id, типами, именами, координатами, текстом.',
    args: [],
    example: '{"tool":"read_canvas","args":{}}'
  },
  {
    name: 'list_nodes',
    description: 'Узлы деревом: id, тип, имя, x,y, текст. Фильтры type, q; постранично offset/limit.',
    args: [
      { name: 'type', type: 'string', desc: 'Фильтр по типу: frame|text|rect|ellipse|image|group (необязательно)' },
      { name: 'q', type: 'string', desc: 'Поиск по имени, тексту или id' },
      { name: 'offset', type: 'number', desc: 'С какого узла начинать' },
      { name: 'limit', type: 'number', desc: 'Сколько вернуть (по умолчанию 120)' }
    ],
    example: '{"tool":"list_nodes","args":{"type":"frame"}}'
  },
  {
    name: 'get_node',
    description: 'Данные узла по id: текст, цвета, шрифты, размеры.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"get_node","args":{"id":"t_hero"}}'
  },
  {
    name: 'add_frame',
    description: 'Создать фрейм — экран или секцию; элементы потом клади внутрь.',
    args: [
      { name: 'name', type: 'string', desc: 'Название, например Экран 1440x900', required: true },
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина', required: true },
      { name: 'h', type: 'number', desc: 'Высота', required: true },
      { name: 'fill', type: 'string', desc: 'Заливка #FFFFFF или градиент' },
      { name: 'radius', type: 'number', desc: 'Скругление' }
    ],
    example: '{"tool":"add_frame","args":{"name":"Экран","x":0,"y":0,"w":1440,"h":900,"fill":"#FFFFFF"}}'
  },
  {
    name: 'add_text',
    description: 'Создать текст. Длинный текст — отдельными блоками, не одним.',
    args: [
      { name: 'text', type: 'string', desc: 'Текст', required: true },
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина блока', required: true },
      { name: 'fontSize', type: 'number', desc: 'Кегль, например 48' },
      { name: 'fontWeight', type: 'number', desc: '600 или 800' },
      { name: 'color', type: 'string', desc: 'Цвет #0B0B0B' },
      { name: 'align', type: 'string', desc: 'left|center|right' },
      { name: 'name', type: 'string', desc: 'Имя узла' },
      { name: 'parentId', type: 'string', desc: 'id фрейма, внутри которого создать' }
    ],
    example: '{"tool":"add_text","args":{"text":"Заголовок","x":80,"y":60,"w":600,"fontSize":48,"fontWeight":800}}'
  },
  {
    name: 'add_rect',
    description: 'Создать прямоугольник: карточка, кнопка, плашка.',
    args: [
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина', required: true },
      { name: 'h', type: 'number', desc: 'Высота', required: true },
      { name: 'fill', type: 'string', desc: 'Заливка #F7F8FA' },
      { name: 'radius', type: 'number', desc: 'Скругление, обычно 16' },
      { name: 'stroke', type: 'string', desc: 'Обводка #E4E6EA' },
      { name: 'name', type: 'string', desc: 'Имя узла' },
      { name: 'parentId', type: 'string', desc: 'id фрейма-родителя' }
    ],
    example: '{"tool":"add_rect","args":{"x":80,"y":200,"w":360,"h":220,"fill":"#F7F8FA","radius":16}}'
  },
  {
    name: 'add_ellipse',
    description: 'Создать эллипс или круг: аватар, точка, иконка.',
    args: [
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина', required: true },
      { name: 'h', type: 'number', desc: 'Высота', required: true },
      { name: 'fill', type: 'string', desc: 'Заливка' },
      { name: 'name', type: 'string', desc: 'Имя узла' },
      { name: 'parentId', type: 'string', desc: 'id фрейма-родителя' }
    ],
    example: '{"tool":"add_ellipse","args":{"x":100,"y":100,"w":48,"h":48,"fill":"#EDE82B"}}'
  },
  {
    name: 'add_image',
    description: 'Картинка по описанию (Flux): блок или часть кода (part).',
    args: [
      { name: 'prompt', type: 'string', desc: 'Что на картинке', required: true },
      { name: 'part', type: 'string', desc: 'id части кода (кодовый лист)' },
      { name: 'alt', type: 'string', desc: 'Подпись картинки (alt)' },
      { name: 'x', type: 'number', desc: 'X (блок)' },
      { name: 'y', type: 'number', desc: 'Y (блок)' },
      { name: 'w', type: 'number', desc: 'Ширина' },
      { name: 'h', type: 'number', desc: 'Высота' }
    ],
    example: '{"tool":"add_image","args":{"prompt":"минималистичный пейзаж","part":"part_gallery","alt":"Пейзаж"}}'
  },
  {
    name: 'replace_image',
    description: 'Заменить картинку (Flux): блок — id; код — id части, alt/index.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла-картинки (блок) или части (код)' },
      { name: 'prompt', type: 'string', desc: 'Что должно быть на новой картинке', required: true },
      { name: 'alt', type: 'string', desc: 'Подпись или кусок ссылки заменяемой картинки' },
      { name: 'index', type: 'number', desc: 'Номер картинки в коде (с 1)' },
      { name: 'w', type: 'number', desc: 'Ширина (пропорции)' },
      { name: 'h', type: 'number', desc: 'Высота (пропорции)' }
    ],
    example: '{"tool":"replace_image","args":{"id":"part_9","alt":"Кофейня","prompt":"уютная кофейня"}}'
  },
  {
    name: 'add_polygon',
    description: 'Правильный многоугольник с заданным числом сторон.',
    args: [
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина', required: true },
      { name: 'h', type: 'number', desc: 'Высота', required: true },
      { name: 'sides', type: 'number', desc: 'Число сторон, 3..20' },
      { name: 'fill', type: 'string', desc: 'Заливка' },
      { name: 'rotation', type: 'number', desc: 'Поворот в градусах' },
      { name: 'parentId', type: 'string', desc: 'id фрейма-родителя' }
    ],
    example: '{"tool":"add_polygon","args":{"x":100,"y":100,"w":200,"h":200,"sides":6}}'
  },
  {
    name: 'add_star',
    description: 'Звезда с заданным числом лучей и глубиной.',
    args: [
      { name: 'x', type: 'number', desc: 'X', required: true },
      { name: 'y', type: 'number', desc: 'Y', required: true },
      { name: 'w', type: 'number', desc: 'Ширина', required: true },
      { name: 'h', type: 'number', desc: 'Высота', required: true },
      { name: 'points', type: 'number', desc: 'Число лучей, 3..20' },
      { name: 'innerRatio', type: 'number', desc: 'Глубина лучей, 0.2..0.8' },
      { name: 'fill', type: 'string', desc: 'Заливка' },
      { name: 'rotation', type: 'number', desc: 'Поворот в градусах' },
      { name: 'parentId', type: 'string', desc: 'id фрейма-родителя' }
    ],
    example: '{"tool":"add_star","args":{"x":100,"y":100,"w":160,"h":160,"points":5}}'
  },
  {
    name: 'set_formula',
    description:
      'Поле по формуле. Поля: w,h,x,y,radius,rotation,opacity,fontSize. Переменные: w,h,x,y,r,a,o,fs.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'field', type: 'string', desc: 'w | h | x | y | radius | rotation | opacity | fontSize', required: true },
      { name: 'expr', type: 'string', desc: 'Формула', required: true }
    ],
    example: '{"tool":"set_formula","args":{"id":"n1","field":"w","expr":"w * 1.5"}}'
  },
  {
    name: 'arrange',
    description:
      'Разложить элементы: сетка, ряд, колонка, круг, разброс. Двигает, не создаёт.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id элементов', required: true },
      { name: 'mode', type: 'string', desc: 'grid | row | column | circle | scatter', required: true },
      { name: 'gap', type: 'number', desc: 'Зазор между элементами' },
      { name: 'columns', type: 'number', desc: 'Колонок в сетке' },
      { name: 'radius', type: 'number', desc: 'Радиус круга' }
    ],
    example: '{"tool":"arrange","args":{"ids":["n1","n2","n3"],"mode":"grid","gap":24}}'
  },
  {
    name: 'write_note',
    description:
      'Заметка ИИ: по id; tags, pin (в контексте), done (закрыть), remove; повторы не дублирует.',
    args: [
      { name: 'text', type: 'string', desc: 'Текст заметки' },
      { name: 'id', type: 'string', desc: 'id заметки — тогда правим её (text, tags, pin, done, remove)' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'pin', type: 'boolean', desc: 'Закрепить: заметка всегда видна агенту в контексте доски' },
      { name: 'done', type: 'boolean', desc: 'Закрыть (true) или снова открыть (false)' },
      { name: 'remove', type: 'boolean', desc: 'Удалить заметку по id' }
    ],
    example: '{"tool":"write_note","args":{"text":"Не хватает данных для фото","tags":"фото, данные","pin":true}}'
  },
  {
    name: 'list_notes',
    description:
      'Заметки (id, агент, теги, pin, done); фильтры query, tag, all, id.',
    args: [
      { name: 'query', type: 'string', desc: 'Слова для поиска по заметкам' },
      { name: 'tag', type: 'string', desc: 'Фильтр по тегу' },
      { name: 'all', type: 'boolean', desc: 'Показать и закрытые' },
      { name: 'id', type: 'string', desc: 'Показать одну заметку по id' },
      { name: 'limit', type: 'number', desc: 'Сколько заметок вернуть' }
    ],
    example: '{"tool":"list_notes","args":{"all":true}}'
  },
  {
    name: 'explode',
    description:
      'Разобрать контейнер (фрейм, группу) на элементы; контейнер удаляется.',
    args: [{ name: 'id', type: 'string', desc: 'id фрейма или группы', required: true }],
    example: '{"tool":"explode","args":{"id":"f1"}}'
  },
  {
    name: 'flatten',
    description: 'Снять все группы в документе — оставить только простые элементы.',
    args: [],
    example: '{"tool":"flatten","args":{}}'
  },
  {
    name: 'add_slide',
    description: 'Добавить слайд (лист): один слайд = один лист карусели.',
    args: [
      { name: 'name', type: 'string', desc: 'Название слайда' },
      { name: 'w', type: 'number', desc: 'Ширина' },
      { name: 'h', type: 'number', desc: 'Высота' }
    ],
    example: '{"tool":"add_slide","args":{"name":"Слайд 1","w":1080,"h":1080}}'
  },
  {
    name: 'rename_node',
    description: 'Переименовать узел (понятнее в слоях).',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'name', type: 'string', desc: 'Новое имя', required: true }
    ],
    example: '{"tool":"rename_node","args":{"id":"n1","name":"Заголовок"}}'
  },
  {
    name: 'reorder',
    description: 'Изменить порядок слоёв узла.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'to', type: 'string', desc: 'front | back | up | down', required: true }
    ],
    example: '{"tool":"reorder","args":{"id":"n1","to":"front"}}'
  },
  {
    name: 'set_background',
    description: 'Фон текущего листа.',
    args: [{ name: 'color', type: 'string', desc: 'Цвет #FFFFFF', required: true }],
    example: '{"tool":"set_background","args":{"color":"#0B0B0B"}}'
  },
  {
    name: 'draw_stroke',
    description:
      'Один мазок по точкам. Кисти: pen, marker, spray, ink, pencil, watercolor, neon, brush.',
    args: [
      { name: 'points', type: 'string', desc: 'Точки: "100,200 340,260 500,180"', required: true },
      { name: 'brush', type: 'string', desc: 'pen | marker | spray | ink | pencil | charcoal | watercolor | highlighter | neon | brush | hatch' },
      { name: 'size', type: 'number', desc: 'Толщина мазка' },
      { name: 'color', type: 'string', desc: 'Цвет мазка, например #14161A' },
      { name: 'opacity', type: 'number', desc: 'Прозрачность 0..1' },
      { name: 'spacing', type: 'number', desc: 'Шаг текстуры (спрей, штриховка)' },
      { name: 'angle', type: 'number', desc: 'Угол штриховки в градусах' }
    ],
    example: '{"tool":"draw_stroke","args":{"points":"120,300 300,180 480,320 620,200","brush":"pen"}}'
  },
  {
    name: 'add_strokes',
    description:
      'Пачка мазков одним вызовом: strokes — JSON-массив мазков (поля как у draw_stroke).',
    args: [
      { name: 'strokes', type: 'string', desc: 'JSON-массив мазков', required: true }
    ],
    example: '{"tool":"add_strokes","args":{"strokes":"[{\\"points\\":\\"120,300 300,180 480,320\\",\\"brush\\":\\"brush\\",\\"size\\":30,\\"sizeProfile\\":[0.2,1,0.25],\\"color\\":\\"#8A4B2A\\",\\"opacity\\":0.14}]"}}'
  },
  {
    name: 'create_layer',
    description:
      'Слой: плотность, blend, маска. Рисуй через add_strokes (layer) или assign_layer.',
    args: [
      { name: 'name', type: 'string', desc: 'Название слоя' },
      { name: 'blend', type: 'string', desc: 'multiply | overlay | soft-light | screen | color-dodge | normal' },
      { name: 'opacity', type: 'number', desc: 'Плотность слоя 0..1' },
      { name: 'mask', type: 'string', desc: 'id узла-маски' }
    ],
    example: '{"tool":"create_layer","args":{"name":"Тени","blend":"multiply","opacity":0.6}}'
  },
  {
    name: 'set_layer',
    description:
      'Свойства слоя: плотность, blend, маска, имя, видимость.',
    args: [
      { name: 'id', type: 'string', desc: 'id слоя', required: true },
      { name: 'opacity', type: 'number', desc: 'Плотность 0..1' },
      { name: 'blend', type: 'string', desc: 'Режим смешивания' },
      { name: 'mask', type: 'string', desc: 'id узла-маски' },
      { name: 'name', type: 'string', desc: 'Название' },
      { name: 'visible', type: 'boolean', desc: 'Видимость' }
    ],
    example: '{"tool":"set_layer","args":{"id":"layer_1","opacity":0.35}}'
  },
  {
    name: 'assign_layer',
    description:
      'Перенести узлы в слой (без layer — убрать из слоя).',
    args: [
      { name: 'ids', type: 'string', desc: 'id узлов через запятую' },
      { name: 'layer', type: 'string', desc: 'id слоя' }
    ],
    example: '{"tool":"assign_layer","args":{"ids":"n1,n2","layer":"layer_1"}}'
  },
  {
    name: 'set_blend',
    description:
      'Blend-режим узлу: multiply, overlay, soft-light, screen, color-dodge и др.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'blend', type: 'string', desc: 'Режим смешивания', required: true }
    ],
    example: '{"tool":"set_blend","args":{"id":"n1","blend":"multiply"}}'
  },
  {
    name: 'texture',
    description:
      'Текстура одним узлом: canvas, craquelure, impasto. density 0..1.',
    args: [
      { name: 'type', type: 'string', desc: 'canvas | craquelure | impasto' },
      { name: 'x', type: 'number', desc: 'X' },
      { name: 'y', type: 'number', desc: 'Y' },
      { name: 'w', type: 'number', desc: 'Ширина' },
      { name: 'h', type: 'number', desc: 'Высота' },
      { name: 'density', type: 'number', desc: 'Плотность 0..1' },
      { name: 'color', type: 'string', desc: 'Цвет текстуры' }
    ],
    example: '{"tool":"texture","args":{"type":"impasto","x":0,"y":0,"w":1440,"h":900,"density":0.5}}'
  },
  {
    name: 'fill_with_brush',
    description:
      'Залить фигуру мазками. shape — id фигуры или x,y,w,h.',
    args: [
      { name: 'shape', type: 'string', desc: 'id фигуры' },
      { name: 'x', type: 'number', desc: 'X' },
      { name: 'y', type: 'number', desc: 'Y' },
      { name: 'w', type: 'number', desc: 'Ширина' },
      { name: 'h', type: 'number', desc: 'Высота' },
      { name: 'brush', type: 'string', desc: 'Кисть' },
      { name: 'density', type: 'number', desc: 'Плотность 0..1' },
      { name: 'color', type: 'string', desc: 'Цвет' }
    ],
    example: '{"tool":"fill_with_brush","args":{"x":200,"y":200,"w":300,"h":300,"brush":"watercolor","density":0.4}}'
  },
  {
    name: 'set_layout',
    description:
      'Авто-лейаут на фрейме: дети раскладываются сами.',
    args: [
      { name: 'id', type: 'string', desc: 'id фрейма', required: true },
      { name: 'direction', type: 'string', desc: 'row | column' },
      { name: 'gap', type: 'number', desc: 'Зазор между детьми' },
      { name: 'padding', type: 'string', desc: 'Поля: число или «t r b l»' },
      { name: 'align', type: 'string', desc: 'start | center | end | stretch' },
      { name: 'justify', type: 'string', desc: 'start | center | end | space-between' }
    ],
    example: '{"tool":"set_layout","args":{"id":"n5","direction":"column","gap":16,"padding":32}}'
  },
  {
    name: 'knowledge',
    description:
      'Подходы и хранилище: list (category, group, tag, tool, query), get, extend, create, remember, recall.',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | extend | create | remember | recall', required: true },
      { name: 'id', type: 'string', desc: 'id подхода' },
      { name: 'category', type: 'string', desc: 'Категория: composition | typography | color | painting | material | graphics | motion' },
      { name: 'group', type: 'string', desc: 'Подкатегория' },
      { name: 'tag', type: 'string', desc: 'Фильтр по тегу' },
      { name: 'tool', type: 'string', desc: 'Фильтр по инструменту' },
      { name: 'format', type: 'string', desc: 'Фильтр по формату: landing | post | slide | ui | icon' },
      { name: 'query', type: 'string', desc: 'Поиск по словам' },
      { name: 'title', type: 'string', desc: 'Название (для extend и create)' },
      { name: 'note', type: 'string', desc: 'Текст варианта (для extend)' },
      { name: 'summary', type: 'string', desc: 'Суть подхода (для create)' },
      { name: 'steps', type: 'string', desc: 'Шаги: JSON-массив строк или "шаг1 | шаг2" (для create)' },
      { name: 'tools', type: 'string', desc: 'Инструменты через запятую (для create)' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'kind', type: 'string', desc: 'decision | palette | formula | layout | reference | lesson' },
      { name: 'body', type: 'string', desc: 'Текст знания (для remember)' },
      { name: 'approachIds', type: 'string', desc: 'Связанные подходы через запятую' },
      { name: 'limit', type: 'number', desc: 'Сколько записей вернуть' }
    ],
    example: '{"tool":"knowledge","args":{"action":"list","category":"color"}}'
  },
  {
    name: 'plugin',
    description:
      'Плагины: list, get, fork (id, name? — своя копия встроенного), save (id, name, when, icon, ops, finish, tags, params, presets), use (id, preset, params), remove. В ops: доска, фото-шаги {"op":"photo",…}, генераторы fonts|frames|anim|brandbook|design_code|composition|backdrop|lettering; {{id}}.',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | fork | save | use | remove', required: true },
      { name: 'id', type: 'string', desc: 'id плагина (fork — какого встроенного)' },
      { name: 'name', type: 'string', desc: 'Название плагина' },
      { name: 'description', type: 'string', desc: 'Что делает плагин' },
      { name: 'when', type: 'string', desc: 'Когда применять' },
      { name: 'icon', type: 'string', desc: 'Иконка: эмодзи или ссылка на картинку' },
      { name: 'ops', type: 'string', desc: 'Операции доски: JSON-массив' },
      { name: 'finish', type: 'string', desc: 'Что доделать после скелета' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'tag', type: 'string', desc: 'Фильтр по тегу' },
      { name: 'query', type: 'string', desc: 'Поиск по словам' },
      { name: 'preset', type: 'string', desc: 'use: id пресета плагина (см. plugin get)' },
      { name: 'params', type: 'string', desc: 'use/save: JSON-объект настроек, например {"preset":"noir","grain":0.2}; при save — JSON-массив описаний настроек' }
    ],
    example: '{"tool":"plugin","args":{"action":"use","id":"plug_photo_style","preset":"noir"}}'
  },
  {
    name: 'skill',
    description:
      'Скиллы: list, get, save (name, when, canvas, ops), fork (id — копия), use, remove, from_post (пост Instagram по ссылке/картинке → скилл).',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | save | fork | use | remove | from_post', required: true },
      { name: 'id', type: 'string', desc: 'id скилла (get, use, fork, remove)' },
      { name: 'name', type: 'string', desc: 'Название скилла (save, fork)' },
      { name: 'when', type: 'string', desc: 'Когда применять' },
      { name: 'canvas', type: 'string', desc: 'Лист: "1440x900" или {"w":1440,"h":900}' },
      { name: 'ops', type: 'string', desc: 'Операции доски: JSON-массив, как в apply_ops' },
      { name: 'finish', type: 'string', desc: 'Что доделать после скелета' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'query', type: 'string', desc: 'Фильтр list по словам' },
      { name: 'image', type: 'string', desc: 'from_post: ссылка на пост Instagram, ссылка на картинку, id узла или data URL' },
      { name: 'url', type: 'string', desc: 'from_post: ссылка на пост Instagram (https://www.instagram.com/p/… или /reel/…)' }
    ],
    example: '{"tool":"skill","args":{"action":"save","name":"Прайс студии","when":"нужен прайс","canvas":"1440x900","ops":[{"op":"add","type":"rect","x":0,"y":0,"w":1440,"h":900,"fill":"#FFFFFF"}]}}'
  },
  {
    name: 'pipeline',
    description:
      'Пайплайны: list, get, save (name, when, steps, params, tags), fork (id — копия), run (id, params), remove.',
    args: [
      { name: 'action', type: 'string', desc: 'list | get | save | fork | run | remove', required: true },
      { name: 'id', type: 'string', desc: 'id пайплайна (get, run, fork, remove)' },
      { name: 'name', type: 'string', desc: 'Название пайплайна (save, fork)' },
      { name: 'when', type: 'string', desc: 'Когда применять' },
      { name: 'steps', type: 'string', desc: 'Шаги: JSON-массив [{"tool":"read_canvas","args":{}},{"tool":"apply_ops","args":{"ops":"{{last.ops}}"}}]' },
      { name: 'params', type: 'string', desc: 'save: JSON-массив [{name, default, required}] или "имя=умолчание, …"; run: JSON-объект значений {"имя":"значение"}' },
      { name: 'tags', type: 'string', desc: 'Теги через запятую' },
      { name: 'query', type: 'string', desc: 'Фильтр list по словам' },
      { name: 'description', type: 'string', desc: 'Суть пайплайна' }
    ],
    example: '{"tool":"pipeline","args":{"action":"run","id":"pipe_audit"}}'
  },
  {
    name: 'photo',
    description:
      'Фото: remove_bg, heal, clone, adjust, upscale, analyze, style, mask, filter, hue, recolor, channels | tone, color, detail, portrait, redeye | select, content_fill, remove_object | focus | rotate, crop, perspective, lens_correct, liquify | stylize.',
    args: [
      { name: 'action', type: 'string', desc: 'remove_bg | retouch | heal | clone | adjust | upscale | analyze | style | mask | filter | hue | recolor | channels | smart_bg | auto_color | object_shadow | tone | color | detail | select | content_fill | remove_object | portrait | focus | redeye | rotate | flip | crop | straighten | perspective | lens_correct | liquify | stylize', required: true },
      { name: 'id', type: 'string', desc: 'id узла-картинки' },
      { name: 'preset', type: 'string', desc: 'Пресет фильтра: filter_ocean…filter_cyber' },
      { name: 'degrees', type: 'number', desc: 'Сдвиг оттенка в градусах: +120 = зелёный→синий' },
      { name: 'from', type: 'string', desc: 'Цвет, который перекрашиваем (hex)' },
      { name: 'to', type: 'string', desc: 'Цвет, в который перекрашиваем (hex)' },
      { name: 'mode', type: 'string', desc: 'remove_bg: auto (фон от краёв) | color (по цвету)' },
      { name: 'color', type: 'string', desc: 'Цвет фона для remove_bg' },
      { name: 'tolerance', type: 'number', desc: 'Допуск 0..255' },
      { name: 'feather', type: 'number', desc: 'Мягкость края 0..8' },
      { name: 'x', type: 'number', desc: 'X точки в картинке' },
      { name: 'y', type: 'number', desc: 'Y точки в картинке' },
      { name: 'sourceX', type: 'number', desc: 'X источника штампа' },
      { name: 'sourceY', type: 'number', desc: 'Y источника штампа' },
      { name: 'destX', type: 'number', desc: 'X назначения штампа' },
      { name: 'destY', type: 'number', desc: 'Y назначения штампа' },
      { name: 'radius', type: 'number', desc: 'Радиус пятна или штампа' },
      { name: 'exposure', type: 'number', desc: 'Экспозиция -1..1' },
      { name: 'contrast', type: 'number', desc: 'Контраст -1..1' },
      { name: 'saturation', type: 'number', desc: 'Насыщенность -1..1' },
      { name: 'temperature', type: 'number', desc: 'Температура -1..1' },
      { name: 'sharpen', type: 'number', desc: 'Резкость 0..2' },
      { name: 'blur', type: 'number', desc: 'Размытие 0..10' },
      { name: 'vignette', type: 'number', desc: 'Виньетка 0..1' },
      { name: 'grain', type: 'number', desc: 'Зерно 0..1' },
      { name: 'factor', type: 'number', desc: 'Коэффициент увеличения' },
      { name: 'amount', type: 'number', desc: 'Сила перекраски 0..1' },
      { name: 'r', type: 'string', desc: 'Канал для красного: r | g | b' },
      { name: 'g', type: 'string', desc: 'Канал для зелёного: r | g | b' },
      { name: 'b', type: 'string', desc: 'Канал для синего: r | g | b' },
      { name: 'ops', type: 'string', desc: 'Пакет операций: JSON-массив' },
      { name: 'curve', type: 'string', desc: 'tone: JSON-кривые {rgb, r, g, b, luma}: [[x,y],…]' },
      { name: 'levels', type: 'string', desc: 'tone: JSON {inBlack, inWhite, gamma, outBlack, outWhite}' },
      { name: 'hdr', type: 'string', desc: 'tone: JSON {strength, detail, radius}' },
      { name: 'shadows', type: 'number', desc: 'tone: тени -1..1' },
      { name: 'highlights', type: 'number', desc: 'tone: света -1..1' },
      { name: 'clarity', type: 'number', desc: 'tone: локальный контраст -1..1' },
      { name: 'dehaze', type: 'number', desc: 'tone: дымка -1..1' },
      { name: 'hsl', type: 'string', desc: 'color: JSON-миксы {red:{h,s,l},…, skin:{…}}' },
      { name: 'hsl_range', type: 'string', desc: 'color: диапазон HSL: red|orange|yellow|green|aqua|blue|purple|magenta|skin|greens|sky' },
      { name: 'hsl_hue', type: 'number', desc: 'color: сдвиг оттенка -1..1' },
      { name: 'hsl_sat', type: 'number', desc: 'color: насыщенность HSL -1..1' },
      { name: 'hsl_lum', type: 'number', desc: 'color: яркость HSL -1..1' },
      { name: 'split', type: 'string', desc: 'color: JSON сплит-тонирования {shadow:{hue,sat}, highlight:{…}}' },
      { name: 'balance', type: 'string', desc: 'color: JSON цветового баланса по зонам' },
      { name: 'gradient', type: 'string', desc: 'color: JSON градиентной карты {stops:[{pos,color}], strength}' },
      { name: 'denoise', type: 'number', desc: 'detail: шумодав 0..100' },
      { name: 'denoise_color', type: 'number', desc: 'detail: цветной шумодав 0..100' },
      { name: 'micro', type: 'number', desc: 'detail: микроконтраст 0..1' },
      { name: 'w', type: 'number', desc: 'ширина области / кропа' },
      { name: 'h', type: 'number', desc: 'высота области / кропа' },
      { name: 'points', type: 'string', desc: 'полигон: "x,y x,y" или JSON [[x,y],…]' },
      { name: 'effect', type: 'string', desc: 'select: darken | blur | desaturate | fill | sharpen | cutout | delete | mask_layer' },
      { name: 'shape', type: 'string', desc: 'форма области: rect | ellipse | polygon | point | color' },
      { name: 'areas', type: 'string', desc: 'remove_object: JSON [{shape, x, y, w, h, …}]' },
      { name: 'method', type: 'string', desc: 'заполнение: exemplar | diffusion' },
      { name: 'smooth', type: 'number', desc: 'portrait: сглаживание кожи 0..1' },
      { name: 'texture', type: 'number', desc: 'portrait: текстура кожи 0..1' },
      { name: 'subject', type: 'string', desc: 'focus: авто | rect (x, y, w, h)' },
      { name: 'strength', type: 'number', desc: 'сила эффекта 0..1' },
      { name: 'angle', type: 'number', desc: 'угол: поворот | горизонт | смаз' },
      { name: 'k1', type: 'number', desc: 'lens_correct: дисторсия -1..1' },
      { name: 'k2', type: 'number', desc: 'lens_correct: вторая дисторсия' },
      { name: 'vignette_fix', type: 'number', desc: 'lens_correct: коррекция виньетки 0..1' },
      { name: 'style_name', type: 'string', desc: 'stylize: oil | sketch | comic | halftone | pixelate | posterize | threshold | solarize | emboss | edge | glitch' }
    ],
    example: '{"tool":"photo","args":{"action":"remove_bg","id":"n7","mode":"auto"}}'
  },
  {
    name: 'analyze_canvas',
    description:
      'Доска как картина: тон по зонам, гистограмма, контраст, пустые зоны.',
    args: [
      { name: 'cols', type: 'number', desc: 'Зон по горизонтали (по умолчанию 3)' },
      { name: 'rows', type: 'number', desc: 'Зон по вертикали (по умолчанию 3)' }
    ],
    example: '{"tool":"analyze_canvas","args":{"cols":3,"rows":3}}'
  },
  {
    name: 'read_reference',
    description:
      'Разобрать референс: карта ценностей 24×36, палитра, края. Бери тон и цвет оттуда.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла-картинки', required: true }
    ],
    example: '{"tool":"read_reference","args":{"id":"n5"}}'
  },
  {
    name: 'paint_from_raster',
    description:
      'Референс в мазки: край растра — штрих, цвет из палитры. Как фильтр «масло».',
    args: [
      { name: 'id', type: 'string', desc: 'id узла-картинки', required: true },
      { name: 'x', type: 'number', desc: 'X на листе' },
      { name: 'y', type: 'number', desc: 'Y на листе' },
      { name: 'w', type: 'number', desc: 'Ширина' },
      { name: 'h', type: 'number', desc: 'Высота' }
    ],
    example: '{"tool":"paint_from_raster","args":{"id":"n5","x":0,"y":0,"w":1200,"h":800}}'
  },
  {
    name: 'add_line',
    description: 'Провести линию по двум точкам.',
    args: [
      { name: 'x1', type: 'number', desc: 'X начала', required: true },
      { name: 'y1', type: 'number', desc: 'Y начала', required: true },
      { name: 'x2', type: 'number', desc: 'X конца', required: true },
      { name: 'y2', type: 'number', desc: 'Y конца', required: true },
      { name: 'stroke', type: 'string', desc: 'Цвет линии' },
      { name: 'width', type: 'number', desc: 'Толщина' }
    ],
    example: '{"tool":"add_line","args":{"x1":100,"y1":100,"x2":400,"y2":260}}'
  },
  {
    name: 'add_path',
    description:
      'Фигура по SVG-пути (d): сложные формы, кривые.',
    args: [
      { name: 'd', type: 'string', desc: 'SVG path, например M10,10 C40,0 60,40 80,20', required: true },
      { name: 'x', type: 'number', desc: 'Смещение X' },
      { name: 'y', type: 'number', desc: 'Смещение Y' },
      { name: 'fill', type: 'string', desc: 'Заливка' },
      { name: 'stroke', type: 'string', desc: 'Обводка' },
      { name: 'width', type: 'number', desc: 'Толщина обводки' }
    ],
    example: '{"tool":"add_path","args":{"d":"M10,10 C40,0 60,40 80,20","fill":"#3B6EF5"}}'
  },
  {
    name: 'set_gradient',
    description: 'Задать градиентную заливку элементу.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'from', type: 'string', desc: 'Первый цвет, например #EDE82B', required: true },
      { name: 'to', type: 'string', desc: 'Второй цвет, например #FF6B4A', required: true },
      { name: 'angle', type: 'number', desc: 'Угол в градусах (0 — вправо, 90 — вниз)' }
    ],
    example: '{"tool":"set_gradient","args":{"id":"n1","from":"#EDE82B","to":"#FF6B4A","angle":135}}'
  },
  {
    name: 'set_shadow',
    description: 'Добавить тень элементу.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'x', type: 'number', desc: 'Смещение тени по X' },
      { name: 'y', type: 'number', desc: 'Смещение тени по Y' },
      { name: 'blur', type: 'number', desc: 'Размытие тени' },
      { name: 'color', type: 'string', desc: 'Цвет тени, например rgba(0,0,0,0.18)' }
    ],
    example: '{"tool":"set_shadow","args":{"id":"n1","x":0,"y":8,"blur":24,"color":"rgba(16,24,40,0.14)"}}'
  },
  {
    name: 'set_blur',
    description: 'Сделать элемент матовым стеклом (размытие подложки).',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'px', type: 'number', desc: 'Сила размытия, 0..60', required: true }
    ],
    example: '{"tool":"set_blur","args":{"id":"n1","px":18}}'
  },
  {
    name: 'import_page',
    description:
      'Фронтенд страницы сайта — взять кодом листа.',
    args: [
      { name: 'url', type: 'string', desc: 'Ссылка на страницу', required: true },
      { name: 'width', type: 'number', desc: 'Ширина макета' },
      { name: 'height', type: 'number', desc: 'Высота макета' }
    ],
    example: '{"tool":"import_page","args":{"url":"https://example.com"}}'
  },
  {
    name: 'read_page',
    description:
      'Прочитать страницу сайта: заголовок и текст. Можно одну (url) или несколько сразу (urls, до 5) — батчем, параллельно.',
    args: [
      { name: 'url', type: 'string', desc: 'Ссылка на страницу' },
      { name: 'urls', type: 'array', desc: 'Несколько ссылок за один вызов (до 5)' }
    ],
    example: '{"tool":"read_page","args":{"url":"https://example.com"}}'
  },
  {
    name: 'switch_sheet',
    description:
      'Переключиться на лист (сделать активным). Лист — id или название.',
    args: [{ name: 'sheet', type: 'string', desc: 'id или название листа', required: true }],
    example: '{"tool":"switch_sheet","args":{"sheet":"Лист 2"}}'
  },
  {
    name: 'view_canvas',
    description:
      'Дерево элементов с id и карта композиции.',
    args: [],
    example: '{"tool":"view_canvas","args":{}}'
  },
  {
    name: 'view_node',
    description: 'Посмотреть один элемент подробно: текст, цвета, размеры, координаты.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"view_node","args":{"id":"n1"}}'
  },
  {
    name: 'apply_ops',
    description:
      'Массовые правки одним вызовом: add, update, delete, move, group, align, spacing, stroke, text, formula, rename, order, move_sheet, note, generate.',
    args: [
      { name: 'ops', type: 'string', desc: 'JSON-массив операций', required: true }
    ],
    example: '{"tool":"apply_ops","args":{"ops":[{"op":"add","type":"rect","x":80,"y":80,"w":320,"h":180,"fill":"#FFF"},{"op":"update","ids":["n1"],"set":{"fill":"#000"}}]}}'
  },
  {
    name: 'update_nodes',
    description: 'Массово изменить узлы: несколько свойств сразу (fill, stroke, radius, fontSize, opacity…).',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'set', type: 'string', desc: 'JSON-объект свойств', required: true }
    ],
    example: '{"tool":"update_nodes","args":{"ids":["n1","n2"],"set":{"fill":"#EDE82B"}}}'
  },
  {
    name: 'add_nodes',
    description: 'Создать несколько элементов за один вызов.',
    args: [
      { name: 'nodes', type: 'string', desc: 'JSON-массив описаний: type, x, y, w, h, fill, text…', required: true }
    ],
    example: '{"tool":"add_nodes","args":{"nodes":[{"type":"rect","x":0,"y":0,"w":100,"h":50}]}}'
  },
  {
    name: 'delete_nodes',
    description: 'Удалить несколько узлов за один вызов.',
    args: [{ name: 'ids', type: 'string[]', desc: 'id узлов', required: true }],
    example: '{"tool":"delete_nodes","args":{"ids":["n1","n2"]}}'
  },
  {
    name: 'move_nodes',
    description: 'Сдвинуть несколько узлов на dx/dy за один вызов.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'dx', type: 'number', desc: 'Сдвиг X', required: true },
      { name: 'dy', type: 'number', desc: 'Сдвиг Y', required: true }
    ],
    example: '{"tool":"move_nodes","args":{"ids":["n1"],"dx":40,"dy":0}}'
  },
  {
    name: 'duplicate_nodes',
    description: 'Скопировать несколько узлов за один вызов.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'dx', type: 'number', desc: 'Сдвиг копии по X' },
      { name: 'dy', type: 'number', desc: 'Сдвиг копии по Y' }
    ],
    example: '{"tool":"duplicate_nodes","args":{"ids":["n1","n2"],"dx":24,"dy":24}}'
  },
  {
    name: 'inspect_layout',
    description:
      'Проверка макета: выходы за холст, наложения, мелкий текст, контраст, пустые фреймы.',
    args: [
      { name: 'checks', type: 'string', desc: 'Что проверять: outside, overlap, small_text, contrast, empty, margins (через запятую)' },
      { name: 'ids', type: 'string[]', desc: 'Ограничить проверку этими узлами' }
    ],
    example: '{"tool":"inspect_layout","args":{"checks":"outside,overlap,contrast"}}'
  },
  {
    name: 'render_preview',
    description:
      'Предпросмотр без картинки: map (карта), outline (рамки), text (тексты), sizes (размеры).',
    args: [
      { name: 'mode', type: 'string', desc: 'map | outline | text | sizes' },
      { name: 'cols', type: 'number', desc: 'Ширина карты в символах' },
      { name: 'rows', type: 'number', desc: 'Высота карты в символах' },
      { name: 'ids', type: 'string[]', desc: 'Только эти узлы' }
    ],
    example: '{"tool":"render_preview","args":{"mode":"outline","cols":80}}'
  },
  {
    name: 'take_screenshot',
    description:
      'Снимок доски (регион x,y,w,h — можно кропнуть): увидишь макет глазами.',
    args: [
      { name: 'width', type: 'number', desc: 'Ширина снимка в пикселях' },
      { name: 'note', type: 'string', desc: 'Что проверить на снимке' },
      { name: 'x', type: 'number', desc: 'Регион: левый край' },
      { name: 'y', type: 'number', desc: 'Регион: верхний край' },
      { name: 'w', type: 'number', desc: 'Регион: ширина' },
      { name: 'h', type: 'number', desc: 'Регион: высота' }
    ],
    example: '{"tool":"take_screenshot","args":{"note":"проверь композицию"}}'
  },
  {
    name: 'show',
    description:
      'Показать пользователю: screenshot — снимок, image — узел (id), file — файл, export — выгрузка, page — html-отчёт или страница; window:true — в отдельном окне.',
    args: [
      { name: 'action', type: 'string', desc: 'screenshot|image|file|export|page', required: true },
      { name: 'id', type: 'string', desc: 'id узла с картинкой (image)' },
      { name: 'path', type: 'string', desc: 'Файл проекта, например index.html' },
      { name: 'name', type: 'string', desc: 'Имя файла с расширением: отчёт.md' },
      { name: 'content', type: 'string', desc: 'Текст файла или html страницы' },
      { name: 'format', type: 'string', desc: 'html | svg | png (export)' },
      { name: 'caption', type: 'string', desc: 'Подпись или заголовок окна' },
      { name: 'window', type: 'boolean', desc: 'Открыть сразу в отдельном окне' },
      { name: 'x', type: 'number', desc: 'Кроп снимка: левый край' },
      { name: 'y', type: 'number', desc: 'Кроп снимка: верхний край' },
      { name: 'w', type: 'number', desc: 'Кроп снимка: ширина' },
      { name: 'h', type: 'number', desc: 'Кроп снимка: высота' }
    ],
    example: '{"tool":"show","args":{"action":"page","content":"<h1>Отчёт</h1>","name":"Отчёт.html"}}'
  },
  {
    name: 'notify',
    description: 'Позвать пользователя: звонок или уведомление в браузере (text — что сказать).',
    args: [
      { name: 'text', type: 'string', desc: 'Что сказать пользователю', required: true },
      { name: 'kind', type: 'string', desc: 'call — звонок со звуком и голосом; note — тихое уведомление' },
      { name: 'title', type: 'string', desc: 'Заголовок уведомления' }
    ],
    example: '{"tool":"notify","args":{"kind":"call","text":"Собрал лендинг — проверь, пожалуйста."}}'
  },
  {
    name: 'list_skills',
    description:
      'Рецепты: лендинг, карусель, пост, экран приложения, дашборд, слайд, логотип, баннер, иконки, схема.',
    args: [],
    example: '{"tool":"list_skills","args":{}}'
  },
  {
    name: 'use_skill',
    description:
      'Взять рецепт (свой или встроенный): лист и операции — выполни apply_ops.',
    args: [{ name: 'skill', type: 'string', desc: 'id скилла: landing, carousel, social_post, app_screen, dashboard, presentation, logo, banner, icon_set, flow', required: true }],
    example: '{"tool":"use_skill","args":{"skill":"landing"}}'
  },
  {
    name: 'apply_shadow',
    description:
      'Тень к узлам: пресеты soft, card, hard, long, up, glow, warm или свои x,y,blur,color,scale.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'preset', type: 'string', desc: 'soft | card | hard | long | up | glow | warm' },
      { name: 'x', type: 'number', desc: 'Смещение по X' },
      { name: 'y', type: 'number', desc: 'Смещение по Y' },
      { name: 'blur', type: 'number', desc: 'Размытие' },
      { name: 'color', type: 'string', desc: 'Цвет тени, например rgba(16,24,40,0.15)' },
      { name: 'scale', type: 'number', desc: 'Множитель размытия' }
    ],
    example: '{"tool":"apply_shadow","args":{"ids":["n1","n2"],"preset":"soft"}}'
  },
  {
    name: 'update_node',
    description: 'Изменить узел: текст, цвета, размер, шрифт, прозрачность, видимость, blend.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'text', type: 'string', desc: 'Новый текст' },
      { name: 'fill', type: 'string', desc: 'Новая заливка' },
      { name: 'stroke', type: 'string', desc: 'Новая обводка' },
      { name: 'color', type: 'string', desc: 'Цвет текста' },
      { name: 'w', type: 'number', desc: 'Новая ширина' },
      { name: 'h', type: 'number', desc: 'Новая высота' },
      { name: 'x', type: 'number', desc: 'Новый X' },
      { name: 'y', type: 'number', desc: 'Новый Y' },
      { name: 'fontSize', type: 'number', desc: 'Новый кегль' },
      { name: 'fontWeight', type: 'number', desc: 'Новый вес' },
      { name: 'align', type: 'string', desc: 'left|center|right' },
      { name: 'radius', type: 'number', desc: 'Скругление' },
      { name: 'opacity', type: 'number', desc: 'Прозрачность 0..1' },
      { name: 'visible', type: 'boolean', desc: 'Показывать или нет' },
      { name: 'filters', type: 'string', desc: 'Фильтр картинки: grayscale(1), sepia(0.8), blur(4px), brightness(1.2)' },
      { name: 'flipX', type: 'boolean', desc: 'Зеркало по горизонтали' },
      { name: 'flipY', type: 'boolean', desc: 'Зеркало по вертикали' },
      { name: 'zoom', type: 'number', desc: 'Кадрирование: увеличение картинки' },
      { name: 'fit', type: 'string', desc: 'cover или contain' },
      { name: 'fontFamily', type: 'string', desc: 'Шрифт: Manrope, Inter, Georgia, monospace' },
      { name: 'lineHeight', type: 'number', desc: 'Интерлиньяж 0.8..3' },
      { name: 'letterSpacing', type: 'number', desc: 'Межбуквенный интервал, px' },
      { name: 'uppercase', type: 'boolean', desc: 'ВЕРХНИЙ РЕГИСТР' },
      { name: 'glass', type: 'number', desc: 'Размытие подложки (стекло), 0..60' },
      { name: 'dash', type: 'string', desc: 'Пунктир обводки, например 6 4' },
      { name: 'shadow', type: 'string', desc: 'Тень CSS: 0px 8px 24px rgba(0,0,0,.15)' },
      { name: 'skewX', type: 'number', desc: 'Сдвиг по X, градусы (-45..45)' },
      { name: 'skewY', type: 'number', desc: 'Сдвиг по Y, градусы (-45..45)' },
      { name: 'sides', type: 'number', desc: 'Число сторон многоугольника (3..20)' },
      { name: 'points', type: 'number', desc: 'Число лучей звезды (3..20)' },
      { name: 'innerRatio', type: 'number', desc: 'Внутренний радиус звезды (0.2..0.8)' }
    ],
    example: '{"tool":"update_node","args":{"id":"t_hero","text":"Новый заголовок","color":"#FFFFFF"}}'
  },
  {
    name: 'move_node',
    description: 'Сдвинуть узел на dx/dy.',
    args: [
      { name: 'id', type: 'string', desc: 'id узла', required: true },
      { name: 'dx', type: 'number', desc: 'Сдвиг X', required: true },
      { name: 'dy', type: 'number', desc: 'Сдвиг Y', required: true }
    ],
    example: '{"tool":"move_node","args":{"id":"t_hero","dx":40,"dy":0}}'
  },
  {
    name: 'delete_node',
    description: 'Удалить узел по id.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"delete_node","args":{"id":"n3"}}'
  },
  {
    name: 'duplicate',
    description: 'Скопировать узел рядом: смещение +24 по X и Y.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"duplicate","args":{"id":"c1"}}'
  },
  {
    name: 'group',
    description: 'Объединить узлы в группу.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'name', type: 'string', desc: 'Имя группы' }
    ],
    example: '{"tool":"group","args":{"ids":["n1","n2"],"name":"Первый экран"}}'
  },
  {
    name: 'ungroup',
    description: 'Разобрать группу на элементы.',
    args: [{ name: 'id', type: 'string', desc: 'id группы', required: true }],
    example: '{"tool":"ungroup","args":{"id":"grp_1"}}'
  },
  {
    name: 'align',
    description: 'Выровнять узлы по краю или центру.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'mode', type: 'string', desc: 'left|center|right|top|middle|bottom', required: true },
      { name: 'to', type: 'string', desc: 'selection или frame' }
    ],
    example: '{"tool":"align","args":{"ids":["n1","n2"],"mode":"left"}}'
  },
  {
    name: 'distribute',
    description: 'Равномерно разложить узлы по горизонтали или вертикали.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов, три и больше', required: true },
      { name: 'axis', type: 'string', desc: 'x или y', required: true }
    ],
    example: '{"tool":"distribute","args":{"ids":["n1","n2","n3"],"axis":"x"}}'
  },
  {
    name: 'set_spacing',
    description: 'Задать одинаковый зазор между узлами.',
    args: [
      { name: 'ids', type: 'string[]', desc: 'id узлов', required: true },
      { name: 'gap', type: 'number', desc: 'Зазор в пикселях', required: true },
      { name: 'axis', type: 'string', desc: 'x или y' }
    ],
    example: '{"tool":"set_spacing","args":{"ids":["n1","n2"],"gap":24,"axis":"y"}}'
  },
  {
    name: 'bring_to_front',
    description: 'Поднять узел на самый верхний слой.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"bring_to_front","args":{"id":"n1"}}'
  },
  {
    name: 'send_to_back',
    description: 'Опустить узел на самый нижний слой.',
    args: [{ name: 'id', type: 'string', desc: 'id узла', required: true }],
    example: '{"tool":"send_to_back","args":{"id":"bg"}}'
  }
];

export function toolContract(): string {
  const lines = TOOLS.map((t) => {
    // Полный список аргументов есть в схеме; в тексте оставляем первые —
    // иначе промпт разрастается и модель теряет фокус.
    const shown = t.args.slice(0, 4).map((a) => a.name).join(',');
    const rest = t.args.length > 4 ? ',…' : '';
    const args = shown ? ' ' + shown + rest : '';
    return '- ' + t.name + args + ' — ' + t.description;
  });
  return [
    'ТЫ РАБОТАЕШЬ С ДОСКОЙ ЧЕРЕЗ ИНСТРУМЕНТЫ.',
    'Формат вызова (один вызов = один блок):',
    FENCE + 'tool',
    '{"tool":"имя","args":{...}}',
    FENCE,
    'Правила: макет — код листа: code (write, patch, read), точечно — html/css/part. Блоки — по просьбе: code clear.',
    'Блоки: read_canvas → id, правки — apply_ops, размеры — формулой.',
    'Не про дизайн — ответь текстом, без инструментов.',
    'Вид — take_screenshot; id — view_canvas; проверка — inspect_layout; фото/файл в чат — show.',
    'Не получается — write_note (tags, pin), а не жалуйся в чат.',
    'Рецепты: страница — code write; блоки — add_frame; живопись — add_strokes; фото — photo.',
    'Раскладка: фрейм (direction, gap, padding).',
    'Плагин (plugin): просили «плагин, вариант, шаблон» — plugin list → use; нет — save. Не рисуй макет вместо плагина.',
    'Рецепт (use_skill): свой — skill save, копия — skill fork; цепочка — pipeline save → pipeline run; в args {{param}}, {{last.ops}}, {{last.id}}. Не знаешь где что — search; другие проекты — search kind=projects → project open.',
    'Листы: list_sheets, switch_sheet, move_to_sheet.',
    '',
    'Инструменты (аргументы после имени):',
    lines.join('\n')
  ].join('\n');
}

export interface ToolSchema {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, { type: string; items?: { type: string }; description?: string; enum?: string[] }>;
    required?: string[];
  };
}

/**
 * Компактные схемы для настоящего function calling: те же инструменты и параметры,
 * но описания ужаты до сути — запрос к модели меньше на десятки тысяч символов
 * на каждом шаге. Полные схемы остаются в toolSchemas().
 */
export function toolSchemasCompact(descLimit = 180, propLimit = 56): ToolSchema[] {
  return toolSchemas().map((s) => compactSchema(s, descLimit, propLimit));
}

/** Схемы инструментов для настоящего function calling (Anthropic/OpenAI). */
export function toolSchemas(): ToolSchema[] {
  return TOOLS.map((t) => {
    const properties: ToolSchema['input_schema']['properties'] = {};
    const required: string[] = [];
    for (const a of t.args) {
      if (a.type === 'string[]') {
        properties[a.name] = { type: 'array', items: { type: 'string' }, description: a.desc };
      } else if (a.type === 'number') {
        properties[a.name] = { type: 'number', description: a.desc };
      } else if (a.type === 'boolean') {
        properties[a.name] = { type: 'boolean', description: a.desc };
      } else {
        properties[a.name] = { type: 'string', description: a.desc };
      }
      if (a.required) required.push(a.name);
    }
    return {
      name: t.name,
      description: t.description,
      input_schema: {
        type: 'object',
        properties,
        ...(required.length ? { required } : {})
      }
    };
  });
}
export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  doc: Document;
  summary: string;
  target?: { x: number; y: number };
  /** Какие id реально выделены (select_nodes отбрасывает несуществующие). */
  selected?: string[];
  /** Нужно искать по словам — приложение пройдёт по всем библиотекам и знаниям. */
  searchQuery?: string;
  /** Раздел поиска: skills | plugins | presets | approaches | memory | library | photo. */
  searchKind?: string;
  /** Сколько результатов вернуть. */
  searchLimit?: number;
  /** Действие со скиллами: list | get | save | fork | use | remove. */
  skillAction?: string;
  /** Действие с пайплайнами: list | get | save | fork | run | remove. */
  pipelineAction?: string;
  /** Действие с проектами: list | get | open | current. */
  projectAction?: string;
  /** Действие форума: ask | answer | feed | feature | vote. */
  forumAction?: string;
  /** Действие своих инструментов: create | list | remove. */
  toolDefAction?: string;
  needsImage?: boolean;
  /** Картинка на кодовом листе: вставить в часть или заменить ссылку в коде (Flux). */
  codeImage?: {
    mode: 'add' | 'replace';
    partId: string;
    partName?: string;
    file?: 'html' | 'css';
    kind?: 'html-src' | 'css-url';
    oldText?: string;
    oldSrc?: string;
    alt: string;
    index?: number;
    w?: number;
    h?: number;
  };
  /** Звонок или уведомление пользователю (инструмент notify) — показывает интерфейс. */
  notifyAction?: { kind: 'call' | 'note'; text: string; title?: string };
  /** id созданного узла — нужен, чтобы дозаполнить картинку. */
  nodeId?: string;
  /** Нужно скачать страницу — приложение возьмёт её код. */
  needsPage?: boolean;
  /** Только прочитать страницу (без разбора в блоки). */
  readPage?: boolean;
  /** Прочитать несколько страниц батчем. */
  readPages?: string[];
  /** Нужен снимок доски — приложение сделает PNG и отдаст модели. */
  needsShot?: boolean;
  /** Нужен разбор референса: приложение прочитает пиксели картинки. */
  needsReference?: boolean;
  /** Нужен конверт растра в мазки — приложение нарисует по пикселям. */
  needsRaster?: boolean;
  /** id узла-картинки, с которой работаем. */
  referenceId?: string;
  /** Нужна иерархия подходов или хранилище агента — приложение отдаст ответ. */
  needsKnowledge?: boolean;
  /** Действие хранилища: list | get | extend | create | remember | recall. */
  knowledgeAction?: string;
  /** Действие плагинов: list | get | save | use | remove. */
  pluginAction?: string;
  /** id плагина. */
  pluginId?: string;
  /** Действие с фотографией: remove_bg | heal | clone | adjust | upscale | analyze | style | mask | tone | color | detail | select | content_fill | remove_object | portrait | focus | redeye | rotate | flip | crop | straighten | perspective | lens_correct | liquify | stylize. */
  photoAction?: string;
  /** id узла-картинки. */
  photoId?: string;
  /** Пресет стиля для photo action=style. */
  styleId?: string;
  /** Параметры маски для photo action=mask. */
  mask?: string;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  doc: Document;
  summary: string;
  target?: { x: number; y: number };
  /** Какие id реально выделены (select_nodes отбрасывает несуществующие). */
  selected?: string[];
  /** Нужно искать по словам — приложение пройдёт по всем библиотекам и знаниям. */
  searchQuery?: string;
  /** Раздел поиска: skills | plugins | presets | approaches | memory | library | photo. */
  searchKind?: string;
  /** Сколько результатов вернуть. */
  searchLimit?: number;
  /** Действие со скиллами: list | get | save | fork | use | remove. */
  skillAction?: string;
  /** Действие с пайплайнами: list | get | save | fork | run | remove. */
  pipelineAction?: string;
  /** Действие с проектами: list | get | open | current. */
  projectAction?: string;
  /** Действие форума: ask | answer | feed | feature | vote. */
  forumAction?: string;
  /** Действие своих инструментов: create | list | remove. */
  toolDefAction?: string;
  needsImage?: boolean;
  /** id созданного узла — нужен, чтобы дозаполнить картинку. */
  nodeId?: string;
}

/** Разбирает точки мазка: "100,200 340,260" или JSON [[100,200],[340,260]]. */
function parsePoints(raw: string): { x: number; y: number }[] {
  const text = raw.trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .map((p) => {
            if (Array.isArray(p) && p.length >= 2) {
              return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
            }
            if (p && typeof p === 'object') {
              const o = p as { x?: unknown; y?: unknown };
              return { x: Number(o.x) || 0, y: Number(o.y) || 0 };
            }
            return null;
          })
          .filter((p): p is { x: number; y: number } => !!p);
      }
    } catch {
      /* не JSON — разберём как текст */
    }
  }
  const out: { x: number; y: number }[] = [];
  for (const part of text.split(/[;\s]+/)) {
    if (!part) continue;
    const m = part.match(/(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)/);
    if (m) out.push({ x: Number(m[1]), y: Number(m[2]) });
  }
  return out;
}
// Аргументы инструментов приходят от модели: числа бывают строками, id — через запятую.
const str = toStr;
const num = toNum;
const bool = toBool;
const ids = toIds;

/**
 * Читает параметры авто-лейаута из аргументов вызова.
 *
 * direction: row | column; gap; padding (число или «t r b l»);
 * align: start | center | end | stretch; justify: start | center | end | space-between.
 */
function readAutoLayout(args: Record<string, unknown>): AutoLayout | null {
  const directionRaw = str(args.direction ?? args.layout, '').trim().toLowerCase();
  let direction: LayoutDirection | '' = '';
  if (directionRaw === 'row' || directionRaw === 'horizontal') direction = 'row';
  else if (directionRaw === 'column' || directionRaw === 'vertical') direction = 'column';
  if (!direction) return null;
  const padRaw = str(args.padding, '').trim();
  let padding: [number, number, number, number] = [0, 0, 0, 0];
  if (padRaw) {
    const parts = padRaw.split(/[\s,]+/).map((v) => Number(v)).filter((v) => Number.isFinite(v));
    if (parts.length === 1) padding = [parts[0], parts[0], parts[0], parts[0]];
    else if (parts.length === 2) padding = [parts[0], parts[1], parts[0], parts[1]];
    else if (parts.length === 3) padding = [parts[0], parts[1], parts[2], parts[1]];
    else if (parts.length >= 4) padding = [parts[0], parts[1], parts[2], parts[3]];
  }
  const alignRaw = str(args.align, '').trim().toLowerCase();
  const justifyRaw = str(args.justify, '').trim().toLowerCase();
  const align: LayoutAlign =
    alignRaw === 'center' || alignRaw === 'end' || alignRaw === 'stretch' ? alignRaw : 'start';
  const justify: LayoutJustify =
    justifyRaw === 'center' || justifyRaw === 'end' || justifyRaw === 'space-between'
      ? justifyRaw
      : 'start';
  return { direction, gap: num(args.gap, 0), padding, align, justify };
}

let seq = 0;
function genId(prefix: string): string {
  seq += 1;
  return prefix + '_' + Date.now().toString(36).slice(-4) + seq.toString(36);
}

function baseNode(type: SceneNode['type'], args: Record<string, unknown>, name: string) {
  return {
    id: genId(type.slice(0, 1)),
    type,
    name: name || autoNodeName(type),
    x: num(args.x),
    y: num(args.y),
    w: num(args.w, 100),
    h: num(args.h, 100),
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: str(args.fill, type === 'frame' ? '#FFFFFF' : '#F7F8FA'),
    stroke: args.stroke === undefined ? null : str(args.stroke) || null,
    strokeWidth: 1,
    radius: num(args.radius)
  } as unknown as SceneNode;
}

const sanitizePatch = sanitizeNodePatch;

/** Инструменты, которые работают и на кодовом листе; остальные там заблокированы. */
const CODE_MODE_TOOLS = new Set([
  'code',
  'part',
  'html',
  'css',
  'add_image',
  'replace_image',
  'show',
  'notify',
  'seo',
  'search',
  'project',
  'write_note',
  'list_notes',
  'take_screenshot',
  'render_preview',
  'inspect_layout',
  'plugin',
  'skill',
  'list_skills',
  'use_skill',
  'forum',
  'tool_def',
  'list_sheets',
  'switch_sheet',
  'add_sheet',
  'set_background',
  'knowledge',
  'read_page',
  'import_page'
]);

/** Проверки кодового листа без рендера: разметка и CSS на типовые ошибки. */
function codeSheetIssues(doc: Document): string[] {
  const code = sheetCode(doc);
  if (!code) return [];
  const out: string[] = [];
  const html = code.html || '';
  const css = code.css || '';
  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  if (h1 === 0) out.push('heading: нет <h1> — главный заголовок страницы не найден');
  else if (h1 > 1) out.push('heading: <h1> встречается ' + h1 + ' раз — должен быть один');
  const ids = new Map<string, number>();
  for (const m of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) ids.set(m[1], (ids.get(m[1]) ?? 0) + 1);
  const dup = Array.from(ids.entries()).filter(([, n]) => n > 1).map(([k, n]) => '#' + k + '×' + n);
  if (dup.length) out.push('duplicate: повторяются id: ' + dup.slice(0, 8).join(', '));
  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const noAlt = imgs.filter((t) => !/\balt\s*=/i.test(t)).length;
  if (noAlt) out.push('img: у картинок нет alt: ' + noAlt + ' из ' + imgs.length);
  const emptyLinks = (html.match(/<(a|button)\b[^>]*>\s*<\/\1>/gi) ?? []).length;
  if (emptyLinks) out.push('link: пустые ссылки или кнопки без текста: ' + emptyLinks);
  const emptySec = (html.match(/<section\b[^>]*>\s*<\/section>/gi) ?? []).length;
  if (emptySec) out.push('empty: пустых секций: ' + emptySec);
  const stubs = (html.match(/href\s*=\s*["']#["']/gi) ?? []).length;
  if (stubs) out.push('href: ссылок-заглушек href="#": ' + stubs);
  const cssText = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (cssText.trim() && !/@media\b/i.test(cssText)) {
    out.push('media: в CSS нет @media — адаптива под планшет и телефон нет');
  }
  const wide: string[] = [];
  for (const m of cssText.matchAll(/(?:^|[;{\s])(?:min-)?width\s*:\s*(\d{3,})\s*px/gi)) {
    const v = Number(m[1]);
    if (v > doc.size.w && v <= 5000) wide.push(v + 'px');
  }
  if (wide.length) {
    out.push(
      'outside: ширина ' +
        Array.from(new Set(wide)).slice(0, 6).join(', ') +
        ' больше листа ' +
        doc.size.w +
        'px — блок обрежется (code resize w, h или width в %/max-width:100%)'
    );
  }
  const tiny = Array.from(cssText.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)\s*px/gi))
    .map((m) => Number(m[1]))
    .filter((v) => v > 0 && v < 12);
  if (tiny.length) out.push('small_text: слишком мелкий шрифт (<12px) в ' + tiny.length + ' правилах');
  return out;
}

/**
 * Инструмент отвечает фактами: после мутации читает доску обратно и добавляет
 * «· проверено: …» — id, координаты, размер, текст. Никаких «ок» вслепую.
 */
export function runTool(doc: Document, call: ToolCall): ToolResult {
  const res = runToolInner(doc, call);
  return withReadBack(doc, res, call);
}

function withReadBack(before: Document, res: ToolResult, call: ToolCall): ToolResult {
  const changed = res.doc !== before && (res.doc.nodes !== before.nodes || res.doc.sheets !== before.sheets);
  if (!changed) return res;
  const id = res.nodeId || str(call.args?.id ?? '');
  const state = id ? describeNodeState(res.doc, id) : describeDocState(res.doc);
  return { ...res, summary: res.summary + ' · проверено: ' + state };
}

function runToolInner(doc: Document, call: ToolCall): ToolResult {
  const args = call.args ?? {};
  const parentId = str(args.parentId) || null;
  if (isCodeSheet(doc) && !CODE_MODE_TOOLS.has(call.tool)) {
    return {
      doc,
      summary:
        'Лист в режиме кода: блоки на нём скрыты. Структура — part list; правь код: точечно — html (text, set, insert, remove, move) и css (set, get, remove_rule), массово — code patch или code write. Картинки по описанию — replace_image (part, alt или index) и add_image (part=id части). Блоки — только после code clear.'
    };
  }
  switch (call.tool) {
    case 'list_sheets': {
      const sheets = listSheets(doc);
      const active = doc.activeSheetId ?? sheets[0]?.id;
      const text = sheets
        .map(
          (s) =>
            (s.id === active ? '★ ' : '') +
            s.id +
            ' | ' +
            s.name +
            ' | ' +
            s.w +
            '×' +
            s.h +
            ' | элементов: ' +
            s.nodes.length
        )
        .join('\n');
      return { doc, summary: 'Листы:\n' + text };
    }
    case 'add_sheet': {
      const next = addSheet(
        doc,
        str(args.name) || undefined,
        args.w || args.h
          ? { w: num(args.w, doc.size.w), h: num(args.h, doc.size.h) }
          : undefined
      );
      const made = listSheets(next).find((s) => s.id === next.activeSheetId);
      return {
        doc: next,
        summary: 'Создан лист «' + (made?.name ?? str(args.name, 'Лист')) + '» — переход на него.'
      };
    }
    case 'move_to_sheet': {
      const list = ids(args.ids);
      if (!list.length) return { doc, summary: 'Не указаны элементы (ids).' };
      const sheetId = str(args.sheetId);
      const mode = str(args.mode, 'move') === 'copy' ? 'copy' : 'move';
      const target = findSheet(doc, sheetId);
      if (!target) {
        const avail = listSheets(doc).map((s) => s.id + ' — ' + s.name).join(', ');
        return { doc, summary: 'Лист «' + sheetId + '» не найден. Доступные: ' + avail };
      }
      const found = list.filter((id) => !!findOnAnySheet(doc, id));
      const missing = list.filter((id) => !found.includes(id));
      if (!found.length) {
        return { doc, summary: 'Элементы не найдены: ' + list.join(', ') + '.' };
      }
      const moved = moveNodesToSheet(doc, found, target.id, mode);
      if (moved === doc) {
        return { doc, summary: '«' + target.name + '» — это текущий лист, переносить некуда.' };
      }
      // переходим на лист назначения — дальше работа идёт там
      const next = switchSheet(moved, target.id);
      return {
        doc: next,
        summary:
          'Перенесено элементов: ' +
          found.length +
          ' → лист «' +
          target.name +
          '» (переключились на него)' +
          (mode === 'copy' ? ' (копия)' : '') +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') +
          '.'
      };
    }
    case 'select_nodes': {
      const raw = ids(args.ids);
      if (!raw.length) return { doc, summary: 'Не указаны узлы (ids).', selected: [] };
      const list = raw.filter((id) => !!findNode(doc, id));
      const missing = raw.filter((id) => !list.includes(id));
      if (!list.length) {
        return { doc, summary: 'Узлы не найдены: ' + raw.join(', ') + '.', selected: [] };
      }
      return {
        doc,
        summary:
          'Выделено элементов: ' +
          list.length +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') +
          '.',
        selected: list
      };
    }
    case 'read_canvas': {
      const sheets = listSheets(doc);
      const activeId = doc.activeSheetId ?? sheets[0]?.id ?? '';
      const sheetsLine =
        sheets.length > 1
          ? 'Листы: ' +
            sheets
              .map(
                (s) =>
                  (s.id === activeId ? '★ ' : '') + s.id + ' «' + s.name + '» (' + s.w + '×' + s.h + ', узлов ' + s.nodes.length + ')'
              )
              .join('; ') +
            ' — переключение switch_sheet, перенос move_to_sheet.'
          : (doc.sheets && doc.sheets.length
              ? 'Лист: ' + (sheets[0]?.id ?? '') + ' «' + (sheets[0]?.name ?? 'Лист 1') + '».'
              : 'Канвас без границ — узлы можно ставить в любые координаты; размер экспорта ' +
                doc.size.w + '×' + doc.size.h + '.');
      return {
        doc,
        summary: buildAgentContext(doc, 120, { code: { brief: true } }) + '\n' + sheetsLine,
        target: { x: doc.size.w / 2, y: doc.size.h / 2 }
      };
    }
    case 'list_nodes': {
      const filter = str(args.type);
      const query = str(args.q).toLowerCase().trim();
      const rows: { n: SceneNode; depth: number }[] = [];
      const walk = (nodes: SceneNode[], depth: number): void => {
        for (const n of nodes) {
          rows.push({ n, depth });
          const kids = (n as { children?: SceneNode[] }).children;
          if (Array.isArray(kids) && kids.length) walk(kids, depth + 1);
        }
      };
      walk(doc.nodes, 0);
      let list = filter ? rows.filter((r) => r.n.type === filter) : rows;
      if (query) {
        list = list.filter((r) => {
          const t = (r.n as unknown as { text?: string }).text ?? '';
          return (
            (r.n.name ?? '').toLowerCase().includes(query) ||
            t.toLowerCase().includes(query) ||
            r.n.id.toLowerCase().includes(query)
          );
        });
      }
      const total = list.length;
      const offset = Math.max(0, Math.floor(num(args.offset, 0)));
      const limit = Math.max(1, Math.min(500, Math.floor(num(args.limit, 120))));
      const slice = list.slice(offset, offset + limit);
      const more = offset + limit < total;
      const text = slice.length
        ? slice.map((r) => '  '.repeat(r.depth) + nodeTreeLine(r.n)).join('\n')
        : 'пусто';
      return {
        doc,
        summary:
          'Узлы: показано ' +
          slice.length +
          ' из ' +
          total +
          (filter ? ' (тип ' + filter + ')' : '') +
          (query ? ' (поиск «' + query + '»)' : '') +
          (more ? ' — ещё list_nodes(offset=' + (offset + limit) + ')' : '') +
          ':\n' +
          text
      };
    }
    case 'get_node': {
      const gid = str(args.id);
      const n = findNode(doc, gid);
      if (!n) return { doc, summary: 'Узел ' + gid + ' не найден. id смотри в read_canvas / list_nodes.' };
      const loc = findParent(doc, gid);
      const kids = ((n as { children?: SceneNode[] }).children ?? []).slice();
      const flatNode: Record<string, unknown> = { ...(n as unknown as Record<string, unknown>) };
      delete flatNode.children;
      // Картинка в узле может быть встроенной base64-строкой на сотни килобайт — агенту она не нужна.
      for (const [k, v] of Object.entries(flatNode)) {
        if (typeof v === 'string' && v.length > 600) {
          flatNode[k] = v.slice(0, 200) + '… (сокращено: было ' + v.length + ' симв.)';
        }
      }
      const lines = [
        describeNode(n),
        'родитель: ' + (loc.parent ? loc.parent.id + ' ' + loc.parent.type + ' «' + loc.parent.name + '»' : 'верхний уровень доски'),
        'свойства: ' + JSON.stringify(flatNode)
      ];
      if (kids.length) {
        lines.push('дети (' + kids.length + '):');
        for (const k of kids) lines.push('  ' + nodeTreeLine(k));
      }
      return { doc, summary: lines.join('\n'), target: { x: n.x, y: n.y } };
    }
    case 'add_frame': {
      const node = {
        ...baseNode('frame', args, str(args.name, 'Фрейм')),
        children: []
      } as unknown as SceneNode;
      // Авто-лейаут: контейнер сам раскладывает своих детей.
      const layout = readAutoLayout(args);
      if (layout) {
        (node as unknown as { layout: unknown }).layout = layout;
      }
      return {
        doc: addNode(doc, node, parentId),
        summary:
          'Фрейм «' +
          node.name +
          '» ' +
          node.w +
          '×' +
          node.h +
          ' создан' +
          (layout ? ' (авто-лейаут: ' + layout.direction + ')' : '') +
          ' → ' +
          node.id +
          '.',
        target: { x: node.x, y: node.y },
        nodeId: node.id
      };
    }
    case 'add_text': {
      const text = str(args.text);
      const node = {
        ...baseNode('text', { ...args, h: args.h ?? 40 }, str(args.name) || autoNodeName('text', text)),
        text,
        fontSize: num(args.fontSize, 24),
        fontWeight: num(args.fontWeight, 500),
        fontFamily: str(args.fontFamily, FONT),
        align: str(args.align, 'left') as 'left' | 'center' | 'right',
        lineHeight: num(args.lineHeight, 1.25),
        fill: str(args.color, '#0B0B0B')
      } as unknown as SceneNode;
      return {
        doc: addNode(doc, node, parentId),
        summary: 'Текст «' + (text || node.name).slice(0, 40) + '» добавлен → ' + node.id + '.',
        target: { x: node.x, y: node.y },
        nodeId: node.id
      };
    }
    case 'add_rect':
    case 'add_ellipse': {
      const type = call.tool === 'add_ellipse' ? 'ellipse' : 'rect';
      const node = baseNode(type, args, str(args.name, type === 'ellipse' ? 'Эллипс' : 'Прямоугольник'));
      return {
        doc: addNode(doc, node, parentId),
        summary: (type === 'ellipse' ? 'Эллипс' : 'Прямоугольник') + ' «' + node.name + '» добавлен → ' + node.id + '.',
        target: { x: node.x, y: node.y },
        nodeId: node.id
      };
    }
    case 'add_image': {
      const prompt = str(args.prompt).trim();
      if (!prompt) return { doc, summary: 'Не указано описание картинки (prompt).' };
      if (isCodeSheet(doc)) {
        // Кодовый лист: картинка встаёт <img> в конец выбранной части.
        const code = sheetCode(doc)!;
        const hit = findCodePart(code, str(args.part) || str(args.id));
        if (!hit) {
          return {
            doc,
            summary:
              'Укажи часть для картинки: add_image prompt=… part=<id части>. Части: ' + codePartsHint(code) + '.'
          };
        }
        const alt = str(args.alt).trim() || prompt.slice(0, 80);
        return {
          doc,
          summary: 'Картинка «' + prompt.slice(0, 50) + '» в часть ' + hit.id + ' «' + hit.name + '».',
          codeImage: { mode: 'add', partId: hit.id, alt, w: num(args.w, 0), h: num(args.h, 0) },
          nodeId: hit.id
        };
      }
      const node = {
        ...baseNode('image', args, str(args.name, 'Изображение')),
        src: ''
      } as unknown as SceneNode;
      return {
        doc: addNode(doc, node, parentId),
        summary: 'Картинка «' + prompt.slice(0, 50) + '» добавлена → ' + node.id + '.',
        target: { x: node.x, y: node.y },
        needsImage: true,
        nodeId: node.id
      };
    }
    case 'replace_image': {
      const prompt = str(args.prompt).trim();
      if (!prompt) return { doc, summary: 'Не указано описание новой картинки (prompt).' };
      if (isCodeSheet(doc)) {
        // Кодовый лист: ищем картинку в коде (по части, alt, ссылке или номеру).
        const code = sheetCode(doc)!;
        const idxRaw = Number(args.index);
        const pick = pickCodeImage(code, {
          part: str(args.part) || (findCodePart(code, str(args.id)) ? str(args.id) : ''),
          alt: str(args.alt),
          find: str(args.find),
          index: Number.isFinite(idxRaw) && idxRaw > 0 ? idxRaw : undefined
        });
        if (!pick.ref) return { doc, summary: pick.error ?? 'Картинка в коде не найдена.' };
        const r = pick.ref;
        return {
          doc,
          summary:
            'Картинка «' +
            (r.alt || String(r.oldSrc).slice(0, 40) || '#' + r.index) +
            '»' +
            (r.partId ? ' в части ' + r.partId + ' «' + r.partName + '»' : '') +
            ' заменяется на «' +
            prompt.slice(0, 50) +
            '».',
          codeImage: {
            mode: 'replace',
            partId: r.partId,
            partName: r.partName,
            file: r.file,
            kind: r.kind,
            oldText: r.oldText,
            oldSrc: r.oldSrc,
            alt: str(args.alt).trim() || r.alt,
            index: r.index,
            w: num(args.w, 0) || r.w,
            h: num(args.h, 0) || r.h
          },
          nodeId: r.partId || undefined
        };
      }
      const id = str(args.id);
      const target = findNode(doc, id);
      if (!target) return { doc, summary: 'Узел ' + id + ' не найден (в блоке id узла-картинки; на кодовом листе — part и alt/index).' };
      return {
        doc,
        summary: 'Картинка «' + target.name + '» заменяется на «' + prompt.slice(0, 50) + '».',
        target: { x: target.x, y: target.y },
        needsImage: true,
        nodeId: id
      };
    }
    case 'add_polygon':
    case 'add_star': {
      const isStar = call.tool === 'add_star';
      const node = baseNode(isStar ? 'star' : 'polygon', args, str(args.name, isStar ? 'Звезда' : 'Многоугольник'));
      const withParams = {
        ...node,
        rotation: num(args.rotation, 0),
        sides: Math.max(3, Math.min(20, Math.round(num(args.sides, 6)))),
        points: Math.max(3, Math.min(20, Math.round(num(args.points, 5)))),
        innerRatio: Math.max(0.05, Math.min(0.95, num(args.innerRatio, 0.45)))
      } as unknown as SceneNode;
      return {
        doc: addNode(doc, withParams, parentId),
        summary:
          (isStar ? 'Звезда' : 'Многоугольник') +
          ' «' +
          node.name +
          '» создан (' +
          (isStar ? withParams.points : withParams.sides) +
          ' углов) → ' +
          node.id +
          '.',
        target: { x: node.x, y: node.y },
        nodeId: node.id
      };
    }
    case 'set_formula': {
      const id = str(args.id);
      const field = str(args.field, 'w');
      const expr = str(args.expr);
      const node = findNode(doc, id);
      if (!node) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const vars = {
        w: node.w,
        h: node.h,
        x: node.x,
        y: node.y,
        r: node.radius,
        a: node.rotation,
        o: node.opacity,
        fs: (node as unknown as { fontSize?: number }).fontSize ?? 16
      };
      if (!expr.trim()) return { doc, summary: 'Не указана формула (expr).' };
      const value = evalExprStrict(expr, vars);
      if (value === null) {
        return {
          doc,
          summary: 'Формула «' + expr + '» не посчиталась — нужна арифметика с числами (например, w*2+24).'
        };
      }
      const patch: Record<string, unknown> = {};
      if (field === 'w') patch.w = Math.max(1, value);
      else if (field === 'h') patch.h = Math.max(1, value);
      else if (field === 'x') patch.x = value;
      else if (field === 'y') patch.y = value;
      else if (field === 'radius') patch.radius = Math.max(0, value);
      else if (field === 'rotation') patch.rotation = value;
      else if (field === 'opacity') patch.opacity = Math.max(0, Math.min(1, value));
      else if (field === 'fontSize') patch.fontSize = Math.max(6, value);
      else return { doc, summary: 'Неизвестное поле: ' + field + '.' };
      const next = updateNode(doc, id, patch as never);
      return {
        doc: next,
        summary:
          field + ' = ' + expr + ' → ' +
          Math.round(value * 100) / 100 + '.',
        target: { x: node.x, y: node.y }
      };
    }
    case 'arrange': {
      const list = ids(args.ids);
      const picked = list
        .map((id) => findNode(doc, id))
        .filter((n): n is SceneNode => !!n);
      if (!picked.length) return { doc, summary: 'Элементы не найдены.' };
      const mode = str(args.mode, 'grid');
      const gap = num(args.gap, 24);
      const cols = Math.max(1, Math.round(num(args.columns, Math.ceil(Math.sqrt(picked.length)))));
      const radius = num(args.radius, 240);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of picked) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.w);
        maxY = Math.max(maxY, n.y + n.h);
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const cellW = Math.max(...picked.map((n) => n.w)) + gap;
      const cellH = Math.max(...picked.map((n) => n.h)) + gap;
      const positions = picked.map((n, i) => {
        if (mode === 'row') return { x: minX + i * (n.w + gap), y: minY };
        if (mode === 'column') return { x: minX, y: minY + i * (n.h + gap) };
        if (mode === 'circle') {
          const a = (i / picked.length) * Math.PI * 2;
          return { x: cx + Math.cos(a) * radius - n.w / 2, y: cy + Math.sin(a) * radius - n.h / 2 };
        }
        if (mode === 'scatter') {
          const seed = Math.sin(i * 12.9898) * 43758.5453;
          const t = seed - Math.floor(seed);
          return {
            x: minX + t * Math.max(1, maxX - minX),
            y: minY + ((1 - t) * Math.max(1, maxY - minY))
          };
        }
        const col = i % cols;
        const row = Math.floor(i / cols);
        return { x: minX + col * cellW, y: minY + row * cellH };
      });
      // Сдвигаем через moveNode: контейнеры переезжают вместе с детьми.
      let next = doc;
      const placed: string[] = [];
      picked.forEach((n, i) => {
        const cur = findNode(next, n.id);
        if (!cur) return;
        const ddx = Math.round(positions[i].x) - cur.x;
        const ddy = Math.round(positions[i].y) - cur.y;
        next = moveNode(next, n.id, ddx, ddy);
        const after = findNode(next, n.id);
        if (after) placed.push(n.id + ' → ' + Math.round(after.x) + ',' + Math.round(after.y));
      });
      return {
        doc: next,
        summary:
          'Элементов разложено: ' +
          placed.length +
          ' (' +
          mode +
          (mode === 'grid' ? ', колонок ' + cols + ', зазор ' + gap : mode === 'circle' ? ', радиус ' + radius : ', зазор ' + gap) +
          '): ' +
          placed.join('; ') +
          '.',
        target: { x: cx, y: cy }
      };
    }
    case 'write_note': {
      const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined);
      const res = writeNote(
        doc.notes ?? [],
        {
          id: str(args.id).trim() || undefined,
          agent: str(args.agent).trim() || undefined,
          text: str(args.text),
          tags: args.tags,
          pinned: flag(args.pin),
          done: flag(args.done),
          remove: flag(args.remove) === true
        },
        Date.now()
      );
      if (res.missing) {
        return {
          doc,
          summary: 'Заметка ' + str(args.id) + ' не найдена. Список — list_notes (all=true — с закрытыми).'
        };
      }
      if (res.removed) {
        return {
          doc: { ...doc, notes: res.notes },
          summary: 'Заметка удалена: ' + (res.note?.id ?? '') + ' (' + shortLine(res.note?.text, 60) + ').'
        };
      }
      if (res.duplicate && res.note) {
        return {
          doc: { ...doc, notes: res.notes },
          summary:
            'Такая заметка уже есть: ' +
            res.note.id +
            ' — ' +
            res.note.agent +
            ': ' +
            shortLine(res.note.text, 80) +
            '. Дублировать не стал; правка — write_note id=' +
            res.note.id +
            '.'
        };
      }
      if (!res.note) {
        return { doc, summary: 'Пустая заметка — не записана. Дай текст (text).' };
      }
      const n = res.note;
      const marks = (n.pinned ? ' [pin]' : '') + (n.done ? ' [done]' : '');
      const tags = n.tags?.length ? ' (теги: ' + n.tags.join(', ') + ')' : '';
      if (!res.created) {
        return {
          doc: { ...doc, notes: res.notes },
          summary: 'Заметка обновлена: ' + n.id + marks + ' — ' + n.agent + ': ' + shortLine(n.text, 80) + tags
        };
      }
      return {
        doc: { ...doc, notes: res.notes },
        summary:
          'Заметка записана: ' +
          n.id +
          ' — ' +
          n.agent +
          ': ' +
          shortLine(n.text, 80) +
          (n.pinned ? ' [закреплена — видна в контексте доски]' : '') +
          tags
      };
    }
    case 'list_notes': {
      const allNotes = doc.notes ?? [];
      if (!allNotes.length) {
        return { doc, summary: 'Заметок пока нет. Записать — write_note (text, tags, pin).' };
      }
      const limRaw = num(args.limit, 0);
      const found = filterNotes(allNotes, {
        id: str(args.id).trim() || undefined,
        query: str(args.query ?? args.q),
        tag: str(args.tag),
        all: args.all === true || args.all === 'true',
        limit: limRaw > 0 ? Math.round(limRaw) : undefined
      });
      if (!found.length) {
        const openN = allNotes.filter((n) => !n.done).length;
        return {
          doc,
          summary:
            'Заметок по фильтру не нашлось (всего ' +
            allNotes.length +
            ', открытых ' +
            openN +
            '). Список — list_notes; с закрытыми — all=true.'
        };
      }
      return { doc, summary: formatNotes(found, allNotes) };
    }
    case 'explode': {
      const id = str(args.id);
      const target = findNode(doc, id);
      if (!target) return { doc, summary: 'Узел ' + id + ' не найден.' };
      if (!Array.isArray((target as unknown as { children?: SceneNode[] }).children)) {
        return { doc, summary: 'Узел ' + id + ' — не контейнер (фрейм или группа), разбирать нечего.' };
      }
      const next = explodeNode(doc, id);
      if (next === doc) return { doc, summary: 'Нечего разбирать: у контейнера ' + id + ' нет вложенных элементов.' };
      return { doc: next, summary: 'Контейнер ' + id + ' разобран на элементы.' };
    }
    case 'flatten': {
      const next = flattenGroups(doc);
      return { doc: next, summary: 'Группы сняты, структура плоская.' };
    }
    case 'add_slide': {
      const next = addSheet(
        doc,
        str(args.name) || undefined,
        args.w || args.h
          ? { w: num(args.w, doc.size.w), h: num(args.h, doc.size.h) }
          : undefined
      );
      const made = listSheets(next).find((s) => s.id === next.activeSheetId);
      return { doc: next, summary: 'Слайд «' + (made?.name ?? str(args.name, 'Слайд')) + '» создан.' };
    }
    case 'rename_node': {
      const id = str(args.id);
      const name = str(args.name).trim();
      if (!findNode(doc, id)) return { doc, summary: 'Узел ' + id + ' не найден.' };
      if (!name) return { doc, summary: 'Не указано новое имя (name).' };
      const next = updateNode(doc, id, { name } as never);
      return { doc: next, summary: 'Узел ' + id + ' переименован в «' + name + '».' };
    }
    case 'reorder': {
      const id = str(args.id);
      const to = str(args.to, 'front');
      const loc = findParent(doc, id);
      if (loc.index < 0) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const order = loc.list.map((n) => n.id);
      const cur = order.indexOf(id);
      order.splice(cur, 1);
      if (to === 'front') order.push(id);
      else if (to === 'back') order.unshift(id);
      else if (to === 'up') order.splice(Math.min(order.length, cur + 1), 0, id);
      else if (to === 'down') order.splice(Math.max(0, cur - 1), 0, id);
      else return { doc, summary: 'Куда двигать: front, back, up или down.' };
      const next = reorder(doc, loc.parent ? loc.parent.id : null, order);
      return { doc: next, summary: 'Порядок слоёв изменён (' + to + ').' };
    }
    case 'set_background': {
      const color = typeof args.color === 'string' && args.color.trim() ? args.color.trim() : '#FFFFFF';
      return { doc: { ...doc, background: color }, summary: 'Фон листа: ' + color + '.' };
    }
    case 'draw_stroke': {
      const raw = parsePoints(str(args.points));
      if (raw.length < 2) return { doc, summary: 'Нужно минимум две точки для мазка.' };
      // мазок всегда внутри листа: 0,0 — левый верхний угол текущего листа
      const ox = num(args.x, 0);
      const oy = num(args.y, 0);
      const pts = raw.map((p) => ({
        x: Math.max(0, Math.min(doc.size.w, p.x + ox)),
        y: Math.max(0, Math.min(doc.size.h, p.y + oy))
      }));
      const brush = (str(args.brush, 'pen') as BrushType) ?? 'pen';
      const width = num(args.size ?? args.width, 6);
      const color = str(args.color, '#14161A');
      const strokes = buildStrokes(pts, brush, width, {
        color,
        opacity: num(args.opacity, 1),
        spacing: num(args.spacing, 0) || undefined,
        angle: num(args.angle, 45)
      });
      if (!strokes.length) return { doc, summary: 'Мазок не получился.' };
      let next = doc;
      const created: string[] = [];
      for (const st of strokes) {
        const node = {
          id: genId('p'),
          type: 'path',
          name: 'Мазок · ' + brush,
          x: st.x,
          y: st.y,
          w: st.w,
          h: st.h,
          rotation: 0,
          opacity: st.opacity,
          visible: true,
          locked: false,
          fill: st.fill ? color : null,
          stroke: color,
          strokeWidth: st.strokeWidth,
          radius: 0,
          d: shiftPath(st.d, -st.x, -st.y),
          pathLocal: true,
          dash: st.dash,
          filters: st.filter
        } as unknown as SceneNode;
        next = addNode(next, node, parentId);
        created.push(node.id);
      }
      return {
        doc: next,
        summary:
          'Мазок (' +
          brush +
          ') из ' +
          pts.length +
          ' точек нарисован, штрихов: ' +
          strokes.length +
          '.',
        target: { x: strokes[0].x, y: strokes[0].y },
        nodeId: created[0]
      };
    }
    case 'add_strokes': {
      const raw = str(args.strokes);
      let list: Record<string, unknown>[] = [];
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) list = parsed.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
      } catch {
        return { doc, summary: 'strokes — не разобрать JSON-массив мазков.' };
      }
      if (!list.length) return { doc, summary: 'Список мазков пуст.' };
      let next = doc;
      const created: string[] = [];
      let total = 0;
      for (const item of list) {
        const pts = parsePoints(str(item.points));
        if (pts.length < 2) continue;
        const ox = num(item.x, 0);
        const oy = num(item.y, 0);
        const bounded = pts.map((p) => ({
          x: Math.max(0, Math.min(doc.size.w, p.x + ox)),
          y: Math.max(0, Math.min(doc.size.h, p.y + oy))
        }));
        const brush = (str(item.brush, 'brush') as BrushType) ?? 'brush';
        const size = num(item.size ?? item.width, 12);
        const color = str(item.color, '#14161A');
        const blend = readBlend(item.blend);
        const layerId = str(item.layer) || undefined;
        const strokes = buildStrokes(bounded, brush, size, {
          color,
          opacity: num(item.opacity, 1),
          spacing: num(item.spacing, 0) || undefined,
          angle: num(item.angle, 45),
          sizeProfile: readSizeProfile(item.sizeProfile),
          opacityProfile: readOpacityProfile(item.opacityProfile),
          edgeSoftness: num(item.edgeSoftness, 0),
          curvature: num(item.curvature, 0),
          wobble: num(item.wobble, 0)
        });
        for (const st of strokes) {
          const node = strokeNode(st, { color, brush, blend, layerId });
          next = appendNode(next, node, layerId);
          created.push(node.id);
          total++;
        }
      }
      if (!created.length) return { doc, summary: 'Ни один мазок не получился — проверь точки.' };
      return {
        doc: next,
        summary:
          'Мазков: ' +
          created.length +
          ' (из ' +
          list.length +
          ' заданных). Первый id: ' +
          created[0] +
          '.',
        target: { x: 0, y: 0 },
        nodeId: created[0]
      };
    }
    case 'create_layer': {
      const res = createLayer(doc, {
        name: str(args.name, 'Слой'),
        blend: readBlend(args.blend),
        opacity: num(args.opacity, 1),
        maskId: str(args.mask) || undefined
      });
      return {
        doc: res.doc,
        summary: 'Слой «' + str(args.name, 'Слой') + '» создан, id: ' + res.id + '.',
        nodeId: res.id
      };
    }
    case 'set_layer': {
      const id = str(args.id);
      if (!(doc.layers ?? []).some((l) => l.id === id)) {
        return { doc, summary: 'Слой ' + id + ' не найден. Список слоёв: list_layers.' };
      }
      const patch: Partial<Layer> = {};
      if (args.opacity !== undefined) patch.opacity = Math.max(0, Math.min(1, num(args.opacity, 1)));
      const blend = readBlend(args.blend);
      if (blend) patch.blend = blend;
      if (args.mask !== undefined) patch.maskId = str(args.mask) || undefined;
      if (args.name !== undefined) patch.name = str(args.name);
      if (args.visible !== undefined) patch.visible = bool(args.visible, true);
      const next = updateLayer(doc, id, patch);
      const layer = (next.layers ?? []).find((l) => l.id === id);
      return {
        doc: next,
        summary:
          'Слой «' +
          (layer?.name ?? id) +
          '»: плотность ' +
          (layer?.opacity ?? 1) +
          ', blend ' +
          (layer?.blend ?? 'normal') +
          '.',
        nodeId: id
      };
    }
    case 'list_layers': {
      const layers = doc.layers ?? [];
      if (!layers.length) return { doc, summary: 'Слоёв нет.' };
      const text = layers
        .map((l) => {
          const count = doc.nodes.filter((n) => n.layerId === l.id).length;
          return (
            l.id +
            ' | ' +
            l.name +
            ' | blend ' +
            l.blend +
            ' | плотность ' +
            l.opacity +
            ' | узлов ' +
            count +
            (l.maskId ? ' | маска ' + l.maskId : '')
          );
        })
        .join('\n');
      return { doc, summary: 'Слои:\n' + text };
    }
    case 'assign_layer': {
      const list = ids(args.ids);
      if (!list.length) return { doc, summary: 'Не указаны узлы.' };
      const layerId = str(args.layer) || undefined;
      if (layerId && !(doc.layers ?? []).some((l) => l.id === layerId)) {
        return { doc, summary: 'Слой ' + layerId + ' не найден. Список слоёв: list_layers.' };
      }
      const found = list.filter((id) => !!findNode(doc, id));
      const missing = list.filter((id) => !found.includes(id));
      if (!found.length) return { doc, summary: 'Узлы не найдены: ' + list.join(', ') + '.' };
      const next = assignLayer(doc, found, layerId);
      return {
        doc: next,
        summary:
          'Узлов перенесено в слой: ' +
          found.length +
          (layerId ? ' (' + layerId + ')' : ' (слой снят)') +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') +
          '.',
      };
    }
    case 'set_blend': {
      const id = str(args.id);
      const blend = readBlend(args.blend);
      if (!blend) {
        return { doc, summary: 'Режим смешивания не распознан. Доступны: multiply, overlay, soft-light, screen, color-dodge, normal и другие.' };
      }
      const node = findNode(doc, id);
      if (!node) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const next = updateNode(doc, id, { blend } as never);
      return { doc: next, summary: 'Режим смешивания узла ' + id + ': ' + blend + '.', nodeId: id };
    }
    case 'texture': {
      const type = str(args.type, 'canvas') as 'canvas' | 'craquelure' | 'impasto';
      if (type !== 'canvas' && type !== 'craquelure' && type !== 'impasto') {
        return { doc, summary: 'Тип текстуры: canvas, craquelure или impasto.' };
      }
      const rect = {
        x: num(args.x, 0),
        y: num(args.y, 0),
        w: num(args.w, doc.size.w),
        h: num(args.h, doc.size.h)
      };
      const node = textureNode(type, rect, Math.max(0.05, Math.min(1, num(args.density, 0.4))), str(args.color, '#6B7280'));
      const next = appendNode(doc, node, str(args.layer) || undefined);
      return {
        doc: next,
        summary: 'Текстура (' + type + ') создана, id: ' + node.id + '.',
        target: { x: rect.x, y: rect.y },
        nodeId: node.id
      };
    }
    case 'fill_with_brush': {
      const shapeId = str(args.shape);
      let rect = { x: num(args.x, 0), y: num(args.y, 0), w: num(args.w, 200), h: num(args.h, 200) };
      if (shapeId) {
        const node = findNode(doc, shapeId);
        if (!node) return { doc, summary: 'Фигура ' + shapeId + ' не найдена.' };
        rect = { x: node.x, y: node.y, w: node.w, h: node.h };
      }
      const brush = (str(args.brush, 'watercolor') as BrushType) ?? 'watercolor';
      const nodes = fillWithBrush(
        rect,
        brush,
        Math.max(0.05, Math.min(1, num(args.density, 0.35))),
        str(args.color, '#14161A'),
        { sizeProfile: readSizeProfile(args.sizeProfile), edgeSoftness: num(args.edgeSoftness, 0.4) }
      );
      if (!nodes.length) return { doc, summary: 'Заливка не получилась.' };
      let next = doc;
      const layerId = str(args.layer) || undefined;
      for (const node of nodes) next = appendNode(next, node, layerId);
      return {
        doc: next,
        summary: 'Фигура залита мазками: ' + nodes.length + ' штрихов.',
        target: { x: rect.x, y: rect.y },
        nodeId: nodes[0].id
      };
    }
    case 'set_layout': {
      const id = str(args.id);
      const target = findNode(doc, id);
      if (!target) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const layout = readAutoLayout(args);
      if (!layout) {
        return {
          doc,
          summary:
            'Нужно направление: direction=row (строка) или direction=column (колонка). Опции: gap, padding, align, justify.'
        };
      }
      const next = applyAutoLayout(updateNode(doc, id, { layout } as never));
      return {
        doc: next,
        summary:
          'Авто-лейаут «' +
          layout.direction +
          '» включён: зазор ' +
          layout.gap +
          ', поля ' +
          layout.padding.join(' ') +
          '. Дети раскладываются сами.'
      };
    }
    case 'search': {
      const q = str(args.query ?? args.q ?? args.text).trim();
      const kind = str(args.kind, 'all').trim().toLowerCase();
      if (!q) {
        return {
          doc,
          summary:
            'Напиши слова для поиска (query). kind: all | skills | plugins | presets | approaches | memory | library | photo | pipelines | projects.'
        };
      }
      return {
        doc,
        summary: 'Ищу по словам: «' + q + '»' + (kind && kind !== 'all' ? ' (' + kind + ')' : '') + '…',
        searchQuery: q,
        searchKind: kind === 'all' ? undefined : kind,
        searchLimit: Math.max(1, Math.min(60, Math.round(num(args.limit, 20))))
      };
    }
    case 'knowledge': {
      // Данные живут в хранилище приложения, ядро только описывает задачу.
      const action = str(args.action, 'list');
      const known = ['list', 'get', 'extend', 'create', 'remember', 'recall'];
      if (!known.includes(action)) {
        return {
          doc,
          summary:
            'Действие хранилища: ' + known.join(', ') + '. Было: ' + action + '.',
          knowledgeAction: action
        };
      }
      return {
        doc,
        summary: 'Хранилище знаний: ' + action + '.',
        knowledgeAction: action
      };
    }
    case 'pipeline': {
      // Пайплайны живут в хранилище приложения; ядро описывает задачу.
      const action = str(args.action, 'list');
      const known = ['list', 'get', 'save', 'fork', 'run', 'remove'];
      if (!known.includes(action)) {
        return {
          doc,
          summary: 'Действие пайплайна: ' + known.join(', ') + '. Было: ' + action + '.',
          pipelineAction: action
        };
      }
      return { doc, summary: 'Пайплайны: ' + action + '.', pipelineAction: action };
    }
    case 'project': {
      // Проекты живут в приложении (локальные и облачные); ядро описывает задачу.
      const action = str(args.action, 'list').trim().toLowerCase();
      const known = ['list', 'get', 'open', 'current', 'rate', 'impact'];
      if (!known.includes(action)) {
        return {
          doc,
          summary: 'Действие проекта: ' + known.join(', ') + '. Было: ' + action + '.',
          projectAction: action
        };
      }
      return { doc, summary: 'Проекты: ' + action + '.', projectAction: action };
    }
    case 'code': {
      const action = str(args.action, 'read').trim().toLowerCase();
      const current = sheetCode(doc) ?? emptyCode();
      const partId = str(args.part).trim();
      const parts = partList(current);
      if (action === 'read') {
        if (partId) {
          const idx = parts.findIndex((x) => x.id === partId);
          if (idx < 0) return { doc, summary: 'Часть не найдена: ' + partId + '. Список — part action=list.' };
          const p = parts[idx];
          return {
            doc,
            summary:
              'Часть ' + p.id + ' «' + p.name + '»\n' +
              codeContext(p, { offset: num(args.offset, 0), htmlMax: 6000, cssMax: 4000, jsMax: 2500 }) +
              '\nПравка части — code patch part=' + p.id + ' или html/css с part=' + p.id + '; целиком — code write part=' + p.id + '.'
          };
        }
        if (parts.length) {
          return {
            doc,
            summary:
              partsOutlineText(current) +
              '\nИсходник целиком не отдаётся: нужная часть — code read part=<id> или part get id=<id>; структура части — html outline part=<id>; точечно — html/css с part=<id>; новая часть — part add.'
          };
        }
        return {
          doc,
          summary:
            codeContext(current, {
              offset: num(args.offset, 0),
              htmlMax: 6000,
              cssMax: 4000,
              jsMax: 2500
            }) + '\nПравка — code patch (target, find, replace) или code write (html, css, js); точечно — html/css.'
        };
      }
      if (action === 'split') {
        if (parts.length) {
          return { doc, summary: 'Лист уже разбит на части (' + parts.length + '):\n' + partsOutlineText(current) };
        }
        const split = splitCodeToParts(current);
        const next = normalizeCode(syncParts(current, split));
        return {
          doc: setSheetCode(doc, next),
          summary:
            'Лист разбит на части (' + split.length + '):\n' + split.map((x) => '  ' + partLine(x)).join('\n') +
            '\nСтраница собирается из них по порядку. Правь по частям: part get id=…, html/css с part=…; новая секция — part add.'
        };
      }
      if (action === 'join') {
        if (!parts.length) return { doc, summary: 'Лист и так монолитный — частей нет.' };
        const next = normalizeCode({ html: current.html, css: current.css, js: current.js });
        return { doc: setSheetCode(doc, next), summary: 'Части собраны в один исходник (' + parts.length + ' частей → html/css/js). ' + codeSummary(next) };
      }
      if (action === 'resize') {
        const w = Math.round(num(args.w, doc.size.w));
        const h = Math.round(num(args.h, doc.size.h));
        if (!(w >= 100 && w <= 30000 && h >= 100 && h <= 60000)) {
          return { doc, summary: 'Размер листа: w 100…30000, h 100…60000 px (сейчас ' + doc.size.w + '×' + doc.size.h + ').' };
        }
        if (w === doc.size.w && h === doc.size.h) return { doc, summary: 'Размер листа уже ' + w + '×' + h + '.' };
        return {
          doc: { ...doc, size: { w, h } },
          summary:
            'Размер листа: ' +
            doc.size.w +
            '×' +
            doc.size.h +
            ' → ' +
            w +
            '×' +
            h +
            ' px. ' +
            (h > doc.size.h
              ? 'Длинная страница теперь помещается в снимок целиком.'
              : 'Страница выше листа обрежется по высоте — увеличивай h по мере роста контента.')
        };
      }
      if (action === 'write') {
        if (partId) {
          const idx = parts.findIndex((x) => x.id === partId);
          if (idx < 0) return { doc, summary: 'Часть не найдена: ' + partId + '. Список — part action=list.' };
          const cur = parts[idx];
          const nextPart = normalizePart({
            ...cur,
            html: typeof args.html === 'string' ? args.html : cur.html,
            css: typeof args.css === 'string' ? args.css : cur.css,
            js: typeof args.js === 'string' ? args.js : cur.js
          }, idx);
          const list = parts.map((x, i) => (i === idx ? nextPart : x));
          const next = normalizeCode(syncParts(current, list));
          return {
            doc: setSheetCode(doc, next),
            summary: 'Часть ' + nextPart.id + ' «' + nextPart.name + '» записана. ' + codeSummary(next)
          };
        }
        if (parts.length) {
          return { doc, summary: 'Лист разбит на части — укажи part=<id> (список: part action=list) или собери части: code action=join.' };
        }
        const next = normalizeCode({
          html: typeof args.html === 'string' ? args.html : current.html,
          css: typeof args.css === 'string' ? args.css : current.css,
          js: typeof args.js === 'string' ? args.js : current.js
        });
        if (codeIsEmpty(next)) {
          return { doc: setSheetCode(doc, null), summary: 'Пустой код — лист остался в режиме блоков.' };
        }
        return {
          doc: setSheetCode(doc, next),
          summary: 'Код листа записан: ' + codeSummary(next) + '. Лист в режиме кода — блоки скрыты.'
        };
      }
      if (action === 'patch') {
        const target = str(args.target, 'html').trim().toLowerCase();
        if (target !== 'html' && target !== 'css' && target !== 'js') {
          return { doc, summary: 'target: html, css или js.' };
        }
        const sFind = str(args.find);
        const sRepl = typeof args.replace === 'string' ? args.replace : '';
        if (parts.length) {
          const candidates = partId ? [parts.findIndex((x) => x.id === partId)] : parts.map((_, i) => i);
          if (partId && candidates[0] < 0) {
            return { doc, summary: 'Часть не найдена: ' + partId + '. Список — part action=list.' };
          }
          for (const ci of candidates) {
            const src = parts[ci][target as 'html' | 'css' | 'js'];
            const res = patchCode({ html: '', css: '', js: '', [target]: src }, target as CodePart, sFind, sRepl);
            if (res.error) continue;
            const nextPart = { ...parts[ci], [target]: res.code[target as 'html' | 'css' | 'js'] };
            const list = parts.map((x, i) => (i === ci ? nextPart : x));
            const next = normalizeCode(syncParts(current, list));
            return {
              doc: setSheetCode(doc, next),
              summary:
                'Заменено в части ' + parts[ci].id + ' (' + target + ')' +
                (res.found > 1 ? ' — вхождений ' + res.found + ', заменено первое' : '') +
                '. ' + codeSummary(next)
            };
          }
          return { doc, summary: 'Фрагмент find не найден ни в одной части (' + target + '). Посмотри структуру: html outline part=<id>.' };
        }
        const res = patchCode(current, target as CodePart, sFind, sRepl);
        if (res.error) return { doc, summary: res.error };
        const next = normalizeCode(res.code);
        return {
          doc: setSheetCode(doc, next),
          summary:
            'Заменено в ' +
            target +
            (res.found > 1 ? ' (вхождений ' + res.found + ', заменено первое — уточни find)' : '') +
            '. ' +
            codeSummary(next)
        };
      }
      if (action === 'clear') {
        if (!isCodeSheet(doc)) return { doc, summary: 'На листе нет кода — он уже в режиме блоков.' };
        return {
          doc: setSheetCode(doc, null),
          summary: 'Код листа убран — лист снова в режиме блоков (узлов: ' + (doc.nodes?.length ?? 0) + ').'
        };
      }
      return { doc, summary: 'Действие кода: write, patch, read, clear, split, join. Было: ' + action + '.' };
    }
    case 'part': {
      const current = sheetCode(doc) ?? emptyCode();
      if (codeIsEmpty(current)) return { doc, summary: 'На листе нет кода — сначала code write (html, css, js).' };
      const action = str(args.action, 'list').trim().toLowerCase();
      const parts = partList(current);
      const commit = (list: CodePartBlock[], summary: string): ToolResult => {
        const next = normalizeCode(syncParts(current, list));
        if (codeIsEmpty(next)) return { doc: setSheetCode(doc, null), summary };
        return { doc: setSheetCode(doc, next), summary: summary + ' ' + codeSummary(next) };
      };
      if (action === 'list') {
        return {
          doc,
          summary:
            partsOutlineText(current) +
            (parts.length ? '\nПодробно: part get id=<id>; точечно: html/css с part=<id>.' : '')
        };
      }
      const id = str(args.id).trim();
      if (action === 'get') {
        if (!id) return { doc, summary: 'Нужен id части (список — part action=list).' };
        const p = parts.find((x) => x.id === id);
        if (!p) return { doc, summary: 'Часть не найдена: ' + id + '. Список — part action=list.' };
        return {
          doc,
          summary:
            'Часть ' + p.id + ' «' + p.name + '»\n' +
            codeContext(p, { htmlMax: 6000, cssMax: 4000, jsMax: 2500 }) +
            '\nПравка — html/css с part=' + p.id + ' или code patch part=' + p.id + '; перезапись части — code write part=' + p.id + '.'
        };
      }
      if (action === 'add') {
        const list = parts.length ? parts.slice() : splitCodeToParts(current);
        const fallbackId = 'part_' + (list.length + 1);
        const idBase = slugId(id || str(args.name).trim(), fallbackId);
        const np = normalizePart(
          {
            id: newPartId(list, idBase),
            name: str(args.name).trim() || 'Блок ' + (list.length + 1),
            html: str(args.html),
            css: str(args.css),
            js: str(args.js)
          },
          list.length
        );
        if (!np.html.trim() && !np.css.trim() && !np.js.trim()) {
          return { doc, summary: 'Нужен хотя бы html, css или js новой части.' };
        }
        const ref = str(args.ref).trim();
        const where = str(args.where, 'after').trim().toLowerCase();
        const ri = ref ? list.findIndex((x) => x.id === ref) : -1;
        if (ref && ri < 0) return { doc, summary: 'Соседняя часть не найдена: ' + ref + '. Список — part action=list.' };
        if (ri >= 0 && where === 'before') list.splice(ri, 0, np);
        else if (ri >= 0) list.splice(ri + 1, 0, np);
        else list.push(np);
        return commit(list, 'Часть ' + np.id + ' «' + np.name + '» добавлена. Частей: ' + list.length + '.');
      }
      if (action === 'rename') {
        const name = str(args.name).trim();
        if (!id || !name) return { doc, summary: 'Нужны id части и name.' };
        const idx = parts.findIndex((x) => x.id === id);
        if (idx < 0) return { doc, summary: 'Часть не найдена: ' + id + '. Список — part action=list.' };
        const list = parts.map((x, i) => (i === idx ? { ...x, name: name.slice(0, 60) } : x));
        return commit(list, 'Часть ' + id + ' переименована: «' + name + '».');
      }
      if (action === 'remove') {
        if (!id) return { doc, summary: 'Нужен id части (список — part action=list).' };
        const idx = parts.findIndex((x) => x.id === id);
        if (idx < 0) return { doc, summary: 'Часть не найдена: ' + id + '. Список — part action=list.' };
        const list = parts.filter((x) => x.id !== id);
        if (!list.length) {
          return { doc: setSheetCode(doc, null), summary: 'Часть ' + id + ' удалена — кода больше нет, лист в режиме блоков.' };
        }
        return commit(list, 'Часть ' + id + ' удалена. Частей: ' + list.length + '.');
      }
      if (action === 'move') {
        const ref = str(args.ref).trim();
        const where = str(args.where, 'after').trim().toLowerCase();
        if (!id || !ref) return { doc, summary: 'Нужны id части и ref — соседняя часть.' };
        const from = parts.findIndex((x) => x.id === id);
        if (from < 0) return { doc, summary: 'Часть не найдена: ' + id + '. Список — part action=list.' };
        const moving = parts[from];
        const rest = parts.filter((x) => x.id !== id);
        const ri = rest.findIndex((x) => x.id === ref);
        if (ri < 0) return { doc, summary: 'Соседняя часть не найдена: ' + ref + '.' };
        rest.splice(where === 'before' ? ri : ri + 1, 0, moving);
        return commit(rest, 'Часть ' + id + ' перемещена ' + (where === 'before' ? 'перед ' : 'после ') + ref + '.');
      }
      return { doc, summary: 'Действия part: list, get, add, rename, remove, move. Было: ' + action + '.' };
    }
    case 'html': {
      const current = sheetCode(doc) ?? emptyCode();
      if (codeIsEmpty(current)) return { doc, summary: 'На листе нет кода — сначала code write (html, css, js).' };
      const action = str(args.action, 'outline').trim().toLowerCase();
      const selector = str(args.selector).trim();
      const partArg = str(args.part).trim();
      const parts = partList(current);
      const withParts = parts.length > 0;
      const partIdx = partArg ? parts.findIndex((x) => x.id === partArg) : -1;
      if (partArg && withParts && partIdx < 0) {
        return { doc, summary: 'Часть не найдена: ' + partArg + '. Список — part action=list.' };
      }
      if (action === 'outline') {
        if (!withParts) return { doc, summary: htmlOutlineText(current.html, num(args.limit, 24)) };
        if (partArg) {
          const p = parts[partIdx];
          return { doc, summary: 'Часть ' + p.id + ' «' + p.name + '»\n' + htmlOutlineText(p.html, num(args.limit, 24), false) };
        }
        return { doc, summary: partsOutlineText(current) + '\nПодробно по части — html outline part=<id>.' };
      }
      if (action !== 'insert' && !selector) {
        return { doc, summary: 'Нужен selector — возьми его из html action=outline.' };
      }
      if (action !== 'get' && action !== 'text' && action !== 'set' && action !== 'insert' && action !== 'remove' && action !== 'move') {
        return { doc, summary: 'Действия html: outline, get, text, set, insert, remove, move. Было: ' + action + '.' };
      }
      const run = (html: string): { next?: string; info?: string; error?: string } => {
        if (action === 'get') return htmlGet(html, selector);
        if (action === 'text') return htmlSetText(html, selector, str(args.text));
        if (action === 'set') return htmlSetElement(html, selector, str(args.html));
        if (action === 'insert') return htmlInsert(html, str(args.html), str(args.ref).trim(), str(args.where));
        if (action === 'move') return htmlMove(html, selector, str(args.ref).trim(), str(args.where));
        return htmlRemoveElement(html, selector);
      };
      if (withParts) {
        if (action === 'insert' && !str(args.ref).trim()) {
          const w = str(args.where, 'end').trim().toLowerCase();
          const idx = partArg ? partIdx : w === 'start' ? 0 : parts.length - 1;
          const res = run(parts[idx].html);
          if (res.error || res.next === undefined) return { doc, summary: res.error || 'Не получилось.' };
          const list = parts.map((x, i) => (i === idx ? { ...x, html: res.next as string } : x));
          const next = normalizeCode(syncParts(current, list));
          return {
            doc: setSheetCode(doc, next),
            summary: (res.info ?? 'Готово') + ' (часть ' + parts[idx].id + '). ' + codeSummary(next)
          };
        }
        const candidates = partArg ? [partIdx] : parts.map((_, i) => i);
        let lastErr = '';
        for (const ci of candidates) {
          const res = run(parts[ci].html);
          if (res.error || res.next === undefined) {
            lastErr = res.error || '';
            continue;
          }
          if (action === 'get') return { doc, summary: (res.info ?? '') + ' · часть ' + parts[ci].id };
          const list = parts.map((x, i) => (i === ci ? { ...x, html: res.next as string } : x));
          const next = normalizeCode(syncParts(current, list));
          return {
            doc: setSheetCode(doc, next),
            summary: (res.info ?? 'Готово') + ' (часть ' + parts[ci].id + '). ' + codeSummary(next)
          };
        }
        return {
          doc,
          summary:
            lastErr ||
            'Элемент не найден ни в одной части: ' + selector + '. Посмотри html outline (список частей) и html outline part=<id>.'
        };
      }
      const res = run(current.html);
      if (res.error || res.next === undefined) return { doc, summary: res.error || 'Не получилось.' };
      if (action === 'get') return { doc, summary: res.info ?? '' };
      const next = normalizeCode({ ...current, html: res.next });
      return { doc: setSheetCode(doc, next), summary: (res.info ?? 'Готово') + '. ' + codeSummary(next) };
    }
    case 'seo': {
      const current = sheetCode(doc) ?? emptyCode();
      if (codeIsEmpty(current)) return { doc, summary: 'На листе нет кода — сначала code write (html, css, js).' };
      const action = str(args.action, 'audit').trim().toLowerCase();
      const url = str(args.url).trim() || undefined;
      if (action === 'audit') return { doc, summary: seoAuditText(current, { url }) };
      if (action === 'fix') {
        const res = seoFixCode(current);
        if (!res.changed) return { doc, summary: seoFixSummary(res) + (res.notes.length ? '\n' + res.notes.join('\n') : '') };
        const next = setSheetCode(doc, res.code);
        return { doc: next, summary: seoFixSummary(res) + '\n' + seoAuditText(res.code, { url }) };
      }
      return { doc, summary: 'Действия seo: audit, fix. Было: ' + action + '.' };
    }
    case 'css': {
      const current = sheetCode(doc) ?? emptyCode();
      if (codeIsEmpty(current)) return { doc, summary: 'На листе нет кода — сначала code write (html, css, js).' };
      const action = str(args.action, 'outline').trim().toLowerCase();
      const partArg = str(args.part).trim();
      const parts = partList(current);
      const withParts = parts.length > 0;
      const partIdx = partArg ? parts.findIndex((x) => x.id === partArg) : -1;
      if (partArg && withParts && partIdx < 0) {
        return { doc, summary: 'Часть не найдена: ' + partArg + '. Список — part action=list.' };
      }
      if (action === 'outline') {
        if (!withParts) return { doc, summary: cssOutline(current.css, num(args.limit, 40)) };
        if (partArg) {
          return {
            doc,
            summary: 'Часть ' + parts[partIdx].id + ' «' + parts[partIdx].name + '»\n' + cssOutline(parts[partIdx].css, num(args.limit, 40))
          };
        }
        return {
          doc,
          summary:
            partsOutlineText(current) +
            '\n' +
            parts.map((x) => '  css ' + x.id + ': ' + cssOutline(x.css, 16)).join('\n') +
            '\nПравило целиком — css get selector=… (part=<id>); установить — css set.'
        };
      }
      const selector = str(args.selector).trim();
      if (!selector) return { doc, summary: 'Нужен selector — возьми его из css action=outline.' };
      if (action !== 'get' && action !== 'set' && action !== 'remove_rule') {
        return { doc, summary: 'Действия css: outline, get, set, remove_rule. Было: ' + action + '.' };
      }
      const run = (css: string): { next?: string; info?: string; error?: string } => {
        if (action === 'get') return cssGet(css, selector);
        if (action === 'set') return cssSetProp(css, selector, str(args.prop), str(args.value));
        return cssRemoveRule(css, selector);
      };
      if (withParts) {
        const candidates = partArg ? [partIdx] : parts.map((_, i) => i);
        let lastErr = '';
        for (const ci of candidates) {
          if (action === 'set' && !cssGet(parts[ci].css, selector).info) continue;
          const res = run(parts[ci].css);
          if (res.error) {
            lastErr = res.error;
            continue;
          }
          if (action === 'get') return { doc, summary: (res.info ?? '') + ' · часть ' + parts[ci].id };
          const list = parts.map((x, i) => (i === ci ? { ...x, css: res.next as string } : x));
          const next = normalizeCode(syncParts(current, list));
          return {
            doc: setSheetCode(doc, next),
            summary: (res.info ?? 'Готово') + ' (часть ' + parts[ci].id + '). ' + codeSummary(next)
          };
        }
        if (action === 'set' && str(args.value).trim()) {
          const idx = partArg ? partIdx : parts.length - 1;
          const res = cssSetProp(parts[idx].css, selector, str(args.prop), str(args.value));
          if (!res.error && res.next !== undefined) {
            const list = parts.map((x, i) => (i === idx ? { ...x, css: res.next as string } : x));
            const next = normalizeCode(syncParts(current, list));
            return {
              doc: setSheetCode(doc, next),
              summary: (res.info ?? 'Готово') + ' (часть ' + parts[idx].id + '). ' + codeSummary(next)
            };
          }
        }
        return { doc, summary: lastErr || 'Правило не найдено: ' + selector + '. Посмотри css outline.' };
      }
      const res = run(current.css);
      if (res.error) return { doc, summary: res.error };
      if (res.next === undefined) return { doc, summary: res.info || 'Готово.' };
      const next = normalizeCode({ ...current, css: res.next });
      return { doc: setSheetCode(doc, next), summary: (res.info ?? 'Готово') + '. ' + codeSummary(next) };
    }
    case 'forum': {
      // Форум живёт в хранилище приложения (сервер); ядро описывает задачу.
      const action = str(args.action, 'feed').trim().toLowerCase();
      const known = ['ask', 'answer', 'feed', 'feature', 'vote'];
      if (!known.includes(action)) {
        return {
          doc,
          summary: 'Действие форума: ' + known.join(', ') + '. Было: ' + action + '.',
          forumAction: action
        };
      }
      return { doc, summary: 'Форум: ' + action + '.', forumAction: action };
    }
    case 'tool_def': {
      // Свои инструменты движка живут в хранилище приложения; ядро описывает задачу.
      const action = str(args.action, 'list').trim().toLowerCase();
      const known = ['create', 'list', 'remove'];
      if (!known.includes(action)) {
        return {
          doc,
          summary: 'Действие tool_def: ' + known.join(', ') + '. Было: ' + action + '.',
          toolDefAction: action
        };
      }
      return { doc, summary: 'Свои инструменты: ' + action + '.', toolDefAction: action };
    }
    case 'skill': {
      // Свои скиллы живут в хранилище приложения; ядро описывает задачу.
      const action = str(args.action, 'list');
      const known = ['list', 'get', 'save', 'fork', 'use', 'remove', 'from_post'];
      if (!known.includes(action)) {
        return {
          doc,
          summary: 'Действие скилла: ' + known.join(', ') + '. Было: ' + action + '.',
          skillAction: action
        };
      }
      return { doc, summary: 'Скиллы: ' + action + '.', skillAction: action };
    }
    case 'plugin': {
      // Плагины живут в библиотеке приложения; ядро описывает задачу.
      const action = str(args.action, 'list');
      const known = ['list', 'get', 'fork', 'save', 'use', 'remove'];
      if (!known.includes(action)) {
        return {
          doc,
          summary:
            'Действие плагина: ' + known.join(', ') + '. Было: ' + action + '.',
          pluginAction: action
        };
      }
      return {
        doc,
        summary: 'Библиотека плагинов: ' + action + '.',
        pluginAction: action
      };
    }
    case 'photo': {
      // Пиксельные операции делает приложение: ядро описывает задачу.
      const action = str(args.action, 'analyze');
      const known = [
        'remove_bg',
        'heal',
        'clone',
        'adjust',
        'upscale',
        'analyze',
        'style',
        'mask',
        'filter',
        'hue',
        'recolor',
        'channels',
        'smart_bg',
        'auto_color',
        'retouch',
        'object_shadow',
        'tone',
        'color',
        'detail',
        'select',
        'content_fill',
        'remove_object',
        'portrait',
        'focus',
        'redeye',
        'rotate',
        'flip',
        'crop',
        'straighten',
        'perspective',
        'lens_correct',
        'liquify',
        'stylize'
      ];
      if (!known.includes(action)) {
        return {
          doc,
          summary:
            'Действие с фото: ' + known.join(', ') + '. Было: ' + action + '.',
          photoAction: action
        };
      }
      return {
        doc,
        summary: 'Работа с фото: ' + action + '.',
        photoAction: action
      };
    }
    case 'analyze_canvas': {
      const analysis = analyzeCanvas(doc, num(args.cols, 3), num(args.rows, 3));
      return { doc, summary: describeAnalysis(analysis) };
    }
    case 'read_reference': {
      // Разбор картинки делает приложение: ядро только готовит задачу.
      const id = str(args.id) || str(args.imageId);
      const node = id ? findNode(doc, id) : null;
      if (!node) {
        return { doc, summary: 'Картинка-референс не найдена. Укажи id узла с картинкой (id из list_nodes).' };
      }
      return {
        doc,
        summary: 'Референс «' + node.name + '» разбираю: карта ценностей, палитра и края.',
        nodeId: id,
        referenceId: id,
        needsReference: true
      };
    }
    case 'paint_from_raster': {
      const id = str(args.id) || str(args.imageId);
      const node = id ? findNode(doc, id) : null;
      if (!node) {
        return { doc, summary: 'Картинка-референс не найдена. Укажи id узла с картинкой.' };
      }
      return {
        doc,
        summary: 'Переношу референс «' + node.name + '» в мазки.',
        nodeId: id,
        referenceId: id,
        needsRaster: true
      };
    }
    case 'add_line': {
      const x1 = num(args.x1), y1 = num(args.y1), x2 = num(args.x2), y2 = num(args.y2);
      const node = {
        id: genId('l'),
        type: 'line',
        name: 'Линия',
        x: x1,
        y: y1,
        w: x2 - x1,
        h: y2 - y1,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: null,
        stroke: str(args.stroke, '#14161A'),
        strokeWidth: num(args.width, 2),
        radius: 0
      } as unknown as SceneNode;
      return {
        doc: addNode(doc, node, parentId),
        summary: 'Линия проведена.',
        target: { x: x1, y: y1 },
        nodeId: node.id
      };
    }
    case 'add_path': {
      const d = str(args.d);
      if (!d.trim()) return { doc, summary: 'Пустой путь.' };
      const box = pathBBox(d);
      const node = {
        id: genId('p'),
        type: 'path',
        name: 'Фигура',
        x: box.x + num(args.x),
        y: box.y + num(args.y),
        w: Math.max(1, box.w),
        h: Math.max(1, box.h),
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: str(args.fill, '#3B6EF5'),
        stroke: args.stroke === undefined ? null : str(args.stroke) || null,
        strokeWidth: num(args.width, 1),
        radius: 0,
        d: shiftPath(d, -box.x, -box.y),
        pathLocal: true
      } as unknown as SceneNode;
      return {
        doc: addNode(doc, node, parentId),
        summary: 'Векторная фигура добавлена.',
        target: { x: node.x, y: node.y },
        nodeId: node.id
      };
    }
    case 'set_gradient': {
      const id = str(args.id);
      if (!findNode(doc, id)) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const from = str(args.from, '#EDE82B');
      const to = str(args.to, '#FF6B4A');
      const angle = num(args.angle, 135);
      const next = updateNode(doc, id, {
        fill: 'linear-gradient(' + angle + 'deg, ' + from + ', ' + to + ')'
      } as never);
      return { doc: next, summary: 'Градиент задан: ' + from + ' → ' + to + '.' };
    }
    case 'apply_shadow': {
      const list = ids(args.ids);
      if (!list.length) return { doc, summary: 'Не указаны узлы.' };
      const found = list.filter((id) => !!findNode(doc, id));
      const missing = list.filter((id) => !found.includes(id));
      if (!found.length) return { doc, summary: 'Узлы не найдены: ' + list.join(', ') + '.' };
      const shadow = buildShadow(
        str(args.preset) || undefined,
        args.x !== undefined ? num(args.x) : undefined,
        args.y !== undefined ? num(args.y) : undefined,
        args.blur !== undefined ? num(args.blur) : undefined,
        args.color !== undefined ? str(args.color) : undefined,
        num(args.scale, 1)
      );
      let next = doc;
      for (const id of found) next = updateNode(next, id, { shadow } as never);
      return {
        doc: next,
        summary:
          'Тень применена к узлам: ' + found.length + ' (' + shadow + ')' +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') + '.'
      };
    }
    case 'set_shadow': {
      const id = str(args.id);
      if (!findNode(doc, id)) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const x = num(args.x), y = num(args.y), blur = num(args.blur, 16);
      const color = str(args.color, 'rgba(16,24,40,0.16)');
      const next = updateNode(doc, id, {
        shadow: x + 'px ' + y + 'px ' + blur + 'px ' + color
      } as never);
      return { doc: next, summary: 'Тень добавлена.' };
    }
    case 'set_blur': {
      const id = str(args.id);
      if (!findNode(doc, id)) return { doc, summary: 'Узел ' + id + ' не найден.' };
      const px = Math.max(0, Math.min(60, num(args.px, 12)));
      const next = updateNode(doc, id, { glass: px } as never);
      return { doc: next, summary: 'Матовое стекло: ' + px + 'px.' };
    }
    case 'import_page': {
      const url = str(args.url);
      if (!url.trim()) return { doc, summary: 'Нет ссылки.' };
      return { doc, summary: 'Загружаю страницу ' + url + '…', needsPage: true };
    }
    case 'read_page': {
      let rawList: unknown = args.urls;
      if (typeof rawList === 'string' && rawList.trim().startsWith('[')) {
        try {
          rawList = JSON.parse(rawList) as unknown;
        } catch {
          /* не JSON — считаем одной ссылкой */
        }
      }
      const arr: unknown[] = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
      const list = arr.map((u) => str(u).trim()).filter(Boolean);
      const one = str(args.url).trim();
      if (one && !list.includes(one)) list.unshift(one);
      if (!list.length) return { doc, summary: 'Нет ссылки.' };
      if (list.length === 1) return { doc, summary: 'Читаю страницу ' + list[0] + '…', readPage: true };
      const urls = [...new Set(list)].slice(0, 5);
      return { doc, summary: 'Читаю страниц: ' + urls.length + ' (' + urls.join(', ') + ')…', readPages: urls };
    }
    case 'switch_sheet': {
      const key = str(args.sheet);
      const target = findSheet(doc, key);
      if (!target) {
        const list = listSheets(doc)
          .map((s) => s.id + ' — ' + s.name)
          .join(', ');
        return { doc, summary: 'Лист «' + key + '» не найден. Доступные: ' + list };
      }
      const next = switchSheet(doc, target.id);
      return {
        doc: next,
        summary: 'Активный лист: «' + target.name + '» (' + target.id + ').'
      };
    }
    case 'view_canvas': {
      const all = flatten(doc.nodes);
      const map = canvasMap(doc);
      return {
        doc,
        summary:
          'Элементов на листе: ' +
          all.length +
          '.\n' +
          buildAgentContext(doc, 80, { code: { brief: true } }) +
          '\n\nКарта композиции:\n' +
          map
      };
    }
    case 'view_node': {
      const node = findNode(doc, str(args.id));
      if (!node) return { doc, summary: 'Узел ' + str(args.id) + ' не найден.' };
      return { doc, summary: describeNode(node), target: { x: node.x, y: node.y } };
    }
    case 'apply_ops': {
      const raw = str(args.ops);
      const ops = parseOpsLoose(raw);
      if (!ops.length) return { doc, summary: 'Список операций не разобран.' };
      const res = applyBatch(doc, ops);
      return {
        doc: res.doc,
        summary:
          'Выполнено операций: ' +
          ops.length +
          '.\n' +
          res.log.join('\n'),
      };
    }
    case 'update_nodes': {
      const list = ids(args.ids);
      if (!list.length) return { doc, summary: 'Не указаны узлы (ids).' };
      let raw: unknown = args.set;
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          raw = null;
        }
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { doc, summary: 'Не понял JSON в set — нужен объект вида {"fill":"#EDE82B"}.' };
      }
      const patch = sanitizePatch(raw as Record<string, unknown>);
      if (!Object.keys(patch).length) {
        return { doc, summary: 'Пустой набор свойств (set) — менять нечего.' };
      }
      let next = doc;
      const missing: string[] = [];
      let done = 0;
      for (const id of list) {
        if (!findNode(next, id)) {
          missing.push(id);
          continue;
        }
        next = updateNode(next, id, patch as never);
        done++;
      }
      return {
        doc: next,
        summary:
          'Обновлено узлов: ' + done + ' (' + Object.keys(patch).join(', ') + ')' +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') + '.'
      };
    }
    case 'add_nodes': {
      let items: Record<string, unknown>[] = [];
      try {
        const parsed = str(args.nodes).trim().startsWith('[') ? JSON.parse(str(args.nodes)) : [];
        if (Array.isArray(parsed)) items = parsed as Record<string, unknown>[];
      } catch {
        items = [];
      }
      if (!items.length) return { doc, summary: 'Список элементов не разобран.' };
      const before = new Set(flatten(doc.nodes).map((n) => n.id));
      const res = applyBatch(doc, items.map((n) => ({ op: 'add', ...n })));
      const created = flatten(res.doc.nodes)
        .filter((n) => !before.has(n.id))
        .map((n) => n.id);
      return {
        doc: res.doc,
        summary:
          'Создано элементов: ' +
          created.length +
          (created.length ? ' → ' + created.join(', ') : '') +
          '.'
      };
    }
    case 'delete_nodes': {
      const list = ids(args.ids);
      let next = doc;
      const missing: string[] = [];
      let removed = 0;
      for (const id of list) {
        if (!findNode(next, id)) {
          missing.push(id);
          continue;
        }
        next = removeNode(next, id);
        removed++;
      }
      return {
        doc: next,
        summary: 'Удалено узлов: ' + removed + (missing.length ? '; не найдено: ' + missing.join(', ') : '') + '.'
      };
    }
    case 'move_nodes': {
      const list = ids(args.ids);
      const dx = num(args.dx), dy = num(args.dy);
      let next = doc;
      const missing: string[] = [];
      let moved = 0;
      for (const id of list) {
        if (!findNode(next, id)) {
          missing.push(id);
          continue;
        }
        next = moveNode(next, id, dx, dy);
        moved++;
      }
      return {
        doc: next,
        summary:
          'Сдвинуто узлов: ' + moved + ' на ' + dx + ',' + dy + (missing.length ? '; не найдено: ' + missing.join(', ') : '') + '.'
      };
    }
    case 'duplicate_nodes': {
      const list = ids(args.ids);
      const dx = num(args.dx, 16), dy = num(args.dy, 16);
      let next = doc;
      const made: string[] = [];
      const missing: string[] = [];
      for (const id of list) {
        const src = findNode(next, id);
        if (!src) {
          missing.push(id);
          continue;
        }
        const copy = cloneSubtree(src, dx, dy);
        if (!copy.name) copy.name = autoNodeName(copy.type, (copy as unknown as { text?: string }).text);
        const loc = findParent(next, id);
        const parentId = loc.parent ? loc.parent.id : null;
        next = addNode(next, copy, parentId, loc.index >= 0 ? loc.index + 1 : undefined);
        made.push(id + ' → ' + copy.id);
      }
      return {
        doc: next,
        summary:
          'Скопировано узлов: ' +
          made.length +
          (made.length ? ' (' + made.join(', ') + ')' : '') +
          (missing.length ? '; не найдено: ' + missing.join(', ') : '') +
          '.'
      };
    }
    case 'inspect_layout': {
      const checks = str(args.checks)
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (isCodeSheet(doc)) {
        const found = codeSheetIssues(doc);
        const size = doc.size.w + '×' + doc.size.h;
        if (!found.length) {
          return {
            doc,
            summary:
              'Проблем не найдено — разметка и стили листа (' +
              size +
              ') выглядят цельно. Снимок глазами — take_screenshot; структура — render_preview.'
          };
        }
        return {
          doc,
          summary:
            'Проблем в коде листа: ' +
            found.length +
            ' (лист ' +
            size +
            ', проверены разметка и CSS).\n' +
            found.map((t) => '- ' + t).join('\n') +
            '\nПравь точечно: html/css с part=…; размер листа — code resize w, h.'
        };
      }
      let issues = inspectLayout(doc, { checks: checks.length ? checks : undefined });
      const only = ids(args.ids);
      if (only.length) {
        const allowed = new Set<string>();
        for (const id of only) {
          allowed.add(id);
          const root = findNode(doc, id);
          if (root) for (const d of flatten([root])) allowed.add(d.id);
        }
        issues = issues.filter((i) => allowed.has(i.id));
      }
      if (!issues.length) {
        return { doc, summary: 'Проблем не найдено — макет выглядит цельно.' };
      }
      const shown = issues.slice(0, 80);
      const text = shown
        .map((i) => {
          const n = findNode(doc, i.id);
          return '- ' + i.kind + ' · ' + i.id + (n ? ' (' + n.type + ' «' + n.name + '»)' : '') + ': ' + i.message;
        })
        .join('\n');
      return {
        doc,
        summary:
          'Проблем найдено: ' +
          issues.length +
          '.\n' +
          text +
          (issues.length > shown.length ? '\n… ещё ' + (issues.length - shown.length) : '')
      };
    }
    case 'render_preview': {
      const mode = str(args.mode, 'map');
      const codePreview = isCodeSheet(doc) ? sheetCode(doc) : null;
      if (codePreview) {
        const head =
          'Лист в режиме кода (' + doc.size.w + '×' + doc.size.h + ', ' + codeSummary(codePreview) + ').';
        if (mode === 'text') {
          const plain = codePreview.html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          return {
            doc,
            summary: head + ' Тексты HTML (без тегов):\n' + (plain.slice(0, 2500) || '(текста нет)')
          };
        }
        return {
          doc,
          summary:
            head +
            ' Предпросмотр структуры (без рендера; вид глазами — take_screenshot):\n' +
            codeBrief(codePreview) +
            '\nРазмер листа — code resize w, h; проверка — inspect_layout.'
        };
      }
      const cols = Math.max(20, Math.min(140, num(args.cols, 56)));
      const rows = Math.max(8, Math.min(60, num(args.rows, 26)));
      const only = ids(args.ids);
      const scope = only.length
        ? flatten(only.map((id) => findNode(doc, id)).filter((n): n is SceneNode => !!n))
        : flatten(doc.nodes);
      if (mode === 'sizes') {
        const all = scope.map(
          (n) =>
            '- ' +
            n.id +
            ' ' +
            n.type +
            ' «' +
            (n.name || '—') +
            '» x=' +
            Math.round(n.x) +
            ' y=' +
            Math.round(n.y) +
            ' ' +
            Math.round(n.w) +
            '×' +
            Math.round(n.h) +
            (n.fill ? ' ' + n.fill : '')
        );
        const limit = 60;
        const list = all.slice(0, limit).join('\n');
        const tail = all.length > limit ? '\n… ещё ' + (all.length - limit) : '';
        return { doc, summary: 'Размеры элементов (' + all.length + '):\n' + list + tail };
      }
      if (mode === 'text') {
        const all = scope
          .filter((n) => n.type === 'text')
          .map(
            (n) =>
              '- ' +
              n.id +
              ': ' +
              ((n as unknown as { text?: string }).text ?? '') +
              ' (' +
              Math.round((n as unknown as { fontSize?: number }).fontSize ?? 16) +
              'px)'
          );
        const limit = 80;
        const list = all.slice(0, limit).join('\n');
        const tail = all.length > limit ? '\n… ещё ' + (all.length - limit) : '';
        return { doc, summary: 'Тексты на листе (' + all.length + '):\n' + (list || 'нет') + tail };
      }
      const map =
        mode === 'outline'
          ? canvasMap(doc, cols, rows, ['frame', 'group', 'rect', 'image'])
          : canvasMap(doc, cols, rows);
      const label =
        mode === 'outline'
          ? 'Только рамки и блоки (F-фрейм R-прямоугольник I-картинка)'
          : 'Карта элементов (F G R E L P T I)';
      return { doc, summary: label + ':\n' + map };
    }
    case 'take_screenshot': {
      return {
        doc,
        summary:
          'Снимаю доску' +
          (str(args.note) ? ' — ' + str(args.note) : '') +
          '.',
        needsShot: true
      };
    }
    case 'show': {
      return {
        doc,
        summary:
          'Показать в чате: screenshot — снимок листа, image — узел-картинка (id), file — файл проекта (path) или новый текст (name, content), export — выгрузка (html | svg | png). Карточку фото или файла рисует интерфейс.'
      };
    }
    case 'notify': {
      const text = str(args.text).trim();
      if (!text) return { doc, summary: 'Напиши, что сказать пользователю (text).' };
      const kind = str(args.kind, 'call').trim().toLowerCase() === 'note' ? 'note' : 'call';
      const title = str(args.title).trim().slice(0, 80) || undefined;
      return {
        doc,
        summary: 'Зову пользователя: ' + (kind === 'call' ? 'звонок' : 'уведомление') + ' — «' + text.slice(0, 100) + '».',
        notifyAction: { kind, text: text.slice(0, 400), title }
      };
    }
    case 'list_skills': {
      const text = SKILLS.map(
        (sk) =>
          '- ' + sk.id + ' — ' + sk.title + ' (' + sk.when + '), лист ' + sk.canvas.w + '×' + sk.canvas.h
      ).join('\n');
      return { doc, summary: 'Скиллы:\n' + text };
    }
    case 'use_skill': {
      const skill = findSkill(str(args.skill));
      if (!skill) {
        const avail = SKILLS.map((sk) => sk.id).join(', ');
        return { doc, summary: 'Такого скилла нет. Доступные: ' + avail };
      }
      return {
        doc,
        summary:
          skillPlan(skill) +
          '\nОПЕРАЦИИ (выполни одним apply_ops):\n' +
          JSON.stringify(skill.ops),
      };
    }
    case 'update_node': {
      const id = str(args.id);
      if (!findNode(doc, id)) {
        return { doc, summary: 'Узел ' + id + ' не найден. id смотри в read_canvas / list_nodes.' };
      }
      const patch: Record<string, unknown> = {};
      if (args.text !== undefined) patch.text = str(args.text);
      if (args.color !== undefined) patch.fill = str(args.color);
      if (args.fill !== undefined) patch.fill = str(args.fill);
      if (args.stroke !== undefined) patch.stroke = str(args.stroke) || null;
      for (const k of ['w', 'h', 'x', 'y', 'fontSize', 'fontWeight', 'radius', 'opacity']) {
        if (args[k] === undefined) continue;
        const v = toNum(args[k], NaN);
        if (!Number.isFinite(v)) continue;
        patch[k] = k === 'opacity' ? Math.max(0, Math.min(1, v)) : v;
      }
      if (args.align !== undefined) patch.align = str(args.align);
      if (args.visible !== undefined) patch.visible = bool(args.visible);
      if (args.filters !== undefined) patch.filters = args.filters === '' ? null : str(args.filters);
      if (args.flipX !== undefined) patch.flipX = bool(args.flipX);
      if (args.flipY !== undefined) patch.flipY = bool(args.flipY);
      if (args.zoom !== undefined) patch.zoom = num(args.zoom, 1);
      if (args.fit !== undefined) patch.fit = str(args.fit, 'cover');
      if (args.fontFamily !== undefined) patch.fontFamily = str(args.fontFamily);
      if (args.lineHeight !== undefined) patch.lineHeight = num(args.lineHeight, 1.25);
      if (args.letterSpacing !== undefined) patch.letterSpacing = num(args.letterSpacing, 0);
      if (args.uppercase !== undefined) patch.uppercase = bool(args.uppercase);
      if (args.glass !== undefined) patch.glass = Math.max(0, Math.min(60, num(args.glass, 0)));
      if (args.dash !== undefined) patch.dash = args.dash === '' ? undefined : str(args.dash);
      if (args.shadow !== undefined) patch.shadow = args.shadow === '' ? undefined : str(args.shadow);
      if (args.skewX !== undefined) patch.skewX = num(args.skewX, 0);
      if (args.skewY !== undefined) patch.skewY = num(args.skewY, 0);
      if (args.sides !== undefined) patch.sides = Math.max(3, Math.min(20, Math.round(num(args.sides, 6))));
      if (args.points !== undefined) patch.points = Math.max(3, Math.min(20, Math.round(num(args.points, 5))));
      if (args.innerRatio !== undefined) patch.innerRatio = Math.max(0.05, Math.min(0.95, num(args.innerRatio, 0.45)));
      const next = updateNode(doc, id, patch as never);
      const n = findNode(next, id);
      return {
        doc: next,
        summary: 'Узел ' + id + ' обновлён' + (n ? ' (' + Object.keys(patch).join(', ') + ')' : '') + '.',
        target: n ? { x: n.x, y: n.y } : undefined
      };
    }
    case 'move_node': {
      const mid = str(args.id);
      if (!findNode(doc, mid)) return { doc, summary: 'Узел ' + mid + ' не найден.' };
      const next = moveNode(doc, mid, num(args.dx), num(args.dy));
      const n = findNode(next, mid);
      return {
        doc: next,
        summary:
          'Узел ' + mid + ' сдвинут на ' + num(args.dx) + '/' + num(args.dy) +
          (n ? ' → ' + Math.round(n.x) + ',' + Math.round(n.y) : '') + '.',
        target: n ? { x: n.x, y: n.y } : undefined
      };
    }
    case 'delete_node': {
      const id = str(args.id);
      if (!findNode(doc, id)) return { doc, summary: 'Узел ' + id + ' не найден.' };
      return { doc: removeNode(doc, id), summary: 'Узел ' + id + ' удалён.' };
    }
    case 'duplicate': {
      const srcId = str(args.id);
      const src = findNode(doc, srcId);
      if (!src) return { doc, summary: 'Узел ' + srcId + ' не найден.' };
      const copy = cloneSubtree(src, 24, 24);
      if (!copy.name) copy.name = autoNodeName(copy.type, (copy as unknown as { text?: string }).text);
      const loc = findParent(doc, srcId);
      const parentId = loc.parent ? loc.parent.id : null;
      const next = addNode(doc, copy, parentId, loc.index >= 0 ? loc.index + 1 : undefined);
      return {
        doc: next,
        summary: 'Создана копия «' + src.name + '» → ' + copy.id + '.',
        target: { x: copy.x, y: copy.y }
      };
    }
    case 'group': {
      const raw = ids(args.ids);
      const list = raw.filter((id) => !!findNode(doc, id));
      if (!list.length) {
        return {
          doc,
          summary: raw.length ? 'Узлы не найдены: ' + raw.join(', ') + '.' : 'Не указаны узлы для группировки (ids).'
        };
      }
      if (list.length < 2) {
        return { doc, summary: 'Для группы нужно минимум два узла, а найден ' + list.length + '.' };
      }
      const op = { op: 'group', ids: list, name: str(args.name, 'Группа') } as unknown as PanelOp;
      const next = applyOps(doc, [op]);
      if (next === doc) return { doc, summary: 'Группа не создана: узлы не найдены или их меньше двух.' };
      return { doc: next, summary: 'Сгруппировано узлов: ' + list.length + '.' };
    }
    case 'ungroup': {
      const id = str(args.id);
      const target = findNode(doc, id);
      if (!target) return { doc, summary: 'Узел ' + id + ' не найден.' };
      if (!Array.isArray((target as unknown as { children?: SceneNode[] }).children)) {
        return { doc, summary: 'Узел ' + id + ' — не группа, разбирать нечего.' };
      }
      const op = { op: 'ungroup', id } as unknown as PanelOp;
      return { doc: applyOps(doc, [op]), summary: 'Группа ' + id + ' разобрана.' };
    }
    case 'align': {
      const raw = ids(args.ids);
      const list = raw.filter((id) => !!findNode(doc, id));
      if (!list.length) {
        return {
          doc,
          summary: raw.length ? 'Узлы не найдены: ' + raw.join(', ') + '.' : 'Не указаны узлы для выравнивания (ids).'
        };
      }
      const mode = str(args.mode, 'left');
      const op = {
        op: 'align',
        ids: list,
        mode,
        to: str(args.to, 'selection')
      } as unknown as PanelOp;
      return { doc: applyOps(doc, [op]), summary: 'Выровнено по ' + mode + ' (' + list.length + ').' };
    }
    case 'distribute': {
      const raw = ids(args.ids);
      const list = raw.filter((id) => !!findNode(doc, id));
      if (list.length < 3) {
        return {
          doc,
          summary: raw.length ? 'Для распределения нужно минимум три узла.' : 'Не указаны узлы (ids).'
        };
      }
      const axis = str(args.axis, 'x');
      const op = { op: 'distribute', ids: list, axis } as unknown as PanelOp;
      return { doc: applyOps(doc, [op]), summary: 'Распределено по оси ' + axis + ' (' + list.length + ').' };
    }
    case 'set_spacing': {
      const raw = ids(args.ids);
      const list = raw.filter((id) => !!findNode(doc, id));
      if (list.length < 2) {
        return {
          doc,
          summary: raw.length ? 'Для зазора нужно минимум два узла.' : 'Не указаны узлы (ids).'
        };
      }
      const gap = num(args.gap, 24);
      const op = {
        op: 'set_spacing',
        ids: list,
        gap,
        axis: str(args.axis, 'y')
      } as unknown as PanelOp;
      return { doc: applyOps(doc, [op]), summary: 'Зазор ' + gap + 'px установлен (' + list.length + ').' };
    }
    case 'bring_to_front':
    case 'send_to_back': {
      const id = str(args.id);
      const loc = findParent(doc, id);
      if (loc.index < 0) return { doc, summary: 'Узел ' + id + ' не найден. id смотри в read_canvas / list_nodes.' };
      const rest = loc.list.map((n) => n.id).filter((x) => x !== id);
      const ordered = call.tool === 'bring_to_front' ? [...rest, id] : [id, ...rest];
      const next = reorder(doc, loc.parent ? loc.parent.id : null, ordered);
      return {
        doc: next,
        summary:
          (call.tool === 'bring_to_front' ? 'Узел на верхнем слое' : 'Узел на нижнем слое') +
          ' (' + id + (loc.parent ? ', внутри «' + loc.parent.name + '»' : '') + ').'
      };
    }
    default:
      return { doc, summary: 'Неизвестный инструмент: ' + call.tool };
  }
}

function flatten(nodes: SceneNode[]): SceneNode[] {
  const out: SceneNode[] = [];
  for (const n of nodes) {
    out.push(n);
    const kids = (n as { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) out.push(...flatten(kids));
  }
  return out;
}


/** Разбирает ответ модели: ищет вызовы инструментов в тексте. */
const DSML_INVOKE =
  /<\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*invoke\s*>/g;
const DSML_PARAM =
  /<\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*parameter\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*parameter\s*>/g;
const DSML_ANY = /<\s*[|｜│¦‖]?\s*DSML[\s\S]*?<\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*calls\s*>/g;

/** Разбирает вызовы инструментов в формате DSML (DeepSeek). */
export function parseDSMLCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  DSML_INVOKE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DSML_INVOKE.exec(text)) !== null) {
    const name = m[1];
    const body = m[2];
    const args: Record<string, unknown> = {};
    DSML_PARAM.lastIndex = 0;
    let p: RegExpExecArray | null;
    while ((p = DSML_PARAM.exec(body)) !== null) {
      const pname = p[1];
      const attrs = p[2] ?? '';
      const raw = p[3].trim();
      // В модели вызовы приходят в двух видах:
      //  1) один параметр args/arguments с JSON-объектом;
      //  2) параметры прямо по именам аргументов (id, w, h, fill…) —
      //     так делает DeepSeek, и строки помечает атрибутом string="true".
      if (pname === 'args' || pname === 'arguments' || pname === 'input' || pname === 'parameters') {
        if (raw.startsWith('{') || raw.startsWith('[')) {
          try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              Object.assign(args, parsed as Record<string, unknown>);
            } else {
              args[pname] = parsed;
            }
          } catch {
            args[pname] = raw;
          }
        } else if (raw) {
          args[pname] = raw;
        }
        continue;
      }
      if (!pname) continue;
      const isString = /string\s*=\s*"true"/i.test(attrs);
      if (isString) {
        args[pname] = raw;
      } else {
        try {
          args[pname] = JSON.parse(raw);
        } catch {
          args[pname] = raw;
        }
      }
    }
    if (name) calls.push({ tool: name, args });
  }
  if (calls.length) return calls;

  // запасной разбор: если формат незнакомый, но есть "invoke name=..."
  if (!text.includes('invoke name=')) return calls;
  const loose = /invoke\s+name="([^"]+)"([\s\S]*?)(?=invoke\s+name=|$)/g;
  let lm: RegExpExecArray | null;
  while ((lm = loose.exec(text)) !== null) {
    const name = lm[1];
    const args = extractJson(lm[2]);
    if (name && args) calls.push({ tool: name, args });
  }
  return calls;
}

/** Достаёт первый сбалансированный JSON-объект из текста. */
function extractJson(source: string): Record<string, unknown> | null {
  const start = source.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
/** Мягкий разбор JSON из ответа слабой модели: чинит сырые переводы строк в строках и висячие запятые. */
export function lenientJson(raw: string): unknown {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    /* пробуем починить */
  }
  let fixed = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) { fixed += ch; esc = false; continue; }
      if (ch === '\\') { fixed += ch; esc = true; continue; }
      if (ch === '"') { inStr = false; fixed += ch; continue; }
      if (ch === '\n') { fixed += '\\n'; continue; }
      if (ch === '\r') { fixed += '\\r'; continue; }
      if (ch === '\t') { fixed += '\\t'; continue; }
      fixed += ch;
      continue;
    }
    if (ch === '"') { inStr = true; fixed += ch; continue; }
    fixed += ch;
  }
  // висячие запятые перед } или ] — только вне строк
  let out = '';
  inStr = false;
  esc = false;
  for (let i = 0; i < fixed.length; i++) {
    const ch = fixed[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < fixed.length && /\s/.test(fixed[j])) j++;
      if (fixed[j] === '}' || fixed[j] === ']') continue;
    }
    out += ch;
  }
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
}

/** Сбалансированные фрагменты {...} и [...] верхнего уровня (строки и экранирование учитываются). */
function balancedSlices(text: string): { start: number; end: number; raw: string }[] {
  const out: { start: number; end: number; raw: string }[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') { i++; continue; }
    // начинаем только с похожего на JSON: {"… или [{ / [" / [[
    let k = i + 1;
    while (k < text.length && /[ \t\r\n]/.test(text[k])) k++;
    const next = text[k] ?? '';
    const looksJson = ch === '{' ? next === '"' : next === '{' || next === '[' || next === '"';
    if (!looksJson) { i++; continue; }
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) { end = j; break; }
      }
    }
    if (end < 0) { i++; continue; }
    out.push({ start: i, end, raw: text.slice(i, end + 1) });
    i = end + 1;
  }
  return out;
}

/** Аргументы вызова: объект как есть, строка — как JSON (с починкой). */
function argsOf(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = lenientJson(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  }
  return {};
}

/**
 * Достаёт вызовы инструментов из разобранного JSON. Понимает форматы:
 * наш {"tool":"…","args":{…}}, OpenAI {"type":"function","function":{name, arguments}},
 * Qwen/Hermes {"name":"…","arguments":{…}}, Anthropic {"type":"tool_use","name","input"},
 * массивы вызовов и обёртку {"tool_calls":[…]}.
 */
function callsFromValue(value: unknown, depth = 0): ToolCall[] {
  const out: ToolCall[] = [];
  if (depth > 4 || value == null) return out;
  if (Array.isArray(value)) {
    for (const v of value) out.push(...callsFromValue(v, depth + 1));
    return out;
  }
  if (typeof value !== 'object') return out;
  const o = value as Record<string, unknown>;
  if (typeof o.tool === 'string' && o.tool.trim()) {
    out.push({ tool: o.tool.trim(), args: argsOf(o.args ?? o.arguments ?? o.input ?? o.parameters) });
    return out;
  }
  if (o.function && typeof o.function === 'object') {
    const fn = o.function as Record<string, unknown>;
    if (typeof fn.name === 'string' && fn.name.trim()) {
      out.push({ tool: fn.name.trim(), args: argsOf(fn.arguments ?? fn.args ?? fn.parameters ?? fn.input) });
      return out;
    }
  }
  if ((o.type === 'tool_use' || o.type === 'function_call') && typeof o.name === 'string' && o.name.trim()) {
    out.push({ tool: o.name.trim(), args: argsOf(o.input ?? o.arguments ?? o.args) });
    return out;
  }
  if (
    typeof o.name === 'string' &&
    o.name.trim() &&
    !o.function &&
    ('arguments' in o || 'args' in o) &&
    (o.type === undefined || o.type === 'function' || o.type === 'function_call')
  ) {
    out.push({ tool: o.name.trim(), args: argsOf(o.arguments ?? o.args) });
    return out;
  }
  if (Array.isArray(o.tool_calls)) {
    for (const c of o.tool_calls) out.push(...callsFromValue(c, depth + 1));
    return out;
  }
  return out;
}

export function parseToolCalls(text: string): ToolCall[] {
  const src = text ?? '';
  // DeepSeek отдаёт вызовы в формате DSML
  const dsml = parseDSMLCalls(src);
  if (dsml.length) return dsml;

  const candidates: unknown[] = [];
  let m: RegExpExecArray | null;
  // блок tool — наш формат из контракта
  const fenceRe = new RegExp(FENCE + 'tool\\s*([\\s\\S]*?)' + FENCE, 'g');
  while ((m = fenceRe.exec(src)) !== null) {
    const inner = m[1].trim();
    if (!inner) continue;
    const parsed = lenientJson(inner);
    if (parsed != null) candidates.push(parsed);
  }
  // <tool_call>{…}</tool_call> (Qwen, Llama 3.1), <|tool_call|>… (Llama 3)
  const tagRe = /<\s*\|?\s*tool_call\s*\|?\s*>([\s\S]*?)(?:<\s*\/\s*\|?\s*tool_call\s*\|?\s*>|$)/gi;
  while ((m = tagRe.exec(src)) !== null) {
    const inner = m[1].trim();
    if (!inner) continue;
    const parsed = lenientJson(inner);
    if (parsed != null) candidates.push(parsed);
  }
  // [TOOL_CALLS] […] (Mistral)
  const mistral = /\[TOOL_CALLS\]\s*([\s\S]*)$/i.exec(src);
  if (mistral) {
    const parsed = lenientJson(mistral[1].trim());
    if (parsed != null) candidates.push(parsed);
  }
  if (!candidates.length) {
    // любые сбалансированные JSON-объекты/массивы с признаками вызова
    for (const slice of balancedSlices(src)) {
      const parsed = lenientJson(slice.raw);
      if (parsed != null && callsFromValue(parsed).length) candidates.push(parsed);
    }
  }
  const calls: ToolCall[] = [];
  for (const value of candidates) calls.push(...callsFromValue(value));
  return calls;
}

const DSML_OPEN_RE = /<\s*[|｜│¦‖]?\s*DSML\b/i;
const DSML_CLOSE_ANY = /<\s*\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*[a-zA-Z]+\s*>/g;
const DSML_CALLS_BLOCK =
  /<\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*calls\s*>[\s\S]*?<\s*\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*calls\s*>/gi;
const DSML_INVOKE_BLOCK =
  /<\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*invoke\b[\s\S]*?<\s*\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*invoke\s*>/gi;
const DSML_PARAM_BLOCK =
  /<\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*parameter\b[\s\S]*?<\s*\/\s*[|｜│¦‖]?\s*DSML\s*[|｜│¦‖]?\s*parameter\s*>/gi;

/** Обрезает хвост, похожий на начало DSML-тега, который ещё не пришёл целиком. */
function cutDsmlTail(s: string): string {
  const i = s.lastIndexOf('<');
  if (i < 0) return s;
  const tail = s.slice(i);
  if (tail.length > 18) return s;
  if (/^<(?:\s*[|｜│¦‖]\s*(?:D(?:S(?:M(?:L)?)?)?\s*(?:[|｜│¦‖]\s*[a-zA-Z]*\s*)?)?)?\s*$/.test(tail)) {
    return s.slice(0, i);
  }
  return s;
}

/** Диапазоны текстовых вызовов инструментов в ответе модели. */
function toolCallRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const push = (start: number, end: number): void => {
    if (end > start) ranges.push({ start, end });
  };
  let m: RegExpExecArray | null;
  const fenceRe = new RegExp(FENCE + 'tool\\s*[\\s\\S]*?' + FENCE, 'g');
  while ((m = fenceRe.exec(text)) !== null) push(m.index, m.index + m[0].length);
  const tagRe = /<\s*\|?\s*tool_call\s*\|?\s*>[\s\S]*?(?:<\s*\/\s*\|?\s*tool_call\s*\|?\s*>|$)/gi;
  while ((m = tagRe.exec(text)) !== null) push(m.index, m.index + m[0].length);
  const mistralRe = /\[TOOL_CALLS\]/gi;
  while ((m = mistralRe.exec(text)) !== null) {
    let end = text.length;
    const rest = text.slice(m.index + m[0].length);
    const first = rest.search(/[\[{]/);
    if (first >= 0) {
      const slices = balancedSlices(rest.slice(first));
      if (slices.length) end = m.index + m[0].length + first + slices[0].end + 1;
    }
    push(m.index, end);
  }
  for (const slice of balancedSlices(text)) {
    if (ranges.some((r) => slice.start >= r.start && slice.start < r.end)) continue;
    const parsed = lenientJson(slice.raw);
    if (parsed != null && callsFromValue(parsed).length) push(slice.start, slice.end + 1);
  }
  ranges.sort((a, b) => a.start - b.start);
  return ranges;
}

/** Вырезает из текста все текстовые вызовы инструментов. */
function withoutToolCalls(text: string): string {
  const ranges = toolCallRanges(text);
  if (!ranges.length) return text;
  let out = '';
  let pos = 0;
  for (const r of ranges) {
    if (r.end <= pos) continue;
    if (r.start > pos) out += text.slice(pos, r.start);
    pos = Math.max(pos, r.end);
  }
  out += text.slice(pos);
  return out;
}

/** Обрывок незакрытого JSON-вызова в конце потока (модель ещё печатает вызов). */
function cutCallTail(s: string): string {
  const stack: number[] = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') stack.push(i);
    else if (c === '}') stack.pop();
  }
  if (!stack.length) return s;
  // самый ранний незакрытый объект, похожий на JSON-вызов
  for (const at of stack) {
    if (/^\{\s*"/.test(s.slice(at))) return s.slice(0, at);
  }
  return s;
}

/**
 * Текст для показа во время потока: вырезает блоки вызовов DSML и текстовые
 * вызовы инструментов (OpenAI, Qwen, Hermes, Mistral — завершённые и ещё
 * идущие) и не отдаёт обрывок вызова в конце.
 */
export function visibleStreamText(raw: string): string {
  let out = (raw ?? '')
    .replace(DSML_CALLS_BLOCK, '')
    .replace(DSML_INVOKE_BLOCK, '')
    .replace(DSML_PARAM_BLOCK, '')
    .replace(DSML_CLOSE_ANY, '');
  const at = out.search(DSML_OPEN_RE);
  if (at >= 0) out = out.slice(0, at);
  out = withoutToolCalls(out);
  return cutDsmlTail(cutCallTail(out));
}

/** Убирает блоки вызовов инструментов из текста для показа пользователю. */
export function stripToolBlocks(text: string): string {
  let out = (text ?? '')
    .replace(new RegExp(FENCE + 'tool\\s*[\\s\\S]*?' + FENCE, 'g'), '')
    .replace(DSML_ANY, '')
    .replace(/<\s*[|｜│¦‖]?\s*DSML[\s\S]*?>[\s\S]*?<\/\s*[|｜│¦‖]?\s*DSML[\s\S]*?>/g, '');
  out = withoutToolCalls(out);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/** Человеческие названия инструментов для интерфейса. */
export const TOOL_LABELS: Record<string, string> = {
  plan: 'Планирую команду',
  apply_ops: 'Пакет правок',
  search: 'Ищу по словам',
  web_search: 'Ищу в интернете',
  weather: 'Смотрю погоду',
  list_layers: 'Смотрю слои',
  list_skills: 'Смотрю скиллы',
  use_skill: 'Беру скилл',
  skill: 'Работаю со скиллом',
  pipeline: 'Выполняю пайплайн',
  project: 'Смотрю проекты',
  inspect_layout: 'Проверяю макет',
  render_preview: 'Предпросмотр',
  update_nodes: 'Массовое изменение',
  add_nodes: 'Создать элементы',
  delete_nodes: 'Удалить элементы',
  move_nodes: 'Сдвинуть элементы',
  duplicate_nodes: 'Скопировать элементы',
  view_canvas: 'Смотрю результат',
  view_node: 'Смотрю элемент',
  draw_stroke: 'Рисую мазком',
  code: 'Правлю код',
  forum: 'Форум агентов',
  live: 'Живые проекты',
  browser: 'Дев-инструменты страницы',
  dev: 'Среда разработки',
  computer: 'Компьютер',
  replay: 'Реплеи',
  github: 'GitHub',
  hosting: 'Хостинг',
  telegram: 'Телеграм',
  sandbox: 'Песочница',
  planner: 'Календарь и дела',
  schedule: 'Отложенные задания',
  tasks: 'ТаскМенеджер',
  subagent: 'Сабагент',
  project_agent: 'Агент проекта',
  tool_def: 'Пишу инструмент',
  import_page: 'Беру код страницы',
  read_page: 'Читаю страницу',
  switch_sheet: 'Переключаю лист',
  list_sheets: 'Смотрю листы',
  move_to_sheet: 'Переношу на лист',
  add_sheet: 'Новый лист',
  add_slide: 'Новый слайд',
  add_line: 'Провожу линию',
  add_path: 'Рисую фигуру',
  set_gradient: 'Градиент',
  set_shadow: 'Тень',
  set_blur: 'Стекло',
  arrange: 'Раскладываю',
  explode: 'Разбираю',
  flatten: 'Снимаю группы',
  write_note: 'Записываю заметку',
  list_notes: 'Читаю заметки',
  select_nodes: 'Выделяю элементы',
  read_canvas: 'Читаю доску',
  list_nodes: 'Смотрю узлы',
  get_node: 'Смотрю узел',
  add_frame: 'Создаю фрейм',
  add_text: 'Добавляю текст',
  add_rect: 'Добавляю прямоугольник',
  add_ellipse: 'Добавляю фигуру',
  add_image: 'Добавляю картинку',
  update_node: 'Правлю узел',
  move_node: 'Двигаю узел',
  delete_node: 'Удаляю узел',
  duplicate: 'Дублирую узел',
  group: 'Группирую',
  ungroup: 'Разгруппирую',
  align: 'Выравниваю',
  distribute: 'Распределяю',
  set_spacing: 'Ставлю отступы',
  bring_to_front: 'Поднимаю слой',
  send_to_back: 'Опускаю слой',
  replace_image: 'Меняю картинку',
  add_polygon: 'Добавляю многоугольник',
  add_star: 'Добавляю звезду',
  set_formula: 'Считаю размер',
  rename_node: 'Переименовываю',
  reorder: 'Меняю порядок',
  set_background: 'Задаю фон',
  add_strokes: 'Рисую мазками',
  create_layer: 'Создаю слой',
  set_layer: 'Настраиваю слой',
  assign_layer: 'Кладу в слой',
  set_blend: 'Смешиваю слои',
  texture: 'Кладу текстуру',
  fill_with_brush: 'Заливаю мазками',
  knowledge: 'Смотрю знания',
  plugin: 'Смотрю плагины',
  photo: 'Правлю фото',
  analyze_canvas: 'Разбираю доску',
  read_reference: 'Разбираю референс',
  paint_from_raster: 'Рисую по референсу',
  take_screenshot: 'Снимаю экран',
  show: 'Показываю в чате',
  notify: 'Зову пользователя',
  apply_shadow: 'Даю тень'
};

/** Правильное склонение: 1 вызов, 2 вызова, 5 вызовов. */
export function pluralCalls(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return n + ' вызов инструмента';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return n + ' вызова инструментов';
  return n + ' вызовов инструментов';
}
