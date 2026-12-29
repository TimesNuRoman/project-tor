import { useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { useEditor } from '../state';
import { fetchPage } from '../lib/webFetch';
import { codeFromPage, codeIsEmpty, codeSummary, setSheetCode } from '@panel/core';

/**
 * Встроенный браузер: смотришь референс и переносишь фронтенд на доску.
 */
export default function BrowserPanel({ onClose }: { onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [frameUrl, setFrameUrl] = useState('');

  const load = async () => {
    const target = url.trim();
    if (!target) return;
    setFrameUrl(/^https?:\/\//i.test(target) ? target : 'https://' + target);
    setNote('Открываю…');
  };

  const fetchHtml = async (): Promise<string> => {
    setBusy(true);
    setNote('Загружаю страницу…');
    try {
      const page = await fetchPage(url.trim());
      setNote('Страница: ' + (page.title || page.url) + ' · ' + page.text.length + ' символов');
      return page.html;
    } catch (err) {
      setNote('Ошибка: ' + (err as Error).message);
      return '';
    } finally {
      setBusy(false);
    }
  };

  const importToBoard = async () => {
    const html = await fetchHtml();
    if (!html) return;
    try {
      const code = codeFromPage(html);
      if (codeIsEmpty(code)) {
        setNote('В странице не нашлось кода.');
        return;
      }
      commit(setSheetCode(doc, code), 'import page');
      setNote('Код страницы взят на лист: ' + codeSummary(code));
      select([]);
    } catch (err) {
      setNote('Не удалось разобрать страницу: ' + (err as Error).message);
    }
  };

  const showCode = async () => {
    const html = await fetchHtml();
    if (html) setCode(html.slice(0, 20000));
  };

  return createPortal(
    <div className="browser-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="browser-bar">
        <input
          className="browser-url"
          value={url}
          placeholder="вставь ссылку на сайт"
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void load();
          }}
        />
        <button className="insp-btn" onClick={() => void load()} title="Открыть в предпросмотре">
          <Icon name="search" size={16} />
        </button>
        <button className="insp-btn" onClick={() => void importToBoard()} title="Взять код страницы на лист">
          <Icon name="download" size={16} />
        </button>
        <button className="insp-btn" onClick={() => void showCode()} title="Показать HTML">
          <Icon name="code" size={16} />
        </button>
        <button className="insp-btn" onClick={onClose} title="Закрыть">
          <Icon name="minus" size={16} />
        </button>
      </div>
      {note ? <div className="browser-note">{busy ? '⏳ ' : ''}{note}</div> : null}
      {frameUrl ? (
        <iframe className="browser-frame" src={frameUrl} title="Предпросмотр" sandbox="allow-scripts allow-same-origin allow-forms" />
      ) : (
        <div className="browser-empty">Открой сайт, чтобы посмотреть референс, потом нажми «взять код страницы на лист».</div>
      )}
      {code ? (
        <textarea className="browser-code" value={code} readOnly rows={6} />
      ) : null}
    </div>,
    document.body
  );
}
