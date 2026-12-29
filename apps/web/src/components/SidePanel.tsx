import Inspector from './Inspector';
import AccountPanel from './AccountPanel';
import KeyField from './KeyField';
import KnowledgePanel from './KnowledgePanel';
import { useEditor } from '../state';
import { applyPlugin, getPlugin } from '../lib/plugins';

export type SideTab = 'props' | 'file' | 'knowledge';

export default function SidePanel({
  tab,
  onTab,
  open
}: {
  tab: SideTab;
  onTab: (t: SideTab) => void;
  open?: boolean;
}) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);

  /** Применяет плагин к текущей доске. */
  const applyById = async (id: string) => {
    const plugin = getPlugin(id);
    if (!plugin) return;
    const res = await applyPlugin(plugin, doc, useEditor.getState().selection);
    commit(res.doc, 'плагин · ' + plugin.name);
  };

  return (
    <aside className={'panel inspector' + (open ? ' open' : '')}>
      <div className="tabs">
        <button className={tab === 'props' ? 'active' : ''} onClick={() => onTab('props')}>
          Свойства
        </button>
        <button className={tab === 'file' ? 'active' : ''} onClick={() => onTab('file')}>
          Файл
        </button>
        <button className={tab === 'knowledge' ? 'active' : ''} onClick={() => onTab('knowledge')}>
          Знания
        </button>
      </div>
      {tab === 'props' ? (
        <>
          <KeyField />
          <Inspector />
        </>
      ) : null}
      {tab === 'file' ? (
        <>
          <div className="panel-title">Файл и ключ</div>
          <AccountPanel />
        </>
      ) : null}
      {tab === 'knowledge' ? (
        <>
          <div className="panel-title">Знания и подходы</div>
          <KnowledgePanel onApplyPlugin={applyById} />
        </>
      ) : null}
    </aside>
  );
}
