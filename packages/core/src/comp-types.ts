import type { SceneNode } from './types';

/** Тип дизайнерской композиции (макета). */
export type CompLayoutId = 'hero' | 'split' | 'catalog' | 'portfolio' | 'pricing' | 'about' | 'app' | 'promo';
/** Тема референса: светлая или тёмная. */
export type CompThemeId = 'light' | 'dark';
/** Вариант первого экрана. */
export type CompHeroId = 'split' | 'center' | 'cover' | 'stack';
/** Чем заполнять медиа-блоки: фото из проекта, абстрактная графика или мокап интерфейса. */
export type CompMediaId = 'photo' | 'abstract' | 'ui';
/** Плотность и характер типографики. */
export type CompDensityId = 'airy' | 'compact' | 'bold';

/** Палитра референса. */
export interface CompPalette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  accent2: string;
  onAccent: string;
}

/** Референс: стилевой рецепт по мотивам сайта известного бренда (без логотипов и чужих текстов). */
export interface CompReference {
  id: string;
  /** Название бренда-ориентира. */
  brand: string;
  /** Домен сайта-ориентира. */
  site: string;
  /** Короткое имя стиля. */
  label: string;
  /** Что берём из референса. */
  hint: string;
  tags: string[];
  theme: CompThemeId;
  palette: CompPalette;
  headingFont: string;
  bodyFont: string;
  headingWeight: number;
  headingCase: 'none' | 'upper';
  headingTracking: number;
  radius: number;
  button: 'solid' | 'outline' | 'pill';
  hero: CompHeroId;
  media: CompMediaId;
  density: CompDensityId;
}

/** Описание типа композиции и размеры его холста. */
export interface CompLayoutInfo {
  id: CompLayoutId;
  label: string;
  hint: string;
  w: number;
  h: number;
}

export const COMP_LAYOUTS: CompLayoutInfo[] = [
  { id: 'hero', label: 'Первый экран', hint: 'Шапка, заголовок, кнопки и медиа', w: 1440, h: 900 },
  { id: 'split', label: 'Сплит', hint: 'Две колонки: текст и крупное фото', w: 1440, h: 900 },
  { id: 'catalog', label: 'Каталог', hint: 'Сетка карточек товаров или услуг', w: 1440, h: 1040 },
  { id: 'portfolio', label: 'Портфолио', hint: 'Сетка кейсов и работ', w: 1440, h: 1040 },
  { id: 'pricing', label: 'Тарифы', hint: 'Три плана с выделенным средним', w: 1440, h: 1000 },
  { id: 'about', label: 'О компании', hint: 'Заявление, фото и цифры', w: 1440, h: 1000 },
  { id: 'app', label: 'Приложение', hint: 'Мокап интерфейса и текст', w: 1440, h: 900 },
  { id: 'promo', label: 'Промо-постер', hint: 'Квадратный постер с крупной типографикой', w: 1080, h: 1080 }
];

/** Контент композиции (тексты и фото), который подставляется в раскладку. */
export interface CompContent {
  brand: string;
  title: string;
  subtitle: string;
  cta: string;
  cta2: string;
  nav: string[];
  photo: string;
  gallery: string[];
}

/** Готовая композиция: холст W×H и узлы в локальных координатах (0..w, 0..h). */
export interface CompArt {
  layout: CompLayoutId;
  reference: string;
  title: string;
  w: number;
  h: number;
  background: string;
  nodes: SceneNode[];
}

/** Настройки композиции (плагин и окно-студия). */
export interface CompositionSettings {
  layout: CompLayoutId;
  reference: string;
  brand: string;
  title: string;
  subtitle: string;
  cta: string;
  photo: string;
  accent: string;
}
