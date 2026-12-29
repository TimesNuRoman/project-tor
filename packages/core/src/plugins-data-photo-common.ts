import type { PluginParam } from './plugins';

/** Общий параметр всех фото-плагинов: кого обрабатывать. */
export function targetParam(): PluginParam {
  return {
    id: 'target',
    label: 'К каким картинкам',
    type: 'select',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Выбранная, иначе последняя' },
      { value: 'selected', label: 'Только выбранная' },
      { value: 'last', label: 'Последняя на доске' },
      { value: 'first', label: 'Первая на доске' },
      { value: 'all', label: 'Все картинки на доске' }
    ],
    hint: 'Если выделена картинка или фрейм с ней — обработается она. «Все» — для пакетной обработки.'
  };
}
