import { useEffect, useMemo, useState } from 'react';
import {
  CATEGORIES,
  MEMORY_KINDS,
  type Approach,
  type MemoryEntry
} from '@panel/core';
import PluginsPanel from './PluginsPanel';
import {
  createApproachById,
  extendApproachById,
  getApproach,
  getMemory,
  getTree,
  loadKnowledge,
  onKnowledge,
  rememberEntry
} from '../lib/knowledge';
import Icon from './Icon';

/**
 * Панель знаний: дерево подходов с фильтрами и рабочее хранилище агента.
 * Здесь же видно, что агент узнал за прошлые задачи.
 */
export default function KnowledgePanel({ onApplyPlugin }: { onApplyPlugin?: (id: string) => void }) {
  // revision — счётчик перерисовки: хранилище живёт вне React.
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<'tree' | 'memory' | 'plugins'>('tree');
  const [category, setCategory] = useState('');
  const [group, setGroup] = useState('');
  const [tag, setTag] = useState('');
  const [tool, setTool] = useState('');
  const [format, setFormat] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [memKind, setMemKind] = useState('');
  const [memQuery, setMemQuery] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadKnowledge().then(() => setRevision((v) => v + 1));
    return onKnowledge(() => setRevision((v) => v + 1));
  }, []);

  const tree = useMemo(
    () => {
      void revision;
      return getTree({ category: category || undefined, group: group || undefined, tag: tag || undefined, tool: tool || undefined, format: format || undefined, query: query || undefined });
    },
    [category, group, tag, tool, format, query, revision]
  );
  const memory = useMemo(
    () => {
      void revision;
      return getMemory({ kind: memKind || undefined, query: memQuery || undefined, limit: 50 });
    },
    [memKind, memQuery, revision]
  );
  const open = openId ? getApproach(openId) : null;

  const saveNote = async () => {
    const text = note.trim();
    if (!text) return;
    setBusy(true);
    try {
      await rememberEntry({
        kind: 'decision',
        title: text.slice(0, 80),
        body: text,
        tags: category ? [category] : [],
        author: 'user',
        weight: 0.7
      });
      setNote('');
      setView('memory');
    } finally {
      setBusy(false);
    }
  };

  const addVariant = async (a: Approach) => {
    const text = window.prompt('Свой вариант подхода «' + a.title + '»:');
    if (!text) return;
    setBusy(true);
    try {
      await extendApproachById(a.id, { title: text.slice(0, 60), note: text, addedBy: 'user' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="knowledge">
      <div className="knowledge-tabs">
        <button className={view === 'tree' ? 'active' : ''} onClick={() => setView('tree')}>
          Подходы
        </button>
        <button className={view === 'memory' ? 'active' : ''} onClick={() => setView('memory')}>
          Хранилище {memory.length ? '(' + memory.length + ')' : ''}
        </button>
        <button className={view === 'plugins' ? 'active' : ''} onClick={() => setView('plugins')}>
          Плагины
        </button>
      </div>

      {view === 'tree' ? (
        <>
          <div className="knowledge-filters">
            <input
              className="knowledge-search"
              placeholder="Поиск по подходам"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select value={category} onChange={(e) => setCategory(e.target.value)} title="Категория">
              <option value="">все категории</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <select value={group} onChange={(e) => setGroup(e.target.value)} title="Подкатегория">
              <option value="">любая группа</option>
              {tree.facets.groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select value={tag} onChange={(e) => setTag(e.target.value)} title="Тег">
              <option value="">любой тег</option>
              {tree.facets.tags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select value={tool} onChange={(e) => setTool(e.target.value)} title="Инструмент">
              <option value="">любой инструмент</option>
              {tree.facets.tools.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select value={format} onChange={(e) => setFormat(e.target.value)} title="Формат">
              <option value="">любой формат</option>
              {tree.facets.formats.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          {category ? (
            <p className="knowledge-hint">
              {CATEGORIES.find((c) => c.id === category)?.hint}
            </p>
          ) : null}

          <div className="knowledge-list">
            {tree.approaches.map((a) => (
              <div key={a.id} className={'knowledge-item' + (openId === a.id ? ' open' : '')}>
                <button className="knowledge-item-head" onClick={() => setOpenId(openId === a.id ? null : a.id)}>
                  <span className="knowledge-item-title">{a.title}</span>
                  <span className="knowledge-item-hint">{a.hint}</span>
                  <span className="knowledge-item-meta">
                    {a.group} · {a.tools.length} инстр. · {a.variants.length} вариантов
                  </span>
                </button>
                {openId === a.id && open ? (
                  <div className="knowledge-item-body">
                    {open.summary ? <p className="knowledge-sum">{open.summary}</p> : null}
                    <ol className="knowledge-steps">
                      {open.steps.map((s, i) => (
                        <li key={i}>
                          {s.text}
                          {s.tool ? <code>{s.tool}</code> : null}
                        </li>
                      ))}
                    </ol>
                    {open.variants.length ? (
                      <div className="knowledge-variants">
                        <div className="knowledge-variants-head">Свои варианты</div>
                        {open.variants.map((v) => (
                          <div key={v.id} className="knowledge-variant">
                            <b>{v.title}</b>
                            <span>{v.note}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <button className="insp-btn wide" disabled={busy} onClick={() => void addVariant(open)}>
                  <Icon name="plus" size={13} /> Дополнить подход
                </button>
                  </div>
                ) : null}
              </div>
            ))}
            {!tree.approaches.length ? <div className="empty">По фильтру ничего не нашлось</div> : null}
          </div>
          <div className="knowledge-total">Подходов всего: {tree.total}</div>
        </>
      ) : null}
      {view === 'memory' ? (
        <>
          <div className="knowledge-filters">
            <input
              className="knowledge-search"
              placeholder="Поиск по хранилищу"
              value={memQuery}
              onChange={(e) => setMemQuery(e.target.value)}
            />
            <select value={memKind} onChange={(e) => setMemKind(e.target.value)} title="Тип знания">
              <option value="">все типы</option>
              {MEMORY_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.title}
                </option>
              ))}
            </select>
          </div>
          <div className="knowledge-note">
            <textarea
              rows={3}
              placeholder="Записать знание для будущих задач: решение, палитра, формула, урок"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="insp-btn wide" disabled={busy} onClick={() => void saveNote()}>
              Записать в хранилище
            </button>
          </div>
          <div className="knowledge-list">
            {memory.map((m) => (
              <MemoryRow key={m.id} entry={m} />
            ))}
            {!memory.length ? <div className="empty">В хранилище пока пусто</div> : null}
          </div>
        </>
      ) : null}
      {view === 'plugins' ? <PluginsPanel onApply={onApplyPlugin} /> : null}
    </div>
  );
}

function MemoryRow({ entry }: { entry: MemoryEntry }) {
  const kind = MEMORY_KINDS.find((k) => k.id === entry.kind);
  return (
    <div className="knowledge-item">
      <div className="knowledge-item-head static">
        <span className="knowledge-item-title">{entry.title}</span>
        <span className="knowledge-item-meta">
          {kind?.title ?? entry.kind} · {entry.author}
          {entry.tags.length ? ' · ' + entry.tags.join(', ') : ''}
        </span>
      </div>
      <div className="knowledge-item-body">
        <p className="knowledge-sum">{entry.body}</p>
      </div>
    </div>
  );
}
