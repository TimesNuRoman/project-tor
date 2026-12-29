import { useEffect, useMemo, useState } from 'react';
import type { Plugin } from '@panel/core';
import {
  forkPluginById,
  getPlugin,
  listPlugins,
  loadPlugins,
  onPlugins,
  pluginFacets,
  removePlugin
} from '../lib/plugins';
import Icon from './Icon';

/**
 * Библиотека плагинов: карточки с иконкой, описанием и кнопкой
 * «применить». Свои плагины (написанные агентом) можно удалить.
 */
export default function PluginsPanel({ onApply }: { onApply?: (id: string) => void }) {
  const [rev, setRev] = useState(0);
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    void loadPlugins().then(() => setRev((v) => v + 1));
    return onPlugins(() => setRev((v) => v + 1));
  }, []);

  const plugins = useMemo(
    () => listPlugins({ tag: tag || undefined, query: query || undefined }),
    [tag, query, rev]
  );
  const facets = useMemo(() => pluginFacets(), []);
  const open = openId ? getPlugin(openId) : null;

  const remove = async (p: Plugin) => {
    if (!window.confirm('Удалить плагин «' + p.name + '»?')) return;
    await removePlugin(p.id);
    setRev((v) => v + 1);
  };

  const fork = async (p: Plugin) => {
    const res = await forkPluginById(p.id);
    if (res.ok && res.plugin) {
      setOpenId(res.plugin.id);
      setRev((v) => v + 1);
    } else {
      window.alert(res.message);
    }
  };

  return (
    <div className="plugins">
      <div className="knowledge-filters">
        <input
          className="knowledge-search"
          placeholder="Поиск по плагинам"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={tag} onChange={(e) => setTag(e.target.value)} title="Тег">
          <option value="">любой тег</option>
          {facets.tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="plugin-grid">
        {plugins.map((p) => (
          <div key={p.id} className={'plugin-card' + (openId === p.id ? ' open' : '')}>
            <button className="plugin-card-head" onClick={() => setOpenId(openId === p.id ? null : p.id)}>
              <span className={'plugin-icon' + (p.icon.kind === 'image' ? ' is-image' : '')}>
                {p.icon.kind === 'image' ? (
                  <img src={p.icon.value} alt="" />
                ) : (
                  <span>{p.icon.value}</span>
                )}
              </span>
              <span className="plugin-card-text">
                <span className="plugin-card-title">{p.name}</span>
                <span className="plugin-card-desc">{p.description || p.when}</span>
                <span className="plugin-card-meta">
                  {p.author === 'builtin' ? 'встроенный' : p.forkOf ? 'форк · ' + p.forkOf : 'написан: ' + p.author} · в. {p.version} ·{' '}
                  {p.ops.length} оп.
                </span>
              </span>
            </button>
            {openId === p.id && open ? (
              <div className="plugin-card-body">
                {open.forkOf ? (
                  <p className="knowledge-sum">
                    Форк встроенного <code>{open.forkOf}</code> — правь копию, оригинал не меняется.
                  </p>
                ) : null}
                {open.when ? <p className="knowledge-sum">Когда применять: {open.when}</p> : null}
                {open.ops.length ? (
                  <div className="plugin-ops">
                    {open.ops.slice(0, 8).map((o, i) => (
                      <div key={i} className="plugin-op">
                        {o.op === 'photo'
                          ? 'фото · ' + String(o.action ?? '')
                          : String(o.op) + ' ' + String(o.type ?? o.name ?? '')}
                      </div>
                    ))}
                    {open.ops.length > 8 ? (
                      <div className="plugin-op more">ещё {open.ops.length - 8} операций</div>
                    ) : null}
                  </div>
                ) : null}
                {open.finish ? <p className="knowledge-sum">Доделать: {open.finish}</p> : null}
                {open.changelog.length ? (
                  <div className="knowledge-variants">
                    <div className="knowledge-variants-head">История</div>
                    {open.changelog.slice(0, 4).map((c, i) => (
                      <div key={i} className="knowledge-variant">
                        <span>{c}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="plugin-card-actions">
                  <button className="insp-btn wide" onClick={() => onApply?.(open.id)}>
                    <Icon name="sparkles" size={14} /> Применить на доску
                  </button>
                  {open.author === 'builtin' ? (
                    <button className="insp-btn" onClick={() => void fork(open)} title="Сделать свою копию (форк) для доработки">
                      <Icon name="copy" size={14} /> Форк
                    </button>
                  ) : null}
                  {open.author !== 'builtin' ? (
                    <button className="insp-btn" onClick={() => void remove(open)} title="Удалить плагин">
                      <Icon name="trash" size={14} />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ))}
        {!plugins.length ? <div className="empty">Плагинов по фильтру не нашлось</div> : null}
      </div>
    </div>
  );
}
