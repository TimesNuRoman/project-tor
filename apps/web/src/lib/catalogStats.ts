import {
  BUILTIN_PLUGINS,
  KIT_CATS,
  KIT_COMPONENTS,
  PIPELINES,
  SKILLS,
  TOOLS
} from '@panel/core';
import { allPlugins } from './plugins';
import { allSkills, customSkills } from './skillTool';
import { allPipelines, customPipelines } from './pipelineTool';
import { knowledgeNow, loadKnowledge, onKnowledge } from './knowledge';
import { listLiveProjects } from './liveProjects';

export interface CatalogStat {
  key: string;
  label: string;
  icon: string;
  /** Что идёт в комплекте. */
  builtin: number;
  /** Что сделал пользователь или агент. */
  custom: number;
  total: number;
  hint: string;
}

/** Сколько всего разработано: инструменты, плагины, скиллы, пайплайны, кит, живые страницы. */
export function getCatalogStats(): CatalogStat[] {
  const st = knowledgeNow();
  const plugins = allPlugins().length;
  const customPluginsCount = Math.max(0, plugins - BUILTIN_PLUGINS.length);
  const skills = allSkills().length;
  const customSkillsCount = customSkills().length;
  const pipelines = allPipelines().length;
  const customPipelinesCount = customPipelines().length;
  const customToolsCount = (st.tools ?? []).length;
  const live = listLiveProjects().length;
  return [
    {
      key: 'tools',
      label: 'Инструменты агента',
      icon: 'command',
      builtin: TOOLS.length,
      custom: customToolsCount,
      total: TOOLS.length + customToolsCount,
      hint: 'Встроенные действия агента и свои инструменты (tool_def): сколько их всего'
    },
    {
      key: 'plugins',
      label: 'Плагины',
      icon: 'layers',
      builtin: BUILTIN_PLUGINS.length,
      custom: customPluginsCount,
      total: plugins,
      hint: 'Готовые плагины в комплекте и написанные агентом или пользователем'
    },
    {
      key: 'skills',
      label: 'Скиллы',
      icon: 'sparkles',
      builtin: SKILLS.length,
      custom: customSkillsCount,
      total: skills,
      hint: 'Повторяемые рецепты макетов: встроенные и свои'
    },
    {
      key: 'pipelines',
      label: 'Пайплайны',
      icon: 'code',
      builtin: PIPELINES.length,
      custom: customPipelinesCount,
      total: pipelines,
      hint: 'Цепочки вызовов инструментов за один заход'
    },
    {
      key: 'kit',
      label: 'Компоненты кита',
      icon: 'grid',
      builtin: KIT_COMPONENTS.length,
      custom: 0,
      total: KIT_COMPONENTS.length,
      hint: KIT_CATS.length + ' категорий готовых блоков, графиков, таблиц и интерактива'
    },
    {
      key: 'live',
      label: 'Живые страницы',
      icon: 'monitor',
      builtin: 0,
      custom: live,
      total: live,
      hint: 'Страницы, собранные агентом в чате и сохранённые в проектах'
    }
  ];
}

/** Подгрузить хранилище знаний (свои инструменты, плагины, скиллы) и отдать счётчики. */
export async function loadCatalogStats(): Promise<CatalogStat[]> {
  await loadKnowledge().catch(() => undefined);
  return getCatalogStats();
}

export function onCatalogChange(fn: () => void): () => void {
  return onKnowledge(fn);
}
