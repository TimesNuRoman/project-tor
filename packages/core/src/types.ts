export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'color-dodge'
  | 'color-burn'
  | 'darken'
  | 'lighten'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'soft-light',
  'hard-light',
  'color-dodge',
  'color-burn',
  'darken',
  'lighten',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity'
];

export type NodeType =
  | 'frame'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'path'
  | 'text'
  | 'image'
  | 'group'
  | 'polygon'
  | 'star';

export interface Paint {
  /** CSS color or gradient, null = no paint */
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
}

import type { CmsSettings } from './cms-kit';
import type { KitCustom } from './kit';
import type { NodeAnim } from './animation';
import type { BrandBookSettings } from './brandbook';
import type { DesignCode } from './designCode';
import type { CompositionSettings } from './comp-types';
import type { BackdropSettings } from './backdrops';
import type { LetteringSettings } from './lettering';
import type { FontGenRecipe } from './fontgen';

export interface BaseNode extends Paint {
  id: string;
  type: NodeType;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  radius: number;
  /** Размытие подложки (backdrop blur) в пикселях — эффект матового стекла. */
  glass?: number;
  /** CSS-фильтр изображения: grayscale(1) sepia(1) blur(4px) brightness(1.2) contrast(1.1) saturate(1.4). */
  filters?: string;
  /** Зеркало по горизонтали / вертикали. */
  flipX?: boolean;
  flipY?: boolean;
  /** Кадрирование изображения: увеличение и смещение. */
  zoom?: number;
  offsetX?: number;
  offsetY?: number;
  /** Сдвиг (skew) по горизонтали и вертикали, градусы. */
  skewX?: number;
  skewY?: number;
  /** Межбуквенный интервал (текст). */
  letterSpacing?: number;
  /** Капс в тексте. */
  uppercase?: boolean;
  /** Заливка букв фотографией (текст): адрес картинки. */
  fillImage?: string;
  /** Метка узла, созданного/оформленного генератором плагина. */
  gen?: {
    kind: 'fonts' | 'frames' | (string & {});
    /** Для рамок — id узлов-целей; пусто — демо-область. */
    of?: string[];
    /** Для текста — базовый кегль и применённый масштаб. */
    baseSize?: number;
    scale?: number;
    /** Узел — пример (заголовок или демо-область), а не пользовательский контент. */
    example?: boolean;
    [key: string]: unknown;
  };
  /** Тень: CSS drop-shadow(x y blur color). */
  shadow?: string;
  /** Пунктир обводки. */
  dash?: string;
  /** Путь хранится в локальных координатах узла. */
  pathLocal?: boolean;
  /** Число сторон многоугольника. */
  sides?: number;
  /** Число лучей звезды. */
  points?: number;
  /** Доля внутреннего радиуса звезды (0.4 — классическая). */
  innerRatio?: number;
  /** Режим смешивания с нижними слоями — для лессировки. */
  blend?: BlendMode;
  /** Слой, которому принадлежит узел. */
  layerId?: string;
  /** Блок CMS-плагина: id блока и страница сайта, к которой он относится. */
  cms?: { block: string; page: string };
  /** Векторная анимация узла: эффект, время, плавность, цикл. */
  anim?: NodeAnim;
}

export interface TextNode extends BaseNode {
  type: 'text';
  text: string;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  /** Рецепт сгенерированного шрифта: по нему шрифт собирается заново при открытии. */
  fontGen?: FontGenRecipe;
}

export interface ImageNode extends BaseNode {
  type: 'image';
  src: string;
  /** Как картинка вписывается в рамку. */
  fit?: 'cover' | 'contain';
}

export interface PathNode extends BaseNode {
  type: 'path';
  d: string;
}

export interface ContainerNode extends BaseNode {
  type: 'frame' | 'group';
  children: SceneNode[];
}

export type SceneNode =
  | TextNode
  | ImageNode
  | PathNode
  | ContainerNode
  | (BaseNode & { type: 'rect' | 'ellipse' | 'line' | 'polygon' | 'star' });

export interface DocSize {
  w: number;
  h: number;
}

export interface Note {
  id: string;
  /** кто записал */
  agent: string;
  text: string;
  at: number;
  /** теги: по ним ищут и фильтруют (нижний регистр, без #) */
  tags?: string[];
  /** закреплена: всегда показывается агенту в контексте доски */
  pinned?: boolean;
  /** закрыта: вопрос/задача решены (в контекст не попадает, но остаётся в списке) */
  done?: boolean;
  /** когда закрыли */
  doneAt?: number;
  /** когда заметку последний раз правили */
  updatedAt?: number;
}

/** Часть страницы (блок сайта): свой HTML, CSS и JS. */
export interface CodePartBlock {
  id: string;
  name: string;
  html: string;
  css: string;
  js: string;
}

/** Исходник листа в режиме кода: страница целиком либо собранная из частей. */
export interface SheetCode {
  html: string;
  css: string;
  js: string;
  /** Части страницы; если заданы — html/css/js собраны из них по порядку. */
  parts?: CodePartBlock[];
}

export interface Sheet {
  id: string;
  name: string;
  w: number;
  h: number;
  background: string;
  nodes: SceneNode[];
  /** Код страницы. Пока он есть, лист рисуется кодом, а блоки скрыты. */
  code?: SheetCode;
}

export interface Layer {
  id: string;
  /** Название слоя. */
  name: string;
  /** Режим смешивания слоя с нижними. */
  blend: BlendMode;
  /** Плотность слоя 0..1. */
  opacity: number;
  /** Видимость слоя. */
  visible: boolean;
  /** Заблокирован ли слayer. */
  locked: boolean;
  /** id узла-маски: рисовать слой только внутри этой фигуры. */
  maskId?: string;
}

export interface Document {
  version: 1;
  size: DocSize;
  background: string;
  nodes: SceneNode[];
  /** Листы документа. Активный лист хранится в doc.nodes. */
  sheets?: Sheet[];
  activeSheetId?: string;
  /** Заметки и жалобы агентов — отдельный список, не в чате. */
  notes?: Note[];
  /** Свои компоненты кита и форки встроенных (агент создаёт и правит). */
  kit?: KitCustom[];
  /** Слои: своя плотность, blend-режим и маска для всей группы узлов. */
  layers?: Layer[];
  /** Настройки CMS-плагина: название, тема, SEO, контакты, соцсети. */
  cms?: Partial<CmsSettings>;
  /** Настройки бренд-бука: название, палитра, шрифты, разделы. */
  brandbook?: Partial<BrandBookSettings>;
  /** Дизайн-код проекта: токены палитры, типографики и шкал. */
  designCode?: DesignCode;
  /** Последняя выбранная дизайнерская композиция: тип, референс, тексты и фото. */
  composition?: Partial<CompositionSettings>;
  /** Последняя выбранная подложка для фото: стиль, схема, формат и фото. */
  backdrop?: Partial<BackdropSettings>;
  /** Последняя кастомизация шрифта: окрашивание части, фото в буквах, декор. */
  lettering?: Partial<LetteringSettings>;
}

export const DOC_VERSION = 1 as const;
