import { useEffect, useRef, useState, type ReactElement } from 'react';
import Icon from './Icon';
import { useDevStudio } from '../lib/devStudio';
import {
  wsServerExec,
  wsServerGit,
  wsServerProc,
  wsServerSecretDel,
  wsServerSecretSet,
  wsServerSecrets,
  wsServerTest,
  type WsExecOut,
  type WsGitStatus,
  type WsProcInfo,
  type WsTestOut
} from '../lib/wsApi';

type BottomTab = 'history' | 'terminal' | 'tests' | 'git' | 'secrets' | 'proc';
type GitCommit = { hash: string; author: string; when: string; subject: string };

function ConnectNote({ what }: { what: string }) {
  const server = useDevStudio((s) => s.server);
  const serverMsg = useDevStudio((s) => s.serverMsg);
  const connectServer = useDevStudio((s) => s.connectServer);
  return (
    <div className="dev-empty dev-connect" data-dev="connect-note">
      <p>
        {what} работает через локальный сервер Project Tor: файлы проекта уходят на диск в папку проекта, команды
        выполняются там же. В приложении на компьютере сервер поднимается сам, для веба — «npm start» в папке server.
      </p>
      {server === 'error' && serverMsg ? <p className="dev-err-text">{serverMsg}</p> : null}
      <button
        className="dev-btn primary"
        data-dev="connect"
        disabled={server === 'checking'}
        onClick={() => void connectServer()}
      >
        {server === 'checking' ? 'Проверяю…' : server === 'on' ? 'Подключить заново' : 'Подключить сервер'}
      </button>
    </div>
  );
}

function HistoryPanel() {
  const history = useDevStudio((s) => s.history);
  const jumpTo = useDevStudio((s) => s.jumpTo);
  const undoStep = useDevStudio((s) => s.undoStep);
  const redoStep = useDevStudio((s) => s.redoStep);
  const steps = history.steps;

  return (
    <div className="dev-hist">
      <div className="dev-bar">
        <button className="dev-btn small" data-dev="undo" disabled={history.cursor <= 0} onClick={undoStep}>
          <Icon name="undo" size={14} />
          Шаг назад
        </button>
        <button className="dev-btn small" data-dev="redo" disabled={history.cursor >= steps.length} onClick={redoStep}>
          <Icon name="redo" size={14} />
          Шаг вперёд
        </button>
        <span className="dev-muted" data-dev="history-cursor">
          Курсор: {history.cursor} из {steps.length}
        </span>
        <span className="grow" />
        <button className="dev-btn small" data-dev="jump-start" disabled={history.cursor === 0} onClick={() => jumpTo(0)}>
          К началу
        </button>
        <button
          className="dev-btn small"
          data-dev="jump-end"
          disabled={history.cursor === steps.length}
          onClick={() => jumpTo(steps.length)}
        >
          К последнему
        </button>
      </div>
      {steps.length === 0 ? (
        <div className="dev-empty" data-dev="history-empty">
          Пока нет шагов. Правки файлов и действия агента появятся здесь — каждый шаг можно откатить кнопкой.
        </div>
      ) : (
        <div className="dev-hist-list" data-dev="history-list">
          {steps
            .slice()
            .reverse()
            .map((s, ri) => {
              const i = steps.length - 1 - ri;
              const applied = i < history.cursor;
              return (
                <div key={s.id + '-' + i} className={'dev-step' + (applied ? '' : ' future')} data-step={i + 1}>
                  <span className="dev-step-num">#{i + 1}</span>
                  <span className="dev-step-title" title={s.title}>
                    {s.title}
                  </span>
                  <span className="dev-step-meta">
                    {new Date(s.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · {s.changes.length} изм.
                  </span>
                  {applied ? (
                    <button
                      className="dev-step-btn"
                      data-dev="rollback"
                      data-step={i + 1}
                      title="Откатить проект к состоянию до этого шага"
                      onClick={() => jumpTo(i)}
                    >
                      Откатить
                    </button>
                  ) : (
                    <button
                      className="dev-step-btn redo"
                      data-dev="reapply"
                      data-step={i + 1}
                      title="Применить шаг снова"
                      onClick={() => jumpTo(i + 1)}
                    >
                      Повторить
                    </button>
                  )}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}

type TermRun = { cmd: string; out: string; meta: string; bad: boolean };

function TerminalPanel() {
  const server = useDevStudio((s) => s.server);
  const pid = useDevStudio((s) => s.pid);
  const [cmd, setCmd] = useState('');
  const [runs, setRuns] = useState<TermRun[]>([]);
  const [hist, setHist] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [runs, busy]);

  if (server !== 'on') return <ConnectNote what="Терминал" />;

  const run = async (raw?: string) => {
    const c = (raw ?? cmd).trim();
    if (!c || busy) return;
    setBusy(true);
    try {
      const r: WsExecOut = await wsServerExec(pid, c, 60000);
      const meta = r.timedOut ? 'таймаут' : 'код ' + (r.code === null ? '—' : r.code) + ' · ' + r.durationMs + ' мс';
      const out = [r.stdout, r.stderr ? '[stderr]\n' + r.stderr : '']
        .filter(Boolean)
        .join('\n')
        .trimEnd();
      setRuns((rs) => rs.concat({ cmd: c, out, meta, bad: r.code !== 0 || r.timedOut }).slice(-30));
      setHist((h) => [c, ...h.filter((x) => x !== c)].slice(0, 30));
      setHi(-1);
      setCmd('');
    } catch (e) {
      setRuns((rs) =>
        rs
          .concat({ cmd: c, out: String((e as Error)?.message || e), meta: 'ошибка', bad: true })
          .slice(-30)
      );
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && hist.length) {
      e.preventDefault();
      const n = Math.min(hist.length - 1, hi + 1);
      setHi(n);
      setCmd(hist[n]);
    } else if (e.key === 'ArrowDown' && hi >= 0) {
      e.preventDefault();
      const n = hi - 1;
      setHi(n);
      setCmd(n >= 0 ? hist[n] : '');
    }
  };

  return (
    <div className="dev-term" data-dev="terminal">
      <div className="dev-term-list" data-dev="term-output" ref={listRef}>
        {runs.length === 0 && !busy ? (
          <div className="dev-empty small">
            Команды выполняются в папке проекта на сервере: <code>ls</code>, <code>node -v</code>, <code>npm install</code>,{' '}
            <code>npx tsc --noEmit</code>. Секреты из вкладки «Секреты» подставляются в окружение, а не пишутся в файлы.
          </div>
        ) : null}
        {runs.map((r, i) => (
          <div key={i} className="dev-run" data-dev="term-run">
            <div className="dev-run-cmd">
              <span className="dev-prompt">$</span> {r.cmd}
              <span className={'dev-run-meta' + (r.bad ? ' bad' : '')}>{r.meta}</span>
            </div>
            {r.out ? <pre className="dev-run-out">{r.out}</pre> : null}
          </div>
        ))}
        {busy ? <div className="dev-run running">выполняется…</div> : null}
      </div>
      <form
        className="dev-term-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <span className="dev-prompt">$</span>
        <input
          className="dev-term-input"
          data-dev="term-input"
          value={cmd}
          placeholder="Команда в папке проекта…"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={onKey}
        />
        <button className="dev-btn primary small" data-dev="term-run" type="submit" disabled={busy || !cmd.trim()}>
          {busy ? '…' : 'Выполнить'}
        </button>
      </form>
    </div>
  );
}

function TestsPanel() {
  const server = useDevStudio((s) => s.server);
  const pid = useDevStudio((s) => s.pid);
  const [res, setRes] = useState<WsTestOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (server !== 'on') return <ConnectNote what="Прогон тестов" />;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      setRes(await wsServerTest(pid));
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dev-tests" data-dev="tests">
      <div className="dev-bar">
        <button className="dev-btn primary small" data-dev="run-tests" disabled={busy} onClick={() => void run()}>
          <Icon name="play" size={14} />
          {busy ? 'Выполняю…' : 'Запустить тесты'}
        </button>
        {res ? (
          <>
            <span className="dev-test-stat ok">прошло {res.passed}</span>
            <span className={'dev-test-stat' + (res.failed ? ' bad' : '')}>упало {res.failed}</span>
            <span className="dev-muted dev-test-cmd">
              {res.cmd} · {res.source} · {res.durationMs} мс
            </span>
          </>
        ) : (
          <span className="dev-muted">
            Тесты берутся из scripts.test в package.json или из файлов *.test.js (node --test).
          </span>
        )}
      </div>
      {err ? <div className="dev-err-line">{err}</div> : null}
      {res && res.cases.length ? (
        <div className="dev-test-cases" data-dev="test-cases">
          {res.cases.map((c, i) => (
            <div key={i} className={'dev-test-case ' + (c.ok ? 'ok' : 'bad')} data-ok={c.ok ? '1' : '0'}>
              <span className="dev-test-mark">
                <Icon name={c.ok ? 'check' : 'close'} size={13} />
              </span>
              <span className="dev-test-name">{c.name}</span>
            </div>
          ))}
        </div>
      ) : null}
      {res && !res.cases.length ? (
        <pre className="dev-pre dev-test-out" data-dev="test-output">
          {[res.stdout, res.stderr ? '[stderr]\n' + res.stderr : ''].filter(Boolean).join('\n').trimEnd() || 'Вывод пуст'}
        </pre>
      ) : null}
      {res && res.timedOut ? <div className="dev-err-line">Прогон остановлен по лимиту времени (120 с).</div> : null}
      {!res && !busy && !err ? (
        <div className="dev-empty small">
          Нажми «Запустить тесты» — результат покажется списком «прошло / упало» с названиями кейсов.
        </div>
      ) : null}
    </div>
  );
}

function GitPanel() {
  const server = useDevStudio((s) => s.server);
  const pid = useDevStudio((s) => s.pid);
  const [status, setStatus] = useState<WsGitStatus | null>(null);
  const [log, setLog] = useState<GitCommit[] | null>(null);
  const [diff, setDiff] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [branchName, setBranchName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (server !== 'on') return;
    let alive = true;
    wsServerGit(pid, { action: 'status' })
      .then((r) => {
        if (alive) {
          setStatus(r);
          setErr('');
        }
      })
      .catch((e) => {
        if (alive) setErr(String((e as Error)?.message || e));
      });
    return () => {
      alive = false;
    };
  }, [server, pid]);

  if (server !== 'on') return <ConnectNote what="Git" />;

  const call = async (body: Record<string, unknown>, after?: (r: WsGitStatus) => void): Promise<WsGitStatus | null> => {
    setBusy(true);
    setErr('');
    try {
      const r = await wsServerGit(pid, body);
      if (after) after(r);
      else setStatus(r);
      return r;
    } catch (e) {
      setErr(String((e as Error)?.message || e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dev-git" data-dev="git">
      <div className="dev-bar">
        <button className="dev-btn small" data-dev="git-refresh" disabled={busy} onClick={() => void call({ action: 'status' })}>
          Обновить
        </button>
        {status?.initialized ? (
          <>
            <span className="dev-git-branch">
              <Icon name="layers" size={13} /> {status.branch || '—'}
            </span>
            <button
              className="dev-btn small"
              data-dev="git-diff"
              disabled={busy}
              onClick={() =>
                void call({ action: 'diff' }, (r) => setDiff(String((r as unknown as { text?: string }).text ?? '')))
              }
            >
              Дифф
            </button>
            <button
              className="dev-btn small"
              data-dev="git-log"
              disabled={busy}
              onClick={() => void call({ action: 'log' }, (r) => setLog(r.commits ?? []))}
            >
              Журнал
            </button>
            <span className="grow" />
            <button
              className={'dev-btn small' + (confirmReset ? ' danger' : '')}
              data-dev="git-reset"
              disabled={busy}
              title="Сбросить незакоммиченные изменения до последнего коммита"
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true);
                  return;
                }
                setConfirmReset(false);
                void call({ action: 'reset', rev: 'HEAD' });
              }}
            >
              {confirmReset ? 'Точно откатить? Нажми ещё раз' : 'Откатить к HEAD'}
            </button>
          </>
        ) : null}
      </div>
      {err ? (
        <div className="dev-err-line" data-dev="git-error">
          {err}
        </div>
      ) : null}
      {!status ? (
        !err ? (
          <div className="dev-empty small">Проверяю git…</div>
        ) : null
      ) : !status.initialized ? (
        <div className="dev-empty">
          <p>В папке проекта ещё нет git-репозитория. Инициализируй — статус, дифф, коммиты и ветки появятся здесь.</p>
          <button className="dev-btn primary" data-dev="git-init" disabled={busy} onClick={() => void call({ action: 'init' })}>
            git init
          </button>
        </div>
      ) : (
        <div className="dev-git-body">
          <div className="dev-git-col">
            <div className="dev-map-lab">Изменения · {status.files.length}</div>
            <div className="dev-git-files" data-dev="git-files">
              {status.files.length ? (
                status.files.map((f) => (
                  <div key={f.path} className="dev-git-file">
                    <span className={'dev-git-badge' + (f.status.includes('D') ? ' del' : '')}>{f.status || 'M'}</span>
                    <span className="dev-git-path">{f.path}</span>
                  </div>
                ))
              ) : (
                <div className="dev-muted">Дерево чистое — все изменения закоммичены</div>
              )}
            </div>
            <form
              className="dev-git-commit"
              onSubmit={(e) => {
                e.preventDefault();
                const m = msg.trim();
                if (!m || busy) return;
                void call({ action: 'commit', message: m }).then((r) => {
                  if (r) setMsg('');
                });
              }}
            >
              <input
                className="dev-input"
                data-dev="git-message"
                placeholder="Сообщение коммита"
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
              />
              <button className="dev-btn primary small" data-dev="git-commit" type="submit" disabled={busy || !msg.trim()}>
                Закоммитить
              </button>
            </form>
            <form
              className="dev-git-branch-row"
              onSubmit={(e) => {
                e.preventDefault();
                const b = branchName.trim();
                if (!b || busy) return;
                void call({ action: 'checkout', branch: b }).then((r) => {
                  if (r) setBranchName('');
                });
              }}
            >
              <input
                className="dev-input"
                data-dev="git-branch"
                placeholder="Ветка: имя"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
              />
              <button className="dev-btn small" type="submit" data-dev="git-checkout" disabled={busy || !branchName.trim()}>
                Перейти
              </button>
              <button
                className="dev-btn small"
                type="button"
                data-dev="git-branch-create"
                disabled={busy || !branchName.trim()}
                onClick={() => {
                  const b = branchName.trim();
                  void call({ action: 'checkout', branch: b, create: true }).then((r) => {
                    if (r) setBranchName('');
                  });
                }}
              >
                Новая ветка
              </button>
            </form>
          </div>
          <div className="dev-git-col">
            {diff !== null ? (
              <>
                <div className="dev-map-lab">
                  git diff{' '}
                  <button className="dev-link" onClick={() => setDiff(null)}>
                    скрыть
                  </button>
                </div>
                <pre className="dev-pre" data-dev="git-diff-text">
                  {diff || 'изменений нет'}
                </pre>
              </>
            ) : null}
            {log !== null ? (
              <>
                <div className="dev-map-lab">
                  Журнал{' '}
                  <button className="dev-link" onClick={() => setLog(null)}>
                    скрыть
                  </button>
                </div>
                <div className="dev-git-log" data-dev="git-log-list">
                  {log.length ? (
                    log.map((c) => (
                      <div key={c.hash} className="dev-git-commit-row">
                        <span className="dev-git-hash">{c.hash}</span>
                        <span>{c.subject}</span>
                        <span className="dev-muted">{c.when}</span>
                      </div>
                    ))
                  ) : (
                    <div className="dev-muted">Коммитов ещё нет</div>
                  )}
                </div>
              </>
            ) : null}
            {diff === null && log === null ? (
              <div className="dev-muted dev-git-hint">
                «Дифф» покажет изменения рабочей папки, «Журнал» — историю коммитов. Сообщение коммита вводится слева.
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function SecretsPanel() {
  const server = useDevStudio((s) => s.server);
  const pid = useDevStudio((s) => s.pid);
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (server !== 'on') return;
    let alive = true;
    wsServerSecrets(pid)
      .then((r) => {
        if (alive) {
          setNames(r.names);
          setErr('');
        }
      })
      .catch((e) => {
        if (alive) setErr(String((e as Error)?.message || e));
      });
    return () => {
      alive = false;
    };
  }, [server, pid]);

  if (server !== 'on') return <ConnectNote what="Секреты и окружение" />;

  const save = async () => {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      const r = await wsServerSecretSet(pid, n, value);
      setNames(r.names);
      setName('');
      setValue('');
      setOkMsg('Сохранено: ' + n + '. Значение не показывается — оно подставляется в окружение команд.');
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const del = async (n: string) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await wsServerSecretDel(pid, n);
      setNames(r.names);
      setOkMsg('');
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dev-secrets" data-dev="secrets">
      <form
        className="dev-secrets-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="dev-input"
          data-dev="secret-name"
          placeholder="ИМЯ_ПЕРЕМЕННОЙ (API_URL)"
          value={name}
          onChange={(e) => setName(e.target.value.toUpperCase())}
          spellCheck={false}
        />
        <input
          className="dev-input"
          data-dev="secret-value"
          placeholder="значение"
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="dev-btn primary small" data-dev="secret-save" type="submit" disabled={busy || !name.trim()}>
          Сохранить
        </button>
      </form>
      {err ? <div className="dev-err-line">{err}</div> : null}
      {okMsg ? <div className="dev-ok-line">{okMsg}</div> : null}
      <div className="dev-muted dev-secrets-note">
        Секреты хранятся на сервере в файле _secrets.json вне файлов проекта и подставляются в окружение терминала, тестов и процессов.
      </div>
      <div className="dev-secrets-list" data-dev="secrets-list">
        {names.length ? (
          names.map((n) => (
            <div key={n} className="dev-secret-row" data-secret={n}>
              <Icon name="lock" size={13} />
              <span className="dev-secret-name">{n}</span>
              <span className="dev-muted">••••••••</span>
              <button className="dev-btn small" data-dev="secret-del" disabled={busy} onClick={() => void del(n)}>
                Удалить
              </button>
            </div>
          ))
        ) : (
          <div className="dev-muted">Секретов пока нет.</div>
        )}
      </div>
    </div>
  );
}

function ProcPanel() {
  const server = useDevStudio((s) => s.server);
  const pid = useDevStudio((s) => s.pid);
  const [procs, setProcs] = useState<WsProcInfo[]>([]);
  const [cmd, setCmd] = useState('npm run dev');
  const [logs, setLogs] = useState<{ id: string; status?: string; lines: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const logsRef = useRef<HTMLPreElement | null>(null);

  const refresh = async () => {
    try {
      const r = await wsServerProc(pid, { action: 'list' });
      setProcs(r.procs ?? []);
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    }
  };

  useEffect(() => {
    if (server !== 'on') return;
    void refresh();
    const t = window.setInterval(() => {
      void refresh();
    }, 2500);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, pid]);

  useEffect(() => {
    const el = logsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  if (server !== 'on') return <ConnectNote what="Долгие процессы" />;

  const start = async () => {
    const c = cmd.trim();
    if (!c || busy) return;
    setBusy(true);
    setErr('');
    try {
      await wsServerProc(pid, { action: 'start', cmd: c });
      await refresh();
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const stop = async (id: string) => {
    setErr('');
    try {
      await wsServerProc(pid, { action: 'stop', id });
      await refresh();
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    }
  };

  const showLogs = async (id: string) => {
    setErr('');
    try {
      const r = await wsServerProc(pid, { action: 'logs', id, lines: 120 });
      setLogs({ id, status: r.status, lines: r.lines ?? [] });
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    }
  };

  return (
    <div className="dev-proc" data-dev="procs">
      <form
        className="dev-proc-form"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <input
          className="dev-input"
          data-dev="proc-cmd"
          placeholder="Команда долгого процесса, например npm run dev"
          value={cmd}
          spellCheck={false}
          onChange={(e) => setCmd(e.target.value)}
        />
        <button className="dev-btn primary small" data-dev="proc-start" type="submit" disabled={busy || !cmd.trim()}>
          <Icon name="play" size={14} />
          Запустить
        </button>
        <button className="dev-btn small" data-dev="proc-refresh" type="button" onClick={() => void refresh()}>
          Обновить
        </button>
      </form>
      {err ? <div className="dev-err-line">{err}</div> : null}
      <div className="dev-proc-list" data-dev="proc-list">
        {procs.length ? (
          procs.map((p) => (
            <div key={p.id} className="dev-proc-row" data-proc={p.id}>
              <span className={'dev-proc-dot ' + p.status} />
              <span className="dev-proc-id">{p.id}</span>
              <span className="dev-proc-status">{p.status}{p.exitCode !== null && p.exitCode !== undefined ? ' · код ' + p.exitCode : ''}</span>
              <span className="dev-proc-cmd" title={p.cmd}>
                {p.cmd}
              </span>
              <button className="dev-btn small" data-dev="proc-logs" onClick={() => void showLogs(p.id)}>
                Логи
              </button>
              <button className="dev-btn small" data-dev="proc-stop" disabled={p.status !== 'running'} onClick={() => void stop(p.id)}>
                Стоп
              </button>
            </div>
          ))
        ) : (
          <div className="dev-muted dev-proc-empty">
            Долгих процессов нет. Запусти здесь dev-сервер или вотчер — он переживёт шаги агента, логи копятся в кольце из 500 строк.
          </div>
        )}
      </div>
      {logs ? (
        <div className="dev-proc-logs">
          <div className="dev-map-lab">
            Логи {logs.id} {logs.status ? '· ' + logs.status : ''}{' '}
            <button className="dev-link" onClick={() => setLogs(null)}>
              скрыть
            </button>
          </div>
          <pre className="dev-pre" data-dev="proc-log-text" ref={logsRef}>
            {logs.lines.length ? logs.lines.join('\n') : 'Логов пока нет'}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

/** Нижняя панель среды: история шагов с откатом, терминал, тесты, git, секреты, процессы. */
export default function DevBottom() {
  const [tab, setTab] = useState<BottomTab>('history');
  const steps = useDevStudio((s) => s.history.steps.length);
  const server = useDevStudio((s) => s.server);

  const tabs: { id: BottomTab; label: string; badge?: string }[] = [
    { id: 'history', label: 'История', badge: steps ? String(steps) : '' },
    { id: 'terminal', label: 'Терминал' },
    { id: 'tests', label: 'Тесты' },
    { id: 'git', label: 'Git' },
    { id: 'secrets', label: 'Секреты' },
    { id: 'proc', label: 'Процессы' }
  ];

  return (
    <section className="dev-bottom">
      <div className="dev-bottom-tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={'dev-tab' + (tab === t.id ? ' is-on' : '')}
            data-dev-tab={t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.badge ? <span className="dev-tab-badge">{t.badge}</span> : null}
          </button>
        ))}
        <span className="grow" />
        <span className={'dev-server-dot' + (server === 'on' ? ' on' : '')} title={server === 'on' ? 'Сервер подключён: файлы на диске, команды доступны' : 'Сервер не подключён'}>
          {server === 'on' ? 'сервер на связи' : 'только браузер'}
        </span>
      </div>
      <div className="dev-bottom-body">
        {(
          [
            ['history', <HistoryPanel key="history" />],
            ['terminal', <TerminalPanel key="terminal" />],
            ['tests', <TestsPanel key="tests" />],
            ['git', <GitPanel key="git" />],
            ['secrets', <SecretsPanel key="secrets" />],
            ['proc', <ProcPanel key="proc" />]
          ] as [BottomTab, ReactElement][]
        ).map(([id, node]) => (
          <div key={id} className="dev-tabpane" data-dev-pane={id} style={{ display: tab === id ? 'flex' : 'none' }}>
            {node}
          </div>
        ))}
      </div>
    </section>
  );
}
