import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import DevTree from './DevTree';
import DevCenter from './DevCenter';
import DevPreview from './DevPreview';
import DevBottom from './DevBottom';
import { useDevStudio } from '../lib/devStudio';
import { switchMockSheet } from '../lib/mockLink';
import { useEditor } from '../state';

/**
 * Экран «Среда разработки»: дерево файлов, код с диффом, живое превью
 * с консолью и нижняя панель (история, терминал, тесты, git, секреты, процессы).
 */
export default function DevScreen({ onBack, onOpenEditor }: { onBack: () => void; onOpenEditor: () => void }) {
  const project = useDevStudio((s) => s.project);
  const server = useDevStudio((s) => s.server);
  const serverMsg = useDevStudio((s) => s.serverMsg);
  const connectServer = useDevStudio((s) => s.connectServer);
  const disconnectServer = useDevStudio((s) => s.disconnectServer);
  const resetProject = useDevStudio((s) => s.resetProject);
  const flash = useDevStudio((s) => s.flash);
  const setFlash = useDevStudio((s) => s.setFlash);
  const steps = useDevStudio((s) => s.history.steps.length);
  const mock = useDevStudio((s) => s.mock);
  const sheets = useEditor((s) => s.doc.sheets);
  const [confirmReset, setConfirmReset] = useState(false);

  // Среда разработки — тот же проект, что и макет: следим за документом
  // и подтягиваем файлы листа с его страницей при каждом изменении макета.
  useEffect(() => {
    useDevStudio.getState().syncFromMock();
    return useEditor.subscribe(() => useDevStudio.getState().syncFromMock());
  }, []);

  const files = useMemo(() => Object.values(project.entries).filter((e) => e.kind === 'file').length, [project]);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(''), 3500);
    return () => window.clearTimeout(t);
  }, [flash, setFlash]);

  return (
    <div className="dev-screen">
      <header className="dev-head">
        <button className="dev-head-btn" onClick={onBack} title="Назад" aria-label="Назад">
          <Icon name="arrowLeft" size={18} />
        </button>
        <div className="dev-head-title">
          <div className="dev-title">Среда разработки</div>
          <div className="dev-sub" data-dev="sub">
            Лист «{mock.sheetName}» · {mock.isCode ? 'код листа' : 'блоки, снимок'} · файлов {files} · шагов {steps}
          </div>
        </div>
        <span className="dev-mock-chip" data-dev="mock-link" title="Файлы среды — исходник активного листа макета: правка в коде меняет макет, правка макета меняет код">
          <span className="dev-dot" />
          Связано с макетом
        </span>
        {sheets && sheets.length > 1 ? (
          <select
            className="dev-sheet-select"
            data-dev="sheet-select"
            value={mock.sheetId}
            title="Активный лист макета"
            aria-label="Активный лист макета"
            onChange={(e) => switchMockSheet(e.target.value)}
          >
            {sheets.map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.name}
              </option>
            ))}
          </select>
        ) : null}
        <span className="grow" />
        <button
          className={'dev-chip' + (server === 'on' ? ' on' : server === 'error' ? ' err' : '')}
          data-dev="server-toggle"
          title={
            server === 'on'
              ? 'Сервер подключён: нажми, чтобы отключиться'
              : serverMsg || 'Подключить локальный сервер Project Tor: файлы на диск, терминал, тесты, git'
          }
          onClick={() => {
            if (server === 'on') disconnectServer();
            else if (server !== 'checking') void connectServer();
          }}
        >
          <span className="dev-dot" />
          {server === 'on' ? 'Сервер подключён' : server === 'checking' ? 'Проверяю сервер…' : 'Подключить сервер'}
        </button>
        <button
          className={'dev-btn' + (confirmReset ? ' danger' : '')}
          data-dev="reset"
          title="Вернуть стартовый проект (файлы и история сбросятся)"
          onClick={() => {
            if (!confirmReset) {
              setConfirmReset(true);
              return;
            }
            setConfirmReset(false);
            resetProject();
          }}
        >
          {confirmReset ? 'Точно сбросить? Ещё раз' : 'Сброс'}
        </button>
        <button className="dev-btn primary" data-dev="to-editor" onClick={onOpenEditor}>
          К макету
        </button>
      </header>

      <div className="dev-body">
        <aside className="dev-left">
          <DevTree />
        </aside>
        <section className="dev-mid">
          <DevCenter />
        </section>
        <DevPreview />
        <div className="dev-bottom-wrap">
          <DevBottom />
        </div>
      </div>

      {flash ? (
        <div className="dev-flash" role="status" data-dev="flash">
          {flash}
        </div>
      ) : null}
    </div>
  );
}
