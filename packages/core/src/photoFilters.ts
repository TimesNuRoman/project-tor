/**
 * Фильтры фотографии — готовые связки тональных правок и сдвигов цвета.
 *
 * Стили (photoFx) правят свет и контраст. Фильтры идут дальше: они
 * перекрашивают — зелёный в синий, тёплый в холодный, а в «неон»
 * превращают ночной кадр. Каждый фильтр — набор шагов, поэтому любой
 * из них можно разобрать на части и применить вручную.
 */
import { duotonePhoto, gradePhoto, type DuotoneOptions, type GradeOptions } from './photoFx';
import { hueRotate, mixChannels, recolorHue, type ChannelMixOptions } from './photoColor';
import type { PixelImage } from './photo';

export interface FilterRecolor {
  /** Какой цвет перекрашиваем. */
  from: string;
  /** В какой. */
  to: string;
  /** Половина диапазона оттенков 0..1. */
  tolerance?: number;
  /** Сила перекраски 0..1. */
  amount?: number;
}

export interface FilterParams {
  /** Тональная правка: свет, контраст, насыщенность. */
  grade?: GradeOptions;
  /** Сдвиг оттенка в градусах. */
  hue?: number;
  /** Выборочная перекраска. */
  recolor?: FilterRecolor;
  /** Перестановка каналов. */
  channels?: ChannelMixOptions;
  /** Дуотон: тени и света в два цвета. */
  duotone?: DuotoneOptions;
}

export interface FilterPreset {
  id: string;
  label: string;
  hint: string;
  icon: string;
  params: FilterParams;
}

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'filter_ocean',
    label: 'Океан',
    hint: 'зелёное превращается в синее — трава и листва уходят в холод',
    icon: '🌊',
    params: {
      grade: { shadows: 0.08, contrast: 0.1, saturation: 0.08 },
      recolor: { from: '#3FBF4F', to: '#2A6FD0', tolerance: 0.22, amount: 0.85 }
    }
  },
  {
    id: 'filter_sunset',
    label: 'Закат',
    hint: 'тёплый сдвиг в оранжево-розовую гамму',
    icon: '🌇',
    params: {
      grade: { temperature: 0.3, highlights: 0.1, saturation: 0.14 },
      hue: -12
    }
  },
  {
    id: 'filter_mint',
    label: 'Мята',
    hint: 'холодный зелёный оттенок вместо тёплого',
    icon: '🌿',
    params: {
      grade: { saturation: 0.1, contrast: 0.06 },
      recolor: { from: '#C8A24A', to: '#63C9A8', tolerance: 0.2, amount: 0.7 }
    }
  },
  {
    id: 'filter_neon',
    label: 'Неон',
    hint: 'магента в тени, бирюза в светах — ночной кадр',
    icon: '💡',
    params: {
      grade: { contrast: 0.26, saturation: 0.24, shadows: -0.14 },
      recolor: { from: '#3A4A6B', to: '#B0249B', tolerance: 0.3, amount: 0.6 }
    }
  },
  {
    id: 'filter_frost',
    label: 'Мороз',
    hint: 'синеватые тени и обесцвеченная зелень',
    icon: '❄️',
    params: {
      grade: { temperature: -0.28, shadows: 0.12, saturation: -0.14 },
      hue: 8
    }
  },
  {
    id: 'filter_autumn',
    label: 'Осень',
    hint: 'зелёный уходит в оранжевый и багровый',
    icon: '🍂',
    params: {
      grade: { temperature: 0.22, saturation: 0.12 },
      recolor: { from: '#4FA845', to: '#D07A22', tolerance: 0.24, amount: 0.8 }
    }
  },
  {
    id: 'filter_violet',
    label: 'Виолет',
    hint: 'синий уходит в фиолетовый, тени становятся глубже',
    icon: '🔮',
    params: {
      grade: { shadows: -0.12, saturation: 0.12, contrast: 0.1 },
      hue: 32
    }
  },
  {
    id: 'filter_silver',
    label: 'Серебро',
    hint: 'холодный монохром с лёгким синим отливом',
    icon: '🪞',
    params: {
      grade: { saturation: -0.92, contrast: 0.16 },
      recolor: { from: '#808080', to: '#7C93B8', tolerance: 0.5, amount: 0.5 }
    }
  },
  {
    id: 'filter_bubblegum',
    label: 'Жвачка',
    hint: 'розово-голубая гамма, как из карамельной лавки',
    icon: '🍬',
    params: {
      grade: { saturation: 0.2, highlights: 0.12, contrast: 0.06 },
      recolor: { from: '#D8C48A', to: '#F28FB0', tolerance: 0.3, amount: 0.55 }
    }
  },
  {
    id: 'filter_cyber',
    label: 'Кибер',
    hint: 'жёлтый превращается в бирюзу, кадр становится холоднее',
    icon: '🛸',
    params: {
      grade: { temperature: -0.2, contrast: 0.2, saturation: 0.1 },
      recolor: { from: '#E0C63C', to: '#2FD0C0', tolerance: 0.2, amount: 0.8 }
    }
  }
];

/**
 * Применяет фильтр в порядке: тон (grade), дуотон, перекраска, сдвиг оттенка, каналы.
 * Порядок важен: сначала свет и тональность, потом цвет — иначе оттенки «плывут».
 * Если параметров нет, возвращается копия картинки, а не исходный буфер.
 */
export function applyFilter(img: PixelImage, preset: FilterPreset): PixelImage {
  let out = img;
  const p = preset.params;
  if (p.grade) out = gradePhoto(out, p.grade);
  if (p.duotone) out = duotonePhoto(out, p.duotone);
  if (p.recolor) out = recolorHue(out, p.recolor);
  if (p.hue) out = hueRotate(out, p.hue);
  if (p.channels) out = mixChannels(out, p.channels);
  if (out === img) {
    return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  }
  return out;
}

/** Фильтр по id. */
export function findFilter(id: string): FilterPreset | undefined {
  const key = id.trim().toLowerCase();
  return FILTER_PRESETS.find((f) => f.id === key || f.label.toLowerCase() === key);
}
