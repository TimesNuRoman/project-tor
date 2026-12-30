import Icon from './Icon';

export type NavKey =
  | 'home'
  | 'projects'
  | 'map'
  | 'storage'
  | 'vmemory'
  | 'forum'
  | 'integrations'
  | 'settings'
  | 'library';

interface Props {
  current: NavKey;
  onHome: () => void;
  onProjects: () => void;
  onMap?: () => void;
  onStorage: () => void;
  onVmemory?: () => void;
  onForum: () => void;
  onIntegrations: () => void;
  onSettings: () => void;
  onLibrary: () => void;
}

const ITEMS: { key: NavKey; label: string; icon: string }[] = [
  { key: 'home', label: 'Главная', icon: 'home' },
  { key: 'projects', label: 'Проекты', icon: 'layers' },
  { key: 'map', label: 'Карта', icon: 'map' },
  { key: 'storage', label: 'Хранилище', icon: 'folder' },
  { key: 'vmemory', label: 'vMemory', icon: 'sparkles' },
  { key: 'forum', label: 'Форум', icon: 'chat' },
  { key: 'integrations', label: 'Интеграции', icon: 'link' },
  { key: 'settings', label: 'Настройки', icon: 'settings' },
  { key: 'library', label: 'Библиотека', icon: 'library' }
];

/** Главные разделы для мобильной капсулы: остальные доступны из экранов и с ПК-рельса. */
const MOBILE_KEYS: NavKey[] = ['home', 'projects', 'integrations', 'settings'];
const MOBILE_ITEMS = ITEMS.filter((it) => MOBILE_KEYS.includes(it.key));

/**
 * Навигация: на телефоне — плавающая тёмная/светлая капсула с четырьмя разделами
 * (Главная, Проекты, Интеграции, Настройки; активный — цветная капсула внутри),
 * на ПК — стеклянный рельс со всеми разделами (стили в desktop.css).
 */
export default function AppNav({
  current,
  onHome,
  onProjects,
  onMap,
  onStorage,
  onVmemory,
  onForum,
  onIntegrations,
  onSettings,
  onLibrary
}: Props) {
  const go: Record<NavKey, () => void> = {
    home: onHome,
    projects: onProjects,
    map: onMap ?? (() => { location.hash = '#/app/map'; }),
    storage: onStorage,
    // если экран не передал свой обработчик, переходим по хешу — App слушает hashchange
    vmemory: onVmemory ?? (() => { location.hash = '#/app/vmemory'; }),
    forum: onForum,
    integrations: onIntegrations,
    settings: onSettings,
    library: onLibrary
  };
  const renderItem = (it: { key: NavKey; label: string; icon: string }) => {
    const cur = it.key === current;
    return (
      <button
        key={it.key}
        type="button"
        className={'pm-nav-btn' + (cur ? ' is-current' : '')}
        aria-current={cur ? 'page' : undefined}
        aria-label={it.label}
        title={it.label}
        onClick={cur ? undefined : go[it.key]}
      >
        <i className="pm-nav-ic" aria-hidden="true">
          <Icon name={it.icon} size={22} />
        </i>
        <span>{it.label}</span>
      </button>
    );
  };
  return (
    <nav className="pm-nav" aria-label="Разделы">
      {/* Телефон: плавающая капсула из четырёх главных разделов */}
      <div className="pm-nav-pill">
        {MOBILE_ITEMS.map(renderItem)}
      </div>
      {/* ПК: левый рельс со всеми разделами (стили в desktop.css) */}
      <div className="pm-nav-desktop">
        <div className="pm-nav-group">
          {ITEMS.slice(0, 5).map(renderItem)}
        </div>
        <div className="pm-nav-sep" aria-hidden="true" />
        <div className="pm-nav-group">
          {ITEMS.slice(5).map(renderItem)}
        </div>
      </div>
    </nav>
  );
}
