import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addKitComponent,
  kitAll,
  kitDesignPreset,
  kitMediaSrc,
  kitPreviewDoc,
  KIT_CATS,
  KIT_COMPONENTS,
  removeKitCustom,
  type KitCat,
  type KitComponent,
  type KitParam
} from '@panel/core';
import { useEditor } from '../state';
import { closeKitSheet, useKitUi } from '../lib/kitUi';
import { openCurrentPreview } from '../lib/mockPreview';
import { readFileAsDataURL, shrinkImage } from '../lib/imageSize';
import Icon from './Icon';

function defaultsOf(comp: KitComponent): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of comp.params) out[p.key] = p.def;
  return out;
}

type BgKind = 'none' | 'color' | 'gradient' | 'image' | 'pattern' | 'video';

const DESIGN_COLORS: { key: string; label: string; def: string }[] = [
  { key: 'design_accent', label: 'Акцент', def: '#2f5fe0' },
  { key: 'design_ink', label: 'Текст', def: '#14161c' },
  { key: 'design_muted', label: 'Второстепенный', def: '#5f6675' },
  { key: 'design_card', label: 'Карточки', def: '#ffffff' },
  { key: 'design_line', label: 'Линии', def: '#e3e7ef' },
  { key: 'design_soft', label: 'Подложка', def: '#f4f6fb' }
];
const DESIGN_KEYS = [...DESIGN_COLORS.map((c) => c.key), 'design_radius', 'design_font'];
const DESIGN_PRESETS: { id: string; name: string }[] = [
  { id: 'light', name: 'Светлый' },
  { id: 'dark', name: 'Тёмный' },
  { id: 'warm', name: 'Тёплый' },
  { id: 'accent', name: 'Яркий' }
];
const DESIGN_FONTS: { id: string; name: string }[] = [
  { id: '', name: 'Как в проекте' },
  { id: 'Manrope', name: 'Manrope' },
  { id: 'Golos Text', name: 'Golos Text' },
  { id: 'Inter', name: 'Inter' },
  { id: 'Roboto', name: 'Roboto' },
  { id: 'Georgia', name: 'Georgia' },
  { id: 'PT Serif', name: 'PT Serif' }
];
const BG_KINDS: { id: BgKind; name: string }[] = [
  { id: 'none', name: 'Нет' },
  { id: 'color', name: 'Цвет' },
  { id: 'gradient', name: 'Градиент' },
  { id: 'image', name: 'Фото' },
  { id: 'pattern', name: 'Точки' },
  { id: 'video', name: 'Видео' }
];
const BG_DEF_VIDEO = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';

function hexOf(raw: string | undefined, def: string): string {
  const s = String(raw ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s;
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
  if (m) {
    const h = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return '#' + h(m[1]) + h(m[2]) + h(m[3]);
  }
  return def;
}

/** Сегменты спискового фото-параметра: «источник | подпись» через ; или с новой строки. */
function splitMedia(v: string): string[] {
  return String(v ?? '')
    .replace(/;\s*base64,/gi, '\u0001base64,')
    .split(/[;\n]+/)
    .map((s) => s.replace(/\u0001/g, ';').trim())
    .filter(Boolean);
}

/**
 * Окно «Компоненты макета»: каталог смысловых блоков, графиков, таблиц,
 * интерактива, CRM, баз данных, медиа, видео, подвалов, 3D/AR и прокрутки,
 * плюс свои компоненты и форки из документа (doc.kit).
 * Слева список, справа живое превью, поля данных, дизайн-код и фон за блоком;
 * «Поместить в лист» дописывает компонент в кодовый лист (или заводит новый).
 */
export default function KitSheet() {
  const open = useKitUi((s) => s.open);
  const doc = useEditor((s) => s.doc);
  const [cat, setCat] = useState<'all' | KitCat>('all');
  const [selId, setSelId] = useState<string>('block');
  const [vals, setVals] = useState<Record<string, string>>(() => defaultsOf(KIT_COMPONENTS[0]));
  const [slowVals, setSlowVals] = useState<Record<string, string>>(vals);
  const [boxW, setBoxW] = useState<string>('');
  const [slowW, setSlowW] = useState<string>('');
  const [tick, setTick] = useState(0);
  const [status, setStatus] = useState('');
  const [inserted, setInserted] = useState(false);
  const [armDel, setArmDel] = useState(false);
  const timer = useRef<number | null>(null);
  const armTimer = useRef<number | null>(null);

  const comps = useMemo(() => kitAll(doc), [doc]);
  const sel = comps.find((c) => c.id === selId) ?? comps[0];
  const list = useMemo(() => (cat === 'all' ? comps : comps.filter((c) => c.cat === cat)), [cat, comps]);
  // Подпись документа для превью: пересобираем превью, только когда меняются свои компоненты.
  const kitSig = useMemo(() => JSON.stringify(doc.kit ?? []), [doc]);

  // Превью пересобираем с задержкой, чтобы не перезагружать iframe на каждый символ.
  useEffect(() => {
    if (!open) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSlowVals(vals);
      setSlowW(boxW);
      setTick((t) => t + 1);
    }, 240);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [vals, boxW, open]);

  // Esc закрывает окно.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const el = document.activeElement as HTMLElement | null;
        if (el && el.closest && el.closest('.kt-sheet')) e.stopPropagation();
        closeKitSheet();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Снятие «удалить?» при смене выбранного компонента и закрытии окна.
  useEffect(() => {
    setArmDel(false);
    if (armTimer.current) window.clearTimeout(armTimer.current);
  }, [selId, open]);

  const preview = useMemo(() => {
    if (!open) return '';
    // slowVals, tick и kitSig участвуют в зависимостях, чтобы iframe перезагрузился
    void tick;
    void kitSig;
    return kitPreviewDoc(sel.id, { ...slowVals, width: slowW }, 320, doc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sel.id, slowVals, slowW, tick, kitSig]);

  const select = (c: KitComponent) => {
    setSelId(c.id);
    setVals(defaultsOf(c));
    setStatus('');
    setInserted(false);
  };

  const insert = () => {
    const store = useEditor.getState();
    const res = addKitComponent(store.doc, sel.id, { ...vals, width: boxW });
    if (res.changed) {
      store.commit(res.doc, 'kit');
      const dInfo = /Дизайн-код: ([^.]+)\./.exec(res.summary);
      const bInfo = /Фон за блоком: ([^.]+)\./.exec(res.summary);
      setStatus(
        '«' + sel.name + '»' +
          (sel.own ? ' (свой' + (sel.base ? ', форк ' + sel.base : '') + ')' : '') +
          ' → ' +
          (res.created ? 'новый лист «' + res.sheetName + '»' : 'лист «' + res.sheetName + '»') +
          (boxW ? ' · ширина ' + boxW + ' px' : '') +
          (dInfo ? ' · Дизайн-код: ' + dInfo[1] : '') +
          (bInfo ? ' · Фон за блоком: ' + bInfo[1] : '')
      );
      setInserted(true);
    } else {
      setStatus(res.summary);
      setInserted(false);
    }
  };

  const removeOwn = () => {
    if (!sel.own) return;
    if (!armDel) {
      setArmDel(true);
      if (armTimer.current) window.clearTimeout(armTimer.current);
      armTimer.current = window.setTimeout(() => setArmDel(false), 5000);
      return;
    }
    const store = useEditor.getState();
    const res = removeKitCustom(store.doc, sel.id);
    if (res.removed) {
      store.commit(res.doc, 'kit');
      setStatus(res.summary);
      setInserted(false);
      setArmDel(false);
      const first = kitAll(res.doc)[0];
      setSelId(first.id);
      setVals(defaultsOf(first));
    } else {
      setStatus(res.summary);
    }
  };

  const setV = (key: string, val: string) => setVals((v) => ({ ...v, [key]: val }));

  // Файл → ужатый data URL (не тащим в документ 5-мегабайтный оригинал).
  const fileToSrc = async (file: File | null | undefined): Promise<string> => {
    if (!file || !/^image\//.test(file.type)) return '';
    try {
      const raw = await readFileAsDataURL(file);
      return await shrinkImage(raw, 1100, 0.8);
    } catch {
      return '';
    }
  };
  const setImageParam = async (key: string, file: File | null | undefined) => {
    const src = await fileToSrc(file);
    if (src) setVals((v) => ({ ...v, [key]: src }));
  };
  const setListImage = async (key: string, segIdx: number, fieldIdx: number, file: File | null | undefined) => {
    const src = await fileToSrc(file);
    if (!src) return;
    setVals((v) => {
      const parts = splitMedia(v[key] ?? '');
      const seg = (parts[segIdx] ?? '').split('|').map((x) => x.trim());
      while (seg.length <= fieldIdx) seg.push('');
      seg[fieldIdx] = src;
      parts[segIdx] = seg.join(' | ');
      return { ...v, [key]: parts.join('; ') };
    });
  };

  const renderPhoto = (key: string, label: string) => {
    const v = vals[key] ?? '';
    const src = v ? kitMediaSrc(v, 'interior') : '';
    return (
      <div className="kt-field kt-photo-field" key={'ph-' + key}>
        <span className="kt-field-label">{label}</span>
        <div className="kt-photo">
          <span className="kt-photo-pic">{src ? <img src={src} alt="" /> : <Icon name="image" size={22} />}</span>
          <div className="kt-photo-side">
            {v.startsWith('data:') ? (
              <span className="kt-photo-file" data-kit-photo-info={key}>
                <Icon name="image" size={13} />
                <span>
                  Файл загружен · {Math.max(1, Math.round(((v.length - v.indexOf(',') - 1) * 3) / 4 / 1024))} КБ
                </span>
              </span>
            ) : (
              <input
                className="kt-input"
                spellCheck={false}
                aria-label={label}
                data-kit-param={key}
                value={v}
                onChange={(e) => setV(key, e.target.value)}
              />
            )}
            <span className="kt-photo-row">
              <label className="kt-file">
                <Icon name="upload" size={13} />
                <span>Заменить фото</span>
                <input
                  type="file"
                  accept="image/*"
                  data-kit-file={key}
                  onChange={(e) => {
                    const f = e.target.files && e.target.files[0];
                    void setImageParam(key, f);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              {v ? (
                <button type="button" className="kt-link" data-kit-photo-clear={key} onClick={() => setV(key, '')}>
                  Очистить
                </button>
              ) : null}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderParam = (p: KitParam) => {
    if (p.kind === 'image') return renderPhoto(p.key, p.label);
    if (p.kind === 'images') {
      const fieldIdx = p.imageIndex ?? 0;
      const parts = splitMedia(vals[p.key] ?? '');
      return (
        <div className="kt-field kt-list-field" key={p.key}>
          <span className="kt-field-label">{p.label}</span>
          {parts.length ? (
            <div className="kt-thumbs" data-kit-thumbs={p.key}>
              {parts.map((part, i) => {
                const seg = part.split('|').map((x) => x.trim());
                const src = kitMediaSrc(seg[fieldIdx] ?? '', 'interior');
                const cap = (fieldIdx === 0 ? seg[1] : seg[2] || seg[1]) || '#' + (i + 1);
                return (
                  <span className="kt-thumb" key={i} title={cap}>
                    <img src={src} alt={cap} />
                    <label className="kt-thumb-btn" title={'Заменить фото: ' + cap}>
                      <Icon name="image" size={13} />
                      <input
                        type="file"
                        accept="image/*"
                        data-kit-file-list={p.key}
                        data-kit-index={i}
                        onChange={(e) => {
                          const f = e.target.files && e.target.files[0];
                          void setListImage(p.key, i, fieldIdx, f);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                    <em className="kt-thumb-n">{i + 1}</em>
                  </span>
                );
              })}
            </div>
          ) : null}
          <textarea
            className="kt-input"
            rows={3}
            spellCheck={false}
            aria-label={p.label}
            data-kit-param={p.key}
            value={vals[p.key] ?? ''}
            onChange={(e) => setV(p.key, e.target.value)}
          />
        </div>
      );
    }
    return (
      <label key={p.key} className="kt-field">
        <span className="kt-field-label">{p.label}</span>
        {p.multiline ? (
          <textarea
            className="kt-input"
            rows={2}
            spellCheck={false}
            data-kit-param={p.key}
            value={vals[p.key] ?? ''}
            onChange={(e) => setV(p.key, e.target.value)}
          />
        ) : (
          <input
            className="kt-input"
            spellCheck={false}
            data-kit-param={p.key}
            value={vals[p.key] ?? ''}
            onChange={(e) => setV(p.key, e.target.value)}
          />
        )}
      </label>
    );
  };

  if (!open) return null;

  const bgKind = (vals.bg_kind || 'none') as BgKind;
  const bgDim = Math.max(0, Math.min(92, Number(vals.bg_dim || 0) || 0));
  const clearOn = /^(1|true|on|да|yes|прозрачный)$/i.test((vals.bg_clear ?? '').trim());
  const setBgKind = (k: BgKind) =>
    setVals((v) => {
      const n: Record<string, string> = { ...v, bg_kind: k };
      if ((k === 'color' || k === 'gradient') && !n.bg_color) n.bg_color = '#2f5fe0';
      if (k === 'gradient' && !n.bg_color2) n.bg_color2 = '#8b5cf6';
      if (k === 'gradient' && !n.bg_angle) n.bg_angle = '135';
      if (k === 'pattern' && !n.bg_color) n.bg_color = '#cfd7e6';
      if (k === 'pattern' && !n.bg_color2) n.bg_color2 = '#f4f6fb';
      if (k === 'image' && !n.bg_image) n.bg_image = 'mountains';
      if (k === 'video' && !n.bg_video) n.bg_video = BG_DEF_VIDEO;
      return n;
    });

  return createPortal(
    <div
      className="kt-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeKitSheet();
      }}
    >
      <div className="kt-sheet" role="dialog" aria-modal="true" aria-label="Компоненты макета">
        <header className="kt-head">
          <div className="kt-head-t">
            <span className="kt-badge">
              <Icon name="grid" size={18} />
            </span>
            <div className="kt-head-text">
              <h2 className="kt-title">Компоненты макета</h2>
              <p className="kt-sub">Смысловые блоки, графики, таблицы, интерактив, CRM, базы, медиа, видео, подвалы, 3D и AR, эффекты прокрутки, поля, попапы, навигация, тексты, шейдеры и шторки — вставляются в кодовый лист</p>
            </div>
          </div>
          <button type="button" className="kt-close" aria-label="Закрыть" onClick={() => closeKitSheet()}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="kt-body">
          <aside className="kt-side">
            <div className="kt-cats" role="tablist" aria-label="Категории">
              <button
                type="button"
                className={'kt-cat' + (cat === 'all' ? ' is-on' : '')}
                data-kit-cat="all"
                onClick={() => setCat('all')}
              >
                Все
              </button>
              {KIT_CATS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={'kt-cat' + (cat === c.id ? ' is-on' : '')}
                  data-kit-cat={c.id}
                  onClick={() => setCat(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="kt-list">
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={'kt-item' + (c.id === sel.id ? ' is-on' : '')}
                  data-kit-id={c.id}
                  data-kit-own={c.own ? '1' : undefined}
                  data-kit-base={c.base || undefined}
                  onClick={() => select(c)}
                >
                  <span className="kt-item-name">
                    {c.name}
                    {c.own ? <em className="kt-item-own">{c.base ? 'форк' : 'свой'}</em> : null}
                  </span>
                  <span className="kt-item-desc">{c.desc}</span>
                </button>
              ))}
            </div>
          </aside>

          <section className="kt-main">
            <div className="kt-main-head">
              <div className="kt-main-text">
                <h3 className="kt-comp-name">
                  {sel.name}
                  {sel.own ? <em className="kt-item-own kt-comp-own">{sel.base ? 'форк ' + sel.base : 'свой'}</em> : null}
                </h3>
                <p className="kt-comp-desc">{sel.desc}</p>
              </div>
              <span className="kt-comp-id">{sel.id}</span>
            </div>

            <div className="kt-width" role="group" aria-label="Ширина контейнера">
              <span className="kt-width-label">Ширина контейнера</span>
              {['', '360', '480', '640', '768', '920', '1200'].map((w) => (
                <button
                  key={w || 'auto'}
                  type="button"
                  className={'kt-wbtn' + (boxW === w ? ' is-on' : '')}
                  data-kit-width={w || 'auto'}
                  aria-pressed={boxW === w}
                  onClick={() => setBoxW(w)}
                >
                  {w ? w + ' px' : 'Авто'}
                </button>
              ))}
            </div>

            <div className="kt-preview-wrap">
              <iframe
                key={sel.id + ':' + tick}
                className="kt-preview"
                title={'Превью: ' + sel.name}
                sandbox="allow-scripts allow-forms"
                srcDoc={preview}
                style={slowW ? { width: Math.max(320, Number(slowW)) + 'px' } : undefined}
              />
            </div>

            <div className="kt-form">
              {sel.params.length ? (
                sel.params.map((p) => renderParam(p))
              ) : (
                <p className="kt-noparams">У этого компонента нет параметров — он вставляется как есть.</p>
              )}
            </div>

            <div className="kt-section" data-kit-design>
              <div className="kt-section-head">
                <span className="kt-section-title">Дизайн-код элементов</span>
                <span className="kt-section-hint">цвета, скругление и шрифт → переменные --mk-*</span>
              </div>
              <div className="kt-width kt-presets">
                {DESIGN_PRESETS.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    className="kt-wbtn"
                    data-kit-design-preset={pr.id}
                    onClick={() => setVals((v) => ({ ...v, ...kitDesignPreset(pr.id) }))}
                  >
                    {pr.name}
                  </button>
                ))}
                <button
                  type="button"
                  className="kt-wbtn"
                  data-kit-design-preset="clear"
                  onClick={() =>
                    setVals((v) => {
                      const n = { ...v };
                      for (const k of DESIGN_KEYS) delete n[k];
                      return n;
                    })
                  }
                >
                  Сбросить
                </button>
              </div>
              <div className="kt-design-grid">
                {DESIGN_COLORS.map((c) => (
                  <label key={c.key} className="kt-color">
                    <span className="kt-field-label">{c.label}</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-design-pick={c.key}
                        aria-label={c.label}
                        value={hexOf(vals[c.key], c.def)}
                        onChange={(e) => setV(c.key, e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-design={c.key}
                        value={vals[c.key] ?? ''}
                        placeholder={c.def}
                        onChange={(e) => setV(c.key, e.target.value)}
                      />
                    </span>
                  </label>
                ))}
                <label className="kt-field kt-field-sm">
                  <span className="kt-field-label">Скругление, px</span>
                  <input
                    className="kt-input"
                    type="number"
                    min={0}
                    max={64}
                    data-kit-design="design_radius"
                    value={vals.design_radius ?? ''}
                    placeholder="20"
                    onChange={(e) => setV('design_radius', e.target.value)}
                  />
                </label>
                <label className="kt-field kt-field-sm">
                  <span className="kt-field-label">Шрифт</span>
                  <select
                    className="kt-input"
                    data-kit-design="design_font"
                    value={vals.design_font ?? ''}
                    onChange={(e) => setV('design_font', e.target.value)}
                  >
                    {DESIGN_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="kt-section" data-kit-bg>
              <div className="kt-section-head">
                <span className="kt-section-title">Фон за блоком</span>
                <span className="kt-section-hint">слой под компонентом, блок может стать прозрачным</span>
              </div>
              <div className="kt-width kt-bgkinds" role="group" aria-label="Вид фона">
                {BG_KINDS.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    className={'kt-wbtn' + (bgKind === k.id ? ' is-on' : '')}
                    data-kit-bgk={k.id}
                    aria-pressed={bgKind === k.id}
                    onClick={() => setBgKind(k.id)}
                  >
                    {k.name}
                  </button>
                ))}
              </div>
              {bgKind === 'color' ? (
                <div className="kt-design-grid">
                  <label className="kt-color">
                    <span className="kt-field-label">Цвет фона</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-bg-pick="bg_color"
                        value={hexOf(vals.bg_color, '#2f5fe0')}
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-bg="bg_color"
                        value={vals.bg_color ?? ''}
                        placeholder="#2f5fe0"
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                    </span>
                  </label>
                </div>
              ) : null}
              {bgKind === 'gradient' ? (
                <div className="kt-design-grid">
                  <label className="kt-color">
                    <span className="kt-field-label">Цвет 1</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-bg-pick="bg_color"
                        value={hexOf(vals.bg_color, '#2f5fe0')}
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-bg="bg_color"
                        value={vals.bg_color ?? ''}
                        placeholder="#2f5fe0"
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                    </span>
                  </label>
                  <label className="kt-color">
                    <span className="kt-field-label">Цвет 2</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-bg-pick="bg_color2"
                        value={hexOf(vals.bg_color2, '#8b5cf6')}
                        onChange={(e) => setV('bg_color2', e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-bg="bg_color2"
                        value={vals.bg_color2 ?? ''}
                        placeholder="#8b5cf6"
                        onChange={(e) => setV('bg_color2', e.target.value)}
                      />
                    </span>
                  </label>
                  <label className="kt-field kt-field-sm">
                    <span className="kt-field-label">Угол градиента, °</span>
                    <input
                      className="kt-input"
                      type="number"
                      min={0}
                      max={360}
                      step={15}
                      data-kit-bg="bg_angle"
                      value={vals.bg_angle ?? '135'}
                      onChange={(e) => setV('bg_angle', e.target.value)}
                    />
                  </label>
                </div>
              ) : null}
              {bgKind === 'image' ? renderPhoto('bg_image', 'Фото фона: имя стока или ссылка') : null}
              {bgKind === 'pattern' ? (
                <div className="kt-design-grid">
                  <label className="kt-color">
                    <span className="kt-field-label">Цвет точек</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-bg-pick="bg_color"
                        value={hexOf(vals.bg_color, '#cfd7e6')}
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-bg="bg_color"
                        value={vals.bg_color ?? ''}
                        placeholder="#cfd7e6"
                        onChange={(e) => setV('bg_color', e.target.value)}
                      />
                    </span>
                  </label>
                  <label className="kt-color">
                    <span className="kt-field-label">Цвет подложки</span>
                    <span className="kt-color-row">
                      <input
                        type="color"
                        className="kt-color-pick"
                        data-kit-bg-pick="bg_color2"
                        value={hexOf(vals.bg_color2, '#f4f6fb')}
                        onChange={(e) => setV('bg_color2', e.target.value)}
                      />
                      <input
                        className="kt-input kt-color-text"
                        spellCheck={false}
                        data-kit-bg="bg_color2"
                        value={vals.bg_color2 ?? ''}
                        placeholder="#f4f6fb"
                        onChange={(e) => setV('bg_color2', e.target.value)}
                      />
                    </span>
                  </label>
                </div>
              ) : null}
              {bgKind === 'video' ? (
                <>
                  <label className="kt-field kt-list-field">
                    <span className="kt-field-label">Видео фона: ссылка на mp4/webm</span>
                    <input
                      className="kt-input"
                      spellCheck={false}
                      data-kit-bg="bg_video"
                      value={vals.bg_video ?? ''}
                      placeholder={BG_DEF_VIDEO}
                      onChange={(e) => setV('bg_video', e.target.value)}
                    />
                  </label>
                  {renderPhoto('bg_poster', 'Постер (фото до запуска видео)')}
                </>
              ) : null}
              {bgKind !== 'none' ? (
                <>
                  <label className="kt-field kt-range-field">
                    <span className="kt-field-label">Затемнение фона: {bgDim}%</span>
                    <input
                      type="range"
                      className="kt-range"
                      min={0}
                      max={90}
                      step={5}
                      data-kit-bg="bg_dim"
                      value={bgDim}
                      onChange={(e) => setV('bg_dim', e.target.value)}
                    />
                  </label>
                  <label className="kt-check">
                    <input
                      type="checkbox"
                      data-kit-bg="bg_clear"
                      checked={clearOn}
                      onChange={(e) => setV('bg_clear', e.target.checked ? '1' : '')}
                    />
                    <span>Сделать блок прозрачным — карточки и текст лежат прямо на фоне</span>
                  </label>
                </>
              ) : null}
            </div>

            {status ? (
              <p className={'kt-status' + (inserted ? ' is-ok' : ' is-err')} role="status">
                {status}
              </p>
            ) : null}

            <div className="kt-actions">
              {sel.own ? (
                <button
                  type="button"
                  className={'kt-ghost kt-own-del' + (armDel ? ' is-arm' : '')}
                  title="Удалить свой компонент из кита (вставленные фрагменты останутся)"
                  onClick={removeOwn}
                >
                  {armDel ? 'Точно удалить?' : 'Удалить из кита'}
                </button>
              ) : null}
              <button type="button" className="kt-ghost" onClick={() => closeKitSheet()}>
                Закрыть
              </button>
              {inserted ? (
                <button
                  type="button"
                  className="kt-ghost kt-view"
                  onClick={() => {
                    closeKitSheet();
                    openCurrentPreview();
                  }}
                >
                  В браузере
                </button>
              ) : null}
              <button type="button" className="kt-primary" onClick={insert}>
                Поместить в лист
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}
