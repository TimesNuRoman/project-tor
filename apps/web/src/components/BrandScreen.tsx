import Icon from './Icon';

interface Props {
  onBack: () => void;
  onOpenEditor: () => void;
}

const PALETTE = [
  { name: 'Графит', hex: '#12161C', dark: true },
  { name: 'Акцент', hex: '#FF4D2E', dark: false },
  { name: 'Светлый', hex: '#F2F4F7', dark: false },
  { name: 'Серый', hex: '#8B94A1', dark: false }
];

/**
 * Айдентика Project Tor: фирменный знак (кольцо, ромб и ядро), палитра,
 * типографика и версия. Тот же знак живёт иконкой приложения.
 */
export default function BrandScreen({ onBack, onOpenEditor }: Props) {
  return (
    <div className="id-screen">
      <header className="id-head">
        <button className="id-icon" onClick={onBack} title="Назад">
          <Icon name="minus" size={18} />
        </button>
        <div className="id-title">Айдентика</div>
        <div className="id-meta">Project Tor · 2025</div>
        <button className="id-icon" onClick={onOpenEditor} title="В редактор">
          <Icon name="chevronRight" size={18} />
        </button>
      </header>

      <div className="id-body">
        <section className="id-hero">
          <h1>PROJECT TOR</h1>
          <p>Фирменный знак и гайдлайн</p>
        </section>

        <div className="id-marks">
          <figure className="id-mark">
            <img src="brand/mark.svg" alt="Основной знак" />
            <figcaption>Основной знак · кольцо #12161C · ромб #FF4D2E · белое ядро</figcaption>
          </figure>
          <figure className="id-mark is-dark">
            <img src="brand/mark-inverse.svg" alt="Инверсия знака" />
            <figcaption>Инверсия · тёмный фон</figcaption>
          </figure>
          <figure className="id-mark">
            <img src="brand/mark-mono.svg" alt="Знак в один цвет" />
            <figcaption>Моно · один цвет · печать и штамп</figcaption>
          </figure>
        </div>

        <section className="id-block">
          <h2>Палитра</h2>
          <div className="id-swatches">
            {PALETTE.map((p) => (
              <div key={p.hex} className={'id-swatch' + (p.dark ? ' is-dark' : '')} style={{ background: p.hex }}>
                <span className="id-swatch-name">{p.name}</span>
                <span className="id-swatch-hex">{p.hex}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="id-block">
          <h2>Типографика</h2>
          <div className="id-type">
            <div className="id-type-sample">
              <div className="id-type-big">Ядро</div>
              <div className="id-type-name">Точность в центре</div>
              <div className="id-type-meta">Manrope · 800 / 400 · трекинг +0.04</div>
            </div>
            <div className="id-type-sample is-quiet">
              <div className="id-type-big">АБВГД</div>
              <div className="id-type-name">0123456789</div>
              <div className="id-type-meta">© 2025 ЯДРО</div>
            </div>
          </div>
        </section>

        <section className="id-block is-center">
          <h2>Знак</h2>
          <div className="id-mark-big">
            <img src="brand/mark.svg" alt="Фирменный знак" />
          </div>
          <div className="id-type-big">PROJECT TOR</div>
          <div className="id-type-name">Точность в центре</div>
          <div className="id-rule" />
          <p className="id-note">Акцент остаётся в центре · знак читается от 16 до 48 px</p>
        </section>

        <footer className="id-foot">Project Tor © 2025 — все права защищены · Версия 1.0</footer>
      </div>
    </div>
  );
}
