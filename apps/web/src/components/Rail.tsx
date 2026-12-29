import { useEffect, useState } from 'react';
import { useEditor, type Tool } from '../state';
import { pickFile } from '../lib/persist';
import { openDesign, saveDesign } from '../lib/designFile';
import { exportHtml, exportSvg, type Document } from '@panel/core';
import Icon, { type IconName } from './Icon';

const TOOLS: { id: Tool; icon: IconName; label: string; key: string }[] = [
  { id: 'select', icon: 'cursor', label: 'Выбор', key: 'V' },
  { id: 'hand', icon: 'hand', label: 'Панорама', key: 'H' },
  { id: 'frame', icon: 'frame', label: 'Фрейм', key: 'F' },
  { id: 'rect', icon: 'square', label: 'Прямоугольник', key: 'R' },
  { id: 'ellipse', icon: 'circle', label: 'Эллипс', key: 'O' },
  { id: 'line', icon: 'line', label: 'Линия', key: 'L' },
  { id: 'text', icon: 'type', label: 'Текст', key: 'T' },
  { id: 'polygon', icon: 'polygon', label: 'Многоугольник', key: 'G' },
  { id: 'star', icon: 'star', label: 'Звезда', key: 'S' },
  { id: 'brush', icon: 'brush', label: 'Кисть', key: 'B' }
];

export default function Rail({
  onCommand,
  onHelp,
  agentOpen,
  onToggleAgent,
  onHome,
  panel,
  onTogglePanel,
  onOpenBrowser
}: {
  onCommand: () => void;
  onHelp: () => void;
  agentOpen: boolean;
  onToggleAgent: () => void;
  onHome: () => void;
  panel: 'none' | 'layers' | 'side';
  onTogglePanel: (p: 'layers' | 'side') => void;
  onOpenBrowser: () => void;
}) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const doc = useEditor((s) => s.doc);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const newDoc = useEditor((s) => s.newDoc);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);

  const savePen = () => saveDesign(doc);

  const openPen = async () => {
    try {
      const parsed = await openDesign();
      if (!parsed) return;
      commit(parsed, 'open');
    } catch (e) {
      alert('Не удалось прочитать файл: ' + (e as Error).message);
    }
  };

  const importImage = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    const src = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
    const id = 'img_' + Date.now().toString(36);
    commit(
      {
        ...doc,
        nodes: [
          ...doc.nodes,
          {
            id,
            type: 'image',
            name: file.name,
            x: 80,
            y: 80,
            w: 320,
            h: 220,
            rotation: 0,
            opacity: 1,
            visible: true,
            locked: false,
            fill: '#EEEEEE',
            stroke: null,
            strokeWidth: 1,
            radius: 0,
            src
          }
        ]
      },
      'add image'
    );
    select([id]);
  };

  const [tip, setTip] = useState<{ label: string; key: string | null; x: number; y: number } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Рельс не сворачивается сам при открытии панели — иначе невозможно
  // нажать вторую кнопку. Закрывается только тапом мимо.
  useEffect(() => {
    if (!mobileOpen) return;
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el.closest('.rail, .rail-toggle')) return;
      setMobileOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [mobileOpen]);

  const showTip = (e: React.MouseEvent<HTMLElement>, label: string, key: string | null) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, key, x: r.right + 12, y: r.top + r.height / 2 });
  };

  const tipBtn = (
    icon: IconName,
    label: string,
    key: string | null,
    onClick: () => void,
    active = false
  ) => (
    <button
      className={'icon-btn' + (active ? ' active' : '')}
      onMouseEnter={(e) => showTip(e, label, key)}
      onMouseLeave={() => setTip(null)}
      onFocus={(e) => showTip(e as unknown as React.MouseEvent<HTMLElement>, label, key)}
      onBlur={() => setTip(null)}
      onClick={onClick}
      aria-label={label}
    >
      <Icon name={icon} size={22} />
    </button>
  );

  const btn = tipBtn;

  return (
    <>
      <nav className={'rail' + (mobileOpen ? ' mobile-open' : '')}>
      <button className="rail-logo" onClick={onHome} title="Project Tor">
        <span className="logo-mark">T</span>
      </button>

      <div className="rail-group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={'icon-btn' + (tool === t.id ? ' active' : '')}
            onMouseEnter={(e) => showTip(e, t.label, t.key)}
            onMouseLeave={() => setTip(null)}
            onFocus={(e) => {
              if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
              showTip(e as unknown as React.MouseEvent<HTMLElement>, t.label, t.key);
            }}
            onBlur={() => setTip(null)}
            onClick={() => setTool(t.id)}
            aria-label={t.label}
          >
            <Icon name={t.icon} size={22} />
          </button>
        ))}
        {btn('image', 'Картинка', null, importImage)}
        {btn('search', 'Браузер', null, onOpenBrowser)}
      </div>

      <div className="rail-sep" />

      <div className="rail-group">
        {btn('layers', 'Слои', null, () => {
          // повторный тап по той же иконке — закрыть панель и свернуть рельс
          const wasOpen = panel === 'layers';
          onTogglePanel('layers');
          if (wasOpen) setMobileOpen(false);
        }, panel === 'layers')}
        {btn('sliders', 'Свойства', null, () => {
          const wasOpen = panel === 'side';
          onTogglePanel('side');
          if (wasOpen) setMobileOpen(false);
        }, panel === 'side')}
      </div>

      <div className="rail-sep" />

      <div className="rail-group">
        {btn('code', 'Среда разработки', null, () => {
          location.hash = '#/app/dev';
        })}
        {btn('command', 'Команды', '⌘K', onCommand)}
        {btn('sparkles', 'Агент', '⇧⌘A', onToggleAgent, agentOpen)}
        {btn('help', 'Подсказки', '?', onHelp)}
      </div>

      <div className="rail-sep" />

      <div className="rail-group">
        {btn('plus', 'Новый макет', null, newDoc)}
      </div>
      {tip ? (
        <div className="tip" style={{ left: tip.x, top: tip.y }}>
          {tip.label}
          {tip.key ? <kbd>{tip.key}</kbd> : null}
        </div>
      ) : null}
      </nav>
      <button className="rail-toggle" title="Инструменты" onClick={() => setMobileOpen((v) => !v)}>
        <Icon name={mobileOpen ? 'minus' : 'sliders'} size={22} />
      </button>
    </>
  );
}
