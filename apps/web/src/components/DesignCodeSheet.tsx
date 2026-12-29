import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeDesignCode, useDesignCodeUi } from '../lib/designUi';
import {
  DESIGN_CODE_FONT_OPTIONS,
  DESIGN_CODE_PRESETS,
  DESIGN_CODE_ROLES,
  DESIGN_CODE_WEIGHTS,
  applyDesignCode,
  designCodeCss,
  designCodeJson,
  designCodePreset,
  extractDesignCode,
  fixDesignCode,
  lintDesignCode,
  normalizeDesignCode,
  setDesignCode,
  type CodeIssue,
  type DesignCode
} from '@panel/core';
import { downloadAs as downloadText } from '../lib/persist';

/** Сколько нарушений показываем в списке (остальное — строкой «и ещё»). */
const MAX_ISSUES = 60;

type RoleDef = { id: string; label: string; usage: string; hex: string };
const ROLES: RoleDef[] = DESIGN_CODE_ROLES;

/** Пресеты в нормализованном виде — для сравнения активного чипа. */
const PRESETS = DESIGN_CODE_PRESETS.map((p) => ({ ...p, code: normalizeDesignCode(p.code) }));

/** Любой hex → #rrggbb для <input type="color">. */
function hex6(v: string): string {
  const s = String(v ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return '#000000';
}

/** '#abc' / '#AABBCC' / 'aabbcc' → '#rrggbb'; иначе null. */
function parseHex(v: string): string | null {
  const s = String(v ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) return ('#' + s[0] + s[0] + s[1] + s[1] + s[2] + s[2]).toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(s)) return ('#' + s).toLowerCase();
  return null;
}

function hexRgb(hex: string): [number, number, number] {
  let s = String(hex ?? '').trim().replace(/^#/, '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return [255, 255, 255];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/** Относительная яркость sRGB (WCAG 2.x). */
function luminance(hex: string): number {
  const ch = hexRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Контрастный цвет текста на заливке: белый или почти чёрный. */
function textOn(hex: string): string {
  const L = luminance(hex);
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? '#FFFFFF' : '#111111';
}

/** Ближайшее число из шкалы (шкала может быть пустой — тогда запасное). */
function nearestNum(list: number[], target: number, fallback: number): number {
  let best = fallback;
  let bestD = Infinity;
  for (const n of list) {
    if (!Number.isFinite(n)) continue;
    const d = Math.abs(n - target);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/** До max значений из отсортированной шкалы, равномерно по диапазону. */
function spreadNums(list: number[], max: number): number[] {
  if (list.length <= max) return list.slice();
  const out: number[] = [];
  for (let i = 0; i < max; i++) {
    const idx = Math.round((i * (list.length - 1)) / (max - 1));
    const v = list[idx];
    if (v !== undefined && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Первое семейство CSS-стека: «Manrope, system-ui, sans-serif» → «Manrope». */
function primaryFamily(stack: string): string {
  return String(stack ?? '')
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

/** Обрезает имя узла до 28 символов. */
function cut(s: string, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

/** Поле названия: черновик с живым патчем, синхронизация с внешних изменений. */
function NameField({ value, onName }: { value: string; onName: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const pushed = useRef(value);

  useEffect(() => {
    if (value !== pushed.current) {
      pushed.current = value;
      setDraft(value);
    }
  }, [value]);

  return (
    <input
      className="dc-input"
      data-field="name"
      type="text"
      maxLength={80}
      placeholder="Название системы"
      aria-label="Название системы"
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const t = raw.trim().slice(0, 80);
        if (t) {
          pushed.current = t;
          onName(raw);
        }
      }}
      onBlur={() => {
        if (!draft.trim()) setDraft(value);
      }}
    />
  );
}

/** Строка роли палитры: подпись, color-input и hex-поле. */
function ColorRow({ role, hex, onHex }: { role: RoleDef; hex: string; onHex: (hex: string) => void }) {
  const [draft, setDraft] = useState(hex);
  const pushed = useRef(hex);

  useEffect(() => {
    if (hex !== pushed.current) {
      pushed.current = hex;
      setDraft(hex);
    }
  }, [hex]);

  return (
    <div className="dc-color" data-role={role.id}>
      <span className="dc-color-label">
        <b>{role.label}</b>
        <i>{role.usage}</i>
      </span>
      <input
        type="color"
        className="dc-pick"
        aria-label={role.label}
        value={hex6(hex)}
        onChange={(e) => {
          const h = e.target.value.toLowerCase();
          pushed.current = h;
          setDraft(h);
          if (h !== hex) onHex(h);
        }}
      />
      <input
        type="text"
        className="dc-hex"
        aria-label={role.label + ', hex'}
        value={draft}
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const n = parseHex(raw);
          if (n && n !== hex) {
            pushed.current = n;
            onHex(n);
          }
        }}
        onBlur={() => {
          const n = parseHex(draft);
          if (!n) setDraft(hex);
          else if (n !== draft) setDraft(n);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </div>
  );
}

/** Поле шкалы: числа через запятую; ошибка — возврат к прежним значениям и .dc-err. */
function ScaleField({
  label,
  hint,
  scale,
  values,
  min,
  max,
  onCommit
}: {
  label: string;
  hint: string;
  scale: 'type' | 'space' | 'radius';
  values: number[];
  min: number;
  max: number;
  onCommit: (nums: number[]) => void;
}) {
  const [draft, setDraft] = useState(values.join(', '));
  const [err, setErr] = useState('');
  const synced = useRef(values.join(', '));

  useEffect(() => {
    const text = values.join(', ');
    if (text !== synced.current) {
      synced.current = text;
      setDraft(text);
      setErr('');
    }
  }, [values]);

  const commit = () => {
    const parts = draft.split(/[,\s;]+/).filter((p) => p.length > 0);
    const nums: number[] = [];
    let bad = parts.length === 0;
    if (!bad) {
      for (const p of parts) {
        const n = Number(p.replace(',', '.'));
        if (!Number.isFinite(n) || n < min || n > max) {
          bad = true;
          break;
        }
        nums.push(Math.round(n));
      }
    }
    if (bad) {
      setDraft(values.join(', '));
      setErr(parts.length === 0 ? 'Введи числа через запятую' : 'Числа должны быть от ' + min + ' до ' + max);
      return;
    }
    setErr('');
    const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
    setDraft(sorted.join(', '));
    onCommit(sorted);
  };

  const id = 'dc-scale-' + scale;
  return (
    <div className="dc-field">
      <label className="dc-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="dc-input"
        type="text"
        data-scale={scale}
        value={draft}
        spellCheck={false}
        placeholder={hint}
        onChange={(e) => {
          setDraft(e.target.value);
          if (err) setErr('');
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {err ? (
        <p className="dc-err" role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}

/** Студия дизайн-кода: пресеты, токены, превью, действия и аудит. */
function DesignCodeStudio() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);

  const [code, setCode] = useState<DesignCode>(() =>
    doc.designCode ? normalizeDesignCode(doc.designCode) : designCodePreset('strict')
  );
  const [issues, setIssues] = useState<CodeIssue[] | null>(null);
  const [msg, setMsg] = useState('');

  // Escape закрывает окно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDesignCode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patch = (p: Partial<DesignCode>) => {
    setCode((c) => normalizeDesignCode({ ...c, ...p }));
    setMsg('');
  };

  const col = (id: string) => code.colors.find((c) => c.id === id)?.hex ?? '#000000';
  const bg = col('bg');
  const surface = col('surface');
  const text = col('text');
  const muted = col('muted');
  const line = col('line');
  const accent = col('accent');
  const accent2 = col('accent2');

  const hFont = code.fonts.heading;
  const bFont = code.fonts.body;
  const hSize = nearestNum(code.typeScale, 26, 26);
  const pSize = nearestNum(code.typeScale, 15, 15);
  const nSize = nearestNum(code.typeScale, 12, 12);
  const cardPad = nearestNum(code.spacing, 20, 20);
  const gap = nearestNum(code.spacing, 10, 10);
  const btnPy = nearestNum(code.spacing, 8, 8);
  const btnPx = nearestNum(code.spacing, 20, 20);
  const cardR = nearestNum(code.radii, 16, 16);
  const btnR = nearestNum(code.radii, 8, 8);
  const cardShadow = code.shadows[0]?.css || 'none';
  const samples = spreadNums(code.typeScale, 5);

  const applyPreset = (pre: { label: string; code: DesignCode }) => {
    setCode(normalizeDesignCode(pre.code));
    setIssues(null);
    setMsg('Пресет: ' + pre.label);
  };

  const isPresetOn = (pre: DesignCode) =>
    code.name === pre.name && code.colors.every((c) => (pre.colors.find((x) => x.id === c.id)?.hex ?? '') === c.hex);

  const setColor = (id: string, hex: string) => {
    patch({ colors: code.colors.map((c) => (c.id === id ? { ...c, hex } : c)) });
  };

  const onApply = () => {
    const applied = applyDesignCode(doc, code, { ids: selection, target: 'auto', colors: true, type: true, radii: true });
    const next = setDesignCode(applied.doc, code);
    commit(next, 'дизайн-код · применить');
    setMsg(applied.log[0] || '');
    setIssues(lintDesignCode(next, code));
  };

  const onLint = () => {
    setIssues(lintDesignCode(doc, code));
    setMsg('');
  };

  const onFix = () => {
    const res = fixDesignCode(doc, code, { ids: selection, target: 'auto' });
    const next = setDesignCode(res.doc, code);
    commit(next, 'дизайн-код · исправить');
    setIssues(lintDesignCode(next, code));
    setMsg(res.log[0] || '');
  };

  const onExtract = () => {
    const ex = extractDesignCode(doc, code);
    setCode(ex);
    commit(setDesignCode(doc, ex), 'дизайн-код · из доски');
    setIssues(null);
    setMsg('Токены собраны из доски');
  };

  const onSave = () => {
    commit(setDesignCode(doc, code), 'дизайн-код · сохранить');
    setMsg('Дизайн-код сохранён в документе');
  };

  const onExport = (kind: 'css' | 'json') => {
    if (kind === 'css') downloadText('tokens.css', 'text/css;charset=utf-8', designCodeCss(code));
    else downloadText('tokens.json', 'application/json;charset=utf-8', designCodeJson(code));
    setMsg(kind === 'css' ? 'Файл tokens.css скачан' : 'Файл tokens.json скачан');
  };

  const total = issues ? issues.length : 0;
  const shown = issues ? issues.slice(0, MAX_ISSUES) : [];
  const errCount = issues ? issues.filter((it) => it.severity === 'error').length : 0;
  const warnCount = total - errCount;

  return (
    <div className="dc-backdrop" onClick={() => closeDesignCode()}>
      <div
        className="dc-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dc-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="dc-head">
          <div className="dc-head-t">
            <span className="dc-badge" aria-hidden="true">
              <Icon name="sliders" size={18} />
            </span>
            <div className="dc-head-text">
              <h2 className="dc-title" id="dc-title">
                Дизайн-код
              </h2>
              <p className="dc-sub">Токены системы: палитра, типографика, шкалы, аудит доски</p>
            </div>
          </div>
          <button
            type="button"
            className="dc-x"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeDesignCode()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="dc-quick" role="group" aria-label="Пресеты дизайн-кода">
          {PRESETS.map((pre) => {
            const on = isPresetOn(pre.code);
            return (
              <button
                key={pre.id}
                type="button"
                className={'dc-chip' + (on ? ' is-on' : '')}
                data-preset={pre.id}
                title={pre.hint}
                aria-pressed={on}
                onClick={() => applyPreset(pre)}
              >
                {pre.label}
              </button>
            );
          })}
        </div>

        <div className="dc-body">
          <section className="dc-form">
            <h3 className="dc-h">Основное</h3>
            <label className="dc-field">
              <span className="dc-label">Название системы</span>
              <NameField value={code.name} onName={(v) => patch({ name: v })} />
            </label>

            <h3 className="dc-h">Палитра</h3>
            <div className="dc-colors">
              {ROLES.map((r) => (
                <ColorRow key={r.id} role={r} hex={col(r.id)} onHex={(h) => setColor(r.id, h)} />
              ))}
            </div>

            <h3 className="dc-h">Типографика</h3>
            <div className="dc-row">
              <label className="dc-field">
                <span className="dc-label">Шрифт заголовков</span>
                <select
                  className="dc-select"
                  data-field="font_heading"
                  value={code.fonts.heading}
                  onChange={(e) => patch({ fonts: { ...code.fonts, heading: e.target.value } })}
                >
                  {DESIGN_CODE_FONT_OPTIONS.heading.map((o) => (
                    <option key={o.css} value={o.css}>
                      {o.label}
                    </option>
                  ))}
                  {DESIGN_CODE_FONT_OPTIONS.heading.some((o) => o.css === code.fonts.heading) ? null : (
                    <option value={code.fonts.heading}>{'Текущий: ' + primaryFamily(code.fonts.heading)}</option>
                  )}
                </select>
              </label>
              <label className="dc-field">
                <span className="dc-label">Шрифт текста</span>
                <select
                  className="dc-select"
                  data-field="font_body"
                  value={code.fonts.body}
                  onChange={(e) => patch({ fonts: { ...code.fonts, body: e.target.value } })}
                >
                  {DESIGN_CODE_FONT_OPTIONS.body.map((o) => (
                    <option key={o.css} value={o.css}>
                      {o.label}
                    </option>
                  ))}
                  {DESIGN_CODE_FONT_OPTIONS.body.some((o) => o.css === code.fonts.body) ? null : (
                    <option value={code.fonts.body}>{'Текущий: ' + primaryFamily(code.fonts.body)}</option>
                  )}
                </select>
              </label>
            </div>
            <div className="dc-row">
              <label className="dc-field">
                <span className="dc-label">Вес заголовков</span>
                <select
                  className="dc-select"
                  data-field="weight_heading"
                  value={String(code.weights.heading)}
                  onChange={(e) => patch({ weights: { ...code.weights, heading: Number(e.target.value) } })}
                >
                  {DESIGN_CODE_WEIGHTS.map((w) => (
                    <option key={w.value} value={String(w.value)}>
                      {w.label}
                    </option>
                  ))}
                  {DESIGN_CODE_WEIGHTS.some((w) => w.value === code.weights.heading) ? null : (
                    <option value={String(code.weights.heading)}>{code.weights.heading}</option>
                  )}
                </select>
              </label>
              <label className="dc-field">
                <span className="dc-label">Вес текста</span>
                <select
                  className="dc-select"
                  data-field="weight_body"
                  value={String(code.weights.body)}
                  onChange={(e) => patch({ weights: { ...code.weights, body: Number(e.target.value) } })}
                >
                  {DESIGN_CODE_WEIGHTS.map((w) => (
                    <option key={w.value} value={String(w.value)}>
                      {w.label}
                    </option>
                  ))}
                  {DESIGN_CODE_WEIGHTS.some((w) => w.value === code.weights.body) ? null : (
                    <option value={String(code.weights.body)}>{code.weights.body}</option>
                  )}
                </select>
              </label>
            </div>

            <h3 className="dc-h">Шкалы</h3>
            <ScaleField
              key="type"
              label="Шкала кеглей, px"
              hint="12, 14, 16, 20, 24, 32"
              scale="type"
              values={code.typeScale}
              min={8}
              max={400}
              onCommit={(nums) => patch({ typeScale: nums })}
            />
            <ScaleField
              key="space"
              label="Шкала отступов, px"
              hint="4, 8, 12, 16, 24, 32"
              scale="space"
              values={code.spacing}
              min={1}
              max={400}
              onCommit={(nums) => patch({ spacing: nums })}
            />
            <ScaleField
              key="radius"
              label="Шкала радиусов, px"
              hint="0, 8, 16, 24, 999"
              scale="radius"
              values={code.radii}
              min={0}
              max={999}
              onCommit={(nums) => patch({ radii: nums })}
            />
            <p className="dc-note">Числа через запятую или пробел; шкала сортируется и чистится от дублей.</p>
          </section>

          <section className="dc-side">
            <div className="dc-preview" style={{ background: bg, color: text, borderColor: line }}>
              <div className="dc-pv-meta" style={{ fontFamily: bFont, fontSize: nSize, color: muted }}>
                {code.name}
              </div>
              <div
                className="dc-pv-card"
                style={{
                  background: surface,
                  borderColor: line,
                  borderRadius: cardR,
                  boxShadow: cardShadow,
                  padding: cardPad,
                  marginTop: gap
                }}
              >
                <div className="dc-pv-chips" style={{ marginBottom: gap }}>
                  <span
                    className="dc-pv-chip"
                    style={{ background: accent2, color: textOn(accent2), fontFamily: bFont }}
                  >
                    Метка
                  </span>
                  <span
                    className="dc-pv-chip is-line"
                    style={{ borderColor: line, color: muted, fontFamily: bFont }}
                  >
                    Дизайн-код
                  </span>
                </div>
                <h3
                  className="dc-pv-h"
                  style={{ fontFamily: hFont, fontWeight: code.weights.heading, fontSize: hSize, color: text }}
                >
                  Заголовок карточки
                </h3>
                <p
                  className="dc-pv-p"
                  style={{ fontFamily: bFont, fontWeight: code.weights.body, fontSize: pSize, color: muted }}
                >
                  Основной текст и подписи. Шрифты, кегли, отступы и радиусы берутся из токенов дизайн-кода.
                </p>
                <span
                  className="dc-pv-btn"
                  style={{
                    background: accent,
                    color: textOn(accent),
                    fontFamily: bFont,
                    fontWeight: 600,
                    fontSize: pSize,
                    borderRadius: btnR,
                    padding: btnPy + 'px ' + btnPx + 'px'
                  }}
                >
                  Кнопка
                </span>
              </div>

              <div className="dc-swatches" style={{ marginTop: gap + 6 }}>
                {code.colors.map((c) => (
                  <span className="dc-sw" key={c.id} title={c.label + ' — ' + c.usage}>
                    <i style={{ background: c.hex, borderColor: line }} />
                    <span className="dc-sw-hex" style={{ color: muted }}>
                      {c.hex}
                    </span>
                  </span>
                ))}
              </div>

              <div className="dc-samples" style={{ marginTop: gap + 6 }}>
                {samples.map((s) => (
                  <span className="dc-sample" key={s}>
                    <span
                      className="dc-sample-a"
                      style={{ fontFamily: hFont, fontWeight: code.weights.heading, fontSize: s, lineHeight: 1 }}
                    >
                      Aa
                    </span>
                    <span className="dc-sample-n" style={{ color: muted }}>
                      {s}
                    </span>
                  </span>
                ))}
              </div>

              <div className="dc-radii" style={{ marginTop: gap + 6 }}>
                {code.radii.map((r) => (
                  <span className="dc-rad" key={r}>
                    <i style={{ borderRadius: r >= 999 ? 999 : r, background: surface, borderColor: line }} />
                    <span className="dc-rad-n" style={{ color: muted }}>
                      {r >= 999 ? 'pill' : r}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <div className="dc-actions">
              <button
                type="button"
                className="dc-primary"
                data-action="apply"
                title="Сохранить код в документе и привести цвета, шрифты, кегли и радиусы слоёв к коду"
                onClick={onApply}
              >
                Применить к доске
              </button>
              <button
                type="button"
                className="dc-ghost"
                data-action="lint"
                title="Показать расхождения слоёв с кодом и контраст текста"
                onClick={onLint}
              >
                Проверить доску
              </button>
              <button
                type="button"
                className="dc-ghost"
                data-action="fix"
                title="Свести цвета, шрифты, кегли, веса и радиусы к коду"
                onClick={onFix}
              >
                Исправить всё
              </button>
              <button
                type="button"
                className="dc-ghost"
                data-action="extract"
                title="Взять палитру, шрифты, кегли и радиусы из слоёв доски"
                onClick={onExtract}
              >
                Собрать из доски
              </button>
              <button
                type="button"
                className="dc-ghost"
                data-action="save"
                title="Записать код в документ без правки слоёв"
                onClick={onSave}
              >
                Сохранить код
              </button>
            </div>

            <div className="dc-exports">
              <button
                type="button"
                className="dc-ghost"
                data-export="css"
                title="CSS-переменные токенов"
                onClick={() => onExport('css')}
              >
                <Icon name="download" size={15} /> tokens.css
              </button>
              <button
                type="button"
                className="dc-ghost"
                data-export="json"
                title="Токены в JSON"
                onClick={() => onExport('json')}
              >
                <Icon name="download" size={15} /> tokens.json
              </button>
              <span className="dc-spacer" />
              <button type="button" className="dc-ghost" onClick={() => closeDesignCode()}>
                Закрыть
              </button>
            </div>

            {msg ? <p className="dc-msg">{msg}</p> : null}

            <div className="dc-audit">
              {issues === null ? (
                <p className="dc-hint">
                  Нажми «Проверить доску» — покажем расхождения с кодом и контраст текста.
                </p>
              ) : issues.length === 0 ? (
                <p className="dc-ok">Доска соответствует дизайн-коду — нарушений нет.</p>
              ) : (
                <>
                  <div className="dc-audit-head">
                    <span className="dc-audit-n">Нарушений: {total}</span>
                    {errCount > 0 ? <span className="dc-audit-e">ошибки: {errCount}</span> : null}
                    {warnCount > 0 ? <span className="dc-audit-w">предупреждения: {warnCount}</span> : null}
                  </div>
                  <div className="dc-issues">
                    {shown.map((it, i) => (
                      <button
                        key={it.nodeId + ':' + it.kind + ':' + i}
                        type="button"
                        className={'dc-issue ' + (it.severity === 'error' ? 'is-error' : 'is-warn')}
                        data-kind={it.kind}
                        data-node={it.nodeId}
                        title={it.nodeName + ' — ' + it.message}
                        onClick={() => select([it.nodeId])}
                      >
                        <span className="dc-issue-node">{cut(it.nodeName || it.nodeId, 28)}</span>
                        <span className="dc-issue-msg">{it.message}</span>
                      </button>
                    ))}
                    {issues.length > MAX_ISSUES ? (
                      <p className="dc-more">…и ещё {issues.length - MAX_ISSUES}</p>
                    ) : null}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Студия «Дизайн-код»; монтируется в App один раз. */
export default function DesignCodeSheet() {
  const open = useDesignCodeUi((s) => s.open);
  if (!open) return null;
  return <DesignCodeStudio />;
}
