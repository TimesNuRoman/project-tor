import Icon from './Icon';
import AppNav from './AppNav';

interface Props {
  onOpenIntegrations: () => void;
  onOpenEditor: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
  onBack: () => void;
  /** «Начать работу»: на ПК открывает мини-чат, на телефоне — его полноэкранный аналог. */
  onStartWork?: () => void;
}

/**
 * Экран «Проекты»: представление мраморного агента и кнопка «Начать работу».
 * Список проектов, поиск, фильтры и сортировки убраны — вместо них этот экран.
 */
export default function ProjectsScreen({
  onStartWork,
  onOpenEditor,
  onOpenSettings,
  onOpenLibrary,
  onOpenForum,
  onOpenStorage,
  onBack,
  onOpenIntegrations
}: Props) {
  const start = onStartWork ?? onOpenEditor;
  return (
    <div className="pm">
      <div className="pm-scroll">
        <div className="pm-hero">
          <div className="pm-hero-card">
            <picture>
              <source srcSet="/brand/marble-agent.webp" type="image/webp" />
              <img
                className="pm-hero-mascot"
                src="/brand/marble-agent.jpg"
                alt="Мраморный агент"
                draggable={false}
              />
            </picture>
            <p className="pm-hero-text">
              <b>Давид</b> — ваш личный мраморный агент, который поможет справиться с любой задачей.
            </p>
            <button type="button" className="pm-hero-go" onClick={start}>
              Начать работу
              <Icon name="arrowRight" size={20} />
            </button>
          </div>
        </div>
      </div>

      <AppNav
        current="projects"
        onHome={onBack}
        onProjects={() => {}}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />
    </div>
  );
}
