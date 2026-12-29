import { useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { LIBRARY, type LibCategory, type LibItem } from '../lib/library';
import { STYLE_PRESETS, SKILLS, type StylePreset } from '../lib/presets';
import { api } from '../lib/api';
import { applyPlugin, getPlugin } from '../lib/plugins';
import { useEditor } from '../state';

export type DrawerKind = 'library' | 'skills' | 'workspace' | 'browser';

export interface Attachment {
  id: string;
  kind: 'file' | 'url' | 'project' | 'skill' | 'image';
  name: string;
  text?: string;
  /** Картинка вложения (data URL) — уходит модели как изображение. */
  src?: string;
  /** Уменьшенная копия для миниатюры в чате и хранения в истории. */
  preview?: string;
}

const TITLES: Record<DrawerKind, string> = {
  library: 'Design library',
  skills: 'Pick a skill',
  workspace: 'Add from workspace',
  browser: 'Import from browser'
};

const CATEGORY_LABELS: Record<LibCategory, string> = {
  styles: 'Стили',
  assets: 'Ассеты',
  plugins: 'Плагины',
  shaders: 'Эффекты',
  photo: 'Фото',
  fonts: 'Шрифты',
  colors: 'Цвет',
  animations: 'Анимации'
};

export default function ContextDrawer({
  kind,
  projects,
  onClose,
  onPickStyle,
  onPickSkill,
  onAttach,
  onApplyShader
}: {
  kind: DrawerKind;
  projects: { id: string; title: string }[];
  onClose: () => void;
  onPickStyle: (preset: StylePreset) => void;
  onPickSkill: (prompt: string) => void;
  onAttach: (attachment: Omit<Attachment, 'id'>) => void;
  onApplyShader: (gradient: [string, string], radius: number, glass: number) => void;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [category, setCategory] = useState<LibCategory>('styles');
  const [query, setQuery] = useState('');

  const importUrl = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { text, title } = await api.fetchUrl(url.trim());
      onAttach({ kind: 'url', name: title || url.trim(), text });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pickLibraryItem = (item: LibItem) => {
    if (item.plugin) {
      const plugin = getPlugin(item.plugin);
      if (!plugin) return;
      void applyPlugin(plugin, useEditor.getState().doc, useEditor.getState().selection).then((res) => {
        if (res.summary.includes('картинки на доске нет')) return;
        useEditor.getState().commit(res.doc, 'плагин: ' + item.name);
        onClose();
      });
      return;
    }
    if (item.apply?.kind === 'style' && item.apply.preset) {
      const preset = STYLE_PRESETS.find((p) => p.id === item.apply!.preset);
      if (preset) onPickStyle(preset);
      return;
    }
    if (item.apply?.kind === 'shader' && item.apply.gradient) {
      onApplyShader(item.apply.gradient, item.apply.radius ?? 16, item.apply.glass ?? 0);
      return;
    }
    if (item.prompt) {
      onAttach({ kind: 'skill', name: item.name, text: 'Референс — ' + item.name + ': ' + item.prompt });
    }
  };

  const groups = LIBRARY.filter((g) => g.category === category);
  const items = groups[0]?.items.filter((i) => !query.trim() || i.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  return createPortal(
    <aside className="context-drawer">
      <header>
        <h3>{TITLES[kind]}</h3>
        <button className="icon-btn" onClick={onClose} title="Закрыть">
          <Icon name="minus" size={18} />
        </button>
      </header>

      {kind === 'library' ? (
        <>
          <div className="lib-tabs">
            {(Object.keys(CATEGORY_LABELS) as LibCategory[]).map((c) => (
              <button key={c} className={c === category ? 'active' : ''} onClick={() => setCategory(c)}>
                {CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
          <div className="drawer-content">
            <input
              className="lib-search"
              value={query}
              placeholder="Поиск по библиотеке…"
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="style-grid">
              {items.map((item) => (
                <button key={item.id} className="style-card" onClick={() => pickLibraryItem(item)}>
                  {item.swatches ? (
                    <span className="style-swatches">
                      {item.swatches.map((c) => (
                        <i key={c} style={{ background: c }} />
                      ))}
                    </span>
                  ) : (
                    <span className="style-swatches lib-icon">
                      <Icon
                        name={
                          category === 'assets'
                            ? 'image'
                            : category === 'plugins'
                              ? 'command'
                              : category === 'shaders'
                                ? 'sparkles'
                                : 'sparkles'
                        }
                        size={18}
                      />
                    </span>
                  )}
                  <span className="style-name">{item.name}</span>
                  <span className="style-hint">{item.hint}</span>
                </button>
              ))}
              {items.length === 0 ? <div className="empty">Ничего не найдено</div> : null}
            </div>
          </div>
        </>
      ) : null}

      {kind === 'skills' ? (
        <div className="drawer-content">
          <div className="skill-list">
            {SKILLS.map((s) => (
              <button key={s.id} className="skill-item" onClick={() => onPickSkill(s.prompt)}>
                <Icon name="sparkles" size={18} />
                <span>
                  <b>{s.name}</b>
                  <small>{s.hint}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {kind === 'workspace' ? (
        <div className="drawer-content">
          <div className="skill-list">
            {projects.length === 0 ? <div className="empty">Проектов пока нет</div> : null}
            {projects.map((p) => (
              <button
                key={p.id}
                className="skill-item"
                onClick={() => onAttach({ kind: 'project', name: p.title, text: 'Проект: ' + p.title })}
              >
                <Icon name="frame" size={18} />
                <span>
                  <b>{p.title}</b>
                  <small>проект в облаке</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {kind === 'browser' ? (
        <div className="drawer-content">
          <div className="browser-import">
            <p>Вставь ссылку — текст страницы будет вытянут и добавлен в контекст.</p>
            <input
              value={url}
              placeholder="https://example.com"
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void importUrl();
              }}
            />
            <button className="primary-btn" onClick={() => void importUrl()} disabled={busy}>
              {busy ? 'Загружаю…' : 'Импортировать'}
            </button>
            {error ? <div className="note error">{error}</div> : null}
          </div>
        </div>
      ) : null}
    </aside>,
    document.body
  );
}
