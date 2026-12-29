export type LibCategory =
  | 'styles'
  | 'shaders'
  | 'photo'
  | 'fonts'
  | 'colors'
  | 'assets'
  | 'plugins'
  | 'animations';

import { BUILTIN_PLUGINS } from '@panel/core';

export interface LibItem {
  id: string;
  name: string;
  hint: string;
  swatches?: string[];
  /** реальное фото-обложка карточки */
  photo?: string;
  /** css-фильтр для демонстрации эффекта на фото */
  filter?: string;
  /** применяется к документу сразу */
  apply?: {
    kind: 'style' | 'shader';
    preset?: string;
    gradient?: [string, string];
    radius?: number;
    glass?: number;
  };
  /** уходит в контекст запроса к ИИ */
  prompt?: string;
  /** id встроенного плагина: карточка применяет его к картинке на доске */
  plugin?: string;
  /** полное описание для окна карточки (если hint намеренно короткий) */
  detail?: string;
}

const P = (name: string) => '/photos/' + name + '.jpg';

/** Обложки встроенных плагинов — реальные фото. */
const PLUGIN_PHOTO: Record<string, string> = {
  plug_font_gen: 'camera',
  plug_frame_gen: 'interior2',
  plug_cms: 'interior',
  plug_anim: 'tech',
  plug_brandbook: 'interior2',
  plug_design_code: 'code',
  plug_composition: 'arch',
  plug_backdrop: 'product',
  plug_lettering: 'food',
  plug_insta_skill: 'portrait',
  plug_smart_bg: 'product',
  plug_smart_color: 'landscape',
  plug_object_shadow: 'headphones',
  plug_photo_retouch: 'portrait',
  plug_photo_style: 'camera',
  plug_hero_dark: 'tech',
  plug_cards_row: 'interior',
  plug_post_quote: 'coffee',
  plug_painting_ground: 'mountains'
};

/** Короткие подписи для карточек плагинов (полное описание — в окне карточки). */
const PLUGIN_HINT: Record<string, string> = {
  plug_hero_dark: 'Тёмный первый экран с кнопкой',
  plug_cards_row: 'Три равные карточки в ряд',
  plug_painting_ground: 'Грунт: свет и холодная тень',
  plug_post_quote: 'Квадратный пост с цитатой',
  plug_photo_retouch: 'Ретушь, тон и резкость фото',
  plug_photo_style: 'Редакционный стиль и зерно',
  plug_smart_bg: 'Вырезает объект с фото',
  plug_smart_color: 'Автоуровни и баланс белого',
  plug_object_shadow: 'Вырезает и добавляет тень',
  plug_font_gen: '8 шрифтовых стилей для текста',
  plug_frame_gen: '9 рамок вокруг фото',
  plug_cms: 'Блоки и сборка сайта',
  plug_anim: 'Векторные анимации слоёв',
  plug_brandbook: 'Бренд-бук на листах из 7 страниц',
  plug_design_code: 'Токены, аудит и единый стиль',
  plug_composition: '192 композиции по мотивам 24 брендов',
  plug_backdrop: '168 подложек под фото: 12 стилей и 14 схем',
  plug_lettering: 'Часть цветом, фото в буквах и праздничный декор',
  plug_insta_skill: 'Разбор поста и скилл для таких постов'
};

/** Раздел «Плагины» — настоящие встроенные плагины, а не заглушки. */
const PLUGIN_ITEMS: LibItem[] = BUILTIN_PLUGINS.map((p) => ({
  id: p.id,
  name: p.name,
  hint: PLUGIN_HINT[p.id] ?? p.description.split('.')[0],
  detail: p.description,
  photo: P(PLUGIN_PHOTO[p.id] ?? 'tech'),
  plugin: p.id
}));

export const LIBRARY: { category: LibCategory; title: string; items: LibItem[] }[] = [
  {
    category: 'styles',
    title: 'Стили',
    items: [
      { id: 'minimal', name: 'Минимализм', hint: 'Белый, чёрный, Helvetica', photo: P('interior2'), swatches: ['#FFFFFF', '#F2F3F5', '#14161A', '#EDE82B'], apply: { kind: 'style', preset: 'minimal' } },
      { id: 'warm', name: 'Тёплый', hint: 'Кремовый и терракота', photo: P('coffee'), swatches: ['#FBF7F0', '#F3E8DA', '#E4572E', '#2E282A'], apply: { kind: 'style', preset: 'warm' } },
      { id: 'neon', name: 'Неон', hint: 'Чёрный, жёлтый, синий', photo: P('headphones'), swatches: ['#0B0B0B', '#1A1A1A', '#EDE82B', '#3B6EF5'], apply: { kind: 'style', preset: 'neon' } },
      { id: 'corporate', name: 'Корпоративный', hint: 'Синий и сталь', photo: P('arch'), swatches: ['#F4F6FB', '#FFFFFF', '#2F5FE0', '#14161A'], apply: { kind: 'style', preset: 'corporate' } },
      { id: 'pastel', name: 'Пастель', hint: 'Мягкий коралл и серый', photo: P('portrait'), swatches: ['#FDF6F8', '#FCE9EC', '#FF6B4A', '#3A3A44'], apply: { kind: 'style', preset: 'pastel' } },
      { id: 'editor', name: 'Редакторный', hint: 'Серый, акцент — синий', photo: P('code'), swatches: ['#F7F8FA', '#FFFFFF', '#3B6EF5', '#EDE82B'], apply: { kind: 'style', preset: 'editor' } },
      { id: 'glass', name: 'Стекло', hint: 'Glassmorphism: полупрозрачные панели', photo: P('city'), swatches: ['#EAF2FF', '#FFFFFF', '#5B7CFA', '#16213A'], apply: { kind: 'style', preset: 'glass' } },
      { id: 'bento', name: 'Бенто-сетка', hint: 'Плотные карточки и кислотный акцент', photo: P('tech'), swatches: ['#0F1115', '#1C1F26', '#C6F24E', '#F4F6FA'], apply: { kind: 'style', preset: 'bento' } },
      { id: 'brutal', name: 'Брутализм', hint: 'Жёсткие рамки, без скруглений', photo: P('product'), swatches: ['#F4F1E8', '#FFFFFF', '#FF4D2E', '#0B0B0B'], apply: { kind: 'style', preset: 'brutal' } },
      { id: 'swiss', name: 'Швейцарский стиль', hint: 'Сетка, Helvetica, красный акцент', photo: P('arch'), swatches: ['#FFFFFF', '#F0F0F0', '#E4002B', '#111111'], apply: { kind: 'style', preset: 'swiss' } },
      { id: 'dark', name: 'Тёмный премиум', hint: 'Графит и золото', photo: P('mountains'), swatches: ['#0B0D10', '#161A20', '#D6B26F', '#F2F0EB'], apply: { kind: 'style', preset: 'dark' } },
      { id: 'gradient', name: 'Градиентный', hint: 'Фиолетовый перелив и мягкие формы', photo: P('landscape'), swatches: ['#F5F3FF', '#EDE9FE', '#7C3AED', '#1E1B4B'], apply: { kind: 'style', preset: 'gradient' } },
      { id: 'retro', name: 'Ретро-постер', hint: 'Тёплая бумага и кирпичный акцент', photo: P('camera'), swatches: ['#F6E7C8', '#F2D7A6', '#D9482B', '#2B2A26'], apply: { kind: 'style', preset: 'retro' } },
      { id: 'mono', name: 'Монохром', hint: 'Только серый и чёрный', photo: P('portrait2'), swatches: ['#EDEDED', '#DADADA', '#111111', '#5A5A5A'], apply: { kind: 'style', preset: 'mono' } }
    ]
  },
  {
    category: 'shaders',
    title: 'Эффекты',
    items: [
      { id: 'soft-gradient', name: 'Мягкий градиент', hint: '135°, два тона', photo: P('landscape'), swatches: ['#EDE82B', '#FF6B4A'], apply: { kind: 'shader', gradient: ['#EDE82B', '#FF6B4A'], radius: 16 } },
      { id: 'glass', name: 'Матовое стекло', hint: 'Полупрозрачно, подложка размыта', photo: P('city'), swatches: ['#FFFFFF', '#E8EAEF'], apply: { kind: 'shader', gradient: ['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.85)'], radius: 20, glass: 18 } },
      { id: 'ink', name: 'Чернила', hint: 'Тёмный графит', photo: P('tech'), swatches: ['#14161A', '#3A3A44'], apply: { kind: 'shader', gradient: ['#14161A', '#3A3A44'], radius: 12 } },
      { id: 'sand', name: 'Песок', hint: 'Тёплые тона', photo: P('mountains'), swatches: ['#FBF7F0', '#E4572E'], apply: { kind: 'shader', gradient: ['#FBF7F0', '#E4572E'], radius: 18 } },
      { id: 'sky', name: 'Небо', hint: 'Холодный переход', photo: P('nature'), swatches: ['#F4F6FB', '#3B6EF5'], apply: { kind: 'shader', gradient: ['#F4F6FB', '#3B6EF5'], radius: 16 } },
      { id: 'mesh', name: 'Меш-градиент', hint: 'Переливы фиолетового и бирюзы', photo: P('landscape'), swatches: ['#7C3AED', '#22D3EE'], apply: { kind: 'shader', gradient: ['#7C3AED', '#22D3EE'], radius: 20, glass: 30 } },
      { id: 'sunset', name: 'Закат', hint: 'Оранжево-коралловый перелив', photo: P('mountains'), swatches: ['#FF9966', '#FF5E62'], apply: { kind: 'shader', gradient: ['#FF9966', '#FF5E62'], radius: 16 } },
      { id: 'grain', name: 'Плёнка', hint: 'Тёмное зерно и мягкие тени', photo: P('camera'), swatches: ['#2A2A2A', '#6B6B73'], apply: { kind: 'shader', gradient: ['#2A2A2A', '#6B6B73'], radius: 8 } },
      { id: 'aurora', name: 'Аврора', hint: 'Изумруд и фиолет', photo: P('nature'), swatches: ['#00C9A7', '#845EC2'], apply: { kind: 'shader', gradient: ['#00C9A7', '#845EC2'], radius: 18, glass: 12 } },
      { id: 'lemon', name: 'Цитрус', hint: 'Жёлтый и коралл', photo: P('food'), swatches: ['#F9D423', '#FF4E50'], apply: { kind: 'shader', gradient: ['#F9D423', '#FF4E50'], radius: 14 } },
      { id: 'frost', name: 'Мороз', hint: 'Ледяной голубой', photo: P('mountains'), swatches: ['#E0F7FF', '#7DD3FC'], apply: { kind: 'shader', gradient: ['#E0F7FF', '#7DD3FC'], radius: 22, glass: 10 } }
    ]
  },
  {
    category: 'photo',
    title: 'Обработка фото',
    items: [
      { id: 'retouch', name: 'Ретушь портрета', hint: 'Кожа, глаза, лёгкая цветокоррекция', photo: P('portrait'), swatches: ['#D9A78C', '#F1D3C1'], prompt: 'Обработай портрет: аккуратная ретушь кожи без пластики, подчеркни глаза, лёгкая цветокоррекция в тёплых тонах.' },
      { id: 'bg-remove', name: 'Удаление фона', hint: 'Вырезать объект и заменить фон', photo: P('product'), swatches: ['#E6E6EA', '#FFFFFF'], prompt: 'Вырежи объект с фотографии и замени фон на чистый градиент или однотонный цвет под стиль макета.' },
      { id: 'recolor', name: 'Перекраска оттенка', hint: 'Зелёный → синий, любой сдвиг цвета', photo: P('food'), filter: 'hue-rotate(150deg) saturate(1.1)', swatches: ['#2E8B57', '#2E5BB0'], prompt: 'Перекрась выбранный оттенок на фотографии (например, зелёный в синий), не трогая остальные цвета.' },
      { id: 'color-grade', name: 'Цветокоррекция', hint: 'Баланс белого, свет и тень', photo: P('landscape'), filter: 'contrast(1.12) saturate(1.25)', swatches: ['#FFB347', '#3A6EA5'], prompt: 'Сделай цветокоррекцию: выровняй баланс белого, добавь контраст, тёплые света и холодные тени.' },
      { id: 'film', name: 'Плёнка', hint: 'Зерно, мягкие тени, тёплые блики', photo: P('camera'), filter: 'sepia(0.35) contrast(1.08) saturate(0.9)', swatches: ['#C8A165', '#4A3B2A'], prompt: 'Стилизуй фото под плёнку: добавь зерно, мягкие тени и тёплые блики, чуть приглуши насыщенность.' },
      { id: 'duotone', name: 'Дуотон', hint: 'Два цвета и контрастная подложка', photo: P('portrait2'), filter: 'grayscale(1) contrast(1.25)', swatches: ['#5B3DF5', '#FF7A59'], prompt: 'Переведи фото в дуотон из двух цветов палитры с высоким контрастом, подложка — второй цвет.' },
      { id: 'bw', name: 'Чёрно-белое', hint: 'Контрастная ч/б классика', photo: P('arch'), filter: 'grayscale(1) contrast(1.2)', swatches: ['#111111', '#F5F5F5'], prompt: 'Сделай контрастную чёрно-белую версию фото: глубокие тени, светлые блики, без сепии.' },
      { id: 'sharpen', name: 'Апскейл и резкость', hint: 'Увеличить 2× и вернуть детали', photo: P('tech'), filter: 'contrast(1.1) saturate(1.1)', swatches: ['#22D3EE', '#7C3AED'], prompt: 'Увеличь фото в 2 раза и повысь резкость: подтяни микродетали, убери шум и артефакты сжатия.' }
    ]
  },
  {
    category: 'fonts',
    title: 'Подбор шрифта',
    items: [
      { id: 'font-pair', name: 'Шрифтовая пара', hint: 'Заголовок + текст, которые сочетаются', photo: P('interior'), swatches: ['#111111', '#6B6B73'], prompt: 'Подбери шрифтовую пару: выразительный заголовок и нейтральный текст, проверь кириллицу и сочетаемость по контрасту.' },
      { id: 'font-mood', name: 'Характер шрифта', hint: 'Строгий, дружелюбный, премиальный', photo: P('portrait'), swatches: ['#E4572E', '#2E282A'], prompt: 'Определи характер проекта и подбери шрифт под настроение: строгий, дружелюбный или премиальный.' },
      { id: 'font-scale', name: 'Типографическая шкала', hint: 'Модуль 1.25, шесть ступеней', photo: P('code'), swatches: ['#3B6EF5', '#111111'], prompt: 'Построй типографическую шкалу с модулем 1.25: шесть размеров от подписи до заголовка, задай межстрочные интервалы.' },
      { id: 'font-cyr', name: 'Кириллица в вебе', hint: 'Поддержка кириллицы и переносов', photo: P('city'), swatches: ['#0EA5E9', '#111111'], prompt: 'Проверь шрифт на кириллицу: все глифы, переносы и кавычки-ёлочки, размеры и читаемость на мобильном.' },
      { id: 'font-contrast', name: 'Контрастная пара', hint: 'Жирный заголовок + лёгкий текст', photo: P('product'), swatches: ['#111111', '#8A8A93'], prompt: 'Сделай контрастную типографику: очень жирный заголовок и лёгкий текст с большим межстрочным интервалом.' },
      { id: 'font-poster', name: 'Постерная типографика', hint: 'Огромный кегль и тесный трекинг', photo: P('mountains'), swatches: ['#FF4D2E', '#111111'], prompt: 'Сделай постерную типографику: огромный кегль, тесный трекинг, заголовок в 2–3 строки на всю ширину.' }
    ]
  },
  {
    category: 'colors',
    title: 'Подбор цвета',
    items: [
      { id: 'palette-photo', name: 'Палитра из фото', hint: 'Пять цветов прямо из снимка', photo: P('food'), swatches: ['#E4572E', '#F5A524', '#30A46C', '#2E282A', '#FBF7F0'], prompt: 'Извлеки палитру из 5 главных цветов фотографии и используй её для фона, текста и акцентов.' },
      { id: 'palette-harmony', name: 'Цветовая гармония', hint: 'Комплиментарная, аналоговая, триада', photo: P('landscape'), swatches: ['#FF7A59', '#2E5BB0', '#F9D423'], prompt: 'Построй цветовую гармонию от базового цвета: комплиментарную пару, аналоговую схему или триаду.' },
      { id: 'palette-603010', name: 'Правило 60-30-10', hint: 'База, вторичный цвет, акцент', photo: P('interior'), swatches: ['#F3E8DA', '#2E282A', '#E4572E'], prompt: 'Распредели цвета по правилу 60-30-10: 60% база, 30% вторичный, 10% акцент.' },
      { id: 'palette-contrast', name: 'Контраст WCAG', hint: 'Проверка AA и AAA по ролям', photo: P('arch'), swatches: ['#0B0B0B', '#FFFFFF'], prompt: 'Проверь контраст текста и фона по WCAG AA и AAA для всех ролей, подбери ближайшие допустимые оттенки.' },
      { id: 'palette-dark', name: 'Тёмная палитра', hint: 'Поверхности и акценты для тьмы', photo: P('tech'), swatches: ['#0B0D10', '#161A20', '#C6F24E'], prompt: 'Собери тёмную палитру: три уровня поверхностей, приглушённый текст и яркий акцент без «светящихся» серых.' },
      { id: 'palette-mood', name: 'Цветовое настроение', hint: 'Тёплое, холодное или нейтральное', photo: P('coffee'), swatches: ['#FBF7F0', '#C8A165', '#3A2A1E'], prompt: 'Подбери температуру палитры под настроение: тёплое, холодное или нейтральное, с 3–4 оттенками.' }
    ]
  },
  {
    category: 'assets',
    title: 'Ассеты',
    items: [
      { id: 'icons-line', name: 'Линейные иконки', hint: 'Набор из 1200 иконок, единый вес', photo: P('code'), swatches: ['#14161A', '#6B7280'], prompt: 'Используй линейные иконки единого веса и размера (24px), без заливки, цвет #14161A.' },
      { id: 'icons-filled', name: 'Плотные иконки', hint: 'Залитые формы, скругления 12px', photo: P('tech'), swatches: ['#3B6EF5', '#EDE82B'], prompt: 'Используй плотные залитые иконки со скруглением 12px, акцент #3B6EF5.' },
      { id: 'illustrations', name: 'Иллюстрации', hint: 'Плоские векторные сцены', photo: P('nature'), swatches: ['#E4572E', '#F5A524', '#30A46C'], prompt: 'Используй плоские векторные иллюстрации без градиентов, 2–3 цвета.' },
      { id: 'photos', name: 'Фотографии', hint: 'Жёсткая сетка, 4:5 и 16:9', photo: P('camera'), swatches: ['#8B909B', '#E8EAEF'], prompt: 'Используй фотографии в сетке 4:5 или 16:9 с одинаковой обработкой.' },
      { id: 'logos', name: 'Логотипы', hint: 'Монохром, безопасные зоны', photo: P('product'), swatches: ['#FFFFFF', '#14161A'], prompt: 'Логотип всегда монохромный, с выклюжкой на 24px и полями не меньше 16px.' }
    ]
  },
  {
    category: 'plugins',
    title: 'Плагины',
    items: PLUGIN_ITEMS
  },
  {
    category: 'animations',
    title: 'Анимации',
    items: [
      { id: 'fade-up', name: 'Появление снизу', hint: 'fade + 12px, 240ms', photo: P('landscape'), prompt: 'Анимация появления: fadeIn + сдвиг снизу 12px, 240ms, ease-out.' },
      { id: 'soft-zoom', name: 'Мягкий зум', hint: 'scale 0.98 → 1', photo: P('portrait'), prompt: 'Анимация появления: масштаб от 0.98 к 1 за 220ms с плавным ускорением.' },
      { id: 'stagger', name: 'Каскад', hint: 'шаг 60ms между блоками', photo: P('food'), prompt: 'Блоки появляются каскадом с шагом 60ms между элементами.' },
      { id: 'hover', name: 'Ховер', hint: 'подъём 2px, тень', photo: P('product'), prompt: 'На ховере блок поднимается на 2px и добавляет мягкую тень, переход 160ms.' },
      { id: 'pulse', name: 'Пульс акцента', hint: 'масштаб 1.02 по циклу', photo: P('headphones'), prompt: 'Акцентный элемент пульсирует: масштаб 1.02 в цикле 2s, плавно.' },
      { id: 'reveal', name: 'Маска-раскрытие', hint: 'вырез снизу вверх', photo: P('mountains'), prompt: 'Раскрытие блока маской снизу вверх за 320ms с кривой ease-in-out.' }
    ]
  }
];
