import { useEffect, useMemo, useState } from 'react';
import {
  wsDiffStat,
  wsFindDefinition,
  wsFindReferences,
  wsGrep,
  wsProjectMap,
  type WsDef,
  type WsIssue
} from '@panel/core';
import Icon from './Icon';
import { useDevStudio } from '../lib/devStudio';
import { convertActiveSheetToCode } from '../lib/mockLink';

type CenterTab = 'code' | 'map' | 'search';
type SearchMode = 'search' | 'refs' | 'def';

function CodeArea({ value, path, onChange, readOnly = false }: { value: string; path: string; onChange: (v: string) => void; readOnly?: boolean }) {
  const [scroll, setScroll] = useState(0);
  const lines = value.split('\n').length;
  return (
    <div className="dev-code">
      <div className="dev-gutter" aria-hidden="true">
        <div style={{ transform: 'translateY(' + -scroll + 'px)' }}>
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
      </div>
      <textarea
        className="dev-textarea"
        data-dev="editor"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        aria-label={'Код файла ' + path}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      />
    </div>
  );
}

function DiffView() {
  const diff = useDevStudio((s) => s.diff) ?? [];
  const applyBuffer = useDevStudio((s) => s.applyBuffer);
  const hideDiff = useDevStudio((s) => s.hideDiff);
  const stat = useMemo(() => wsDiffStat(diff), [diff]);
  return (
    <div className="dev-diff" data-dev="diff-view">
      <div className="dev-diff-head">
        <span className="dev-diff-title">Предпросмотр правки</span>
        <span className="dev-add">+{stat.add}</span>
        <span className="dev-del">−{stat.del}</span>
        <span className="grow" />
        <button className="dev-btn primary small" data-dev="apply" onClick={applyBuffer}>
          Применить
        </button>
        <button className="dev-btn small" data-dev="diff-hide" onClick={hideDiff}>
          Скрыть
        </button>
      </div>
      <div className="dev-diff-body">
        {diff.map((l, i) => (
          <div key={i} className={'dev-diff-line ' + l.kind}>
            <span className="dev-diff-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
            <span className="dev-diff-text">{l.text || ' '}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MapView() {
  const project = useDevStudio((s) => s.project);
  const select = useDevStudio((s) => s.select);
  const map = useMemo(() => wsProjectMap(project), [project]);
  return (
    <div className="dev-map" data-dev="map">
      <div className="dev-cards">
        <div className="dev-card">
          <span className="dev-card-num">{map.files}</span>
          <span className="dev-card-lab">файлов</span>
        </div>
        <div className="dev-card">
          <span className="dev-card-num">{map.imports.length}</span>
          <span className="dev-card-lab">импортов</span>
        </div>
        <div className="dev-card">
          <span className="dev-card-num">{map.exports.length}</span>
          <span className="dev-card-lab">экспортов</span>
        </div>
        <div className={'dev-card' + (map.missing.length ? ' bad' : '')}>
          <span className="dev-card-num">{map.missing.length}</span>
          <span className="dev-card-lab">битых</span>
        </div>
      </div>
      <div className="dev-map-sec">
        <div className="dev-map-lab">Точки входа</div>
        <div className="dev-chips">
          {map.entries.map((p) => (
            <button key={p} className="dev-link" onClick={() => select(p)}>
              {p}
            </button>
          ))}
          {!map.entries.length ? <span className="dev-muted">index.html не найден</span> : null}
        </div>
      </div>
      {Object.keys(map.scripts).length ? (
        <div className="dev-map-sec">
          <div className="dev-map-lab">Скрипты package.json</div>
          <div className="dev-chips">
            {Object.entries(map.scripts).map(([k, v]) => (
              <span key={k} className="dev-chip-static">
                <b>{k}</b> → {v}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {map.missing.length ? (
        <div className="dev-map-sec">
          <div className="dev-map-lab">Битые импорты</div>
          {map.missing.map((m, i) => (
            <button key={i} className="dev-map-row bad" onClick={() => select(m.from)}>
              {m.from} → {m.spec}
            </button>
          ))}
        </div>
      ) : null}
      <div className="dev-map-sec">
        <div className="dev-map-lab">Зависимости</div>
        {map.imports.length ? (
          map.imports.map((im, i) => (
            <button key={i} className="dev-map-row" onClick={() => select(im.from)}>
              <span className="dev-muted">{im.from}</span> → {im.spec}
              {im.to ? <span className="dev-ok"> ✓ {im.to}</span> : null}
            </button>
          ))
        ) : (
          <div className="dev-muted">Импортов между файлами нет</div>
        )}
      </div>
      {map.exports.length ? (
        <div className="dev-map-sec">
          <div className="dev-map-lab">Экспорты</div>
          <div className="dev-chips">
            {map.exports.map((e, i) => (
              <button key={i} className="dev-link" onClick={() => select(e.path)}>
                {e.name} · {e.path}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SearchView() {
  const project = useDevStudio((s) => s.project);
  const select = useDevStudio((s) => s.select);
  const [mode, setMode] = useState<SearchMode>('search');
  const [q, setQ] = useState('');
  const [regex, setRegex] = useState(false);

  const res = useMemo(() => {
    const query = q.trim();
    if (!query) return { matches: [] as ReturnType<typeof wsGrep>, def: null as WsDef | null, count: 0 };
    if (mode === 'def') {
      const d = wsFindDefinition(project, query);
      return { matches: [], def: d, count: d ? 1 : 0 };
    }
    const m = mode === 'refs' ? wsFindReferences(project, query) : wsGrep(project, query, { regex });
    return { matches: m, def: null, count: m.length };
  }, [project, q, regex, mode]);

  const modes: { id: SearchMode; label: string }[] = [
    { id: 'search', label: 'Поиск' },
    { id: 'refs', label: 'Где используется' },
    { id: 'def', label: 'Определение' }
  ];

  return (
    <div className="dev-search" data-dev="search">
      <form
        className="dev-search-form"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <input
          className="dev-input"
          data-dev="search-input"
          value={q}
          placeholder={mode === 'search' ? 'Что искать в файлах проекта…' : 'Имя функции или переменной'}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="dev-seg">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={'dev-seg-btn' + (mode === m.id ? ' is-on' : '')}
              data-dev={'search-' + m.id}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === 'search' ? (
          <label className="dev-check">
            <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />
            регулярное выражение
          </label>
        ) : null}
      </form>
      {q.trim() ? (
        mode === 'def' ? (
          <div className="dev-search-list">
            {res.def ? (
              <button className="dev-match" onClick={() => select(res.def!.path)}>
                <span className="dev-match-path">
                  {res.def.path}:{res.def.line}
                </span>
                <span className="dev-match-text">{res.def.text.trim()}</span>
              </button>
            ) : (
              <div className="dev-empty">Определение «{q.trim()}» не найдено</div>
            )}
          </div>
        ) : (
          <div className="dev-search-list">
            <div className="dev-muted dev-search-count">Найдено: {res.count}</div>
            {res.matches.slice(0, 120).map((m, i) => (
              <button key={i} className="dev-match" onClick={() => select(m.path)}>
                <span className="dev-match-path">
                  {m.path}:{m.line}
                </span>
                <span className="dev-match-text">{m.text.trim().slice(0, 200)}</span>
              </button>
            ))}
            {!res.matches.length ? <div className="dev-empty">Ничего не найдено</div> : null}
          </div>
        )
      ) : (
        <div className="dev-empty">Введи запрос: поиск идёт по всем файлам проекта, включая вложенные папки.</div>
      )}
    </div>
  );
}

function IssueStrip({ issues, onPick }: { issues: WsIssue[]; onPick: (path: string) => void }) {
  if (!issues.length) {
    return (
      <div className="dev-issues ok" data-dev="issues">
        <span className="dev-issues-ok">Замечаний нет: исходник листа и превью в порядке</span>
      </div>
    );
  }
  return (
    <div className="dev-issues" data-dev="issues">
      <div className="dev-issues-head">Замечания · {issues.length}</div>
      <div className="dev-issues-list">
        {issues.map((it, i) => (
          <button
            key={i}
            className={'dev-issue ' + (it.level === 'warn' ? 'warn' : 'error')}
            onClick={() => {
              if (it.path) onPick(it.path);
            }}
          >
            <span className="dev-issue-icon">
              <Icon name={it.level === 'warn' ? 'alert' : 'close'} size={13} />
            </span>
            <span className="dev-issue-path">
              {it.path || 'проект'}
              {it.line ? ':' + it.line : ''}
            </span>
            <span className="dev-issue-msg">{it.message}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Центр экрана: редактор кода, предпросмотр диффа, карта проекта, поиск и замечания. */
export default function DevCenter() {
  const project = useDevStudio((s) => s.project);
  const active = useDevStudio((s) => s.active);
  const buffer = useDevStudio((s) => s.buffer);
  const diff = useDevStudio((s) => s.diff);
  const issues = useDevStudio((s) => s.issues);
  const select = useDevStudio((s) => s.select);
  const setBuffer = useDevStudio((s) => s.setBuffer);
  const previewDiff = useDevStudio((s) => s.previewDiff);
  const applyBuffer = useDevStudio((s) => s.applyBuffer);
  const discardBuffer = useDevStudio((s) => s.discardBuffer);
  const linked = useDevStudio((s) => s.linked);
  const mock = useDevStudio((s) => s.mock);

  const [tab, setTab] = useState<CenterTab>('code');
  // Файл связанного блочного листа — снимок макета, только чтение.
  const ro = !!active && linked[active] === 'ro';
  const entry = active ? project.entries[active] : null;
  const saved = entry && entry.kind === 'file' ? entry.content : '';
  const text = buffer ?? saved;
  const dirty = buffer !== null && buffer !== saved;
  const lines = text ? text.split('\n').length : 0;

  // Дифф, открытый на предпросмотре, обновляется на лету при правке.
  useEffect(() => {
    if (diff !== null) previewDiff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffer]);

  // Ctrl+S / Cmd+S — применить правку шагом истории.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (tab === 'code' && dirty) applyBuffer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, dirty, applyBuffer]);

  const tabs: { id: CenterTab; label: string }[] = [
    { id: 'code', label: 'Код' },
    { id: 'map', label: 'Карта' },
    { id: 'search', label: 'Поиск' }
  ];

  return (
    <div className="dev-center">
      <div className="dev-center-head">
        <div className="dev-tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={'dev-tab' + (tab === t.id ? ' is-on' : '') + ' dev-center-tab'}
              data-dev-tab={t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'code' && active ? (
          <span className="dev-file-chip" data-dev="active-file" title={active}>
            {active}
            {dirty ? <span className="dev-dirty" title="Есть неприменённые правки" /> : null}
          </span>
        ) : null}
        <span className="grow" />
        {tab === 'code' && active && diff === null ? (
          <div className="dev-center-actions">
            {ro ? (
              <span className="dev-muted dev-saved" title="Снимок строится из блоков макета">снимок макета</span>
            ) : dirty ? (
              <>
                <button className="dev-btn small" data-dev="diff" onClick={previewDiff} title="Посмотреть правку построчно перед применением">
                  <Icon name="replace" size={14} />
                  Дифф
                </button>
                <button className="dev-btn primary small" data-dev="apply" onClick={applyBuffer} title="Применить правку шагом истории (Ctrl+S)">
                  <Icon name="check" size={14} />
                  Применить
                </button>
                <button className="dev-btn small" data-dev="discard" onClick={discardBuffer} title="Вернуть текст файла">
                  <Icon name="undo" size={14} />
                </button>
              </>
            ) : (
              <span className="dev-muted dev-saved">сохранено</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="dev-center-body">
        {tab === 'code' ? (
          diff !== null ? (
            <DiffView />
          ) : active && entry && entry.kind === 'file' ? (
            <div className="dev-code-wrap">
              {ro ? (
                <div className="dev-mock-note" data-dev="ro-note">
                  <span className="dev-mock-note-ic">
                    <Icon name="layers" size={16} />
                  </span>
                  <div className="dev-mock-note-text">
                    <b>Лист «{mock.sheetName}» собран из блоков</b>
                    <span>
                      {active} — снимок макета только для чтения. Переведи лист в код, и эти файлы станут исходником: правки здесь будут сразу менять макет.
                    </span>
                  </div>
                  <button
                    className="dev-btn primary small"
                    data-dev="to-code"
                    title="Превратить блоки листа в HTML/CSS/JS — макет станет кодовым листом"
                    onClick={() => convertActiveSheetToCode()}
                  >
                    <Icon name="code" size={14} />
                    Перевести в код
                  </button>
                </div>
              ) : null}
              <CodeArea value={text} path={active} onChange={setBuffer} readOnly={ro} />
            </div>
          ) : (
            <div className="dev-empty">
              <p>Выбери файл в дереве слева или создай новый — код откроется здесь целиком.</p>
              <p className="dev-muted">Правки применяются шагом истории: их можно откатить кнопкой в панели «История» внизу.</p>
            </div>
          )
        ) : tab === 'map' ? (
          <MapView />
        ) : (
          <SearchView />
        )}
      </div>

      {tab === 'code' ? (
        <div className="dev-center-foot">
          <span className="dev-muted">
            {active ? 'строк: ' + lines + ' · символов: ' + text.length : 'файл не выбран'}
          </span>
          <span className="grow" />
          {active ? (
            <button
              className="dev-link"
              data-dev="open-in-map"
              onClick={() => {
                setTab('map');
                select(active);
              }}
            >
              карта проекта
            </button>
          ) : null}
        </div>
      ) : null}

      <IssueStrip
        issues={issues}
        onPick={(p) => {
          select(p);
          setTab('code');
        }}
      />
    </div>
  );
}
