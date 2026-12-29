import type { Plugin } from './plugins';
import { targetParam } from './plugins-data-photo-common';
import { PHOTO_TONE_PLUGINS } from './plugins-data-photo-tone';
import { PHOTO_SELECT_PLUGINS } from './plugins-data-photo-select';
import { PHOTO_ART_PLUGINS } from './plugins-data-photo-art';

const T = 1700000000000;
const T2 = 1766534400000;

/** Встроенные фото-плагины: ретушь, стиль, умные операции над картинкой на доске. */
export const PHOTO_PLUGINS: Plugin[] = [
  ...PHOTO_TONE_PLUGINS,
  ...PHOTO_SELECT_PLUGINS,
  ...PHOTO_ART_PLUGINS,
  {
    id: 'plug_photo_retouch',
    name: 'Ретушь и удаление фона',
    description:
      'Снимает фон с фотографии, выравнивает тон и подтягивает резкость. Работает по картинке на доске.',
    when: 'ретушь, удаление фона, убрать задний план, почистить фото, фотошоп',
    icon: { kind: 'emoji', value: '🩹' },
    ops: [
      {
        op: 'photo',
        action: 'retouch',
        target: '{{target}}',
        remove: '{{remove}}',
        color: '{{bg_color}}',
        tolerance: '{{tolerance}}',
        feather: '{{feather}}',
        contrast: '{{contrast}}',
        saturation: '{{saturation}}',
        sharpen: '{{sharpen}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'remove',
        label: 'Фон',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'Авто (фон от краёв)' },
          { value: 'color', label: 'По цвету' },
          { value: 'none', label: 'Не трогать фон' }
        ],
        hint: '«Авто» снимает связанный с краями фон. «По цвету» удаляет всё близкое к выбранному цвету по всей картинке — годится для ровного фона.'
      },
      {
        id: 'bg_color',
        label: 'Цвет фона',
        type: 'color',
        default: '#ffffff',
        dependsOn: { id: 'remove', in: ['color'] },
        hint: 'Цвет, который считается фоном в режиме «По цвету».'
      },
      {
        id: 'tolerance',
        label: 'Допуск к фону',
        type: 'range',
        default: 42,
        min: 0,
        max: 120,
        step: 2,
        hint: '0 — только точный цвет; 40–60 — обычный фон с шумом; выше — захватывает похожие оттенки объекта.'
      },
      {
        id: 'feather',
        label: 'Сглаживание края',
        type: 'range',
        default: 1,
        min: 0,
        max: 4,
        step: 1,
        hint: 'Проходы сглаживания маски: 0 — без сглаживания, 1–2 обычно достаточно. Альфа края остаётся чёткой, без полупрозрачности.'
      },
      {
        id: 'contrast',
        label: 'Контраст',
        type: 'range',
        default: 0.08,
        min: -0.5,
        max: 0.5,
        step: 0.01,
        hint: 'Применяется после снятия фона; 0 — не менять.'
      },
      {
        id: 'saturation',
        label: 'Насыщенность',
        type: 'range',
        default: 0.05,
        min: -0.5,
        max: 0.5,
        step: 0.01,
        hint: 'Применяется после снятия фона; 0 — не менять, отрицательное — приглушить.'
      },
      {
        id: 'sharpen',
        label: 'Резкость',
        type: 'range',
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Нерезкая маска; выше 0.6 появляются светлые ореолы у контрастных краёв.'
      }
    ],
    presets: [
      {
        id: 'standard',
        label: 'Базовый',
        hint: 'Ровно текущее поведение плагина.',
        values: {
          remove: 'auto',
          bg_color: '#ffffff',
          tolerance: 42,
          feather: 1,
          contrast: 0.08,
          saturation: 0.05,
          sharpen: 0.35
        }
      },
      {
        id: 'portrait',
        label: 'Портрет',
        hint: 'Край мягче, резкость чуть выше — для лица.',
        values: {
          remove: 'auto',
          bg_color: '#ffffff',
          tolerance: 46,
          feather: 2,
          contrast: 0.06,
          saturation: 0.04,
          sharpen: 0.45
        }
      },
      {
        id: 'product',
        label: 'Товар на белом',
        hint: 'Удаляет всё близкое к белому по кадру. Тень под товаром может остаться — подними допуск.',
        values: {
          remove: 'color',
          bg_color: '#ffffff',
          tolerance: 24,
          feather: 1,
          contrast: 0.1,
          saturation: 0.08,
          sharpen: 0.55
        }
      },
      {
        id: 'soft',
        label: 'Мягкий тон',
        hint: 'Спокойная коррекция без «звона» резкости.',
        values: {
          remove: 'auto',
          bg_color: '#ffffff',
          tolerance: 42,
          feather: 2,
          contrast: 0.03,
          saturation: 0.02,
          sharpen: 0.15
        }
      },
      {
        id: 'nocut',
        label: 'Без снятия фона',
        hint: 'Оставить фон, поправить только тон и резкость.',
        values: {
          remove: 'none',
          bg_color: '#ffffff',
          tolerance: 42,
          feather: 1,
          contrast: 0.08,
          saturation: 0.05,
          sharpen: 0.35
        }
      }
    ],
    finish:
      'Проверь результат через photo action=analyze. Если фон сложный — уточни remove=color с цветом фона.',
    tags: ['фото', 'ретушь', 'фон', 'обработка'],
    author: 'builtin',
    version: 2,
    changelog: [T2 + ' — настройки и пресеты, композитное действие retouch'],
    createdAt: T,
    updatedAt: T2
  },
  {
    id: 'plug_photo_style',
    name: 'Стиль фото',
    description:
      'Тонирует фотографию в редакционный стиль и добавляет зерно. Быстрый пресет вместо ручной коррекции.',
    when: 'стиль фото, тонировка, пресет для фото, editorial, журнальный стиль',
    icon: { kind: 'emoji', value: '🎞️' },
    ops: [
      {
        op: 'photo',
        action: 'style',
        target: '{{target}}',
        style: '{{style}}',
        grade: { contrast: '{{contrast}}', grain: '{{grain}}' }
      }
    ],
    params: [
      targetParam(),
      {
        id: 'style',
        label: 'Стиль',
        type: 'select',
        default: 'editorial',
        options: [
          { value: 'editorial', label: 'Редакционный' },
          { value: 'noir', label: 'Нуар' },
          { value: 'sepia', label: 'Сепия' },
          { value: 'bleach', label: 'Белила' },
          { value: 'faded', label: 'Выцветшее' },
          { value: 'warm', label: 'Тёплое' },
          { value: 'cold', label: 'Холодное' },
          { value: 'cinematic', label: 'Кинематограф' },
          { value: 'dreamy', label: 'Мечта' },
          { value: 'retro', label: 'Ретро' }
        ],
        hint: 'Стиль накладывается на текущую картинку. Повторное применение накладывает ещё один стиль поверх.'
      },
      {
        id: 'grain',
        label: 'Зерно после стиля',
        type: 'range',
        default: 0.12,
        min: 0,
        max: 0.5,
        step: 0.01,
        hint: 'Добавляется к зерну самого стиля: у «Нуар» и «Ретро» оно уже есть.'
      },
      {
        id: 'contrast',
        label: 'Контраст после стиля',
        type: 'range',
        default: 0.06,
        min: -0.4,
        max: 0.4,
        step: 0.01,
        hint: 'Подстройка после стиля; 0 — не менять.'
      }
    ],
    presets: [
      {
        id: 'editorial',
        label: 'Редакционный',
        hint: 'Нейтральный свет, мягкий контраст, лёгкое зерно — как по умолчанию.',
        values: { style: 'editorial', grain: 0.12, contrast: 0.06 }
      },
      {
        id: 'noir',
        label: 'Нуар',
        hint: 'Чёрно-белое с глубокими тенями и виньеткой.',
        values: { style: 'noir', grain: 0.08, contrast: 0.08 }
      },
      {
        id: 'film',
        label: 'Плёнка',
        hint: 'Приглушённый плёночный тон; зерно уже есть в стиле, добавка небольшая.',
        values: { style: 'retro', grain: 0.08, contrast: 0.03 }
      },
      {
        id: 'cinematic',
        label: 'Кинематограф',
        hint: 'Холодные тени, тёплые света, мягкое свечение.',
        values: { style: 'cinematic', grain: 0.08, contrast: 0.05 }
      },
      {
        id: 'sepia',
        label: 'Сепия',
        hint: 'Тёплый монохром.',
        values: { style: 'sepia', grain: 0.1, contrast: 0.05 }
      }
    ],
    finish: 'Если стиль не подошёл — предложи другой пресет: editorial, noir, sepia, bleach, cinematic, retro.',
    tags: ['фото', 'стиль', 'пресет', 'тона'],
    author: 'builtin',
    version: 2,
    changelog: [T2 + ' — настройки, пресеты и подстройка grade одним шагом'],
    createdAt: T,
    updatedAt: T2
  },
  {
    id: 'plug_smart_bg',
    name: 'Умное удаление фона',
    description:
      'Вырезает объект с фото нейросетью прямо в браузере (модель ORMBG): понимает, где предмет, а где фон, даже если они близки по цвету, и оставляет мягкий край. Запасной быстрый алгоритм по цветам периметра работает без загрузки модели.',
    when: 'умно удалить фон, вырезать объект, убрать задний план, смарт-фото, замена фона, вырезать предмет',
    icon: { kind: 'emoji', value: '✂️' },
    sheetHint: 'Нейросеть скачивается один раз (около 42 МБ) и остаётся в кэше браузера; дальше фон снимается без сети.',
    ops: [
      {
        op: 'photo',
        action: 'smart_bg',
        target: '{{target}}',
        engine: '{{engine}}',
        tolerance: '{{tolerance}}',
        feather: '{{feather}}',
        defringe: '{{defringe}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'engine',
        label: 'Движок',
        type: 'select',
        default: 'neural',
        options: [
          { value: 'neural', label: 'Нейросеть · точнее' },
          { value: 'color', label: 'По цветам · быстро, без загрузки' }
        ],
        hint: 'Нейросеть выделяет предмет по смыслу; алгоритм по цветам — мгновенный, но путается на близких к фону цветах.'
      },
      {
        id: 'tolerance',
        label: 'Допуск к фону',
        type: 'range',
        default: 6,
        min: 0,
        max: 30,
        step: 1,
        dependsOn: { id: 'engine', in: ['color'] },
        hint: 'Для движка по цветам: добавка к допуску цветов периметра. 0 — только точные цвета; 10–20 — пёстрый фон.'
      },
      {
        id: 'feather',
        label: 'Сглаживание края',
        type: 'range',
        default: 2,
        min: 0,
        max: 6,
        step: 1,
        dependsOn: { id: 'engine', in: ['color'] },
        hint: 'Для движка по цветам: проходы сглаживания маски. 0 — резкий край, 4–6 — мягче.'
      },
      {
        id: 'defringe',
        label: 'Чистить цветную кайму',
        type: 'toggle',
        default: true,
        hint: 'Убирает цвет фона с полупрозрачных пикселей на краю объекта.'
      }
    ],
    presets: [
      {
        id: 'neural',
        label: 'Нейросеть',
        hint: 'Точное вырезание предмета: сложный фон, тени, близкие цвета.',
        values: { engine: 'neural', defringe: true }
      },
      {
        id: 'clean',
        label: 'Чистый фон',
        hint: 'Быстро и без загрузки: ровный однотонный фон.',
        values: { engine: 'color', tolerance: 6, feather: 2, defringe: true }
      },
      {
        id: 'busy',
        label: 'Пёстрый фон',
        hint: 'Быстрый движок: стена с тенью, небо и земля, лёгкий градиент.',
        values: { engine: 'color', tolerance: 14, feather: 2, defringe: true }
      },
      {
        id: 'hard',
        label: 'Жёсткий край',
        hint: 'Быстрый движок, чёткий контур без размытия: логотипы и предметы.',
        values: { engine: 'color', tolerance: 4, feather: 0, defringe: true }
      },
      {
        id: 'soft',
        label: 'Мягкий край',
        hint: 'Быстрый движок, мягкий переход на краю.',
        values: { engine: 'color', tolerance: 8, feather: 5, defringe: true }
      },
      {
        id: 'nodefringe',
        label: 'Без чистки каймы',
        hint: 'Оставить исходные цвета края, если чистка съедает детали.',
        values: { engine: 'color', tolerance: 6, feather: 2, defringe: false }
      }
    ],
    finish: 'Проверь результат через view_canvas: если край задет — переключи движок или добавь tolerance у быстрого алгоритма.',
    tags: ['фото', 'фон', 'вырезать', 'обработка'],
    author: 'builtin',
    version: 3,
    changelog: [T2 + ' — настройки, пресеты и защита от повторного снятия', T2 + ' — нейросетевой движок ORMBG и запасной алгоритм по цветам'],
    createdAt: T,
    updatedAt: T2
  },
  {
    id: 'plug_smart_color',
    name: 'Умная коррекция цвета',
    description:
      'Автоматически выравнивает баланс белого, растягивает света и тени, поднимает тёмный или пересвеченный кадр и аккуратно подтягивает приглушённые цвета.',
    when: 'улучшить цвет, цветокоррекция, автоматически поправить фото, тусклое или тёмное фото, баланс белого',
    icon: { kind: 'emoji', value: '🎨' },
    ops: [
      {
        op: 'photo',
        action: 'auto_color',
        target: '{{target}}',
        strength: '{{strength}}',
        vibrance: '{{vibrance}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'strength',
        label: 'Сила коррекции',
        type: 'range',
        default: 0.85,
        min: 0,
        max: 1,
        step: 0.05,
        hint: '0 — не менять; 0.5 — мягко; 1 — максимально выровнять баланс и свет.'
      },
      {
        id: 'vibrance',
        label: 'Подтянуть приглушённые цвета',
        type: 'toggle',
        default: true,
        hint: 'Аккуратно поднимает насыщенность только у приглушённых снимков. Выключи для сдержанного цвета.'
      }
    ],
    presets: [
      {
        id: 'auto',
        label: 'Авто',
        hint: 'Как по умолчанию: баланс белого, уровни, гамма, лёгкая вибрация.',
        values: { strength: 0.85, vibrance: true }
      },
      {
        id: 'gentle',
        label: 'Мягко',
        hint: 'Половина силы — когда кадр почти ровный.',
        values: { strength: 0.5, vibrance: true }
      },
      {
        id: 'max',
        label: 'Максимум',
        hint: 'Для тусклых, недоэкспонированных или пересвеченных кадров.',
        values: { strength: 1, vibrance: true }
      },
      {
        id: 'no_vibrance',
        label: 'Без насыщенности',
        hint: 'Только свет и баланс белого, цвет не трогаем.',
        values: { strength: 0.85, vibrance: false }
      }
    ],
    finish: 'Если кадр стал слишком тёплым или холодным — добавь adjust с temperature ±0.1 и saturation ±0.05.',
    tags: ['фото', 'цвет', 'коррекция', 'обработка'],
    author: 'builtin',
    version: 2,
    changelog: [T2 + ' — настройки, пресеты и проверка «ничего не изменилось»'],
    createdAt: T,
    updatedAt: T2
  },
  {
    id: 'plug_object_shadow',
    name: 'Умная тень объекта',
    description:
      'Вырезает объект с фото (если фон ещё не снят) и добавляет под него мягкую падающую тень: силуэт размывается, смещается вниз, холст расширяется под тень.',
    when: 'тень объекта, падающая тень под фото, объёмный предмет, вырезать и добавить тень',
    icon: { kind: 'emoji', value: '🌑' },
    ops: [
      {
        op: 'photo',
        action: 'object_shadow',
        target: '{{target}}',
        cut: '{{auto_cut}}',
        dxPct: '{{shift_x}}',
        dyPct: '{{shift_y}}',
        blurPct: '{{blur}}',
        opacity: '{{opacity}}',
        color: '{{color}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'auto_cut',
        label: 'Снять фон, если он ещё не снят',
        type: 'toggle',
        default: true,
        hint: 'Если у картинки уже есть прозрачность — шаг пропускается. Выключи, если фон снимать не нужно: тогда тень добавится только к уже вырезанной картинке.'
      },
      {
        id: 'shift_x',
        label: 'Сдвиг по горизонтали',
        type: 'range',
        default: 0,
        min: -15,
        max: 15,
        step: 1,
        unit: '%',
        hint: 'В процентах от меньшей стороны объекта. Отрицательное — влево.'
      },
      {
        id: 'shift_y',
        label: 'Сдвиг вниз',
        type: 'range',
        default: 5,
        min: 0,
        max: 25,
        step: 1,
        unit: '%',
        hint: 'В процентах от меньшей стороны объекта. 0 — тень строго под объектом.'
      },
      {
        id: 'blur',
        label: 'Размытие тени',
        type: 'range',
        default: 3.5,
        min: 0,
        max: 15,
        step: 0.5,
        unit: '%',
        hint: 'В процентах от меньшей стороны объекта. 0 — резкий силуэт, 8–12 — мягкая тень.'
      },
      {
        id: 'opacity',
        label: 'Плотность тени',
        type: 'range',
        default: 0.42,
        min: 0.1,
        max: 0.9,
        step: 0.05,
        hint: '0.2–0.3 — лёгкая тень, 0.5–0.6 — заметная.'
      },
      {
        id: 'color',
        label: 'Цвет тени',
        type: 'color',
        default: '#000000',
        hint: 'Для тёплой тени подбери тёмно-коричневый, для холодной — тёмно-синий.'
      }
    ],
    presets: [
      {
        id: 'soft',
        label: 'Мягкая',
        hint: 'Как по умолчанию: аккуратная падающая тень.',
        values: { auto_cut: true, shift_x: 0, shift_y: 5, blur: 3.5, opacity: 0.42, color: '#000000' }
      },
      {
        id: 'float',
        label: 'Парящая',
        hint: 'Сильный отрыв от фона: для карточек товара на чистом фоне.',
        values: { auto_cut: true, shift_x: 0, shift_y: 14, blur: 9, opacity: 0.32, color: '#000000' }
      },
      {
        id: 'contact',
        label: 'Контактная',
        hint: 'Плотная тень у основания — предмет «стоит» на поверхности.',
        values: { auto_cut: true, shift_x: 0, shift_y: 1, blur: 1, opacity: 0.5, color: '#000000' }
      },
      {
        id: 'hard',
        label: 'Жёсткая',
        hint: 'Почти без размытия: графичный, плакатный силуэт.',
        values: { auto_cut: true, shift_x: 0, shift_y: 3, blur: 0.5, opacity: 0.6, color: '#000000' }
      }
    ],
    sheetHint: 'Повторное применение добавит вторую тень — для переделки отмените предыдущий шаг.',
    finish: 'Подвинь объект на фон и проверь, что тень не обрезана и по плотности совпадает с тенью других объектов.',
    tags: ['фото', 'тень', 'объект', 'объём'],
    author: 'builtin',
    version: 2,
    changelog: [T2 + ' — настройки, пресеты, проценты тени и переключатель снятия фона'],
    createdAt: T,
    updatedAt: T2
  }
];
