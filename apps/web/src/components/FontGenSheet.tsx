import { useEffect, useMemo, useState } from 'react';
import {
  FONTGEN_GLYPH_COUNT,
  FONTGEN_SAMPLE,
  FONTGEN_STYLES,
  fontGenCssFamily,
  fontGenFamily,
  fontGenStyleLabel,
  normalizeFontGenRecipe,
  randomFontGenRecipe,
  rerollFontGenRecipe,
  updateNode,
  type Document,
  type FontGenRecipe,
  type SceneNode
} from '@panel/core';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeFontGen, useFontGenUi } from '../lib/designUi';
import { ensureFontGen, fontGenTtf } from '../lib/fontgen';
import { downloadBlob } from '../lib/persist';

const STORE_KEY = 'panel.fontgen.recipe';

function savedRecipe(): FontGenRecipe {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const r = raw ? normalizeFontGenRecipe(JSON.parse(raw)) : null;
    if (r) return r;
  } catch {
    /* пусто */
  }
  return randomFontGenRecipe();
}

/** Текстовые узлы, попавшие в выделение (в том числе вложенные во фреймы). */
function selectedTexts(doc: Document, ids: string[]): SceneNode[] {
  if (!ids.length) return [];
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const n of list) {
      if (!n) continue;
      if (n.type === 'text' && ids.includes(n.id)) out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(doc.nodes);
  for (const s of doc.sheets ?? []) walk(s.nodes);
  return out;
}

const RANGES: {
  key: 'weight' | 'slant' | 'wave' | 'width' | 'contrast';
  label: string;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
}[] = [
  { key: 'weight', label: 'Толщина', min: 0.6, max: 1.7, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'slant', label: 'Наклон', min: -0.25, max: 0.38, step: 0.01, fmt: (v) => Math.round(v * 57.3) + '°' },
  { key: 'wave', label: 'Волна', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'width', label: 'Ширина', min: 0.78, max: 1.25, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'contrast', label: 'Контраст', min: 0, max: 0.65, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' }
];

const ALPHA = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ 0123456789';

function FontGenStudio() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const [recipe, setRecipe] = useState<FontGenRecipe>(() => savedRecipe());
  const [sample, setSample] = useState(FONTGEN_SAMPLE);
  const [family, setFamily] = useState('');
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [size, setSize] = useState(0);
  const [applied, setApplied] = useState('');

  const texts = useMemo(() => selectedTexts(doc, selection), [doc, selection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFontGen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Сборка шрифта по рецепту: короткая пауза, чтобы слайдер не «дёргал» сборку
  // на каждый пиксель, затем TTF → FontFace → document.fonts.
  useEffect(() => {
    let alive = true;
    setBusy(true);
    setErr(null);
    const timer = window.setTimeout(() => {
      window.requestAnimationFrame(() => {
        if (!alive) return;
        try {
          setSize(fontGenTtf(recipe).length);
        } catch (e) {
          setErr(String((e as Error)?.message || e));
          setBusy(false);
          return;
        }
        ensureFontGen(recipe)
          .then((fam) => {
            if (!alive) return;
            setFamily(fam);
            setBusy(false);
            try {
              localStorage.setItem(STORE_KEY, JSON.stringify(recipe));
            } catch {
              /* пусто */
            }
          })
          .catch((e) => {
            if (!alive) return;
            setErr(String((e as Error)?.message || e));
            setBusy(false);
          });
      });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [recipe]);

  const patch = (p: Partial<FontGenRecipe>) => setRecipe((r) => ({ ...r, ...p }));

  const previewFamily = family ? "'" + family + "', sans-serif" : 'sans-serif';

  const download = () => {
    try {
      const bytes = fontGenTtf(recipe);
      const blob = new Blob([bytes.slice().buffer], { type: 'font/ttf' });
      downloadBlob(fontGenFamily(recipe).replace(/\s+/g, '-') + '.ttf', 'font/ttf', blob);
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    }
  };

  const apply = () => {
    const st = useEditor.getState();
    const targets = selectedTexts(st.doc, st.selection);
    if (!targets.length) return;
    let next = st.doc;
    const fam = fontGenCssFamily(recipe);
    for (const t of targets) {
      next = updateNode(next, t.id, { fontFamily: fam, fontGen: recipe, fontWeight: 400 } as Partial<SceneNode>);
    }
    st.commit(next, 'шрифт · ' + fontGenFamily(recipe));
    setApplied(fontGenFamily(recipe));
    window.setTimeout(() => setApplied(''), 1800);
  };

  return (
    <div
      className="fg-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeFontGen();
      }}
    >
      <div className="fg-sheet" role="dialog" aria-label="Генератор шрифтов">
        <header className="fg-head">
          <div className="fg-head-t">
            <span className="fg-badge">
              <Icon name="type" size={20} />
            </span>
            <div className="fg-head-text">
              <h2 className="fg-title">Генератор шрифтов</h2>
              <p className="fg-sub">Новый шрифт из зерна: стиль, толщина, наклон — свой TTF за секунду</p>
            </div>
          </div>
          <div className="fg-head-actions">
            <button type="button" className="fg-ghost fg-dl" onClick={download} title="Скачать шрифт файлом TTF">
              <Icon name="download" size={16} />
              <span>Скачать .ttf</span>
            </button>
            <button type="button" className="fg-x" aria-label="Закрыть" onClick={closeFontGen}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>
        <div className="fg-body">
          <div className="fg-panel">
            <div className="fg-group">
              <span className="fg-label">Стиль</span>
              <div className="fg-styles">
                {FONTGEN_STYLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={'fg-style' + (recipe.style === s.id ? ' active' : '')}
                    data-style={s.id}
                    title={s.hint}
                    onClick={() => patch({ style: s.id })}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <p className="fg-hint">{FONTGEN_STYLES.find((s) => s.id === recipe.style)?.hint}</p>
            </div>

            {RANGES.map((rg) => (
              <label key={rg.key} className="fg-field">
                <span className="fg-label">{rg.label}</span>
                <span className="fg-range-row">
                  <input
                    className="fg-range"
                    data-param={rg.key}
                    type="range"
                    min={rg.min}
                    max={rg.max}
                    step={rg.step}
                    value={recipe[rg.key]}
                    onChange={(e) => patch({ [rg.key]: Number(e.target.value) } as Partial<FontGenRecipe>)}
                  />
                  <span className="fg-range-val">{rg.fmt(recipe[rg.key])}</span>
                </span>
              </label>
            ))}

            <div className="fg-actions">
              <button type="button" className="fg-primary fg-reroll" onClick={() => setRecipe(rerollFontGenRecipe(recipe))}>
                Другой вариант
              </button>
              <button type="button" className="fg-ghost" onClick={() => setRecipe(randomFontGenRecipe())}>
                Любой стиль
              </button>
            </div>

            <div className="fg-apply-wrap">
              <button type="button" className="fg-apply" disabled={!texts.length || busy} onClick={apply}>
                {applied ? 'Применено' : 'Применить к тексту'}
              </button>
              <p className="fg-hint">
                {texts.length
                  ? 'Будет применено к выделенным текстам: ' + texts.length + ' шт.'
                  : 'Выделите текст на холсте — кнопка применит шрифт к нему.'}
              </p>
            </div>
          </div>

          <div className="fg-view">
            <div className="fg-stage">
              <div className="fg-spec" style={{ fontFamily: previewFamily }} data-family={family}>
                {sample || FONTGEN_SAMPLE}
              </div>
              <div className="fg-alpha" style={{ fontFamily: previewFamily }}>
                {ALPHA}
              </div>
            </div>
            <input
              className="fg-sample"
              aria-label="Образец текста"
              placeholder="Напишите свой текст для образца"
              value={sample}
              onChange={(e) => setSample(e.target.value)}
            />
            <div className="fg-meta">
              <span className="fg-family">{family || '…'}</span>
              <span className="fg-dot">·</span>
              <span>{fontGenStyleLabel(recipe.style)}</span>
              <span className="fg-dot">·</span>
              <span>глифов {FONTGEN_GLYPH_COUNT}</span>
              {size > 0 && (
                <>
                  <span className="fg-dot">·</span>
                  <span>{Math.round(size / 1024)} КБ</span>
                </>
              )}
              {busy && (
                <>
                  <span className="fg-dot">·</span>
                  <span className="fg-busy">собираю шрифт…</span>
                </>
              )}
              {err && <span className="fg-err">Ошибка: {err}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Окно «Генератор шрифтов»; монтируется в App один раз. */
export default function FontGenSheet() {
  const open = useFontGenUi((s) => s.open);
  if (!open) return null;
  return <FontGenStudio />;
}
