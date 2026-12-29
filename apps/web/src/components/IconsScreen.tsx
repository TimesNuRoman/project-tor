import Icon from './Icon';
import { ICON_RULES, ICON_SET, ICON_SET_DARK, ICON_SET_SCALE, ICON_SYSTEM_SPEC, ICON_TILES } from '../lib/iconSet';

interface Props {
  onBack: () => void;
  onOpenEditor: () => void;
}

/**
 * Система иконок Project Tor v2.0 (лист 06 дизайна): набор из 18 знаков,
 * подложки карточек, масштабирование и правила контура.
 */
export default function IconsScreen({ onBack, onOpenEditor }: Props) {
  return (
    <div className="id-screen">
      <header className="id-head">
        <button className="id-icon" onClick={onBack} title="Назад">
          <Icon name="minus" size={18} />
        </button>
        <div className="id-title">Иконки</div>
        <div className="id-meta">Project Tor · 2025</div>
        <button className="id-icon" onClick={onOpenEditor} title="В редактор">
          <Icon name="chevronRight" size={18} />
        </button>
      </header>

      <div className="id-body">
        <section className="id-hero">
          <h1>PROJECT TOR</h1>
          <p>Система иконок · интерфейс приложения</p>
        </section>

        <section className="ic-sec">
          <div className="ic-sec-head">
            <h2>
              <span className="ic-num">01</span>Набор значков
            </h2>
            <span className="ic-rule">{ICON_SYSTEM_SPEC}</span>
          </div>
          <div className="ic-grid">
            {ICON_SET.map((item) => (
              <figure key={item.key} className="ic-cell">
                <div className="ic-icon">
                  <Icon name={item.name} size={30} />
                </div>
                <figcaption className="ic-name">{item.ru}</figcaption>
                <div className="ic-key">{item.key}</div>
              </figure>
            ))}
          </div>
        </section>

        <section className="ic-sec">
          <div className="ic-sec-head">
            <h2>
              <span className="ic-num">02</span>Подложки карточек
            </h2>
            <span className="ic-spec">плитка 76 · радиус 22 · иконка 30 · на акценте акцент становится белым</span>
          </div>
          <div className="ic-tiles">
            {ICON_TILES.map((t) => (
              <div key={t.id} className="ic-tile-col" data-tile={t.id}>
                <div className={'ic-tile p-' + t.id}>
                  <Icon name={t.icon} size={30} />
                </div>
                <div className="ic-tile-name">{t.name}</div>
                <div className="ic-tile-desc">{t.desc}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="ic-sec">
          <div className="ic-sec-head">
            <h2>
              <span className="ic-num">03</span>Масштабирование
            </h2>
            <span className="ic-spec">контур замкнут, акцент остаётся в центре — от 16 до 48 px</span>
          </div>
          <div className="ic-scale-row">
            <div className="ic-scale">
              {ICON_SET_SCALE.map((size) => (
                <div key={size} className="ic-scale-item">
                  <Icon name="aim" size={size} />
                  <span>{size}</span>
                </div>
              ))}
            </div>
            <div className="ic-dark">
              <div className="ic-dark-title">НА ТЁМНОМ</div>
              <div className="ic-dark-row">
                {ICON_SET_DARK.map((name) => (
                  <span key={name} className="ic-dark-icon">
                    <Icon name={name} size={26} />
                  </span>
                ))}
              </div>
            </div>
          </div>
          <p className="id-note">Контур замкнут, акцент остаётся в центре — знак читается от 16 до 48 px.</p>
        </section>

        <section className="ic-sec">
          <div className="ic-sec-head">
            <h2>
              <span className="ic-num">04</span>Правила системы
            </h2>
            <span className="ic-spec">почему значки читаются как один язык</span>
          </div>
          <div className="ic-rules">
            {ICON_RULES.map((r) => (
              <div key={r.title} className="ic-rule-card">
                <div className="ic-rule-t">{r.title}</div>
                <div className="ic-rule-d">{r.text}</div>
              </div>
            ))}
          </div>
        </section>

        <footer className="id-foot">Project Tor © 2025 — система иконок · v2.0 · лист 06</footer>
      </div>
    </div>
  );
}
