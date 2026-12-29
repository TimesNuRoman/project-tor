import { useAgents } from '../lib/agents';
import { useEditor } from '../state';

export default function AgentCursors() {
  const cursors = useAgents((s) => s.cursors);
  const viewport = useEditor((s) => s.viewport);
  if (!cursors.length) return null;
  return (
    <div className="agent-cursors">
      {cursors.map((c) => (
        <div
          key={c.name}
          className={'agent-cursor' + (c.active ? ' active' : '')}
          style={{
            transform: 'translate(' + (c.x * viewport.zoom + viewport.x) + 'px,' + (c.y * viewport.zoom + viewport.y) + 'px)',
            color: c.color
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M4 2l14 8.5-6.2 1.3L9 18.2 4 2z" />
          </svg>
          <span className="cursor-label" style={{ background: c.color }}>
            {c.name}
          </span>
        </div>
      ))}
    </div>
  );
}
