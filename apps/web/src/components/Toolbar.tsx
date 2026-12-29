import { useEditor, type Tool } from '../state';
import { downloadImage, downloadText, pickFile } from '../lib/persist';
import { openDesign, saveDesign } from '../lib/designFile';
import { designTokens, exportHtml, exportSvg, type Document } from '@panel/core';
import { captureSheet } from '../lib/canvasCapture';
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

export default function Toolbar({
  onCommand,
  onHelp,
  agentOpen,
  onToggleAgent,
  onHome
}: {
  onCommand: () => void;
  onHelp: () => void;
  agentOpen: boolean;
  onToggleAgent: () => void;
  onHome: () => void;
}) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const doc = useEditor((s) => s.doc);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const newDoc = useEditor((s) => s.newDoc);
  const commit = useEditor((s) => s.commit);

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
    const node = {
      id,
      type: 'image' as const,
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
    };
    commit({ ...doc, nodes: [...doc.nodes, node] }, 'add image');
  };

  const btn = (icon: IconName, title: string, onClick: () => void, active = false) => (
    <button className={'icon-btn' + (active ? ' active' : '')} title={title} onClick={onClick}>
      <Icon name={icon} size={22} />
    </button>
  );

  return (
    <header className="toolbar">
      <button className="brand" onClick={onHome} title="На главную">
        <span className="logo-mark">T</span>
        Project Tor
      </button>

      <div className="tool-group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={'icon-btn' + (tool === t.id ? ' active' : '')}
            title={t.label + ' (' + t.key + ')'}
            onClick={() => setTool(t.id)}
          >
            <Icon name={t.icon} size={22} />
          </button>
        ))}
        {btn('image', 'Вставить картинку', importImage)}
      </div>

      <div className="tool-group right">
        {btn('command', 'Палитра команд (Ctrl+K)', onCommand)}
        {btn('sparkles', 'Агент (Ctrl+Shift+A)', onToggleAgent, agentOpen)}
        {btn('help', 'Горячие клавиши (?)', onHelp)}
        {btn('undo', 'Отменить (Ctrl+Z)', undo)}
        {btn('redo', 'Повторить (Ctrl+Shift+Z)', redo)}
        {btn('plus', 'Новый дизайн', newDoc)}
        {btn('folder', 'Открыть .design', openPen)}
        {btn('download', 'Сохранить .design', savePen)}
        {btn('code', 'Экспорт в HTML+CSS', () =>
          downloadText('design.html', exportHtml(doc, { title: 'Project Tor' }), 'text/html')
        )}
        {btn('image', 'Экспорт в SVG', () => downloadText('design.svg', exportSvg(doc), 'image/svg+xml'))}
        {btn('camera', 'Экспорт в PNG', () => {
          void captureSheet(doc.size, 1440).then((png) => {
            if (png) downloadImage('design.png', png);
          });
        })}
        {btn('code', 'Экспорт в JSON (токены)', () =>
          downloadText('design.tokens.json', JSON.stringify(designTokens(doc), null, 2), 'application/json')
        )}
      </div>
    </header>
  );
}
