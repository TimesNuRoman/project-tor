import type { IconName } from '../components/Icon';

/**
 * Система иконок Project Tor v2.0: сетка 24 px, штрих 1.6, скруглённые торцы,
 * один акцент #FF4D2E — смысловое ядро знака («что здесь главное»).
 */
export interface IconSetItem {
  name: IconName;
  ru: string;
  key: string;
}

/** Строка спецификации под заголовком набора. */
export const ICON_SYSTEM_SPEC = '18 шт · сетка 24 · штрих 1.6 · торцы round · акцент #FF4D2E';

/** Основной набор иконок интерфейса — 18 знаков в порядке листа. */
export const ICON_SET: IconSetItem[] = [
  { name: 'aim', ru: 'Прицел', key: 'aim' },
  { name: 'search', ru: 'Поиск', key: 'search' },
  { name: 'measure', ru: 'Линейка', key: 'measure' },
  { name: 'layers', ru: 'Слои', key: 'layers' },
  { name: 'file', ru: 'Документ', key: 'file' },
  { name: 'export', ru: 'Экспорт', key: 'export' },
  { name: 'download', ru: 'Загрузка', key: 'download' },
  { name: 'sliders', ru: 'Параметры', key: 'sliders' },
  { name: 'user', ru: 'Профиль', key: 'user' },
  { name: 'bell', ru: 'Уведомления', key: 'bell' },
  { name: 'clock', ru: 'История', key: 'clock' },
  { name: 'lock', ru: 'Доступ', key: 'lock' },
  { name: 'edit', ru: 'Правка', key: 'edit' },
  { name: 'trash', ru: 'Корзина', key: 'trash' },
  { name: 'folder', ru: 'Папка', key: 'folder' },
  { name: 'calendar', ru: 'Календарь', key: 'calendar' },
  { name: 'link', ru: 'Ссылка', key: 'link' },
  { name: 'chat', ru: 'Сообщение', key: 'chat' }
];

/** Знаки, которые чаще всего ставят на тёмном фоне. */
export const ICON_SET_DARK: IconName[] = ['aim', 'search', 'layers', 'sliders', 'lock'];

/** Размеры, на которых знак обязан читаться. */
export const ICON_SET_SCALE = [16, 24, 32, 48];

/** Подложки карточек: цвет = роль, иконка 30 px в плитке 76, радиус 22. */
export interface IconTile {
  id: string;
  name: string;
  desc: string;
  icon: IconName;
}

export const ICON_TILES: IconTile[] = [
  { id: 'white', name: 'Белая', desc: 'Списки, таблицы, базовая карточка объекта', icon: 'layers' },
  { id: 'sand', name: 'Песочная', desc: 'Панели инструментов, вторичные секции', icon: 'folder' },
  { id: 'warm', name: 'Тёплая', desc: 'Выбранный элемент и активная вкладка', icon: 'aim' },
  { id: 'accent', name: 'Акцент', desc: 'Главное действие — одно на экран', icon: 'search' },
  { id: 'dark', name: 'Тёмная', desc: 'Ночная тема, плавающая кнопка', icon: 'clock' },
  { id: 'glass', name: 'Стекло', desc: 'Парящие панели поверх канваса', icon: 'bell' },
  { id: 'outline', name: 'Контур', desc: 'Пустое состояние, «добавить объект»', icon: 'plus' },
  { id: 'grid', name: 'Канвас', desc: 'Фон рабочей области, чертёж', icon: 'aim' }
];

/** Правила системы: почему значки читаются как один язык. */
export const ICON_RULES: { title: string; text: string }[] = [
  {
    title: 'Ключевая линия 2 px',
    text: 'Штрих 1.6 px, торцы и стыки round. Форма живёт в поле 18 px и не подходит к краю ближе 3 px.'
  },
  {
    title: 'Один акцент на иконку',
    text: '#FF4D2E получает смысловое ядро: риска, луч, индикатор. Акцент отвечает на вопрос «что здесь главное».'
  },
  {
    title: 'Оптика важнее геометрии',
    text: 'Круг берём на 0.4 больше квадрата, дуги разводим: масса у всех значков одинаковая.'
  },
  {
    title: 'Один файл — все темы',
    text: 'Штрих наследует currentColor, в акцентной плитке акцент подменяется белым. Состояний — ноль.'
  }
];
