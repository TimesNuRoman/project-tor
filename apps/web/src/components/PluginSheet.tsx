import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import {
  pluginDefaults,
  pluginValues,
  resolvePluginOps,
  splitPluginOps,
  type Document,
  type GenerateStep,
  type PhotoStep,
  type Plugin,
  type PluginParam,
  type PluginPreset,
  type PluginValues,
  type SceneNode
} from '@panel/core';
import { applyPlugin, photoTargets, type PhotoSkip } from '../lib/plugins';

interface Props {
  plugin: Plugin;
  onClose: () => void;
  onOpenEditor: () => void;
}

const SKIP_NO_IMAGE =
  'Нужна картинка на доске: добавь фото в редактор и примени плагин ещё раз.';
const SKIP_NO_SELECTION =
  'Ничего не выбрано. Выдели картинку (или фрейм с ней) либо переключи поле «К каким картинкам» на «Выбранная, иначе последняя».';
const CONTENT_HINT =
  'Блок встанет под существующими элементами на доске (отступ 120 px); на пустой доске — в левый верхний угол.';
const BIG_IMAGE_PX = 12_000_000;
const PHOTO_TARGETS = ['first', 'last', 'all', 'selected', 'auto'];

function paramDomId(pluginId: string, paramId: string): string {
  return 'ps-' + pluginId + '-' + paramId;
}

/** Активно ли поле: без dependsOn — всегда, с ним — только при подходящем значении. */
function isParamActive(param: PluginParam, values: PluginValues): boolean {
  const dep = param.dependsOn;
  if (!dep) return true;
  return dep.in.includes(String(values[dep.id]));
}

function sameValue(a: string | number | boolean | undefined, b: string | number | boolean): boolean {
  if (typeof b === 'number') {
    const n = typeof a === 'number' ? a : Number.parseFloat(String(a));
    return Number.isFinite(n) && Math.abs(n - b) < 1e-6;
  }
  if (typeof b === 'boolean') return (a === true || a === 'true') === b;
  return String(a ?? '') === String(b);
}

/** Пресет, значения которого совпадают с текущими (сравниваем только его ключи). */
function activePresetOf(plugin: Plugin, values: PluginValues): PluginPreset | null {
  for (const preset of plugin.presets ?? []) {
    const keys = Object.keys(preset.values);
    if (!keys.length) continue;
    if (keys.every((k) => sameValue(values[k], preset.values[k]))) return preset;
  }
  return null;
}

function nodeLabel(n: SceneNode): string {
  return n.name?.trim() || n.id;
}

function flatten(nodes: SceneNode[]): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]) => {
    for (const n of list) {
      out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) walk(kids);
    }
  };
  walk(nodes);
  return out;
}

function textsUnder(n: SceneNode): SceneNode[] {
  if (n.type === 'text') return [n];
  const kids = (n as { children?: SceneNode[] }).children;
  return Array.isArray(kids) ? kids.flatMap(textsUnder) : [];
}

/** Строка «Что будет обработано» для фото-плагина. */
function describePhotoTarget(
  doc: Document,
  step: PhotoStep,
  selection: string[]
): { nodes: SceneNode[]; skip?: PhotoSkip; line: string } {
  const res = photoTargets(doc, step, selection);
  if (res.skip || !res.nodes.length) {
    return { nodes: [], skip: res.skip ?? 'no_image', line: '' };
  }
  const names = res.nodes.map(nodeLabel);
  if (step.id) return { nodes: res.nodes, line: 'Картинка: ' + names[0] };
  const target = step.target && PHOTO_TARGETS.includes(step.target) ? step.target : 'last';
  if (target === 'all') return { nodes: res.nodes, line: 'Все картинки на доске (' + res.nodes.length + ')' };
  if (target === 'first') return { nodes: res.nodes, line: 'Первая картинка на доске: ' + names[0] };
  if (target === 'auto' || target === 'selected') {
    const picked =
      target === 'selected' ? res.nodes : photoTargets(doc, { ...step, target: 'selected' }, selection).nodes;
    if (picked.length) {
      return {
        nodes: res.nodes,
        line:
          picked.length === 1
            ? 'Выбранная картинка: ' + nodeLabel(picked[0])
            : 'Выбранные картинки (' + picked.length + '): ' + picked.map(nodeLabel).join(', ')
      };
    }
  }
  return { nodes: res.nodes, line: 'Последняя картинка на доске: ' + names[names.length - 1] };
}

/** Строка «Куда применится» для плагинов-генераторов. */
function describeGenerate(doc: Document, selection: string[], step: GenerateStep): string {
  const selectedIds = new Set(selection);
  const found = selection.length ? flatten(doc.nodes ?? []).filter((n) => selectedIds.has(n.id)) : [];
  if (step.kind === 'fonts') {
    const seen = new Set<string>();
    const texts: SceneNode[] = [];
    for (const n of found) {
      for (const t of textsUnder(n)) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          texts.push(t);
        }
      }
    }
    if (texts.length) return 'Выделено текстов: ' + texts.length;
    const allTexts = flatten(doc.nodes ?? []).filter((n) => n.type === 'text');
    if (allTexts.length) {
      const best = allTexts.reduce((a, b) =>
        ((b as { fontSize?: number }).fontSize ?? 0) > ((a as { fontSize?: number }).fontSize ?? 0) ? b : a
      );
      const raw = String((best as { text?: string }).text ?? '').trim();
      const short = raw.length > 36 ? raw.slice(0, 36) + '…' : raw || 'Текст';
      return 'Самый крупный текст: «' + short + '»';
    }
    return 'Текста на доске нет — будет создан пример';
  }
  if (step.kind === 'frames') {
    if (found.length) return 'Выделено объектов: ' + found.length;
    const top = doc.nodes ?? [];
    if (top.length) return 'Весь макет (' + top.length + ' объектов)';
    return 'Пустая доска — создам «Ваш кадр»';
  }
  if (step.kind === 'brandbook') {
    return 'Соберёт бренд-бук отдельными листами' + (found.length ? ' (логотип: выделено объектов — ' + found.length + ')' : '');
  }
  if (step.kind === 'design_code') {
    return found.length ? 'Применит дизайн-код к выделенным слоям: ' + found.length : 'Применит дизайн-код ко всем слоям доски';
  }
  if (step.kind === 'composition') {
    return 'Соберёт композицию по референсу и добавит рамкой на доску';
  }
  if (step.kind === 'backdrop') {
    return 'Соберёт подложку под фото и добавит рамкой на доску';
  }
  if (step.kind === 'lettering') {
    return 'Окрасит часть надписи, зальёт буквы фото или добавит праздничный декор';
  }
  if (step.kind === 'anim') {
    if (found.length) return 'Анимация на выделенных объектах: ' + found.length;
    const top = doc.nodes ?? [];
    return top.length ? 'Анимация на всех объектах доски (' + top.length + ')' : 'Доска пуста';
  }
  return '';
}

function NumField({
  id,
  value,
  min,
  max,
  step,
  label,
  disabled,
  onChange
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = () => {
    const n = Number.parseFloat(draft.replace(',', '.'));
    if (!Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const c = clamp(n);
    setDraft(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <input
      id={id}
      className="ps-num"
      type="number"
      inputMode="decimal"
      aria-label={label}
      value={draft}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const n = Number.parseFloat(raw.replace(',', '.'));
        if (Number.isFinite(n) && n >= min && n <= max && n !== value) onChange(n);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

function ColorHex({
  id,
  value,
  placeholder,
  disabled,
  onChange
}: {
  id: string;
  value: string;
  placeholder?: string;
  disabled: boolean;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const valid = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s);
  return (
    <input
      id={id}
      className="ps-input ps-hex"
      type="text"
      value={draft}
      placeholder={placeholder ?? '#000000'}
      maxLength={7}
      spellCheck={false}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const t = raw.trim();
        if (valid(t)) onChange(t.toLowerCase());
      }}
      onBlur={() => {
        const t = draft.trim();
        if (valid(t)) {
          const hex = t.toLowerCase();
          setDraft(hex);
          if (hex !== value) onChange(hex);
        } else {
          setDraft(value);
        }
      }}
    />
  );
}

export default function PluginSheet({ plugin, onClose, onOpenEditor }: Props) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const [values, setValues] = useState<PluginValues>(() => pluginValues(plugin));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'warn'; text: string } | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const resolved = useMemo(() => splitPluginOps(resolvePluginOps(plugin, values)), [plugin, values]);
  const photoStep = resolved.photo[0];
  const genStep = resolved.generate[0];
  const activePreset = useMemo(() => activePresetOf(plugin, values), [plugin, values]);

  const photoInfo = useMemo(
    () => (photoStep ? describePhotoTarget(doc, photoStep, selection) : null),
    [doc, photoStep, selection]
  );
  const genLine = useMemo(
    () => (genStep ? describeGenerate(doc, selection, genStep) : ''),
    [doc, selection, genStep]
  );

  const hintLine =
    plugin.sheetHint ||
    (genStep && genStep.kind !== 'fonts' && genStep.kind !== 'frames' ? CONTENT_HINT : '');

  const skipLine = photoInfo?.skip
    ? photoInfo.skip === 'no_image'
      ? 'На доске нет картинки с загруженным фото — добавь картинку в редактор и открой плагин ещё раз.'
      : 'Ничего не выбрано — выдели картинку (или фрейм с ней) либо переключи «К каким картинкам» на «Выбранная, иначе последняя».'
    : '';
  const blocked = !!photoInfo && (!!photoInfo.skip || !photoInfo.line);
  const big = !!photoInfo && photoInfo.nodes.some((n) => n.w * n.h > BIG_IMAGE_PX);
  const canApply = !busy && !blocked;

  const setParam = (param: PluginParam, raw: string | number | boolean) => {
    setValues((prev) => pluginValues(plugin, { ...prev, [param.id]: raw }));
    setMessage(null);
  };

  const usePreset = (preset: PluginPreset) => {
    setValues(pluginValues(plugin, { ...pluginDefaults(plugin), ...preset.values }));
    setMessage(null);
  };

  const resetValues = () => {
    setValues(pluginValues(plugin));
    setMessage(null);
  };

  const apply = async () => {
    if (busyRef.current || blocked) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const st = useEditor.getState();
      const before = st.doc;
      const res = await applyPlugin(plugin, before, st.selection, values);
      if (res.photoSkip === 'no_image') {
        setMessage({ kind: 'warn', text: SKIP_NO_IMAGE });
        return;
      }
      if (res.photoSkip === 'no_selection') {
        setMessage({ kind: 'warn', text: SKIP_NO_SELECTION });
        return;
      }
      const oldIds = new Set(before.nodes.map((n) => n.id));
      const fresh = res.doc.nodes.filter((n) => !oldIds.has(n.id)).map((n) => n.id);
      st.commit(res.doc, 'плагин: ' + plugin.name);
      if (fresh.length) st.select(fresh);
      busyRef.current = false;
      setBusy(false);
      onClose();
      onOpenEditor();
    } catch (e) {
      setMessage({ kind: 'error', text: 'Не вышло: ' + ((e as Error)?.message ?? 'ошибка') });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const close = () => {
    if (busyRef.current) return;
    onClose();
  };

  const renderParam = (param: PluginParam) => {
    const id = paramDomId(plugin.id, param.id);
    const value = values[param.id];
    const active = isParamActive(param, values);
    const disabled = busy || !active;
    const hintText = param.hint ? param.hint + (active ? '' : ' Поле недоступно при текущих настройках.') : active ? '' : 'Поле недоступно при текущих настройках.';
    const hint = hintText ? <span className="ps-hint">{hintText}</span> : null;
    const fieldClass = 'ps-field' + (active ? '' : ' is-off');

    if (param.type === 'range') {
      const min = param.min ?? 0;
      const max = param.max ?? 100;
      const step = param.step ?? 1;
      const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
      const num = Number.isFinite(parsed) ? parsed : min;
      return (
        <div className={fieldClass} key={param.id}>
          <label className="ps-label" htmlFor={id}>
            {param.label}
          </label>
          <div className="ps-range-row">
            <input
              id={id}
              className="ps-range"
              type="range"
              min={min}
              max={max}
              step={step}
              value={Math.min(max, Math.max(min, num))}
              disabled={disabled}
              onChange={(e) => setParam(param, Number.parseFloat(e.target.value))}
            />
            <NumField
              id={id + '-num'}
              label={param.label + ', значение'}
              value={num}
              min={min}
              max={max}
              step={step}
              disabled={disabled}
              onChange={(n) => setParam(param, n)}
            />
            {param.unit ? <span className="ps-unit">{param.unit}</span> : null}
          </div>
          {hint}
        </div>
      );
    }

    if (param.type === 'select') {
      const options = param.options?.length
        ? param.options
        : [{ value: String(param.default), label: String(param.default) }];
      return (
        <div className={fieldClass} key={param.id}>
          <label className="ps-label" htmlFor={id}>
            {param.label}
          </label>
          <select
            id={id}
            className="ps-select"
            value={String(value)}
            disabled={disabled}
            onChange={(e) => setParam(param, e.target.value)}
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {hint}
        </div>
      );
    }

    if (param.type === 'toggle') {
      return (
        <div className={fieldClass + ' ps-field-toggle'} key={param.id}>
          <label className="ps-switch" htmlFor={id}>
            <input
              id={id}
              type="checkbox"
              checked={value === true}
              disabled={disabled}
              onChange={(e) => setParam(param, e.target.checked)}
            />
            <span className="ps-switch-ui" aria-hidden="true" />
            <span className="ps-switch-label">{param.label}</span>
          </label>
          {hint}
        </div>
      );
    }

    if (param.type === 'color') {
      const hex = String(value ?? '');
      const swatch = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : '#000000';
      return (
        <div className={fieldClass} key={param.id}>
          <label className="ps-label" htmlFor={id}>
            {param.label}
          </label>
          <div className="ps-color-row">
            <input
              className="ps-swatch"
              type="color"
              aria-label={param.label + ': выбрать цвет'}
              value={swatch}
              disabled={disabled}
              onChange={(e) => setParam(param, e.target.value)}
            />
            <ColorHex
              id={id}
              value={hex}
              placeholder={param.placeholder}
              disabled={disabled}
              onChange={(v) => setParam(param, v)}
            />
            {String(param.default) === '' ? (
              <button type="button" className="ps-auto" disabled={disabled} onClick={() => setParam(param, '')}>
                Авто
              </button>
            ) : null}
          </div>
          {hint}
        </div>
      );
    }

    const maxLen = param.maxLength ?? 400;
    return (
      <div className={fieldClass} key={param.id}>
        <label className="ps-label" htmlFor={id}>
          {param.label}
        </label>
        {maxLen > 400 ? (
          <textarea
            id={id}
            className="ps-input"
            rows={3}
            value={String(value ?? '')}
            placeholder={param.placeholder}
            maxLength={maxLen}
            disabled={disabled}
            onChange={(e) => setParam(param, e.target.value)}
          />
        ) : (
          <input
            id={id}
            className="ps-input"
            type="text"
            value={String(value ?? '')}
            placeholder={param.placeholder}
            maxLength={maxLen}
            disabled={disabled}
            onChange={(e) => setParam(param, e.target.value)}
          />
        )}
        {hint}
      </div>
    );
  };

  const titleId = 'ps-title-' + plugin.id;

  return (
    <div className="sh-backdrop ps-backdrop" onClick={close}>
      <div
        className="ps-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="ps-head">
          <div className="ps-head-t">
            <span className="ps-badge" aria-hidden="true">
              {plugin.icon.kind === 'image' ? (
                <img src={plugin.icon.value} alt="" />
              ) : (
                <span>{plugin.icon.value}</span>
              )}
            </span>
            <div className="ps-head-text">
              <h2 className="ps-title" id={titleId}>
                {plugin.name}
              </h2>
              {plugin.description ? <p className="ps-desc">{plugin.description}</p> : null}
            </div>
          </div>
          <button className="ps-x" type="button" onClick={close} aria-label="Закрыть" disabled={busy}>
            <Icon name="plus" size={18} />
          </button>
        </header>

        <div className="ps-body">
          {plugin.presets?.length ? (
            <div className="ps-presets">
              <div className="ps-chips" role="group" aria-label="Пресеты">
                {plugin.presets.map((preset) => {
                  const on = activePreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={'pm-chip ps-chip' + (on ? ' is-on' : '')}
                      aria-pressed={on}
                      title={preset.hint}
                      disabled={busy}
                      onClick={() => usePreset(preset)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                {!activePreset ? <span className="ps-custom">Свои настройки</span> : null}
              </div>
              {activePreset?.hint ? <p className="ps-preset-hint">{activePreset.hint}</p> : null}
            </div>
          ) : null}

          {hintLine ? <p className="ps-sheet-hint">{hintLine}</p> : null}

          {photoInfo || genLine ? (
            <div className={'ps-target' + (blocked ? ' is-warn' : '')}>
              <span className="ps-target-label">
                {photoInfo ? 'Что будет обработано' : 'Куда применится'}
              </span>
              <span className="ps-target-line">
                {photoInfo ? (blocked ? '—' : photoInfo.line) : genLine}
              </span>
            </div>
          ) : null}

          {plugin.params?.length ? (
            <div className="ps-fields">{(plugin.params ?? []).map(renderParam)}</div>
          ) : (
            <p className="ps-hint">У плагина нет настроек — он применится с параметрами по умолчанию.</p>
          )}

          {blocked && skipLine ? (
            <p className="ps-warn">
              <Icon name="alert" size={15} />
              <span>{skipLine}</span>
            </p>
          ) : null}

          {big ? (
            <p className="ps-warn">
              <Icon name="alert" size={15} />
              <span>Большая картинка — обработка может занять несколько секунд</span>
            </p>
          ) : null}

          {message ? (
            <div
              className={'ps-msg is-' + message.kind}
              role={message.kind === 'error' ? 'alert' : 'status'}
            >
              {message.text}
            </div>
          ) : null}
        </div>

        <footer className="ps-foot">
          <button type="button" className="ps-reset" onClick={resetValues} disabled={busy}>
            Сбросить
          </button>
          <span className="ps-foot-spacer" />
          <button type="button" className="ps-cancel" onClick={close} disabled={busy}>
            Отмена
          </button>
          <button
            type="button"
            className="ps-apply"
            onClick={() => void apply()}
            disabled={!canApply}
            aria-busy={busy}
            title={blocked ? skipLine : undefined}
          >
            {busy ? <span className="ps-spin" aria-hidden="true" /> : null}
            {busy ? 'Обработка…' : 'Применить'}
          </button>
        </footer>
      </div>
    </div>
  );
}
