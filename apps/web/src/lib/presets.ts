export interface StylePreset {
  id: string;
  name: string;
  hint: string;
  bg: string;
  surface: string;
  accent: string;
  text: string;
  font: string;
  radius: number;
  swatches: string[];
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'minimal',
    name: 'Минимализм',
    hint: 'Белый, чёрный, Helvetica',
    bg: '#FFFFFF',
    surface: '#F2F3F5',
    accent: '#14161A',
    text: '#14161A',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 8,
    swatches: ['#FFFFFF', '#F2F3F5', '#14161A', '#EDE82B']
  },
  {
    id: 'warm',
    name: 'Тёплый',
    hint: 'Кремовый и терракота',
    bg: '#FBF7F0',
    surface: '#F3E8DA',
    accent: '#E4572E',
    text: '#2E282A',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 14,
    swatches: ['#FBF7F0', '#F3E8DA', '#E4572E', '#2E282A']
  },
  {
    id: 'neon',
    name: 'Неон',
    hint: 'Чёрный, жёлтый, синий',
    bg: '#0B0B0B',
    surface: '#1A1A1A',
    accent: '#EDE82B',
    text: '#FFFFFF',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 4,
    swatches: ['#0B0B0B', '#1A1A1A', '#EDE82B', '#3B6EF5']
  },
  {
    id: 'corporate',
    name: 'Корпоративный',
    hint: 'Синий и сталь',
    bg: '#F4F6FB',
    surface: '#FFFFFF',
    accent: '#2F5FE0',
    text: '#14161A',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 10,
    swatches: ['#F4F6FB', '#FFFFFF', '#2F5FE0', '#14161A']
  },
  {
    id: 'pastel',
    name: 'Пастель',
    hint: 'Мягкий коралл и серый',
    bg: '#FDF6F8',
    surface: '#FCE9EC',
    accent: '#FF6B4A',
    text: '#3A3A44',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 18,
    swatches: ['#FDF6F8', '#FCE9EC', '#FF6B4A', '#3A3A44']
  },
  {
    id: 'editor',
    name: 'Редакторный',
    hint: 'Серый, акцент — синий',
    bg: '#F7F8FA',
    surface: '#FFFFFF',
    accent: '#3B6EF5',
    text: '#14161A',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 16,
    swatches: ['#F7F8FA', '#FFFFFF', '#3B6EF5', '#EDE82B']
  }
,
  {
    id: 'glass',
    name: 'Стекло',
    hint: 'Полупрозрачные панели и блики',
    bg: '#EAF2FF',
    surface: 'rgba(255,255,255,0.55)',
    accent: '#5B7CFA',
    text: '#16213A',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 22,
    swatches: ['#EAF2FF', '#FFFFFF', '#5B7CFA', '#16213A']
  },
  {
    id: 'bento',
    name: 'Бенто-сетка',
    hint: 'Плотные карточки, кислотный акцент',
    bg: '#0F1115',
    surface: '#1C1F26',
    accent: '#C6F24E',
    text: '#F4F6FA',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 20,
    swatches: ['#0F1115', '#1C1F26', '#C6F24E', '#F4F6FA']
  },
  {
    id: 'brutal',
    name: 'Брутализм',
    hint: 'Жёсткие рамки, без скруглений',
    bg: '#F4F1E8',
    surface: '#FFFFFF',
    accent: '#FF4D2E',
    text: '#0B0B0B',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 0,
    swatches: ['#F4F1E8', '#FFFFFF', '#FF4D2E', '#0B0B0B']
  },
  {
    id: 'swiss',
    name: 'Швейцарский стиль',
    hint: 'Сетка, Helvetica, красный акцент',
    bg: '#FFFFFF',
    surface: '#F0F0F0',
    accent: '#E4002B',
    text: '#111111',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 2,
    swatches: ['#FFFFFF', '#F0F0F0', '#E4002B', '#111111']
  },
  {
    id: 'dark',
    name: 'Тёмный премиум',
    hint: 'Графит и золото',
    bg: '#0B0D10',
    surface: '#161A20',
    accent: '#D6B26F',
    text: '#F2F0EB',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 12,
    swatches: ['#0B0D10', '#161A20', '#D6B26F', '#F2F0EB']
  },
  {
    id: 'gradient',
    name: 'Градиентный',
    hint: 'Фиолетовый перелив и мягкие формы',
    bg: '#F5F3FF',
    surface: '#EDE9FE',
    accent: '#7C3AED',
    text: '#1E1B4B',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 18,
    swatches: ['#F5F3FF', '#EDE9FE', '#7C3AED', '#1E1B4B']
  },
  {
    id: 'retro',
    name: 'Ретро-постер',
    hint: 'Тёплая бумага и кирпичный акцент',
    bg: '#F6E7C8',
    surface: '#F2D7A6',
    accent: '#D9482B',
    text: '#2B2A26',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 6,
    swatches: ['#F6E7C8', '#F2D7A6', '#D9482B', '#2B2A26']
  },
  {
    id: 'mono',
    name: 'Монохром',
    hint: 'Только серый и чёрный',
    bg: '#EDEDED',
    surface: '#DADADA',
    accent: '#111111',
    text: '#111111',
    font: 'Helvetica Neue, Helvetica, Arial, sans-serif',
    radius: 8,
    swatches: ['#EDEDED', '#DADADA', '#111111', '#5A5A5A']
  }
];


export interface Skill {
  id: string;
  name: string;
  hint: string;
  prompt: string;
}

export const SKILLS: Skill[] = [
  {
    id: 'landing',
    name: 'Лендинг',
    hint: 'экран 1440x900 с шапкой и CTA',
    prompt: 'Собери экран лендинга 1440x900: шапка с логотипом и навигацией, крупный заголовок, подзаголовок, блок из трёх преимуществ и кнопка CTA.'
  },
  {
    id: 'ui-kit',
    name: 'UI-кит',
    hint: 'кнопки, поля, карточки',
    prompt: 'Собери набор элементов интерфейса: кнопки (обычная, акцентная,ghost), поля ввода, карточку с изображением и заголовком, чекбоксы и переключатели.'
  },
  {
    id: 'slide',
    name: 'Презентация',
    hint: 'титульный слайд',
    prompt: 'Сделай титульный слайд презентации 1920x1080: заголовок, подзаголовок, автор, дата и место для логотипа.'
  },
  {
    id: 'mobile',
    name: 'Мобильный экран',
    hint: '390x844 под телефон',
    prompt: 'Сверстай мобильный экран 390x844: верхняя панель, заголовок, карточка с контентом, нижняя навигация из четырёх пунктов.'
  },
  {
    id: 'social',
    name: 'Пост',
    hint: 'карточка для соцсетей',
    prompt: 'Сделай карточку для поста 1080x1350: крупный заголовок, подпись, акцентная плашка и место для изображения.'
  }
];
