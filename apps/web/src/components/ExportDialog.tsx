import { useEffect, useMemo, useState } from 'react';
import Icon, { type IconName } from './Icon';
import { useExportUi, type ExportTarget } from '../lib/exportUi';
import {
  EXPORT_MIME,
  blobToBase64,
  downloadExportFile,
  exportSheetList,
  makeExportFile,
  type ExportDest,
  type ExportFormat
} from '../lib/exportProject';
import { saveFile } from '../lib/storage';
import { driveRun, driveStatus, type DriveStatus } from '../lib/drive';

const FORMATS: { id: ExportFormat; label: string; hint: string; icon: IconName }[] = [
  { id: 'pdf', label: 'PDF', hint: 'Документ для печати и отправки', icon: 'file' },
  { id: 'png', label: 'PNG', hint: 'Картинка листа', icon: 'image' },
  { id: 'svg', label: 'SVG', hint: 'Векторный файл', icon: 'export' },
  { id: 'html', label: 'HTML', hint: 'Живая страница или код', icon: 'code' },
  { id: 'design', label: '.design', hint: 'Проект Project Tor, редактируемый', icon: 'layers' }
];

const DESTS: { id: ExportDest; label: string; hint: string; icon: IconName }[] = [
  { id: 'share', label: 'Поделиться', hint: 'Отправить файл через меню «Поделиться»', icon: 'link' },
  { id: 'download', label: 'Скачать файл', hint: 'На устройство, в загрузки', icon: 'download' },
  { id: 'storage', label: 'В Хранилище', hint: 'Останется в приложении, раздел «Хранилище»', icon: 'folder' },
  { id: 'drive', label: 'На облачный диск', hint: 'Яндекс.Диск, Google Drive, Dropbox…', icon: 'drive' }
];

export default function ExportDialog() {
  const target = useExportUi((s) => s.target);
  if (!target) return null;
  return <ExportModal key={target.title + ':' + target.doc.nodes.length} target={target} />;
}

function ExportModal({ target }: { target: ExportTarget }) {
  const close = useExportUi((s) => s.close);
  const sheets = useMemo(() => exportSheetList(target.doc), [target.doc]);
  const activeSheet = sheets.find((s) => s.isActive)?.id ?? sheets[0]?.id ?? '';
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [sheetIds, setSheetIds] = useState<string[]>(() => sheets.map((s) => s.id));
  const [sheetId, setSheetId] = useState<string>(activeSheet);
  const [dest, setDest] = useState<ExportDest>('share');
  const [drive, setDrive] = useState<{ loading: boolean; st: DriveStatus | null; error: string }>({
    loading: true,
    st: null,
    error: ''
  });
  const [drivePath, setDrivePath] = useState('/');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void driveStatus()
      .then((st) => {
        if (alive) setDrive({ loading: false, st, error: '' });
      })
      .catch((e) => {
        if (alive) setDrive({ loading: false, st: null, error: String((e as Error)?.message || e || 'диск недоступен') });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, close]);

  const toggleSheet = (id: string) => {
    setSheetIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    setResult('');
    setError('');
  };

  const driveReady = !drive.loading && !!drive.st?.configured;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setResult('');
    setError('');
    try {
      const chosenSheets = format === 'pdf' ? sheets.filter((s) => sheetIds.includes(s.id)).map((s) => s.id) : [sheetId];
      if (format === 'pdf' && !chosenSheets.length) throw new Error('Выбери хотя бы один лист для PDF.');
      if (format !== 'design' && format !== 'pdf' && !chosenSheets[0]) throw new Error('В проекте нет листа для экспорта.');
      const out = await makeExportFile(target.doc, format, { title: target.title, sheetIds: chosenSheets });
      if (dest === 'share') {
        const file = new File([out.blob], out.name, { type: out.mime || EXPORT_MIME[format] });
        const nav = navigator as Navigator & {
          canShare?: (data?: { files?: File[] }) => boolean;
          share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
        };
        if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
          try {
            await nav.share({
              files: [file],
              title: target.title || 'Проект Project Tor',
              text: 'Проект Project Tor: ' + (target.title || 'Проект')
            });
            setResult('Файл «' + out.name + '» открыт в меню «Поделиться».');
          } catch (e) {
            if ((e as Error)?.name === 'AbortError') {
              setResult('Поделиться отменено.');
            } else {
              throw e;
            }
          }
        } else {
          // Браузер не умеет отдавать файлы в меню «Поделиться» — скачиваем файл и подсказываем, что дальше.
          downloadExportFile(out.name, out.blob);
          setResult('Браузер не поддерживает «Поделиться» файлом — файл «' + out.name + '» скачан, отправь его вручную.');
        }
      } else if (dest === 'download') {
        downloadExportFile(out.name, out.blob);
        setResult('Файл «' + out.name + '» скачан на устройство.');
      } else if (dest === 'storage') {
        const rec = await saveFile({
          name: out.name,
          mime: out.mime || EXPORT_MIME[format],
          blob: out.blob,
          source: 'export',
          projectId: target.projectId ?? null,
          projectTitle: target.title
        });
        if (!rec) throw new Error('Хранилище недоступно или переполнено.');
        setResult('Сохранено в Хранилище: «' + rec.name + '».');
      } else {
        const st = await driveStatus().catch(() => null);
        if (!st?.configured) throw new Error('Облачный диск не подключён. Включи его в Интеграциях → Облачный диск.');
        const data = await blobToBase64(out.blob);
        const path = drivePath.trim() || '/';
        const res = await driveRun('upload', { path, name: out.name, mime: out.mime || EXPORT_MIME[format], data });
        if (!res || res.ok === false) throw new Error(String((res as { error?: string } | null)?.error || 'диск не принял файл'));
        setResult('Загружено на облачный диск: ' + (path.replace(/\/+$/, '') || '') + '/' + out.name);
      }
    } catch (e) {
      setError(String((e as Error)?.message || e || 'Не удалось экспортировать файл'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ex-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="ex-modal" role="dialog" aria-modal="true" aria-label="Экспорт проекта">
        <header className="ex-head">
          <div>
            <h2>Экспорт проекта</h2>
            <div className="ex-sub">{target.title || 'Проект'}</div>
          </div>
          <button type="button" className="ex-close" onClick={() => !busy && close()} aria-label="Закрыть">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="ex-body">
          <section className="ex-sec">
            <h3>Формат</h3>
            <div className="ex-formats">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={'ex-format' + (format === f.id ? ' is-on' : '')}
                  aria-pressed={format === f.id}
                  data-format={f.id}
                  onClick={() => {
                    setFormat(f.id);
                    setResult('');
                    setError('');
                  }}
                >
                  <span className="ex-format-ic">
                    <Icon name={f.icon} size={18} />
                  </span>
                  <span className="ex-format-text">
                    <b>{f.label}</b>
                    <em>{f.hint}</em>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="ex-sec">
            <h3>Что сохранить</h3>
            {format === 'design' ? (
              <div className="ex-note">
                Весь проект: все листы, блоки, код и настройки — файл снова откроется в Project Tor.
              </div>
            ) : null}
            {format === 'pdf' ? (
              <div className="ex-sheets" data-export-sheets="1">
                {sheets.map((s) => {
                  const on = sheetIds.includes(s.id);
                  return (
                    <label key={s.id} className={'ex-sheet' + (on ? ' is-on' : '')}>
                      <input type="checkbox" checked={on} onChange={() => toggleSheet(s.id)} />
                      <span className="ex-sheet-name">{s.name}</span>
                      <span className="ex-sheet-size">{s.w}×{s.h}</span>
                    </label>
                  );
                })}
              </div>
            ) : null}
            {format !== 'design' && format !== 'pdf' ? (
              sheets.length > 1 ? (
                <select className="ex-select" value={sheetId} onChange={(e) => { setSheetId(e.target.value); setResult(''); setError(''); }}>
                  {sheets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.w}×{s.h}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="ex-note">
                  Лист: {sheets[0]?.name ?? 'Лист 1'} · {sheets[0]?.w ?? target.doc.size.w}×{sheets[0]?.h ?? target.doc.size.h}
                </div>
              )
            ) : null}
          </section>

          <section className="ex-sec">
            <h3>Куда сохранить</h3>
            <div className="ex-dests">
              {DESTS.map((d) => {
                const disabled = d.id === 'drive' && !driveReady;
                const on = dest === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={'ex-dest' + (on ? ' is-on' : '')}
                    aria-pressed={on}
                    data-dest={d.id}
                    disabled={disabled}
                    onClick={() => {
                      setDest(d.id);
                      setResult('');
                      setError('');
                    }}
                  >
                    <span className="ex-dest-ic">
                      <Icon name={d.icon} size={18} />
                    </span>
                    <span className="ex-dest-text">
                      <b>{d.label}</b>
                      <em>
                        {d.id === 'drive'
                          ? drive.loading
                            ? 'Проверяем подключение…'
                            : drive.st?.configured
                              ? drive.st.providerLabel + (drive.st.account ? ' · ' + drive.st.account : '')
                              : 'Не подключён: Интеграции → Облачный диск'
                          : d.hint}
                      </em>
                    </span>
                  </button>
                );
              })}
            </div>
            {dest === 'drive' && driveReady ? (
              <label className="ex-drivepath">
                <span>Папка на диске</span>
                <input
                  value={drivePath}
                  placeholder="/"
                  onChange={(e) => setDrivePath(e.target.value)}
                  spellCheck={false}
                />
              </label>
            ) : null}
          </section>
        </div>

        <footer className="ex-foot">
          {error ? <div className="ex-msg is-err">{error}</div> : null}
          {result ? <div className="ex-msg is-ok">{result}</div> : null}
          <div className="ex-actions">
            <button type="button" className="ex-btn ghost" onClick={() => !busy && close()}>
              {result ? 'Готово' : 'Отмена'}
            </button>
            <button type="button" className="ex-btn primary" disabled={busy} onClick={() => void run()}>
              {busy ? 'Готовим файл…' : 'Экспортировать'}
              {!busy ? <Icon name="download" size={16} /> : null}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
