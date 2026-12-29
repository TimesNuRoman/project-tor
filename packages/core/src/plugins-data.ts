import type { Plugin } from './plugins';
import { CONTENT_PLUGINS } from './plugins-data-content';
import { PHOTO_PLUGINS } from './plugins-data-photo';
import { GEN_PLUGINS } from './plugins-data-gen';
import { CMS_PLUGINS } from './plugins-data-cms';
import { ANIM_PLUGINS } from './plugins-data-anim';
import { BRANDBOOK_PLUGINS } from './plugins-data-brandbook';
import { DESIGN_CODE_PLUGINS } from './plugins-data-designcode';
import { COMPOSITION_PLUGINS } from './plugins-data-composition';
import { BACKDROP_PLUGINS } from './plugins-data-backdrop';
import { LETTERING_PLUGINS } from './plugins-data-lettering';
import { INSTA_PLUGINS } from './plugins-data-insta';

/**
 * Встроенные плагины: полноценные инструменты с настройками и пресетами.
 * Их нельзя дорабатывать (author: builtin) — свои пишет агент.
 *
 * Данные разнесены по зонам: контентные блоки, фото, генераторы, CMS.
 */
export const BUILTIN_PLUGINS: Plugin[] = [
  ...CONTENT_PLUGINS,
  ...PHOTO_PLUGINS,
  ...GEN_PLUGINS,
  ...ANIM_PLUGINS,
  ...BRANDBOOK_PLUGINS,
  ...DESIGN_CODE_PLUGINS,
  ...COMPOSITION_PLUGINS,
  ...BACKDROP_PLUGINS,
  ...LETTERING_PLUGINS,
  ...INSTA_PLUGINS,
  ...CMS_PLUGINS
];
